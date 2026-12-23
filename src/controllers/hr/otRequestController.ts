import { Request, Response } from "express";
import moment from "moment";
import { Op } from "sequelize";
import Attendance from "../../models/attendance";
import Employee from "../../models/employee";
import Overtime from "../../models/overtime";
import { OvertimeRequest } from "../../models/overtimeRequest";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { selfEmployee } from "./attendanceController";
import { notify } from "./notificationController";
import { fullName, notifyApprovers, teamLeadOf } from "./approvers";
import { OT_PAY_RATE, loadPayrollSettings } from "./payrollRules";
import { clashOf, spanOf } from "./overtimeController";
import { syncDraftPayrollForDates } from "./payrollController";
import { lockedDateChecker, payrollPeriodResolver } from "./payCycle";
import { HHMM, PAID_LEAVE, UNPAID_LEAVE, WORKING, atLao, clockOf, clockText, employedOn, nowLao, todayLao } from "./workCalendar";
import { blocksOf, loadSchedule, planOf, type ScheduleEmployee } from "./workSchedule";
import {
  LEAD_APPROVED, LEAD_REJECTED, LEAD_WAITING, REQ_APPROVED, REQ_CANCELLED, REQ_PENDING, REQ_REJECTED, REQ_STATUSES,
  chainLeadInclude, chainPerson, chainPersonInclude, chainQueries, chainState, dayText, lockedFor, reviewerNames, stageOf, stageText, textOf, whoFor,
  type ChainWho,
} from "./requestChain";
import { OT_KIND_NAMES, OT_TIMING_AFTER, OT_TIMING_BEFORE, kindOfSpan } from "./otOffer";

/**
 * ຄຳຂໍ OT ຈາກ app ພະນັກງານ (ຜູ້ໃຊ້ເລືອກ 22/12/2026): ຂໍລ່ວງໜ້າ ຫຼື ແຈ້ງຫຼັງເຮັດ → ຫົວໜ້າທີມ → ຜູ້ມີສິດ approve_overtime (app) ຫຼື HR (ເວັບ).
 * ອະນຸມັດສຸດທ້າຍ = ສ້າງ OT 1 ລາຍການ (ຈ່າຍຕາມອັດຕາ, ປະເພດຈາກມື້ + ເວລາ) → ເງິນເດືອນຮ່າງຄິດໃໝ່. ບໍລິສັດປິດ ot_request_enabled = ຂໍບໍ່ໄດ້.
 * ມາວຽກວັນພັກ (ມີສະແກນ) ແຕ່ບໍ່ມີ OT / ຄຳຂໍ = offdayWorkWithoutOt — HR ເຫັນຢູ່ໜ້າ OT + ຕ້ອງຕິດຕາມ, ພະນັກງານເຫັນໃນ app
 */

const BACK_DAYS = 45;
const AHEAD_DAYS = 31;
const MAX_HOURS = 16;
const MIN_MINUTES = 15;
const MY_HISTORY_DAYS = 120;

const employeeAttributes = ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "shift_id", "start_date", "end_date", "work_status", "attendance_mode", "reports_to_id"];
const personInclude = chainPersonInclude("employee");
const hoursText = (hours: number) => `${Math.round(hours * 100) / 100} ຊົ່ວໂມງ`;
const timingName = (timing: number) => (Number(timing) === OT_TIMING_AFTER ? "ແຈ້ງຫຼັງເຮັດ" : "ຂໍລ່ວງໜ້າ");

type OtInput = { work_date: string; start_time: string; end_time: string; hours: number; kind: number; timing: number; reason: string | null };
type Checked = { input: OtInput; workday: boolean; holiday: string | null; work_time: string | null; shift: string | null; scan: { in: string | null; out: string | null } | null };

/**
 * ກວດຄຳຂໍ (ພະນັກງານສົ່ງ / HR ປັບເວລາຕອນອະນຸມັດ): ວັນທີ (ພະນັກງານ: ຍ້ອນຫຼັງ 45 ມື້, ລ່ວງໜ້າ 31 ມື້), ເວລາ (15 ນາທີ – 16 ຊົ່ວໂມງ),
 * ຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ, ເວລາກະ (OT ຕ້ອງນອກເວລາເຮັດວຽກຂອງມື້), ລາພັກທັງມື້, OT ທີ່ມີແລ້ວ ແລະ ຄຳຂໍອື່ນທີ່ເວລາຊ້ອນກັນ
 */
