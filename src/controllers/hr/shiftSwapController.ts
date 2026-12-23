import { Request, Response } from "express";
import moment from "moment";
import { Op } from "sequelize";
import Attendance from "../../models/attendance";
import Employee from "../../models/employee";
import Shift from "../../models/shift";
import { ShiftSwap } from "../../models/overtimeRequest";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { selfEmployee } from "./attendanceController";
import { notify } from "./notificationController";
import { fullName, notifyApprovers, teamLeadOf } from "./approvers";
import { lockedDateChecker } from "./payCycle";
import { PAID_LEAVE, UNPAID_LEAVE, WORKING, atLao, employedOn, nowLao, todayLao } from "./workCalendar";
import { branchOn, hrFeatures, loadSchedule, planOf, shiftRefOf, type DayPlan, type ScheduleEmployee, type ShiftRef } from "./workSchedule";
import { writeRoster } from "./shiftController";
import {
  LEAD_APPROVED, LEAD_REJECTED, LEAD_WAITING, PARTNER_ACCEPTED, PARTNER_DECLINED, PARTNER_WAITING, REQ_APPROVED, REQ_CANCELLED, REQ_PENDING, REQ_REJECTED,
  REQ_STATUSES, chainLeadInclude, chainPerson, chainPersonInclude, chainQueries, chainState, dayText, lockedFor, reviewerNames, stageOf, stageText, textOf, whoFor,
  type ChainWho,
} from "./requestChain";

/**
 * ແລກກະກັບເພື່ອນ ມື້ດຽວກັນ (ຜູ້ໃຊ້ເລືອກ 22/12/2026) — ສະເພາະບໍລິສັດທີ່ເປີດໃຊ້ກະ: ຜູ້ຂໍເລືອກວັນທີ + ເພື່ອນທີ່ກະຕ່າງກັນ (ຫຼື ເພື່ອນພັກ = ມາແທນ)
 * → ເພື່ອນຕອບຮັບໃນ app → ຫົວໜ້າທີມຂອງຜູ້ຂໍ → ຜູ້ມີສິດ approve_overtime (app) / HR (ເວັບ) → ຕາຕະລາງກະຂອງທັງສອງປ່ຽນ (writeRoster).
 * ແລກໄດ້: ມື້ນີ້ (ກະຍັງບໍ່ເລີ່ມ) ຫາ 31 ມື້ລ່ວງໜ້າ; ທັງສອງຕ້ອງມີກະ ຫຼື ເປັນມື້ພັກປະຈຳ (ບໍ່ແມ່ນວັນພັກທົ່ວບໍລິສັດ), ບໍ່ມີກະເພີ່ມ,
 * ບໍ່ໄດ້ສະແກນ / ລາພັກ ມື້ນັ້ນ, ສາຂາດຽວກັນ (ບໍລິສັດເປີດສາຂາ), ບໍ່ມີຄຳຂໍແລກກະອື່ນທີ່ລໍຢູ່ຂອງມື້ນັ້ນ. ກະຂອງແຕ່ລະຄົນຕອນຂໍ (my_shift_id /
 * partner_shift_id) ຕ້ອງຍັງຄືເກົ່າຕອນເພື່ອນຮັບ ແລະ ຕອນອະນຸມັດ
 */

const AHEAD_DAYS = 31;
const MY_HISTORY_DAYS = 60;
const employeeAttributes = ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "shift_id", "start_date", "end_date", "work_status", "attendance_mode", "reports_to_id"];
const personInclude = chainPersonInclude("employee");
const partnerInclude = chainPersonInclude("partner");
const fullInclude = [personInclude, partnerInclude, chainLeadInclude];

/** ກະຂອງມື້ (null = ມື້ພັກ) ໃນຮູບແບບຂໍ້ຄວາມ */
const shiftText = (ref: Pick<ShiftRef, "name" | "work_start" | "work_end"> | null) => (ref ? `${ref.name} ${ref.work_start}–${ref.work_end}` : "ມື້ພັກ");

type DayInfo = { emp: Employee; plan: DayPlan; shiftId: number | null; scanned: boolean; leave: boolean; branch: number | null };

