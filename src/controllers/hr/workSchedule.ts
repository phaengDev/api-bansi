import moment from "moment";
import { Op, Transaction } from "sequelize";
import Attendance from "../../models/attendance";
import Branch from "../../models/branch";
import Shift from "../../models/shift";
import ShiftRoster from "../../models/shiftRoster";
import ShiftExtra from "../../models/shiftExtra";
import { accountSetting } from "../bansi/accountSettingController";
import { loadTimeline, valueAt, type Timeline } from "./movementTimeline";
import {
  PRESENT, UNPAID_LEAVE, buildRules, dayStateOf, employedOn, findCompany, halfOf, holidaysBetween, noScanOf, parseDaysOff, windowOf, workRulesOf,
  type DayState, type EmploymentRef, type WorkRules,
} from "./workCalendar";
import type { CompanyRow } from "../../queries/settings";
import { partsOfRow } from "./dayParts";

/**
 * ເວລາເຮັດວຽກຂອງແຕ່ລະຄົນແຕ່ລະມື້ — ບ່ອນດຽວທີ່ການເຂົ້າ-ອອກວຽກ, ລາພັກ, OT ແລະ ເງິນເດືອນ ໃຊ້ຮ່ວມກັນ.
 * ລຳດັບ (ສາຂາ/ກະ ນັບສະເພາະເມື່ອບໍລິສັດເປີດ use_branches / use_shifts ໃນ tbl_account_setting):
 * 1. ຕາຕະລາງກະຂອງມື້ນັ້ນ (tbl_shift_roster): ກະ = ເຮັດວຽກ, null = ມື້ພັກ
 * 2. ກະປະຈຳຂອງພະນັກງານ (employee.shift_id) — ວັນພັກຂອງກະ (ບໍ່ຕັ້ງ = ຕາມຂໍ້ 3)
 * 3. ເວລາຂອງສາຂາ (ຕັ້ງໄວ້) ຫຼື ຂອງບໍລິສັດ
 * ວັນພັກທົ່ວບໍລິສັດ (tbl_holiday) ບໍ່ແມ່ນມື້ເຮັດວຽກສະເໝີ. ປິດທັງສອງ = ທຸກຄົນໃຊ້ເວລາຂອງບໍລິສັດ ຄືເກົ່າ
 * ກະເພີ່ມ (tbl_shift_extra — ເຮັດ 2 ກະໃນມື້ດຽວ, ບໍ່ແມ່ນ OT) ບວກໃສ່ມື້ເຮັດວຽກ; ກະແບ່ງ 2 ຊ່ວງ (tbl_shift.split) —
 * ຊ່ວງທີ່ຕ້ອງສະແກນຂອງມື້ = blocksOf(plan)
 */

export type HrFeatures = { useBranches: boolean; useShifts: boolean };

/** ບໍລິສັດເປີດໃຊ້ສາຂາ / ກະ ບໍ່ */
export const hrFeatures = async (t?: Transaction): Promise<HrFeatures> => {
  const setting = await accountSetting(t);
  return { useBranches: Number(setting.use_branches) === 1, useShifts: Number(setting.use_shifts) === 1 };
};

/** ກະແບບຫຍໍ້ ທີ່ສົ່ງໃຫ້ໜ້າເວັບ / app */
export type ShiftRef = {
  _uuid: number;
  code: string;
  name: string;
  color: string | null;
  work_start: string;
  work_end: string;
  overnight: boolean;
  allowance: number;
  /** ກະແບ່ງ 2 ຊ່ວງ — ສະແກນແຍກ 2 ຊ່ວງ (ຕ້ອງມີເວລາພັກ) */
  split: boolean;
};

export const shiftRefOf = (row: Shift): ShiftRef => ({
  _uuid: row._uuid,
  code: row.code,
  name: row.name,
  color: row.color,
  work_start: row.work_start,
  work_end: row.work_end,
  overnight: row.work_end <= row.work_start,
  allowance: Math.round(Number(row.allowance) || 0),
  split: Number(row.split) === 1 && !!row.break_start && !!row.break_end,
});

