import { acrossBranches } from "../../utils/tenant";
import { Request, Response } from "express";
import moment from "moment";
import { Op, Transaction } from "sequelize";
import Payroll, { PAYROLL_DRAFT as DRAFT, PAYROLL_PAID as PAID, PAYROLL_SUBMITTED as SUBMITTED } from "../../models/payroll";
import PayrollLine from "../../models/payrollLine";
import PayrollSetting from "../../models/payrollSetting";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import Banks from "../../models/bankModel";
import TreasuryAccount from "../../models/treasuryAcount";
import TypeTreasury from "../../models/typeTreasury";
import Currency from "../../models/currencyModel";
import { actorOf, decodeId, sendError } from "../bansi/bansiHelpers";
import { accountInclude, entryDateOf, resolveSubCategory, subInclude } from "../bansi/journalHelpers";
import { recordLinkedExpense, removeLinkedExpenses } from "../bansi/expenseController";
import Expenses from "../../models/expenseModel";
import { MOVE_IN, MOVE_OUT, moveBalance } from "../bansi/accountMovement";
import { replyGlError, reverseSource } from "../bansi/glCore";
import { postPayroll } from "../bansi/glPosting";
import {
  DEFAULT_SETTINGS, LATE_LEAVE, LATE_METHODS, LINE_MODES, MODE_MANUAL, MODE_POLICY, NO_ADVANCE, NO_OVERTIME, advancesByEmployee, computeLine,
  findPayrollSetting, payrollSetting, loadPayrollSettings, overtimeByEmployee, parseBrackets, payrollTaxLocked, presentSettings, type AdvanceTotals, type OvertimeTotals,
  type PayrollSettings,
} from "./payrollRules";
import { BASE_FX, currencyFx, currencyKeys, draftFxOf, fxJson, isBaseFx, missingRateOf, moneyText, payrollFxOf, roundMoney, type PayFx } from "./payCurrency";
import { lateLeaveLeftOf } from "./leaveController";
import LeaveType from "../../models/leaveType";
import SalaryAdvance from "../../models/salaryAdvance";
import { currencyMap } from "../../queries/currencies";
import {
  PERIOD, RESIGNED, WORKING, attendanceByEmployee, findCompany, isWorkday, monthOf, todayLao, workRulesOf,
} from "./workCalendar";
import { loadSchedule, monthStatsOf } from "./workSchedule";
import { allowanceTotals, loadPayTerms, monthPayOf, payKeyAt, type AllowanceItem } from "./payTerms";
import { extraPayByEmployee, loadExtraItems, overlayExtra, parseExtraEntries, saveExtraEntries, type ExtraEntry } from "./extraPayRules";
import { selfEmployee } from "./attendanceController";
import { companyLogoUrl } from "./hrHelpers";
import { notify } from "./notificationController";
import { AdvanceMismatch, applyPayrollRepayments, notifyAdvancesSettled, reversePayrollRepayments } from "./advanceController";
import { notifyAccounting, notifyUser } from "./accountingDesk";
import { companyHasAccounting } from "../../middleware/accountingAccess";
import Users from "../../models/userModel";
import { cycleOf, currentPayrollPeriod, cycleText, payrollPeriodsOf, prevPeriod, type Cycle } from "./payCycle";
import { loadTimeline, valueAt } from "./movementTimeline";
import { leavingByEmployee, type Leaving } from "./resignationRules";
import { assetDuesByEmployee } from "./assetRules";

/**
 * ເງິນເດືອນປະຈຳເດືອນ: HR ສ້າງໃບ (ຄິດຈາກເງິນເດືອນພື້ນຖານ + ການເຂົ້າວຽກ) → ແກ້ລາຍຄົນ (ເງິນເພີ່ມ / ຫັກ / ປກສ / ອາກອນ)
 * → ສົ່ງໃຫ້ບັນຊີ (ລັອກ; HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ ພ້ອມເຫດຜົນ) → ບັນຊີຢືນຢັນຈ່າຍ (ເງິນອອກຈາກບັນຊີເງິນຄັງສະກຸນຂອງໃບ + ລົງບັນຊີຄູ່
 * + ຕັດຍອດເງິນເບີກລ່ວງໜ້າ) → ແຈ້ງພະນັກງານທຸກຄົນ. HR ບໍ່ແຕະເງິນ. ແກ້ໄຂໄດ້ສະເພາະໃບຮ່າງ; ຍົກເລີກການຈ່າຍ (ບັນຊີ) = ກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ".
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ (companyHasAccounting): HR ກົດຈ່າຍຈາກໃບຮ່າງ ຈົບເລີຍ (payByHr) — ບໍ່ມີບັນຊີເງິນຄັງ / ລົງບັນຊີ / ລາຍຈ່າຍ.
 * ໃບຮ່າງຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (syncDraftPayroll): ການເຂົ້າວຽກ, ລາພັກ, ວັນພັກ, OT, ເງິນເບີກ, ຂໍ້ມູນພະນັກງານ ແລະ ຕັ້ງຄ່າ.
 * ສະກຸນ (payCurrency): ສະກຸນເງິນເດືອນເປັນລາຍຄົນ (tbl_employee.currency_id, ບໍ່ຕັ້ງ = ສະກຸນຂອງບໍລິສັດ) — 1 ເດືອນມີ 1 ໃບ ຕໍ່ ສະກຸນ
 * (ກີບ / ບາດ / ໂດລາ …), ແຕ່ລະໃບສົ່ງ / ຈ່າຍແຍກກັນ ຈາກບັນຊີສະກຸນດຽວກັນ; ອັດຕາຂອງວັນສິ້ນຮອບ (ຫຼື ທີ່ HR ແກ້ — PUT /payroll/rate).
 * ຄົນທີ່ສະກຸນປ່ຽນ (ການເຄື່ອນໄຫວ) ຍ້າຍໄປໃບຮ່າງຂອງສະກຸນໃໝ່ເອງ (placeInCurrency)
 */


const MONEY_FIELDS = ["allowance", "overtime", "bonus", "other_deduction", "advance_deduction", "absence_deduction", "late_deduction", "sso_employee", "sso_employer", "tax"] as const;
/** ນະໂຍບາຍສະເພາະຄົນຂອງແຕ່ລະກຸ່ມການຫັກ (MODE_* ໃນ payrollRules) */
const MODE_FIELDS = ["deduction_mode", "sso_mode", "tax_mode"] as const;
/** ຖັນທີ່ຜູ້ໃຊ້ປ້ອນ/ເລືອກເອງ — ຄິດໄລ່ໃໝ່ຈາກການເຂົ້າວຽກແລ້ວຍັງຢູ່ຄືເກົ່າ (overtime_mode: 1 ຈາກບັນທຶກ OT, 0 ປ້ອນເອງ; advance_mode: 1 ຕາມງວດ, 0 ປ້ອນເອງ) */
const MANUAL_FIELDS = [...MONEY_FIELDS, ...MODE_FIELDS, "overtime_mode", "advance_mode", "note"] as const;

const periodText = (period: string) => moment(`${period}-01`).format("MM/YYYY");

const lineOrder: any = [[{ model: PayrollLine, as: "lines" }, "emp_code", "ASC"]];

const NUMBER_FIELDS = [
  "total_base", "total_attendance_deduction", "total_additions", "total_gross", "total_sso_employee",
  "total_sso_employer", "total_tax", "total_other_deduction", "total_advance_deduction", "total_net",
  "total_sso_employee_lak", "total_sso_employer_lak", "total_tax_lak",
];
const LINE_NUMBER_FIELDS = [
  "basic_salary", "base_pay", "absence_deduction", "late_deduction", "allowance", "overtime", "bonus", "gross",
  "sso_base", "sso_employee", "sso_employer", "taxable", "tax", "other_deduction", "advance_due", "advance_balance", "advance_deduction", "net",
  "ot_hours", "ot_weighted_hours", "ot_fixed_amount", "shift_allowance", "allowance_auto", "allowance_untaxed", "allowance_no_sso",
  "extra_shift_allowance", "extra_shift_pay",
  // ມື້ທີ່ມີເຄິ່ງມື້ໄດ້ (DECIMAL — ລາ / ຂາດເຄິ່ງມື້)
  "present_days", "leave_days", "unpaid_days", "absent_days",
  // ອາກອນ / ປກສ ເປັນກີບ, ມື້ລາທີ່ຕັດແທນມາຊ້າ
  "gross_lak", "sso_base_lak", "sso_employee_lak", "sso_employer_lak", "taxable_lak", "tax_lak", "late_leave_days",
  // ລາອອກໃນຮອບ: ເງິນຊົດເຊີຍ, ມື້ລາພັກທີ່ຈ່າຍຄືນ ແລະ ເງິນ; ຫັກຄ່າຊັບສິນທີ່ເສຍຫາຍ / ເສຍ
  "severance_pay", "leave_payout_days", "leave_payout", "asset_deduction",
];

const numbers = (r: any, fields: string[]) => Object.fromEntries(fields.map((f) => [f, Number(r[f]) || 0]));

const json = (value: unknown) => {
  if (Array.isArray(value)) return value;
  try {
    return value ? JSON.parse(String(value)) : null;
  } catch {
    return null;
  }
};

const presentLine = (row: any) => {
  const r = row.get ? row.get({ plain: true }) : row;
  return {
    ...r,
    ...numbers(r, LINE_NUMBER_FIELDS),
    prorated_base: r.prorated_base === null || r.prorated_base === undefined ? null : Number(r.prorated_base),
    // ເງິນອຸດໜູນແຕ່ລະປະເພດ + ສະຫວັດດີການ (welfare_id) + ລາຍໄດ້ເພີ່ມ (extra_id) ແລະ ຊ່ວງເງິນເດືອນ (ປ່ຽນກາງເດືອນ) — ສະລິບສະແດງລາຍການ
    allowance_items: json(r.allowance_items) ?? [],
    salary_segments: json(r.salary_segments),
  };
};

const present = (row: any) => {
  const r = row.get({ plain: true });
  return {
    ...r,
    ...numbers(r, NUMBER_FIELDS),
    fx_rate: r.fx_rate === null || r.fx_rate === undefined ? null : Number(r.fx_rate),
    lines: r.lines?.map(presentLine),
    /** ຮອບສິ້ນສຸດແລ້ວບໍ່ — ຍັງບໍ່ສິ້ນສຸດ ມື້ທີ່ຍັງບໍ່ຮອດບໍ່ນັບເປັນຂາດວຽກ (ໃບເກົ່າທີ່ບໍ່ມີວັນທີ = ເດືອນປະຕິທິນ) */
    complete: (r.end_date ? String(r.end_date) : monthOf(r.period).end) < todayLao(),
  };
};

/** ແຖວເງິນເດືອນ + ສາຂາປັດຈຸບັນຂອງພະນັກງານ (ແຖວສຳເນົາໄວ້ແຕ່ພະແນກ / ຕຳແໜ່ງ) — ໜ້າເວັບກັ່ນ ແລະ ລວມຍອດຕາມສາຂາ */
const withBranch = async (lines: any[]) => {
  const people = await Employee.findAll({ where: { _uuid: { [Op.in]: lines.map((line) => line.employee_id) } }, attributes: ["_uuid", "branch_id"], raw: true });
  const branchOf = new Map(people.map((e) => [Number(e._uuid), e.branch_id ?? null]));
  return lines.map((line) => ({ ...line, branch_id: branchOf.get(Number(line.employee_id)) ?? null }));
};

/** ໃບເງິນເດືອນ + ສະກຸນຂອງມັນ (ສັນຍາລັກ, ທົດສະນິຍົມ, ອັດຕາ) — ໜ້າເວັບສະແດງເງິນຕາມສະກຸນຂອງໃບ */
const presentFx = async (row: any) => {
  const data = present(row);
  const [fx, lines] = await Promise.all([payrollFxOf(row), data.lines?.length ? withBranch(data.lines) : data.lines]);
  return { ...data, lines, currency: fxJson(fx) };
};

const findFull = (id: number, t?: Transaction) =>
  Payroll.findByPk(id, {
    include: [{ model: PayrollLine, as: "lines" }, { ...accountInclude, as: "account" }],
    order: lineOrder,
    transaction: t,
  });

