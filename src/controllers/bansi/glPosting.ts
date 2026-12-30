import { Op, Transaction } from "sequelize";
import moment from "moment";
import Incomes from "../../models/incomeModel";
import Expenses, { NOT_LINKED, isLinkedExpense } from "../../models/expenseModel";
import TransferMoney from "../../models/transferMoney";
import Payroll from "../../models/payroll";
import SalaryAdvance from "../../models/salaryAdvance";
import SalaryAdvanceRepayment, { REPAY_CONFIRMED } from "../../models/salaryAdvanceRepayment";
import { BR_DONE, BR_OVER, BR_PAID, BR_SETTLING, BudgetRequest, PAY_TO_REQUESTER } from "../../models/budgetRequest";
import TreasuryAccount from "../../models/treasuryAcount";
import TypeTreasury from "../../models/typeTreasury";
import JournalEntry from "../../models/journalEntry";
import JournalLine from "../../models/journalLine";
import { BUSINESS_OFFSET, categoryIdOfSub, isCashAccount } from "./journalHelpers";
import { isBaseCurrencyId } from "../../queries/currencies";
import {
  CREDIT, DEBIT, DraftLine, GlError, activeEntryOf, glReady, periodLockReason, postSource, rateOf,
  reverseSource, roleAccountId, round2, subCategoryAccountId, treasuryAccountId,
} from "./glCore";

/**
 * ກົດການລົງບັນຊີອັດຕະໂນມັດຂອງເອກະສານ (source_type → ແຖວໜີ້/ມີ):
 * - INCOME:   ໜີ້ ເງິນສົດ/ທະນາຄານ (ຍອດເຂົ້າ)         / ມີ ລາຍຮັບ (ຍອດກ່ອນອາກອນ) + ມີ ອາກອນຂາອອກ
 * - EXPENSE:  ໜີ້ ລາຍຈ່າຍ (ຍອດກ່ອນອາກອນ) + ໜີ້ ອາກອນຂາເຂົ້າ / ມີ ເງິນສົດ/ທະນາຄານ (ຍອດຈ່າຍ)
 * - TRANSFER: ໜີ້ ບັນຊີຮັບ                             / ມີ ບັນຊີໂອນອອກ
 * - OPENING:  ໜີ້ ເງິນສົດ/ທະນາຄານ (ຍອດເລີ່ມຕົ້ນຕອນເປີດບັນຊີເງິນຄັງ) / ມີ ທຶນຍອດຍົກມາ — source_id "TA-{id}"
 * - PAYROLL:  ໜີ້ ລາຍຈ່າຍເງິນເດືອນ (gross) + ໜີ້ ປກສ ສ່ວນບໍລິສັດ / ມີ ເງິນສົດ/ທະນາຄານ (ສຸດທິ) + ມີ ປກສ ຄ້າງຈ່າຍ
 *             (ພະນັກງານ + ບໍລິສັດ) + ມີ ອາກອນລາຍໄດ້ຄ້າງຈ່າຍ + ມີ ຍອດຫັກອື່ນ + ມີ ເງິນລ່ວງໜ້າພະນັກງານ (ຫັກເງິນເບີກ).
 *             ຈ່າຍຫຼັງສິ້ນເດືອນ: PAYROLL_ACCRUAL ວັນສິ້ນເດືອນ (ສຸດທິ → ມີ ເງິນເດືອນຄ້າງຈ່າຍ) + PAYROLL ວັນທີຈ່າຍ
 *             (ໜີ້ ເງິນເດືອນຄ້າງຈ່າຍ / ມີ ເງິນສົດ/ທະນາຄານ) — ເບິ່ງ postPayroll
 * - ADVANCE:  ໜີ້ ເງິນລ່ວງໜ້າພະນັກງານ / ມີ ເງິນສົດ/ທະນາຄານ (ຈ່າຍເງິນເບີກ)
 * - ADVANCE_REPAY: ໜີ້ ເງິນສົດ/ທະນາຄານ / ມີ ເງິນລ່ວງໜ້າພະນັກງານ (ຮັບຄືນເງິນເບີກເປັນເງິນສົດ)
 * - BUDGET_PAY: ໜີ້ ເງິນລ່ວງໜ້າພະນັກງານ / ມີ ເງິນສົດ/ທະນາຄານ (ມອບເງິນຕາມໃບສະເໜີງົບ ໃຫ້ຜູ້ສະເໜີ)
 * - BUDGET_SETTLE: ໜີ້ ລາຍຈ່າຍ (ໃຊ້ຈິງ) + ໜີ້ ເງິນ (ເຫຼືອຄືນ) / ມີ ເງິນລ່ວງໜ້າ (ທີ່ມອບ) + ມີ ເງິນ (ຈ່າຍເພີ່ມສ່ວນເກີນ)
 *             ຈ່າຍໃຫ້ຮ້ານໂດຍກົງ = EXPENSE ທຳມະດາ
 * ຍອດຍົກມາຕົ້ນປີ (tbl_opening_balance): ບັນຊີທີ່ເລີ່ມໃຊ້ໃນປີນັ້ນ = ລົງເປັນ OPENING; ບັນຊີທີ່ໃຊ້ມາກ່ອນ = ພາບຖ່າຍ ບໍ່ລົງບັນຊີ
 *   (ລົງແລ້ວຈະນັບຊ້ຳ) — ເບິ່ງ openingBalanceController.startsOf
 * ທຸກຟັງຊັນບໍ່ເຮັດຫຍັງ ຖ້າຍັງບໍ່ໄດ້ສ້າງຕາຕະລາງ (glReady)
 */

