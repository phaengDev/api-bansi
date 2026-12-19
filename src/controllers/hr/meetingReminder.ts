import moment from "moment";
import { Op } from "sequelize";
import { MEETING_ACTIVE, MINUTES_DRAFT, Meeting, MeetingPerson, MeetingRoom, RSVP_NONE, RSVP_NO, RSVP_SUBSTITUTE } from "../../models/meeting";
import Notification from "../../models/notification";
import { companyUsesModule } from "../../utils/plans";
import { currentCompanyId } from "../../utils/tenant";
import { forEachCompany } from "../../utils/tenantSchema";
import { endOf, notifyPeople, startOf, stateOf, whenText } from "./meetingKit";
import { nowLao } from "./workCalendar";

/**
 * after = ນາທີ ນັບຈາກ ເວລາເລີ່ມ (ຫຼື ເວລາຈົບ) ຂອງນັດ. late = server ປິດຢູ່ດົນກວ່ານີ້ (ນາທີ) ກໍ່ບໍ່ເຕືອນຍ້ອນຫຼັງ.
 * ທຸກຄົນ: 1 ມື້ ແລະ 30 ນາທີ ກ່ອນເລີ່ມ (ຍັງບໍ່ໄດ້ເປີດ). ປະທານ + ເລຂາ (hosts): ຮອດເວລາແລ້ວຍັງບໍ່ໄດ້ເປີດ; ເກີນເວລານັດ 15 ນາທີ ແລ້ວຍັງບໍ່ໄດ້ປິດ
 */
const STEPS = [
  { key: "d1", from: "start", after: -24 * 60, late: 60, hosts: false, states: ["upcoming"], title: "ມື້ອື່ນມີປະຊຸມ 📅", hint: null },
  { key: "m30", from: "start", after: -30, late: 25, hosts: false, states: ["upcoming"], title: "ອີກ 30 ນາທີ ມີປະຊຸມ ⏰", hint: null },
  { key: "now", from: "start", after: 0, late: 25, hosts: true, states: ["due"], title: "ຮອດເວລາປະຊຸມແລ້ວ ▶️", hint: "ກົດ ເປີດປະຊຸມ ເມື່ອພ້ອມເລີ່ມ" },
  { key: "over", from: "end", after: 15, late: 60, hosts: true, states: ["live"], title: "ປະຊຸມເກີນເວລານັດແລ້ວ ⏳", hint: "ຖ້າຈົບແລ້ວ ຢ່າລືມກົດ ປິດປະຊຸມ" },
];

/** ຄົນທີ່ແຈ້ງວ່າບໍ່ມາ / ສົ່ງຄົນແທນ ບໍ່ເຕືອນ. ref ມີວັນທີ + ເວລາ — ປ່ຽນເວລານັດ = ເຕືອນໃໝ່ໄດ້, ກັນເຕືອນຊ້ຳ */
const remind = async () => {
  const now = nowLao();
  const meetings = await Meeting.findAll({
    where: { status: MEETING_ACTIVE, minutes_status: MINUTES_DRAFT, ended_at: null, meeting_date: { [Op.between]: [now.format("YYYY-MM-DD"), now.clone().add(1, "day").format("YYYY-MM-DD")] } } as any,
    include: [{ model: MeetingRoom, as: "room", attributes: ["name"] }],
  });
  for (const meeting of meetings) {
    const state = stateOf(meeting);
    const step = STEPS.find((s) => {
      const due = moment(s.from === "start" ? startOf(meeting) : endOf(meeting)).add(s.after, "minutes");
      // ນັດທີ່ຫາກໍ່ສ້າງຫຼັງເວລາເຕືອນ ໄດ້ຄຳເຊີນແລ້ວ — ບໍ່ເຕືອນຊ້ຳ
      return s.states.includes(state) && now.isSameOrAfter(due) && now.diff(due, "minutes") < s.late && moment(meeting.createdAt).isBefore(due);
    });
    if (!step) continue;
    const suffix = `:${step.key}:${meeting.meeting_date}T${meeting.start_time}`;
    const people = await MeetingPerson.findAll({ where: { meeting_id: meeting._uuid, rsvp: { [Op.notIn]: [RSVP_NO, RSVP_SUBSTITUTE] } }, attributes: ["employee_id", "rsvp"], raw: true });
    const sent = new Set((await Notification.findAll({ where: { ref: `meeting:${meeting._uuid}${suffix}` }, attributes: ["employee_id"], raw: true })).map((n: any) => Number(n.employee_id)));
    const hosts = [Number(meeting.chair_id), Number(meeting.secretary_id)];
    const due = people.filter((p) => !sent.has(Number(p.employee_id)) && (!step.hosts || hosts.includes(Number(p.employee_id))));
    const lines = [meeting.title, whenText(meeting, meeting.room?.name), step.hint ?? meeting.link ?? null];
    const waiting = (p: { rsvp: number }) => Number(p.rsvp) === RSVP_NONE;
    await notifyPeople(meeting, due.filter((p) => !waiting(p)).map((p) => p.employee_id), null, step.title, lines, suffix);
    await notifyPeople(meeting, due.filter(waiting).map((p) => p.employee_id), null, step.title, [...lines, "ທ່ານຍັງບໍ່ໄດ້ຕອບຮັບ"], suffix);
  }
};

/** ກວດທຸກນາທີ ທຸກບໍລິສັດທີ່ມີໂມດູນ HR — ເອີ້ນເທື່ອດຽວຕອນເປີດ server (App.ts) */
export const scheduleMeetingReminders = () => {
  const tick = () => forEachCompany(async () => {
    if (!(await companyUsesModule(currentCompanyId()!, "hr"))) return;
    await remind();
  }, "meeting reminders");
  const run = () => tick().catch((error) => console.error("❌ meeting reminders:", error));
  run();
  setInterval(run, 60 * 1000);
};
