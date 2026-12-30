import { Request, Response } from "express";
import { Op } from "sequelize";
import moment from "moment";
import Budget from "../../models/budget";
import BudgetMonth from "../../models/budgetMonth";
import FiscalYear from "../../models/fiscalYear";
import FinanceCategories from "../../models/typeIncomeModel";
import Expenses, { COUNTS_IN_BUDGET } from "../../models/expenseModel";
import FinanceSubCategory from "../../models/financeSubCategory";
import TreasuryAccount from "../../models/treasuryAcount";
import TypeTreasury from "../../models/typeTreasury";
import Currency from "../../models/currencyModel";
import Payroll from "../../models/payroll";
import { BR_APPROVED, BR_OVER, BR_PAID, BR_SETTLING, BudgetRequest } from "../../models/budgetRequest";
import { actorOf, decodeId, sendError, toDateOnly } from "./bansiHelpers";
import { ACTIVE, todayLao } from "./journalHelpers";
import { BASE_CURRENCY, isBaseCurrency, round2 } from "./glCore";
import { currencyMap } from "../../queries/currencies";
import { companyRates, rateIn } from "../../queries/exchangeRates";
import { loadPayrollSettings } from "../hr/payrollRules";
import { acrossBranches } from "../../utils/tenant";

/**
 * ງົບປະມານລາຍຈ່າຍ — ຕັ້ງຕາມໝວດລາຍຈ່າຍ ຕໍ່ປີການເງິນ (ແບ່ງລາຍເດືອນໄດ້), ເປັນ LAK.
 * ຍອດໃຊ້ຈິງ = ຍອດຈ່າຍອອກແທ້ (balance_expense ລວມອາກອນ) ຂອງລາຍຈ່າຍທີ່ໃຊ້ງານ ຕາມວັນທີຈ່າຍ, ແປງເປັນ LAK
 * ດ້ວຍອັດຕາແລກປ່ຽນຂອງວັນນັ້ນ (ຄືກັບການລົງບັນຊີ GL) + ເງິນເດືອນທີ່ຈ່າຍແລ້ວ ໃນໝວດທີ່ຕັ້ງໄວ້ຢູ່ຕັ້ງຄ່າເງິນເດືອນ (budget_category_id).
 * ຈອງໄວ້ (reserved) = ໃບສະເໜີງົບທີ່ອະນຸມັດແລ້ວ ແຕ່ຍັງບໍ່ທັນເປັນລາຍຈ່າຍ (reservedIn) — ຫັກອອກຈາກຍອດເຫຼືອ ບໍ່ໃຫ້ອະນຸມັດຊ້ຳເກີນງົບ.
 * ເກີນງົບ = ເຕືອນເທົ່ານັ້ນ ບໍ່ກັ້ນການບັນທຶກລາຍຈ່າຍ
 * (ຟອມລາຍຈ່າຍຖາມ POST /budget/check)
 */

/** ປະເພດລາຍຈ່າຍ = tbl_finance_categories.typestatus 2 */
const EXPENSE_KIND = 2;
/** tbl_fiscal_year.status 2 = ປິດບັນຊີແລ້ວ — ງົບຂອງປີນັ້ນແກ້/ລຶບບໍ່ໄດ້ */
const CLOSED = 2;

type Fiscal = {
  _uuid: number;
  fiscal_code: string;
  fiscal_name: string | null;
  start_date: string;
  end_date: string;
  is_current: number;
  status: number;
};
type Spend = { total: number; months: Record<string, number>; count: number };

const NO_SPEND: Spend = { total: 0, months: {}, count: 0 };

const categoryInclude = { model: FinanceCategories, as: "category", attributes: ["_uuid", "type_code", "type_name", "status"] };
const subInclude = { model: FinanceSubCategory, as: "sub", attributes: ["_uuid", "name", "category_id"] };
/** ບັນຊີທີ່ຈ່າຍ → ສະກຸນເງິນ (ແປງເປັນ LAK) */
const currencyInclude = {
  model: TreasuryAccount,
  as: "acount",
  attributes: ["_uuid", "account_code", "acountName"],
  include: [{
    model: TypeTreasury,
    as: "treasury",
    attributes: ["_uuid", "currencyId"],
    include: [{ model: Currency, as: "currency", attributes: ["_id", "name", "genus"] }],
  }],
};

/** ເດືອນທັງໝົດຂອງປີການເງິນ "YYYY-MM" — ປີທີ່ບໍ່ເລີ່ມເດືອນ 1 ຫຼື ສັ້ນກວ່າ 12 ເດືອນ ກໍ່ໄດ້ */
const monthsOf = (fiscal: Fiscal) => {
  const list: string[] = [];
  const cursor = moment(fiscal.start_date, "YYYY-MM-DD").startOf("month");
  const last = moment(fiscal.end_date, "YYYY-MM-DD").format("YYYY-MM");
  while (cursor.format("YYYY-MM") <= last && list.length < 36) {
    list.push(cursor.format("YYYY-MM"));
    cursor.add(1, "month");
  }
  return list;
};

