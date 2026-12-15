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
import { isBaseCurrency, replyGlError, reverseSource } from "../bansi/glCore";
import { postPayroll } from "../bansi/glPosting";
import {
  DEFAULT_SETTINGS, LINE_MODES, MODE_MANUAL, MODE_POLICY, NO_ADVANCE, NO_OVERTIME, advancesByEmployee, computeLine, findPayrollSetting, payrollSetting,
  loadPayrollSettings, overtimeByEmployee, parseBrackets, presentSettings, type AdvanceTotals, type OvertimeTotals, type PayrollSettings,
} from "./payrollRules";
import {
  PERIOD, RESIGNED, WORKING, attendanceByEmployee, findCompany, isWorkday, monthOf, todayLao, workRulesOf,
} from "./workCalendar";
import { loadSchedule, monthStatsOf } from "./workSchedule";
import { loadPayTerms, monthPayOf } from "./payTerms";
import { selfEmployee } from "./attendanceController";
import { companyLogoUrl } from "./hrHelpers";
import { notify } from "./notificationController";
import { AdvanceMismatch, applyPayrollRepayments, notifyAdvancesSettled, reversePayrollRepayments } from "./advanceController";
import { isSimpleMode } from "../bansi/accountSettingController";
import { notifyAccounting, notifyUser } from "./accountingDesk";
import { companyHasAccounting } from "../../middleware/accountingAccess";
import Users from "../../models/userModel";
import { cycleOf, currentPayrollPeriod, cycleText, payrollPeriodsOf, type Cycle } from "./payCycle";

/**
 * ເງິນເດືອນປະຈຳເດືອນ: HR ສ້າງໃບ (ຄິດຈາກເງິນເດືອນພື້ນຖານ + ການເຂົ້າວຽກ) → ແກ້ລາຍຄົນ (ເງິນເພີ່ມ / ຫັກ / ປກສ / ອາກອນ)
 * → ສົ່ງໃຫ້ບັນຊີ (ລັອກ; HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ ພ້ອມເຫດຜົນ) → ບັນຊີຢືນຢັນຈ່າຍ (ເງິນອອກຈາກບັນຊີເງິນຄັງສະກຸນກີບ + ລົງບັນຊີຄູ່
 * + ຕັດຍອດເງິນເບີກລ່ວງໜ້າ) → ແຈ້ງພະນັກງານທຸກຄົນ. HR ບໍ່ແຕະເງິນ. ແກ້ໄຂໄດ້ສະເພາະໃບຮ່າງ; ຍົກເລີກການຈ່າຍ (ບັນຊີ) = ກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ".
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ (companyHasAccounting): HR ກົດຈ່າຍຈາກໃບຮ່າງ ຈົບເລີຍ (payByHr) — ບໍ່ມີບັນຊີເງິນຄັງ / ລົງບັນຊີ / ລາຍຈ່າຍ.
 * ໃບຮ່າງຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (syncDraftPayroll): ການເຂົ້າວຽກ, ລາພັກ, ວັນພັກ, OT, ເງິນເບີກ, ຂໍ້ມູນພະນັກງານ ແລະ ຕັ້ງຄ່າ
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
];
const LINE_NUMBER_FIELDS = [
  "basic_salary", "base_pay", "absence_deduction", "late_deduction", "allowance", "overtime", "bonus", "gross",
  "sso_base", "sso_employee", "sso_employer", "taxable", "tax", "other_deduction", "advance_due", "advance_balance", "advance_deduction", "net",
  "ot_hours", "ot_weighted_hours", "ot_fixed_amount", "shift_allowance", "allowance_auto", "allowance_untaxed", "allowance_no_sso",
  // ມື້ທີ່ມີເຄິ່ງມື້ໄດ້ (DECIMAL — ລາ / ຂາດເຄິ່ງມື້)
  "present_days", "leave_days", "unpaid_days", "absent_days",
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
    // ເງິນອຸດໜູນແຕ່ລະປະເພດ ແລະ ຊ່ວງເງິນເດືອນ (ປ່ຽນກາງເດືອນ) — ສະລິບສະແດງລາຍການ
    allowance_items: json(r.allowance_items) ?? [],
    salary_segments: json(r.salary_segments),
  };
};

const present = (row: any) => {
  const r = row.get({ plain: true });
  return {
    ...r,
    ...numbers(r, NUMBER_FIELDS),
    lines: r.lines?.map(presentLine),
    /** ຮອບສິ້ນສຸດແລ້ວບໍ່ — ຍັງບໍ່ສິ້ນສຸດ ມື້ທີ່ຍັງບໍ່ຮອດບໍ່ນັບເປັນຂາດວຽກ (ໃບເກົ່າທີ່ບໍ່ມີວັນທີ = ເດືອນປະຕິທິນ) */
    complete: (r.end_date ? String(r.end_date) : monthOf(r.period).end) < todayLao(),
  };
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
 * ທຸກຢ່າງທີ່ຕ້ອງໃຊ້ຄິດເງິນເດືອນຂອງເດືອນ — ຮອບ (ວັນຕັດຮອບ: payCycle), ຕັ້ງຄ່າ, ເວລາເຮັດວຽກ (ບໍລິສັດ / ສາຂາ / ກະ / ຕາຕະລາງກະ), ວັນພັກ.
 * ການເຂົ້າວຽກ, ລາພັກ, OT ນັບສະເພາະມື້ໃນຮອບ
 */