const checkInput = async (
  emp: Employee, body: any, opts: { staff: boolean; exceptId?: number | null; keepKind?: number | null },
): Promise<Checked | { error: string }> => {
  const date = toDateOnly(body.work_date);
  if (!date) return { error: "ກະລຸນາເລືອກວັນທີ" };
  const today = todayLao();
  if (opts.staff) {
    if (date < moment(today).subtract(BACK_DAYS, "days").format("YYYY-MM-DD")) return { error: `ແຈ້ງ OT ຍ້ອນຫຼັງໄດ້ບໍ່ເກີນ ${BACK_DAYS} ມື້ — ຕິດຕໍ່ HR` };
    if (date > moment(today).add(AHEAD_DAYS, "days").format("YYYY-MM-DD")) return { error: `ຂໍ OT ລ່ວງໜ້າໄດ້ບໍ່ເກີນ ${AHEAD_DAYS} ມື້` };
  }
  if (!employedOn(emp as any, date)) return { error: "ບໍ່ໄດ້ເປັນພະນັກງານໃນວັນທີນີ້" };
  const start = String(body.start_time ?? "");
  const end = String(body.end_time ?? "");
  if (!HHMM.test(start) || !HHMM.test(end)) return { error: "ກະລຸນາເລືອກເວລາເລີ່ມ ແລະ ເວລາເລີກ" };
  if (start === end) return { error: "ເວລາເລີ່ມ ແລະ ເວລາເລີກຕ້ອງບໍ່ຄືກັນ" };
  const span = spanOf(start, end);
  const minutes = span.to - span.from;
  if (minutes < MIN_MINUTES) return { error: `OT ຢ່າງໜ້ອຍ ${MIN_MINUTES} ນາທີ` };
  if (minutes > MAX_HOURS * 60) return { error: `OT ຕໍ່ຄັ້ງບໍ່ເກີນ ${MAX_HOURS} ຊົ່ວໂມງ` };
  const lockedOn = await lockedDateChecker();
  if (lockedOn(date)) return { error: `ວັນທີ ${dayText(date)} ຢູ່ໃນຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ — ຕິດຕໍ່ HR` };

  const [sched, scan] = await Promise.all([
    loadSchedule(date, date, [emp._uuid]),
    Attendance.findOne({ where: { employee_id: emp._uuid, work_date: date }, attributes: ["check_in", "check_out", "status", "half_leave"] }),
  ]);
  const plan = planOf(sched, emp as unknown as ScheduleEmployee, date);
  if (plan.workday) {
    const hit = blocksOf(plan).find((b) => span.from < b.e && b.s < span.to);
    if (hit) return { error: `ເວລາ OT ທັບເວລາເຮັດວຽກ ${clockText(hit.s)}–${clockText(hit.e)} ຂອງມື້ນີ້ — OT ແມ່ນເວລານອກກະ` };
  }
  if (scan && [PAID_LEAVE, UNPAID_LEAVE].includes(Number(scan.status)) && !scan.half_leave) return { error: "ມື້ນີ້ລາພັກທັງມື້ — ຂໍ OT ບໍ່ໄດ້" };
  const clash = await clashOf(emp._uuid, { work_date: date, start_time: start, end_time: end }, null);
  if (clash) return { error: `ມີ OT ${clash.start_time}–${clash.end_time} ໃນມື້ນີ້ແລ້ວ (ເວລາຊ້ອນກັນ)` };
  const others = await OvertimeRequest.findAll({
    where: { employee_id: emp._uuid, work_date: date, status: REQ_PENDING, ...(opts.exceptId ? { _uuid: { [Op.ne]: opts.exceptId } } : {}) },
    attributes: ["start_time", "end_time"],
  });
  const same = others.find((o) => {
    const other = spanOf(o.start_time, o.end_time);
    return span.from < other.to && other.from < span.to;
  });
  if (same) return { error: `ມີຄຳຂໍ OT ${same.start_time}–${same.end_time} ຂອງມື້ນີ້ ທີ່ລໍອະນຸມັດຢູ່ແລ້ວ` };

  const endAt = moment(atLao(date, end)).add(span.to > 1440 ? 1 : 0, "day");
  const reason = textOf(body.reason, 500);
  return {
    input: {
      work_date: date, start_time: start, end_time: end, hours: Math.round((minutes / 60) * 100) / 100,
      kind: opts.keepKind && OT_KIND_NAMES[opts.keepKind] ? opts.keepKind : kindOfSpan(plan.workday, span.from, span.to),
      timing: endAt.isAfter(nowLao()) ? OT_TIMING_BEFORE : OT_TIMING_AFTER,
      reason,
    },
    workday: plan.workday,
    holiday: plan.holiday,
    work_time: plan.workday ? `${plan.rules.start}–${plan.rules.end}` : null,
    shift: plan.shift?.name ?? null,
    scan: scan?.check_in ? { in: clockOf(scan.check_in), out: clockOf(scan.check_out) } : null,
  };
};

/** ສະແກນຂອງມື້ (ພະນັກງານ|ວັນທີ → ເວລາ) — query ດຽວສຳລັບທຸກແຖວ */
const scansFor = async (rows: { employee_id: number; work_date: string }[]) => {
  if (!rows.length) return () => null;
  const scans = await Attendance.findAll({
    where: { [Op.or]: rows.map((r) => ({ employee_id: r.employee_id, work_date: r.work_date })) },
    attributes: ["employee_id", "work_date", "check_in", "check_out"],
    raw: true,
  });
  const byKey = new Map(scans.map((s: any) => [`${s.employee_id}|${s.work_date}`, s]));
  return (r: { employee_id: number; work_date: string }) => {
    const s: any = byKey.get(`${r.employee_id}|${r.work_date}`);
    return s?.check_in ? { in: clockOf(s.check_in), out: clockOf(s.check_out) } : null;
  };
};