const fiscalById = async (id: unknown) => {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? ((await FiscalYear.findByPk(n, { raw: true })) as Fiscal | null) : null;
};

/** fiscal_id ທີ່ສົ່ງມາ — ບໍ່ສົ່ງ = ປີປັດຈຸບັນ (ບໍ່ມີປີປັດຈຸບັນ → ປີທີ່ມີມື້ນີ້) */
const fiscalOf = async (id: unknown) => {
  if (Number(id) > 0) return fiscalById(id);
  const current = await FiscalYear.findOne({ where: { is_current: 1 }, raw: true });
  if (current) return current as Fiscal;
  const today = todayLao();
  return (await FiscalYear.findOne({
    where: { start_date: { [Op.lte]: today }, end_date: { [Op.gte]: today } },
    raw: true,
  })) as Fiscal | null;
};

/**
 * ຕົວແປງເງິນເປັນ LAK ດ້ວຍອັດຕາຂອງບໍລິສັດເອງ ຄືກັບ rateOf ຂອງ glCore ແຕ່ໂຫຼດອັດຕາເທື່ອດຽວແລ້ວຊອກໃນໜ່ວຍຄວາມຈຳ.
 * ບໍ່ມີອັດຕາເລີຍ = null (ຜູ້ເອີ້ນນັບເປັນ "ຍັງບໍ່ມີອັດຕາ")
 */
const lakConverter = async () => {
  const [currencies, rates] = await Promise.all([currencyMap(), companyRates()]);
  return (amount: number, currencyId: number | null | undefined, date: string): number | null => {
    if (!currencyId) return round2(amount);
    if (isBaseCurrency(currencies.get(Number(currencyId)))) return round2(amount);
    const rate = rateIn(rates, currencyId, date);
    return rate ? round2(amount * rate) : null;
  };
};
type Converter = Awaited<ReturnType<typeof lakConverter>>;

/**
 * ລາຍຈ່າຍທີ່ໃຊ້ງານ ທີ່ວັນທີຈ່າຍຢູ່ໃນຊ່ວງ (+ ສະກຸນເງິນຂອງບັນຊີທີ່ຈ່າຍ, ປະເພດ ແລະ ປະເພດຍ່ອຍ ຜ່ານ sub).
 * categoryId / subId = ສະເພາະປະເພດ / ປະເພດຍ່ອຍນີ້, excludeId = ບໍ່ນັບໃບນີ້ (ກວດງົບຕອນແກ້ໄຂ). ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນບໍ່ນັບ —
 * ເງິນເດືອນນັບແລ້ວຕາມຕັ້ງຄ່າ (budget_category_id) ດ້ວຍຕົ້ນທຶນເຕັມ (ລວມ + ປກສ ບໍລິສັດ)
 */
const expensesIn = (fiscal: Fiscal, filter: { categoryId?: number; subId?: number; excludeId?: number } = {}) =>
  Expenses.findAll({
    where: {
      status: ACTIVE,
      ...COUNTS_IN_BUDGET,
      expense_date: { [Op.between]: [fiscal.start_date, fiscal.end_date] },
      ...(filter.subId ? { sub_category_id: filter.subId } : {}),
      ...(filter.excludeId && filter.excludeId > 0 ? { _uuid: { [Op.ne]: filter.excludeId } } : {}),
    },
    attributes: ["_uuid", "number", "expense_date", "expense_title", "sub_category_id", "payee_name", "balance_expense", "acount_id_fk"],
    include: [
      currencyInclude,
      {
        model: FinanceSubCategory,
        as: "sub",
        attributes: ["_uuid", "category_id", "name"],
        ...(filter.categoryId ? { where: { category_id: filter.categoryId }, required: true } : { required: false }),
      },
    ],
    order: [["expense_date", "DESC"], ["_uuid", "DESC"]],
  });

const lakOf = (row: any, convert: Converter) =>
  convert(Number(row.balance_expense) || 0, row.acount?.treasury?.currencyId, String(row.expense_date));

const addSpend = (item: Spend, period: string, lak: number) => {
  item.total = round2(item.total + lak);
  item.months[period] = round2((item.months[period] ?? 0) + lak);
  item.count += 1;
};

type SubSpend = Spend & { categoryId: number; name: string };

/**
 * ລວມຍອດໃຊ້ຈິງ (LAK) ຕາມປະເພດ ແລະ ຕາມປະເພດຍ່ອຍ — ທັງປີ ແລະ ລາຍເດືອນ; ລາຍການທີ່ແປງບໍ່ໄດ້ (ບໍ່ມີອັດຕາ) ນັບແຍກໄວ້
 */
