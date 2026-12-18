import { Op } from "sequelize";
import { companyUsesModule } from "../../utils/plans";
import Attendance from "../../models/attendance";
import Employee from "../../models/employee";
import Notification from "../../models/notification";
import { notify } from "./notificationController";
import { ATT_NO_SCAN, PRESENT, WORKING, employedOn, minutesSince, nowLao, windowOf } from "./workCalendar";
import { loadSchedule, planOf } from "./workSchedule";
import { partsOfRow } from "./dayParts";
import { forEachCompany } from "../../utils/tenantSchema";
import { currentCompanyId } from "../../utils/tenant";

/** ເປີດ server ຊ້າກວ່າເວລາເລີກວຽກເກີນນີ້ (ນາທີ) = ບໍ່ເຕືອນຍ້ອນຫຼັງ */
const LATE_LIMIT = 60;

/**
 * ຮອດເວລາເລີກວຽກຂອງແຕ່ລະຄົນ (ກະ / ສາຂາ / ບໍລິສັດ — ກະກາງຄືນ = ເຊົ້າມື້ຖັດໄປ) — ເຕືອນຄົນທີ່ສະແກນເຂົ້າແລ້ວ ແຕ່ຍັງບໍ່ໄດ້ສະແກນອອກ
 * ໃຫ້ກົດອອກວຽກ (ສຽງເວົ້າພາສາລາວ "ຢ່າລືມກົດອອກວຽກ" ຍິງ / ຊາຍ ຕາມເພດ — ເຄື່ອງທີ່ປິດສຽງເວົ້າໄດ້ສຽງທຳມະດາ).
 * ref "checkout:<ວັນທີເຮັດວຽກ>" ກັນເຕືອນຊ້ຳ
 */
const remindCheckout = async () => {
  const now = nowLao();
  const today = now.format("YYYY-MM-DD");
  const yesterday = now.clone().subtract(1, "day").format("YYYY-MM-DD");
  const open = await Attendance.findAll({
    where: { work_date: { [Op.in]: [yesterday, today] }, status: PRESENT, check_in: { [Op.ne]: null }, check_out: null },
    attributes: ["employee_id", "work_date", "parts"],
    raw: true,
  });
  if (!open.length) return;
  const ids = [...new Set(open.map((a) => Number(a.employee_id)))];
  const [people, sched] = await Promise.all([
    Employee.findAll({
      attributes: ["_uuid", "gender", "start_date", "end_date", "work_status", "branch_id", "shift_id"],
      // ຄົນທີ່ບໍ່ຕ້ອງສະແກນ ສະແກນເຂົ້າເອງໄດ້ ແຕ່ບໍ່ຕ້ອງເຕືອນໃຫ້ສະແກນອອກ
      where: { _uuid: { [Op.in]: ids }, work_status: WORKING, attendance_mode: { [Op.ne]: ATT_NO_SCAN } },
    }),
    loadSchedule(yesterday, today, ids),
  ]);
  const byId = new Map(people.map((e) => [e._uuid, e]));
  // ຮອດເວລາເລີກແລ້ວ ແລະ ບໍ່ເກີນ LATE_LIMIT ນາທີ — ມື້ຫຼາຍຊ່ວງ (ກະແບ່ງ / ກະເພີ່ມ) = ເວລາເລີກຂອງຊ່ວງທີ່ກຳລັງເຮັດ
  // (ເຊັ່ນ ກະເພີ່ມ 18:00–22:00 ບໍ່ເຕືອນຕອນ 17:00), ref ແຍກແຕ່ລະຊ່ວງ — ເຕືອນໄດ້ທຸກຊ່ວງ
  const due = open.flatMap((a) => {
    const emp = byId.get(Number(a.employee_id));
    const date = String(a.work_date);
    if (!emp || !employedOn(emp, date)) return [];
    const part = partsOfRow(a)?.find((p) => p.in && !p.out);
    const end = part ? part.e : windowOf(planOf(sched, emp, date).rules).e;
    const past = (minutesSince(date, now.toDate()) ?? 0) - end;
    return past >= 0 && past <= LATE_LIMIT ? [{ employee_id: Number(a.employee_id), ref: part ? `checkout:${date}:${part.s}` : `checkout:${date}` }] : [];
  });
  if (!due.length) return;
  const sent = await Notification.findAll({
    where: { ref: { [Op.in]: [...new Set(due.map((a) => a.ref))] }, employee_id: { [Op.in]: due.map((a) => a.employee_id) } },
    attributes: ["employee_id", "ref"],
    raw: true,
  });
  const already = new Set((sent as any[]).map((n) => `${n.employee_id}|${n.ref}`));
  await notify(
    due
      .filter((a) => !already.has(`${a.employee_id}|${a.ref}`))
      .map((a) => {
        const e = byId.get(a.employee_id)!;
        return {
          employee_id: e._uuid,
          type: "attendance",
          ref: a.ref,
          title: "ຮອດເວລາເລີກວຽກແລ້ວ ⏰",
          body: "ຢ່າລືມກົດອອກວຽກເດີ ເພື່ອບັນທຶກການເຂົ້າ-ອອກວຽກ",
          push: true,
          // ສຽງຍິງສະເພາະ gender 2 — ຄືກັບແອັບ (ໜ້າໂປຣໄຟລ໌)
          voice: Number(e.gender) === 2 ? ("checkout" as const) : ("checkout_male" as const),
        };
      }),
  );
};

/**
 * ກວດທຸກນາທີ ທຽບກັບເວລາເລີກວຽກຂອງແຕ່ລະຄົນ (HR ປ່ຽນເວລາ / ກະ = ໃຊ້ເວລາໃໝ່ທັນທີ) — ເອີ້ນເທື່ອດຽວຕອນເປີດ server (App.ts)
 */
export const scheduleCheckoutReminders = () => {
  const tick = () => forEachCompany(async () => {
    const companyId = currentCompanyId()!;
    // ບໍລິສັດທີ່ບໍ່ໄດ້ຊື້ໂມດູນ HR (ເຂົ້າ-ອອກວຽກ) ຫຼື ໝົດອາຍຸ = ບໍ່ເຕືອນ
    if (!(await companyUsesModule(companyId, "hr"))) return;
    await remindCheckout();
  }, "checkout reminders");
  const run = () => tick().catch((error) => console.error("❌ checkout reminders:", error));
  run();
  setInterval(run, 60 * 1000);
};
