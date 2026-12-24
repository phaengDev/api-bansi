import { fullName, notifyApprovers } from "./approvers";
import { Request, Response } from "express";
import moment from "moment";
import { Op, col, fn, type Transaction } from "sequelize";
import AttendanceRequest from "../../models/attendanceRequest";
import Attendance from "../../models/attendance";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { profileUrl } from "./hrHelpers";
import { partsFromInput, selfEmployee } from "./attendanceController";
import { type DayPart, mergeParts, partLabel, partsOfRow, summaryOf, withLateEarly } from "./dayParts";
import { notify } from "./notificationController";
import { syncDraftPayrollForDates } from "./payrollController";
import { lockedPeriodOn } from "./payCycle";
import {
  BY_HR, HHMM, PRESENT, atWorkDay, clockOf, employedOn, halfOf, lateEarlyOf, nowLao, outIsNextDay, todayLao,
} from "./workCalendar";
import { blocksOf, loadSchedule, planOf, type DayPlan } from "./workSchedule";

/**
 * ຄຳຮ້ອງແຈ້ງລືມສະແກນ / ຂໍແກ້ເວລາເຂົ້າ-ອອກວຽກ:
 * - ພະນັກງານ (app ມືຖື): GET/POST /correction/me, PUT /correction/me/cancel/:id
 * - HR: POST /correction/fetch, PUT /correction/approve/:id (ບັນທຶກເວລາລົງ tbl_attendance ຄືກັບ HR ແກ້ເອງ), PUT /correction/reject/:id
 * ເດືອນທີ່ຈ່າຍເງິນເດືອນແລ້ວ ຂໍ/ອະນຸມັດບໍ່ໄດ້
 */

const PENDING = 1;
const APPROVED = 2;
const REJECTED = 3;
const CANCELLED = 4;
const STATUSES = [PENDING, APPROVED, REJECTED, CANCELLED];

const employeeInclude = {
  model: Employee,
  as: "employee",
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "phone", "profile", "branch_id"],
  include: [
    { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
  ],
};

/** ຊ່ວງຂອງມື້ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ) ລວມກັບທີ່ສະແກນແລ້ວ — 1 ຊ່ວງ ຫຼື ມື້ລາເຄິ່ງມື້ = null */
const dayPartsOf = (plan: DayPlan, recorded: Attendance | null | undefined) => {
  const blocks = blocksOf(plan);
  return blocks.length > 1 && !halfOf(recorded) ? mergeParts(blocks, recorded) : null;
};

/** labelParts = ຊ່ວງຂອງມື້ສຳລັບປ້າຍ ເມື່ອບໍ່ສົ່ງ recorded (ຄຳຮ້ອງຂອງຕົນເອງ — ບໍ່ສະແດງເວລາທີ່ບັນທຶກໄວ້) */
const present = (row: AttendanceRequest, recorded?: Attendance | null, labelParts?: DayPart[] | null) => {
  const { employee, ...r }: any = row.get({ plain: true });
  const stored = labelParts ?? partsOfRow(recorded);
  const part = r.part === null || r.part === undefined ? null : Number(r.part);
  return {
    ...r,
    // ຊ່ວງທີ່ຂໍແກ້ (ມື້ຫຼາຍຊ່ວງ) — "ຊ່ວງ 2 (17:00–21:00)"
    part_label: part === null ? null : stored?.[part] ? partLabel(stored, part) : `ຊ່ວງ ${part + 1}`,
    employee: employee ? { ...employee, profile_url: profileUrl(employee.profile) } : null,
    // ເວລາທີ່ບັນທຶກໄວ້ໃນມື້ນັ້ນ (ໃຫ້ HR ທຽບກັບເວລາທີ່ຂໍ)
    // ມື້ຫຼາຍຊ່ວງ = ເວລາຂອງຊ່ວງທີ່ຂໍ
    ...(recorded !== undefined
      ? part !== null && stored?.[part]
        ? { recorded_in: clockOf(stored[part].in), recorded_out: clockOf(stored[part].out) }
        : { recorded_in: clockOf(recorded?.check_in), recorded_out: clockOf(recorded?.check_out) }
      : {}),
  };
};