const ACTIVE = 1;

/** ບັນຊີເງິນຄັງ → { ບັນຊີໃນຜັງ, ສະກຸນ, ອັດຕາ } ຕາມວັນທີ */
export const treasurySide = async (treasuryId: number, date: string, t: Transaction) => {
  const account: any = await TreasuryAccount.findByPk(treasuryId, {
    include: [{ model: TypeTreasury, as: "treasury", attributes: ["_uuid", "currencyId"] }],
    transaction: t,
  });
  if (!account) throw new GlError(`ບໍ່ພົບບັນຊີເງິນຄັງ #${treasuryId}`);
  const currencyId = account.treasury?.currencyId ?? null;
  return {
    accountId: await treasuryAccountId(account._uuid, await isCashAccount(account, t), t),
    currencyId,
    rate: await rateOf(currencyId, date, t),
    name: account.acountName as string,
  };
};

/** ວັນທີທຸລະກິດ (ລາວ) ຂອງ createdAt — ເອກະສານທີ່ບໍ່ມີຖັນວັນທີ (ໂອນເງິນ) ຫຼື ແຖວເກົ່າ */
const laoDateOf = (value: Date | string) => moment(value).utcOffset(BUSINESS_OFFSET).format("YYYY-MM-DD");

/** ບັນຊີລາຍຮັບ / ລາຍຈ່າຍຂອງເອກະສານ ຕາມລາຍການຍ່ອຍທີ່ເລືອກ (ລາຍການຍ່ອຍ → ປະເພດ → ບັນຊີເລີ່ມຕົ້ນ) */
const entryAccountId = async (subId: unknown, kind: 1 | 2, t: Transaction) =>
  subCategoryAccountId(Number(subId) || null, await categoryIdOfSub(subId, t), kind, t);

export const postIncome = async (row: any, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const date = row.income_date || laoDateOf(row.createdAt);
  const cash = await treasurySide(Number(row.acount_id_fk), date, t);
  const total = round2(Number(row.balance_income));
  const tax = round2(Number(row.tax) || 0);
  const common = { currencyId: cash.currencyId, rate: cash.rate };
  const lines: DraftLine[] = [
    { ...common, accountId: cash.accountId, side: DEBIT, amount: total, treasuryAccountId: Number(row.acount_id_fk) },
    { ...common, accountId: await entryAccountId(row.sub_category_id, 1, t), side: CREDIT, amount: round2(total - tax) },
  ];
  if (tax) lines.push({ ...common, accountId: await roleAccountId("VAT_OUTPUT", t), side: CREDIT, amount: tax });
  return postSource({
    date, sourceType: "INCOME", sourceId: row._uuid, reference: row.number, description: row.incom_title, lines, actorId,
  }, t);
};