/** ເວລາຂອງສາຂາ — ຕັ້ງເວລາເອງ (ເຂົ້າ+ອອກ) = ໃຊ້ຂອງສາຂາທັງໝົດ (ພັກທ່ຽງຂອງສາຂາ); ວັນພັກ null = ຂອງບໍລິສັດ */
export const branchRulesOf = (branch: Pick<Branch, "work_start" | "work_end" | "break_start" | "break_end" | "days_off">, base: WorkRules): WorkRules => {
  const daysOff = branch.days_off === null || branch.days_off === undefined ? base.daysOff : parseDaysOff(branch.days_off);
  if (branch.work_start && branch.work_end) return buildRules(branch.work_start, branch.work_end, branch.break_start, branch.break_end, daysOff);
  return { ...base, daysOff };
};

/** ເວລາຂອງກະ — ວັນພັກ null = ຕາມສາຂາ / ບໍລິສັດຂອງຄົນນັ້ນ */
export const shiftRulesOf = (shift: Pick<Shift, "work_start" | "work_end" | "break_start" | "break_end" | "days_off">, fallbackDaysOff: number[]) =>
  buildRules(
    shift.work_start, shift.work_end, shift.break_start, shift.break_end,
    shift.days_off === null || shift.days_off === undefined ? fallbackDaysOff : parseDaysOff(shift.days_off),
  );

export type Schedule = HrFeatures & {
  company: CompanyRow | null;
  base: WorkRules;
  branchRules: Map<number, WorkRules>;
  shifts: Map<number, Shift>;
  /** employee_id → (ວັນທີ → shift_id | null ມື້ພັກ) */
  roster: Map<number, Map<string, number | null>>;
  /** ກະເພີ່ມ: employee_id → (ວັນທີ → shift_id) */
  extras: Map<number, Map<string, number>>;
  holidays: Map<string, string>;
  /** ການຍ້າຍສາຂາທີ່ອະນຸມັດແລ້ວ — ສາຂາຂອງແຕ່ລະມື້ (ຍ້າຍກາງເດືອນ = ກ່ອນວັນມີຜົນໃຊ້ສາຂາເກົ່າ) */
  branchMoves: Timeline;
};

/** ພະນັກງານທີ່ຕ້ອງໃຊ້ຄິດເວລາ */
export type ScheduleEmployee = EmploymentRef & { _uuid: number; branch_id?: number | null; shift_id?: number | null; attendance_mode?: number | null };

/**
 * ໂຫຼດທຸກຢ່າງທີ່ຕ້ອງໃຊ້ຄິດເວລາເຮັດວຽກໃນຊ່ວງ start–end — employeeIds = ຕາຕະລາງກະສະເພາະຄົນເຫຼົ່ານີ້ (null = ທຸກຄົນ)
 */