/** ແຜນຂອງມື້ + ສະແກນ / ລາພັກ ຂອງຫຼາຍຄົນ (query ດຽວ) */
const dayInfos = async (date: string, people: Employee[]) => {
  const ids = people.map((p) => Number(p._uuid));
  const [sched, scans] = await Promise.all([
    loadSchedule(date, date, ids),
    Attendance.findAll({ where: { work_date: date, employee_id: { [Op.in]: ids } }, attributes: ["employee_id", "check_in", "status", "half_leave"], raw: true }),
  ]);
  const scanOf = new Map(scans.map((s: any) => [Number(s.employee_id), s]));
  return new Map(people.map((emp) => {
    const plan = planOf(sched, emp as unknown as ScheduleEmployee, date);
    const s: any = scanOf.get(Number(emp._uuid));
    return [Number(emp._uuid), {
      emp,
      plan,
      shiftId: plan.workday ? plan.shift?._uuid ?? null : null,
      scanned: !!s?.check_in,
      leave: !!s && [PAID_LEAVE, UNPAID_LEAVE].includes(Number(s.status)),
      branch: branchOn(sched, emp as unknown as ScheduleEmployee, date),
    } as DayInfo];
  }));
};

/** ຄົນນີ້ແລກກະໃນມື້ນີ້ໄດ້ບໍ່ — ຂໍ້ຄວາມ = ເຫດຜົນທີ່ບໍ່ໄດ້ */
const blockOf = (info: DayInfo, date: string) => {
  if (!employedOn(info.emp as any, date) || Number(info.emp.work_status) !== WORKING) return "ບໍ່ໄດ້ເຮັດວຽກໃນມື້ນີ້";
  if (info.plan.holiday) return `ວັນພັກທົ່ວບໍລິສັດ (${info.plan.holiday})`;
  if (info.plan.workday && !info.plan.shift) return "ບໍ່ມີກະ (ເຮັດວຽກເວລາປົກກະຕິ)";
  if (info.plan.extra) return "ມີກະເພີ່ມໃນມື້ນີ້ — ໃຫ້ HR ແກ້ໃນຕາຕະລາງກະ";
  if (info.leave) return "ລາພັກໃນມື້ນີ້";
  if (info.scanned) return "ສະແກນເຂົ້າວຽກແລ້ວ";
  if (date === todayLao() && info.plan.shift && nowLao().toDate() >= atLao(date, info.plan.shift.work_start)) return `ກະ ${info.plan.shift.name} ເລີ່ມແລ້ວ`;
  return null;
};

/** ວັນທີທີ່ແລກໄດ້ (ມື້ນີ້ – 31 ມື້) ແລະ ຮອບເງິນເດືອນຍັງບໍ່ຈ່າຍ */
const dateProblem = async (date: string | null) => {
  if (!date) return "ກະລຸນາເລືອກວັນທີ";
  const today = todayLao();
  if (date < today) return "ແລກກະໄດ້ສະເພາະມື້ນີ້ ແລະ ມື້ຕໍ່ໄປ";
  if (date > moment(today).add(AHEAD_DAYS, "days").format("YYYY-MM-DD")) return `ແລກກະລ່ວງໜ້າໄດ້ບໍ່ເກີນ ${AHEAD_DAYS} ມື້`;
  if ((await lockedDateChecker())(date)) return `ວັນທີ ${dayText(date)} ຢູ່ໃນຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ`;
  return null;
};

/** ຄຳຂໍແລກກະທີ່ລໍຢູ່ຂອງມື້ນີ້ ທີ່ມີຄົນເຫຼົ່ານີ້ຢູ່ນຳ */
const busyIds = async (date: string, ids: number[], exceptId?: number) => {
  const rows = await ShiftSwap.findAll({
    where: {
      work_date: date, status: REQ_PENDING, ...(exceptId ? { _uuid: { [Op.ne]: exceptId } } : {}),
      [Op.or]: [{ employee_id: { [Op.in]: ids } }, { partner_id: { [Op.in]: ids } }],
    },
    attributes: ["employee_id", "partner_id"],
    raw: true,
  });
  return new Set(rows.flatMap((r: any) => [Number(r.employee_id), Number(r.partner_id)]));
};

/**
 * ກວດຄູ່ແລກກະ (ສົ່ງຄຳຂໍ / ເພື່ອນຮັບ / ອະນຸມັດ): ທັງສອງແລກໄດ້, ສາຂາດຽວກັນ, ກະຕ່າງກັນ, ບໍ່ມີຄຳຂໍອື່ນ;
 * snapshot = ກະຕອນຂໍ (ຕອນຮັບ / ອະນຸມັດ ຕ້ອງຍັງຄືເກົ່າ)
 */