const spendOf = (rows: any[], convert: Converter) => {
  const byCategory = new Map<number, Spend>();
  const bySub = new Map<number, SubSpend>();
  let missingRate = 0;
  for (const row of rows) {
    const r = row.get({ plain: true });
    const lak = lakOf(r, convert);
    if (lak === null) {
      missingRate += 1;
      continue;
    }
    const categoryId = Number(r.sub?.category_id);
    const subId = Number(r.sub_category_id) || 0;
    const period = String(r.expense_date).slice(0, 7);
    const item = byCategory.get(categoryId) ?? { total: 0, months: {}, count: 0 };
    addSpend(item, period, lak);
    byCategory.set(categoryId, item);
    if (subId) {
      const sub = bySub.get(subId) ?? { total: 0, months: {}, count: 0, categoryId, name: String(r.sub?.name ?? "") };
      addSpend(sub, period, lak);
      bySub.set(subId, sub);
    }
  }
  return { byCategory, bySub, missingRate };
};

/**
 * ຄ່າໃຊ້ຈ່າຍເງິນເດືອນຂອງບໍລິສັດເປັນກີບ = ເງິນເດືອນລວມ + ປກສ ສ່ວນບໍລິສັດ (ກົງກັບແຖວລາຍຈ່າຍໃນໃບລົງບັນຊີ PAYROLL);
 * ໃບສະກຸນຕ່າງປະເທດ = ເງິນເດືອນລວມ × ອັດຕາຂອງໃບ + ປກສ ບໍລິສັດ (ກີບ)
 */
const payrollCost = (row: any) => (Number(row.currency_id) > 0
  ? round2(round2((Number(row.total_gross) || 0) * (Number(row.fx_rate) || 0)) + (Number(row.total_sso_employer_lak) || 0))
  : round2((Number(row.total_gross) || 0) + (Number(row.total_sso_employer) || 0)));

/** ໃບເງິນເດືອນທີ່ຈ່າຍແລ້ວໃນປີການເງິນ ຖ້າປະເພດນີ້ (ຫຼື ທຸກປະເພດ) ຮັບເງິນເດືອນ — ຍັງບໍ່ໄດ້ຕັ້ງປະເພດ = ບໍ່ນັບ */
const payrollsIn = async (fiscal: Fiscal, onlyCategory?: number) => {
  const { budget_category_id: categoryId } = await loadPayrollSettings();
  if (!categoryId || (onlyCategory && onlyCategory !== categoryId)) return { categoryId: null, rows: [] as any[] };
  const rows = await Payroll.findAll({
    where: { status: 2, pay_date: { [Op.between]: [fiscal.start_date, fiscal.end_date] } },
    attributes: ["_uuid", "number", "pay_date", "period", "description", "total_gross", "total_sso_employer", "currency_id", "fx_rate", "total_sso_employer_lak"],
    order: [["pay_date", "DESC"]],
    raw: true,
  });
  return { categoryId, rows: rows as any[] };
};

/**
 * ເງິນເດືອນ (ບໍ່ມີປະເພດຍ່ອຍ) ບວກເຂົ້າຍອດໃຊ້ຈິງຂອງປະເພດ — ຄືນຍອດເງິນເດືອນແຍກໄວ້ນຳ
 * (ປະເພດທີ່ຕັ້ງງົບແຍກຕາມປະເພດຍ່ອຍ: ເງິນເດືອນບໍ່ເຂົ້າງົບຍ່ອຍໃດ → ຂຶ້ນໃນ "ຍັງບໍ່ມີງົບ")
 */
const addPayrollSpend = (byCategory: Map<number, Spend>, payroll: Awaited<ReturnType<typeof payrollsIn>>) => {
  const own: Spend = { total: 0, months: {}, count: 0 };
  if (!payroll.categoryId || !payroll.rows.length) return own;
  const item = byCategory.get(payroll.categoryId) ?? { total: 0, months: {}, count: 0 };
  for (const row of payroll.rows) {
    const period = String(row.pay_date).slice(0, 7);
    addSpend(item, period, payrollCost(row));
    addSpend(own, period, payrollCost(row));
  }
  byCategory.set(payroll.categoryId, item);
  return own;
};

/** ໃບສະເໜີງົບທີ່ອະນຸມັດແລ້ວ ແຕ່ລາຍຈ່າຍຍັງບໍ່ທັນບັນທຶກ */
const HOLDS_BUDGET = [BR_APPROVED, BR_PAID, BR_SETTLING, BR_OVER];
/** ຍອດທີ່ໃບສະເໜີງົບຈອງໄວ້: ສະຫຼຸບແລ້ວ = ໃຊ້ຈິງ, ໄດ້ຮັບເງິນແລ້ວ = ເງິນທີ່ຈ່າຍ, ຍັງບໍ່ຈ່າຍ = ທີ່ອະນຸມັດ */
const heldOf = (row: any) => Number(
  Number(row.status) === BR_SETTLING ? row.actual : [BR_PAID, BR_OVER].includes(Number(row.status)) ? row.paid_amount : row.amount,
) || 0;

/**
 * ຍອດຈອງ (LAK) ຂອງໃບສະເໜີງົບໃນປີການເງິນ ຕາມວັນທີທີ່ຕ້ອງໃຊ້ເງິນ (ບໍ່ໃສ່ = ວັນທີ່ສົ່ງ) — ທຸກສາຂາ (ງົບເປັນຂອງທັງບໍລິສັດ).
 * excludeId = ບໍ່ນັບໃບນີ້ (ໃບທີ່ກຳລັງພິຈາລະນາ / ກຳລັງຈ່າຍ)
 */