export const loadSchedule = async (start: string, end: string, employeeIds: number[] | null = null, t?: Transaction): Promise<Schedule> => {
  // ຕັ້ງຄ່າ (ຈຳໄວ້ ເມື່ອບໍ່ມີ transaction) ກ່ອນ — ແລ້ວວັນພັກ / ສາຂາ / ກະ / ຕາຕະລາງກະ ອ່ານພ້ອມກັນ
  const [company, features] = await Promise.all([findCompany(t), hrFeatures(t)]);
  const base = workRulesOf(company);
  const rosterWhere = { work_date: { [Op.between]: [start, end] }, ...(employeeIds ? { employee_id: { [Op.in]: employeeIds } } : {}) };
  const withRoster = features.useShifts && (employeeIds === null || employeeIds.length > 0);
  const [holidays, branches, shifts, roster, branchMoves, extras] = await Promise.all([
    holidaysBetween(start, end, t),
    features.useBranches
      ? Branch.findAll({ attributes: ["_uuid", "work_start", "work_end", "break_start", "break_end", "days_off"], transaction: t })
      : Promise.resolve([] as Branch[]),
    features.useShifts ? Shift.findAll({ transaction: t }) : Promise.resolve([] as Shift[]),
    withRoster
      ? ShiftRoster.findAll({ where: rosterWhere, attributes: ["employee_id", "work_date", "shift_id"], raw: true, transaction: t })
      : Promise.resolve([] as ShiftRoster[]),
    features.useBranches ? loadTimeline(employeeIds, "branch", t) : Promise.resolve(new Map() as Timeline),
    withRoster
      ? ShiftExtra.findAll({ where: rosterWhere, attributes: ["employee_id", "work_date", "shift_id"], raw: true, transaction: t })
      : Promise.resolve([] as ShiftExtra[]),
  ]);
  const rosterMap = new Map<number, Map<string, number | null>>();
  for (const r of roster as any[]) {
    const id = Number(r.employee_id);
    if (!rosterMap.has(id)) rosterMap.set(id, new Map());
    rosterMap.get(id)!.set(String(r.work_date), r.shift_id === null ? null : Number(r.shift_id));
  }
  const extraMap = new Map<number, Map<string, number>>();
  for (const r of extras as any[]) {
    const id = Number(r.employee_id);
    if (!extraMap.has(id)) extraMap.set(id, new Map());
    extraMap.get(id)!.set(String(r.work_date), Number(r.shift_id));
  }
  return {
    ...features,
    company,
    base,
    branchRules: new Map(branches.map((b) => [b._uuid, branchRulesOf(b, base)])),
    shifts: new Map(shifts.map((s) => [s._uuid, s])),
    roster: rosterMap,
    extras: extraMap,
    holidays,
    branchMoves,
  };
};

/**
 * ເວລາຂອງມື້ນັ້ນ: workday = ຕ້ອງມາວຽກ, rules = ເວລາ, shift = ກະ (null = ເວລາປົກກະຕິ), rostered = ມາຈາກຕາຕະລາງກະ,
 * extra = ກະເພີ່ມຂອງມື້ (ສະເພາະມື້ເຮັດວຽກ) ແລະ ເວລາຂອງມັນ
 */
export type DayPlan = {
  date: string;
  workday: boolean;
  holiday: string | null;
  rules: WorkRules;
  shift: ShiftRef | null;
  branch_id: number | null;
  rostered: boolean;
  extra: ShiftRef | null;
  extraRules: WorkRules | null;
};

/** ສາຂາຂອງຄົນໃນວັນທີ date (ການຍ້າຍທີ່ອະນຸມັດແລ້ວ) — ບໍ່ສົ່ງວັນທີ = ສາຂາປັດຈຸບັນ */
export const branchOn = (sched: Schedule, emp: Pick<ScheduleEmployee, "_uuid" | "branch_id">, date?: string) => {
  if (!sched.useBranches) return null;
  const id = date ? valueAt(emp, sched.branchMoves.get(Number(emp._uuid)), "branch", date) : emp.branch_id;
  return id ? Number(id) : null;
};

/** ເວລາປົກກະຕິຂອງຄົນ (ສາຂາ ຫຼື ບໍລິສັດ) — ບໍ່ນັບກະ */
export const baseRulesOf = (sched: Schedule, emp: Pick<ScheduleEmployee, "_uuid" | "branch_id">, date?: string) => {
  const branchId = branchOn(sched, emp, date);
  return (branchId && sched.branchRules.get(branchId)) || sched.base;
};