const present = async (rows: OvertimeRequest[], withScans = false) => {
  const [names, scanOf] = await Promise.all([
    reviewerNames(rows.map((r) => r.reviewedbyid)),
    withScans ? scansFor(rows.map((r) => ({ employee_id: Number(r.employee_id), work_date: String(r.work_date) }))) : Promise.resolve(() => null),
  ]);
  return rows.map((row) => {
    const r: any = row.get({ plain: true });
    return {
      _uuid: r._uuid,
      employee_id: r.employee_id,
      employee: chainPerson(r.employee),
      work_date: r.work_date,
      start_time: r.start_time,
      end_time: r.end_time,
      hours: Number(r.hours) || 0,
      kind: Number(r.kind),
      kind_name: OT_KIND_NAMES[Number(r.kind)] ?? "",
      timing: Number(r.timing),
      timing_name: timingName(r.timing),
      reason: r.reason,
      status: Number(r.status),
      stage: stageOf(r),
      stage_text: stageText(r),
      lead_status: r.lead_status ?? null,
      lead_name: r.lead ? fullName(r.lead) : null,
      lead_note: r.lead_note ?? null,
      lead_at: r.lead_at ?? null,
      reviewer: names.get(Number(r.reviewedbyid)) ?? null,
      reviewedAt: r.reviewedAt ?? null,
      review_note: r.review_note ?? null,
      overtime_id: r.overtime_id ?? null,
      createdAt: r.createdAt,
      scan: scanOf({ employee_id: Number(r.employee_id), work_date: String(r.work_date) }),
    };
  });
};

const findFull = (id: number) => OvertimeRequest.findByPk(id, { include: [personInclude, chainLeadInclude] });
const summaryLine = (r: { work_date: unknown; start_time: string; end_time: string; hours: unknown; kind: unknown }) =>
  `${dayText(r.work_date)} · ${r.start_time}–${r.end_time} (${hoursText(Number(r.hours) || 0)}) · ${OT_KIND_NAMES[Number(r.kind)] ?? ""}`;

/** ແຈ້ງຜູ້ຂໍ (ກົດ = ໜ້າ OT ຂອງ app) */
const notifyRequester = (row: OvertimeRequest, title: string, note: string | null, actor: number | null) =>
  notify([{
    employee_id: Number(row.employee_id),
    type: "overtime",
    title,
    body: [summaryLine(row), note].filter(Boolean).join("\n"),
    ref: `overtime:request:${row._uuid}`,
    createdbyid: actor,
    push: true,
  }]).catch((error) => console.error("notify ot request", error));

// ================= ມາວຽກວັນພັກ ແຕ່ບໍ່ມີ OT

/**
 * ມື້ທີ່ສະແກນເຂົ້າວຽກໃນມື້ພັກ (ວັນພັກປະຈຳ / ຕາຕະລາງກະ / ວັນພັກທົ່ວບໍລິສັດ) ແຕ່ບໍ່ມີ OT ແລະ ບໍ່ມີຄຳຂໍ OT (ລໍຖ້າ / ອະນຸມັດ) ຂອງມື້ນັ້ນ —
 * ສະເພາະຄົນທີ່ຍັງເຮັດວຽກ ແລະ ມື້ທີ່ຮອບເງິນເດືອນຍັງບໍ່ຈ່າຍ. employeeIds null = ທຸກຄົນ
 */