const checkPair = async (date: string, meId: number, partnerId: number, opts: { snapshot?: { mine: number | null; partner: number | null }; exceptId?: number }) => {
  if (meId === partnerId) return { error: "ເລືອກເພື່ອນທີ່ຈະແລກກະ" };
  const problem = await dateProblem(date);
  if (problem) return { error: problem };
  if (!(await hrFeatures()).useShifts) return { error: "ບໍລິສັດບໍ່ໄດ້ໃຊ້ກະ — ແລກກະບໍ່ໄດ້" };
  const people = await Employee.findAll({ where: { _uuid: { [Op.in]: [meId, partnerId] } }, attributes: employeeAttributes });
  if (people.length !== 2) return { error: "ບໍ່ພົບພະນັກງານ" };
  const infos = await dayInfos(date, people);
  const mine = infos.get(meId)!;
  const theirs = infos.get(partnerId)!;
  const myBlock = blockOf(mine, date);
  if (myBlock) return { error: `ຜູ້ຂໍ: ${myBlock}` };
  const theirBlock = blockOf(theirs, date);
  if (theirBlock) return { error: `${fullName(theirs.emp)}: ${theirBlock}` };
  if (mine.branch !== theirs.branch) return { error: "ແລກກະໄດ້ສະເພາະເພື່ອນສາຂາດຽວກັນ" };
  if (mine.shiftId === theirs.shiftId) return { error: "ກະຂອງມື້ນີ້ຄືກັນ — ບໍ່ມີຫຍັງໃຫ້ແລກ" };
  if (opts.snapshot && (mine.shiftId !== opts.snapshot.mine || theirs.shiftId !== opts.snapshot.partner)) {
    return { error: "ຕາຕະລາງກະຂອງມື້ນີ້ປ່ຽນແລ້ວ — ໃຫ້ຂໍແລກກະໃໝ່" };
  }
  const busy = await busyIds(date, [meId, partnerId], opts.exceptId);
  if (busy.has(meId)) return { error: "ມີຄຳຂໍແລກກະຂອງມື້ນີ້ທີ່ລໍຢູ່ແລ້ວ" };
  if (busy.has(partnerId)) return { error: `${fullName(theirs.emp)} ມີຄຳຂໍແລກກະຂອງມື້ນີ້ທີ່ລໍຢູ່ແລ້ວ` };
  return { mine, theirs };
};

const shiftRefs = async (ids: unknown[]) => {
  const unique = [...new Set(ids.map(Number).filter((id) => id > 0))];
  const rows = unique.length ? await Shift.findAll({ where: { _uuid: { [Op.in]: unique } } }) : [];
  return new Map(rows.map((s) => [s._uuid, shiftRefOf(s)]));
};

const present = async (rows: ShiftSwap[], me?: number) => {
  const [names, shifts] = await Promise.all([
    reviewerNames(rows.map((r) => r.reviewedbyid)),
    shiftRefs(rows.flatMap((r) => [r.my_shift_id, r.partner_shift_id])),
  ]);
  return rows.map((row) => {
    const r: any = row.get({ plain: true });
    const partnerName = r.partner ? fullName(r.partner) : null;
    return {
      _uuid: r._uuid,
      work_date: r.work_date,
      employee_id: r.employee_id,
      partner_id: r.partner_id,
      employee: chainPerson(r.employee),
      partner: chainPerson(r.partner),
      my_shift: r.my_shift_id ? shifts.get(Number(r.my_shift_id)) ?? null : null,
      partner_shift: r.partner_shift_id ? shifts.get(Number(r.partner_shift_id)) ?? null : null,
      reason: r.reason,
      partner_status: Number(r.partner_status),
      partner_note: r.partner_note ?? null,
      partner_at: r.partner_at ?? null,
      status: Number(r.status),
      stage: stageOf(r),
      stage_text: stageText(r, partnerName),
      lead_status: r.lead_status ?? null,
      lead_name: r.lead ? fullName(r.lead) : null,
      lead_note: r.lead_note ?? null,
      lead_at: r.lead_at ?? null,
      reviewer: names.get(Number(r.reviewedbyid)) ?? null,
      reviewedAt: r.reviewedAt ?? null,
      review_note: r.review_note ?? null,
      createdAt: r.createdAt,
      ...(me ? { role: Number(r.employee_id) === me ? "requester" : "partner" } : {}),
    };
  });
};

const findFull = (id: number) => ShiftSwap.findByPk(id, { include: fullInclude });

/** ຂໍ້ຄວາມສະຫຼຸບ: ວັນທີ + ໃຜໄດ້ກະໃດ */
const swapLines = async (row: ShiftSwap) => {
  const shifts = await shiftRefs([row.my_shift_id, row.partner_shift_id]);
  const mine = row.my_shift_id ? shifts.get(Number(row.my_shift_id)) ?? null : null;
  const theirs = row.partner_shift_id ? shifts.get(Number(row.partner_shift_id)) ?? null : null;
  const a = fullName((row as any).employee) || "ຜູ້ຂໍ";
  const b = fullName((row as any).partner) || "ເພື່ອນ";
  return [dayText(row.work_date), `${a}: ${shiftText(mine)} → ${shiftText(theirs)}`, `${b}: ${shiftText(theirs)} → ${shiftText(mine)}`];
};