const reservedIn = async (fiscal: Fiscal, convert: Converter, excludeId?: number | null) => {
  const rows = (await acrossBranches(() => BudgetRequest.findAll({
    where: {
      status: { [Op.in]: HOLDS_BUDGET },
      sub_category_id: { [Op.ne]: null },
      ...(excludeId ? { _uuid: { [Op.ne]: excludeId } } : {}),
    },
    attributes: ["_uuid", "status", "amount", "paid_amount", "actual", "currency_id", "sub_category_id", "needed_date", "submittedAt"],
    raw: true,
  }))) as any[];
  const byCategory = new Map<number, Spend>();
  const bySub = new Map<number, Spend>();
  if (!rows.length) return { byCategory, bySub };
  const subs = (await FinanceSubCategory.findAll({
    where: { _uuid: [...new Set(rows.map((r) => Number(r.sub_category_id)))] }, attributes: ["_uuid", "category_id"], raw: true,
  })) as any[];
  const categoryOf = new Map(subs.map((s) => [Number(s._uuid), Number(s.category_id)]));
  const put = (map: Map<number, Spend>, key: number, period: string, lak: number) => {
    const item = map.get(key) ?? { total: 0, months: {}, count: 0 };
    addSpend(item, period, lak);
    map.set(key, item);
  };
  for (const row of rows) {
    const date = row.needed_date ? String(row.needed_date) : moment(row.submittedAt ?? undefined).utcOffset(7 * 60).format("YYYY-MM-DD");
    const lak = convert(heldOf(row), row.currency_id, date);
    const categoryId = categoryOf.get(Number(row.sub_category_id));
    if (!lak || !categoryId || date < fiscal.start_date || date > fiscal.end_date) continue;
    put(byCategory, categoryId, date.slice(0, 7), lak);
    put(bySub, Number(row.sub_category_id), date.slice(0, 7), lak);
  }
  return { byCategory, bySub };
};

const monthMap = (months: any[] = []): Record<string, number> =>
  Object.fromEntries(months.map((m) => [m.period, Number(m.amount) || 0]));

/** ລຽງຕາມລະຫັດປະເພດ ແລ້ວງົບທັງປະເພດກ່ອນ ຕາມດ້ວຍຊື່ປະເພດຍ່ອຍ */
const byCode = (a: any, b: any) =>
  String(a.category?.type_code ?? "").localeCompare(String(b.category?.type_code ?? ""), undefined, { numeric: true })
  || (a.sub ? 1 : 0) - (b.sub ? 1 : 0)
  || String(a.sub?.name ?? "").localeCompare(String(b.sub?.name ?? ""));

const subOf = (sub: any) => (sub ? { _uuid: Number(sub._uuid), name: sub.name } : null);

/**
 * POST /budget/fetch { fiscal_id? } — ງົບທຸກປະເພດຂອງປີ (ທັງປະເພດ ຫຼື ແຍກປະເພດຍ່ອຍ) + ຍອດໃຊ້ຈິງ (ທັງປີ / ລາຍເດືອນ) ແລະ
 * ລາຍຈ່າຍທີ່ຍັງບໍ່ມີງົບ (unbudgeted: ປະເພດທີ່ບໍ່ມີງົບເລີຍ = ແຖວປະເພດ; ປະເພດທີ່ແຍກງົບຕາມປະເພດຍ່ອຍ = ແຖວປະເພດຍ່ອຍທີ່ບໍ່ມີງົບ
 * + ເງິນເດືອນ). missing_rate = ຈຳນວນລາຍຈ່າຍທີ່ບໍ່ໄດ້ນັບ ເພາະສະກຸນນັ້ນຍັງບໍ່ມີອັດຕາແລກປ່ຽນ
 */