export const offdayWorkWithoutOt = async (employeeIds: number[] | null, from: string, to: string) => {
  const scans: any[] = await Attendance.findAll({
    where: { work_date: { [Op.between]: [from, to] }, check_in: { [Op.ne]: null }, ...(employeeIds ? { employee_id: { [Op.in]: employeeIds } } : {}) },
    attributes: ["employee_id", "work_date", "check_in", "check_out", "ot_skip"],
    order: [["work_date", "DESC"]],
    raw: true,
  }).then((rows) => rows.filter((s: any) => Number(s.ot_skip) !== 1));
  if (!scans.length) return [];
  const ids = [...new Set(scans.map((s) => Number(s.employee_id)))];
  const [people, sched, ots, asks, lockedOn] = await Promise.all([
    Employee.findAll({ where: { _uuid: { [Op.in]: ids }, work_status: WORKING }, attributes: employeeAttributes, include: personInclude.include }),
    loadSchedule(from, to, ids),
    Overtime.findAll({ where: { employee_id: { [Op.in]: ids }, work_date: { [Op.between]: [from, to] } }, attributes: ["employee_id", "work_date"], raw: true }),
    OvertimeRequest.findAll({
      where: { employee_id: { [Op.in]: ids }, work_date: { [Op.between]: [from, to] }, status: { [Op.in]: [REQ_PENDING, REQ_APPROVED] } },
      attributes: ["employee_id", "work_date"],
      raw: true,
    }),
    lockedDateChecker(),
  ]);
  const byId = new Map(people.map((p) => [Number(p._uuid), p]));
  const covered = new Set([...ots, ...asks].map((r: any) => `${r.employee_id}|${r.work_date}`));
  const out = [];
  for (const s of scans) {
    const emp = byId.get(Number(s.employee_id));
    const date = String(s.work_date);
    if (!emp || covered.has(`${s.employee_id}|${date}`) || lockedOn(date)) continue;
    const plan = planOf(sched, emp as unknown as ScheduleEmployee, date);
    if (plan.workday) continue;
    const start = clockOf(s.check_in);
    const end = clockOf(s.check_out);
    const span = start && end && start !== end ? spanOf(start, end) : null;
    const kind = span ? kindOfSpan(false, span.from, span.to) : 3;
    out.push({
      employee_id: Number(s.employee_id),
      employee: chainPerson(emp.get({ plain: true })),
      work_date: date,
      holiday: plan.holiday,
      check_in: start,
      check_out: end,
      hours: span ? Math.round(((span.to - span.from) / 60) * 100) / 100 : null,
      kind,
      kind_name: OT_KIND_NAMES[kind],
    });
  }
  return out;
};

const offdayRange = () => {
  const today = todayLao();
  return { from: moment(today).subtract(BACK_DAYS, "days").format("YYYY-MM-DD"), to: today };
};

/** ຈຳນວນມື້ມາວຽກວັນພັກທີ່ຍັງບໍ່ມີ OT (GET /hr/pending — ຕ້ອງຕິດຕາມ) */
export const offdayWorkCount = async () => {
  const { from, to } = offdayRange();
  return (await offdayWorkWithoutOt(null, from, to)).length;
};

/** GET /overtime/offday — ມາວຽກວັນພັກ ແຕ່ບໍ່ມີ OT (45 ມື້ຫຼ້າສຸດ) — ໜ້າ OT ຂອງ HR ກົດບັນທຶກ OT ໄດ້ທັນທີ */
export const getOffdayWork = async (_req: Request, res: Response) => {
  try {
    const { from, to } = offdayRange();
    // period = ເດືອນເງິນເດືອນຂອງມື້ນັ້ນ (ວັນຕັດຮອບ) — ໜ້າ OT ຍ້າຍໄປເດືອນນັ້ນກ່ອນເປີດຟອມ
    const [rows, periodOf] = await Promise.all([offdayWorkWithoutOt(null, from, to), payrollPeriodResolver()]);
    res.status(200).json({ from, to, data: rows.map((r) => ({ ...r, period: periodOf(r.work_date) })) });
  } catch (error) {
    sendError(res, error, "Error getting day-off work");
  }
};

/** PUT /overtime/offday/skip { employee_id, work_date } — HR ໝາຍວ່າ "ບໍ່ແມ່ນ OT" (ຊົດເຊີຍດ້ວຍມື້ພັກ, ມາເອງ …) = ອອກຈາກລາຍການ */
export const skipOffdayWork = async (req: Request, res: Response) => {
  try {
    const employeeId = Number(req.body?.employee_id) || 0;
    const date = toDateOnly(req.body?.work_date);
    if (!employeeId || !date) {
      res.status(400).json({ message: "ຂໍ້ມູນບໍ່ຄົບ" });
      return;
    }
    const [count] = await Attendance.update(
      { ot_skip: 1, updatedbyid: Number(actorOf(req)) || null },
      { where: { employee_id: employeeId, work_date: date } },
    );
    if (!count) {
      res.status(404).json({ message: "ບໍ່ພົບການເຂົ້າວຽກຂອງມື້ນີ້" });
      return;
    }
    res.status(200).json({ message: "ໝາຍວ່າບໍ່ແມ່ນ OT ແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error skipping day-off work");
  }
};

// ================= ພະນັກງານ (app)

const selfOf = async (req: Request, res: Response) => {
  const self = await selfEmployee(req);
  if ("code" in self) {
    res.status(self.code).json({ message: self.message });
    return null;
  }
  return self.employee;
};

/** GET /overtime/me/requests — ຄຳຂໍ OT ຂອງຂ້ອຍ (120 ມື້) + ມື້ມາວຽກວັນພັກທີ່ຍັງບໍ່ມີ OT; enabled = ບໍລິສັດເປີດໃຫ້ຂໍ */
export const getMyOvertimeRequests = async (req: Request, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    const since = moment(todayLao()).subtract(MY_HISTORY_DAYS, "days").format("YYYY-MM-DD");
    const { from, to } = offdayRange();
    const [settings, rows] = await Promise.all([
      loadPayrollSettings(),
      OvertimeRequest.findAll({
        where: { employee_id: me._uuid, work_date: { [Op.gte]: since } },
        include: [personInclude, chainLeadInclude],
        order: [["work_date", "DESC"], ["start_time", "DESC"], ["_uuid", "DESC"]],
        limit: 200,
      }),
    ]);
    res.status(200).json({
      enabled: settings.ot_request_enabled,
      data: await present(rows),
      offday: settings.ot_request_enabled ? await offdayWorkWithoutOt([me._uuid], from, to) : [],
      limits: { back_days: BACK_DAYS, ahead_days: AHEAD_DAYS, max_hours: MAX_HOURS },
    });
  } catch (error) {
    sendError(res, error, "Error getting my overtime requests");
  }
};

