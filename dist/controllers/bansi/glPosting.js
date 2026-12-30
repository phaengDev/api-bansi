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
exports.rebuildFromDocuments = exports.postAccountOpening = exports.accountOpeningId = exports.postBudgetSettle = exports.postBudgetPay = exports.postAdvanceRepayment = exports.postAdvance = exports.postPayroll = exports.PAYROLL_BOOKED_SQL = exports.payrollCycleEnd = exports.postTransfer = exports.postExpense = exports.postIncome = exports.treasurySide = void 0;
const sequelize_1 = require("sequelize");
const moment_1 = __importDefault(require("moment"));
const incomeModel_1 = __importDefault(require("../../models/incomeModel"));
const expenseModel_1 = __importStar(require("../../models/expenseModel"));
const transferMoney_1 = __importDefault(require("../../models/transferMoney"));
const payroll_1 = __importDefault(require("../../models/payroll"));
const salaryAdvance_1 = __importDefault(require("../../models/salaryAdvance"));
const salaryAdvanceRepayment_1 = __importStar(require("../../models/salaryAdvanceRepayment"));
const budgetRequest_1 = require("../../models/budgetRequest");
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const journalEntry_1 = __importDefault(require("../../models/journalEntry"));
const journalLine_1 = __importDefault(require("../../models/journalLine"));
const journalHelpers_1 = require("./journalHelpers");
const currencies_1 = require("../../queries/currencies");
const glCore_1 = require("./glCore");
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
const treasurySide = async (treasuryId, date, t) => {
    const account = await treasuryAcount_1.default.findByPk(treasuryId, {
        include: [{ model: typeTreasury_1.default, as: "treasury", attributes: ["_uuid", "currencyId"] }],
        transaction: t,
    });
    if (!account)
        throw new glCore_1.GlError(`ບໍ່ພົບບັນຊີເງິນຄັງ #${treasuryId}`);
    const currencyId = account.treasury?.currencyId ?? null;
    return {
        accountId: await (0, glCore_1.treasuryAccountId)(account._uuid, await (0, journalHelpers_1.isCashAccount)(account, t), t),
        currencyId,
        rate: await (0, glCore_1.rateOf)(currencyId, date, t),
        name: account.acountName,
    };
};
exports.treasurySide = treasurySide;
/** ວັນທີທຸລະກິດ (ລາວ) ຂອງ createdAt — ເອກະສານທີ່ບໍ່ມີຖັນວັນທີ (ໂອນເງິນ) ຫຼື ແຖວເກົ່າ */
const laoDateOf = (value) => (0, moment_1.default)(value).utcOffset(journalHelpers_1.BUSINESS_OFFSET).format("YYYY-MM-DD");
/** ບັນຊີລາຍຮັບ / ລາຍຈ່າຍຂອງເອກະສານ ຕາມລາຍການຍ່ອຍທີ່ເລືອກ (ລາຍການຍ່ອຍ → ປະເພດ → ບັນຊີເລີ່ມຕົ້ນ) */
const entryAccountId = async (subId, kind, t) => (0, glCore_1.subCategoryAccountId)(Number(subId) || null, await (0, journalHelpers_1.categoryIdOfSub)(subId, t), kind, t);
const postIncome = async (row, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const date = row.income_date || laoDateOf(row.createdAt);
    const cash = await (0, exports.treasurySide)(Number(row.acount_id_fk), date, t);
    const total = (0, glCore_1.round2)(Number(row.balance_income));
    const tax = (0, glCore_1.round2)(Number(row.tax) || 0);
    const common = { currencyId: cash.currencyId, rate: cash.rate };
    const lines = [
        { ...common, accountId: cash.accountId, side: glCore_1.DEBIT, amount: total, treasuryAccountId: Number(row.acount_id_fk) },
        { ...common, accountId: await entryAccountId(row.sub_category_id, 1, t), side: glCore_1.CREDIT, amount: (0, glCore_1.round2)(total - tax) },
    ];
    if (tax)
        lines.push({ ...common, accountId: await (0, glCore_1.roleAccountId)("VAT_OUTPUT", t), side: glCore_1.CREDIT, amount: tax });
    return (0, glCore_1.postSource)({
        date, sourceType: "INCOME", sourceId: row._uuid, reference: row.number, description: row.incom_title, lines, actorId,
    }, t);
};
exports.postIncome = postIncome;
const postExpense = async (row, t, actorId) => {
    // ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນ / ການນຳສົ່ງອາກອນ — ເອກະສານນັ້ນລົງບັນຊີແລ້ວ
    if ((0, expenseModel_1.isLinkedExpense)(row) || !(await (0, glCore_1.glReady)(t)))
        return null;
    const date = row.expense_date || laoDateOf(row.createdAt);
    const cash = await (0, exports.treasurySide)(Number(row.acount_id_fk), date, t);
    const total = (0, glCore_1.round2)(Number(row.balance_expense));
    const tax = (0, glCore_1.round2)(Number(row.tax) || 0);
    const common = { currencyId: cash.currencyId, rate: cash.rate };
    const lines = [
        { ...common, accountId: await entryAccountId(row.sub_category_id, 2, t), side: glCore_1.DEBIT, amount: (0, glCore_1.round2)(total - tax) },
    ];
    if (tax)
        lines.push({ ...common, accountId: await (0, glCore_1.roleAccountId)("VAT_INPUT", t), side: glCore_1.DEBIT, amount: tax });
    lines.push({ ...common,
        accountId: cash.accountId,
        side: glCore_1.CREDIT,
        amount: total,
        treasuryAccountId: Number(row.acount_id_fk) });
    return (0, glCore_1.postSource)({
        date,
        sourceType: "EXPENSE",
        sourceId: row._uuid,
        reference: row.number,
        description: row.expense_title,
        lines,
        actorId,
    }, t);
};
exports.postExpense = postExpense;
const postTransfer = async (row, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const date = laoDateOf(row.createdAt);
    const amount = (0, glCore_1.round2)(Number(row.balance_transfer));
    const from = await (0, exports.treasurySide)(Number(row.account_outid), date, t);
    const to = await (0, exports.treasurySide)(Number(row.account_inid), date, t);
    return (0, glCore_1.postSource)({
        date,
        sourceType: "TRANSFER",
        sourceId: row._uuid,
        description: row.description || `ໂອນເງິນ ${from.name} → ${to.name}`,
        lines: [
            { accountId: to.accountId,
                side: glCore_1.DEBIT,
                amount,
                currencyId: to.currencyId,
                rate: to.rate,
                treasuryAccountId: Number(row.account_inid) },
            { accountId: from.accountId,
                side: glCore_1.CREDIT,
                amount,
                currencyId: from.currencyId,
                rate: from.rate,
                treasuryAccountId: Number(row.account_outid) },
        ],
        actorId,
    }, t);
};
exports.postTransfer = postTransfer;
/** ວັນສິ້ນຮອບຂອງໃບເງິນເດືອນ (end_date — ວັນຕັດຮອບ: hr/payCycle; ໃບເກົ່າທີ່ບໍ່ມີ = ທ້າຍເດືອນ) */
const payrollCycleEnd = (row) => row.end_date ? String(row.end_date) : (0, moment_1.default)(`${row.period}-01`).endOf("month").format("YYYY-MM-DD");
exports.payrollCycleEnd = payrollCycleEnd;
/**
 * ວັນທີທີ່ລາຍຈ່າຍເງິນເດືອນ (ແລະ ໜີ້ ປກສ / ອາກອນ) ຂຶ້ນໃນສະໝຸດບັນຊີ: ຈ່າຍໃນເດືອນດຽວກັບວັນສິ້ນຮອບ (ຫຼື ກ່ອນ) = ວັນທີຈ່າຍ,
 * ຈ່າຍໃນເດືອນຫຼັງ = ວັນສິ້ນຮອບ (ລົງຄ້າງຈ່າຍ). SQL ຂອງເງື່ອນໄຂດຽວກັນ — ໃຊ້ນັບຍອດຂອງງວດ (ເຊັ່ນ ແຍກ ປກສ ໃນ taxPaymentController)
 */