export const getBudgets = async (req: Request, res: Response) => {
  try {
    const fiscal = await fiscalOf(req.body?.fiscal_id);
    if (!fiscal) {
      res.status(404).json({ message: "ບໍ່ພົບປີການເງິນ — ສ້າງຢູ່ ຕັ້ງຄ່າບັນຊີ → ປີການເງິນ" });
      return;
    }
    const [budgets, expenses, convert, payroll] = await Promise.all([
      Budget.findAll({
        where: { fiscal_id: fiscal._uuid },
        include: [categoryInclude, subInclude, { model: BudgetMonth, as: "months" }],
      }),
      expensesIn(fiscal),
      lakConverter(),
      payrollsIn(fiscal),
    ]);
    const { byCategory, bySub, missingRate } = spendOf(expenses, convert);
    const reserved = await reservedIn(fiscal, convert);
    const payrollSpend = addPayrollSpend(byCategory, payroll);

    const data = budgets.map((budget) => {
      const r: any = budget.get({ plain: true });
      const subId = Number(r.sub_category_id) || null;
      const spend = (subId ? bySub.get(subId) : byCategory.get(Number(r.category_id))) ?? NO_SPEND;
      const held = (subId ? reserved.bySub.get(subId) : reserved.byCategory.get(Number(r.category_id))) ?? NO_SPEND;
      return {
        _uuid: r._uuid,
        fiscal_id: r.fiscal_id,
        category_id: r.category_id,
        category: r.category ?? null,
        sub_category_id: subId,
        sub: subOf(r.sub),
        amount: Number(r.amount) || 0,
        is_monthly: Number(r.is_monthly) === 1 ? 1 : 0,
        description: r.description,
        months: monthMap(r.months),
        actual: spend.total,
        actual_months: spend.months,
        count: spend.count,
        /** ໃບສະເໜີງົບທີ່ອະນຸມັດແລ້ວ ແຕ່ຍັງບໍ່ທັນເປັນລາຍຈ່າຍ */
        reserved: held.total,
        reserved_count: held.count,
      };
    }).sort(byCode);

    const wholeCategories = new Set(data.filter((d) => !d.sub_category_id).map((d) => Number(d.category_id)));
    const splitCategories = new Set(data.filter((d) => d.sub_category_id).map((d) => Number(d.category_id)));
    const budgetedSubs = new Set(data.filter((d) => d.sub_category_id).map((d) => Number(d.sub_category_id)));
    // payroll = ເງິນເດືອນທີ່ລົງປະເພດທີ່ແຍກງົບຕາມປະເພດຍ່ອຍ (ເງິນເດືອນບໍ່ມີປະເພດຍ່ອຍ ຈຶ່ງບໍ່ເຂົ້າງົບໃດ)
    const loose: { category_id: number; sub_category_id: number | null; sub: { _uuid: number; name: string } | null; payroll?: boolean; spend: Spend }[] = [];
    for (const [categoryId, spend] of byCategory) {
      if (wholeCategories.has(categoryId)) continue;
      if (!splitCategories.has(categoryId)) {
        loose.push({ category_id: categoryId, sub_category_id: null, sub: null, spend });
        continue;
      }
      for (const [subId, sub] of bySub) {
        if (sub.categoryId === categoryId && !budgetedSubs.has(subId)) {
          loose.push({ category_id: categoryId, sub_category_id: subId, sub: { _uuid: subId, name: sub.name }, spend: sub });
        }
      }
      if (payroll.categoryId === categoryId && payrollSpend.count) {
        loose.push({ category_id: categoryId, sub_category_id: null, sub: null, payroll: true, spend: payrollSpend });
      }
    }
    const looseIds = [...new Set(loose.map((l) => l.category_id))];
    const looseCategories: any[] = looseIds.length
      ? await FinanceCategories.findAll({ where: { _uuid: looseIds }, attributes: categoryInclude.attributes, raw: true })
      : [];
    const unbudgeted = loose.map((l) => ({
      category_id: l.category_id,
      category: looseCategories.find((c) => Number(c._uuid) === l.category_id) ?? null,
      sub_category_id: l.sub_category_id,
      sub: l.sub,
      payroll: !!l.payroll,
      actual: l.spend.total,
      actual_months: l.spend.months,
      count: l.spend.count,
    })).sort((a, b) => b.actual - a.actual);

    res.status(200).json({ fiscal, months: monthsOf(fiscal), data, unbudgeted, missing_rate: missingRate });
  } catch (error) {
    sendError(res, error, "Error getting budgets");
  }
};

type BudgetInput = { amount: number; isMonthly: number; months: { period: string; amount: number }[]; description: string | null };

/**
 * ງົບຈາກ body { amount, is_monthly, months: { "YYYY-MM": ຍອດ }, description } — ແບ່ງລາຍເດືອນ: ເອົາສະເພາະເດືອນ
 * ໃນປີການເງິນ ແລະ amount = ຜົນລວມຂອງທຸກເດືອນ (ບໍ່ເຊື່ອ amount ທີ່ສົ່ງມາ)
 */
const parseBudget = (body: any, fiscal: Fiscal): BudgetInput | { error: string } => {
  const isMonthly = Number(body.is_monthly) === 1 ? 1 : 0;
  const description = String(body.description ?? "").trim().slice(0, 255) || null;
  if (!isMonthly) {
    const amount = round2(Number(body.amount));
    if (!Number.isFinite(amount) || amount <= 0) return { error: "ກະລຸນາປ້ອນງົບປະມານໃຫ້ຫຼາຍກວ່າ 0" };
    return { amount, isMonthly, months: [], description };
  }
  const raw = body.months && typeof body.months === "object" ? body.months : {};
  const months: BudgetInput["months"] = [];
  for (const period of monthsOf(fiscal)) {
    const value = Number(raw[period] ?? 0);
    if (!Number.isFinite(value) || value < 0) return { error: `ງົບເດືອນ ${moment(period, "YYYY-MM").format("MM/YYYY")} ບໍ່ຖືກຕ້ອງ` };
    if (value > 0) months.push({ period, amount: round2(value) });
  }
  const amount = round2(months.reduce((n, m) => n + m.amount, 0));
  if (amount <= 0) return { error: "ກະລຸນາປ້ອນງົບຢ່າງໜ້ອຍ 1 ເດືອນ" };
  return { amount, isMonthly, months, description };
};