/** POST /overtime/me/request/check { work_date, start_time, end_time } — ກວດກ່ອນສົ່ງ: ຊົ່ວໂມງ, ປະເພດ OT, ຂໍລ່ວງໜ້າ / ແຈ້ງຫຼັງ, ເວລາກະ, ສະແກນ */
export const checkMyOvertimeRequest = async (req: Request, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    const checked = await checkInput(me, req.body || {}, { staff: true });
    if ("error" in checked) {
      res.status(400).json({ message: checked.error });
      return;
    }
    const { input, ...facts } = checked;
    res.status(200).json({ data: { ...input, kind_name: OT_KIND_NAMES[input.kind], timing_name: timingName(input.timing), ...facts } });
  } catch (error) {
    sendError(res, error, "Error checking overtime request");
  }
};

/** POST /overtime/me/request { work_date, start_time, end_time, reason } — ສົ່ງຄຳຂໍ → ຫົວໜ້າທີມ (ມີ) ຫຼື ຜູ້ມີສິດອະນຸມັດ */
export const createMyOvertimeRequest = async (req: Request, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    if (!(await loadPayrollSettings()).ot_request_enabled) {
      res.status(400).json({ message: "ບໍລິສັດປິດການຂໍ OT ຜ່ານແອັບ — ຕິດຕໍ່ HR" });
      return;
    }
    const checked = await checkInput(me, req.body || {}, { staff: true });
    if ("error" in checked) {
      res.status(400).json({ message: checked.error });
      return;
    }
    const { input } = checked;
    if (!input.reason) {
      res.status(400).json({ message: "ກະລຸນາບອກເຫດຜົນ / ວຽກທີ່ເຮັດ OT" });
      return;
    }
    const lead = await teamLeadOf(me);
    const now = new Date();
    const row = await OvertimeRequest.create({
      ...input, reason: input.reason, employee_id: me._uuid, status: REQ_PENDING,
      lead_id: lead?._uuid ?? null, lead_status: lead ? LEAD_WAITING : null, createdAt: now, updatedAt: now,
    });
    const body = [summaryLine(row), `${timingName(row.timing)}: ${row.reason}`].join("\n");
    if (lead) {
      await notify([{
        employee_id: lead._uuid, type: "approval", title: `⏱️ ${fullName(me)} (ລູກທີມ) ຂໍ OT`, body, ref: `approve:overtime:${row._uuid}`, createdbyid: null, push: true,
      }]).catch((error) => console.error("notify lead ot", error));
    } else {
      await notifyApprovers("overtime", me._uuid, row._uuid, `⏱️ ${fullName(me)} ຂໍ OT`, body);
    }
    const saved = await findFull(row._uuid);
    res.status(201).json({
      message: `ສົ່ງຄຳຂໍ OT ແລ້ວ — ${lead ? `ລໍຫົວໜ້າທີມ (${fullName(lead)}) ອະນຸມັດ ແລ້ວຈຶ່ງໄປ HR` : "ລໍຖ້າ HR ອະນຸມັດ"}`,
      data: (await present([saved ?? row]))[0],
    });
  } catch (error) {
    sendError(res, error, "Error creating overtime request");
  }
};

/** PUT /overtime/me/request/cancel/:id — ຍົກເລີກຄຳຂໍທີ່ຍັງລໍຖ້າ */
export const cancelMyOvertimeRequest = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    const row = await findFull(Number(decodeId(req)) || 0);
    if (!row || Number(row.employee_id) !== Number(me._uuid)) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
      return;
    }
    if (Number(row.status) !== REQ_PENDING) {
      res.status(400).json({ message: "ຄຳຂໍນີ້ຕັດສິນແລ້ວ — ຍົກເລີກບໍ່ໄດ້" });
      return;
    }
    await row.update({ status: REQ_CANCELLED, updatedAt: new Date() });
    res.status(200).json({ message: "ຍົກເລີກຄຳຂໍ OT ແລ້ວ", data: (await present([row]))[0] });
  } catch (error) {
    sendError(res, error, "Error cancelling overtime request");
  }
};

// ================= ອະນຸມັດ (HR ເວັບ / ຜູ້ມີສິດໃນ app)