const CYCLE_END_SQL = "COALESCE(end_date, LAST_DAY(CONCAT(period, '-01')))";
exports.PAYROLL_BOOKED_SQL = `(CASE WHEN DATE_FORMAT(pay_date, '%Y-%m') > DATE_FORMAT(${CYCLE_END_SQL}, '%Y-%m') THEN ${CYCLE_END_SQL} ELSE pay_date END)`;
/** ບົດບາດທີ່ອາດຍັງບໍ່ຜູກ — null ແທນ throw */
const roleOrNull = async (role, t) => {
    try {
        return await (0, glCore_1.roleAccountId)(role, t);
    }
    catch {
        return null;
    }
};
/**
 * ແຖວ FX ທີ່ເຮັດໃຫ້ໜີ້ = ມີ ເປັນກີບ (ຄືກັບ glCore.buildLines ແປງແຕ່ລະແຖວ): ເສດປັດຂອງອາກອນ / ປກສ ທີ່ຄິດເປັນກີບແລ້ວແປງເປັນສະກຸນເງິນເດືອນ
 * ແລະ ສ່ວນຕ່າງອັດຕາລະຫວ່າງວັນລົງລາຍຈ່າຍ (ອັດຕາຂອງໃບ) ກັບວັນທີຈ່າຍ (ອັດຕາຂອງບັນຊີເງິນ) → ກຳໄລ / ຂາດທຶນອັດຕາແລກປ່ຽນ
 */