const dayText = (date: string) => moment(date, "YYYY-MM-DD").format("DD/MM/YYYY");
const text = (value: unknown) => String(value ?? "").trim().slice(0, 255) || null;
const yearOf = (value: unknown) => (/^\d{4}$/.test(String(value ?? "")) ? String(value) : nowLao().format("YYYY"));
const inYear = (year: string) => ({ work_date: { [Op.between]: [`${year}-01-01`, `${year}-12-31`] } });

/** ວັນທີຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວ (ວັນຕັດຮອບ — payCycle) */
const paidPeriod = async (date: string) => !!(await lockedPeriodOn(date));
const lockedMessage = (date: string) => `ວັນທີ ${moment(date).format("DD/MM/YYYY")} ຢູ່ໃນຮອບເງິນເດືອນທີ່ຈ່າຍ ຫຼື ສົ່ງໃຫ້ບັນຊີແລ້ວ — ແກ້ການເຂົ້າວຽກບໍ່ໄດ້`;

/** "08:05 – 17:30" / "ເຂົ້າ 08:05" / "ອອກ 17:30" */
const timesText = (checkIn: string | null, checkOut: string | null) =>
  checkIn && checkOut ? `${checkIn} – ${checkOut}` : checkIn ? `ເຂົ້າ ${checkIn}` : `ອອກ ${checkOut}`;

// ================= ພະນັກງານ (app ມືຖື)

/** GET /correction/me?year=YYYY — ຄຳຮ້ອງຂອງຕົນເອງໃນປີ (ໃໝ່ສຸດກ່ອນ) + ຈຳນວນທີ່ລໍຖ້າ */
export const getMyCorrections = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const year = yearOf(req.query.year);
    const rows = await AttendanceRequest.findAll({
      where: { employee_id: self.employee._uuid, ...inYear(year) },
      order: [["createdAt", "DESC"], ["_uuid", "DESC"]],
    });
    // ປ້າຍຊ່ວງ ("ກະເພີ່ມ B (18:00–22:00)") ອ່ານຈາກເວລາທີ່ສະແກນໄວ້ຂອງມື້ນັ້ນ — ສະເພາະຄຳຮ້ອງທີ່ມີຊ່ວງ
    const partDates = [...new Set(rows.filter((r) => r.part !== null).map((r) => String(r.work_date)))];
    const scans = partDates.length
      ? await Attendance.findAll({ where: { employee_id: self.employee._uuid, work_date: { [Op.in]: partDates } }, attributes: ["work_date", "parts"] })
      : [];
    const partsOn = (date: unknown) => partsOfRow(scans.find((a) => String(a.work_date) === String(date)) ?? null);
    res.status(200).json({
      year,
      data: rows.map((r) => present(r, undefined, r.part === null ? null : partsOn(r.work_date))),
      summary: { pending: rows.filter((r) => Number(r.status) === PENDING).length },
    });
  } catch (error) {
    sendError(res, error, "Error getting my attendance requests");
  }
};

/**
 * POST /correction/me { work_date, check_in?, check_out?, part?, reason } — ແຈ້ງລືມສະແກນ (ຢ່າງໜ້ອຍ 1 ເວລາ).
 * ມື້ທີ່ມີຫຼາຍຊ່ວງ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ): part = ຊ່ວງທີ (ເລີ່ມ 0, ຕາມ today.parts / days[].record.parts) — ບໍ່ສົ່ງ = ຊ່ວງທຳອິດ
 */