/** ພະແນກ / ຕຳແໜ່ງ / ທະນາຄານ — ສຳເນົາລົງແຖວເງິນເດືອນ */
const employeeInclude = [
  { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
  { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
  { model: Banks, as: "bank", attributes: ["_uuid", "abbr", "name_la"] },
];

/** ພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນຂອງເດືອນ — ເຂົ້າວຽກກ່ອນ/ໃນເດືອນ ແລະ ຍັງເຮັດວຽກ ຫຼື ລາອອກໃນ/ຫຼັງເດືອນນັ້ນ */
/** ພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນຮອບ (ເຂົ້າວຽກກ່ອນ/ໃນຮອບ, ຍັງເຮັດວຽກ ຫຼື ອອກໃນ/ຫຼັງຮອບ) */
const eligibleEmployees = ({ start, end }: Pick<Cycle, "start" | "end">, t?: Transaction) => {
  return Employee.findAll({
    where: {
      [Op.and]: [
        { [Op.or]: [{ start_date: null }, { start_date: { [Op.lte]: end } }] },
        { [Op.or]: [{ work_status: WORKING }, { work_status: RESIGNED, end_date: { [Op.gte]: start } }] },
      ],
    },
    include: employeeInclude,
    order: [["emp_code", "ASC"]],
    transaction: t,
  });
};

/**
 * ທຸກຢ່າງທີ່ຕ້ອງໃຊ້ຄິດເງິນເດືອນຂອງເດືອນ (ທຸກສະກຸນ) — ຮອບ (ວັນຕັດຮອບ: payCycle), ຕັ້ງຄ່າ, ເວລາເຮັດວຽກ (ບໍລິສັດ / ສາຂາ / ກະ / ຕາຕະລາງກະ),
 * ວັນພັກ, ເງື່ອນໄຂເງິນເດືອນ (ການເຄື່ອນໄຫວ, ເງິນອຸດໜູນ, ສະຫວັດດີການ). ການເຂົ້າວຽກ, ລາພັກ, OT ນັບສະເພາະມື້ໃນຮອບ
 */
const monthContextOf = async (period: string, t?: Transaction, employeeIds: number[] | null = null) => {
  const [cycle, settings] = await Promise.all([cycleOf(period, t), loadPayrollSettings(t)]);
  return monthContextIn(cycle, settings, employeeIds, t);
};

/** context ຂອງເດືອນ ເມື່ອຮູ້ຮອບ ແລະ ຕັ້ງຄ່າແລ້ວ (ໃຫ້ອ່ານຢ່າງອື່ນຂອງຮອບພ້ອມກັນໄດ້) */
const monthContextIn = async (cycle: Cycle, settings: PayrollSettings, employeeIds: number[] | null = null, t?: Transaction) => {
  const [sched, terms] = await Promise.all([
    loadSchedule(cycle.start, cycle.end, employeeIds, t),
    loadPayTerms(employeeIds, cycle.start, cycle.end, t),
  ]);
  return { ...cycle, settings, sched, terms, today: todayLao() };
};
type MonthContext = Awaited<ReturnType<typeof monthContextIn>>;

/**
 * context ຂອງໃບເງິນເດືອນ 1 ໃບ (= 1 ສະກຸນ): key = ຄີສະກຸນ (0 ກີບ), fx = ສະກຸນ + ອັດຕາຂອງໃບຮ່າງ
 * (ອັດຕາຂອງວັນສິ້ນຮອບ; payroll = ໃບທີ່ມີແລ້ວ — ອັດຕາທີ່ HR ແກ້ເອງຢູ່ຄືເກົ່າ)
 */
const inCurrency = async (month: MonthContext, key: number, payroll?: Payroll | null, t?: Transaction) =>
  ({ ...month, key, fx: await draftFxOf(key || null, payroll, month.end, t) });

type Context = Awaited<ReturnType<typeof inCurrency>>;

/** ຄີສະກຸນຂອງໃບ (ໃບກີບ currency_id = null → 0) */
const keyOfPayroll = (payroll: { currency_id?: unknown }) => Number(payroll.currency_id) || 0;

/** ຄີສະກຸນເງິນເດືອນຂອງພະນັກງານໃນຮອບ (ວັນສິ້ນຮອບ — ການປ່ຽນສະກຸນມີຜົນມື້ທຳອິດຂອງຮອບ ຈຶ່ງທັງຮອບເປັນສະກຸນດຽວ) */
const payKeyOf = (emp: any, month: MonthContext) => payKeyAt(month.terms.allowances, emp, month.terms.timeline, month.end);

/** ພະນັກງານແຍກຕາມສະກຸນເງິນເດືອນ — ສະກຸນຂອງບໍລິສັດກ່ອນ */
const byPayKey = <T>(people: T[], month: MonthContext) => {
  const groups = new Map<number, T[]>();
  for (const emp of people) {
    const key = payKeyOf(emp, month);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(emp);
  }
  const first = month.terms.allowances.currency.companyKey;
  return [...groups].sort(([a], [b]) => (a === first ? -1 : b === first ? 1 : a - b));
};

/** ສະຖານະຂອງຄົນໃນເດືອນ: open = ປ້ອນໄດ້, locked = ໃບສົ່ງໃຫ້ບັນຊີ / ຈ່າຍແລ້ວ, missing = ມີໃບຮ່າງແລ້ວ ແຕ່ຄົນນີ້ບໍ່ຢູ່ໃນໃບ */
export type PayMonthState = "open" | "locked" | "missing";

/**
 * ຄົນທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນເດືອນ period + ສະກຸນເງິນເດືອນ (key: 0 ກີບ) ແລະ ສະຖານະຕໍ່ໃບເງິນເດືອນ — ໜ້າລາຍໄດ້ເພີ່ມ.
 * ຄົນຕາມສາຂາຂອງຜູ້ໃຊ້; t = ລັອກໃບຂອງເດືອນ (ກັນການສົ່ງ / ຈ່າຍ ໃນຂະນະທີ່ບັນທຶກຍອດ)
 */
export const payMonthPeople = async (period: string, t?: Transaction) => {
  const [cycle, setting] = await Promise.all([cycleOf(period, t), payrollSetting(t)]);
  const [people, payrolls, keys] = await Promise.all([
    eligibleEmployees(cycle, t),
    Payroll.findAll({
      where: { period }, attributes: ["_uuid", "status", "currency_id"], order: [["_uuid", "ASC"]], transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}),
    }),
    currencyKeys(setting?.currency_id),
  ]);
  const ids = people.map((e) => Number(e._uuid));
  const [timeline, lines] = await Promise.all([
    loadTimeline(ids, "currency", t),
    payrolls.length && ids.length
      ? PayrollLine.findAll({
        where: { payroll_id: { [Op.in]: payrolls.map((p) => p._uuid) }, employee_id: { [Op.in]: ids } }, attributes: ["payroll_id", "employee_id"], raw: true, transaction: t,
      })
      : [],
  ]);
  const payrollOf = new Map((lines as any[]).map((line) => [Number(line.employee_id), payrolls.find((p) => p._uuid === Number(line.payroll_id))]));
  const byKey = new Map(payrolls.map((p) => [keyOfPayroll(p), p]));
  return {
    cycle,
    payrolls,
    people: people.map((employee) => {
      const id = Number(employee._uuid);
      const key = keys.keyOf(valueAt(employee as any, timeline.get(id), "currency", cycle.end));
      const own = payrollOf.get(id);
      const payroll = own ?? byKey.get(key);
      const state: PayMonthState = !payroll ? "open" : Number(payroll.status) !== DRAFT ? "locked" : own ? "open" : "missing";
      return { employee, key, state };
    }),
  };
};

/** ມື້ເຮັດວຽກທັງເດືອນຕາມເວລາຂອງບໍລິສັດ (ຫົວໃບເງິນເດືອນ — ແຕ່ລະຄົນນັບຕາມກະ/ສາຂາຂອງຕົນໃນແຖວ) */
const workdaysOf = (ctx: MonthContext) => ctx.dates.filter((d) => isWorkday(d, ctx.sched.base, ctx.sched.holidays)).length;

/** ມື້ລາພັກທີ່ຍັງຕັດແທນມາຊ້າໄດ້ (ບໍລິສັດເລືອກຕັດມື້ລາ) — null = ຕັດເງິນ (ບໍ່ຕ້ອງອ່ານສິດວັນລາ) */
const lateLeftFor = (ids: number[], period: string, settings: PayrollSettings, payrollId?: number | null) =>
  settings.late_method === LATE_LEAVE && settings.late_leave_type_id && settings.deduct_late && ids.length
    ? lateLeaveLeftOf(ids, period, settings.late_leave_type_id, payrollId)
    : Promise.resolve(null);

/**
 * ຂໍ້ມູນຕົ້ນທາງຂອງຄົນເຫຼົ່ານີ້ໃນຮອບ: ການເຂົ້າວຽກ, OT, ງວດເງິນເບີກ, ມື້ລາທີ່ຕັດແທນມາຊ້າໄດ້, ການລາອອກທີ່ມື້ສຸດທ້າຍຢູ່ໃນຮອບ,
 * ຄ່າຊັບສິນທີ່ຫັກເດືອນນີ້ ແລະ ລາຍໄດ້ເພີ່ມທີ່ປ້ອນຂອງເດືອນນີ້ (ສະກຸນຂອງໃບ)
 */
const sourcesOf = async (ctx: Context, ids: number[], period: string, payrollId: number | null, t?: Transaction) => {
  const [attendance, overtime, advances, lateLeft, leaving, assets, extra] = await Promise.all([
    attendanceByEmployee(ids, ctx.start, ctx.end, t),
    overtimeByEmployee(ids, ctx.start, ctx.end, ctx.settings, t, ctx.fx.decimals),
    advancesByEmployee(ids, period, t, ctx.fx),
    lateLeftFor(ids, period, ctx.settings, payrollId),
    leavingByEmployee(ids, ctx.start, ctx.end, ctx.settings, t),
    assetDuesByEmployee(ids, period, ctx.fx.currency_id, t),
    extraPayByEmployee(ids, period, ctx.fx.currency_id, t),
  ]);
  return { attendance, overtime, advances, lateLeft, leaving, assets, extra };
};

/**
 * ຄົນທີ່ການລາອອກອະນຸມັດແລ້ວ ແລະ ມື້ສຸດທ້າຍຢູ່ໃນຮອບ = ຄິດຄືອອກແລ້ວ (ກ່ອນຮອດມື້ທີ່ລະບົບປ່ຽນສະຖານະ): ຫຼັງມື້ສຸດທ້າຍບໍ່ນັບ,
 * ຫັກເງິນເບີກຄ້າງທັງໝົດ
 */
const asLeaving = (emp: any, leaving: Leaving | undefined) => {
  if (!leaving) return emp;
  const plain = typeof emp?.get === "function" ? emp.get({ plain: true }) : emp;
  return { ...plain, work_status: RESIGNED, end_date: leaving.last_day };
};
type Sources = Awaited<ReturnType<typeof sourcesOf>>;

/** ມື້ລາທີ່ເຫຼືອຂອງຄົນ (undefined = ບໍ່ຕັດມື້ລາ) */
const lateLeftOf = (lateLeft: Map<number, number | null> | null, id: number) => (lateLeft ? (lateLeft.has(id) ? lateLeft.get(id)! : 0) : undefined);

/** ລາຍການເງິນອຸດໜູນ / ສະຫວັດດີການ / ລາຍໄດ້ເພີ່ມ → ຖັນຂອງແຖວ (ຍອດລວມ + JSON ຂອງລາຍການ) */
const itemFieldsOf = (items: AllowanceItem[], decimals: number) => ({
  ...allowanceTotals(items, decimals),
  allowance_items: items.length ? JSON.stringify(items) : null,
});

/**
 * ແຖວເງິນເດືອນຂອງພະນັກງານ: ສຳເນົາຂໍ້ມູນພະນັກງານ + ສະຖິຕິການເຂົ້າວຽກ + OT ແລະ ງວດເງິນເບີກຂອງເດືອນ + ຄ່າທີ່ປ້ອນເອງ (ຈາກແຖວເດີມ ຖ້າມີ)
 * → ຄິດໃໝ່ທັງແຖວ. ລາອອກແລ້ວ = ຫັກເງິນເບີກທີ່ຄ້າງທັງໝົດໃນເງິນເດືອນງວດນີ້ (ຫັກບໍ່ໝົດ HR ຮັບຄືນເງິນສົດ)
 */
const buildLine = (person: any, ctx: Context, src: Sources, existing?: any) => {
  const id = Number(person._uuid);
  const leaving = src.leaving.get(id);
  const emp = asLeaving(person, leaving);
  const attendance: Map<string, any> = src.attendance.get(id) ?? new Map();
  const ot: OvertimeTotals = src.overtime.get(id) ?? NO_OVERTIME;
  const advance: AdvanceTotals = src.advances.get(id) ?? NO_ADVANCE;
  const { stats, plans, states } = monthStatsOf(emp, attendance, ctx.dates, ctx.sched, ctx.today, ctx.settings.late_grace_minutes);
  // ເງິນເດືອນ (ແບ່ງຕາມມື້ເມື່ອປ່ຽນກາງເດືອນ) + ເງິນອຸດໜູນຕາມປະເພດ + ສະຫວັດດີການລາຍຄົນ — ສະເພາະຂອງສະກຸນໃບນີ້
  const pay = monthPayOf(emp, ctx.terms.timeline, ctx.terms.allowances, ctx.dates, plans, states, stats.workdays, { key: ctx.key, decimals: ctx.fx.decimals });
  // ເງິນອຸດໜູນກະ (ຈຳນວນຂອງກະ) ເປັນສະກຸນຂອງບໍລິສັດ — ຄົນທີ່ຮັບສະກຸນອື່ນບໍ່ໄດ້ (HR ຕັ້ງເງິນອຸດໜູນລາຍຄົນແທນ)
  const companyCurrency = ctx.key === ctx.terms.allowances.currency.companyKey;
  const manual: Record<string, any> = existing
    ? Object.fromEntries(MANUAL_FIELDS.map((f) => [f, existing[f]]))
    : {
      ...Object.fromEntries(MONEY_FIELDS.map((f) => [f, 0])),
      ...Object.fromEntries(MODE_FIELDS.map((f) => [f, MODE_POLICY])),
      overtime_mode: MODE_POLICY,
      advance_mode: MODE_POLICY,
      note: null,
    };
  const snapshot = {
    employee_id: emp._uuid,
    emp_code: emp.emp_code,
    employee_name: [emp.first_name, emp.last_name].filter(Boolean).join(" "),
    department_name: emp.department?.depart_name ?? null,
    position_name: emp.position?.position_name ?? null,
    bank_name: emp.bank?.abbr ?? null,
    bank_account_no: emp.bank_account_no ?? null,
    bank_account_name: emp.bank_account_name ?? null,
    basic_salary: pay.basic_salary,
    prorated_base: pay.prorated_base,
    salary_segments: pay.salary_segments ? JSON.stringify(pay.salary_segments) : null,
    // ທີ່ລະບົບຄິດໃຫ້ + ລາຍໄດ້ເພີ່ມທີ່ປ້ອນຂອງເດືອນ
    ...itemFieldsOf([...pay.allowance_items, ...(src.extra.get(id) ?? [])], ctx.fx.decimals),
    workdays: stats.workdays,
    employed_days: stats.employed_days,
    present_days: stats.present_days,
    leave_days: stats.leave_days,
    unpaid_days: stats.unpaid_days,
    absent_days: stats.absent_days,
    late_days: stats.late_days,
    late_minutes: stats.late_minutes + stats.early_minutes,
    attendance_mode: Number(emp.attendance_mode) || 0,
    ot_hours: ot.hours,
    ot_weighted_hours: ot.weighted,
    ot_fixed_amount: ot.fixed,
    shift_days: stats.shift_days,
    shift_allowance: companyCurrency ? stats.shift_allowance : 0,
    // ກະເພີ່ມ (2 ກະໃນມື້ດຽວ): ຄ່າແຮງຕາມຊົ່ວໂມງ (ທຸກສະກຸນ) + ເງິນອຸດໜູນຂອງກະ (ສະກຸນຂອງບໍລິສັດ ຄືເງິນອຸດໜູນກະ)
    extra_shifts: stats.extra_shifts,
    extra_shift_minutes: stats.extra_minutes,
    extra_shift_allowance: companyCurrency ? stats.extra_allowance : 0,
    minutes_per_day: stats.minutes_per_day,
    advance_due: advanceDueOf(emp, advance),
    advance_balance: advance.balance,
    // ລາອອກ: ເງິນຊົດເຊີຍ (ສະເພາະໃບສະກຸນດຽວກັນ — null = ກີບ) + ມື້ລາທີ່ຈ່າຍຄືນ (ເງິນ = ຄ່າແຮງຕໍ່ມື້ຂອງແຖວນີ້ × ມື້)
    resignation_id: leaving?.resignation_id ?? null,
    severance_pay: leaving && (leaving.currency_id ? ctx.terms.allowances.currency.keyOf(leaving.currency_id) : 0) === ctx.key ? leaving.severance : 0,
    leave_payout_days: leaving?.leave_days ?? 0,
    // ຊັບສິນທີ່ເສຍຫາຍ / ເສຍ: ລາຍການ (ສະລິບ) — ເງິນຫັກຄິດໃນ computeLine (ບໍ່ເກີນເງິນທີ່ເຫຼືອ)
    asset_note: src.assets.get(id)?.note ?? null,
  };
  const input = { ...snapshot, ...manual, late_leave_left: lateLeftOf(src.lateLeft, id), asset_due: src.assets.get(id)?.amount ?? 0 };
  return { ...snapshot, ...manual, ...computeLine(input as any, ctx.settings, stats.minutes_per_day, ctx.fx) };
};