/**
 * ອະນຸມັດຂັ້ນສຸດທ້າຍ: ກວດຄືນ (ເວລາທີ່ HR ປັບໄດ້) → ສ້າງ OT (ຈ່າຍຕາມອັດຕາ) + ປິດຄຳຂໍ ໃນ transaction ດຽວ → ເງິນເດືອນຮ່າງຄິດໃໝ່ + ແຈ້ງຜູ້ຂໍ.
 * ຄືນ null = ສຳເລັດ, ຂໍ້ຄວາມ = ບໍ່ໄດ້ເຮັດຫຍັງ
 */
const finalizeOt = async (
  id: number, actor: number | null, note: string | null, override: { start_time?: unknown; end_time?: unknown; kind?: unknown } | null, leadSelf: number | null,
): Promise<string | null> => {
  const row = await OvertimeRequest.findByPk(id);
  if (!row || Number(row.status) !== REQ_PENDING) return row ? "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບຄຳຂໍ";
  const viaLead = Number(row.lead_status) === LEAD_WAITING;
  if (viaLead && (!leadSelf || Number(row.lead_id) !== leadSelf)) return "ລໍຫົວໜ້າທີມອະນຸມັດກ່ອນ — HR ຕັດສິນໄດ້ຫຼັງຫົວໜ້າທີມອະນຸມັດ";
  const emp = await Employee.findByPk(row.employee_id, { attributes: employeeAttributes });
  if (!emp) return "ບໍ່ພົບພະນັກງານ";
  const wantedKind = Number(override?.kind) || null;
  if (wantedKind && !OT_KIND_NAMES[wantedKind]) return "ປະເພດ OT ບໍ່ຖືກຕ້ອງ";
  const checked = await checkInput(emp, {
    work_date: row.work_date,
    start_time: override?.start_time || row.start_time,
    end_time: override?.end_time || row.end_time,
    reason: row.reason,
  }, { staff: false, exceptId: row._uuid, keepKind: wantedKind ?? (override?.start_time || override?.end_time ? null : Number(row.kind)) });
  if ("error" in checked) return checked.error;
  const { input } = checked;
  const now = new Date();
  const t = await OvertimeRequest.sequelize!.transaction();
  try {
    const locked = await OvertimeRequest.findByPk(row._uuid, { transaction: t, lock: t.LOCK.UPDATE });
    if (!locked || Number(locked.status) !== REQ_PENDING) {
      await t.rollback();
      return "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ";
    }
    const ot = await Overtime.create({
      employee_id: row.employee_id, work_date: input.work_date, start_time: input.start_time, end_time: input.end_time, hours: input.hours,
      kind: input.kind, pay_type: OT_PAY_RATE, amount: 0, note: `ຄຳຂໍຈາກແອັບ: ${row.reason}`.slice(0, 255), createdbyid: actor, updatedbyid: actor,
    }, { transaction: t });
    await locked.update({
      start_time: input.start_time, end_time: input.end_time, hours: input.hours, kind: input.kind,
      status: REQ_APPROVED, reviewedbyid: actor, reviewedAt: now, review_note: note, overtime_id: ot._uuid, updatedAt: now,
      ...(viaLead ? { lead_status: LEAD_APPROVED, lead_note: note, lead_at: now } : {}),
    }, { transaction: t });
    await t.commit();
  } catch (error) {
    await t.rollback();
    throw error;
  }
  await syncDraftPayrollForDates([input.work_date], [Number(row.employee_id)]);
  const saved = (await OvertimeRequest.findByPk(row._uuid))!;
  await notifyRequester(saved, "ອະນຸມັດ OT ແລ້ວ ✅", [note, "ເຂົ້າເງິນເດືອນຂອງຮອບນີ້"].filter(Boolean).join(" · "), actor);
  return null;
};

/** ປະຕິເສດ (ຂັ້ນໃດກໍໄດ້ທີ່ຕົນມີສິດ) — byLead = ຫົວໜ້າທີມປະຕິເສດ */
const rejectOt = async (row: OvertimeRequest, actor: number | null, note: string | null, byLead: boolean) => {
  const now = new Date();
  await row.update({
    status: REQ_REJECTED, review_note: note, reviewedAt: now, updatedAt: now,
    ...(byLead ? { lead_status: LEAD_REJECTED, lead_note: note, lead_at: now } : { reviewedbyid: actor }),
  });
  await notifyRequester(row, byLead ? "ຫົວໜ້າທີມບໍ່ອະນຸມັດຄຳຂໍ OT" : "ຄຳຂໍ OT ບໍ່ໄດ້ຮັບອະນຸມັດ", note, actor);
};