export const createMyCorrection = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const me: any = self.employee;
    const body = req.body || {};
    const fail = (message: string) => res.status(400).json({ message });
    const date = toDateOnly(body.work_date);
    if (!date) return fail("ກະລຸນາເລືອກວັນທີ");
    if (date > todayLao()) return fail("ແຈ້ງລືມສະແກນລ່ວງໜ້າບໍ່ໄດ້");
    if (!employedOn(me, date)) return fail("ວັນທີນີ້ທ່ານຍັງບໍ່ໄດ້ເຂົ້າວຽກ");
    if (await paidPeriod(date)) return fail(lockedMessage(date));

    const checkIn = String(body.check_in ?? "").trim() || null;
    const checkOut = String(body.check_out ?? "").trim() || null;
    if (!checkIn && !checkOut) return fail("ກະລຸນາປ້ອນເວລາເຂົ້າ ຫຼື ເວລາອອກວຽກ");
    if (checkIn && !HHMM.test(checkIn)) return fail("ເວລາເຂົ້າວຽກບໍ່ຖືກຕ້ອງ (HH:mm)");
    if (checkOut && !HHMM.test(checkOut)) return fail("ເວລາອອກວຽກບໍ່ຖືກຕ້ອງ (HH:mm)");
    const reason = text(body.reason);
    if (!reason) return fail("ກະລຸນາປ້ອນເຫດຜົນ");

    // ເວລາທີ່ບໍ່ໄດ້ຂໍ = ໃຊ້ເວລາທີ່ສະແກນໄວ້ແລ້ວ — ຕ້ອງມີເວລາເຂົ້າວຽກ ແລະ ອອກຕ້ອງຫຼັງເຂົ້າ
    const recorded = await Attendance.findOne({ where: { employee_id: me._uuid, work_date: date } });
    const plan = planOf(await loadSchedule(date, date, [me._uuid]), me, date);
    const parts = dayPartsOf(plan, recorded);
    let part: number | null = null;
    if (parts) {
      part = body.part === undefined || body.part === null || body.part === "" ? 0 : Number(body.part);
      if (!Number.isInteger(part) || !parts[part]) return fail("ກະລຸນາເລືອກຊ່ວງທີ່ລືມສະແກນ");
      const p = parts[part];
      const checked = partsFromInput(parts, [{ s: p.s, e: p.e, extra: p.extra, check_in: checkIn ?? clockOf(p.in), check_out: checkOut ?? clockOf(p.out) }], date);
      if (typeof checked === "string") return fail(checked);
      if (!checked[part].in) return fail(`${partLabel(parts, part)}: ຍັງບໍ່ມີເວລາເຂົ້າ — ກະລຸນາປ້ອນເວລາເຂົ້ານຳ`);
    } else {
      const finalIn = checkIn ?? clockOf(recorded?.check_in);
      const finalOut = checkOut ?? clockOf(recorded?.check_out);
      if (!finalIn) return fail("ມື້ນີ້ຍັງບໍ່ມີເວລາເຂົ້າວຽກ — ກະລຸນາປ້ອນເວລາເຂົ້າວຽກນຳ");
      // ກະຂ້າມທ່ຽງຄືນ: ເວລາອອກກ່ອນເວລາເຂົ້າ = ມື້ຖັດໄປ
      if (finalOut && finalOut <= finalIn && !outIsNextDay(plan.rules, finalIn, finalOut)) return fail("ເວລາອອກວຽກຕ້ອງຫຼັງເວລາເຂົ້າວຽກ");
    }

    // 1 ຄຳຮ້ອງທີ່ລໍຖ້າ ຕໍ່ມື້ — ມື້ຫຼາຍຊ່ວງ = ຕໍ່ຊ່ວງ (ລືມ 2 ຊ່ວງ ຂໍໄດ້ທັງສອງ)
    const pending = await AttendanceRequest.findOne({
      where: { employee_id: me._uuid, work_date: date, status: PENDING, ...(part === null ? {} : { [Op.or]: [{ part }, { part: null }] }) },
    });
    if (pending) {
      const which = parts && part !== null && pending.part !== null ? `${partLabel(parts, part)} ` : "";
      return fail(`ມີຄຳຮ້ອງຂອງ${which}ວັນທີ ${dayText(date)} ລໍຖ້າອະນຸມັດຢູ່ແລ້ວ — ຍົກເລີກອັນເກົ່າກ່ອນ`);
    }

    const row = await AttendanceRequest.create({
      employee_id: me._uuid, work_date: date, check_in: checkIn, check_out: checkOut, part, reason, status: PENDING,
    });
    const partText = parts && part !== null ? ` · ${partLabel(parts, part)}` : "";
    await notifyApprovers("correction", me._uuid, row._uuid, `⏰ ${fullName(me)} ແຈ້ງລືມສະແກນ`, `${dayText(date)}${partText} · ຂໍ ${timesText(checkIn, checkOut)}\n${reason}`);
    res.status(200).json({ message: "ສົ່ງຄຳຮ້ອງແລ້ວ — ລໍຖ້າ HR ອະນຸມັດ", data: present(row, undefined, parts) });
  } catch (error) {
    sendError(res, error, "Error creating attendance request");
  }
};