/** ສະກຸນ / ອັດຕາ ຂອງໃບຮ່າງ ຕາມ context (ຂຽນລົງໃບທຸກຄັ້ງທີ່ຄິດໄລ່) */
const fxFieldsOf = (fx: PayFx) => ({ currency_id: fx.currency_id, fx_rate: isBaseFx(fx) ? null : fx.rate });

/** "ເງິນເດືອນ 12/2026" — ໃບທີ່ບໍ່ແມ່ນກີບ ບອກສະກຸນນຳ (1 ເດືອນມີຫຼາຍໃບໄດ້): "ເງິນເດືອນ 12/2026 (USD)" */
const payrollTitle = (payroll: { period: string }, fx: PayFx) => `ເງິນເດືອນ ${periodText(payroll.period)}${isBaseFx(fx) ? "" : ` (${fx.code})`}`;

/** ເລກທີການຈ່າຍ: SAL-2026-12 (ກີບ), SAL-2026-12-USD */
const payNumberOf = (payroll: { period: string }, fx: PayFx) => `SAL-${payroll.period}${isBaseFx(fx) ? "" : `-${fx.code}`}`;

/** ງວດເງິນເບີກທີ່ຕ້ອງຫັກເດືອນນີ້ — ລາອອກແລ້ວ = ຍອດຄ້າງທັງໝົດ */
const advanceDueOf = (emp: { work_status?: unknown }, advance: AdvanceTotals) => (Number(emp.work_status) === RESIGNED ? advance.balance : advance.due);

/** ຄິດຍອດລວມຂອງໃບຈາກທຸກແຖວ */
const refreshTotals = async (payroll: Payroll, t: Transaction) => {
  const lines: any[] = await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
  const sum = (pick: (l: any) => number) => roundMoney(lines.reduce((n, l) => n + pick(l), 0), 2);
  const n = (v: unknown) => Number(v) || 0;
  await payroll.update({
    employees: lines.length,
    total_base: sum((l) => n(l.base_pay)),
    total_attendance_deduction: sum((l) => n(l.absence_deduction) + n(l.late_deduction)),
    total_additions: sum((l) => n(l.allowance) + n(l.allowance_auto) + n(l.overtime) + n(l.shift_allowance) + n(l.extra_shift_pay) + n(l.bonus)
      + n(l.severance_pay) + n(l.leave_payout)),
    total_gross: sum((l) => n(l.gross)),
    total_sso_employee: sum((l) => n(l.sso_employee)),
    total_sso_employer: sum((l) => n(l.sso_employer)),
    total_tax: sum((l) => n(l.tax)),
    // ຫັກອື່ນ + ຫັກຄ່າຊັບສິນ = ບັນຊີ "ຍອດຫັກອື່ນຈາກເງິນເດືອນ" ດຽວກັນຕອນລົງບັນຊີ
    total_other_deduction: sum((l) => n(l.other_deduction) + n(l.asset_deduction)),
    total_advance_deduction: sum((l) => n(l.advance_deduction)),
    total_net: sum((l) => n(l.net)),
    total_sso_employee_lak: sum((l) => n(l.sso_employee_lak)),
    total_sso_employer_lak: sum((l) => n(l.sso_employer_lak)),
    total_tax_lak: sum((l) => n(l.tax_lak)),
    updatedAt: new Date(),
  }, { transaction: t });
};

/** ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນ (ຕິກ "ບັນທຶກເປັນລາຍຈ່າຍ" ຕອນຈ່າຍ) */
const expenseOf = (payrollId: number) =>
  Expenses.findOne({ where: { payroll_id: payrollId }, attributes: ["_uuid", "number", "status"], include: [subInclude] });

const reply = async (res: Response, id: number, message: string) => {
  const saved = await findFull(id);
  res.status(200).json({ message, data: saved && { ...(await presentFx(saved)), expense: await expenseOf(id) } });
};

/** ໃບຮ່າງ (ລັອກແຖວ) — ບໍ່ພົບ / ສົ່ງໃຫ້ບັນຊີແລ້ວ / ຈ່າຍແລ້ວ = error */
const draftOf = async (id: number | string, t: Transaction): Promise<Payroll | { code: number; message: string }> => {
  const payroll = await Payroll.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
  if (!payroll) return { code: 404, message: "ບໍ່ພົບໃບເງິນເດືອນ" };
  if (Number(payroll.status) === SUBMITTED) return { code: 400, message: "ໃບເງິນເດືອນນີ້ສົ່ງໃຫ້ບັນຊີແລ້ວ — ດຶງຄືນກ່ອນຈຶ່ງແກ້ໄຂໄດ້" };
  if (Number(payroll.status) !== DRAFT) return { code: 400, message: "ໃບເງິນເດືອນນີ້ຈ່າຍແລ້ວ — ຍົກເລີກການຈ່າຍກ່ອນຈຶ່ງແກ້ໄຂໄດ້" };
  return payroll;
};

/** ໃບທີ່ສົ່ງໃຫ້ບັນຊີ ລໍຖ້າຈ່າຍ (ລັອກແຖວ) */
const submittedOf = async (id: number | string, t: Transaction): Promise<Payroll | { code: number; message: string }> => {
  const payroll = await Payroll.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
  if (!payroll) return { code: 404, message: "ບໍ່ພົບໃບເງິນເດືອນ" };
  if (Number(payroll.status) === DRAFT) return { code: 400, message: "ໃບເງິນເດືອນນີ້ HR ຍັງບໍ່ໄດ້ສົ່ງໃຫ້ບັນຊີ" };
  if (Number(payroll.status) !== SUBMITTED) return { code: 400, message: "ໃບເງິນເດືອນນີ້ຈ່າຍແລ້ວ" };
  return payroll;
};


/** ໃບນີ້ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍໄດ້ບໍ: ມີພະນັກງານ, ມີອັດຕາແລກປ່ຽນ (ສະກຸນອື່ນ), ບໍ່ມີໃຜສຸດທິຕິດລົບ, ຍອດລວມ > 0 — ຄືນຂໍ້ຄວາມ ຫຼື null */
const payProblemOf = (payroll: Payroll, lines: any[], fx: PayFx) => {
  if (!lines.length) return "ໃບເງິນເດືອນນີ້ບໍ່ມີພະນັກງານ";
  const noRate = missingRateOf(fx);
  if (noRate) return noRate;
  const negative = lines.find((l) => Number(l.net) < 0);
  if (negative) return `${negative.emp_code} ${negative.employee_name}: ເງິນເດືອນສຸດທິຕິດລົບ`;
  return Number(payroll.total_net) > 0 ? null : "ຍອດເງິນເດືອນສຸດທິຕ້ອງຫຼາຍກວ່າ 0";
};

/**
 * ຮອບທີ່ຈະແຊ່ໄວ້ຕອນສົ່ງ / ຈ່າຍ — ຖ້າຮອບປັດຈຸບັນ (ວັນຕັດຮອບ / ໃບເດືອນກ່ອນ) ຕ່າງຈາກທີ່ຄິດໄວ້ ໃຫ້ຄິດໄລ່ໃໝ່ກ່ອນ
 * (ໃບຮ່າງເກົ່າທີ່ບໍ່ມີວັນທີ = ຄິດໄວ້ຕາມເດືອນປະຕິທິນ)
 */
const cycleToFreeze = async (payroll: Payroll, t: Transaction): Promise<{ start: string; end: string } | { error: string }> => {
  const { start, end } = await cycleOf(payroll.period, t);
  const computed = payroll.start_date ? { start: String(payroll.start_date), end: String(payroll.end_date) } : monthOf(payroll.period);
  if (start === computed.start && end === computed.end) return { start, end };
  return { error: `ຮອບເງິນເດືອນປ່ຽນເປັນ ${cycleText(start, end)} — ກົດຄິດໄລ່ໃໝ່ກ່ອນ` };
};

/** ແຈ້ງພະນັກງານແຕ່ລະຄົນວ່າໂອນເງິນເດືອນແລ້ວ (ຫຼັງ commit — ແຈ້ງບໍ່ສຳເລັດ ບໍ່ກະທົບການຈ່າຍ) */
const notifyPaid = (payroll: Payroll, lines: any[], actor: number | null, fx: PayFx) => notify(lines.map((l) => ({
  employee_id: Number(l.employee_id),
  type: "payroll",
  title: `${payrollTitle(payroll, fx)} ໂອນແລ້ວ 💰`,
  body: `ຍອດສຸດທິ ${moneyText(l.net, fx)}${Number(l.advance_deduction) > 0 ? ` (ຫັກເງິນເບີກ ${moneyText(l.advance_deduction, fx)})` : ""} — ເບິ່ງສະລິບເງິນເດືອນໄດ້ໃນແອັບ`,
  ref: `payroll:${payroll.period}`,
  createdbyid: actor,
  push: true,
})));

// ================= ຕັ້ງຄ່າ

/** GET /payroll/setting — ຕັ້ງຄ່າປັດຈຸບັນ (ຍັງບໍ່ເຄີຍບັນທຶກ = ຄ່າເລີ່ມຕົ້ນ) + ຄ່າເລີ່ມຕົ້ນ (ປຸ່ມ "ໃຊ້ຄ່າເລີ່ມຕົ້ນ") */
export const getPayrollSetting = async (_req: Request, res: Response) => {
  try {
    // ສົ່ງຄ່າທີ່ຕັ້ງໄວ້ແທ້ (ບໍ່ແມ່ນຄ່າທີ່ໃຊ້ຄິດ) ບໍ່ດັ່ງນັ້ນບັນທຶກຈາກໜ້າຕັ້ງຄ່າ ຈະທັບ tax_enabled ເປັນ 0;
    // tax_locked = ບໍລິສັດແບບທຳມະດາ — ບໍ່ຫັກອາກອນລາຍໄດ້ (ໜ້າຕັ້ງຄ່າປິດສ່ວນອາກອນໄວ້)
    const [row, locked] = await Promise.all([payrollSetting(), payrollTaxLocked()]);
    res.status(200).json({ data: presentSettings(row), defaults: DEFAULT_SETTINGS, tax_locked: locked });
  } catch (error) {
    sendError(res, error, "Error getting payroll setting");
  }
};

/**
 * PUT /payroll/setting — ເປີດ/ປິດ (1/0): sso_enabled, tax_enabled, deduct_absent, deduct_late; ອັດຕາ 0–100%, ເພດານ/ເງິນເດືອນ ≥ 0,
 * ນາທີຜ່ອນຜັນ 0–120, ຂັ້ນອາກອນ (ເບິ່ງ parseBrackets), OT: ຊົ່ວໂມງຕໍ່ມື້ 1–24, ອັດຕາ ot_rate_* 0–1000%
 */
