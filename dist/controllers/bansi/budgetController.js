"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkBudget = exports.budgetStateOf = exports.getBudgetExpenses = exports.deleteBudget = exports.updateBudget = exports.createBudget = exports.getBudgets = void 0;
const sequelize_1 = require("sequelize");
const moment_1 = __importDefault(require("moment"));
const budget_1 = __importDefault(require("../../models/budget"));
const budgetMonth_1 = __importDefault(require("../../models/budgetMonth"));
const fiscalYear_1 = __importDefault(require("../../models/fiscalYear"));
const typeIncomeModel_1 = __importDefault(require("../../models/typeIncomeModel"));
const expenseModel_1 = __importStar(require("../../models/expenseModel"));
const financeSubCategory_1 = __importDefault(require("../../models/financeSubCategory"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const payroll_1 = __importDefault(require("../../models/payroll"));
const budgetRequest_1 = require("../../models/budgetRequest");
const bansiHelpers_1 = require("./bansiHelpers");
const journalHelpers_1 = require("./journalHelpers");
const glCore_1 = require("./glCore");
const currencies_1 = require("../../queries/currencies");
const exchangeRates_1 = require("../../queries/exchangeRates");
const payrollRules_1 = require("../hr/payrollRules");
const tenant_1 = require("../../utils/tenant");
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
const NO_SPEND = { total: 0, months: {}, count: 0 };
const categoryInclude = { model: typeIncomeModel_1.default, as: "category", attributes: ["_uuid", "type_code", "type_name", "status"] };
const subInclude = { model: financeSubCategory_1.default, as: "sub", attributes: ["_uuid", "name", "category_id"] };
/** ບັນຊີທີ່ຈ່າຍ → ສະກຸນເງິນ (ແປງເປັນ LAK) */
const currencyInclude = {
    model: treasuryAcount_1.default,
    as: "acount",
    attributes: ["_uuid", "account_code", "acountName"],
    include: [{
            model: typeTreasury_1.default,
            as: "treasury",
            attributes: ["_uuid", "currencyId"],
            include: [{ model: currencyModel_1.default, as: "currency", attributes: ["_id", "name", "genus"] }],
        }],
};
/** ເດືອນທັງໝົດຂອງປີການເງິນ "YYYY-MM" — ປີທີ່ບໍ່ເລີ່ມເດືອນ 1 ຫຼື ສັ້ນກວ່າ 12 ເດືອນ ກໍ່ໄດ້ */
const monthsOf = (fiscal) => {
    const list = [];
    const cursor = (0, moment_1.default)(fiscal.start_date, "YYYY-MM-DD").startOf("month");
    const last = (0, moment_1.default)(fiscal.end_date, "YYYY-MM-DD").format("YYYY-MM");
    while (cursor.format("YYYY-MM") <= last && list.length < 36) {
        list.push(cursor.format("YYYY-MM"));
        cursor.add(1, "month");
    }
    return list;
};
const fiscalById = async (id) => {
    const n = Number(id);
    return Number.isInteger(n) && n > 0 ? (await fiscalYear_1.default.findByPk(n, { raw: true })) : null;
};
/** fiscal_id ທີ່ສົ່ງມາ — ບໍ່ສົ່ງ = ປີປັດຈຸບັນ (ບໍ່ມີປີປັດຈຸບັນ → ປີທີ່ມີມື້ນີ້) */
const fiscalOf = async (id) => {
    if (Number(id) > 0)
        return fiscalById(id);
    const current = await fiscalYear_1.default.findOne({ where: { is_current: 1 }, raw: true });
    if (current)
        return current;
    const today = (0, journalHelpers_1.todayLao)();
    return (await fiscalYear_1.default.findOne({
        where: { start_date: { [sequelize_1.Op.lte]: today }, end_date: { [sequelize_1.Op.gte]: today } },
        raw: true,
    }));
};
/**
 * ຕົວແປງເງິນເປັນ LAK ດ້ວຍອັດຕາຂອງບໍລິສັດເອງ ຄືກັບ rateOf ຂອງ glCore ແຕ່ໂຫຼດອັດຕາເທື່ອດຽວແລ້ວຊອກໃນໜ່ວຍຄວາມຈຳ.
 * ບໍ່ມີອັດຕາເລີຍ = null (ຜູ້ເອີ້ນນັບເປັນ "ຍັງບໍ່ມີອັດຕາ")
 */
const lakConverter = async () => {
    const [currencies, rates] = await Promise.all([(0, currencies_1.currencyMap)(), (0, exchangeRates_1.companyRates)()]);
    return (amount, currencyId, date) => {
        if (!currencyId)
            return (0, glCore_1.round2)(amount);
        if ((0, glCore_1.isBaseCurrency)(currencies.get(Number(currencyId))))
            return (0, glCore_1.round2)(amount);
        const rate = (0, exchangeRates_1.rateIn)(rates, currencyId, date);
        return rate ? (0, glCore_1.round2)(amount * rate) : null;
    };
};
/**
 * ລາຍຈ່າຍທີ່ໃຊ້ງານ ທີ່ວັນທີຈ່າຍຢູ່ໃນຊ່ວງ (+ ສະກຸນເງິນຂອງບັນຊີທີ່ຈ່າຍ, ປະເພດ ແລະ ປະເພດຍ່ອຍ ຜ່ານ sub).
 * categoryId / subId = ສະເພາະປະເພດ / ປະເພດຍ່ອຍນີ້, excludeId = ບໍ່ນັບໃບນີ້ (ກວດງົບຕອນແກ້ໄຂ). ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນບໍ່ນັບ —
 * ເງິນເດືອນນັບແລ້ວຕາມຕັ້ງຄ່າ (budget_category_id) ດ້ວຍຕົ້ນທຶນເຕັມ (ລວມ + ປກສ ບໍລິສັດ)
 */
const expensesIn = (fiscal, filter = {}) => expenseModel_1.default.findAll({
    where: {
        status: journalHelpers_1.ACTIVE,
        ...expenseModel_1.COUNTS_IN_BUDGET,
        expense_date: { [sequelize_1.Op.between]: [fiscal.start_date, fiscal.end_date] },
        ...(filter.subId ? { sub_category_id: filter.subId } : {}),
        ...(filter.excludeId && filter.excludeId > 0 ? { _uuid: { [sequelize_1.Op.ne]: filter.excludeId } } : {}),
    },
    attributes: ["_uuid", "number", "expense_date", "expense_title", "sub_category_id", "payee_name", "balance_expense", "acount_id_fk"],
    include: [
        currencyInclude,
        {
            model: financeSubCategory_1.default,
            as: "sub",
            attributes: ["_uuid", "category_id", "name"],
            ...(filter.categoryId ? { where: { category_id: filter.categoryId }, required: true } : { required: false }),
        },
    ],
    order: [["expense_date", "DESC"], ["_uuid", "DESC"]],
});
const lakOf = (row, convert) => convert(Number(row.balance_expense) || 0, row.acount?.treasury?.currencyId, String(row.expense_date));
const addSpend = (item, period, lak) => {
    item.total = (0, glCore_1.round2)(item.total + lak);
    item.months[period] = (0, glCore_1.round2)((item.months[period] ?? 0) + lak);
    item.count += 1;
};
/**
 * ລວມຍອດໃຊ້ຈິງ (LAK) ຕາມປະເພດ ແລະ ຕາມປະເພດຍ່ອຍ — ທັງປີ ແລະ ລາຍເດືອນ; ລາຍການທີ່ແປງບໍ່ໄດ້ (ບໍ່ມີອັດຕາ) ນັບແຍກໄວ້
 */
const spendOf = (rows, convert) => {
    const byCategory = new Map();
    const bySub = new Map();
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
const payrollCost = (row) => (Number(row.currency_id) > 0
    ? (0, glCore_1.round2)((0, glCore_1.round2)((Number(row.total_gross) || 0) * (Number(row.fx_rate) || 0)) + (Number(row.total_sso_employer_lak) || 0))
    : (0, glCore_1.round2)((Number(row.total_gross) || 0) + (Number(row.total_sso_employer) || 0)));
/** ໃບເງິນເດືອນທີ່ຈ່າຍແລ້ວໃນປີການເງິນ ຖ້າປະເພດນີ້ (ຫຼື ທຸກປະເພດ) ຮັບເງິນເດືອນ — ຍັງບໍ່ໄດ້ຕັ້ງປະເພດ = ບໍ່ນັບ */
const payrollsIn = async (fiscal, onlyCategory) => {
    const { budget_category_id: categoryId } = await (0, payrollRules_1.loadPayrollSettings)();
    if (!categoryId || (onlyCategory && onlyCategory !== categoryId))
        return { categoryId: null, rows: [] };
    const rows = await payroll_1.default.findAll({
        where: { status: 2, pay_date: { [sequelize_1.Op.between]: [fiscal.start_date, fiscal.end_date] } },
        attributes: ["_uuid", "number", "pay_date", "period", "description", "total_gross", "total_sso_employer", "currency_id", "fx_rate", "total_sso_employer_lak"],
        order: [["pay_date", "DESC"]],
        raw: true,
    });
    return { categoryId, rows: rows };
};
/**
 * ເງິນເດືອນ (ບໍ່ມີປະເພດຍ່ອຍ) ບວກເຂົ້າຍອດໃຊ້ຈິງຂອງປະເພດ — ຄືນຍອດເງິນເດືອນແຍກໄວ້ນຳ
 * (ປະເພດທີ່ຕັ້ງງົບແຍກຕາມປະເພດຍ່ອຍ: ເງິນເດືອນບໍ່ເຂົ້າງົບຍ່ອຍໃດ → ຂຶ້ນໃນ "ຍັງບໍ່ມີງົບ")
 */
const addPayrollSpend = (byCategory, payroll) => {
    const own = { total: 0, months: {}, count: 0 };
    if (!payroll.categoryId || !payroll.rows.length)
        return own;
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
const HOLDS_BUDGET = [budgetRequest_1.BR_APPROVED, budgetRequest_1.BR_PAID, budgetRequest_1.BR_SETTLING, budgetRequest_1.BR_OVER];
/** ຍອດທີ່ໃບສະເໜີງົບຈອງໄວ້: ສະຫຼຸບແລ້ວ = ໃຊ້ຈິງ, ໄດ້ຮັບເງິນແລ້ວ = ເງິນທີ່ຈ່າຍ, ຍັງບໍ່ຈ່າຍ = ທີ່ອະນຸມັດ */
const heldOf = (row) => Number(Number(row.status) === budgetRequest_1.BR_SETTLING ? row.actual : [budgetRequest_1.BR_PAID, budgetRequest_1.BR_OVER].includes(Number(row.status)) ? row.paid_amount : row.amount) || 0;
/**
 * ຍອດຈອງ (LAK) ຂອງໃບສະເໜີງົບໃນປີການເງິນ ຕາມວັນທີທີ່ຕ້ອງໃຊ້ເງິນ (ບໍ່ໃສ່ = ວັນທີ່ສົ່ງ) — ທຸກສາຂາ (ງົບເປັນຂອງທັງບໍລິສັດ).
 * excludeId = ບໍ່ນັບໃບນີ້ (ໃບທີ່ກຳລັງພິຈາລະນາ / ກຳລັງຈ່າຍ)
 */
const reservedIn = async (fiscal, convert, excludeId) => {
    const rows = (await (0, tenant_1.acrossBranches)(() => budgetRequest_1.BudgetRequest.findAll({
        where: {
            status: { [sequelize_1.Op.in]: HOLDS_BUDGET },
            sub_category_id: { [sequelize_1.Op.ne]: null },
            ...(excludeId ? { _uuid: { [sequelize_1.Op.ne]: excludeId } } : {}),
        },
        attributes: ["_uuid", "status", "amount", "paid_amount", "actual", "currency_id", "sub_category_id", "needed_date", "submittedAt"],
        raw: true,
    })));
    const byCategory = new Map();
    const bySub = new Map();
    if (!rows.length)
        return { byCategory, bySub };
    const subs = (await financeSubCategory_1.default.findAll({
        where: { _uuid: [...new Set(rows.map((r) => Number(r.sub_category_id)))] }, attributes: ["_uuid", "category_id"], raw: true,
    }));
    const categoryOf = new Map(subs.map((s) => [Number(s._uuid), Number(s.category_id)]));
    const put = (map, key, period, lak) => {
        const item = map.get(key) ?? { total: 0, months: {}, count: 0 };
        addSpend(item, period, lak);
        map.set(key, item);
    };
    for (const row of rows) {
        const date = row.needed_date ? String(row.needed_date) : (0, moment_1.default)(row.submittedAt ?? undefined).utcOffset(7 * 60).format("YYYY-MM-DD");
        const lak = convert(heldOf(row), row.currency_id, date);
        const categoryId = categoryOf.get(Number(row.sub_category_id));
        if (!lak || !categoryId || date < fiscal.start_date || date > fiscal.end_date)
            continue;
        put(byCategory, categoryId, date.slice(0, 7), lak);
        put(bySub, Number(row.sub_category_id), date.slice(0, 7), lak);
    }
    return { byCategory, bySub };
};
const monthMap = (months = []) => Object.fromEntries(months.map((m) => [m.period, Number(m.amount) || 0]));
/** ລຽງຕາມລະຫັດປະເພດ ແລ້ວງົບທັງປະເພດກ່ອນ ຕາມດ້ວຍຊື່ປະເພດຍ່ອຍ */
const byCode = (a, b) => String(a.category?.type_code ?? "").localeCompare(String(b.category?.type_code ?? ""), undefined, { numeric: true })
    || (a.sub ? 1 : 0) - (b.sub ? 1 : 0)
    || String(a.sub?.name ?? "").localeCompare(String(b.sub?.name ?? ""));
const subOf = (sub) => (sub ? { _uuid: Number(sub._uuid), name: sub.name } : null);
/**
 * POST /budget/fetch { fiscal_id? } — ງົບທຸກປະເພດຂອງປີ (ທັງປະເພດ ຫຼື ແຍກປະເພດຍ່ອຍ) + ຍອດໃຊ້ຈິງ (ທັງປີ / ລາຍເດືອນ) ແລະ
 * ລາຍຈ່າຍທີ່ຍັງບໍ່ມີງົບ (unbudgeted: ປະເພດທີ່ບໍ່ມີງົບເລີຍ = ແຖວປະເພດ; ປະເພດທີ່ແຍກງົບຕາມປະເພດຍ່ອຍ = ແຖວປະເພດຍ່ອຍທີ່ບໍ່ມີງົບ
 * + ເງິນເດືອນ). missing_rate = ຈຳນວນລາຍຈ່າຍທີ່ບໍ່ໄດ້ນັບ ເພາະສະກຸນນັ້ນຍັງບໍ່ມີອັດຕາແລກປ່ຽນ
 */
const getBudgets = async (req, res) => {
    try {
        const fiscal = await fiscalOf(req.body?.fiscal_id);
        if (!fiscal) {
            res.status(404).json({ message: "ບໍ່ພົບປີການເງິນ — ສ້າງຢູ່ ຕັ້ງຄ່າບັນຊີ → ປີການເງິນ" });
            return;
        }
        const [budgets, expenses, convert, payroll] = await Promise.all([
            budget_1.default.findAll({
                where: { fiscal_id: fiscal._uuid },
                include: [categoryInclude, subInclude, { model: budgetMonth_1.default, as: "months" }],
            }),
            expensesIn(fiscal),
            lakConverter(),
            payrollsIn(fiscal),
        ]);
        const { byCategory, bySub, missingRate } = spendOf(expenses, convert);
        const reserved = await reservedIn(fiscal, convert);
        const payrollSpend = addPayrollSpend(byCategory, payroll);
        const data = budgets.map((budget) => {
            const r = budget.get({ plain: true });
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
        const loose = [];
        for (const [categoryId, spend] of byCategory) {
            if (wholeCategories.has(categoryId))
                continue;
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
        const looseCategories = looseIds.length
            ? await typeIncomeModel_1.default.findAll({ where: { _uuid: looseIds }, attributes: categoryInclude.attributes, raw: true })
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
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budgets");
    }
};
exports.getBudgets = getBudgets;
/**
 * ງົບຈາກ body { amount, is_monthly, months: { "YYYY-MM": ຍອດ }, description } — ແບ່ງລາຍເດືອນ: ເອົາສະເພາະເດືອນ
 * ໃນປີການເງິນ ແລະ amount = ຜົນລວມຂອງທຸກເດືອນ (ບໍ່ເຊື່ອ amount ທີ່ສົ່ງມາ)
 */
const parseBudget = (body, fiscal) => {
    const isMonthly = Number(body.is_monthly) === 1 ? 1 : 0;
    const description = String(body.description ?? "").trim().slice(0, 255) || null;
    if (!isMonthly) {
        const amount = (0, glCore_1.round2)(Number(body.amount));
        if (!Number.isFinite(amount) || amount <= 0)
            return { error: "ກະລຸນາປ້ອນງົບປະມານໃຫ້ຫຼາຍກວ່າ 0" };
        return { amount, isMonthly, months: [], description };
    }
    const raw = body.months && typeof body.months === "object" ? body.months : {};
    const months = [];
    for (const period of monthsOf(fiscal)) {
        const value = Number(raw[period] ?? 0);
        if (!Number.isFinite(value) || value < 0)
            return { error: `ງົບເດືອນ ${(0, moment_1.default)(period, "YYYY-MM").format("MM/YYYY")} ບໍ່ຖືກຕ້ອງ` };
        if (value > 0)
            months.push({ period, amount: (0, glCore_1.round2)(value) });
    }
    const amount = (0, glCore_1.round2)(months.reduce((n, m) => n + m.amount, 0));
    if (amount <= 0)
        return { error: "ກະລຸນາປ້ອນງົບຢ່າງໜ້ອຍ 1 ເດືອນ" };
    return { amount, isMonthly, months, description };
};
const closedMessage = (fiscal) => `ປີການເງິນ ${fiscal.fiscal_code} ປິດບັນຊີແລ້ວ — ແກ້ງົບປະມານບໍ່ໄດ້`;
/**
 * POST /budget/create { fiscal_id, category_id, sub_category_id?, amount | months, is_monthly, description? } —
 * ງົບທັງປະເພດ (sub ວ່າງ) ຫຼື ງົບຂອງປະເພດຍ່ອຍ; ໃນປີດຽວ ປະເພດໜຶ່ງໃຊ້ໄດ້ແບບດຽວ (ທັງປະເພດ ຫຼື ແຍກປະເພດຍ່ອຍ) ບໍ່ໃຫ້ນັບຊ້ຳ
 */
const createBudget = async (req, res) => {
    const t = await budget_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const body = req.body || {};
        const fiscal = await fiscalById(body.fiscal_id);
        if (!fiscal)
            return fail(400, "ກະລຸນາເລືອກປີການເງິນ");
        if (Number(fiscal.status) === CLOSED)
            return fail(400, closedMessage(fiscal));
        const categoryId = Number(body.category_id);
        const category = Number.isInteger(categoryId) && categoryId > 0
            ? await typeIncomeModel_1.default.findOne({ where: { _uuid: categoryId, typestatus: EXPENSE_KIND }, transaction: t })
            : null;
        if (!category)
            return fail(400, "ກະລຸນາເລືອກປະເພດລາຍຈ່າຍ");
        const subId = Number(body.sub_category_id) || null;
        const sub = subId
            ? await financeSubCategory_1.default.findOne({ where: { _uuid: subId, category_id: categoryId }, transaction: t })
            : null;
        if (subId && !sub)
            return fail(400, "ປະເພດຍ່ອຍບໍ່ຢູ່ໃນປະເພດທີ່ເລືອກ");
        const existing = await budget_1.default.findAll({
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
        if ("error" in parsed)
            return fail(400, parsed.error);
        const row = await budget_1.default.create({
            fiscal_id: fiscal._uuid,
            category_id: categoryId,
            sub_category_id: subId,
            amount: parsed.amount,
            is_monthly: parsed.isMonthly,
            description: parsed.description,
            createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
        }, { transaction: t });
        if (parsed.months.length) {
            await budgetMonth_1.default.bulkCreate(parsed.months.map((m) => ({ ...m, budget_id: row._uuid })), { transaction: t });
        }
        await t.commit();
        res.status(200).json({ message: "Successfully created budget", data: row });
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error creating budget");
    }
};
exports.createBudget = createBudget;
/** PUT /budget/:id { amount | months, is_monthly, description? } — ປີການເງິນ, ປະເພດ ແລະ ປະເພດຍ່ອຍ ປ່ຽນບໍ່ໄດ້ (ລຶບແລ້ວຕັ້ງໃໝ່) */
const updateBudget = async (req, res) => {
    const t = await budget_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const row = await budget_1.default.findByPk((0, bansiHelpers_1.decodeId)(req), { transaction: t, lock: t.LOCK.UPDATE });
        if (!row)
            return fail(404, "ບໍ່ພົບງົບປະມານ");
        const fiscal = await fiscalById(row.fiscal_id);
        if (!fiscal)
            return fail(400, "ບໍ່ພົບປີການເງິນຂອງງົບນີ້");
        if (Number(fiscal.status) === CLOSED)
            return fail(400, closedMessage(fiscal));
        const parsed = parseBudget(req.body || {}, fiscal);
        if ("error" in parsed)
            return fail(400, parsed.error);
        await row.update({ amount: parsed.amount, is_monthly: parsed.isMonthly, description: parsed.description, updatedAt: new Date() }, { transaction: t });
        await budgetMonth_1.default.destroy({ where: { budget_id: row._uuid }, transaction: t });
        if (parsed.months.length) {
            await budgetMonth_1.default.bulkCreate(parsed.months.map((m) => ({ ...m, budget_id: row._uuid })), { transaction: t });
        }
        await t.commit();
        res.status(200).json({ message: "Successfully updated budget", data: row });
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error updating budget");
    }
};
exports.updateBudget = updateBudget;
/** DELETE /budget/:id — ລາຍຈ່າຍບໍ່ກ່ຽວ (ງົບບໍ່ມີໃຜອ້າງອີງ); ປີທີ່ປິດບັນຊີແລ້ວລຶບບໍ່ໄດ້ */
const deleteBudget = async (req, res) => {
    const t = await budget_1.default.sequelize.transaction();
    try {
        const row = await budget_1.default.findByPk((0, bansiHelpers_1.decodeId)(req), { transaction: t });
        const fiscal = row && (await fiscalById(row.fiscal_id));
        if (!row || (fiscal && Number(fiscal.status) === CLOSED)) {
            await t.rollback();
            res.status(row ? 400 : 404).json({ message: row ? closedMessage(fiscal) : "ບໍ່ພົບງົບປະມານ" });
            return;
        }
        await budgetMonth_1.default.destroy({ where: { budget_id: row._uuid }, transaction: t });
        await row.destroy({ transaction: t });
        await t.commit();
        res.status(200).json({ message: "Successfully deleted budget" });
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting budget");
    }
};
exports.deleteBudget = deleteBudget;
/**
 * POST /budget/expenses { fiscal_id, category_id, sub_category_id?, payroll_only? } — ລາຍຈ່າຍຂອງປະເພດ (ຫຼື ປະເພດຍ່ອຍ)
 * ໃນປີ (ໃໝ່ສຸດກ່ອນ) ພ້ອມຍອດ LAK; payroll_only = ສະເພາະເງິນເດືອນ (ແຖວ "ເງິນເດືອນທີ່ບໍ່ມີງົບ" ຂອງປະເພດທີ່ແຍກຕາມປະເພດຍ່ອຍ)
 */
const getBudgetExpenses = async (req, res) => {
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
            payrollOnly ? Promise.resolve([]) : expensesIn(fiscal, { categoryId, subId }),
            lakConverter(),
            // ເງິນເດືອນບໍ່ມີປະເພດຍ່ອຍ — ນັບສະເພາະງົບທັງປະເພດ
            subId ? Promise.resolve({ categoryId: null, rows: [] }) : payrollsIn(fiscal, categoryId),
        ]);
        const salaries = payroll.rows.map((r) => ({
            _uuid: `payroll-${r._uuid}`,
            number: r.number,
            expense_date: r.pay_date,
            expense_title: r.description ?? `ເງິນເດືອນ ${r.period}`,
            payee_name: null,
            account_name: null,
            currency: { name: glCore_1.BASE_CURRENCY },
            balance_expense: payrollCost(r),
            amount_lak: payrollCost(r),
        }));
        const expenses = rows.map((row) => {
            const r = row.get({ plain: true });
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
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budget expenses");
    }
};
exports.getBudgetExpenses = getBudgetExpenses;
/**
 * ງົບຂອງປະເພດຍ່ອຍ (ຖ້າຕັ້ງແຍກ) ຫຼື ງົບທັງປະເພດ ໃນປີການເງິນທີ່ມີ date: ໃຊ້ແລ້ວ, ຈອງໄວ້ (ໃບສະເໜີງົບ) ແລະ ເຫຼືອຫຼັງໃຊ້ amount ນີ້ (LAK).
 * ໃຊ້ໃນຟອມລາຍຈ່າຍ (POST /budget/check) ແລະ ຕອນປະທານພິຈາລະນາໃບສະເໜີງົບ. ບໍ່ມີງົບ = has_budget false
 */
const budgetStateOf = async ({ categoryId, subId, date, amount, currencyId, excludeExpenseId, excludeRequestId }) => {
    const fiscal = (await fiscalYear_1.default.findOne({
        where: { start_date: { [sequelize_1.Op.lte]: date }, end_date: { [sequelize_1.Op.gte]: date } },
        raw: true,
    }));
    const budgets = fiscal
        ? await budget_1.default.findAll({
            where: { fiscal_id: fiscal._uuid, category_id: categoryId },
            include: [{ model: budgetMonth_1.default, as: "months" }, subInclude],
        })
        : [];
    // ງົບຂອງປະເພດຍ່ອຍນີ້ກ່ອນ, ບໍ່ມີ → ງົບທັງປະເພດ
    const budget = budgets.find((b) => subId && Number(b.sub_category_id) === subId) ?? budgets.find((b) => !b.sub_category_id) ?? null;
    if (!fiscal || !budget)
        return { has_budget: false, fiscal_code: fiscal?.fiscal_code ?? null };
    const budgetSub = Number(budget.sub_category_id) || undefined;
    const [rows, convert, payroll] = await Promise.all([
        expensesIn(fiscal, { categoryId, subId: budgetSub, excludeId: excludeExpenseId }),
        lakConverter(),
        budgetSub ? Promise.resolve({ categoryId: null, rows: [] }) : payrollsIn(fiscal, categoryId),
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
        has_budget: true,
        budget_id: plain._uuid,
        /** ງົບນີ້ເປັນຂອງປະເພດຍ່ອຍ (ຊື່) — null = ງົບທັງປະເພດ */
        sub_name: (plain.sub?.name ?? null),
        fiscal_code: fiscal.fiscal_code,
        period,
        budget: total,
        used: spend.total,
        /** ໃບສະເໜີງົບອື່ນທີ່ອະນຸມັດແລ້ວ ຍັງບໍ່ທັນເປັນລາຍຈ່າຍ */
        reserved: reserved.total,
        amount_lak: amountLak,
        after: (0, glCore_1.round2)(total - spend.total - reserved.total - adding),
        month: Number(plain.is_monthly) === 1
            ? { budget: monthBudget, used: monthUsed, reserved: monthReserved, after: (0, glCore_1.round2)(monthBudget - monthUsed - monthReserved - adding) }
            : null,
        missing_rate: missingRate,
    };
};
exports.budgetStateOf = budgetStateOf;
/**
 * POST /budget/check { category_id, sub_category_id?, expense_date?, acount_id_fk?, amount?, exclude_id?, budget_request_id? } —
 * ສຳລັບຟອມລາຍຈ່າຍ (budgetStateOf): amount ເປັນສະກຸນຂອງບັນຊີທີ່ຈ່າຍ → ແປງເປັນ LAK. exclude_id = ລາຍຈ່າຍທີ່ກຳລັງແກ້ໄຂ,
 * budget_request_id = ໃບສະເໜີງົບທີ່ກຳລັງຈ່າຍ (ຍອດຈອງຂອງມັນເອງບໍ່ນັບ)
 */
const checkBudget = async (req, res) => {
    try {
        const body = req.body || {};
        const categoryId = Number(body.category_id);
        if (!Number.isInteger(categoryId) || categoryId <= 0) {
            res.status(400).json({ message: "ກະລຸນາເລືອກປະເພດລາຍຈ່າຍ" });
            return;
        }
        const accountId = Number(body.acount_id_fk);
        const account = accountId > 0
            ? await treasuryAcount_1.default.findByPk(accountId, { include: [{ model: typeTreasury_1.default, as: "treasury", attributes: ["currencyId"] }] })
            : null;
        const data = await (0, exports.budgetStateOf)({
            categoryId,
            subId: Number(body.sub_category_id) || null,
            date: (0, bansiHelpers_1.toDateOnly)(body.expense_date) ?? (0, journalHelpers_1.todayLao)(),
            amount: Number(body.amount) || 0,
            currencyId: account?.treasury?.currencyId,
            excludeExpenseId: Number(body.exclude_id) || undefined,
            excludeRequestId: Number(body.budget_request_id) || null,
        });
        res.status(200).json({ data });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error checking budget");
    }
};
exports.checkBudget = checkBudget;