/** PUT /correction/me/cancel/:id — ຍົກເລີກຄຳຮ້ອງຂອງຕົນເອງ (ສະເພາະທີ່ລໍຖ້າ) */
export const cancelMyCorrection = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const id = Number(decodeId(req));
    const row = Number.isInteger(id) && id > 0 ? await AttendanceRequest.findOne({ where: { _uuid: id, employee_id: self.employee._uuid } }) : null;
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຮ້ອງ" });
      return;
    }
    if (Number(row.status) !== PENDING) {
      res.status(400).json({ message: "ຍົກເລີກໄດ້ສະເພາະຄຳຮ້ອງທີ່ລໍຖ້າອະນຸມັດ" });
      return;
    }
    await row.update({ status: CANCELLED, updatedAt: new Date() });
    res.status(200).json({ message: "ຍົກເລີກຄຳຮ້ອງແລ້ວ", data: present(row) });
  } catch (error) {
    sendError(res, error, "Error cancelling attendance request");
  }
};

// ================= HR

/** POST /correction/fetch { year?, status? } — ຄຳຮ້ອງທັງໝົດຂອງປີ (ລໍຖ້າກ່ອນ) + ເວລາທີ່ບັນທຶກໄວ້ໃນມື້ນັ້ນ + ສະຫຼຸບຕາມສະຖານະ */
export const getCorrections = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const year = yearOf(body.year);
    const status = Number(body.status);
    const [rows, counts] = await Promise.all([
      AttendanceRequest.findAll({
        where: { ...inYear(year), ...(STATUSES.includes(status) ? { status } : {}) },
        include: [employeeInclude],
        order: [["status", "ASC"], ["work_date", "DESC"], ["_uuid", "DESC"]],
      }),
      AttendanceRequest.findAll({
        where: inYear(year),
        attributes: ["status", [fn("COUNT", col("_uuid")), "total"]],
        group: ["status"],
        raw: true,
      }) as Promise<any[]>,
    ]);
    const recorded = rows.length
      ? await Attendance.findAll({
          where: {
            employee_id: { [Op.in]: [...new Set(rows.map((r) => r.employee_id))] },
            work_date: { [Op.in]: [...new Set(rows.map((r) => String(r.work_date)))] },
          },
        })
      : [];
    const recordOf = (r: AttendanceRequest) =>
      recorded.find((a) => a.employee_id === r.employee_id && String(a.work_date) === String(r.work_date)) ?? null;
    const countOf = (s: number) => Number(counts.find((c) => Number(c.status) === s)?.total) || 0;
    res.status(200).json({
      year,
      data: rows.map((r) => present(r, recordOf(r))),
      summary: { pending: countOf(PENDING), approved: countOf(APPROVED), rejected: countOf(REJECTED), cancelled: countOf(CANCELLED) },
    });
  } catch (error) {
    sendError(res, error, "Error getting attendance requests");
  }
};

/**
 * PUT /correction/approve/:id { note? } — ອະນຸມັດ: ບັນທຶກເວລາທີ່ຂໍລົງ tbl_attendance (ມາວຽກ, ໂດຍ HR) — ເວລາທີ່ບໍ່ໄດ້ຂໍ ຄົງຕາມທີ່ສະແກນໄວ້;
 * ຄິດມາຊ້າ / ອອກກ່ອນ ໃໝ່ ຄືກັບ POST /attendance/save
 */