export const savePayrollSetting = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const rate = (value: unknown) => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
    };
    const amount = (value: unknown) => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
    };
    const employeeRate = rate(body.sso_employee_rate);
    const employerRate = rate(body.sso_employer_rate);
    const cap = amount(body.sso_salary_cap);
    const otFree = amount(body.ot_tax_free_salary);
    const grace = Number(body.late_grace_minutes);
    const brackets = parseBrackets(body.tax_brackets);
    const fail = (message: string) => res.status(400).json({ message });
    if (employeeRate === null || employerRate === null) return fail("ອັດຕາປະກັນສັງຄົມຕ້ອງຢູ່ລະຫວ່າງ 0–100%");
    if (cap === null) return fail("ເພດານເງິນເດືອນຂອງປະກັນສັງຄົມບໍ່ຖືກຕ້ອງ");
    if (otFree === null) return fail("ເງິນເດືອນທີ່ຄ່າລ່ວງເວລາບໍ່ເສຍອາກອນ ບໍ່ຖືກຕ້ອງ");
    if (!Number.isInteger(grace) || grace < 0 || grace > 120) return fail("ນາທີຜ່ອນຜັນຕ້ອງຢູ່ລະຫວ່າງ 0–120");
    if (!brackets) return fail("ຂັ້ນອາກອນບໍ່ຖືກຕ້ອງ — ແຕ່ລະຂັ້ນຕ້ອງສູງກວ່າຂັ້ນກ່ອນ ແລະ ອັດຕາ 0–100%");
    const hoursPerDay = Number(body.ot_hours_per_day);
    if (!Number.isFinite(hoursPerDay) || hoursPerDay < 1 || hoursPerDay > 24) return fail("ຊົ່ວໂມງເຮັດວຽກຕໍ່ມື້ຕ້ອງຢູ່ລະຫວ່າງ 1–24");
    const otRate = (value: unknown) => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 && n <= 1000 ? Math.round(n * 100) / 100 : null;
    };
    const otRates = {
      ot_rate_normal: otRate(body.ot_rate_normal),
      ot_rate_night: otRate(body.ot_rate_night),
      ot_rate_dayoff: otRate(body.ot_rate_dayoff),
      ot_rate_dayoff_night: otRate(body.ot_rate_dayoff_night),
    };
    if (Object.values(otRates).some((r) => r === null)) return fail("ອັດຕາຄ່າລ່ວງເວລາຕ້ອງຢູ່ລະຫວ່າງ 0–1000%");

    const advancePercent = rate(body.advance_max_percent ?? DEFAULT_SETTINGS.advance_max_percent);
    if (advancePercent === null) return fail("ເພດານເບີກລ່ວງໜ້າຕ້ອງຢູ່ລະຫວ່າງ 0–100%");
    const advanceInstallments = Number(body.advance_max_installments ?? DEFAULT_SETTINGS.advance_max_installments);
    if (!Number.isInteger(advanceInstallments) || advanceInstallments < 1 || advanceInstallments > 36) return fail("ຈຳນວນງວດຜ່ອນເງິນເບີກຕ້ອງຢູ່ລະຫວ່າງ 1–36 ເດືອນ");

    const cutoff = Number(body.cutoff_day ?? 0);
    if (!Number.isInteger(cutoff) || cutoff < 0 || cutoff > 30) return fail("ວັນຕັດຮອບເງິນເດືອນຕ້ອງຢູ່ລະຫວ່າງ 1–30 (ຫຼື ທ້າຍເດືອນ)");

    const row = await findPayrollSetting();
    // ສະກຸນເງິນເດືອນຂອງບໍລິສັດ = ສະກຸນຂອງຄົນທີ່ບໍ່ໄດ້ຕັ້ງສະກຸນເອງ + ເງິນອຸດໜູນຕາມຕຳແໜ່ງ / ກະ (ບໍ່ສົ່ງ = ຄືເກົ່າ; LAK = null).
    // ປ່ຽນໄດ້ເມື່ອບໍ່ມີໃບລໍຖ້າບັນຊີຈ່າຍ ແລະ ເງິນເບີກທີ່ຍັງບໍ່ຈົບ (ເປັນສະກຸນເກົ່າ); ໃບຮ່າງ: ຄົນເຫຼົ່ານັ້ນຍ້າຍໄປໃບສະກຸນໃໝ່ເອງ
    const oldCurrency = Number(row?.currency_id) || null;
    let currencyId = oldCurrency;
    if (body.currency_id !== undefined) {
      const wanted = Number(body.currency_id) || null;
      if (wanted && !(await currencyMap()).has(wanted)) return fail("ບໍ່ພົບສະກຸນເງິນທີ່ເລືອກ");
      currencyId = (await currencyFx(wanted)).currency_id;
    }
    if (currencyId !== oldCurrency) {
      if (await Payroll.count({ where: { status: SUBMITTED } })) return fail("ມີໃບເງິນເດືອນລໍຖ້າບັນຊີຈ່າຍ — ຈ່າຍ ຫຼື ດຶງຄືນກ່ອນ ຈຶ່ງປ່ຽນສະກຸນເງິນເດືອນໄດ້");
      if (await SalaryAdvance.count({ where: { status: { [Op.in]: [1, 2, 3] } } })) {
        return fail("ຍັງມີເງິນເບີກລ່ວງໜ້າທີ່ລໍຖ້າ / ຍັງຫັກບໍ່ໝົດ (ເປັນສະກຸນເກົ່າ) — ໃຫ້ຈົບກ່ອນ ຈຶ່ງປ່ຽນສະກຸນເງິນເດືອນໄດ້");
      }
    }
    // ມາຊ້າ: 1 ຕັດເງິນ / 2 ຕັດມື້ລາພັກ (ຕ້ອງເລືອກປະເພດລາທີ່ໃຊ້ງານຢູ່)
    const lateMethod = Number(body.late_method ?? row?.late_method ?? DEFAULT_SETTINGS.late_method);
    if (!LATE_METHODS.includes(lateMethod)) return fail("ວິທີຫັກມາຊ້າບໍ່ຖືກຕ້ອງ");
    // ບໍ່ສົ່ງ = ຄືເກົ່າ; ສົ່ງ null / "" = ລ້າງ (ແບບຕັດມື້ລາ ຈຶ່ງຕ້ອງເລືອກໃໝ່)
    const lateTypeId = Number(body.late_leave_type_id !== undefined ? body.late_leave_type_id : row?.late_leave_type_id) || null;
    if (lateMethod === LATE_LEAVE && !(lateTypeId && (await LeaveType.count({ where: { _uuid: lateTypeId, status: 1 } })))) {
      return fail("ກະລຸນາເລືອກປະເພດການລາທີ່ຈະຕັດມື້ແທນມາຊ້າ");
    }

    const flag = (value: unknown) => (Number(value) === 1 || value === true ? 1 : 0);
    const values = {
      sso_enabled: flag(body.sso_enabled),
      sso_employee_rate: employeeRate,
      sso_employer_rate: employerRate,
      sso_salary_cap: cap,
      tax_enabled: flag(body.tax_enabled),
      tax_brackets: JSON.stringify(brackets),
      ot_tax_free_salary: otFree,
      late_grace_minutes: grace,
      deduct_absent: flag(body.deduct_absent),
      deduct_late: flag(body.deduct_late),
      ot_hours_per_day: Math.round(hoursPerDay * 100) / 100,
      ...otRates,
      advance_enabled: flag(body.advance_enabled ?? 1),
      // ເວັບລຸ້ນເກົ່າບໍ່ສົ່ງ = ຄ່າເດີມ
      ot_request_enabled: flag(body.ot_request_enabled ?? row?.ot_request_enabled ?? 1),
      advance_max_percent: advancePercent,
      advance_max_installments: advanceInstallments,
      budget_category_id: Number(body.budget_category_id) || null,
      cutoff_day: cutoff,
      currency_id: currencyId,
      late_method: lateMethod,
      late_leave_type_id: lateTypeId,
      updatedbyid: Number(actorOf(req)) || null,
    };
    const saved = row ? await row.update({ ...values, updatedAt: new Date() }) : await PayrollSetting.create(values);
    await syncDraftPayrolls();
    res.status(200).json({ message: "Successfully saved payroll setting", data: presentSettings(saved) });
  } catch (error) {
    sendError(res, error, "Error saving payroll setting");
  }
};

// ================= ໃບເງິນເດືອນ

/**
 * ສະກຸນທີ່ຍັງບໍ່ມີໃບຂອງເດືອນ period (ເດືອນທີ່ມີໃບແລ້ວຢ່າງໜ້ອຍ 1 ໃບ) — ເຊັ່ນ ຄົນຕ່າງປະເທດເຂົ້າວຽກໃໝ່ຫຼັງສ້າງໃບ: ໜ້າເວັບສະແດງປຸ່ມສ້າງ.
 * ອ່ານແບບເບົາ: ພະນັກງານທີ່ຕ້ອງຈ່າຍ + ການເຄື່ອນໄຫວປ່ຽນສະກຸນ (ບໍ່ໂຫຼດເວລາເຮັດວຽກ / ການເຂົ້າວຽກ)
 */
const missingCurrenciesOf = async (period: string, existing: Payroll[]) => {
  const have = new Set(existing.filter((p) => p.period === period).map(keyOfPayroll));
  if (!have.size) return [];
  const cycle = await cycleOf(period);
  const people = await Employee.findAll({
    where: {
      [Op.and]: [
        { [Op.or]: [{ start_date: null }, { start_date: { [Op.lte]: cycle.end } }] },
        { [Op.or]: [{ work_status: WORKING }, { work_status: RESIGNED, end_date: { [Op.gte]: cycle.start } }] },
      ],
    },
    attributes: ["_uuid", "currency_id"],
  });
  const [timeline, keys] = await Promise.all([
    loadTimeline(people.map((e) => e._uuid), "currency"),
    currencyKeys((await payrollSetting())?.currency_id),
  ]);
  const missing = new Set<number>();
  for (const e of people) {
    const key = keys.keyOf(valueAt(e, timeline.get(e._uuid), "currency", cycle.end));
    if (!have.has(key)) missing.add(key);
  }
  return Promise.all([...missing].map(async (key) => ({ period, currency: fxJson(await currencyFx(key || null)) })));
};

/**
 * POST /payroll/fetch { year? } — ໃບເງິນເດືອນ (ບໍ່ມີລາຍຄົນ) ໃໝ່ສຸດກ່ອນ — ເດືອນໜຶ່ງມີຫຼາຍໃບໄດ້ (1 ໃບ ຕໍ່ ສະກຸນ); ບໍ່ສົ່ງປີ = ທັງໝົດ.
 * missing = ສະກຸນທີ່ຍັງບໍ່ມີໃບ ຂອງເດືອນນີ້ / ເດືອນກ່ອນ (POST /payroll/create ສ້າງເພີ່ມ)
 */
export const getPayrolls = async (req: Request, res: Response) => {
  try {
    const year = String(req.body?.year ?? "");
    const where = /^\d{4}$/.test(year) ? { period: { [Op.like]: `${year}-%` } } : {};
    // ເດືອນໃໝ່ສຸດກ່ອນ; ເດືອນດຽວກັນ (ແຍກສະກຸນ) ໃບກີບກ່ອນ
    const rows = await Payroll.findAll({ where, order: [["period", "DESC"], ["currency_id", "ASC"]], include: [{ ...accountInclude, as: "account" }] });
    const payerIds = [...new Set(rows.map((r) => Number(r.paidbyid)).filter(Boolean))];
    const [current, settings, payers] = await Promise.all([
      currentPayrollPeriod(),
      loadPayrollSettings(),
      payerIds.length ? Users.findAll({ where: { user_uuid: payerIds }, attributes: ["user_uuid", "user_name"] }) : [],
    ]);
    const nameOf = new Map(payers.map((u: any) => [Number(u.user_uuid), u.user_name]));
    // cutoff_day: ໜ້າເວັບຄິດຮອບຂອງເດືອນທີ່ຍັງບໍ່ສ້າງໃບ (ໃບທີ່ມີແລ້ວມີ start_date / end_date ຂອງມັນ)
    const data = await Promise.all(rows.map(async (r) => ({ ...(await presentFx(r)), paid_by: nameOf.get(Number(r.paidbyid)) ?? null })));
    const missing = (await Promise.all([current, prevPeriod(current)].map((period) => missingCurrenciesOf(period, rows)))).flat();
    res.status(200).json({ data, current_period: current, cutoff_day: settings.cutoff_day, missing });
  } catch (error) {
    sendError(res, error, "Error getting payrolls");
  }
};

/**
 * GET /payroll/me?year=YYYY — ສະລິບເງິນເດືອນຂອງຕົນເອງ (app ມືຖື, ບັນຊີຕ້ອງຜູກກັບພະນັກງານ): ສະເພາະໃບທີ່ຈ່າຍແລ້ວ
 * (ໃບຮ່າງຍອດຍັງປ່ຽນໄດ້), ເດືອນໃໝ່ສຸດກ່ອນ; ບໍ່ສົ່ງປີ = ທັງໝົດ. ແຕ່ລະແຖວມີ payroll { period, pay_date, … } ຕິດມາ
 */
export const getMyPayslips = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const year = String(req.query.year ?? "");
    const [lines, company] = await Promise.all([
      PayrollLine.findAll({
        where: { employee_id: self.employee._uuid },
        include: [{
          model: Payroll,
          as: "payroll",
          required: true,
          where: { status: PAID, ...(/^\d{4}$/.test(year) ? { period: { [Op.like]: `${year}-%` } } : {}) },
          attributes: ["_uuid", "period", "workdays", "number", "pay_date", "currency_id", "fx_rate"],
        }],
        order: [[{ model: Payroll, as: "payroll" }, "period", "DESC"]],
      }),
      findCompany(),
    ]);
    // ສະກຸນຂອງແຕ່ລະໃບ (ສະລິບເກົ່າເປັນກີບ — ບໍລິສັດປ່ຽນສະກຸນພາຍຫຼັງ)
    const fxOf = new Map<number, PayFx>();
    for (const l of lines as any[]) if (!fxOf.has(l.payroll._uuid)) fxOf.set(l.payroll._uuid, await payrollFxOf(l.payroll));
    res.status(200).json({
      data: lines.map((l: any) => ({ ...presentLine(l), currency: fxJson(fxOf.get(l.payroll._uuid)!) })),
      company: company && { name_la: company.name_la, name_en: company.name_en, logo_url: companyLogoUrl(company.logo) },
    });
  } catch (error) {
    sendError(res, error, "Error getting my payslips");
  }
};

/**
 * GET /payroll/me/preview?month=YYYY-MM — ກວດເງິນເດືອນຫຼວງໜ້າຂອງຕົນເອງ (app): ຄິດແບບດຽວກັບໃບເງິນເດືອນ (buildLine) ຈາກການເຂົ້າວຽກ
 * ເຖິງມື້ນີ້ — ມື້ເຮັດວຽກທີ່ຍັງບໍ່ຮອດ ນັບວ່າມາວຽກ. ມີໃບຮ່າງຂອງເດືອນແລ້ວ = ໃຊ້ເງິນເພີ່ມ/ຫັກທີ່ HR ປ້ອນໄວ້ (OT, ໂບນັດ, ຫັກອື່ນ…);
 * ຈ່າຍແລ້ວ = ແຖວຈິງ. status: "estimate" ຍັງບໍ່ມີໃບເງິນເດືອນ, "draft" HR ກຳລັງກວດ, "paid" ຈ່າຍແລ້ວ. ບໍ່ສົ່ງເດືອນ = ເດືອນນີ້
 */