const fxBalanced = async (lines, t, what = "ເງິນເດືອນ") => {
    const live = lines.filter((l) => (0, glCore_1.round2)(l.amount) !== 0);
    // ໜີ້ − ມີ ເປັນກີບ; ຍອດຕິດລົບ = ສະຫຼັບຝັ່ງ (ຄືກັບ buildLines)
    const diff = (0, glCore_1.round2)(live.reduce((n, l) => {
        const base = (0, glCore_1.round2)((0, glCore_1.round2)(Math.abs(l.amount)) * (Number(l.rate) > 0 ? Number(l.rate) : 1));
        return n + ((l.side === glCore_1.DEBIT) === (l.amount > 0) ? base : -base);
    }, 0));
    if (!diff)
        return live;
    return [
        ...live,
        diff > 0
            ? { accountId: await (0, glCore_1.roleAccountId)("FX_GAIN", t), side: glCore_1.CREDIT, amount: diff, description: `ສ່ວນຕ່າງອັດຕາແລກປ່ຽນ — ${what}` }
            : { accountId: await (0, glCore_1.roleAccountId)("FX_LOSS", t), side: glCore_1.DEBIT, amount: -diff, description: `ສ່ວນຕ່າງອັດຕາແລກປ່ຽນ — ${what}` },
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
const postPayroll = async (row, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const date = String(row.pay_date);
    const cash = await (0, exports.treasurySide)(Number(row.account_id), date, t);
    const value = (field) => (0, glCore_1.round2)(Number(row[field]) || 0);
    const foreign = Number(row.currency_id) > 0;
    const payRate = Number(row.fx_rate);
    if (foreign && !(payRate > 0))
        throw new glCore_1.GlError(`ໃບເງິນເດືອນ ${row.number ?? ""} ບໍ່ມີອັດຕາແລກປ່ຽນ`.trim());
    /** ແຖວເປັນສະກຸນຂອງໃບ (ໃບກີບ = ແຖວກີບທຳມະດາ) */
    const inPay = foreign ? { currencyId: Number(row.currency_id), rate: payRate } : {};
    // ປກສ / ອາກອນ ເປັນກີບ — ໃບກີບ = ຍອດຂອງໃບ (ໃບເກົ່າບໍ່ມີ *_lak)
    const kip = (field) => (foreign ? value(`${field}_lak`) : value(field));
    const employer = kip("total_sso_employer");
    const net = value("total_net");
    const debits = [];
    const credits = [];
    const add = async (list, role, side, amount, extra = {}) => {
        if (amount)
            list.push({ accountId: await (0, glCore_1.roleAccountId)(role, t), side, amount, ...extra });
    };
    await add(debits, "SALARY_EXPENSE", glCore_1.DEBIT, value("total_gross"), inPay);
    await add(debits, "SSO_EXPENSE", glCore_1.DEBIT, employer);
    await add(credits, "SSO_PAYABLE", glCore_1.CREDIT, (0, glCore_1.round2)(kip("total_sso_employee") + employer));
    await add(credits, "PIT_PAYABLE", glCore_1.CREDIT, kip("total_tax"));
    await add(credits, "PAYROLL_DEDUCTION", glCore_1.CREDIT, value("total_other_deduction"), inPay);
    await add(credits, "EMPLOYEE_ADVANCE", glCore_1.CREDIT, value("total_advance_deduction"), inPay);
    const cashLine = {
        accountId: cash.accountId, side: glCore_1.CREDIT, amount: net, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id),
    };
    const balanced = (lines) => (foreign ? fxBalanced(lines, t) : Promise.resolve(lines));
    const periodEnd = (0, exports.payrollCycleEnd)(row);
    const laterMonth = date.slice(0, 7) > periodEnd.slice(0, 7);
    const payable = laterMonth && net > 0 && !(await (0, glCore_1.periodLockReason)(periodEnd, t)) ? await roleOrNull("SALARY_PAYABLE", t) : null;
    if (!payable) {
        return (0, glCore_1.postSource)({
            date, sourceType: "PAYROLL", sourceId: row._uuid, reference: row.number, description: row.description,
            lines: await balanced([...debits, cashLine, ...credits]), actorId,
        }, t);
    }
    await (0, glCore_1.postSource)({
        date: periodEnd, sourceType: "PAYROLL_ACCRUAL", sourceId: row._uuid, reference: row.number,
        description: `ເງິນເດືອນຄ້າງຈ່າຍ ${(0, moment_1.default)(periodEnd).format("MM/YYYY")}`,
        lines: await balanced([...debits, { accountId: payable, side: glCore_1.CREDIT, amount: net, ...inPay }, ...credits]), actorId,
    }, t);
    return (0, glCore_1.postSource)({
        date, sourceType: "PAYROLL", sourceId: row._uuid, reference: row.number, description: row.description,
        lines: await balanced([{ accountId: payable, side: glCore_1.DEBIT, amount: net, ...inPay }, cashLine]), actorId,
    }, t);
};
exports.postPayroll = postPayroll;
/**
 * ແຖວ "ເງິນເບີກລ່ວງໜ້າ" ເມື່ອບັນຊີເງິນເປັນສະກຸນຕ່າງປະເທດ = ສະກຸນ ແລະ ອັດຕາດຽວກັບແຖວເງິນ (ບັນຊີເງິນຕ້ອງເປັນສະກຸນຂອງໃບເບີກ —
 * advanceController.cashAccountOf); ບັນຊີກີບ = ແຖວກີບທຳມະດາຄືເກົ່າ
 */
const advanceSide = async (cash) => cash.currencyId && !(await (0, currencies_1.isBaseCurrencyId)(cash.currencyId)) ? { currencyId: cash.currencyId, rate: cash.rate } : {};
/** ຈ່າຍເງິນເບີກລ່ວງໜ້າໃຫ້ພະນັກງານ (ບັນຊີເງິນສະກຸນດຽວກັບໃບເບີກ — ສະກຸນເງິນເດືອນຂອງບໍລິສັດ) */
const postAdvance = async (row, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const date = row.pay_date;
    const amount = (0, glCore_1.round2)(Number(row.amount) || 0);
    const cash = await (0, exports.treasurySide)(Number(row.account_id), date, t);
    return (0, glCore_1.postSource)({
        date, sourceType: "ADVANCE", sourceId: row._uuid, reference: row.number, description: row.reason,
        lines: [
            { accountId: await (0, glCore_1.roleAccountId)("EMPLOYEE_ADVANCE", t), side: glCore_1.DEBIT, amount, ...(await advanceSide(cash)) },
            { accountId: cash.accountId, side: glCore_1.CREDIT, amount, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id) },
        ],
        actorId,
    }, t);
};
exports.postAdvance = postAdvance;
/** ຮັບຄືນເງິນເບີກລ່ວງໜ້າເປັນເງິນສົດ / ໂອນ — row = ແຖວ tbl_salary_advance_repayment (kind 2) */
const postAdvanceRepayment = async (row, reference, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const date = row.repay_date;
    const amount = (0, glCore_1.round2)(Number(row.amount) || 0);
    const cash = await (0, exports.treasurySide)(Number(row.account_id), date, t);
    return (0, glCore_1.postSource)({
        date, sourceType: "ADVANCE_REPAY", sourceId: row._uuid, reference, description: row.note,
        lines: [
            { accountId: cash.accountId, side: glCore_1.DEBIT, amount, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id) },
            { accountId: await (0, glCore_1.roleAccountId)("EMPLOYEE_ADVANCE", t), side: glCore_1.CREDIT, amount, ...(await advanceSide(cash)) },
        ],
        actorId,
    }, t);
};
exports.postAdvanceRepayment = postAdvanceRepayment;
/** ມອບເງິນຕາມໃບສະເໜີງົບໃຫ້ຜູ້ສະເໜີ — ຍັງບໍ່ແມ່ນລາຍຈ່າຍ ຈົນກວ່າຈະສະຫຼຸບ */
const postBudgetPay = async (row, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const amount = (0, glCore_1.round2)(Number(row.paid_amount) || 0);
    const cash = await (0, exports.treasurySide)(Number(row.account_id), row.pay_date, t);
    return (0, glCore_1.postSource)({
        date: row.pay_date, sourceType: "BUDGET_PAY", sourceId: row._uuid, reference: row.number, description: row.title,
        lines: [
            { accountId: await (0, glCore_1.roleAccountId)("EMPLOYEE_ADVANCE", t), side: glCore_1.DEBIT, amount, ...(await advanceSide(cash)) },
            { accountId: cash.accountId, side: glCore_1.CREDIT, amount, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: Number(row.account_id) },
        ],
        actorId,
    }, t);
};
exports.postBudgetPay = postBudgetPay;
/**
 * ບັນຊີຢືນຢັນການສະຫຼຸບງົບ: ລາຍຈ່າຍ = ໃຊ້ຈິງ, ເງິນເຫຼືອເຂົ້າ / ຈ່າຍເພີ່ມອອກ confirm_account_id, ລ້າງເງິນລ່ວງໜ້າດ້ວຍອັດຕາຕອນຈ່າຍ
 * (pay_rate) — ສະກຸນຕ່າງປະເທດ ອັດຕາປ່ຽນລະຫວ່າງນັ້ນ = ກຳໄລ / ຂາດທຶນອັດຕາແລກປ່ຽນ
 */