/** ແຜນຫຼັກຂອງມື້ (ບໍ່ນັບກະເພີ່ມ) */
const mainPlanOf = (sched: Schedule, emp: Pick<ScheduleEmployee, "_uuid" | "branch_id" | "shift_id">, date: string): Omit<DayPlan, "extra" | "extraRules"> => {
  const holiday = sched.holidays.get(date) ?? null;
  const base = baseRulesOf(sched, emp, date);
  const branch_id = branchOn(sched, emp, date);
  const weekday = moment(date, "YYYY-MM-DD").day();
  if (sched.useShifts) {
    const day = sched.roster.get(Number(emp._uuid));
    if (day?.has(date)) {
      const shift = sched.shifts.get(day.get(date) as number);
      if (!shift) return { date, workday: false, holiday, rules: base, shift: null, branch_id, rostered: true };
      return { date, workday: !holiday, holiday, rules: shiftRulesOf(shift, base.daysOff), shift: shiftRefOf(shift), branch_id, rostered: true };
    }
    const fixed = emp.shift_id ? sched.shifts.get(Number(emp.shift_id)) : undefined;
    if (fixed) {
      const rules = shiftRulesOf(fixed, base.daysOff);
      return { date, workday: !holiday && !rules.daysOff.includes(weekday), holiday, rules, shift: shiftRefOf(fixed), branch_id, rostered: false };
    }
  }
  return { date, workday: !holiday && !base.daysOff.includes(weekday), holiday, rules: base, shift: null, branch_id, rostered: false };
};

export const planOf = (sched: Schedule, emp: Pick<ScheduleEmployee, "_uuid" | "branch_id" | "shift_id">, date: string): DayPlan => {
  const main = mainPlanOf(sched, emp, date);
  // ກະເພີ່ມ: ສະເພາະມື້ເຮັດວຽກ (ມື້ພັກ / ວັນພັກ = ບໍ່ນັບ — ບັນທຶກເປັນ OT ຫຼື ໃສ່ກະໃນຕາຕະລາງແທນ)
  const extraId = main.workday && sched.useShifts ? sched.extras.get(Number(emp._uuid))?.get(date) : undefined;
  const extra = extraId ? sched.shifts.get(extraId) : undefined;
  return { ...main, extra: extra ? shiftRefOf(extra) : null, extraRules: extra ? shiftRulesOf(extra, []) : null };
};

/**
 * 1 ຊ່ວງທີ່ຕ້ອງສະແກນເຂົ້າ-ອອກ: s / e = ນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ (ຂ້າມທ່ຽງຄືນ = +1440), bs / be = ເວລາພັກພາຍໃນຊ່ວງ
 * (ກະທີ່ບໍ່ແບ່ງຊ່ວງ — ບໍ່ສະແກນ), minutes = ນາທີເຮັດວຽກ (ບໍ່ນັບພັກ), extra = ກະເພີ່ມ (ຈ່າຍຕ່າງຫາກ)
 */
export type DayBlock = {
  s: number;
  e: number;
  bs: number | null;
  be: number | null;
  minutes: number;
  shift_id: number | null;
  code: string | null;
  extra: boolean;
};

const blocksOfRules = (rules: WorkRules, shift: ShiftRef | null, extra: boolean): DayBlock[] => {
  const { s, e, bs, be } = windowOf(rules);
  const ref = { shift_id: shift?._uuid ?? null, code: shift?.code ?? null, extra };
  const hasBreak = bs !== null && be !== null && s < bs && bs < be && be < e;
  if (shift?.split && hasBreak) {
    return [
      { s, e: bs!, bs: null, be: null, minutes: bs! - s, ...ref },
      { s: be!, e, bs: null, be: null, minutes: e - be!, ...ref },
    ];
  }
  return [{ s, e, bs: hasBreak ? bs : null, be: hasBreak ? be : null, minutes: rules.minutesPerDay, ...ref }];
};

/**
 * ຊ່ວງຂອງມື້ (ລຽງຕາມເວລາ): ກະປົກກະຕິ = 1 ຊ່ວງ (ຄືເກົ່າ), ກະແບ່ງ 2 ຊ່ວງ = 2, ກະເພີ່ມ = ບວກຊ່ວງຂອງມັນ.
 * ຫຼາຍກວ່າ 1 ຊ່ວງ = ສະແກນແຍກແຕ່ລະຊ່ວງ (dayParts.ts)
 */
export const blocksOf = (plan: Pick<DayPlan, "rules" | "shift" | "extra" | "extraRules">): DayBlock[] => {
  const blocks = blocksOfRules(plan.rules, plan.shift, false);
  if (plan.extra && plan.extraRules) blocks.push(...blocksOfRules(plan.extraRules, plan.extra, true));
  return blocks.sort((a, b) => a.s - b.s);
};