export const getMyPayrollPreview = async (req: Request, res: Response) => {
  try {
    const [self, current] = await Promise.all([selfEmployee(req, employeeInclude), currentPayrollPeriod()]);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const wanted = String(req.query.month ?? "");
    const period = PERIOD.test(wanted) ? wanted : current;
    if (period > current) {
      res.status(400).json({ message: "ເດືອນທີ່ຍັງບໍ່ຮອດ ກວດເງິນເດືອນບໍ່ໄດ້" });
      return;
    }
    const { employee } = self;
    const employeeId = employee._uuid;
    // ຮອບ + ຕັ້ງຄ່າ → ເງື່ອນໄຂຂອງເດືອນ → ສະກຸນເງິນເດືອນຂອງຂ້ອຍ → ໃບຂອງສະກຸນນັ້ນ, ແລ້ວອ່ານການເຂົ້າວຽກ, OT ແລະ ແຖວເດີມພ້ອມກັນ
    const [cycle, settings] = await Promise.all([cycleOf(period), loadPayrollSettings()]);
    const month = await monthContextIn(cycle, settings, [employeeId]);
    const key = payKeyOf(employee, month);
    const payroll = await Payroll.findOne({
      where: { period, currency_id: key || null }, attributes: ["_uuid", "period", "status", "pay_date", "currency_id", "fx_rate", "fx_rate_manual"],
    });
    const ctx = await inCurrency(month, key, payroll);
    const [existing, src] = await Promise.all([
      payroll ? PayrollLine.findOne({ where: { payroll_id: payroll._uuid, employee_id: employeeId } }) : null,
      sourcesOf(ctx, [employeeId], period, payroll?._uuid ?? null),
    ]);
    const rows = src.attendance.get(employeeId) ?? new Map();
    const { stats } = monthStatsOf(employee as any, rows, ctx.dates, ctx.sched, ctx.today, settings.late_grace_minutes);
    const paid = !!payroll && Number(payroll.status) === PAID && !!existing;
    const line = paid ? existing : buildLine(employee, ctx, src, existing ?? undefined);
    // ຈ່າຍແລ້ວ = ສະກຸນຂອງໃບ; ອື່ນ = ສະກຸນເງິນເດືອນຂອງຂ້ອຍ (ອັດຕາຂອງໃບຮ່າງ / ວັນສິ້ນຮອບ)
    const fx = paid ? await payrollFxOf(payroll!) : ctx.fx;
    res.status(200).json({
      period,
      currency: fxJson(fx),
      status: paid ? "paid" : existing ? "draft" : "estimate",
      pay_date: paid ? payroll!.pay_date : null,
      today: ctx.today,
      complete: ctx.end < ctx.today,
      stats,
      line: presentLine(line),
      settings: {
        deduct_absent: settings.deduct_absent,
        deduct_late: settings.deduct_late,
        late_grace_minutes: settings.late_grace_minutes,
        sso_enabled: settings.sso_enabled,
        sso_employee_rate: settings.sso_employee_rate,
        tax_enabled: settings.tax_enabled,
        late_method: settings.late_method,
      },
    });
  } catch (error) {
    sendError(res, error, "Error previewing my payroll");
  }
};

/** GET /payroll/:id — ໃບເງິນເດືອນ + ລາຍຄົນ (ລະຫັດພະນັກງານນ້ອຍກ່ອນ) + ບັນຊີທີ່ຈ່າຍ */
export const getPayroll = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await findFull(Number(decodeId(req)));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບໃບເງິນເດືອນ" });
      return;
    }
    res.status(200).json({ data: { ...(await presentFx(row)), expense: await expenseOf(row._uuid) }, settings: await loadPayrollSettings() });
  } catch (error) {
    sendError(res, error, "Error getting payroll");
  }
};

/**
 * GET /payroll/cycle — ເງິນເດືອນເດືອນປັດຈຸບັນ (ຫຼັງວັນຕັດຮອບ = ເດືອນຖັດໄປ) + ຮອບຂອງມັນ + ວັນຕັດຮອບ.
 * ໜ້າການເຂົ້າວຽກ / OT ໃຊ້ເປັນ "ເດືອນນີ້" (ບໍ່ມີຕົວເລກເງິນ — ທຸກຄົນທີ່ເຂົ້າລະບົບ)
 */
export const getPayrollCycle = async (_req: Request, res: Response) => {
  try {
    const [period, settings] = await Promise.all([currentPayrollPeriod(), loadPayrollSettings()]);
    const [{ start, end }, fx] = await Promise.all([cycleOf(period), currencyFx(settings.currency_id)]);
    // currency = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ (ສະກຸນຂອງຄົນທີ່ບໍ່ໄດ້ຕັ້ງສະກຸນ, ເງິນອຸດໜູນຕາມຕຳແໜ່ງ / ກະ) — ຄົນທີ່ຕັ້ງສະກຸນເອງ ໜ້າ HR ໃຊ້ currency_id ຂອງຄົນ
    res.status(200).json({ current_period: period, cutoff_day: settings.cutoff_day, start, end, currency: fxJson(fx), late_method: settings.late_method });
  } catch (error) {
    sendError(res, error, "Error getting payroll cycle");
  }
};

/**
 * POST /payroll/create { period: "YYYY-MM" } — ສ້າງໃບຮ່າງ + ລາຍຄົນຂອງທຸກຄົນທີ່ຕ້ອງຈ່າຍ: 1 ໃບ ຕໍ່ ສະກຸນເງິນເດືອນ
 * (ສະກຸນທີ່ມີໃບຂອງເດືອນແລ້ວ ຂ້າມ — ເອີ້ນຊ້ຳ = ສ້າງສະເພາະສະກຸນທີ່ຍັງບໍ່ມີ ເຊັ່ນ ຄົນຕ່າງປະເທດເຂົ້າວຽກໃໝ່). data = ໃບທຳອິດທີ່ສ້າງ
 */
export const createPayroll = async (req: Request, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  const fail = async (message: string) => {
    await t.rollback();
    res.status(400).json({ message });
  };
  try {
    const period = String(req.body?.period ?? "");
    if (!PERIOD.test(period)) return fail("ເດືອນບໍ່ຖືກຕ້ອງ");
    if (period > (await currentPayrollPeriod(t))) return fail("ສ້າງເງິນເດືອນຂອງເດືອນທີ່ຍັງບໍ່ຮອດບໍ່ໄດ້ (ຮອບຍັງບໍ່ເລີ່ມ)");

    const month = await monthContextOf(period, t);
    const employees = await eligibleEmployees(month, t);
    if (!employees.length) return fail(`ບໍ່ມີພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນຮອບ ${cycleText(month.start, month.end)}`);
    // ສະກຸນທີ່ມີໃບຂອງເດືອນແລ້ວ (ຮ່າງ / ສົ່ງ / ຈ່າຍ) ບໍ່ສ້າງຊ້ຳ
    const existing = await Payroll.findAll({ where: { period }, attributes: ["currency_id"], raw: true, transaction: t });
    const have = new Set(existing.map(keyOfPayroll));
    const todo = byPayKey(employees, month).filter(([key]) => !have.has(key));
    if (!todo.length) return fail(`ເດືອນ ${periodText(period)} ມີໃບເງິນເດືອນແລ້ວ${existing.length > 1 ? " (ຄົບທຸກສະກຸນ)" : ""}`);

    const created: number[] = [];
    for (const [key, people] of todo) {
      const payroll = (await draftFor(period, month, key, Number(actorOf(req)) || null, t))!;
      const ctx = await inCurrency(month, key, payroll, t);
      const src = await sourcesOf(ctx, people.map((e) => e._uuid), period, null, t);
      await PayrollLine.bulkCreate(people.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, ctx, src) })), { transaction: t });
      await refreshTotals(payroll, t);
      created.push(payroll._uuid);
    }
    await t.commit();
    await reply(res, created[0], `Successfully created payroll (${created.length})`);
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error creating payroll");
  }
};

/**
 * ໃບຮ່າງຂອງເດືອນ period ສະກຸນ key — ມີແລ້ວ = ໃບນັ້ນ (ລັອກແຖວ), ບໍ່ມີ = ສ້າງໃໝ່ (ຍັງບໍ່ມີລາຍຄົນ).
 * ໃບຂອງສະກຸນນັ້ນສົ່ງ / ຈ່າຍແລ້ວ = null (ເພີ່ມຄົນບໍ່ໄດ້)
 */
const draftFor = async (period: string, month: MonthContext, key: number, actor: number | null, t: Transaction) => {
  const found = await Payroll.findOne({ where: { period, currency_id: key || null }, transaction: t, lock: t.LOCK.UPDATE });
  if (found) return Number(found.status) === DRAFT ? found : null;
  const fx = (await inCurrency(month, key, null, t)).fx;
  return Payroll.create({
    period, start_date: month.start, end_date: month.end, workdays: workdaysOf(month), status: DRAFT, ...fxFieldsOf(fx), createdbyid: actor,
  }, { transaction: t });
};

/**
 * ຄົນທີ່ສະກຸນເງິນເດືອນປ່ຽນ (ການເຄື່ອນໄຫວ / ແກ້ຂໍ້ມູນ / ສະກຸນຂອງບໍລິສັດ) ຖືກເອົາອອກຈາກໃບຮ່າງເກົ່າແລ້ວ → ເພີ່ມເຂົ້າໃບຮ່າງຂອງສະກຸນໃໝ່
 * ໃນເດືອນດຽວກັນ (ຍັງບໍ່ມີ = ສ້າງ). ໃບຂອງສະກຸນນັ້ນສົ່ງ / ຈ່າຍແລ້ວ = ຂ້າມ — HR ເພີ່ມໄດ້ຫຼັງດຶງຄືນ (ຄິດໄລ່ໃໝ່)
 */
const placeInCurrency = async (period: string, month: MonthContext, people: any[], t: Transaction) => {
  for (const [key, list] of byPayKey(people, month)) {
    const payroll = await draftFor(period, month, key, null, t);
    if (!payroll) continue;
    const have = new Set((await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, attributes: ["employee_id"], raw: true, transaction: t }))
      .map((l: any) => Number(l.employee_id)));
    const add = list.filter((e) => !have.has(Number(e._uuid)));
    if (!add.length) continue;
    const ctx = await inCurrency(month, key, payroll, t);
    const src = await sourcesOf(ctx, add.map((e) => Number(e._uuid)), period, payroll._uuid, t);
    await PayrollLine.bulkCreate(add.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, ctx, src) })), { transaction: t });
    await refreshTotals(payroll, t);
  }
};

/**
 * PUT /payroll/recalc/:id — ຄິດໄລ່ໃໝ່ (ໃບຮ່າງ): ດຶງເງິນເດືອນພື້ນຖານ/ບັນຊີທະນາຄານ/ການເຂົ້າວຽກ/OT ແລະ ຕັ້ງຄ່າລ່າສຸດ,
 * ເພີ່ມຄົນຂອງສະກຸນນີ້ທີ່ຍັງບໍ່ມີ; ຄົນທີ່ສະກຸນປ່ຽນ ຍ້າຍໄປໃບຂອງສະກຸນໃໝ່. ເງິນເພີ່ມ/ຫັກທີ່ປ້ອນເອງ ແລະ ຄ່າທີ່ກຳນົດເອງ ຢູ່ຄືເກົ່າ
 */
export const recalcPayroll = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  try {
    const payroll = await draftOf(decodeId(req), t);
    if ("code" in payroll) {
      await t.rollback();
      res.status(payroll.code).json({ message: payroll.message });
      return;
    }
    const month = await monthContextOf(payroll.period, t);
    const key = keyOfPayroll(payroll);
    const ctx = await inCurrency(month, key, payroll, t);
    const lines = await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
    const everyone = await eligibleEmployees(month, t);
    const eligible = everyone.filter((e) => payKeyOf(e, month) === key);
    const lineEmployeeIds = lines.map((l) => Number(l.employee_id));
    const extra = await Employee.findAll({
      where: { _uuid: { [Op.in]: lineEmployeeIds.filter((id) => !everyone.some((e) => e._uuid === id)) } },
      include: employeeInclude,
      transaction: t,
    });
    const employees = new Map([...everyone, ...extra].map((e) => [e._uuid, e]));
    const src = await sourcesOf(ctx, [...employees.keys()], payroll.period, payroll._uuid, t);

    const moved: Employee[] = [];
    for (const line of lines) {
      const emp = employees.get(Number(line.employee_id));
      if (!emp) continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
      if (payKeyOf(emp, month) !== key) {
        // ສະກຸນເງິນເດືອນປ່ຽນ → ໄປໃບຂອງສະກຸນໃໝ່ (ຍອດທີ່ປ້ອນເອງເປັນສະກຸນເກົ່າ — ບໍ່ເອົາໄປ)
        moved.push(emp);
        await line.destroy({ transaction: t });
        continue;
      }
      await line.update({ ...buildLine(emp, ctx, src, line), updatedAt: new Date() }, { transaction: t });
    }
    const missing = eligible.filter((e) => !lineEmployeeIds.includes(e._uuid));
    if (missing.length) {
      await PayrollLine.bulkCreate(
        missing.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, ctx, src) })),
        { transaction: t }
      );
    }
    await payroll.update({ workdays: workdaysOf(month), start_date: ctx.start, end_date: ctx.end, ...fxFieldsOf(ctx.fx) }, { transaction: t });
    await refreshTotals(payroll, t);
    if (moved.length) await placeInCurrency(payroll.period, month, moved, t);
    await t.commit();
    await reply(res, payroll._uuid, `Successfully recalculated payroll (+${missing.length}${moved.length ? `, -${moved.length}` : ""})`);
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error recalculating payroll");
  }
};

/** ຄ່າທີ່ປ້ອນເອງຈາກ body ທັບແຖວເດີມ — ບໍ່ສົ່ງ = ຄືເກົ່າ; ຈຳນວນເງິນຕິດລົບ = error; ປັດຕາມທົດສະນິຍົມຂອງສະກຸນ */
const manualOf = (line: any, body: any, decimals = 0): Record<string, any> | { error: string } => {
  const manual: Record<string, any> = Object.fromEntries(MANUAL_FIELDS.map((f) => [f, line[f]]));
  for (const field of MONEY_FIELDS) {
    if (body[field] === undefined) continue;
    const n = Number(body[field]);
    if (!Number.isFinite(n) || n < 0) return { error: "ຈຳນວນເງິນຕ້ອງບໍ່ຕິດລົບ" };
    manual[field] = roundMoney(n, decimals);
  }
  for (const field of MODE_FIELDS) {
    if (body[field] === undefined) continue;
    const mode = Number(body[field]);
    if (!LINE_MODES.includes(mode)) return { error: "ວິທີຄິດບໍ່ຖືກຕ້ອງ" };
    manual[field] = mode;
  }
  if (body.overtime_mode !== undefined) {
    const mode = Number(body.overtime_mode);
    if (mode !== MODE_MANUAL && mode !== MODE_POLICY) return { error: "ວິທີຄິດລ່ວງເວລາບໍ່ຖືກຕ້ອງ" };
    manual.overtime_mode = mode;
  }
  if (body.advance_mode !== undefined) {
    const mode = Number(body.advance_mode);
    if (mode !== MODE_MANUAL && mode !== MODE_POLICY) return { error: "ວິທີຫັກເງິນເບີກບໍ່ຖືກຕ້ອງ" };
    manual.advance_mode = mode;
  }
  if (body.note !== undefined) manual.note = String(body.note ?? "").trim().slice(0, 255) || null;
  return manual;
};