const postBudgetSettle = async (row, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const date = row.confirm_date;
    const paid = (0, glCore_1.round2)(Number(row.paid_amount) || 0);
    const actual = (0, glCore_1.round2)(Number(row.actual) || 0);
    const treasuryId = Number(row.confirm_account_id || row.account_id);
    const cash = await (0, exports.treasurySide)(treasuryId, date, t);
    const side = await advanceSide(cash);
    const paidSide = "rate" in side && Number(row.pay_rate) > 0 ? { ...side, rate: Number(row.pay_rate) } : side;
    const lines = [];
    if (actual)
        lines.push({ accountId: await entryAccountId(row.sub_category_id, 2, t), side: glCore_1.DEBIT, amount: actual, ...side });
    const back = (0, glCore_1.round2)(paid - actual);
    if (back) {
        lines.push({
            accountId: cash.accountId, side: back > 0 ? glCore_1.DEBIT : glCore_1.CREDIT, amount: Math.abs(back),
            currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: treasuryId,
        });
    }
    lines.push({ accountId: await (0, glCore_1.roleAccountId)("EMPLOYEE_ADVANCE", t), side: glCore_1.CREDIT, amount: paid, ...paidSide });
    return (0, glCore_1.postSource)({
        date, sourceType: "BUDGET_SETTLE", sourceId: row._uuid, reference: row.number, description: `ສະຫຼຸບງົບ — ${row.title}`.slice(0, 255),
        lines: "rate" in side ? await fxBalanced(lines, t, "ສະຫຼຸບງົບ") : lines, actorId,
    }, t);
};
exports.postBudgetSettle = postBudgetSettle;
/** source_id ຂອງໃບຍອດເລີ່ມຕົ້ນຂອງບັນຊີເງິນຄັງ */
const accountOpeningId = (treasuryId) => `TA-${treasuryId}`;
exports.accountOpeningId = accountOpeningId;
/**
 * ຍອດເລີ່ມຕົ້ນຂອງບັນຊີເງິນຄັງ (ສະກຸນຂອງບັນຊີ) — ໜີ້ ເງິນສົດ/ທະນາຄານ / ມີ ທຶນຍອດຍົກມາ (ຕິດລົບ = ສະຫຼັບຝັ່ງ).
 * ລົງໃໝ່ທັງໃບທຸກເທື່ອ (postSource); ຍອດ 0 = ກັບລາຍການໃບເກົ່າ (ຖ້າມີ)
 */