const notifyPeople = (ids: number[], title: string, lines: (string | null | undefined)[], row: ShiftSwap, actor: number | null, push = true) =>
  notify([...new Set(ids)].map((employee_id) => ({
    employee_id, type: "swap", title, body: lines.filter(Boolean).join("\n"), ref: `swap:${row._uuid}`, createdbyid: actor, push,
  }))).catch((error) => console.error("notify swap", error));

/** ຄຳຂໍພ້ອມໃຫ້ຂັ້ນຕໍ່ໄປ (ເພື່ອນຮັບແລ້ວ): ແຈ້ງຫົວໜ້າທີມ ຫຼື ຜູ້ມີສິດອະນຸມັດ */
const askNextStep = async (row: ShiftSwap) => {
  const lines = await swapLines(row);
  const body = [...lines, row.reason].filter(Boolean).join("\n");
  const name = fullName((row as any).employee);
  if (Number(row.lead_status) === LEAD_WAITING && row.lead_id) {
    await notify([{
      employee_id: Number(row.lead_id), type: "approval", title: `🔄 ${name} (ລູກທີມ) ຂໍແລກກະ`, body, ref: `approve:swap:${row._uuid}`, createdbyid: null, push: true,
    }]).catch((error) => console.error("notify lead swap", error));
  } else {
    await notifyApprovers("swap", Number(row.employee_id), row._uuid, `🔄 ${name} ຂໍແລກກະ`, body);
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

/** GET /swap/me — ຄຳຂໍແລກກະທີ່ລໍຂ້ອຍຕອບ (incoming) + ຂອງຂ້ອຍທັງໝົດ (60 ມື້); enabled = ບໍລິສັດໃຊ້ກະ */
export const getMySwaps = async (req: Request, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    const since = moment(todayLao()).subtract(MY_HISTORY_DAYS, "days").format("YYYY-MM-DD");
    const [features, rows] = await Promise.all([
      hrFeatures(),
      ShiftSwap.findAll({
        where: { work_date: { [Op.gte]: since }, [Op.or]: [{ employee_id: me._uuid }, { partner_id: me._uuid }] },
        include: fullInclude,
        order: [["work_date", "DESC"], ["_uuid", "DESC"]],
        limit: 200,
      }),
    ]);
    const data = await present(rows, Number(me._uuid));
    res.status(200).json({
      enabled: features.useShifts,
      incoming: data.filter((r) => r.role === "partner" && r.status === REQ_PENDING && r.partner_status === PARTNER_WAITING),
      data,
      ahead_days: AHEAD_DAYS,
    });
  } catch (error) {
    sendError(res, error, "Error getting my shift swaps");
  }
};

/** GET /swap/me/options?date= — ກະຂອງຂ້ອຍໃນມື້ນັ້ນ + ເພື່ອນທີ່ແລກໄດ້ (ກະຕ່າງກັນ / ມື້ພັກ) */
export const getMySwapOptions = async (req: Request, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    const date = toDateOnly(req.query.date);
    const fail = (message: string) => res.status(400).json({ message });
    const problem = await dateProblem(date);
    if (problem) return fail(problem);
    if (!(await hrFeatures()).useShifts) return fail("ບໍລິສັດບໍ່ໄດ້ໃຊ້ກະ — ແລກກະບໍ່ໄດ້");
    const people = await Employee.findAll({
      where: { work_status: WORKING },
      attributes: employeeAttributes,
      include: personInclude.include,
      order: [["first_name", "ASC"]],
    });
    const infos = await dayInfos(date!, people);
    const mine = infos.get(Number(me._uuid));
    if (!mine) return fail("ບໍ່ພົບຂໍ້ມູນຂອງທ່ານ");
    const myBlock = blockOf(mine, date!);
    if (myBlock) return fail(`ແລກກະມື້ນີ້ບໍ່ໄດ້: ${myBlock}`);
    const busy = await busyIds(date!, people.map((p) => Number(p._uuid)));
    if (busy.has(Number(me._uuid))) return fail("ທ່ານມີຄຳຂໍແລກກະຂອງມື້ນີ້ທີ່ລໍຢູ່ແລ້ວ");
    const options = [...infos.values()]
      .filter((x) => Number(x.emp._uuid) !== Number(me._uuid) && x.branch === mine.branch && x.shiftId !== mine.shiftId
        && !busy.has(Number(x.emp._uuid)) && !blockOf(x, date!))
      .map((x) => ({ employee: chainPerson(x.emp.get({ plain: true })), shift: x.shiftId ? x.plan.shift : null }))
      .sort((a, b) => (a.shift?.work_start ?? "99").localeCompare(b.shift?.work_start ?? "99"));
    res.status(200).json({ date, mine: { shift: mine.shiftId ? mine.plan.shift : null }, options });
  } catch (error) {
    sendError(res, error, "Error getting swap options");
  }
};