export const postExpense = async (row: any, t: Transaction, actorId?: number | null) => {
  // ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນ / ການນຳສົ່ງອາກອນ — ເອກະສານນັ້ນລົງບັນຊີແລ້ວ
  if (isLinkedExpense(row) || !(await glReady(t))) return null;
  const date = row.expense_date || laoDateOf(row.createdAt);
  const cash = await treasurySide(Number(row.acount_id_fk), date, t);
  const total = round2(Number(row.balance_expense));
  const tax = round2(Number(row.tax) || 0);
  const common = { currencyId: cash.currencyId, rate: cash.rate };
  const lines: DraftLine[] = [
    { ...common, accountId: await entryAccountId(row.sub_category_id, 2, t), side: DEBIT, amount: round2(total - tax) },
  ];
  if (tax) lines.push({ ...common, accountId: await roleAccountId("VAT_INPUT", t), side: DEBIT, amount: tax });
  lines.push({ ...common, 
    accountId: cash.accountId, 
    side: CREDIT, 
    amount: total, 
    treasuryAccountId: Number(row.acount_id_fk) });
  return postSource({
    date, 
    sourceType: "EXPENSE", 
    sourceId: row._uuid, 
    reference: row.number, 
    description: row.expense_title, 
    lines, 
    actorId,
  }, t);
};

export const postTransfer = async (row: any, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const date = laoDateOf(row.createdAt);
  const amount = round2(Number(row.balance_transfer));
  const from = await treasurySide(Number(row.account_outid), date, t);
  const to = await treasurySide(Number(row.account_inid), date, t);
  return postSource({
    date,
    sourceType: "TRANSFER",
    sourceId: row._uuid,
    description: row.description || `ໂອນເງິນ ${from.name} → ${to.name}`,
    lines: [
      { accountId: to.accountId, 
        side: DEBIT, 
        amount, 
        currencyId: to.currencyId, 
        rate: to.rate, 
        treasuryAccountId: Number(row.account_inid) },
      { accountId: from.accountId, 
        side: CREDIT, 
        amount, 
        currencyId: from.currencyId, 
        rate: from.rate, 
        treasuryAccountId: Number(row.account_outid) },
    ],
    actorId,
  }, t);
};

/** ວັນສິ້ນຮອບຂອງໃບເງິນເດືອນ (end_date — ວັນຕັດຮອບ: hr/payCycle; ໃບເກົ່າທີ່ບໍ່ມີ = ທ້າຍເດືອນ) */
export const payrollCycleEnd = (row: { period: string; end_date?: string | null }) =>
  row.end_date ? String(row.end_date) : moment(`${row.period}-01`).endOf("month").format("YYYY-MM-DD");

/**
 * ວັນທີທີ່ລາຍຈ່າຍເງິນເດືອນ (ແລະ ໜີ້ ປກສ / ອາກອນ) ຂຶ້ນໃນສະໝຸດບັນຊີ: ຈ່າຍໃນເດືອນດຽວກັບວັນສິ້ນຮອບ (ຫຼື ກ່ອນ) = ວັນທີຈ່າຍ,
 * ຈ່າຍໃນເດືອນຫຼັງ = ວັນສິ້ນຮອບ (ລົງຄ້າງຈ່າຍ). SQL ຂອງເງື່ອນໄຂດຽວກັນ — ໃຊ້ນັບຍອດຂອງງວດ (ເຊັ່ນ ແຍກ ປກສ ໃນ taxPaymentController)
 */
const CYCLE_END_SQL = "COALESCE(end_date, LAST_DAY(CONCAT(period, '-01')))";
export const PAYROLL_BOOKED_SQL = `(CASE WHEN DATE_FORMAT(pay_date, '%Y-%m') > DATE_FORMAT(${CYCLE_END_SQL}, '%Y-%m') THEN ${CYCLE_END_SQL} ELSE pay_date END)`;

/** ບົດບາດທີ່ອາດຍັງບໍ່ຜູກ — null ແທນ throw */
const roleOrNull = async (role: string, t: Transaction) => {
  try {
    return await roleAccountId(role, t);
  } catch {
    return null;
  }
};

/**
 * ແຖວ FX ທີ່ເຮັດໃຫ້ໜີ້ = ມີ ເປັນກີບ (ຄືກັບ glCore.buildLines ແປງແຕ່ລະແຖວ): ເສດປັດຂອງອາກອນ / ປກສ ທີ່ຄິດເປັນກີບແລ້ວແປງເປັນສະກຸນເງິນເດືອນ
 * ແລະ ສ່ວນຕ່າງອັດຕາລະຫວ່າງວັນລົງລາຍຈ່າຍ (ອັດຕາຂອງໃບ) ກັບວັນທີຈ່າຍ (ອັດຕາຂອງບັນຊີເງິນ) → ກຳໄລ / ຂາດທຶນອັດຕາແລກປ່ຽນ
 */