const postAccountOpening = async (treasuryId, amount, date, t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return null;
    const value = (0, glCore_1.round2)(amount);
    if (!value)
        return (0, glCore_1.reverseSource)("OPENING", (0, exports.accountOpeningId)(treasuryId), t, actorId);
    const cash = await (0, exports.treasurySide)(treasuryId, date, t);
    return (0, glCore_1.postSource)({
        date,
        sourceType: "OPENING",
        sourceId: (0, exports.accountOpeningId)(treasuryId),
        description: `ຍອດເລີ່ມຕົ້ນ — ${cash.name}`,
        lines: [
            { accountId: cash.accountId, side: glCore_1.DEBIT, amount: value, currencyId: cash.currencyId, rate: cash.rate, treasuryAccountId: treasuryId },
            { accountId: await (0, glCore_1.roleAccountId)("OPENING_EQUITY", t), side: glCore_1.CREDIT, amount: (0, glCore_1.round2)(value * cash.rate) },
        ],
        actorId,
    }, t);
};
exports.postAccountOpening = postAccountOpening;
/**
 * ກະທົບຍອດບັນຊີເງິນຄັງກັບສະໝຸດບັນຊີ: ຍອດເລີ່ມຕົ້ນ = ຍອດປັດຈຸບັນ (ໃຊ້ໄດ້ + ຄ້າງ) − ທຸກແຖວທີ່ລົງແລ້ວຂອງບັນຊີນີ້
 * (ບໍ່ນັບໃບຍອດເລີ່ມຕົ້ນເອງ) — ຫຼັງລົງເອກະສານຄົບ ຍອດເງິນສົດ/ທະນາຄານໃນບັນຊີ = ຍອດໃນບັນຊີເງິນຄັງພໍດີ.
 * ວັນທີ = ວັນເປີດບັນຊີ; ປີນັ້ນປິດແລ້ວ = ມື້ນີ້
 */