/** OT ຂອງຄົນໃນແຖວ ຕາມບັນທຶກ OT ປັດຈຸບັນຂອງເດືອນ → ຖັນ ot_* ຂອງແຖວ */
const otFieldsOf = (ot: OvertimeTotals = NO_OVERTIME) => ({ ot_hours: ot.hours, ot_weighted_hours: ot.weighted, ot_fixed_amount: ot.fixed });

/** ສະກຸນ + ອັດຕາ ຂອງໃບຮ່າງ (ສະກຸນຂອງໃບ + ວັນສິ້ນຮອບ / ອັດຕາທີ່ HR ແກ້) */
const draftFxFor = async (payroll: Payroll, t?: Transaction) =>
  draftFxOf(keyOfPayroll(payroll) || null, payroll, (await cycleOf(payroll.period, t)).end, t);

/**
 * ຄິດແຖວໃໝ່ດ້ວຍຕັ້ງຄ່າ, ເວລາເຮັດວຽກ, ບັນທຶກ OT, ເງິນເບີກ, ມື້ລາ ແລະ ລາຍໄດ້ເພີ່ມປັດຈຸບັນ (ບັນທຶກຫຼັງສ້າງໃບ ກໍ່ຂຶ້ນທັນທີ).
 * entries = ລາຍໄດ້ເພີ່ມທີ່ກຳລັງແກ້ໃນຟອມ (ຍັງບໍ່ບັນທຶກ)
 */
const recompute = async (line: any, manual: Record<string, any>, payroll: Payroll, t?: Transaction, entries: ExtraEntry[] = []) => {
  const employeeId = Number(line.employee_id);
  const [settings, company, employee, month] = await Promise.all([
    loadPayrollSettings(t),
    findCompany(t),
    Employee.findByPk(employeeId, { attributes: ["work_status"], transaction: t }),
    cycleOf(payroll.period, t),
  ]);
  const fx = await draftFxOf(keyOfPayroll(payroll) || null, payroll, month.end, t);
  const [overtime, advances, lateLeft, assets, extra, extraItems] = await Promise.all([
    overtimeByEmployee([employeeId], month.start, month.end, settings, t, fx.decimals),
    advancesByEmployee([employeeId], payroll.period, t, fx),
    lateLeftFor([employeeId], payroll.period, settings, payroll._uuid),
    assetDuesByEmployee([employeeId], payroll.period, fx.currency_id, t),
    extraPayByEmployee([employeeId], payroll.period, fx.currency_id, t),
    entries.length ? loadExtraItems(t) : [],
  ]);
  const ot = otFieldsOf(overtime.get(employeeId));
  const advance = advances.get(employeeId) ?? NO_ADVANCE;
  // ແຖວຂອງຄົນທີ່ອອກໃນຮອບນີ້ (resignation_id) = ຫັກເງິນເບີກຄ້າງທັງໝົດ ຄືຄົນທີ່ອອກແລ້ວ
  const advanceFields = { advance_due: advanceDueOf(line.resignation_id ? { work_status: RESIGNED } : employee ?? {}, advance), advance_balance: advance.balance };
  // ນາທີຕໍ່ມື້ຂອງແຖວ (ຕາມກະ/ສາຂາ ຕອນສ້າງ/ຄິດໄລ່ໃໝ່) — ແຖວເກົ່າທີ່ບໍ່ມີ = ເວລາຂອງບໍລິສັດ
  const minutesPerDay = Number(line.minutes_per_day) || workRulesOf(company).minutesPerDay;
  // ຄ່າຊັບສິນທີ່ຫັກເດືອນນີ້ (ຕາມການຮັບຄືນປັດຈຸບັນ)
  const asset = assets.get(employeeId);
  const assetFields = { asset_note: asset?.note ?? null };
  // ເງິນອຸດໜູນ / ສະຫວັດດີການຂອງແຖວຢູ່ຄືເກົ່າ — ປ່ຽນແຕ່ລາຍໄດ້ເພີ່ມ
  const auto = ((json(line.allowance_items) ?? []) as AllowanceItem[]).filter((item) => !item.extra_id);
  const extraNow = extra.get(employeeId) ?? [];
  const itemFields = itemFieldsOf([...auto, ...(entries.length ? overlayExtra(extraNow, entries, extraItems) : extraNow)], fx.decimals);
  const input = { ...line.get({ plain: true }), ...manual, ...itemFields, ...ot, ...advanceFields, late_leave_left: lateLeftOf(lateLeft, employeeId), asset_due: asset?.amount ?? 0 };
  return { ...itemFields, ...ot, ...advanceFields, ...assetFields, ...computeLine(input, settings, minutesPerDay, fx) };
};

/** ລາຍໄດ້ເພີ່ມທີ່ສົ່ງມາກັບຟອມແກ້ລາຍຄົນ (body.extra_items) — ບໍ່ສົ່ງ = ບໍ່ແຕະ */
const extraEntriesOf = async (line: any, payroll: Payroll, body: any, fx: PayFx, t?: Transaction): Promise<ExtraEntry[] | { error: string }> => {
  if (body?.extra_items === undefined) return [];
  const [items, current] = await Promise.all([
    loadExtraItems(t), extraPayByEmployee([Number(line.employee_id)], payroll.period, fx.currency_id, t),
  ]);
  const have = new Set((current.get(Number(line.employee_id)) ?? []).map((item) => Number(item.extra_id)));
  return parseExtraEntries(body.extra_items, items, have, fx.decimals);
};

/**
 * ໃຫ້ໃບເງິນເດືອນຮ່າງຂອງເດືອນ (ທຸກສະກຸນ) ຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (ບໍ່ຕ້ອງກົດຄິດໄລ່ໃໝ່) — ເອີ້ນຫຼັງ ການເຂົ້າວຽກ / ລາພັກ / ວັນພັກ / OT /
 * ເງິນເບີກ / ຂໍ້ມູນພະນັກງານ / ຕັ້ງຄ່າ ປ່ຽນ. employeeIds = null ທຸກແຖວຂອງໃບ. ສະເພາະແຖວທີ່ມີຢູ່ (ຄົນທີ່ HR ເອົາອອກບໍ່ກັບມາເອງ);
 * ຄ່າທີ່ປ້ອນເອງຢູ່ຄືເກົ່າ. ຄົນທີ່ສະກຸນເງິນເດືອນປ່ຽນ ຍ້າຍໄປໃບຮ່າງຂອງສະກຸນໃໝ່ (ໃບຮ່າງທີ່ບໍ່ເຫຼືອໃຜຍ້ອນການຍ້າຍ = ລຶບ).
 * ບໍ່ມີໃບຮ່າງ / ໃບຈ່າຍແລ້ວ = ບໍ່ເຮັດຫຍັງ. ບໍ່ throw — ວຽກຫຼັກບັນທຶກແລ້ວ, HR ຍັງກົດຄິດໄລ່ໃໝ່ໄດ້
 */
export const syncDraftPayroll = (period: string, employeeIds: number[] | null = null) =>
  // ໃບເງິນເດືອນເປັນຂອງທັງບໍລິສັດ — ຄິດຄືນຄົບທຸກຄົນ ເຖິງວ່າຫົວໜ້າສາຂາເປັນຜູ້ແກ້ຂໍ້ມູນ
  acrossBranches(() => syncDraft(period, employeeIds));

const syncDraft = async (period: string, employeeIds: number[] | null) => {
  if (employeeIds && !employeeIds.length) return;
  const t = await Payroll.sequelize!.transaction();
  try {
    const drafts = await Payroll.findAll({ where: { period, status: DRAFT }, order: [["_uuid", "ASC"]], transaction: t, lock: t.LOCK.UPDATE });
    const linesOf = new Map<number, PayrollLine[]>();
    for (const payroll of drafts) {
      linesOf.set(payroll._uuid, await PayrollLine.findAll({
        where: { payroll_id: payroll._uuid, ...(employeeIds ? { employee_id: { [Op.in]: employeeIds } } : {}) },
        transaction: t,
      }));
    }
    const ids = [...new Set([...linesOf.values()].flat().map((l) => Number(l.employee_id)))];
    if (!ids.length) {
      await t.rollback();
      return;
    }
    const [month, employees] = await Promise.all([
      monthContextOf(period, t, ids),
      Employee.findAll({ where: { _uuid: { [Op.in]: ids } }, include: employeeInclude, transaction: t }),
    ]);
    const byId = new Map(employees.map((e) => [e._uuid, e]));
    const moved: Employee[] = [];
    const emptied: Payroll[] = [];
    for (const payroll of drafts) {
      const lines = linesOf.get(payroll._uuid)!;
      if (!lines.length) continue;
      const key = keyOfPayroll(payroll);
      const ctx = await inCurrency(month, key, payroll, t);
      const src = await sourcesOf(ctx, lines.map((l) => Number(l.employee_id)), period, payroll._uuid, t);
      let removed = 0;
      for (const line of lines) {
        const emp = byId.get(Number(line.employee_id));
        if (!emp) continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
        if (payKeyOf(emp, month) !== key) {
          moved.push(emp);
          removed++;
          await line.destroy({ transaction: t });
          continue;
        }
        await line.update({ ...buildLine(emp, ctx, src, line), updatedAt: new Date() }, { transaction: t });
      }
      // ອັດຕາຂອງວັນສິ້ນຮອບ (ອັດຕາທີ່ HR ແກ້ເອງ ຢູ່ຄືເກົ່າ)
      await payroll.update({
        workdays: workdaysOf(month), start_date: ctx.start, end_date: ctx.end, ...fxFieldsOf(ctx.fx), fx_rate_manual: Number(payroll.fx_rate_manual) === 1 ? 1 : 0,
      }, { transaction: t });
      await refreshTotals(payroll, t);
      if (removed) emptied.push(payroll);
    }
    if (moved.length) {
      await placeInCurrency(period, month, moved, t);
      for (const payroll of emptied) {
        if (!(await PayrollLine.count({ where: { payroll_id: payroll._uuid }, transaction: t }))) await payroll.destroy({ transaction: t });
      }
    }
    await t.commit();
  } catch (error) {
    await t.rollback();
    console.error("❌ syncDraftPayroll:", error);
  }
};

/** ໃບຮ່າງຂອງຮອບທີ່ວັນທີເຫຼົ່ານີ້ຢູ່ (ຫຼັງວັນຕັດຮອບ = ເດືອນຖັດໄປ; ລາພັກຂ້າມຮອບ, ວັນພັກຫຼາຍວັນ) */
export const syncDraftPayrollForDates = async (dates: string[], employeeIds: number[] | null = null) => {
  try {
    for (const period of await payrollPeriodsOf(dates.map(String))) await syncDraftPayroll(period, employeeIds);
  } catch (error) {
    console.error("❌ syncDraftPayrollForDates:", error);
  }
};

/** ທຸກໃບຮ່າງ — ຕັ້ງຄ່າ / ເວລາເຮັດວຽກ ປ່ຽນ, ຫຼື ຂໍ້ມູນພະນັກງານ / ເງິນເບີກຂອງຄົນ ປ່ຽນ */
export const syncDraftPayrolls = async (employeeIds: number[] | null = null) => {
  try {
    const drafts = await Payroll.findAll({ where: { status: DRAFT }, attributes: ["period"], raw: true });
    for (const period of new Set(drafts.map((row) => String(row.period)))) await syncDraftPayroll(period, employeeIds);
  } catch (error) {
    console.error("❌ syncDraftPayrolls:", error);
  }
};

const negativeNet = (net: number) => `ເງິນເດືອນສຸດທິຕິດລົບ (${net.toLocaleString("en-US")}) — ກວດຍອດຫັກ`;

/**
 * POST /payroll/line/preview/:id { …ຄືກັບ PUT /payroll/line/:id } — ຜົນການຄິດໂດຍບໍ່ບັນທຶກ (ຟອມແກ້ລາຍຄົນສະແດງທັນທີ)
 */
export const previewPayrollLine = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const line = await PayrollLine.findByPk(decodeId(req));
    if (!line) {
      res.status(404).json({ message: "ບໍ່ພົບລາຍການເງິນເດືອນ" });
      return;
    }
    const payroll = await Payroll.findByPk(line.payroll_id);
    if (!payroll) {
      res.status(404).json({ message: "ບໍ່ພົບໃບເງິນເດືອນ" });
      return;
    }
    const fx = await draftFxFor(payroll);
    const manual = manualOf(line, req.body || {}, fx.decimals);
    if ("error" in manual) {
      res.status(400).json({ message: manual.error });
      return;
    }
    const entries = await extraEntriesOf(line, payroll, req.body, fx);
    if ("error" in entries) {
      res.status(400).json({ message: entries.error });
      return;
    }
    const data = await recompute(line, manual, payroll, undefined, entries);
    res.status(200).json({ data: { ...data, allowance_items: json(data.allowance_items) ?? [] }, warning: data.net < 0 ? negativeNet(data.net) : null });
  } catch (error) {
    sendError(res, error, "Error previewing payroll line");
  }
};