const fxBalanced = async (lines: DraftLine[], t: Transaction, what = "ເງິນເດືອນ"): Promise<DraftLine[]> => {
  const live = lines.filter((l) => round2(l.amount) !== 0);
  // ໜີ້ − ມີ ເປັນກີບ; ຍອດຕິດລົບ = ສະຫຼັບຝັ່ງ (ຄືກັບ buildLines)
  const diff = round2(live.reduce((n, l) => {
    const base = round2(round2(Math.abs(l.amount)) * (Number(l.rate) > 0 ? Number(l.rate) : 1));
    return n + ((l.side === DEBIT) === (l.amount > 0) ? base : -base);
  }, 0));
  if (!diff) return live;
  return [
    ...live,
    diff > 0
      ? { accountId: await roleAccountId("FX_GAIN", t), side: CREDIT, amount: diff, description: `ສ່ວນຕ່າງອັດຕາແລກປ່ຽນ — ${what}` }
      : { accountId: await roleAccountId("FX_LOSS", t), side: DEBIT, amount: -diff, description: `ສ່ວນຕ່າງອັດຕາແລກປ່ຽນ — ${what}` },
  ];
};

/**
 * ເງິນເດືອນທີ່ຈ່າຍແລ້ວ — ແຖວທີ່ເປັນ 0 ບໍ່ລົງ ແລະ ບໍ່ຕ້ອງຜູກບົດບາດຂອງມັນ.
 * ຫຼັກຄ້າງຮັບຄ້າງຈ່າຍ (ລາຍຈ່າຍຂຶ້ນໃນເດືອນທີ່ຮອບເງິນເດືອນສິ້ນສຸດ — ຜູ້ໃຊ້ເລືອກ: ມື້ຫຼັງວັນຕັດຮອບບໍ່ລົງຄ້າງຈ່າຍແຍກ):
 * - ຈ່າຍໃນເດືອນດຽວກັບວັນສິ້ນຮອບ = ໃບດຽວ "PAYROLL" ວັນທີຈ່າຍ: ໜີ້ ລາຍຈ່າຍເງິນເດືອນ + ປກສ ບໍລິສັດ / ມີ ເງິນ (ສຸດທິ), ປກສ,
 *   ອາກອນ, ຫັກອື່ນ, ເງິນເບີກ
 * - ຈ່າຍໃນເດືອນຫຼັງ = 2 ໃບ: "PAYROLL_ACCRUAL" ວັນສິ້ນຮອບ (ຄືກັນ ແຕ່ສຸດທິ ມີ ເງິນເດືອນຄ້າງຈ່າຍ) ແລະ
 *   "PAYROLL" ວັນທີຈ່າຍ: ໜີ້ ເງິນເດືອນຄ້າງຈ່າຍ / ມີ ເງິນ
 * ວັນສິ້ນຮອບຢູ່ໃນງວດທີ່ປິດແລ້ວ, ຍັງບໍ່ຜູກ "ເງິນເດືອນຄ້າງຈ່າຍ" ຫຼື ສຸດທິເປັນ 0 → ໃບດຽວວັນທີຈ່າຍ (ບໍ່ກັ້ນການຈ່າຍເງິນເດືອນ)
 * ໃບສະກຸນຕ່າງປະເທດ (row.currency_id): ແຖວເງິນເດືອນ / ຫັກອື່ນ / ເງິນເບີກ / ຄ້າງຈ່າຍ ເປັນສະກຸນນັ້ນ × ອັດຕາຂອງໃບ (fx_rate),
 * ເງິນສົດ-ທະນາຄານ × ອັດຕາວັນທີຈ່າຍ, ປກສ / ອາກອນ ເປັນກີບທີ່ຄິດໄວ້ (*_lak — ນຳສົ່ງລັດເປັນກີບ); ສ່ວນຕ່າງ = ແຖວ FX (fxBalanced)
 */