const contextOf = async (period: string, t?: Transaction, employeeIds: number[] | null = null) => {
  const [cycle, settings] = await Promise.all([cycleOf(period, t), loadPayrollSettings(t)]);
  return contextIn(cycle, settings, employeeIds, t);
};

/** context ເມື່ອຮູ້ຮອບ ແລະ ຕັ້ງຄ່າແລ້ວ — ໂຫຼດເວລາເຮັດວຽກ ແລະ ເງື່ອນໄຂເງິນເດືອນຂອງຮອບ (ໃຫ້ອ່ານຢ່າງອື່ນຂອງຮອບພ້ອມກັນໄດ້) */
const contextIn = async (cycle: Cycle, settings: PayrollSettings, employeeIds: number[] | null = null, t?: Transaction) => {
  const [sched, terms] = await Promise.all([
    loadSchedule(cycle.start, cycle.end, employeeIds, t),
    loadPayTerms(employeeIds, cycle.start, cycle.end, t),
  ]);
  return { ...cycle, settings, sched, terms, today: todayLao() };
};

type Context = Awaited<ReturnType<typeof contextOf>>;

/** ມື້ເຮັດວຽກທັງເດືອນຕາມເວລາຂອງບໍລິສັດ (ຫົວໃບເງິນເດືອນ — ແຕ່ລະຄົນນັບຕາມກະ/ສາຂາຂອງຕົນໃນແຖວ) */
const workdaysOf = (ctx: Context) => ctx.dates.filter((d) => isWorkday(d, ctx.sched.base, ctx.sched.holidays)).length;

/**
 * ແຖວເງິນເດືອນຂອງພະນັກງານ: ສຳເນົາຂໍ້ມູນພະນັກງານ + ສະຖິຕິການເຂົ້າວຽກ + OT ແລະ ງວດເງິນເບີກຂອງເດືອນ + ຄ່າທີ່ປ້ອນເອງ (ຈາກແຖວເດີມ ຖ້າມີ)
 * → ຄິດໃໝ່ທັງແຖວ. ລາອອກແລ້ວ = ຫັກເງິນເບີກທີ່ຄ້າງທັງໝົດໃນເງິນເດືອນງວດນີ້ (ຫັກບໍ່ໝົດ HR ຮັບຄືນເງິນສົດ)
 */