/**
 * PUT /payroll/line/:id { allowance, overtime, bonus, other_deduction, deduction_mode, absence_deduction, late_deduction,
 * sso_mode, sso_employee, sso_employer, tax_mode, tax, note, extra_items } — ແກ້ລາຍຄົນ (ໃບຮ່າງ); *_mode ≠ 0 = ລະບົບຄິດໃຫ້;
 * extra_items = [{ item_id, price, qty }] ລາຍໄດ້ເພີ່ມຂອງເດືອນ (qty 0 = ເອົາອອກ, ລາຍການທີ່ບໍ່ສົ່ງ = ຄືເກົ່າ)
 * (ບໍ່ສົນຈຳນວນທີ່ສົ່ງມາ). ເງິນສຸດທິຕິດລົບ = ບັນທຶກບໍ່ໄດ້
 */
export const updatePayrollLine = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const line: any = await PayrollLine.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!line) return fail(404, "ບໍ່ພົບລາຍການເງິນເດືອນ");
    const payroll = await draftOf(line.payroll_id, t);
    if ("code" in payroll) return fail(payroll.code, payroll.message);
    const fx = await draftFxFor(payroll, t);
    const manual = manualOf(line, req.body || {}, fx.decimals);
    if ("error" in manual) return fail(400, manual.error);
    const entries = await extraEntriesOf(line, payroll, req.body, fx, t);
    if ("error" in entries) return fail(400, entries.error);

    // ລາຍໄດ້ເພີ່ມເກັບແຍກຈາກແຖວ (tbl_extra_pay) — ບັນທຶກກ່ອນ ແລ້ວຄິດແຖວຈາກຂອງທີ່ບັນທຶກ
    await saveExtraEntries(payroll.period, Number(line.employee_id), fx.currency_id, entries, Number(actorOf(req)) || null, t);
    const values = await recompute(line, manual, payroll, t);
    if (values.net < 0) return fail(400, negativeNet(values.net));
    await line.update({ ...manual, ...values, updatedAt: new Date() }, { transaction: t });
    await refreshTotals(payroll, t);
    await t.commit();
    await reply(res, payroll._uuid, "Successfully updated payroll line");
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error updating payroll line");
  }
};

/**
 * PUT /payroll/rate/:id { rate } — ອັດຕາແລກປ່ຽນຂອງໃບຮ່າງສະກຸນຕ່າງປະເທດ (1 ໜ່ວຍ = rate ກີບ) ທີ່ໃຊ້ຄິດອາກອນ / ປກສ ແລະ ລົງບັນຊີ;
 * rate ວ່າງ = ກັບໃຊ້ອັດຕາຂອງວັນສິ້ນຮອບ (ຕາຕະລາງອັດຕາແລກປ່ຽນ). ຄິດທຸກແຖວໃໝ່
 */
export const setPayrollRate = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const payroll = await draftOf(decodeId(req), t);
    if ("code" in payroll) return fail(payroll.code, payroll.message);
    const fx = await draftFxFor(payroll, t);
    if (isBaseFx(fx)) return fail(400, "ໃບເງິນເດືອນນີ້ເປັນສະກຸນກີບ — ບໍ່ຕ້ອງໃຊ້ອັດຕາແລກປ່ຽນ");
    const raw = req.body?.rate;
    const auto = raw === undefined || raw === null || raw === "";
    const rate = auto ? null : Number(raw);
    if (!auto && !(Number.isFinite(rate) && rate! > 0 && rate! < 1e9)) return fail(400, "ອັດຕາແລກປ່ຽນຕ້ອງຫຼາຍກວ່າ 0");
    await payroll.update({
      currency_id: fx.currency_id, fx_rate: auto ? null : Math.round(rate! * 10000) / 10000, fx_rate_manual: auto ? 0 : 1, updatedAt: new Date(),
    }, { transaction: t });
    await t.commit();
    // ຄິດທຸກແຖວໃໝ່ດ້ວຍອັດຕາໃໝ່ (ອັດຕາອັດຕະໂນມັດ = ອ່ານຈາກຕາຕະລາງຄືນ)
    await syncDraftPayroll(payroll.period);
    await reply(res, payroll._uuid, "ບັນທຶກອັດຕາແລກປ່ຽນແລ້ວ");
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error saving payroll rate");
  }
};

/** DELETE /payroll/line/:id — ເອົາຄົນອອກຈາກໃບຮ່າງ (ຄິດໄລ່ໃໝ່ຈະເພີ່ມຄືນ ຖ້າຍັງຕ້ອງຈ່າຍ) */
export const deletePayrollLine = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  try {
    const line = await PayrollLine.findByPk(decodeId(req), { transaction: t });
    const payroll = line ? await draftOf(line.payroll_id, t) : { code: 404, message: "ບໍ່ພົບລາຍການເງິນເດືອນ" };
    if ("code" in payroll) {
      await t.rollback();
      res.status(payroll.code).json({ message: payroll.message });
      return;
    }
    await line!.destroy({ transaction: t });
    await refreshTotals(payroll, t);
    await t.commit();
    await reply(res, payroll._uuid, "Successfully deleted payroll line");
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error deleting payroll line");
  }
};

/** DELETE /payroll/:id — ລຶບໃບຮ່າງທັງໃບ */
export const deletePayroll = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  try {
    const payroll = await draftOf(decodeId(req), t);
    if ("code" in payroll) {
      await t.rollback();
      res.status(payroll.code).json({ message: payroll.message });
      return;
    }
    await PayrollLine.destroy({ where: { payroll_id: payroll._uuid }, transaction: t });
    await payroll.destroy({ transaction: t });
    await t.commit();
    res.status(200).json({ message: "Successfully deleted payroll" });
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error deleting payroll");
  }
};

/**
 * GET /payroll/expense-default — ຄ່າຕັ້ງຕົ້ນຂອງ "ບັນທຶກເປັນລາຍຈ່າຍ" ໃນຟອມຈ່າຍເງິນເດືອນ: record = ໃບທີ່ຈ່າຍຫຼ້າສຸດໄດ້ບັນທຶກໄວ້,
 * sub = ລາຍການຍ່ອຍທີ່ໃຊ້ຫຼ້າສຸດ (ຍັງໃຊ້ງານຢູ່ເທົ່ານັ້ນ)
 */
export const getPayrollExpenseDefault = async (_req: Request, res: Response) => {
  try {
    const last = await Payroll.findOne({ where: { status: PAID }, attributes: ["_uuid"], order: [["paidAt", "DESC"], ["_uuid", "DESC"]] });
    const recorded: any = await Expenses.findOne({
      where: { payroll_id: { [Op.ne]: null } },
      attributes: ["_uuid", "payroll_id"],
      include: [subInclude],
      order: [["_uuid", "DESC"]],
    });
    const sub = recorded?.sub;
    const usable = sub && Number(sub.status) === 1 && Number(sub.category?.status) === 1;
    res.status(200).json({
      record: !!last && !!recorded && Number(recorded.payroll_id) === last._uuid,
      sub: usable ? sub : null,
    });
  } catch (error) {
    sendError(res, error, "Error getting payroll expense default");
  }
};

/**
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ: PUT /payroll/pay/:id { pay_date?, description? } — HR ຈ່າຍຈົບເລີຍຈາກໃບຮ່າງ (ຫຼື ໃບທີ່ເຄີຍສົ່ງໃຫ້ບັນຊີ
 * ກ່ອນປ່ຽນແພັກເກດ): ບໍ່ມີບັນຊີເງິນຄັງ, ບໍ່ລົງບັນຊີ, ບໍ່ບັນທຶກລາຍຈ່າຍ — ເກັບແຕ່ປະຫວັດການຈ່າຍ; ເງິນເບີກທີ່ຫັກ ຕັດຍອດຄ້າງ ແລະ ແຈ້ງພະນັກງານຄືກັນ
 */
const payByHr = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const payroll = await Payroll.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!payroll) return fail(404, "ບໍ່ພົບໃບເງິນເດືອນ");
    if (Number(payroll.status) === PAID) return fail(400, "ໃບເງິນເດືອນນີ້ຈ່າຍແລ້ວ");
    const lines: any[] = await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
    const fx = await payrollFxOf(payroll);
    const problem = payProblemOf(payroll, lines, fx);
    if (problem) return fail(400, problem);
    const cycle = await cycleToFreeze(payroll, t);
    if ("error" in cycle) return fail(400, cycle.error);
    const payDate = entryDateOf(req.body?.pay_date, "ວັນທີຈ່າຍເງິນເດືອນ");
    if ("error" in payDate) return fail(400, payDate.error);
    if (payDate.date < cycle.start) return fail(400, "ວັນທີຈ່າຍຕ້ອງບໍ່ກ່ອນຮອບຂອງເງິນເດືອນ");

    const actor = Number(actorOf(req)) || null;
    await payroll.update({
      start_date: cycle.start, end_date: cycle.end, status: PAID, number: payNumberOf(payroll, fx), pay_date: payDate.date, account_id: null,
      description: String(req.body?.description ?? "").trim().slice(0, 255) || `ຈ່າຍ${payrollTitle(payroll, fx)}`,
      return_note: null, returnedbyid: null, returnedAt: null, paidbyid: actor, paidAt: new Date(), updatedAt: new Date(),
    }, { transaction: t });
    const settledAdvances = await applyPayrollRepayments(payroll, lines, payDate.date, actor, t);
    await t.commit();
    await notifyPaid(payroll, lines, actor, fx);
    await notifyAdvancesSettled(settledAdvances, actor);
    await reply(res, payroll._uuid, "ຈ່າຍເງິນເດືອນແລ້ວ");
  } catch (error) {
    await t.rollback();
    if (error instanceof AdvanceMismatch) {
      res.status(400).json({ message: error.message });
      return;
    }
    sendError(res, error, "Error paying payroll");
  }
};

/**
 * PUT /payroll/pay/:id { account_id, pay_date?, description?, expense_sub_id? } — ຈ່າຍເງິນເດືອນ: ຍອດສຸດທິລວມອອກຈາກບັນຊີເງິນຄັງ
 * (ສະກຸນຂອງໃບ, ຍອດໃຊ້ໄດ້ຕ້ອງພໍ) + ລົງບັນຊີຄູ່ (ໜີ້ ເງິນເດືອນ + ປກສ ບໍລິສັດ / ມີ ເງິນສົດ-ທະນາຄານ, ປກສ ຄ້າງຈ່າຍ,
 * ອາກອນຄ້າງຈ່າຍ, ຫັກອື່ນ). ວັນທີຈ່າຍ: ບໍ່ສົ່ງ = ມື້ນີ້, ບໍ່ກ່ອນເດືອນຂອງເງິນເດືອນ ແລະ ບໍ່ເກີນມື້ນີ້.
 * expense_sub_id = ບັນທຶກເປັນລາຍຈ່າຍນຳ (ລາຍການຍ່ອຍຂອງປະເພດລາຍຈ່າຍ) — ບັນທຶກຄູ່ເທົ່ານັ້ນ ບໍ່ຫັກເງິນ / ບໍ່ລົງບັນຊີຊ້ຳ
 */
export const payPayroll = async (req: Request<{ id: string }>, res: Response) => {
  if (!(await companyHasAccounting())) return payByHr(req, res);
  const t = await Payroll.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const payroll = await submittedOf(decodeId(req), t);
    if ("code" in payroll) return fail(payroll.code, payroll.message);
    const body = req.body || {};
    const lines: any[] = await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
    const fx = await payrollFxOf(payroll);
    const problem = payProblemOf(payroll, lines, fx);
    if (problem) return fail(400, problem);
    const total = Number(payroll.total_net) || 0;

    const payDate = entryDateOf(body.pay_date, "ວັນທີຈ່າຍເງິນເດືອນ");
    if ("error" in payDate) return fail(400, payDate.error);
    if (payDate.date < (payroll.start_date ? String(payroll.start_date) : monthOf(payroll.period).start)) return fail(400, "ວັນທີຈ່າຍຕ້ອງບໍ່ກ່ອນຮອບຂອງເງິນເດືອນ");

    const accountId = Number(body.account_id);
    if (!Number.isInteger(accountId)) return fail(400, "ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເງິນ");
    const account: any = await TreasuryAccount.findByPk(accountId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!account || Number(account.status) !== 1) return fail(400, "ບັນຊີທີ່ຈ່າຍເງິນບໍ່ມີ ຫຼື ປິດໃຊ້ງານແລ້ວ");
    const type: any = await TypeTreasury.findByPk(account.type_treasuryid, {
      include: [{ model: Currency, as: "currency", attributes: ["_id", "name"] }],
      transaction: t,
    });
    // ຈ່າຍຈາກບັນຊີສະກຸນດຽວກັບໃບເງິນເດືອນ (ກີບ → ບັນຊີກີບ, USD → ບັນຊີ USD …)
    if ((await currencyFx(type?.currency?._id)).currency_id !== fx.currency_id) {
      return fail(400, `ເງິນເດືອນໃບນີ້ເປັນສະກຸນ ${fx.code} — ຈ່າຍໄດ້ສະເພາະບັນຊີສະກຸນ ${fx.code}`);
    }
    if ((Number(account.balance_treasury) || 0) < total) return fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍເງິນເດືອນ");
    // ບັນທຶກເປັນລາຍຈ່າຍນຳ — ກວດລາຍການຍ່ອຍກ່ອນເງິນອອກ
    const recordAs = body.expense_sub_id ? await resolveSubCategory(body.expense_sub_id, 2, { t }) : null;
    if (recordAs && "error" in recordAs) return fail(400, recordAs.error);

    const actor = Number(actorOf(req)) || null;
    const number = payNumberOf(payroll, fx);
    const description = String(body.description ?? "").trim().slice(0, 255) || `ຈ່າຍ${payrollTitle(payroll, fx)}`;
    await moveBalance(account, {
      direction: MOVE_OUT, amount: total, source: "PAYROLL", sourceId: payroll._uuid,
      docNumber: number, date: payDate.date, description, actorId: actor,
    }, t);
    await payroll.update({
      status: PAID, number, pay_date: payDate.date, account_id: accountId, description, paidbyid: actor, paidAt: new Date(), updatedAt: new Date(),
    }, { transaction: t });
    // ຫັກເງິນເບີກລ່ວງໜ້າ: ຕັດຍອດຄ້າງຂອງແຕ່ລະຄົນ
    const settledAdvances = await applyPayrollRepayments(payroll, lines, payDate.date, actor, t);
    // ລົງບັນຊີຄູ່ — ບໍ່ສຳເລັດ (ເຊັ່ນ ຍັງບໍ່ຜູກບັນຊີ, ປີປິດແລ້ວ) = ບໍ່ຈ່າຍ
    await postPayroll(payroll, t, actor);
    if (recordAs) {
      await recordLinkedExpense({
        link: { payroll_id: payroll._uuid },
        billNo: number,
        payee: `ພະນັກງານ ${lines.length} ຄົນ`,
        itemName: `${description} (${lines.length} ຄົນ)`,
        sub: recordAs.sub,
        account,
        amount: total,
        date: payDate.date,
        description,
        actorId: actor,
      }, t);
    }
    await t.commit();
    await notifyPaid(payroll, lines, actor, fx);
    await notifyAdvancesSettled(settledAdvances, actor);
    // ແຈ້ງ HR ທີ່ສົ່ງໃບນີ້ມາ
    await notifyUser(payroll.submittedbyid, {
      title: `ບັນຊີຈ່າຍ${payrollTitle(payroll, fx)} ແລ້ວ ✅`,
      body: `${lines.length} ຄົນ · ສຸດທິ ${moneyText(total, fx)} · ${account.acountName ?? ""}`.trim(),
      ref: `hr-payroll:${payroll.period}`, actorId: actor,
    });
    await reply(res, payroll._uuid, "Successfully paid payroll");
  } catch (error) {
    await t.rollback();
    if (error instanceof AdvanceMismatch) {
      res.status(400).json({ message: error.message });
      return;
    }
    if (replyGlError(res, error)) return;
    sendError(res, error, "Error paying payroll");
  }
};