export const postPayroll = async (row: any, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const date = String(row.pay_date);
  const cash = await treasurySide(Number(row.account_id), date, t);
  const value = (field: string) => round2(Number(row[field]) || 0);
  const foreign = Number(row.currency_id) > 0;
  const payRate = Number(row.fx_rate);
  if (foreign && !(payRate > 0)) throw new GlError(`ໃບເງິນເດືອນ ${row.number ?? ""} ບໍ່ມີອັດຕາແລກປ່ຽນ`.trim());
  /** ແຖວເປັນສະກຸນຂອງໃບ (ໃບກີບ = ແຖວກີບທຳມະດາ) */
  const inPay = foreign ? { currencyId: Number(row.currency_id), rate: payRate } : {};
  // ປກສ / ອາກອນ ເປັນກີບ — ໃບກີບ = ຍອດຂອງໃບ (ໃບເກົ່າບໍ່ມີ *_lak)
  const kip = (field: string) => (foreign ? value(`${field}_lak`) : value(field));
  const employer = kip("total_sso_employer");
  const net = value("total_net");
  const debits: DraftLine[] = [];
  const credits: DraftLine[] = [];
  const add = async (list: DraftLine[], role: string, side: typeof DEBIT | typeof CREDIT, amount: number, extra: Partial<DraftLine> = {}) => {
    if (amount) list.push({ accountId: await roleAccountId(role, t), side, amount, ...extra });
  };
  await add(debits, "SALARY_EXPENSE", DEBIT, value("total_gross"), inPay);
  await add(debits, "SSO_EXPENSE", DEBIT, employer);
  await add(credits, "SSO_PAYABLE", CREDIT, round2(kip("total_sso_employee") + employer));
  await add(credits, "PIT_PAYABLE", CREDIT, kip("total_tax"));
  await add(credits, "PAYROLL_DEDUCTION", CREDIT, value("total_other_deduction"), inPay);
  await add(credits, "EMPLOYEE_ADVANCE", CREDIT, value("total_advance_deduction"), inPay);
  const cashLine: DraftLine = {
    accountId: cash.accountId, side: CREDIT, amount: net, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id),
  };
  const balanced = (lines: DraftLine[]) => (foreign ? fxBalanced(lines, t) : Promise.resolve(lines));

  const periodEnd = payrollCycleEnd(row);
  const laterMonth = date.slice(0, 7) > periodEnd.slice(0, 7);
  const payable = laterMonth && net > 0 && !(await periodLockReason(periodEnd, t)) ? await roleOrNull("SALARY_PAYABLE", t) : null;
  if (!payable) {
    return postSource({
      date, sourceType: "PAYROLL", sourceId: row._uuid, reference: row.number, description: row.description,
      lines: await balanced([...debits, cashLine, ...credits]), actorId,
    }, t);
  }
  await postSource({
    date: periodEnd, sourceType: "PAYROLL_ACCRUAL", sourceId: row._uuid, reference: row.number,
    description: `ເງິນເດືອນຄ້າງຈ່າຍ ${moment(periodEnd).format("MM/YYYY")}`,
    lines: await balanced([...debits, { accountId: payable, side: CREDIT, amount: net, ...inPay }, ...credits]), actorId,
  }, t);
  return postSource({
    date, sourceType: "PAYROLL", sourceId: row._uuid, reference: row.number, description: row.description,
    lines: await balanced([{ accountId: payable, side: DEBIT, amount: net, ...inPay }, cashLine]), actorId,
  }, t);
};

/**
 * ແຖວ "ເງິນເບີກລ່ວງໜ້າ" ເມື່ອບັນຊີເງິນເປັນສະກຸນຕ່າງປະເທດ = ສະກຸນ ແລະ ອັດຕາດຽວກັບແຖວເງິນ (ບັນຊີເງິນຕ້ອງເປັນສະກຸນຂອງໃບເບີກ —
 * advanceController.cashAccountOf); ບັນຊີກີບ = ແຖວກີບທຳມະດາຄືເກົ່າ
 */
const advanceSide = async (cash: { currencyId: number | null; rate: number }) =>
  cash.currencyId && !(await isBaseCurrencyId(cash.currencyId)) ? { currencyId: cash.currencyId, rate: cash.rate } : {};

/** ຈ່າຍເງິນເບີກລ່ວງໜ້າໃຫ້ພະນັກງານ (ບັນຊີເງິນສະກຸນດຽວກັບໃບເບີກ — ສະກຸນເງິນເດືອນຂອງບໍລິສັດ) */
export const postAdvance = async (row: any, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const date = row.pay_date;
  const amount = round2(Number(row.amount) || 0);
  const cash = await treasurySide(Number(row.account_id), date, t);
  return postSource({
    date, sourceType: "ADVANCE", sourceId: row._uuid, reference: row.number, description: row.reason,
    lines: [
      { accountId: await roleAccountId("EMPLOYEE_ADVANCE", t), side: DEBIT, amount, ...(await advanceSide(cash)) },
      { accountId: cash.accountId, side: CREDIT, amount, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id) },
    ],
    actorId,
  }, t);
};