/** POST /swap/me { work_date, partner_id, reason } — ຂໍແລກກະ → ແຈ້ງເພື່ອນໃຫ້ຕອບຮັບ */
export const createMySwap = async (req: Request, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    const body = req.body || {};
    const date = toDateOnly(body.work_date);
    const reason = textOf(body.reason, 500);
    const fail = (message: string) => res.status(400).json({ message });
    if (!reason) return fail("ກະລຸນາບອກເຫດຜົນທີ່ຂໍແລກກະ");
    const pair = await checkPair(date ?? "", Number(me._uuid), Number(body.partner_id) || 0, {});
    if ("error" in pair) return fail(pair.error!);
    const lead = await teamLeadOf(me);
    const now = new Date();
    const row = await ShiftSwap.create({
      employee_id: me._uuid, partner_id: pair.theirs.emp._uuid, work_date: date, my_shift_id: pair.mine.shiftId, partner_shift_id: pair.theirs.shiftId,
      reason, partner_status: PARTNER_WAITING, status: REQ_PENDING, lead_id: lead?._uuid ?? null, lead_status: lead ? LEAD_WAITING : null,
      createdAt: now, updatedAt: now,
    });
    const saved = (await findFull(row._uuid))!;
    await notifyPeople([Number(pair.theirs.emp._uuid)], `🔄 ${fullName(me)} ຂໍແລກກະກັບທ່ານ`, [...(await swapLines(saved)), reason, "ເປີດແອັບເພື່ອຕອບຮັບ"], saved, null);
    res.status(201).json({ message: `ສົ່ງຄຳຂໍແລ້ວ — ລໍ ${fullName(pair.theirs.emp)} ຕອບຮັບ`, data: (await present([saved], Number(me._uuid)))[0] });
  } catch (error) {
    sendError(res, error, "Error creating shift swap");
  }
};

/** PUT /swap/me/answer/:id { accept, note? } — ເພື່ອນຕອບ: ຮັບ = ສົ່ງຕໍ່ຫົວໜ້າທີມ / HR, ບໍ່ຮັບ = ຈົບ */
export const answerMySwap = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const me = await selfOf(req, res);
    if (!me) return;
    const row = await findFull(Number(decodeId(req)) || 0);
    if (!row || Number(row.partner_id) !== Number(me._uuid)) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
      return;
    }
    if (Number(row.status) !== REQ_PENDING || Number(row.partner_status) !== PARTNER_WAITING) {
      res.status(400).json({ message: "ຄຳຂໍນີ້ຕອບແລ້ວ ຫຼື ຖືກຍົກເລີກແລ້ວ" });
      return;
    }
    const accept = Number(req.body?.accept) === 1 || req.body?.accept === true;
    const note = textOf(req.body?.note, 255);
    const now = new Date();
    if (!accept) {
      await row.update({ partner_status: PARTNER_DECLINED, partner_note: note, partner_at: now, status: REQ_REJECTED, updatedAt: now });
      await notifyPeople([Number(row.employee_id)], `${fullName(me)} ບໍ່ຮັບການແລກກະ`, [...(await swapLines(row)), note], row, null);
      res.status(200).json({ message: "ບໍ່ຮັບການແລກກະແລ້ວ", data: (await present([row], Number(me._uuid)))[0] });
      return;
    }
    const pair = await checkPair(String(row.work_date), Number(row.employee_id), Number(row.partner_id), {
      snapshot: { mine: row.my_shift_id ?? null, partner: row.partner_shift_id ?? null }, exceptId: row._uuid,
    });
    if ("error" in pair) {
      res.status(400).json({ message: pair.error });
      return;
    }
    await row.update({ partner_status: PARTNER_ACCEPTED, partner_note: note, partner_at: now, updatedAt: now });
    await askNextStep(row);
    await notifyPeople([Number(row.employee_id)], `${fullName(me)} ຮັບການແລກກະແລ້ວ`, [...(await swapLines(row)), `ຕໍ່ໄປ: ${stageText(row)}`], row, null);
    res.status(200).json({ message: `ຮັບແລ້ວ — ${stageText(row)}`, data: (await present([row], Number(me._uuid)))[0] });
  } catch (error) {
    sendError(res, error, "Error answering shift swap");
  }
};