const closedMessage = (fiscal: Fiscal) => `ປີການເງິນ ${fiscal.fiscal_code} ປິດບັນຊີແລ້ວ — ແກ້ງົບປະມານບໍ່ໄດ້`;

/**
 * POST /budget/create { fiscal_id, category_id, sub_category_id?, amount | months, is_monthly, description? } —
 * ງົບທັງປະເພດ (sub ວ່າງ) ຫຼື ງົບຂອງປະເພດຍ່ອຍ; ໃນປີດຽວ ປະເພດໜຶ່ງໃຊ້ໄດ້ແບບດຽວ (ທັງປະເພດ ຫຼື ແຍກປະເພດຍ່ອຍ) ບໍ່ໃຫ້ນັບຊ້ຳ
 */
export const createBudget = async (req: Request, res: Response) => {
  const t = await Budget.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const body = req.body || {};
    const fiscal = await fiscalById(body.fiscal_id);
    if (!fiscal) return fail(400, "ກະລຸນາເລືອກປີການເງິນ");
    if (Number(fiscal.status) === CLOSED) return fail(400, closedMessage(fiscal));
    const categoryId = Number(body.category_id);
    const category: any = Number.isInteger(categoryId) && categoryId > 0
      ? await FinanceCategories.findOne({ where: { _uuid: categoryId, typestatus: EXPENSE_KIND }, transaction: t })
      : null;
    if (!category) return fail(400, "ກະລຸນາເລືອກປະເພດລາຍຈ່າຍ");
    const subId = Number(body.sub_category_id) || null;
    const sub: any = subId
      ? await FinanceSubCategory.findOne({ where: { _uuid: subId, category_id: categoryId }, transaction: t })
      : null;
    if (subId && !sub) return fail(400, "ປະເພດຍ່ອຍບໍ່ຢູ່ໃນປະເພດທີ່ເລືອກ");
    const existing: any[] = await Budget.findAll({
      where: { fiscal_id: fiscal._uuid, category_id: categoryId }, attributes: ["_uuid", "sub_category_id"], raw: true, transaction: t,
    });
    const whole = existing.some((b) => !b.sub_category_id);
    if (whole) {
      return fail(400, `ປະເພດ ${category.type_name} ມີງົບທັງປະເພດໃນປີ ${fiscal.fiscal_code} ແລ້ວ — ແກ້ໄຂງົບເດີມ ຫຼື ລຶບກ່ອນແຍກຕາມປະເພດຍ່ອຍ`);
    }
    if (!subId && existing.length) {
      return fail(400, `ປະເພດ ${category.type_name} ຕັ້ງງົບແຍກຕາມປະເພດຍ່ອຍແລ້ວ — ຕັ້ງງົບໃຫ້ປະເພດຍ່ອຍອື່ນແທນ`);
    }
    if (subId && existing.some((b) => Number(b.sub_category_id) === subId)) {
      return fail(400, `ປະເພດຍ່ອຍ ${sub.name} ມີງົບໃນປີ ${fiscal.fiscal_code} ແລ້ວ — ແກ້ໄຂງົບເດີມແທນ`);
    }
    const parsed = parseBudget(body, fiscal);
    if ("error" in parsed) return fail(400, parsed.error);

    const row = await Budget.create(
      {
        fiscal_id: fiscal._uuid,
        category_id: categoryId,
        sub_category_id: subId,
        amount: parsed.amount,
        is_monthly: parsed.isMonthly,
        description: parsed.description,
        createdbyid: Number(actorOf(req)) || null,
      },
      { transaction: t }
    );
    if (parsed.months.length) {
      await BudgetMonth.bulkCreate(parsed.months.map((m) => ({ ...m, budget_id: row._uuid })), { transaction: t });
    }
    await t.commit();
    res.status(200).json({ message: "Successfully created budget", data: row });
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error creating budget");
  }
};

/** PUT /budget/:id { amount | months, is_monthly, description? } — ປີການເງິນ, ປະເພດ ແລະ ປະເພດຍ່ອຍ ປ່ຽນບໍ່ໄດ້ (ລຶບແລ້ວຕັ້ງໃໝ່) */
export const updateBudget = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Budget.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const row: any = await Budget.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) return fail(404, "ບໍ່ພົບງົບປະມານ");
    const fiscal = await fiscalById(row.fiscal_id);
    if (!fiscal) return fail(400, "ບໍ່ພົບປີການເງິນຂອງງົບນີ້");
    if (Number(fiscal.status) === CLOSED) return fail(400, closedMessage(fiscal));
    const parsed = parseBudget(req.body || {}, fiscal);
    if ("error" in parsed) return fail(400, parsed.error);

    await row.update(
      { amount: parsed.amount, is_monthly: parsed.isMonthly, description: parsed.description, updatedAt: new Date() },
      { transaction: t }
    );
    await BudgetMonth.destroy({ where: { budget_id: row._uuid }, transaction: t });
    if (parsed.months.length) {
      await BudgetMonth.bulkCreate(parsed.months.map((m) => ({ ...m, budget_id: row._uuid })), { transaction: t });
    }
    await t.commit();
    res.status(200).json({ message: "Successfully updated budget", data: row });
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error updating budget");
  }
};