/** ຮັບຄືນເງິນເບີກລ່ວງໜ້າເປັນເງິນສົດ / ໂອນ — row = ແຖວ tbl_salary_advance_repayment (kind 2) */
export const postAdvanceRepayment = async (row: any, reference: string | null, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const date = row.repay_date;
  const amount = round2(Number(row.amount) || 0);
  const cash = await treasurySide(Number(row.account_id), date, t);
  return postSource({
    date, sourceType: "ADVANCE_REPAY", sourceId: row._uuid, reference, description: row.note,
    lines: [
      { accountId: cash.accountId, side: DEBIT, amount, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id) },
      { accountId: await roleAccountId("EMPLOYEE_ADVANCE", t), side: CREDIT, amount, ...(await advanceSide(cash)) },
    ],
    actorId,
  }, t);
};

/** ມອບເງິນຕາມໃບສະເໜີງົບໃຫ້ຜູ້ສະເໜີ — ຍັງບໍ່ແມ່ນລາຍຈ່າຍ ຈົນກວ່າຈະສະຫຼຸບ */
export const postBudgetPay = async (row: any, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const amount = round2(Number(row.paid_amount) || 0);
  const cash = await treasurySide(Number(row.account_id), row.pay_date, t);
  return postSource({
    date: row.pay_date, sourceType: "BUDGET_PAY", sourceId: row._uuid, reference: row.number, description: row.title,
    lines: [
      { accountId: await roleAccountId("EMPLOYEE_ADVANCE", t), side: DEBIT, amount, ...(await advanceSide(cash)) },
      { accountId: cash.accountId, side: CREDIT, amount, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id) },
    ],
    actorId,
  }, t);
};

/**
 * ບັນຊີຢືນຢັນການສະຫຼຸບງົບ: ລາຍຈ່າຍ = ໃຊ້ຈິງ, ເງິນເຫຼືອເຂົ້າ / ຈ່າຍເພີ່ມອອກ confirm_account_id, ລ້າງເງິນລ່ວງໜ້າດ້ວຍອັດຕາຕອນຈ່າຍ
 * (pay_rate) — ສະກຸນຕ່າງປະເທດ ອັດຕາປ່ຽນລະຫວ່າງນັ້ນ = ກຳໄລ / ຂາດທຶນອັດຕາແລກປ່ຽນ
 */
export const postBudgetSettle = async (row: any, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const date = row.confirm_date;
  const paid = round2(Number(row.paid_amount) || 0);
  const actual = round2(Number(row.actual) || 0);
  const treasuryId = Number(row.confirm_account_id || row.account_id);
  const cash = await treasurySide(treasuryId, date, t);
  const side = await advanceSide(cash);
  const paidSide = "rate" in side && Number(row.pay_rate) > 0 ? { ...side, rate: Number(row.pay_rate) } : side;
  const lines: DraftLine[] = [];
  if (actual) lines.push({ accountId: await entryAccountId(row.sub_category_id, 2, t), side: DEBIT, amount: actual, ...side });
  const back = round2(paid - actual);
  if (back) {
    lines.push({
      accountId: cash.accountId, side: back > 0 ? DEBIT : CREDIT, amount: Math.abs(back),
      currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: treasuryId,
    });
  }
  lines.push({ accountId: await roleAccountId("EMPLOYEE_ADVANCE", t), side: CREDIT, amount: paid, ...paidSide });
  return postSource({
    date, sourceType: "BUDGET_SETTLE", sourceId: row._uuid, reference: row.number, description: `ສະຫຼຸບງົບ — ${row.title}`.slice(0, 255),
    lines: "rate" in side ? await fxBalanced(lines, t, "ສະຫຼຸບງົບ") : lines, actorId,
  }, t);
};

/** source_id ຂອງໃບຍອດເລີ່ມຕົ້ນຂອງບັນຊີເງິນຄັງ */
export const accountOpeningId = (treasuryId: number) => `TA-${treasuryId}`;

/**
 * ຍອດເລີ່ມຕົ້ນຂອງບັນຊີເງິນຄັງ (ສະກຸນຂອງບັນຊີ) — ໜີ້ ເງິນສົດ/ທະນາຄານ / ມີ ທຶນຍອດຍົກມາ (ຕິດລົບ = ສະຫຼັບຝັ່ງ).
 * ລົງໃໝ່ທັງໃບທຸກເທື່ອ (postSource); ຍອດ 0 = ກັບລາຍການໃບເກົ່າ (ຖ້າມີ)
 */