/** PUT /swap/me/cancel/:id — ຜູ້ຂໍຍົກເລີກ (ຍັງລໍຢູ່) */
export const cancelMySwap = async (req: Request<{ id: string }>, res: Response) => {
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
    await notifyPeople([Number(row.partner_id)], `${fullName(me)} ຍົກເລີກການຂໍແລກກະ`, await swapLines(row), row, null, false);
    res.status(200).json({ message: "ຍົກເລີກຄຳຂໍແລກກະແລ້ວ", data: (await present([row], Number(me._uuid)))[0] });
  } catch (error) {
    sendError(res, error, "Error cancelling shift swap");
  }
};

// ================= ອະນຸມັດ (HR ເວັບ / ຜູ້ມີສິດໃນ app)

/**
 * ອະນຸມັດຂັ້ນສຸດທ້າຍ: ກວດຄູ່ຄືນ (ກະຕ້ອງຍັງຄືຕອນຂໍ) → ຈອງຄຳຂໍ (ລໍຖ້າ → ອະນຸມັດ) → ຂຽນຕາຕະລາງກະຂອງທັງສອງ;
 * ຂຽນບໍ່ໄດ້ = ຄືນຄຳຂໍເປັນລໍຖ້າ. ຄືນ null = ສຳເລັດ
 */
const finalizeSwap = async (id: number, actor: number | null, note: string | null, leadSelf: number | null): Promise<string | null> => {
  const row = await findFull(id);
  if (!row) return "ບໍ່ພົບຄຳຂໍ";
  const stage = stageOf(row);
  if (stage === "done") return "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ";
  if (stage === "partner") return "ລໍເພື່ອນຕອບຮັບກ່ອນ";
  const viaLead = stage === "lead";
  if (viaLead && (!leadSelf || Number(row.lead_id) !== leadSelf)) return "ລໍຫົວໜ້າທີມອະນຸມັດກ່ອນ — HR ຕັດສິນໄດ້ຫຼັງຫົວໜ້າທີມອະນຸມັດ";
  const pair = await checkPair(String(row.work_date), Number(row.employee_id), Number(row.partner_id), {
    snapshot: { mine: row.my_shift_id ?? null, partner: row.partner_shift_id ?? null }, exceptId: row._uuid,
  });
  if ("error" in pair) return pair.error!;
  const shifts = await Shift.findAll({ where: { _uuid: { [Op.in]: [row.my_shift_id, row.partner_shift_id].filter((x): x is number => !!x) } } });
  const closed = shifts.find((s) => Number(s.status) !== 1);
  if (closed) return `ກະ ${closed.code} ຖືກປິດແລ້ວ — ແລກບໍ່ໄດ້`;

  const now = new Date();
  const [claimed] = await ShiftSwap.update({
    status: REQ_APPROVED, reviewedbyid: actor, reviewedAt: now, review_note: note, updatedAt: now,
    ...(viaLead ? { lead_status: LEAD_APPROVED, lead_note: note, lead_at: now } : {}),
  }, { where: { _uuid: row._uuid, status: REQ_PENDING } });
  if (!claimed) return "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ";
  try {
    const problem = await writeRoster([
      { employee_id: Number(row.employee_id), work_date: String(row.work_date), shift_id: row.partner_shift_id ?? null },
      { employee_id: Number(row.partner_id), work_date: String(row.work_date), shift_id: row.my_shift_id ?? null },
    ], actor, new Map(shifts.map((s) => [s._uuid, s])));
    if (problem) {
      await ShiftSwap.update({ status: REQ_PENDING, reviewedbyid: null, reviewedAt: null, review_note: null }, { where: { _uuid: row._uuid } });
      return problem;
    }
  } catch (error) {
    await ShiftSwap.update({ status: REQ_PENDING, reviewedbyid: null, reviewedAt: null, review_note: null }, { where: { _uuid: row._uuid } });
    throw error;
  }
  await notifyPeople([Number(row.employee_id), Number(row.partner_id)], "ອະນຸມັດການແລກກະແລ້ວ ✅", [...(await swapLines(row)), note, "ຕາຕະລາງກະປ່ຽນແລ້ວ"], row, actor);
  return null;
};

const rejectSwap = async (row: ShiftSwap, actor: number | null, note: string | null, byLead: boolean) => {
  const now = new Date();
  await row.update({
    status: REQ_REJECTED, review_note: note, reviewedAt: now, updatedAt: now,
    ...(byLead ? { lead_status: LEAD_REJECTED, lead_note: note, lead_at: now } : { reviewedbyid: actor }),
  });
  await notifyPeople([Number(row.employee_id), Number(row.partner_id)], byLead ? "ຫົວໜ້າທີມບໍ່ອະນຸມັດການແລກກະ" : "ການແລກກະບໍ່ໄດ້ຮັບອະນຸມັດ",
    [...(await swapLines(row)), note], row, actor);
};