const buildLine = (emp: any, attendance: Map<string, any>, ctx: Context, existing?: any, ot: OvertimeTotals = NO_OVERTIME, advance: AdvanceTotals = NO_ADVANCE) => {
  const { stats, plans, states } = monthStatsOf(emp, attendance, ctx.dates, ctx.sched, ctx.today, ctx.settings.late_grace_minutes);
  // ເງິນເດືອນ (ແບ່ງຕາມມື້ເມື່ອປ່ຽນກາງເດືອນ) + ເງິນອຸດໜູນຕາມປະເພດ
  const pay = monthPayOf(emp, ctx.terms.timeline, ctx.terms.allowances, ctx.dates, plans, states, stats.workdays);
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
    allowance_auto: pay.allowance_auto,
    allowance_untaxed: pay.allowance_untaxed,
    allowance_no_sso: pay.allowance_no_sso,
    allowance_items: pay.allowance_items.length ? JSON.stringify(pay.allowance_items) : null,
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
    shift_allowance: stats.shift_allowance,
    minutes_per_day: stats.minutes_per_day,
    advance_due: advanceDueOf(emp, advance),
    advance_balance: advance.balance,
  };
  return { ...snapshot, ...manual, ...computeLine({ ...snapshot, ...manual } as any, ctx.settings, stats.minutes_per_day) };
};

/** ງວດເງິນເບີກທີ່ຕ້ອງຫັກເດືອນນີ້ — ລາອອກແລ້ວ = ຍອດຄ້າງທັງໝົດ */
const advanceDueOf = (emp: { work_status?: unknown }, advance: AdvanceTotals) => (Number(emp.work_status) === RESIGNED ? advance.balance : advance.due);

/** ຄິດຍອດລວມຂອງໃບຈາກທຸກແຖວ */
const refreshTotals = async (payroll: Payroll, t: Transaction) => {
  const lines: any[] = await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
  const sum = (pick: (l: any) => number) => lines.reduce((n, l) => n + pick(l), 0);
  const n = (v: unknown) => Number(v) || 0;
  await payroll.update({
    employees: lines.length,
    total_base: sum((l) => n(l.base_pay)),
    total_attendance_deduction: sum((l) => n(l.absence_deduction) + n(l.late_deduction)),
    total_additions: sum((l) => n(l.allowance) + n(l.allowance_auto) + n(l.overtime) + n(l.shift_allowance) + n(l.bonus)),
    total_gross: sum((l) => n(l.gross)),
    total_sso_employee: sum((l) => n(l.sso_employee)),
    total_sso_employer: sum((l) => n(l.sso_employer)),
    total_tax: sum((l) => n(l.tax)),
    total_other_deduction: sum((l) => n(l.other_deduction)),
    total_advance_deduction: sum((l) => n(l.advance_deduction)),
    total_net: sum((l) => n(l.net)),
    updatedAt: new Date(),
  }, { transaction: t });
};

/** ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນ (ຕິກ "ບັນທຶກເປັນລາຍຈ່າຍ" ຕອນຈ່າຍ) */
const expenseOf = (payrollId: number) =>
  Expenses.findOne({ where: { payroll_id: payrollId }, attributes: ["_uuid", "number", "status"], include: [subInclude] });