export const postAccountOpening = async (treasuryId: number, amount: number, date: string, t: Transaction, actorId?: number | null) => {
  if (!(await glReady(t))) return null;
  const value = round2(amount);
  if (!value) return reverseSource("OPENING", accountOpeningId(treasuryId), t, actorId);
  const cash = await treasurySide(treasuryId, date, t);
  return postSource({
    date,
    sourceType: "OPENING",
    sourceId: accountOpeningId(treasuryId),
    description: `ຍອດເລີ່ມຕົ້ນ — ${cash.name}`,
    lines: [
      { accountId: cash.accountId, side: DEBIT, amount: value, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: treasuryId },
      { accountId: await roleAccountId("OPENING_EQUITY", t), side: CREDIT, amount: round2(value * cash.rate) },
    ],
    actorId,
  }, t);
};

/**
 * ກະທົບຍອດບັນຊີເງິນຄັງກັບສະໝຸດບັນຊີ: ຍອດເລີ່ມຕົ້ນ = ຍອດປັດຈຸບັນ (ໃຊ້ໄດ້ + ຄ້າງ) − ທຸກແຖວທີ່ລົງແລ້ວຂອງບັນຊີນີ້
 * (ບໍ່ນັບໃບຍອດເລີ່ມຕົ້ນເອງ) — ຫຼັງລົງເອກະສານຄົບ ຍອດເງິນສົດ/ທະນາຄານໃນບັນຊີ = ຍອດໃນບັນຊີເງິນຄັງພໍດີ.
 * ວັນທີ = ວັນເປີດບັນຊີ; ປີນັ້ນປິດແລ້ວ = ມື້ນີ້
 */
const reconcileAccountOpening = async (account: any, t: Transaction, actorId?: number | null) => {
  const ownOpening: any = await activeEntryOf("OPENING", accountOpeningId(account._uuid), t);
  const lines: any[] = await JournalLine.findAll({
    where: { treasury_account_id: account._uuid },
    attributes: ["entry_id", "amount_currency"],
    transaction: t,
  });
  const posted = lines
    .filter((l) => !ownOpening || Number(l.entry_id) !== Number(ownOpening._uuid))
    .reduce((n, l) => n + Number(l.amount_currency), 0);
  const current = (Number(account.balance_treasury) || 0) + (Number(account.balance_unable) || 0);
  const opening = round2(current - posted);
  if (!opening && !ownOpening) return false;
  const created = account.createdAt ? laoDateOf(account.createdAt) : moment().utcOffset(BUSINESS_OFFSET).format("YYYY-MM-DD");
  const today = moment().utcOffset(BUSINESS_OFFSET).format("YYYY-MM-DD");
  const date = ownOpening?.entry_date ?? (created > today ? today : created);
  try {
    await postAccountOpening(account._uuid, opening, date, t, actorId);
  } catch (error) {
    // ປີຂອງວັນເປີດບັນຊີປິດແລ້ວ → ລົງເປັນມື້ນີ້ແທນ (ຍອດປັດຈຸບັນຍັງຖືກ)
    if (!(error instanceof GlError) || ownOpening) throw error;
    await postAccountOpening(account._uuid, opening, today, t, actorId);
  }
  return true;
};

/**
 * ລົງບັນຊີຍ້ອນຫຼັງໃຫ້ເອກະສານທີ່ມີກ່ອນເປີດລະບົບ (ສະເພາະທີ່ໃຊ້ງານ ແລະ ຍັງບໍ່ມີໃບ) — ແຕ່ລະເອກະສານຄົນລະ transaction:
 * ອັນທີ່ລົ້ມເຫຼວ (ເຊັ່ນ ປີປິດແລ້ວ, ບໍ່ມີອັດຕາ) ບໍ່ກະທົບອັນອື່ນ ແລະ ລາຍງານກັບ
 */