/** POST /swap/fetch { year, status? } — ຄຳຂໍແລກກະຂອງປີ (HR) + ຈຳນວນຕາມສະຖານະ */
export const getShiftSwaps = async (req: Request, res: Response) => {
  try {
    const year = /^\d{4}$/.test(String(req.body?.year ?? "")) ? String(req.body.year) : nowLao().format("YYYY");
    const status = Number(req.body?.status) || 0;
    const where = { work_date: { [Op.between]: [`${year}-01-01`, `${year}-12-31`] } };
    const [rows, counts] = await Promise.all([
      ShiftSwap.findAll({
        where: { ...where, ...(REQ_STATUSES.includes(status) ? { status } : {}) },
        include: fullInclude,
        order: [["status", "ASC"], ["work_date", "DESC"], ["_uuid", "DESC"]],
        limit: 2000,
      }),
      ShiftSwap.findAll({ where, attributes: ["status"], raw: true }),
    ]);
    const countOf = (s: number) => counts.filter((c: any) => Number(c.status) === s).length;
    res.status(200).json({
      year,
      data: await present(rows),
      summary: { pending: countOf(REQ_PENDING), approved: countOf(REQ_APPROVED), rejected: countOf(REQ_REJECTED), cancelled: countOf(REQ_CANCELLED) },
    });
  } catch (error) {
    sendError(res, error, "Error getting shift swaps");
  }
};

/** PUT /swap/approve/:id { note? } — HR (ສິດແກ້ໄຂ) ອະນຸມັດ → ຕາຕະລາງກະປ່ຽນ */
export const approveShiftSwap = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const id = Number(decodeId(req)) || 0;
    const problem = await finalizeSwap(id, Number(actorOf(req)) || null, textOf(req.body?.note, 255), null);
    if (problem) {
      res.status(400).json({ message: problem });
      return;
    }
    const saved = await findFull(id);
    res.status(200).json({ message: "ອະນຸມັດແລ້ວ — ຕາຕະລາງກະຂອງທັງສອງຄົນປ່ຽນແລ້ວ", data: saved ? (await present([saved]))[0] : null });
  } catch (error) {
    sendError(res, error, "Error approving shift swap");
  }
};

/** PUT /swap/reject/:id { note? } — HR ປະຕິເສດ (ຫຼັງເພື່ອນຮັບ ແລະ ຫົວໜ້າທີມອະນຸມັດ) */
export const rejectShiftSwap = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await findFull(Number(decodeId(req)) || 0);
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
      return;
    }
    const stage = stageOf(row);
    if (stage !== "hr") {
      res.status(400).json({ message: stage === "done" ? "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : stage === "partner" ? "ລໍເພື່ອນຕອບຮັບກ່ອນ" : "ລໍຫົວໜ້າທີມອະນຸມັດກ່ອນ" });
      return;
    }
    await rejectSwap(row, Number(actorOf(req)) || null, textOf(req.body?.note, 255), false);
    res.status(200).json({ message: "ບໍ່ອະນຸມັດການແລກກະແລ້ວ", data: (await present([row]))[0] });
  } catch (error) {
    sendError(res, error, "Error rejecting shift swap");
  }
};

/** ຈຳນວນຄຳຂໍແລກກະທີ່ HR ຕັດສິນໄດ້ດຽວນີ້ (GET /hr/pending) */
export const pendingSwapCount = () =>
  ShiftSwap.count({ where: { status: REQ_PENDING, partner_status: PARTNER_ACCEPTED, [Op.or]: [{ lead_status: null }, { lead_status: { [Op.ne]: LEAD_WAITING } }] } });

// ================= ອະນຸມັດໃນ app (approvalController)