/** ຊ່ວງທີ່ທັບກັນ (ກະເພີ່ມທັບກະຫຼັກ) — ຄືນຄູ່ທຳອິດທີ່ທັບ; null = ບໍ່ທັບ */
export const overlapOf = (blocks: DayBlock[]) => {
  for (let i = 1; i < blocks.length; i++) if (blocks[i - 1].e > blocks[i].s) return [blocks[i - 1], blocks[i]] as const;
  return null;
};

/**
 * ເວລາ ແລະ ວັນພັກປະຈຳອາທິດຕາມປົກກະຕິຂອງຄົນ (ບໍ່ນັບຕາຕະລາງກະ ແລະ ວັນພັກລັດຖະການ): ກະປະຈຳ (ບໍລິສັດເປີດກະ) ຫຼື ສາຂາ / ບໍລິສັດ.
 * weeklyOff = ກະພັກໝູນ — ພັກ N ມື້/ອາທິດ ຕາມຕາຕະລາງກະ (rules.daysOff ວ່າງ)
 */
export const usualScheduleOf = (sched: Schedule, emp: Pick<ScheduleEmployee, "_uuid" | "branch_id" | "shift_id">, date?: string) => {
  const base = baseRulesOf(sched, emp, date);
  const fixed = sched.useShifts && emp.shift_id ? sched.shifts.get(Number(emp.shift_id)) : undefined;
  return {
    rules: fixed ? shiftRulesOf(fixed, base.daysOff) : base,
    shift: fixed ? shiftRefOf(fixed) : null,
    weeklyOff: fixed?.weekly_off ? Number(fixed.weekly_off) : null,
  };
};

/** ມື້ເຮັດວຽກຂອງຄົນໃນລາຍການວັນທີ */
export const workdaysFor = (sched: Schedule, emp: ScheduleEmployee, dates: string[]) => dates.filter((d) => planOf(sched, emp, d).workday);

export type MonthStats = {
  /** ມື້ເຮັດວຽກທັງເດືອນ (ບໍ່ລວມວັນພັກ) ຕາມເວລາ / ກະ ຂອງຄົນນັ້ນ */
  workdays: number;
  /** ມື້ເຮັດວຽກທີ່ເປັນພະນັກງານຢູ່ (ເຂົ້າວຽກກາງເດືອນ/ລາອອກ = ໜ້ອຍກວ່າ workdays) */
  employed_days: number;
  present_days: number;
  late_days: number;
  /** ນາທີມາຊ້າ / ອອກກ່ອນ ທີ່ເກີນນາທີຜ່ອນຜັນ (ມື້ທີ່ບໍ່ເກີນ ບໍ່ນັບ) */
  late_minutes: number;
  early_minutes: number;
  leave_days: number;
  unpaid_days: number;
  absent_days: number;
  /** ມື້ເຮັດວຽກທີ່ບໍ່ໄດ້ສະແກນ ຂອງຄົນທີ່ບໍ່ຕ້ອງສະແກນ (ATT_NO_SCAN) — ບໍ່ແມ່ນຂາດ */
  exempt_days: number;
  offday_work_days: number;
  /** ມື້ເຮັດວຽກທີ່ຍັງບໍ່ຮອດ (ລວມມື້ນີ້ທີ່ຍັງບໍ່ສະແກນ) */
  pending_days: number;
  /** ມື້ທີ່ມາວຽກໃນກະທີ່ມີເງິນອຸດໜູນ ແລະ ຍອດເງິນອຸດໜູນກະ (ກີບ) — ກະຫຼັກ */
  shift_days: number;
  shift_allowance: number;
  /** ກະເພີ່ມທີ່ມາເຮັດແທ້ (ສະແກນເຂົ້າ ແລະ ອອກ): ຈຳນວນ, ນາທີຕາມເວລາຂອງກະ, ເງິນອຸດໜູນຂອງກະເຫຼົ່ານັ້ນ (ກີບ) */
  extra_shifts: number;
  extra_minutes: number;
  extra_allowance: number;
  /** ນາທີເຮັດວຽກຕໍ່ມື້ (ສະເລ່ຍຂອງມື້ເຮັດວຽກ) — ໃຊ້ຄິດຫັກມາຊ້າ */
  minutes_per_day: number;
};