/**
 * PUT /payroll/unpay/:id — ຍົກເລີກການຈ່າຍ (ບັນຊີ): ຄືນເງິນເຂົ້າບັນຊີ + ກັບລາຍການບັນຊີຄູ່ + ຖອນການຫັກເງິນເບີກ + ລຶບລາຍຈ່າຍທີ່ບັນທຶກຄູ່ໄວ້
 * ແລ້ວກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ" (ຈ່າຍໃໝ່ ຫຼື ສົ່ງຄືນ HR ໃຫ້ແກ້). ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ = HR ຍົກເລີກເອງ ແລະ ກັບເປັນຮ່າງເລີຍ
 */
export const unpayPayroll = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const payroll = await Payroll.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!payroll) return fail(404, "ບໍ່ພົບໃບເງິນເດືອນ");
    if (Number(payroll.status) !== PAID) return fail(400, "ໃບເງິນເດືອນນີ້ຍັງບໍ່ໄດ້ຈ່າຍ");
    const actor = Number(actorOf(req)) || null;
    const account: any = payroll.account_id
      ? await TreasuryAccount.findByPk(payroll.account_id, { transaction: t, lock: t.LOCK.UPDATE })
      : null;
    if (account) {
      await moveBalance(account, {
        direction: MOVE_IN, amount: Number(payroll.total_net) || 0, source: "PAYROLL_CANCEL", sourceId: payroll._uuid,
        docNumber: payroll.number, description: `ຍົກເລີກ${payroll.description ? ` — ${payroll.description}` : ""}`, actorId: actor,
      }, t);
    }
    await reverseSource("PAYROLL", payroll._uuid, t, actor);
    // ຈ່າຍຫຼັງສິ້ນເດືອນ = ມີໃບລົງຄ້າງຈ່າຍ (ວັນສິ້ນເດືອນ) ນຳ
    await reverseSource("PAYROLL_ACCRUAL", payroll._uuid, t, actor);
    await reversePayrollRepayments(payroll._uuid, t);
    await removeLinkedExpenses({ payroll_id: payroll._uuid }, t);
    const hasBooks = await companyHasAccounting();
    await payroll.update({
      status: hasBooks ? SUBMITTED : DRAFT, number: null, pay_date: null, account_id: null, paidbyid: null, paidAt: null, updatedAt: new Date(),
    }, { transaction: t });
    await t.commit();
    // ໃບຮ່າງຕາມຂໍ້ມູນທີ່ອາດປ່ຽນຫຼັງຈ່າຍ
    if (!hasBooks) await syncDraftPayroll(payroll.period);
    await reply(res, payroll._uuid, "Successfully cancelled payroll payment");
  } catch (error) {
    await t.rollback();
    if (replyGlError(res, error)) return;
    sendError(res, error, "Error cancelling payroll payment");
  }
};

/**
 * PUT /payroll/submit/:id — HR ສົ່ງໃບເງິນເດືອນໃຫ້ບັນຊີຈ່າຍ: ກວດຄືກັບຕອນຈ່າຍ (ມີພະນັກງານ, ບໍ່ມີສຸດທິຕິດລົບ, ຍອດ > 0) ແລ້ວລັອກ
 * (ແກ້ບໍ່ໄດ້ ຂໍ້ມູນເຂົ້າວຽກ/OT/ລາພັກ ຂອງເດືອນນີ້ກໍ່ລັອກ) + ແຈ້ງຝ່າຍບັນຊີ
 */
export const submitPayroll = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Payroll.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const payroll = await draftOf(decodeId(req), t);
    if ("code" in payroll) return fail(payroll.code, payroll.message);
    if (!(await companyHasAccounting())) return fail(400, "ບໍລິສັດນີ້ບໍ່ໄດ້ໃຊ້ໂມດູນບັນຊີ — ກົດຈ່າຍເງິນເດືອນໄດ້ເລີຍ");
    const lines: any[] = await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
    const fx = await payrollFxOf(payroll);
    const problem = payProblemOf(payroll, lines, fx);
    if (problem) return fail(400, problem);
    const cycle = await cycleToFreeze(payroll, t);
    if ("error" in cycle) return fail(400, cycle.error);
    const actor = Number(actorOf(req)) || null;
    await payroll.update({
      start_date: cycle.start, end_date: cycle.end,
      status: SUBMITTED, submittedbyid: actor, submittedAt: new Date(), return_note: null, returnedbyid: null, returnedAt: null, updatedAt: new Date(),
    }, { transaction: t });
    await t.commit();
    await notifyAccounting({
      title: `${payrollTitle(payroll, fx)} ລໍຖ້າບັນຊີຈ່າຍ 💼`,
      body: `${lines.length} ຄົນ · ສຸດທິ ${moneyText(payroll.total_net, fx)} — HR ສົ່ງມາແລ້ວ, ກວດແລ້ວຢືນຢັນຈ່າຍ`,
      ref: `acct:payroll:${payroll._uuid}`, actorId: actor,
    });
    await reply(res, payroll._uuid, "ສົ່ງໃຫ້ບັນຊີແລ້ວ — ລໍຖ້າບັນຊີຈ່າຍ");
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error submitting payroll");
  }
};

/** ກັບເປັນຮ່າງ (HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ) — ຫຼັງ commit ໃບຮ່າງຕາມຂໍ້ມູນທີ່ອາດປ່ຽນລະຫວ່າງລໍຖ້າ */
const backToDraft = async (req: Request<{ id: string }>, res: Response, by: "hr" | "accounting") => {
  const t = await Payroll.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const payroll = await submittedOf(decodeId(req), t);
    if ("code" in payroll) return fail(payroll.code, payroll.message);
    const actor = Number(actorOf(req)) || null;
    const note = String(req.body?.note ?? "").trim().slice(0, 255) || null;
    if (by === "accounting" && !note) return fail(400, "ກະລຸນາບອກເຫດຜົນທີ່ສົ່ງຄືນ HR");
    await payroll.update(by === "accounting"
      ? { status: DRAFT, return_note: note, returnedbyid: actor, returnedAt: new Date(), updatedAt: new Date() }
      : { status: DRAFT, submittedbyid: null, submittedAt: null, updatedAt: new Date() }, { transaction: t });
    await t.commit();
    await syncDraftPayroll(payroll.period);
    if (by === "accounting") {
      await notifyUser(payroll.submittedbyid, {
        title: `ບັນຊີສົ່ງ${payrollTitle(payroll, await payrollFxOf(payroll))} ຄືນ ↩️`,
        body: `ເຫດຜົນ: ${note}`, ref: `hr-payroll:${payroll.period}`, actorId: actor,
      });
    }
    await reply(res, payroll._uuid, by === "accounting" ? "ສົ່ງຄືນ HR ແລ້ວ" : "ດຶງຄືນແລ້ວ — ແກ້ໄຂໄດ້");
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error returning payroll to draft");
  }
};

/** PUT /payroll/recall/:id — HR ດຶງໃບທີ່ສົ່ງໃຫ້ບັນຊີຄືນມາແກ້ (ບັນຊີຍັງບໍ່ໄດ້ຈ່າຍ) */
export const recallPayroll = (req: Request<{ id: string }>, res: Response) => backToDraft(req, res, "hr");

/** PUT /payroll/return/:id { note } — ບັນຊີສົ່ງຄືນ HR ພ້ອມເຫດຜົນ (ເຊັ່ນ ຍອດບໍ່ຖືກ) */
export const returnPayroll = (req: Request<{ id: string }>, res: Response) => backToDraft(req, res, "accounting");

/** GET /accounting/payroll/:id — ບັນຊີເບິ່ງໃບທີ່ສົ່ງມາ / ຈ່າຍແລ້ວ (ລາຍຄົນ, ໄຟລ໌ໂອນເງິນ) — ໃບຮ່າງຂອງ HR ບໍ່ສະແດງ */
export const getPayrollForAccounting = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await findFull(Number(decodeId(req)));
    if (!row || Number(row.status) === DRAFT) {
      res.status(404).json({ message: "ບໍ່ພົບໃບເງິນເດືອນທີ່ສົ່ງໃຫ້ບັນຊີ" });
      return;
    }
    res.status(200).json({ data: { ...(await presentFx(row)), expense: await expenseOf(row._uuid) }, settings: await loadPayrollSettings() });
  } catch (error) {
    sendError(res, error, "Error getting payroll");
  }
};

/**
 * POST /payroll/tax-report { year } — ອາກອນລາຍໄດ້ເງິນເດືອນ ແລະ ປະກັນສັງຄົມ ລາຍເດືອນ ຕໍ່ພະນັກງານ (ສະເພາະເງິນເດືອນທີ່ຈ່າຍແລ້ວ
 * = ຫັກແລ້ວແທ້) — ໃຊ້ແຈ້ງອາກອນເງິນເດືອນ ແລະ ປກສ ປະຈຳເດືອນ, ລວມປີຕໍ່ຄົນ
 */
export const getPayrollTaxReport = async (req: Request, res: Response) => {
  try {
    const year = Number(req.body?.year) || Number(moment().format("YYYY"));
    if (year < 2000 || year > 2100) {
      res.status(400).json({ message: "ປີບໍ່ຖືກຕ້ອງ" });
      return;
    }
    const rows: any[] = await Payroll.findAll({
      where: { status: PAID, period: { [Op.like]: `${year}-%` } },
      attributes: ["_uuid", "period", "number", "pay_date", "currency_id", "fx_rate"],
      include: [{
        model: PayrollLine, as: "lines",
        attributes: [
          "employee_id", "emp_code", "employee_name", "department_name", "gross", "sso_base", "sso_employee", "sso_employer", "taxable", "tax",
          "gross_lak", "sso_base_lak", "sso_employee_lak", "sso_employer_lak", "taxable_lak", "tax_lak",
        ],
      }],
      order: [["period", "ASC"]],
    });
    const n = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
    // ເລກ ປກສ ແລະ ເລກບັດປະຈຳຕົວ (ຂໍ້ມູນພະນັກງານປັດຈຸບັນ) — ໃຊ້ຂຽນແບບແຈ້ງ ປກສ / ອາກອນ
    const ids = [...new Set(rows.flatMap((p) => (p.lines ?? []).map((l: any) => Number(l.employee_id))))];
    const people = new Map((ids.length
      ? await Employee.findAll({ where: { _uuid: ids }, attributes: ["_uuid", "sso_no", "id_card_no"], raw: true }) as any[]
      : []).map((e) => [Number(e._uuid), e]));
    // ແຈ້ງອາກອນ / ປກສ ເປັນກີບສະເໝີ: ໃບສະກຸນອື່ນ = ຍອດກີບທີ່ຄິດໄວ້ (*_lak), ໃບກີບ = ຍອດຂອງແຖວ
    const kipOf = (p: any, l: any, field: string) => (Number(p.currency_id) ? n(l[`${field}_lak`]) : n(l[field]));
    // 1 ເດືອນ = 1 ແຖວ: ໃບແຍກຕາມສະກຸນ (ກີບ / ບາດ / ໂດລາ) ລວມກັນ — ທຸກຍອດເປັນກີບແລ້ວ, ເລກທີ / ວັນຈ່າຍ ຂອງທຸກໃບ
    type MonthRow = { period: string; number: string | null; pay_date: string | null; currency: ReturnType<typeof fxJson>; lines: any[] };
    const months = new Map<string, MonthRow>();
    for (const p of rows) {
      const month: MonthRow = months.get(p.period) ?? { period: p.period, number: null, pay_date: null, currency: fxJson(BASE_FX), lines: [] };
      month.number = [month.number, p.number].filter(Boolean).join(", ") || null;
      month.pay_date = [month.pay_date, p.pay_date ? String(p.pay_date) : null].filter((d): d is string => !!d).sort().pop() ?? null;
      month.lines.push(...(p.lines ?? []).map((l: any) => ({
        employee_id: Number(l.employee_id), emp_code: l.emp_code, employee_name: l.employee_name, department_name: l.department_name,
        sso_no: people.get(Number(l.employee_id))?.sso_no ?? null, id_card_no: people.get(Number(l.employee_id))?.id_card_no ?? null,
        gross: kipOf(p, l, "gross"), sso_base: kipOf(p, l, "sso_base"), sso_employee: kipOf(p, l, "sso_employee"), sso_employer: kipOf(p, l, "sso_employer"),
        taxable: kipOf(p, l, "taxable"), tax: kipOf(p, l, "tax"),
      })));
      months.set(p.period, month);
    }
    for (const month of months.values()) month.lines.sort((a: any, b: any) => String(a.emp_code).localeCompare(String(b.emp_code)));
    res.status(200).json({ year, data: [...months.values()] });
  } catch (error) {
    sendError(res, error, "Error getting payroll tax report");
  }
};