/** DELETE /budget/:id — ລາຍຈ່າຍບໍ່ກ່ຽວ (ງົບບໍ່ມີໃຜອ້າງອີງ); ປີທີ່ປິດບັນຊີແລ້ວລຶບບໍ່ໄດ້ */
export const deleteBudget = async (req: Request<{ id: string }>, res: Response) => {
  const t = await Budget.sequelize!.transaction();
  try {
    const row: any = await Budget.findByPk(decodeId(req), { transaction: t });
    const fiscal = row && (await fiscalById(row.fiscal_id));
    if (!row || (fiscal && Number(fiscal.status) === CLOSED)) {
      await t.rollback();
      res.status(row ? 400 : 404).json({ message: row ? closedMessage(fiscal!) : "ບໍ່ພົບງົບປະມານ" });
      return;
    }
    await BudgetMonth.destroy({ where: { budget_id: row._uuid }, transaction: t });
    await row.destroy({ transaction: t });
    await t.commit();
    res.status(200).json({ message: "Successfully deleted budget" });
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error deleting budget");
  }
};

/**
 * POST /budget/expenses { fiscal_id, category_id, sub_category_id?, payroll_only? } — ລາຍຈ່າຍຂອງປະເພດ (ຫຼື ປະເພດຍ່ອຍ)
 * ໃນປີ (ໃໝ່ສຸດກ່ອນ) ພ້ອມຍອດ LAK; payroll_only = ສະເພາະເງິນເດືອນ (ແຖວ "ເງິນເດືອນທີ່ບໍ່ມີງົບ" ຂອງປະເພດທີ່ແຍກຕາມປະເພດຍ່ອຍ)
 */
export const getBudgetExpenses = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const fiscal = await fiscalOf(body.fiscal_id);
    const categoryId = Number(body.category_id);
    if (!fiscal || !Number.isInteger(categoryId) || categoryId <= 0) {
      res.status(400).json({ message: "ກະລຸນາເລືອກປີການເງິນ ແລະ ປະເພດລາຍຈ່າຍ" });
      return;
    }
    const subId = Number(body.sub_category_id) || undefined;
    const payrollOnly = !subId && Number(body.payroll_only) === 1;
    const [rows, convert, payroll] = await Promise.all([
      payrollOnly ? Promise.resolve([] as any[]) : expensesIn(fiscal, { categoryId, subId }),
      lakConverter(),
      // ເງິນເດືອນບໍ່ມີປະເພດຍ່ອຍ — ນັບສະເພາະງົບທັງປະເພດ
      subId ? Promise.resolve({ categoryId: null, rows: [] as any[] }) : payrollsIn(fiscal, categoryId),
    ]);
    const salaries = payroll.rows.map((r) => ({
      _uuid: `payroll-${r._uuid}`,
      number: r.number,
      expense_date: r.pay_date,
      expense_title: r.description ?? `ເງິນເດືອນ ${r.period}`,
      payee_name: null,
      account_name: null,
      currency: { name: BASE_CURRENCY },
      balance_expense: payrollCost(r),
      amount_lak: payrollCost(r),
    }));
    const expenses = rows.map((row) => {
      const r: any = row.get({ plain: true });
      return {
        _uuid: r._uuid,
        number: r.number,
        expense_date: r.expense_date,
        expense_title: r.expense_title,
        sub_name: r.sub?.name ?? null,
        payee_name: r.payee_name,
        account_name: r.acount?.acountName ?? null,
        currency: r.acount?.treasury?.currency ?? null,
        balance_expense: Number(r.balance_expense) || 0,
        amount_lak: lakOf(r, convert),
      };
    });
    const data = [...salaries, ...expenses].sort((a, b) => String(b.expense_date).localeCompare(String(a.expense_date)));
    res.status(200).json({ data });
  } catch (error) {
    sendError(res, error, "Error getting budget expenses");
  }
};

type BudgetQuestion = {
  categoryId: number;
  subId: number | null;
  date: string;
  /** ຍອດທີ່ຈະໃຊ້ ເປັນສະກຸນ currencyId (null = ກີບ) */
  amount: number;
  currencyId: number | null | undefined;
  /** ລາຍຈ່າຍ / ໃບສະເໜີງົບ ທີ່ກຳລັງພິຈາລະນາ — ບໍ່ນັບຊ້ຳ */
  excludeExpenseId?: number;
  excludeRequestId?: number | null;
};

/**
 * ງົບຂອງປະເພດຍ່ອຍ (ຖ້າຕັ້ງແຍກ) ຫຼື ງົບທັງປະເພດ ໃນປີການເງິນທີ່ມີ date: ໃຊ້ແລ້ວ, ຈອງໄວ້ (ໃບສະເໜີງົບ) ແລະ ເຫຼືອຫຼັງໃຊ້ amount ນີ້ (LAK).
 * ໃຊ້ໃນຟອມລາຍຈ່າຍ (POST /budget/check) ແລະ ຕອນປະທານພິຈາລະນາໃບສະເໜີງົບ. ບໍ່ມີງົບ = has_budget false
 */