/** POST /overtime/request/fetch { year, status? } — ຄຳຂໍ OT ຂອງປີ (ວັນທີ OT) + ສະແກນຂອງມື້ນັ້ນ + ຈຳນວນຕາມສະຖານະ */
export const getOvertimeRequests = async (req: Request, res: Response) => {
  try {
    const year = /^\d{4}$/.test(String(req.body?.year ?? "")) ? String(req.body.year) : nowLao().format("YYYY");
    const status = Number(req.body?.status) || 0;
    const where = { work_date: { [Op.between]: [`${year}-01-01`, `${year}-12-31`] } };
    const [rows, counts] = await Promise.all([
      OvertimeRequest.findAll({
        where: { ...where, ...(REQ_STATUSES.includes(status) ? { status } : {}) },
        include: [personInclude, chainLeadInclude],
        order: [["status", "ASC"], ["work_date", "DESC"], ["_uuid", "DESC"]],
        limit: 2000,
      }),
      OvertimeRequest.findAll({ where, attributes: ["status"], raw: true }),
    ]);
    const countOf = (s: number) => counts.filter((c: any) => Number(c.status) === s).length;
    res.status(200).json({
      year,
      data: await present(rows, true),
      summary: { pending: countOf(REQ_PENDING), approved: countOf(REQ_APPROVED), rejected: countOf(REQ_REJECTED), cancelled: countOf(REQ_CANCELLED) },
    });
  } catch (error) {
    sendError(res, error, "Error getting overtime requests");
  }
};

/** PUT /overtime/request/approve/:id { note?, start_time?, end_time?, kind? } — HR (ສິດແກ້ໄຂ) ອະນຸມັດ: ປັບເວລາ / ປະເພດ ໄດ້ */
export const approveOvertimeRequest = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const body = req.body || {};
    const actor = Number(actorOf(req)) || null;
    const problem = await finalizeOt(Number(decodeId(req)) || 0, actor, textOf(body.note, 255), body, Number((req as any).leadSelf) || null);
    if (problem) {
      res.status(400).json({ message: problem });
      return;
    }
    const saved = await findFull(Number(decodeId(req)));
    res.status(200).json({ message: "ອະນຸມັດ OT ແລ້ວ — ບັນທຶກເຂົ້າລາຍການ OT ແລະ ເງິນເດືອນຮ່າງແລ້ວ", data: saved ? (await present([saved], true))[0] : null });
  } catch (error) {
    sendError(res, error, "Error approving overtime request");
  }
};

/** PUT /overtime/request/reject/:id { note? } — HR ປະຕິເສດ (ຫຼັງຫົວໜ້າທີມ) */
export const rejectOvertimeRequest = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await findFull(Number(decodeId(req)) || 0);
    if (!row || Number(row.status) !== REQ_PENDING) {
      res.status(400).json({ message: row ? "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບຄຳຂໍ" });
      return;
    }
    if (Number(row.lead_status) === LEAD_WAITING) {
      res.status(400).json({ message: "ລໍຫົວໜ້າທີມອະນຸມັດກ່ອນ — HR ຕັດສິນໄດ້ຫຼັງຫົວໜ້າທີມອະນຸມັດ" });
      return;
    }
    await rejectOt(row, Number(actorOf(req)) || null, textOf(req.body?.note, 255), false);
    res.status(200).json({ message: "ບໍ່ອະນຸມັດຄຳຂໍ OT ແລ້ວ", data: (await present([row], true))[0] });
  } catch (error) {
    sendError(res, error, "Error rejecting overtime request");
  }
};

// ================= ອະນຸມັດໃນ app (approvalController)

/** ລາຍການອະນຸມັດຂອງ app (ຮູບແບບດຽວກັບປະເພດອື່ນ) */
const approvalItems = async (rows: OvertimeRequest[], viewer: ChainWho) => {
  const [names, scanOf] = await Promise.all([
    reviewerNames(rows.map((r) => r.reviewedbyid)),
    scansFor(rows.filter((r) => Number(r.status) === REQ_PENDING).map((r) => ({ employee_id: Number(r.employee_id), work_date: String(r.work_date) }))),
  ]);
  return rows.map((row) => {
    const r: any = row.get({ plain: true });
    const who = whoFor(viewer, r);
    const pending = Number(r.status) === REQ_PENDING;
    const lines = [`${dayText(r.work_date)} · ${r.start_time}–${r.end_time} (${hoursText(Number(r.hours) || 0)})`, `${OT_KIND_NAMES[Number(r.kind)] ?? ""} · ${timingName(r.timing)}`];
    const warn: string[] = [];
    if (pending) {
      const scan = scanOf({ employee_id: Number(r.employee_id), work_date: String(r.work_date) });
      if (scan) lines.push(`ສະແກນມື້ນັ້ນ: ${scan.in ?? "—"} – ${scan.out ?? "—"}`);
      else if (Number(r.timing) === OT_TIMING_AFTER) warn.push("ບໍ່ມີສະແກນເຂົ້າວຽກຂອງມື້ນີ້");
      if (Number(r.lead_status) === LEAD_WAITING && Number(r.lead_id) === who.me && who.hr) lines.push("ທ່ານເປັນຫົວໜ້າທີມຂອງຄົນນີ້ — ອະນຸມັດເທື່ອດຽວ ໄດ້ທັງຂັ້ນຫົວໜ້າ ແລະ HR");
    }
    if (Number(r.lead_status) === LEAD_APPROVED) lines.push(`✓ ຫົວໜ້າທີມ${r.lead ? ` (${fullName(r.lead)})` : ""} ອະນຸມັດແລ້ວ${r.lead_note ? `: ${r.lead_note}` : ""}`);
    if (!pending) lines.push(stageText(r));
    const e = r.employee ?? {};
    return {
      _uuid: r._uuid,
      kind: "overtime",
      state: chainState(r, who),
      title: `OT ${hoursText(Number(r.hours) || 0)}`,
      lines,
      warn,
      locked: lockedFor(r, who),
      reason: r.reason ?? null,
      files: [],
      created_at: r.createdAt,
      reviewed_at: r.reviewedAt ?? r.lead_at ?? null,
      review_note: r.review_note ?? r.lead_note ?? null,
      reviewer: names.get(Number(r.reviewedbyid)) ?? (r.lead ? fullName(r.lead) : null),
      person: {
        _uuid: e._uuid, emp_code: e.emp_code, name: fullName(e), profile_url: chainPerson(e)?.profile_url ?? null,
        department: e.department?.depart_name ?? null, position: e.position?.position_name ?? null,
      },
    };
  });
};