const reconcileAccountOpening = async (account, t, actorId) => {
    const ownOpening = await (0, glCore_1.activeEntryOf)("OPENING", (0, exports.accountOpeningId)(account._uuid), t);
    const lines = await journalLine_1.default.findAll({
        where: { treasury_account_id: account._uuid },
        attributes: ["entry_id", "amount_currency"],
        transaction: t,
    });
    const posted = lines
        .filter((l) => !ownOpening || Number(l.entry_id) !== Number(ownOpening._uuid))
        .reduce((n, l) => n + Number(l.amount_currency), 0);
    const current = (Number(account.balance_treasury) || 0) + (Number(account.balance_unable) || 0);
    const opening = (0, glCore_1.round2)(current - posted);
    if (!opening && !ownOpening)
        return false;
    const created = account.createdAt ? laoDateOf(account.createdAt) : (0, moment_1.default)().utcOffset(journalHelpers_1.BUSINESS_OFFSET).format("YYYY-MM-DD");
    const today = (0, moment_1.default)().utcOffset(journalHelpers_1.BUSINESS_OFFSET).format("YYYY-MM-DD");
    const date = ownOpening?.entry_date ?? (created > today ? today : created);
    try {
        await (0, exports.postAccountOpening)(account._uuid, opening, date, t, actorId);
    }
    catch (error) {
        // ປີຂອງວັນເປີດບັນຊີປິດແລ້ວ → ລົງເປັນມື້ນີ້ແທນ (ຍອດປັດຈຸບັນຍັງຖືກ)
        if (!(error instanceof glCore_1.GlError) || ownOpening)
            throw error;
        await (0, exports.postAccountOpening)(account._uuid, opening, today, t, actorId);
    }
    return true;
};
/**
 * ລົງບັນຊີຍ້ອນຫຼັງໃຫ້ເອກະສານທີ່ມີກ່ອນເປີດລະບົບ (ສະເພາະທີ່ໃຊ້ງານ ແລະ ຍັງບໍ່ມີໃບ) — ແຕ່ລະເອກະສານຄົນລະ transaction:
 * ອັນທີ່ລົ້ມເຫຼວ (ເຊັ່ນ ປີປິດແລ້ວ, ບໍ່ມີອັດຕາ) ບໍ່ກະທົບອັນອື່ນ ແລະ ລາຍງານກັບ
 */