/** ສະຖິຕິການເຂົ້າວຽກຂອງເດືອນ + ສະຖານະ ແລະ ເວລາຂອງແຕ່ລະມື້ (ລຽງຕາມ dates) */
export const monthStatsOf = (
  emp: ScheduleEmployee,
  rows: Map<string, Attendance>,
  dates: string[],
  sched: Schedule,
  today: string,
  grace: number,
) => {
  const stats: MonthStats = {
    workdays: 0, employed_days: 0, present_days: 0, late_days: 0, late_minutes: 0, early_minutes: 0,
    leave_days: 0, unpaid_days: 0, absent_days: 0, exempt_days: 0, offday_work_days: 0, pending_days: 0,
    shift_days: 0, shift_allowance: 0, extra_shifts: 0, extra_minutes: 0, extra_allowance: 0, minutes_per_day: sched.base.minutesPerDay,
  };
  let workMinutes = 0;
  const noScan = noScanOf(emp);
  const plans = dates.map((date) => planOf(sched, emp, date));
  const states: DayState[] = plans.map((plan) => {
    const { date, workday } = plan;
    const employed = employedOn(emp, date);
    if (workday) {
      stats.workdays++;
      workMinutes += plan.rules.minutesPerDay;
    }
    if (workday && employed) stats.employed_days++;
    const row = rows.get(date);
    const state = dayStateOf(date, workday, employed, row, today, grace, noScan);
    if (!employed) return state;
    if (workday && halfOf(row)) {
      // ລາເຄິ່ງມື້: ເຄິ່ງທີ່ລາ 0.5 (ໄດ້ / ບໍ່ໄດ້ເງິນ) + ອີກເຄິ່ງ 0.5 ຕາມສະຖານະ (ມາວຽກ / ຂາດ / ຍັງບໍ່ຮອດ)
      if (Number(row!.half_leave_status) === UNPAID_LEAVE) stats.unpaid_days += 0.5;
      else stats.leave_days += 0.5;
      if (state === "present" || state === "late") stats.present_days += 0.5;
      else if (state === "absent") stats.absent_days += 0.5;
      else if (state === "exempt") stats.exempt_days += 0.5;
      else stats.pending_days += 0.5;
      if (state === "late") stats.late_days++;
    } else {
      if (state === "present" || state === "late") stats.present_days++;
      if (state === "late") stats.late_days++;
      if (state === "absent") stats.absent_days++;
      if (state === "exempt") stats.exempt_days++;
      if (state === "offwork") stats.offday_work_days++;
      if (state === "pending" || state === "future") stats.pending_days++;
      if (workday && state === "leave") stats.leave_days++;
      if (workday && state === "unpaid") stats.unpaid_days++;
    }
    if (workday && row && Number(row.status) === PRESENT) {
      // ບໍ່ຕ້ອງສະແກນ = ສະແກນຊ້າ / ອອກກ່ອນ ບໍ່ນັບ
      const late = noScan ? 0 : Number(row.late_minutes) || 0;
      const early = noScan ? 0 : Number(row.early_minutes) || 0;
      if (late > grace) stats.late_minutes += late;
      if (early > grace) stats.early_minutes += early;
      if (plan.shift && plan.shift.allowance > 0) {
        stats.shift_days++;
        stats.shift_allowance += plan.shift.allowance;
      }
    }
    // ມື້ທີ່ມີຫຼາຍຊ່ວງ (ກະແບ່ງ / ກະເພີ່ມ): ຂາດຊ່ວງຂອງກະຫຼັກ = ຂາດຕາມສ່ວນ (2 ຊ່ວງ = ເຄິ່ງມື້); ກະເພີ່ມທີ່ມາເຮັດ = ຈ່າຍຕ່າງຫາກ
    if (workday && row && Number(row.status) === PRESENT && !halfOf(row)) {
      const parts = partsOfRow(row);
      if (parts) {
        const main = parts.filter((p) => !p.extra);
        const missed = date < today && !noScan ? main.filter((p) => !p.in).length : 0;
        if (main.length && missed) {
          const share = Math.round((missed / main.length) * 2) / 2;
          stats.present_days -= share;
          stats.absent_days += share;
        }
        for (const p of parts) {
          if (!p.extra || !p.in || !p.out) continue;
          stats.extra_shifts++;
          stats.extra_minutes += p.minutes;
          const shift = p.shift_id ? sched.shifts.get(p.shift_id) : undefined;
          stats.extra_allowance += shift ? Math.round(Number(shift.allowance) || 0) : 0;
        }
      }
    }
    return state;
  });
  if (stats.workdays > 0) stats.minutes_per_day = Math.max(1, Math.round(workMinutes / stats.workdays));
  return { stats, states, plans };
};