export const otApproval = {
  /** ເປັນຫົວໜ້າທີມຂອງຄຳຂໍ OT ໃດໜຶ່ງ (ເຄີຍ / ລໍຢູ່) */
  asked: async (me: number) => !!(await OvertimeRequest.findOne({ where: { lead_id: me }, attributes: ["_uuid"] })),
  count: async (who: ChainWho) => {
    const q = chainQueries(who, false);
    return (await Promise.all(q.countWheres.map((where) => OvertimeRequest.count({ where })))).reduce((a, b) => a + b, 0);
  },
  list: async (who: ChainWho) => {
    const q = chainQueries(who, false);
    const include = [personInclude, chainLeadInclude];
    const [pending, recent] = await Promise.all([
      OvertimeRequest.findAll({ where: q.pendingWhere, include, order: [["createdAt", "ASC"], ["_uuid", "ASC"]] }),
      OvertimeRequest.findAll({ where: q.recentWhere, include, order: [["updatedAt", "DESC"], ["_uuid", "DESC"]], limit: q.limit }),
    ]);
    return { pending: await approvalItems(pending, who), recent: await approvalItems(recent, who) };
  },
  /** ອະນຸມັດ / ປະຕິເສດ ໃນ app: ຂັ້ນຫົວໜ້າທີມ (ລໍຂ້ອຍ) ຫຼື ຂັ້ນສຸດທ້າຍ (ມີສິດ) — ຫົວໜ້າທີມທີ່ມີສິດນຳ = ເທື່ອດຽວທັງສອງຂັ້ນ */
  decide: async (id: number, viewer: ChainWho, approve: boolean, note: string | null): Promise<{ code: number; message: string }> => {
    const row = await findFull(id);
    if (!row) return { code: 404, message: "ບໍ່ພົບຄຳຂໍ" };
    const who = whoFor(viewer, row as any);
    if (Number(row.employee_id) === who.me) return { code: 403, message: "ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້" };
    const stage = stageOf(row);
    if (stage === "done") return { code: 400, message: "ຄຳຂໍນີ້ຕັດສິນແລ້ວ" };
    const asLead = stage === "lead" && Number(row.lead_id) === who.me;
    if (!asLead && !(stage === "hr" && who.hr && who.userId)) return { code: 403, message: lockedFor(row, who) ?? "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍນີ້" };
    if (!approve) {
      await rejectOt(row, who.userId, note, asLead);
      return { code: 200, message: "ບໍ່ອະນຸມັດຄຳຂໍ OT ແລ້ວ" };
    }
    if (asLead && !(who.hr && who.userId)) {
      const now = new Date();
      await row.update({ lead_status: LEAD_APPROVED, lead_note: note, lead_at: now, updatedAt: now });
      const e: any = (row as any).employee;
      await notifyApprovers("overtime", Number(row.employee_id), row._uuid, `⏱️ ${fullName(e)} ຂໍ OT — ຫົວໜ້າທີມອະນຸມັດແລ້ວ`,
        [summaryLine(row), row.reason, note ? `ຫົວໜ້າ: ${note}` : null].filter(Boolean).join("\n"));
      await notifyRequester(row, "ຫົວໜ້າທີມອະນຸມັດ OT ແລ້ວ — ລໍ HR ອະນຸມັດ", note, null);
      return { code: 200, message: "ອະນຸມັດແລ້ວ — ສົ່ງຕໍ່ໃຫ້ HR ອະນຸມັດສຸດທ້າຍ" };
    }
    const problem = await finalizeOt(row._uuid, who.userId, note, null, asLead ? who.me : null);
    return problem ? { code: 400, message: problem } : { code: 200, message: "ອະນຸມັດ OT ແລ້ວ" };
  },
};