const approvalItems = async (rows: ShiftSwap[], viewer: ChainWho) => {
  const [names, shifts] = await Promise.all([
    reviewerNames(rows.map((r) => r.reviewedbyid)),
    shiftRefs(rows.flatMap((r) => [r.my_shift_id, r.partner_shift_id])),
  ]);
  return rows.map((row) => {
    const r: any = row.get({ plain: true });
    const who = whoFor(viewer, r);
    const mine = r.my_shift_id ? shifts.get(Number(r.my_shift_id)) ?? null : null;
    const theirs = r.partner_shift_id ? shifts.get(Number(r.partner_shift_id)) ?? null : null;
    const partnerName = r.partner ? fullName(r.partner) : "ເພື່ອນ";
    const lines = [
      dayText(r.work_date),
      `${fullName(r.employee)}: ${shiftText(mine)} → ${shiftText(theirs)}`,
      `${partnerName}: ${shiftText(theirs)} → ${shiftText(mine)}`,
    ];
    if (Number(r.partner_status) === PARTNER_ACCEPTED) lines.push(`✓ ${partnerName} ຮັບແລ້ວ${r.partner_note ? `: ${r.partner_note}` : ""}`);
    if (Number(r.lead_status) === LEAD_APPROVED) lines.push(`✓ ຫົວໜ້າທີມ${r.lead ? ` (${fullName(r.lead)})` : ""} ອະນຸມັດແລ້ວ${r.lead_note ? `: ${r.lead_note}` : ""}`);
    if (Number(r.status) === REQ_PENDING && Number(r.lead_status) === LEAD_WAITING && Number(r.lead_id) === who.me && who.hr) {
      lines.push("ທ່ານເປັນຫົວໜ້າທີມຂອງຜູ້ຂໍ — ອະນຸມັດເທື່ອດຽວ ໄດ້ທັງຂັ້ນຫົວໜ້າ ແລະ HR");
    }
    if (Number(r.status) !== REQ_PENDING) lines.push(stageText(r, partnerName));
    const e = r.employee ?? {};
    return {
      _uuid: r._uuid,
      kind: "swap",
      state: chainState(r, who),
      title: `ແລກກະກັບ ${partnerName}`,
      lines,
      warn: [] as string[],
      locked: lockedFor(r, who, partnerName),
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

export const swapApproval = {
  asked: async (me: number) => !!(await ShiftSwap.findOne({ where: { lead_id: me }, attributes: ["_uuid"] })),
  count: async (who: ChainWho) => {
    const q = chainQueries(who, true);
    return (await Promise.all(q.countWheres.map((where) => ShiftSwap.count({ where })))).reduce((a, b) => a + b, 0);
  },
  list: async (who: ChainWho) => {
    const q = chainQueries(who, true);
    const [pending, recent] = await Promise.all([
      ShiftSwap.findAll({ where: q.pendingWhere, include: fullInclude, order: [["createdAt", "ASC"], ["_uuid", "ASC"]] }),
      ShiftSwap.findAll({ where: q.recentWhere, include: fullInclude, order: [["updatedAt", "DESC"], ["_uuid", "DESC"]], limit: q.limit }),
    ]);
    return { pending: await approvalItems(pending, who), recent: await approvalItems(recent, who) };
  },
  decide: async (id: number, viewer: ChainWho, approve: boolean, note: string | null): Promise<{ code: number; message: string }> => {
    const row = await findFull(id);
    if (!row) return { code: 404, message: "ບໍ່ພົບຄຳຂໍ" };
    const who = whoFor(viewer, row as any);
    if (Number(row.employee_id) === who.me || Number(row.partner_id) === who.me) return { code: 403, message: "ອະນຸມັດການແລກກະທີ່ຕົນເອງຢູ່ນຳບໍ່ໄດ້" };
    const stage = stageOf(row);
    if (stage === "done") return { code: 400, message: "ຄຳຂໍນີ້ຕັດສິນແລ້ວ" };
    if (stage === "partner") return { code: 400, message: "ລໍເພື່ອນຕອບຮັບກ່ອນ" };
    const asLead = stage === "lead" && Number(row.lead_id) === who.me;
    if (!asLead && !(stage === "hr" && who.hr && who.userId)) return { code: 403, message: lockedFor(row, who) ?? "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍນີ້" };
    if (!approve) {
      await rejectSwap(row, who.userId, note, asLead);
      return { code: 200, message: "ບໍ່ອະນຸມັດການແລກກະແລ້ວ" };
    }
    if (asLead && !(who.hr && who.userId)) {
      const now = new Date();
      await row.update({ lead_status: LEAD_APPROVED, lead_note: note, lead_at: now, updatedAt: now });
      await askNextStep(row);
      await notifyPeople([Number(row.employee_id)], "ຫົວໜ້າທີມອະນຸມັດການແລກກະແລ້ວ — ລໍ HR ອະນຸມັດ", [...(await swapLines(row)), note], row, null);
      return { code: 200, message: "ອະນຸມັດແລ້ວ — ສົ່ງຕໍ່ໃຫ້ HR ອະນຸມັດສຸດທ້າຍ" };
    }
    const problem = await finalizeSwap(row._uuid, who.userId, note, asLead ? who.me : null);
    return problem ? { code: 400, message: problem } : { code: 200, message: "ອະນຸມັດການແລກກະແລ້ວ — ຕາຕະລາງກະປ່ຽນແລ້ວ" };
  },
};