const rebuildFromDocuments = async (actorId) => {
    const sequelize = journalEntry_1.default.sequelize;
    if (!(await (0, glCore_1.glReady)()))
        throw new glCore_1.GlError("ຍັງບໍ່ໄດ້ສ້າງຕາຕະລາງບັນຊີຄູ່ — ແລ່ນ sql/create_gl_accounting.sql ກ່ອນ");
    const result = { posted: 0, skipped: 0, failed: [] };
    const run = async (sourceType, id, label, post) => {
        const t = await sequelize.transaction();
        try {
            if (await (0, glCore_1.activeEntryOf)(sourceType, id, t)) {
                await t.rollback();
                result.skipped++;
                return;
            }
            await post(t);
            await t.commit();
            result.posted++;
        }
        catch (error) {
            await t.rollback();
            result.failed.push({ source: label, message: error?.message ?? String(error) });
        }
    };
    const incomes = await incomeModel_1.default.findAll({ where: { status: ACTIVE }, order: [["_uuid", "ASC"]] });
    for (const row of incomes)
        await run("INCOME", row._uuid, row.number ?? `INCOME #${row._uuid}`, (t) => (0, exports.postIncome)(row, t, actorId));
    const expenses = await expenseModel_1.default.findAll({ where: { status: ACTIVE, ...expenseModel_1.NOT_LINKED }, order: [["_uuid", "ASC"]] });
    for (const row of expenses)
        await run("EXPENSE", row._uuid, row.number ?? `EXPENSE #${row._uuid}`, (t) => (0, exports.postExpense)(row, t, actorId));
    const transfers = await transferMoney_1.default.findAll({ where: { status: ACTIVE }, order: [["_uuid", "ASC"]] });
    for (const row of transfers)
        await run("TRANSFER", row._uuid, `TRANSFER #${row._uuid}`, (t) => (0, exports.postTransfer)(row, t, actorId));
    // ຈ່າຍໂດຍ HR ຕອນຍັງບໍ່ມີໂມດູນບັນຊີ (ບໍ່ມີ account_id) = ບໍ່ຢູ່ໃນສະໝຸດບັນຊີ
    const fromAccount = { account_id: { [sequelize_1.Op.ne]: null } };
    const payrolls = await payroll_1.default.findAll({ where: { status: 2, ...fromAccount }, order: [["_uuid", "ASC"]] });
    for (const row of payrolls)
        await run("PAYROLL", row._uuid, row.number ?? `PAYROLL #${row._uuid}`, (t) => (0, exports.postPayroll)(row, t, actorId));
    // status 3 ກຳລັງຫັກຄືນ, 4 ຄືນຄົບແລ້ວ = ຈ່າຍເງິນແລ້ວ
    const advances = await salaryAdvance_1.default.findAll({ where: { status: [3, 4], ...fromAccount }, order: [["_uuid", "ASC"]] });
    for (const row of advances)
        await run("ADVANCE", row._uuid, row.number ?? `ADVANCE #${row._uuid}`, (t) => (0, exports.postAdvance)(row, t, actorId));
    // ສະເພາະທີ່ບັນຊີຢືນຢັນແລ້ວ — ລໍຖ້າຢືນຢັນ = ເງິນຍັງບໍ່ເຂົ້າ
    const repayments = await salaryAdvanceRepayment_1.default.findAll({ where: { kind: 2, status: salaryAdvanceRepayment_1.REPAY_CONFIRMED, ...fromAccount }, order: [["_uuid", "ASC"]] });
    for (const row of repayments)
        await run("ADVANCE_REPAY", row._uuid, `ADVANCE_REPAY #${row._uuid}`, (t) => (0, exports.postAdvanceRepayment)(row, null, t, actorId));
    // ໃບສະເໜີງົບທີ່ມອບເງິນໃຫ້ຜູ້ສະເໜີ (ຈ່າຍໃຫ້ຮ້ານ = ລາຍຈ່າຍທຳມະດາ ລົງແລ້ວຂ້າງເທິງ)
    const budgets = await budgetRequest_1.BudgetRequest.findAll({
        where: { pay_mode: budgetRequest_1.PAY_TO_REQUESTER, status: [budgetRequest_1.BR_PAID, budgetRequest_1.BR_SETTLING, budgetRequest_1.BR_OVER, budgetRequest_1.BR_DONE], ...fromAccount }, order: [["_uuid", "ASC"]],
    });
    for (const row of budgets) {
        await run("BUDGET_PAY", row._uuid, row.number ?? `BUDGET_PAY #${row._uuid}`, (t) => (0, exports.postBudgetPay)(row, t, actorId));
        if (Number(row.status) === budgetRequest_1.BR_DONE)
            await run("BUDGET_SETTLE", row._uuid, row.number ?? `BUDGET_SETTLE #${row._uuid}`, (t) => (0, exports.postBudgetSettle)(row, t, actorId));
    }
    // ສຸດທ້າຍ: ຍອດເລີ່ມຕົ້ນຂອງແຕ່ລະບັນຊີເງິນຄັງ ໃຫ້ຍອດໃນສະໝຸດບັນຊີກົງກັບຍອດປັດຈຸບັນ (ຄິດໃໝ່ທຸກເທື່ອ)
    const accounts = await treasuryAcount_1.default.findAll({ order: [["_uuid", "ASC"]] });
    for (const account of accounts) {
        const t = await sequelize.transaction();
        try {
            const changed = await reconcileAccountOpening(account, t, actorId);
            await t.commit();
            if (changed)
                result.posted++;
        }
        catch (error) {
            await t.rollback();
            result.failed.push({ source: account.acountName ?? `ACCOUNT #${account._uuid}`, message: error?.message ?? String(error) });
        }
    }
    return result;
};
exports.rebuildFromDocuments = rebuildFromDocuments;