export const budgetStateOf = async ({ categoryId, subId, date, amount, currencyId, excludeExpenseId, excludeRequestId }: BudgetQuestion) => {
  const fiscal = (await FiscalYear.findOne({
    where: { start_date: { [Op.lte]: date }, end_date: { [Op.gte]: date } },
    raw: true,
  })) as Fiscal | null;
  const budgets: any[] = fiscal
    ? await Budget.findAll({
      where: { fiscal_id: fiscal._uuid, category_id: categoryId },
      include: [{ model: BudgetMonth, as: "months" }, subInclude],
    })
    : [];
  // ງົບຂອງປະເພດຍ່ອຍນີ້ກ່ອນ, ບໍ່ມີ → ງົບທັງປະເພດ
  const budget: any = budgets.find((b) => subId && Number(b.sub_category_id) === subId) ?? budgets.find((b) => !b.sub_category_id) ?? null;
  if (!fiscal || !budget) return { has_budget: false as const, fiscal_code: fiscal?.fiscal_code ?? null };

  const budgetSub = Number(budget.sub_category_id) || undefined;
  const [rows, convert, payroll] = await Promise.all([
    expensesIn(fiscal, { categoryId, subId: budgetSub, excludeId: excludeExpenseId }),
    lakConverter(),
    budgetSub ? Promise.resolve({ categoryId: null, rows: [] as any[] }) : payrollsIn(fiscal, categoryId),
  ]);
  const { byCategory, missingRate } = spendOf(rows, convert);
  addPayrollSpend(byCategory, payroll);
  const spend = byCategory.get(categoryId) ?? NO_SPEND;
  const held = await reservedIn(fiscal, convert, excludeRequestId);
  const reserved = (budgetSub ? held.bySub.get(budgetSub) : held.byCategory.get(categoryId)) ?? NO_SPEND;

  const amountLak = amount > 0 ? convert(amount, currencyId, date) : 0;
  const adding = amountLak ?? 0;
  const plain = budget.get({ plain: true });
  const total = Number(plain.amount) || 0;
  const period = date.slice(0, 7);
  const monthBudget = monthMap(plain.months)[period] ?? 0;
  const monthUsed = spend.months[period] ?? 0;
  const monthReserved = reserved.months[period] ?? 0;
  return {
    has_budget: true as const,
    budget_id: plain._uuid as number,
    /** ງົບນີ້ເປັນຂອງປະເພດຍ່ອຍ (ຊື່) — null = ງົບທັງປະເພດ */
    sub_name: (plain.sub?.name ?? null) as string | null,
    fiscal_code: fiscal.fiscal_code,
    period,
    budget: total,
    used: spend.total,
    /** ໃບສະເໜີງົບອື່ນທີ່ອະນຸມັດແລ້ວ ຍັງບໍ່ທັນເປັນລາຍຈ່າຍ */
    reserved: reserved.total,
    amount_lak: amountLak,
    after: round2(total - spend.total - reserved.total - adding),
    month: Number(plain.is_monthly) === 1
      ? { budget: monthBudget, used: monthUsed, reserved: monthReserved, after: round2(monthBudget - monthUsed - monthReserved - adding) }
      : null,
    missing_rate: missingRate,
  };
};
export type BudgetState = Awaited<ReturnType<typeof budgetStateOf>>;

/**
 * POST /budget/check { category_id, sub_category_id?, expense_date?, acount_id_fk?, amount?, exclude_id?, budget_request_id? } —
 * ສຳລັບຟອມລາຍຈ່າຍ (budgetStateOf): amount ເປັນສະກຸນຂອງບັນຊີທີ່ຈ່າຍ → ແປງເປັນ LAK. exclude_id = ລາຍຈ່າຍທີ່ກຳລັງແກ້ໄຂ,
 * budget_request_id = ໃບສະເໜີງົບທີ່ກຳລັງຈ່າຍ (ຍອດຈອງຂອງມັນເອງບໍ່ນັບ)
 */
export const checkBudget = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const categoryId = Number(body.category_id);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      res.status(400).json({ message: "ກະລຸນາເລືອກປະເພດລາຍຈ່າຍ" });
      return;
    }
    const accountId = Number(body.acount_id_fk);
    const account: any = accountId > 0
      ? await TreasuryAccount.findByPk(accountId, { include: [{ model: TypeTreasury, as: "treasury", attributes: ["currencyId"] }] })
      : null;
    const data = await budgetStateOf({
      categoryId,
      subId: Number(body.sub_category_id) || null,
      date: toDateOnly(body.expense_date) ?? todayLao(),
      amount: Number(body.amount) || 0,
      currencyId: account?.treasury?.currencyId,
      excludeExpenseId: Number(body.exclude_id) || undefined,
      excludeRequestId: Number(body.budget_request_id) || null,
    });
    res.status(200).json({ data });
  } catch (error) {
    sendError(res, error, "Error checking budget");
  }
};