const reply = async (res: Response, id: number, message: string) => {
  const saved = await findFull(id);
  res.status(200).json({ message, data: saved && { ...present(saved), expense: await expenseOf(id) } });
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

const kip = (value: unknown) => `₭ ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;

/** ໃບນີ້ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍໄດ້ບໍ: ມີພະນັກງານ, ບໍ່ມີໃຜສຸດທິຕິດລົບ, ຍອດລວມ > 0 — ຄືນຂໍ້ຄວາມ ຫຼື null */
const payProblemOf = (payroll: Payroll, lines: any[]) => {
  if (!lines.length) return "ໃບເງິນເດືອນນີ້ບໍ່ມີພະນັກງານ";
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
const notifyPaid = (payroll: Payroll, lines: any[], actor: number | null) => notify(lines.map((l) => ({
  employee_id: Number(l.employee_id),
  type: "payroll",
  title: `ເງິນເດືອນ ${periodText(payroll.period)} ໂອນແລ້ວ 💰`,
  body: `ຍອດສຸດທິ ${kip(l.net)}${Number(l.advance_deduction) > 0 ? ` (ຫັກເງິນເບີກ ${kip(l.advance_deduction)})` : ""} — ເບິ່ງສະລິບເງິນເດືອນໄດ້ໃນແອັບ`,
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
    const [row, simple] = await Promise.all([payrollSetting(), isSimpleMode()]);
    res.status(200).json({ data: presentSettings(row), defaults: DEFAULT_SETTINGS, tax_locked: simple });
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
      advance_max_percent: advancePercent,
      advance_max_installments: advanceInstallments,
      budget_category_id: Number(body.budget_category_id) || null,
      cutoff_day: cutoff,
      updatedbyid: Number(actorOf(req)) || null,
    };
    const row = await findPayrollSetting();
    const saved = row ? await row.update({ ...values, updatedAt: new Date() }) : await PayrollSetting.create(values);
    await syncDraftPayrolls();
    res.status(200).json({ message: "Successfully saved payroll setting", data: presentSettings(saved) });
  } catch (error) {
    sendError(res, error, "Error saving payroll setting");
  }
};

// ================= ໃບເງິນເດືອນ

/** POST /payroll/fetch { year? } — ໃບເງິນເດືອນ (ບໍ່ມີລາຍຄົນ) ໃໝ່ສຸດກ່ອນ; ບໍ່ສົ່ງປີ = ທັງໝົດ */
export const getPayrolls = async (req: Request, res: Response) => {
  try {
    const year = String(req.body?.year ?? "");
    const where = /^\d{4}$/.test(year) ? { period: { [Op.like]: `${year}-%` } } : {};
    const rows = await Payroll.findAll({ where, order: [["period", "DESC"]], include: [{ ...accountInclude, as: "account" }] });
    const payerIds = [...new Set(rows.map((r) => Number(r.paidbyid)).filter(Boolean))];
    const [current, settings, payers] = await Promise.all([
      currentPayrollPeriod(),
      loadPayrollSettings(),
      payerIds.length ? Users.findAll({ where: { user_uuid: payerIds }, attributes: ["user_uuid", "user_name"] }) : [],
    ]);
    const nameOf = new Map(payers.map((u: any) => [Number(u.user_uuid), u.user_name]));
    // cutoff_day: ໜ້າເວັບຄິດຮອບຂອງເດືອນທີ່ຍັງບໍ່ສ້າງໃບ (ໃບທີ່ມີແລ້ວມີ start_date / end_date ຂອງມັນ)
    const data = rows.map((r) => ({ ...present(r), paid_by: nameOf.get(Number(r.paidbyid)) ?? null }));
    res.status(200).json({ data, current_period: current, cutoff_day: settings.cutoff_day });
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
          attributes: ["_uuid", "period", "workdays", "number", "pay_date"],
        }],
        order: [[{ model: Payroll, as: "payroll" }, "period", "DESC"]],
      }),
      findCompany(),
    ]);
    res.status(200).json({
      data: lines.map(presentLine),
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
    const month = String(req.query.month ?? "");
    const period = PERIOD.test(month) ? month : current;
    if (period > current) {
      res.status(400).json({ message: "ເດືອນທີ່ຍັງບໍ່ຮອດ ກວດເງິນເດືອນບໍ່ໄດ້" });
      return;
    }
    const { employee } = self;
    const employeeId = employee._uuid;
    // ຮອບ + ຕັ້ງຄ່າກ່ອນ, ແລ້ວອ່ານເວລາເຮັດວຽກ, ການເຂົ້າວຽກ, OT ແລະ ແຖວເດີມຂອງຮອບພ້ອມກັນ
    const [payroll, cycle, settings, advances] = await Promise.all([
      Payroll.findOne({ where: { period }, attributes: ["_uuid", "status", "pay_date"] }),
      cycleOf(period),
      loadPayrollSettings(),
      advancesByEmployee([employeeId], period),
    ]);
    const [ctx, existing, attendance, overtime] = await Promise.all([
      contextIn(cycle, settings, [employeeId]),
      payroll ? PayrollLine.findOne({ where: { payroll_id: payroll._uuid, employee_id: employeeId } }) : null,
      attendanceByEmployee([employeeId], cycle.start, cycle.end),
      overtimeByEmployee([employeeId], cycle.start, cycle.end, settings),
    ]);
    const rows = attendance.get(employeeId) ?? new Map();
    const { stats } = monthStatsOf(employee as any, rows, ctx.dates, ctx.sched, ctx.today, settings.late_grace_minutes);
    const paid = !!payroll && Number(payroll.status) === PAID && !!existing;
    const line = paid ? existing : buildLine(employee, rows, ctx, existing ?? undefined, overtime.get(employeeId), advances.get(employeeId));
    res.status(200).json({
      period,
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
    res.status(200).json({ data: { ...present(row), expense: await expenseOf(row._uuid) }, settings: await loadPayrollSettings() });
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
    const { start, end } = await cycleOf(period);
    res.status(200).json({ current_period: period, cutoff_day: settings.cutoff_day, start, end });
  } catch (error) {
    sendError(res, error, "Error getting payroll cycle");
  }
};

/** POST /payroll/create { period: "YYYY-MM" } — ສ້າງໃບຮ່າງ + ລາຍຄົນຂອງທຸກຄົນທີ່ຕ້ອງຈ່າຍ (1 ໃບ ຕໍ່ ເດືອນ) */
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
    if (await Payroll.count({ where: { period }, transaction: t })) return fail(`ເດືອນ ${periodText(period)} ມີໃບເງິນເດືອນແລ້ວ`);

    const ctx = await contextOf(period, t);
    const employees = await eligibleEmployees(ctx, t);
    if (!employees.length) return fail(`ບໍ່ມີພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນຮອບ ${cycleText(ctx.start, ctx.end)}`);
    const ids = employees.map((e) => e._uuid);
    const attendance = await attendanceByEmployee(ids, ctx.start, ctx.end, t);
    const overtime = await overtimeByEmployee(ids, ctx.start, ctx.end, ctx.settings, t);
    const advances = await advancesByEmployee(ids, period, t);

    const payroll = await Payroll.create({
      period,
      start_date: ctx.start,
      end_date: ctx.end,
      workdays: workdaysOf(ctx),
      status: DRAFT,
      createdbyid: Number(actorOf(req)) || null,
    }, { transaction: t });
    await PayrollLine.bulkCreate(
      employees.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, attendance.get(e._uuid) ?? new Map(), ctx, undefined, overtime.get(e._uuid), advances.get(e._uuid)) })),
      { transaction: t }
    );
    await refreshTotals(payroll, t);
    await t.commit();
    await reply(res, payroll._uuid, "Successfully created payroll");
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error creating payroll");
  }
};

/**
 * PUT /payroll/recalc/:id — ຄິດໄລ່ໃໝ່ (ໃບຮ່າງ): ດຶງເງິນເດືອນພື້ນຖານ/ບັນຊີທະນາຄານ/ການເຂົ້າວຽກ/OT ແລະ ຕັ້ງຄ່າລ່າສຸດ,
 * ເພີ່ມຄົນທີ່ຍັງບໍ່ມີ. ເງິນເພີ່ມ/ຫັກທີ່ປ້ອນເອງ ແລະ ຄ່າທີ່ກຳນົດເອງ ຢູ່ຄືເກົ່າ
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
    const ctx = await contextOf(payroll.period, t);
    const lines = await PayrollLine.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
    const eligible = await eligibleEmployees(ctx, t);
    const lineEmployeeIds = lines.map((l) => Number(l.employee_id));
    const extra = await Employee.findAll({
      where: { _uuid: { [Op.in]: lineEmployeeIds.filter((id) => !eligible.some((e) => e._uuid === id)) } },
      include: employeeInclude,
      transaction: t,
    });
    const employees = new Map([...eligible, ...extra].map((e) => [e._uuid, e]));
    const attendance = await attendanceByEmployee([...employees.keys()], ctx.start, ctx.end, t);
    const overtime = await overtimeByEmployee([...employees.keys()], ctx.start, ctx.end, ctx.settings, t);
    const advances = await advancesByEmployee([...employees.keys()], payroll.period, t);

    for (const line of lines) {
      const emp = employees.get(Number(line.employee_id));
      if (!emp) continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
      await line.update({
        ...buildLine(emp, attendance.get(emp._uuid) ?? new Map(), ctx, line, overtime.get(emp._uuid), advances.get(emp._uuid)),
        updatedAt: new Date(),
      }, { transaction: t });
    }
    const missing = eligible.filter((e) => !lineEmployeeIds.includes(e._uuid));
    if (missing.length) {
      await PayrollLine.bulkCreate(
        missing.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, attendance.get(e._uuid) ?? new Map(), ctx, undefined, overtime.get(e._uuid), advances.get(e._uuid)) })),
        { transaction: t }
      );
    }
    await payroll.update({ workdays: workdaysOf(ctx), start_date: ctx.start, end_date: ctx.end }, { transaction: t });
    await refreshTotals(payroll, t);
    await t.commit();
    await reply(res, payroll._uuid, `Successfully recalculated payroll (+${missing.length})`);
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error recalculating payroll");
  }
};

/** ຄ່າທີ່ປ້ອນເອງຈາກ body ທັບແຖວເດີມ — ບໍ່ສົ່ງ = ຄືເກົ່າ; ຈຳນວນເງິນຕິດລົບ = error */
const manualOf = (line: any, body: any): Record<string, any> | { error: string } => {
  const manual: Record<string, any> = Object.fromEntries(MANUAL_FIELDS.map((f) => [f, line[f]]));
  for (const field of MONEY_FIELDS) {
    if (body[field] === undefined) continue;
    const n = Number(body[field]);
    if (!Number.isFinite(n) || n < 0) return { error: "ຈຳນວນເງິນຕ້ອງບໍ່ຕິດລົບ" };
    manual[field] = Math.round(n);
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

/** ຄິດແຖວໃໝ່ດ້ວຍຕັ້ງຄ່າ, ເວລາເຮັດວຽກ, ບັນທຶກ OT ແລະ ເງິນເບີກປັດຈຸບັນ (ບັນທຶກຫຼັງສ້າງໃບ ກໍ່ຂຶ້ນທັນທີ) */
const recompute = async (line: any, manual: Record<string, any>, t?: Transaction) => {
  const employeeId = Number(line.employee_id);
  const [settings, company, payroll, employee] = await Promise.all([
    loadPayrollSettings(t),
    findCompany(t),
    Payroll.findByPk(line.payroll_id, { attributes: ["period"], transaction: t }),
    Employee.findByPk(employeeId, { attributes: ["work_status"], transaction: t }),
  ]);
  const month = payroll ? await cycleOf(payroll.period, t) : null;
  const ot = otFieldsOf(month ? (await overtimeByEmployee([employeeId], month.start, month.end, settings, t)).get(employeeId) : undefined);
  const advance = payroll ? (await advancesByEmployee([employeeId], payroll.period, t)).get(employeeId) ?? NO_ADVANCE : NO_ADVANCE;
  const advanceFields = { advance_due: advanceDueOf(employee ?? {}, advance), advance_balance: advance.balance };
  // ນາທີຕໍ່ມື້ຂອງແຖວ (ຕາມກະ/ສາຂາ ຕອນສ້າງ/ຄິດໄລ່ໃໝ່) — ແຖວເກົ່າທີ່ບໍ່ມີ = ເວລາຂອງບໍລິສັດ
  const minutesPerDay = Number(line.minutes_per_day) || workRulesOf(company).minutesPerDay;
  return { ...ot, ...advanceFields, ...computeLine({ ...line.get({ plain: true }), ...manual, ...ot, ...advanceFields }, settings, minutesPerDay) };
};

/**
 * ໃຫ້ໃບເງິນເດືອນຮ່າງຂອງເດືອນ ຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (ບໍ່ຕ້ອງກົດຄິດໄລ່ໃໝ່) — ເອີ້ນຫຼັງ ການເຂົ້າວຽກ / ລາພັກ / ວັນພັກ / OT /
 * ເງິນເບີກ / ຂໍ້ມູນພະນັກງານ / ຕັ້ງຄ່າ ປ່ຽນ. employeeIds = null ທຸກແຖວຂອງໃບ. ສະເພາະແຖວທີ່ມີຢູ່ (ຄົນທີ່ HR ເອົາອອກບໍ່ກັບມາເອງ);
 * ຄ່າທີ່ປ້ອນເອງຢູ່ຄືເກົ່າ. ບໍ່ມີໃບຮ່າງ / ໃບຈ່າຍແລ້ວ = ບໍ່ເຮັດຫຍັງ. ບໍ່ throw — ວຽກຫຼັກບັນທຶກແລ້ວ, HR ຍັງກົດຄິດໄລ່ໃໝ່ໄດ້
 */
export const syncDraftPayroll = async (period: string, employeeIds: number[] | null = null) => {
  if (employeeIds && !employeeIds.length) return;
  const t = await Payroll.sequelize!.transaction();
  try {
    const payroll = await Payroll.findOne({ where: { period, status: DRAFT }, transaction: t, lock: t.LOCK.UPDATE });
    const lines = payroll
      ? await PayrollLine.findAll({
        where: { payroll_id: payroll._uuid, ...(employeeIds ? { employee_id: { [Op.in]: employeeIds } } : {}) },
        transaction: t,
      })
      : [];
    if (!payroll || !lines.length) {
      await t.rollback();
      return;
    }
    const ids = lines.map((l) => Number(l.employee_id));
    const ctx = await contextOf(period, t, ids);
    const [employees, attendance, overtime, advances] = await Promise.all([
      Employee.findAll({ where: { _uuid: { [Op.in]: ids } }, include: employeeInclude, transaction: t }),
      attendanceByEmployee(ids, ctx.start, ctx.end, t),
      overtimeByEmployee(ids, ctx.start, ctx.end, ctx.settings, t),
      advancesByEmployee(ids, period, t),
    ]);
    const byId = new Map(employees.map((e) => [e._uuid, e]));
    for (const line of lines) {
      const id = Number(line.employee_id);
      const emp = byId.get(id);
      if (!emp) continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
      await line.update({
        ...buildLine(emp, attendance.get(id) ?? new Map(), ctx, line, overtime.get(id), advances.get(id)),
        updatedAt: new Date(),
      }, { transaction: t });
    }
    await payroll.update({ workdays: workdaysOf(ctx), start_date: ctx.start, end_date: ctx.end }, { transaction: t });
    await refreshTotals(payroll, t);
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
    for (const row of drafts) await syncDraftPayroll(String(row.period), employeeIds);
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
    const manual = manualOf(line, req.body || {});
    if ("error" in manual) {
      res.status(400).json({ message: manual.error });
      return;
    }
    const data = await recompute(line, manual);
    res.status(200).json({ data, warning: data.net < 0 ? negativeNet(data.net) : null });
  } catch (error) {
    sendError(res, error, "Error previewing payroll line");
  }
};

/**
 * PUT /payroll/line/:id { allowance, overtime, bonus, other_deduction, deduction_mode, absence_deduction, late_deduction,
 * sso_mode, sso_employee, sso_employer, tax_mode, tax, note } — ແກ້ລາຍຄົນ (ໃບຮ່າງ); *_mode ≠ 0 = ລະບົບຄິດໃຫ້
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
    const manual = manualOf(line, req.body || {});
    if ("error" in manual) return fail(400, manual.error);

    const values = await recompute(line, manual, t);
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
    const problem = payProblemOf(payroll, lines);
    if (problem) return fail(400, problem);
    const cycle = await cycleToFreeze(payroll, t);
    if ("error" in cycle) return fail(400, cycle.error);
    const payDate = entryDateOf(req.body?.pay_date, "ວັນທີຈ່າຍເງິນເດືອນ");
    if ("error" in payDate) return fail(400, payDate.error);
    if (payDate.date < cycle.start) return fail(400, "ວັນທີຈ່າຍຕ້ອງບໍ່ກ່ອນຮອບຂອງເງິນເດືອນ");

    const actor = Number(actorOf(req)) || null;
    await payroll.update({
      start_date: cycle.start, end_date: cycle.end, status: PAID, number: `SAL-${payroll.period}`, pay_date: payDate.date, account_id: null,
      description: String(req.body?.description ?? "").trim().slice(0, 255) || `ຈ່າຍເງິນເດືອນ ${periodText(payroll.period)}`,
      return_note: null, returnedbyid: null, returnedAt: null, paidbyid: actor, paidAt: new Date(), updatedAt: new Date(),
    }, { transaction: t });
    const settledAdvances = await applyPayrollRepayments(payroll, lines, payDate.date, actor, t);
    await t.commit();
    await notifyPaid(payroll, lines, actor);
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
 * (ສະກຸນກີບ, ຍອດໃຊ້ໄດ້ຕ້ອງພໍ) + ລົງບັນຊີຄູ່ (ໜີ້ ເງິນເດືອນ + ປກສ ບໍລິສັດ / ມີ ເງິນສົດ-ທະນາຄານ, ປກສ ຄ້າງຈ່າຍ,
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
    const problem = payProblemOf(payroll, lines);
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
    if (!isBaseCurrency(type?.currency)) return fail(400, "ຈ່າຍເງິນເດືອນໄດ້ສະເພາະບັນຊີສະກຸນກີບ (LAK)");
    if ((Number(account.balance_treasury) || 0) < total) return fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍເງິນເດືອນ");
    // ບັນທຶກເປັນລາຍຈ່າຍນຳ — ກວດລາຍການຍ່ອຍກ່ອນເງິນອອກ
    const recordAs = body.expense_sub_id ? await resolveSubCategory(body.expense_sub_id, 2, { t }) : null;
    if (recordAs && "error" in recordAs) return fail(400, recordAs.error);

    const actor = Number(actorOf(req)) || null;
    const number = `SAL-${payroll.period}`;
    const description = String(body.description ?? "").trim().slice(0, 255) || `ຈ່າຍເງິນເດືອນ ${periodText(payroll.period)}`;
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
    await notifyPaid(payroll, lines, actor);
    await notifyAdvancesSettled(settledAdvances, actor);
    // ແຈ້ງ HR ທີ່ສົ່ງໃບນີ້ມາ
    await notifyUser(payroll.submittedbyid, {
      title: `ບັນຊີຈ່າຍເງິນເດືອນ ${periodText(payroll.period)} ແລ້ວ ✅`,
      body: `${lines.length} ຄົນ · ສຸດທິ ${kip(total)} · ${account.acountName ?? ""}`.trim(),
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
    const problem = payProblemOf(payroll, lines);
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
      title: `ເງິນເດືອນ ${periodText(payroll.period)} ລໍຖ້າບັນຊີຈ່າຍ 💼`,
      body: `${lines.length} ຄົນ · ສຸດທິ ${kip(payroll.total_net)} — HR ສົ່ງມາແລ້ວ, ກວດແລ້ວຢືນຢັນຈ່າຍ`,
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
        title: `ບັນຊີສົ່ງເງິນເດືອນ ${periodText(payroll.period)} ຄືນ ↩️`,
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
    res.status(200).json({ data: { ...present(row), expense: await expenseOf(row._uuid) }, settings: await loadPayrollSettings() });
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
      attributes: ["_uuid", "period", "number", "pay_date"],
      include: [{
        model: PayrollLine, as: "lines",
        attributes: ["employee_id", "emp_code", "employee_name", "department_name", "gross", "sso_base", "sso_employee", "sso_employer", "taxable", "tax"],
      }],
      order: [["period", "ASC"]],
    });
    const n = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
    // ເລກ ປກສ ແລະ ເລກບັດປະຈຳຕົວ (ຂໍ້ມູນພະນັກງານປັດຈຸບັນ) — ໃຊ້ຂຽນແບບແຈ້ງ ປກສ / ອາກອນ
    const ids = [...new Set(rows.flatMap((p) => (p.lines ?? []).map((l: any) => Number(l.employee_id))))];
    const people = new Map((ids.length
      ? await Employee.findAll({ where: { _uuid: ids }, attributes: ["_uuid", "sso_no", "id_card_no"], raw: true }) as any[]
      : []).map((e) => [Number(e._uuid), e]));
    res.status(200).json({
      year,
      data: rows.map((p) => ({
        period: p.period,
        number: p.number,
        pay_date: p.pay_date,
        lines: (p.lines ?? []).map((l: any) => ({
          employee_id: Number(l.employee_id), emp_code: l.emp_code, employee_name: l.employee_name, department_name: l.department_name,
          sso_no: people.get(Number(l.employee_id))?.sso_no ?? null, id_card_no: people.get(Number(l.employee_id))?.id_card_no ?? null,
          gross: n(l.gross), sso_base: n(l.sso_base), sso_employee: n(l.sso_employee), sso_employer: n(l.sso_employer),
          taxable: n(l.taxable), tax: n(l.tax),
        })).sort((a: any, b: any) => String(a.emp_code).localeCompare(String(b.emp_code))),
      })),
    });
  } catch (error) {
    sendError(res, error, "Error getting payroll tax report");
  }
};