export const approveCorrection = async (req: Request<{ id: string }>, res: Response) => {
  const t = await AttendanceRequest.sequelize!.transaction();
  let done = false;
  const fail = async (code: number, message: string) => {
    await t.rollback();
    done = true;
    res.status(code).json({ message });
  };
  try {
    const row = await AttendanceRequest.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) return fail(404, "ບໍ່ພົບຄຳຮ້ອງ");
    if (Number(row.status) !== PENDING) return fail(400, "ຄຳຮ້ອງນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ");
    const date = String(row.work_date);
    const employee: any = await Employee.findByPk(row.employee_id, { transaction: t });
    if (!employee) return fail(400, "ບໍ່ພົບພະນັກງານ");
    if (!employedOn(employee, date)) return fail(400, "ວັນທີນີ້ ພະນັກງານຍັງບໍ່ໄດ້ເຂົ້າວຽກ ຫຼື ລາອອກແລ້ວ");
    if (await paidPeriod(date)) return fail(400, lockedMessage(date));

    const current = await Attendance.findOne({ where: { employee_id: row.employee_id, work_date: date }, transaction: t, lock: t.LOCK.UPDATE });
    const actor = Number(actorOf(req)) || null;
    const reviewNote = text(req.body?.note);
    const dayPlan = planOf(await loadSchedule(date, date, [Number(row.employee_id)], t), employee, date);
    const dayParts = dayPartsOf(dayPlan, current);
    if (dayParts && row.part !== null && row.part !== undefined) {
      // ມື້ຫຼາຍຊ່ວງ: ບັນທຶກເວລາລົງຊ່ວງທີ່ຂໍ — ເວລາທີ່ບໍ່ໄດ້ຂໍ ຄົງຕາມທີ່ສະແກນໄວ້
      const p = dayParts[Number(row.part)];
      if (!p) return fail(400, "ຊ່ວງທີ່ຂໍບໍ່ມີໃນກະຂອງມື້ນີ້ແລ້ວ — ປະຕິເສດ ແລ້ວໃຫ້ພະນັກງານສົ່ງໃໝ່");
      const parts = partsFromInput(dayParts, [{ s: p.s, e: p.e, extra: p.extra, check_in: row.check_in ?? clockOf(p.in), check_out: row.check_out ?? clockOf(p.out) }], date);
      if (typeof parts === "string") return fail(400, parts);
      const values = {
        ...summaryOf(withLateEarly(parts, date, dayPlan.workday)),
        status: PRESENT,
        source: BY_HR,
        shift_id: dayPlan.shift?._uuid ?? null,
        note: `ແຈ້ງລືມສະແກນ: ${row.reason}`.slice(0, 255),
        updatedbyid: actor,
      };
      if (current) await current.update({ ...values, updatedAt: new Date() }, { transaction: t });
      else await Attendance.create({ employee_id: row.employee_id, work_date: date, ...values }, { transaction: t });
      return finishApprove(t, row, actor, reviewNote, res, () => { done = true; });
    }
    const inText = row.check_in ?? clockOf(current?.check_in);
    const outText = row.check_out ?? clockOf(current?.check_out);
    if (!inText) return fail(400, "ມື້ນີ້ບໍ່ມີເວລາເຂົ້າວຽກ — ອະນຸມັດບໍ່ໄດ້ (ໃຫ້ພະນັກງານສົ່ງໃໝ່ພ້ອມເວລາເຂົ້າ)");
    const plan = dayPlan;
    const nextDay = !!outText && outIsNextDay(plan.rules, inText, outText);
    if (outText && outText <= inText && !nextDay) return fail(400, "ເວລາອອກວຽກຕ້ອງຫຼັງເວລາເຂົ້າວຽກ");
    // ເວລາທີ່ບໍ່ໄດ້ຂໍ = ຮັກສາເວລາສະແກນຈິງ ແລະ ພິກັດໄວ້
    const keep = (existing: Date | null | undefined, wanted: string | null, prefix: "in" | "out") => {
      if (!wanted) return { [`check_${prefix}`]: null };
      if (existing && clockOf(existing) === wanted) return { [`check_${prefix}`]: existing };
      return {
        [`check_${prefix}`]: atWorkDay(date, wanted, prefix === "out" && nextDay),
        [`${prefix}_latitude`]: null, [`${prefix}_longitude`]: null, [`${prefix}_distance`]: null, [`${prefix}_accuracy`]: null,
        [`${prefix}_branch_id`]: null,
      };
    };
    const times: Record<string, any> = { ...keep(current?.check_in, inText, "in"), ...keep(current?.check_out, outText, "out") };
    const values = {
      ...times,
      // ມື້ລາເຄິ່ງມື້: ເຄິ່ງທີ່ລາຍັງຢູ່ — ທຽບເວລາສະເພາະເຄິ່ງທີ່ມາວຽກ
      ...lateEarlyOf(plan.rules, date, times.check_in, times.check_out, plan.workday, halfOf(current)),
      status: PRESENT,
      source: BY_HR,
      shift_id: plan.shift?._uuid ?? null,
      // ມື້ທີ່ເຄີຍມີຫຼາຍຊ່ວງ ແຕ່ຕອນນີ້ 1 ຊ່ວງ — ລຶບຊ່ວງເກົ່າອອກ
      ...(dayParts ? {} : { parts: null }),
      note: `ແຈ້ງລືມສະແກນ: ${row.reason}`.slice(0, 255),
      updatedbyid: actor,
    };
    if (current) await current.update({ ...values, updatedAt: new Date() }, { transaction: t });
    else await Attendance.create({ employee_id: row.employee_id, work_date: date, ...values }, { transaction: t });
    return finishApprove(t, row, actor, reviewNote, res, () => { done = true; });
  } catch (error) {
    if (!done) await t.rollback();
    sendError(res, error, "Error approving attendance request");
  }
};