// ================= ຈຸດສະແກນ (ສຳນັກງານໃຫຍ່ + ສາຂາ)

/** ຈຸດສະແກນເຂົ້າ-ອອກວຽກ 1 ແຫ່ງ — branch_id null = ສຳນັກງານໃຫຍ່ (ຂໍ້ມູນບໍລິສັດ) */
export type ScanZone = {
  branch_id: number | null;
  name: string;
  latitude: number | null;
  longitude: number | null;
  scan_radius: number;
  require_qr: boolean;
  token: string | null;
};

const decimal = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export const headOfficeZone = (company: CompanyRow): ScanZone => ({
  branch_id: null,
  name: company.name_la,
  latitude: decimal(company.latitude),
  longitude: decimal(company.longitude),
  scan_radius: Number(company.scan_radius) || 0,
  require_qr: Number(company.scan_require_qr) === 1,
  token: company.scan_token,
});

export const branchZone = (branch: Branch): ScanZone => ({
  branch_id: branch._uuid,
  name: branch.name,
  latitude: decimal(branch.latitude),
  longitude: decimal(branch.longitude),
  scan_radius: Number(branch.scan_radius) || 0,
  require_qr: Number(branch.scan_require_qr) === 1,
  token: branch.scan_token,
});

/**
 * ຈຸດສະແກນຂອງພະນັກງານ: own = ສາຂາຂອງຕົນ (null = ສາຂາຖືກປິດ), allowed = ບ່ອນທີ່ສະແກນໄດ້
 * (ສາຂາຂອງຕົນ, ຫຼື ທຸກແຫ່ງເມື່ອ scan_any_branch = 1), all = ທຸກແຫ່ງທີ່ເປີດຢູ່ (ໃຊ້ບອກວ່າ QR ເປັນຂອງສາຂາໃດ).
 * ບໍລິສັດບໍ່ໄດ້ເປີດສາຂາ = ສຳນັກງານໃຫຍ່ແຫ່ງດຽວ ຄືເກົ່າ
 */
export const scanZonesOf = async (
  emp: { branch_id?: number | null; scan_any_branch?: number | null },
  company: CompanyRow,
  useBranches: boolean,
) => {
  const head = headOfficeZone(company);
  if (!useBranches) return { own: head as ScanZone | null, allowed: [head], all: [head] };
  const branches = await Branch.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]] });
  const all = [head, ...branches.map(branchZone)];
  const own = emp.branch_id ? all.find((z) => z.branch_id === Number(emp.branch_id)) ?? null : head;
  const allowed = Number(emp.scan_any_branch) === 1 ? all : own ? [own] : [];
  return { own, allowed, all };
};

/** ຈຸດສະແກນແບບບໍ່ມີລະຫັດ QR (ສົ່ງໃຫ້ app) */
export const publicZone = ({ token: _token, ...zone }: ScanZone) => zone;