export const rebuildFromDocuments = async (actorId?: number | null) => {
  const sequelize = JournalEntry.sequelize!;
  if (!(await glReady())) throw new GlError("ຍັງບໍ່ໄດ້ສ້າງຕາຕະລາງບັນຊີຄູ່ — ແລ່ນ sql/create_gl_accounting.sql ກ່ອນ");

  const result = { posted: 0, skipped: 0, failed: [] as { source: string; message: string }[] };
  const run = async (sourceType: string, id: number, label: string, post: (t: Transaction) => Promise<unknown>) => {
    const t = await sequelize.transaction();
    try {
      if (await activeEntryOf(sourceType, id, t)) {
        await t.rollback();
        result.skipped++;
        return;
      }
      await post(t);
      await t.commit();
      result.posted++;
    } catch (error) {
      await t.rollback();
      result.failed.push({ source: label, message: (error as Error)?.message ?? String(error) });
    }
  };

  const incomes: any[] = await Incomes.findAll({ where: { status: ACTIVE }, order: [["_uuid", "ASC"]] });
  for (const row of incomes) await run("INCOME", row._uuid, row.number ?? `INCOME #${row._uuid}`, (t) => postIncome(row, t, actorId));

  const expenses: any[] = await Expenses.findAll({ where: { status: ACTIVE, ...NOT_LINKED }, order: [["_uuid", "ASC"]] });
  for (const row of expenses) await run("EXPENSE", row._uuid, row.number ?? `EXPENSE #${row._uuid}`, (t) => postExpense(row, t, actorId));

  const transfers: any[] = await TransferMoney.findAll({ where: { status: ACTIVE }, order: [["_uuid", "ASC"]] });
  for (const row of transfers) await run("TRANSFER", row._uuid, `TRANSFER #${row._uuid}`, (t) => postTransfer(row, t, actorId));

  // ຈ່າຍໂດຍ HR ຕອນຍັງບໍ່ມີໂມດູນບັນຊີ (ບໍ່ມີ account_id) = ບໍ່ຢູ່ໃນສະໝຸດບັນຊີ
  const fromAccount = { account_id: { [Op.ne]: null } };
  const payrolls: any[] = await Payroll.findAll({ where: { status: 2, ...fromAccount }, order: [["_uuid", "ASC"]] });
  for (const row of payrolls) await run("PAYROLL", row._uuid, row.number ?? `PAYROLL #${row._uuid}`, (t) => postPayroll(row, t, actorId));

  // status 3 ກຳລັງຫັກຄືນ, 4 ຄືນຄົບແລ້ວ = ຈ່າຍເງິນແລ້ວ
  const advances: any[] = await SalaryAdvance.findAll({ where: { status: [3, 4], ...fromAccount }, order: [["_uuid", "ASC"]] });
  for (const row of advances) await run("ADVANCE", row._uuid, row.number ?? `ADVANCE #${row._uuid}`, (t) => postAdvance(row, t, actorId));
  // ສະເພາະທີ່ບັນຊີຢືນຢັນແລ້ວ — ລໍຖ້າຢືນຢັນ = ເງິນຍັງບໍ່ເຂົ້າ
  const repayments: any[] = await SalaryAdvanceRepayment.findAll({ where: { kind: 2, status: REPAY_CONFIRMED, ...fromAccount }, order: [["_uuid", "ASC"]] });
  for (const row of repayments) await run("ADVANCE_REPAY", row._uuid, `ADVANCE_REPAY #${row._uuid}`, (t) => postAdvanceRepayment(row, null, t, actorId));

  // ໃບສະເໜີງົບທີ່ມອບເງິນໃຫ້ຜູ້ສະເໜີ (ຈ່າຍໃຫ້ຮ້ານ = ລາຍຈ່າຍທຳມະດາ ລົງແລ້ວຂ້າງເທິງ)
  const budgets: any[] = await BudgetRequest.findAll({
    where: { pay_mode: PAY_TO_REQUESTER, status: [BR_PAID, BR_SETTLING, BR_OVER, BR_DONE], ...fromAccount }, order: [["_uuid", "ASC"]],
  });
  for (const row of budgets) {
    await run("BUDGET_PAY", row._uuid, row.number ?? `BUDGET_PAY #${row._uuid}`, (t) => postBudgetPay(row, t, actorId));
    if (Number(row.status) === BR_DONE) await run("BUDGET_SETTLE", row._uuid, row.number ?? `BUDGET_SETTLE #${row._uuid}`, (t) => postBudgetSettle(row, t, actorId));
  }

  // ສຸດທ້າຍ: ຍອດເລີ່ມຕົ້ນຂອງແຕ່ລະບັນຊີເງິນຄັງ ໃຫ້ຍອດໃນສະໝຸດບັນຊີກົງກັບຍອດປັດຈຸບັນ (ຄິດໃໝ່ທຸກເທື່ອ)
  const accounts: any[] = await TreasuryAccount.findAll({ order: [["_uuid", "ASC"]] });
  for (const account of accounts) {
    const t = await sequelize.transaction();
    try {
      const changed = await reconcileAccountOpening(account, t, actorId);
      await t.commit();
      if (changed) result.posted++;
    } catch (error) {
      await t.rollback();
      result.failed.push({ source: account.acountName ?? `ACCOUNT #${account._uuid}`, message: (error as Error)?.message ?? String(error) });
    }
  }

  return result;
};