/** ອະນຸມັດສຳເລັດ: ປ່ຽນສະຖານະຄຳຮ້ອງ, commit, ຄິດໃບຮ່າງເງິນເດືອນ, ແຈ້ງພະນັກງານ */
const finishApprove = async (
  t: Transaction, row: AttendanceRequest, actor: number | null, note: string | null, res: Response, committed: () => void,
) => {
  const date = String(row.work_date);
  await row.update({ status: APPROVED, review_note: note, reviewedbyid: actor, reviewedAt: new Date(), updatedAt: new Date() }, { transaction: t });
  await t.commit();
  committed();
  await syncDraftPayrollForDates([date], [Number(row.employee_id)]);
  await notify([{
    employee_id: Number(row.employee_id),
    type: "attendance",
    title: "ແຈ້ງລືມສະແກນໄດ້ຮັບການອະນຸມັດແລ້ວ ✅",
    body: [`${dayText(date)} · ${timesText(row.check_in, row.check_out)}`, note].filter(Boolean).join("\n"),
    ref: `correction:${row._uuid}`,
    createdbyid: actor,
  }]);

  const saved = await AttendanceRequest.findByPk(row._uuid, { include: [employeeInclude] });
  res.status(200).json({ message: "ອະນຸມັດ ແລະ ບັນທຶກເວລາແລ້ວ", data: saved && present(saved) });
};

/** PUT /correction/reject/:id { note? } — ປະຕິເສດ (ສະເພາະທີ່ລໍຖ້າ) */
export const rejectCorrection = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await AttendanceRequest.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຮ້ອງ" });
      return;
    }
    if (Number(row.status) !== PENDING) {
      res.status(400).json({ message: "ຄຳຮ້ອງນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" });
      return;
    }
    const actor = Number(actorOf(req)) || null;
    const note = text(req.body?.note);
    await row.update({ status: REJECTED, review_note: note, reviewedbyid: actor, reviewedAt: new Date(), updatedAt: new Date() });
    await notify([{
      employee_id: Number(row.employee_id),
      type: "attendance",
      title: "ແຈ້ງລືມສະແກນບໍ່ໄດ້ຮັບການອະນຸມັດ",
      body: [`${dayText(String(row.work_date))} · ${timesText(row.check_in, row.check_out)}`, note].filter(Boolean).join("\n"),
      ref: `correction:${row._uuid}`,
      createdbyid: actor,
    }]);
    const saved = await AttendanceRequest.findByPk(row._uuid, { include: [employeeInclude] });
    res.status(200).json({ message: "ປະຕິເສດຄຳຮ້ອງແລ້ວ", data: saved && present(saved) });
  } catch (error) {
    sendError(res, error, "Error rejecting attendance request");
  }
};
