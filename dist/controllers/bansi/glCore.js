"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.reverseSource = exports.reverseEntry = exports.postSource = exports.activeEntryOf = exports.postEntry = exports.treasuryAccountId = exports.subCategoryAccountId = exports.categoryAccountId = exports.roleAccountId = exports.assertOpenPeriod = exports.periodLockReason = exports.lockDateOf = exports.closedFiscalOf = exports.rateOf = exports.isBaseCurrency = exports.glReady = exports.tablesReady = exports.round2 = exports.replyGlError = exports.GlError = exports.ROLES = exports.TYPES_BY_GROUP = exports.MIXED_CLASS = exports.CLASS_GROUP = exports.GROUP_NAME = exports.GROUP_SIDE = exports.BASE_CURRENCY = exports.CREDIT = exports.DEBIT = void 0;
const sequelize_1 = require("sequelize");
const moment_1 = __importDefault(require("moment"));
const database_1 = __importDefault(require("../../config/database"));
const chartAccount_1 = __importDefault(require("../../models/chartAccount"));
const glMapping_1 = __importDefault(require("../../models/glMapping"));
const journalEntry_1 = __importDefault(require("../../models/journalEntry"));
const journalLine_1 = __importDefault(require("../../models/journalLine"));
const fiscalYear_1 = __importDefault(require("../../models/fiscalYear"));
const accountSetting_1 = __importDefault(require("../../models/accountSetting"));
const exchangeRate_1 = __importDefault(require("../../models/exchangeRate"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const docNumberingController_1 = require("./docNumberingController");
const tenant_1 = require("../../utils/tenant");
const money_1 = require("../../utils/money");
Object.defineProperty(exports, "round2", { enumerable: true, get: function () { return money_1.round2; } });
const currencies_1 = require("../../queries/currencies");
/**
 * ແກນຂອງລະບົບບັນຊີຄູ່ (double-entry): ຜັງບັນຊີ (ກຸ່ມ 5 ປະເພດ ເກັບແຍກຈາກລະຫັດ), ການຜູກບັນຊີ, ອັດຕາແລກປ່ຽນ, ການລັອກງວດ
 * ແລະ ການລົງ/ກັບລາຍການໃບບັນທຶກ. ຍອດ debit/credit ເປັນສະກຸນຫຼັກ (LAK) ທຸກແຖວ.
 * ຕາຕະລາງສ້າງດ້ວຍ sql/create_gl_accounting.sql — ຍັງບໍ່ແລ່ນ (glReady() = false) ລາຍຮັບ/ລາຍຈ່າຍ ເຮັດວຽກຄືເກົ່າ
 */
exports.DEBIT = 1;
exports.CREDIT = 2;
exports.BASE_CURRENCY = "LAK";
/** ກຸ່ມ → ຝັ່ງປົກກະຕິ: ຊັບສິນ/ລາຍຈ່າຍ = ໜີ້, ໜີ້ສິນ/ທຶນ/ລາຍຮັບ = ມີ */
exports.GROUP_SIDE = { 1: exports.DEBIT, 2: exports.CREDIT, 3: exports.CREDIT, 4: exports.CREDIT, 5: exports.DEBIT };
exports.GROUP_NAME = { 1: "ຊັບສິນ", 2: "ໜີ້ສິນ", 3: "ທຶນ", 4: "ລາຍຮັບ", 5: "ລາຍຈ່າຍ" };
/**
 * ໝວດໃນປື້ນບັນຊີ (ເລກທຳອິດຂອງລະຫັດ, ຜັງບັນຊີມາດຕະຖານລາວ 7 ໝວດ) → ກຸ່ມ 5 ປະເພດ ທີ່ແນະນຳ.
 * ກຸ່ມເກັບແຍກຢູ່ account_group — ລະຫັດບໍ່ໄດ້ກຳນົດກຸ່ມ (ຜັງເກົ່າ 1000–5000 ຂອງບາງບໍລິສັດ ໃຊ້ເລກທຳອິດ = ກຸ່ມ).
 * ໝວດ 5 (ບັນຊີພົວພັນ, ລໍຖ້າສະສາງ, ໂອນພາຍໃນ) ປົນກຸ່ມກັນ ຈຶ່ງບໍ່ມີໃນນີ້ — ຕ້ອງເລືອກເອງ
 */
exports.CLASS_GROUP = { "1": 1, "2": 1, "3": 3, "4": 2, "6": 5, "7": 4 };
/** ໝວດທີ່ບັນຊີລູກຢູ່ຕ່າງກຸ່ມກັບບັນຊີແມ່ໄດ້ (ໝວດ 5: 50 ຊັບສິນ → 506 ລາຍຈ່າຍ, 51 ໜີ້ສິນ → 511 ຊັບສິນ) */
exports.MIXED_CLASS = "5";
/** ໝວດຍ່ອຍໃນໃບລາຍງານ ທີ່ແຕ່ລະກຸ່ມໃຊ້ໄດ້ */
exports.TYPES_BY_GROUP = {
    1: ["CASH", "RECEIVABLE", "CURRENT_ASSET", "FIXED_ASSET", "NONCURRENT_ASSET"],
    2: ["PAYABLE", "CURRENT_LIABILITY", "NONCURRENT_LIABILITY"],
    3: ["EQUITY"],
    4: ["REVENUE", "OTHER_INCOME"],
    5: ["COST_OF_SALES", "EXPENSE", "OTHER_EXPENSE", "TAX_EXPENSE"],
};
/** ບົດບາດຂອງລະບົບ → ກຸ່ມທີ່ບັນຊີຕ້ອງຢູ່ + ຊື່ສຳລັບຂໍ້ຄວາມ error */
exports.ROLES = {
    DEFAULT_CASH: { groups: [1], label: "ເງິນສົດ (ຄ່າເລີ່ມຕົ້ນ)" },
    DEFAULT_BANK: { groups: [1], label: "ເງິນຝາກທະນາຄານ (ຄ່າເລີ່ມຕົ້ນ)" },
    AR: { groups: [1], label: "ລູກໜີ້ (ຄ່າເລີ່ມຕົ້ນ)" },
    AP: { groups: [2], label: "ເຈົ້າໜີ້ (ຄ່າເລີ່ມຕົ້ນ)" },
    VAT_INPUT: { groups: [1], label: "ອາກອນຂາເຂົ້າ" },
    VAT_OUTPUT: { groups: [2], label: "ອາກອນຂາອອກ" },
    RETAINED_EARNINGS: { groups: [3], label: "ກຳໄລສະສົມ" },
    OPENING_EQUITY: { groups: [3], label: "ທຶນຍອດຍົກມາ" },
    DEFAULT_REVENUE: { groups: [4], label: "ລາຍຮັບ (ຄ່າເລີ່ມຕົ້ນ)" },
    DEFAULT_EXPENSE: { groups: [5], label: "ລາຍຈ່າຍ (ຄ່າເລີ່ມຕົ້ນ)" },
    FX_GAIN: { groups: [4], label: "ກຳໄລອັດຕາແລກປ່ຽນ" },
    FX_LOSS: { groups: [5], label: "ຂາດທຶນອັດຕາແລກປ່ຽນ" },
    // ເງິນເດືອນ (hr/payrollController) — ຜູກໃຫ້ເອງຕອນເປີດ server (glSeed)
    SALARY_EXPENSE: { groups: [5], label: "ລາຍຈ່າຍເງິນເດືອນ" },
    SSO_EXPENSE: { groups: [5], label: "ປະກັນສັງຄົມສ່ວນບໍລິສັດ" },
    SSO_PAYABLE: { groups: [2], label: "ປະກັນສັງຄົມຄ້າງຈ່າຍ" },
    // ຫຼັກຄ້າງຮັບຄ້າງຈ່າຍ: ເງິນເດືອນທີ່ຈ່າຍຫຼັງສິ້ນເດືອນ ລົງລາຍຈ່າຍໃນເດືອນທີ່ເຮັດວຽກ ໂດຍຜ່ານບັນຊີນີ້ (glPosting.postPayroll)
    SALARY_PAYABLE: { groups: [2], label: "ເງິນເດືອນຄ້າງຈ່າຍ" },
    PIT_PAYABLE: { groups: [2], label: "ອາກອນລາຍໄດ້ຄ້າງຈ່າຍ" },
    PAYROLL_DEDUCTION: { groups: [1, 2], label: "ຍອດຫັກອື່ນຈາກເງິນເດືອນ" },
    EMPLOYEE_ADVANCE: { groups: [1], label: "ເງິນລ່ວງໜ້າພະນັກງານ" },
    // ຊັບສົມບັດຄົງທີ່ (fixedAssetController) ແລະ ອາກອນ (taxReportController) — ມາດຕະຖານບັນຊີລາວ
    ACCUM_DEPRECIATION: { groups: [1], label: "ຄ່າຫຼຸ້ຍຫ້ຽນສະສົມ" },
    DEPRECIATION_EXPENSE: { groups: [5], label: "ລາຍຈ່າຍຄ່າຫຼຸ້ຍຫ້ຽນ" },
    ASSET_DISPOSAL_LOSS: { groups: [5], label: "ຂາດທຶນຈາກການຈຳໜ່າຍຊັບສົມບັດ" },
    INCOME_TAX_EXPENSE: { groups: [5], label: "ລາຍຈ່າຍອາກອນກຳໄລ" },
    PROFIT_TAX_PAYABLE: { groups: [2], label: "ອາກອນກຳໄລຄ້າງຈ່າຍ" },
    WHT_PAYABLE: { groups: [2], label: "ອາກອນຫັກ ນ ທີ່ຈ່າຍ ຄ້າງນຳສົ່ງ" },
    // ເງິນກູ້ (loanController) — ເງິນກູ້ແຕ່ລະສັນຍາເລືອກບັນຊີເງິນກູ້ / ດອກເບ້ຍເອງໄດ້, ບໍ່ເລືອກ = ບັນຊີເຫຼົ່ານີ້
    LOAN_PAYABLE: { groups: [2], label: "ເງິນກູ້ຢືມ" },
    LOAN_RECEIVABLE: { groups: [1], label: "ເງິນໃຫ້ກູ້ຢືມ" },
    INTEREST_EXPENSE: { groups: [5], label: "ດອກເບ້ຍຈ່າຍ" },
    INTEREST_INCOME: { groups: [4], label: "ດອກເບ້ຍຮັບ" },
    INTEREST_PAYABLE: { groups: [2], label: "ດອກເບ້ຍຄ້າງຈ່າຍ" },
    INTEREST_RECEIVABLE: { groups: [1], label: "ດອກເບ້ຍຄ້າງຮັບ" },
    LOAN_FEE_EXPENSE: { groups: [5], label: "ຄ່າທຳນຽມ / ຄ່າປັບ ເງິນກູ້ຢືມ" },
    LOAN_FEE_INCOME: { groups: [4], label: "ຄ່າທຳນຽມ / ຄ່າປັບ ເງິນໃຫ້ກູ້" },
    // ລະບົບສິນເຊື່ອ (sql/credit_system.sql) — ຜະລິດຕະພັນເລືອກບັນຊີເອງໄດ້, ບໍ່ເລືອກ = ບັນຊີເຫຼົ່ານີ້
    CREDIT_FEE_INCOME: { groups: [4], label: "ລາຍຮັບຄ່າທຳນຽມສິນເຊື່ອ" },
    CREDIT_PENALTY_INCOME: { groups: [4], label: "ລາຍຮັບຄ່າປັບຊ້າ" },
    LOAN_RECOVERY_INCOME: { groups: [4], label: "ລາຍຮັບໜີ້ສູນເກັບຄືນໄດ້" },
    LOAN_PROVISION_EXPENSE: { groups: [5], label: "ຄ່າໃຊ້ຈ່າຍເງິນແຮໜີ້ສົງໄສຈະສູນ" },
    LOAN_ALLOWANCE: { groups: [1], label: "ເງິນແຮໜີ້ສົງໄສຈະສູນ (ເງິນໃຫ້ກູ້)" },
};
/** error ທີ່ສົ່ງກັບໃຫ້ຜູ້ໃຊ້ເປັນ 400 (ຂໍ້ມູນ/ການຕັ້ງຄ່າບໍ່ຄົບ) */
class GlError extends Error {
}
exports.GlError = GlError;
/** ໃຊ້ໃນ catch ຂອງເອກະສານ: GlError → ຕອບ 400 ແລ້ວຄືນ true; ອື່ນໆ ຄືນ false ໃຫ້ຜູ້ເອີ້ນຈັດການຕໍ່ */
const replyGlError = (res, error) => {
    if (!(error instanceof GlError))
        return false;
    res.status(400).json({ message: error.message });
    return true;
};
exports.replyGlError = replyGlError;
const fmtDate = (date) => (0, moment_1.default)(date).format("DD/MM/YYYY");
// ---- ຕາຕະລາງພ້ອມບໍ່ (ກວດເທື່ອດຽວ; ຍັງບໍ່ພ້ອມກໍ່ກວດຄືນທຸກ 60 ວິນາທີ) ----
/** ຄຳຂໍທີ່ມາພ້ອມກັນລໍຖ້າການກວດອັນດຽວກັນ — ຕອບ "ບໍ່ພ້ອມ" ລະຫວ່າງກວດ = ຂ້າມການລົງບັນຊີ ຫຼັງ restart */
const tablesReady = (tables) => {
    let ready = false;
    let checkedAt = 0;
    let checking = null;
    return async (t) => {
        if (ready)
            return true;
        if (checking)
            return checking;
        if (Date.now() - checkedAt < 60000)
            return false;
        checkedAt = Date.now();
        checking = database_1.default.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN (:tables)", { replacements: { tables }, type: sequelize_1.QueryTypes.SELECT, transaction: t }).then((rows) => (ready = Number(rows[0]?.n) === tables.length)).finally(() => { checking = null; });
        return checking;
    };
};
exports.tablesReady = tablesReady;
exports.glReady = (0, exports.tablesReady)(["tbl_chart_account", "tbl_gl_mapping", "tbl_journal_entry", "tbl_journal_line"]);
// ---- ອັດຕາແລກປ່ຽນ: ສະກຸນຫຼັກ = 1, ອື່ນໆ = ອັດຕາຫຼ້າສຸດທີ່ rate_date ≤ ວັນທີ (ບໍ່ມີ → tbl_currency.reate) ----
const isBaseCurrency = (currency) => !currency || String(currency.name ?? "").toUpperCase() === exports.BASE_CURRENCY;
exports.isBaseCurrency = isBaseCurrency;
const rateOf = async (currencyId, date, t) => {
    if (!currencyId || (await (0, currencies_1.isBaseCurrencyId)(currencyId)))
        return 1;
    const row = await exchangeRate_1.default.findOne({
        where: { currencyId, status: 1, rate_date: { [sequelize_1.Op.lte]: date } },
        order: [["rate_date", "DESC"], ["createdAt", "DESC"]],
        attributes: ["rate"],
        transaction: t,
    });
    const currency = Number(row?.rate) ? null : await currencyModel_1.default.findByPk(currencyId, { transaction: t });
    const rate = Number(row?.rate) || Number(currency?.reate) || 0;
    if (!(rate > 0))
        throw new GlError(`ຍັງບໍ່ມີອັດຕາແລກປ່ຽນຂອງ ${currency?.name ?? currencyId} — ຕັ້ງຢູ່ ຕັ້ງຄ່າບັນຊີ → ອັດຕາແລກປ່ຽນ`);
    return rate;
};
exports.rateOf = rateOf;
// ---- ລັອກງວດ: ລົງ/ແກ້ລາຍການໃນປີການເງິນທີ່ປິດແລ້ວບໍ່ໄດ້ ----
const closedFiscalOf = (date, t) => fiscalYear_1.default.findOne({
    where: { status: 2, start_date: { [sequelize_1.Op.lte]: date }, end_date: { [sequelize_1.Op.gte]: date } },
    transaction: t,
});
exports.closedFiscalOf = closedFiscalOf;
/** ວັນທີປິດງວດປະຈຳເດືອນ (ຕັ້ງຄ່າບັນຊີ — ໜ້າ ປິດງວດ) — null = ຍັງບໍ່ປິດງວດໃດ */
const lockDateOf = async (t) => {
    const row = await accountSetting_1.default.findOne({ order: [["_uuid", "ASC"]], attributes: ["lock_date"], transaction: t });
    return row?.lock_date ? String(row.lock_date) : null;
};
exports.lockDateOf = lockDateOf;
/** ເຫດຜົນທີ່ລົງ/ແກ້ລາຍການວັນທີນີ້ບໍ່ໄດ້ (ປີການເງິນປິດ ຫຼື ປິດງວດເດືອນແລ້ວ) — null = ງວດເປີດຢູ່ */
const periodLockReason = async (date, t) => {
    const closed = await (0, exports.closedFiscalOf)(date, t);
    if (closed)
        return `ວັນທີ ${fmtDate(date)} ຢູ່ໃນປີການເງິນ ${closed.fiscal_code} ທີ່ປິດບັນຊີແລ້ວ`;
    const lock = await (0, exports.lockDateOf)(t);
    if (lock && date <= lock)
        return `ວັນທີ ${fmtDate(date)} ຢູ່ໃນງວດທີ່ປິດແລ້ວ (ປິດງວດຮອດ ${fmtDate(lock)})`;
    return null;
};
exports.periodLockReason = periodLockReason;
const assertOpenPeriod = async (date, t) => {
    const reason = await (0, exports.periodLockReason)(date, t);
    if (reason)
        throw new GlError(reason);
};
exports.assertOpenPeriod = assertOpenPeriod;
// ---- ການຜູກບັນຊີ ----
const mappedAccountId = async (sourceType, sourceKey, t) => {
    const row = await glMapping_1.default.findOne({
        where: { source_type: sourceType, source_key: String(sourceKey) },
        transaction: t,
    });
    return row ? Number(row.account_id) : null;
};
const roleAccountId = async (role, t) => {
    const id = await mappedAccountId("ROLE", role, t);
    if (!id)
        throw new GlError(`ຍັງບໍ່ໄດ້ກຳນົດບັນຊີ "${exports.ROLES[role]?.label ?? role}" — ຕັ້ງຢູ່ ຜັງບັນຊີ → ຜູກບັນຊີ`);
    return id;
};
exports.roleAccountId = roleAccountId;
/** ປະເພດລາຍຮັບ (kind 1) / ລາຍຈ່າຍ (kind 2) → ບັນຊີທີ່ຜູກ ຫຼື ບັນຊີເລີ່ມຕົ້ນ */
const categoryAccountId = async (categoryId, kind, t) => (categoryId ? await mappedAccountId("FINANCE_CATEGORY", categoryId, t) : null) ??
    (0, exports.roleAccountId)(kind === 1 ? "DEFAULT_REVENUE" : "DEFAULT_EXPENSE", t);
exports.categoryAccountId = categoryAccountId;
/**
 * ລາຍການຍ່ອຍຂອງລາຍຮັບ / ລາຍຈ່າຍ → ບັນຊີ: ທີ່ຜູກກັບລາຍການຍ່ອຍ → ທີ່ຜູກກັບປະເພດຂອງມັນ (ຄ່າຂອງທັງກຸ່ມ) → ບັນຊີເລີ່ມຕົ້ນ.
 * ລາຍການຍ່ອຍທີ່ເພີ່ມໃໝ່ ແລະ ຍັງບໍ່ຜູກ ຈຶ່ງຕາມປະເພດຂອງມັນເອງ
 */
const subCategoryAccountId = async (subId, categoryId, kind, t) => (subId ? await mappedAccountId("FINANCE_SUBCATEGORY", subId, t) : null) ?? (0, exports.categoryAccountId)(categoryId, kind, t);
exports.subCategoryAccountId = subCategoryAccountId;
/** ບັນຊີເງິນຄັງ → ບັນຊີທີ່ຜູກ ຫຼື ເງິນສົດ/ເງິນຝາກ ເລີ່ມຕົ້ນ ຕາມໝວດຂອງບັນຊີ */
const treasuryAccountId = async (treasuryId, isCash, t) => (await mappedAccountId("TREASURY_ACCOUNT", treasuryId, t)) ?? (0, exports.roleAccountId)(isCash ? "DEFAULT_CASH" : "DEFAULT_BANK", t);
exports.treasuryAccountId = treasuryAccountId;
/** ເລກທີໃບບັນທຶກ — ຮູບແບບຂອງ doc_code JOURNAL (ຕັ້ງຄ່າ → ເລກທີເອກະສານ) ຫຼື JV-YYYY-00001 */
const nextEntryNumber = (date, t) => (0, docNumberingController_1.docNumberOf)("JOURNAL", "JV", journalEntry_1.default, "entry_number", date, t);
/**
 * ກວດ ແລະ ແປງແຖວຮ່າງເປັນແຖວ LAK — ບັນຊີຕ້ອງລົງລາຍການໄດ້ ແລະ ໃຊ້ງານຢູ່; ໜີ້ = ມີ ເປັນ LAK.
 * ເສດປັດຈາກການແປງສະກຸນ ໃສ່ແຖວໃຫຍ່ສຸດຂອງຝັ່ງທີ່ນ້ອຍກວ່າ
 */
const buildLines = async (input, t) => {
    const lines = input.lines.filter((l) => (0, money_1.round2)(l.amount) !== 0);
    if (lines.length < 2)
        throw new GlError("ໃບບັນທຶກຕ້ອງມີຢ່າງໜ້ອຍ 2 ແຖວ");
    const ids = [...new Set(lines.map((l) => Number(l.accountId)))];
    const accounts = await chartAccount_1.default.findAll({ where: { _uuid: ids }, transaction: t });
    for (const id of ids) {
        const account = accounts.find((a) => Number(a._uuid) === id);
        if (!account)
            throw new GlError(`ບໍ່ພົບບັນຊີ #${id} ໃນຜັງບັນຊີ`);
        if (Number(account.status) !== 1)
            throw new GlError(`ບັນຊີ ${account.account_code} ${account.name_la} ປິດໃຊ້ງານແລ້ວ`);
        if (Number(account.is_postable) !== 1)
            throw new GlError(`ບັນຊີ ${account.account_code} ${account.name_la} ເປັນບັນຊີຫົວ — ລົງລາຍການບໍ່ໄດ້`);
    }
    const rows = lines.map((l, i) => {
        const amount = (0, money_1.round2)(Math.abs(l.amount));
        const side = l.amount < 0 ? (l.side === exports.DEBIT ? exports.CREDIT : exports.DEBIT) : l.side;
        const rate = l.lakOnly ? 1 : Number(l.rate) > 0 ? Number(l.rate) : 1;
        const base = (0, money_1.round2)(amount * rate);
        return {
            line_no: i + 1,
            account_id: Number(l.accountId),
            description: l.description ?? null,
            debit: side === exports.DEBIT ? base : 0,
            credit: side === exports.CREDIT ? base : 0,
            currency_id: l.currencyId ?? null,
            amount_currency: l.lakOnly ? 0 : side === exports.DEBIT ? amount : -amount,
            exchange_rate: rate,
            treasury_account_id: l.treasuryAccountId ?? null,
        };
    });
    const debit = (0, money_1.round2)(rows.reduce((n, r) => n + r.debit, 0));
    const credit = (0, money_1.round2)(rows.reduce((n, r) => n + r.credit, 0));
    const diff = (0, money_1.round2)(debit - credit);
    if (diff !== 0) {
        // ຍອມໃຫ້ຕ່າງໄດ້ສະເພາະເສດປັດຂອງແຖວທີ່ແປງສະກຸນ (≤ 0.01 ຕໍ່ແຖວ) — ແຖວ LAK ລ້ວນຕ້ອງເທົ່າກັນພໍດີ
        const fxLines = rows.filter((r) => r.exchange_rate !== 1).length;
        if (Math.abs(diff) > 0.01 * fxLines + 1e-9)
            throw new GlError("ຍອດໜີ້ ແລະ ຍອດມີ ບໍ່ເທົ່າກັນ");
        const smaller = diff > 0 ? "credit" : "debit";
        const target = rows.filter((r) => r[smaller] > 0).sort((a, b) => b[smaller] - a[smaller])[0];
        target[smaller] = (0, money_1.round2)(target[smaller] + Math.abs(diff));
    }
    const total = (0, money_1.round2)(rows.reduce((n, r) => n + r.debit, 0));
    return { rows, total };
};
/** ສ້າງໃບບັນທຶກໃໝ່ */
const postEntry = async (input, t) => {
    await (0, exports.assertOpenPeriod)(input.date, t);
    const { rows, total } = await buildLines(input, t);
    const entry = await journalEntry_1.default.create({
        entry_number: await nextEntryNumber(input.date, t),
        entry_date: input.date,
        source_type: input.sourceType,
        source_id: input.sourceId == null ? null : String(input.sourceId),
        reference: input.reference ?? null,
        description: input.description ?? null,
        total_debit: total,
        total_credit: total,
        status: 1,
        created_by: input.actorId || null,
    }, { transaction: t });
    await journalLine_1.default.bulkCreate(rows.map((r) => ({ ...r, entry_id: entry._uuid })), { transaction: t });
    return entry;
};
exports.postEntry = postEntry;
/** ໃບທີ່ຍັງມີຜົນຂອງເອກະສານ (ບໍ່ແມ່ນໃບກັບລາຍການ ແລະ ຍັງບໍ່ຖືກກັບ) */
const activeEntryOf = (sourceType, sourceId, t) => journalEntry_1.default.findOne({
    where: { source_type: sourceType, source_id: String(sourceId), reversal_of: null, reversed_by: null },
    transaction: t,
    lock: t.LOCK.UPDATE,
});
exports.activeEntryOf = activeEntryOf;
/** ແຖວຂອງໃບເດີມ ກັບ ແຖວໃໝ່ ມີຕົວເລກຄືກັນທຸກແຖວບໍ່ (ບັນຊີ, ໜີ້/ມີ, ສະກຸນເດີມ, ບັນຊີເງິນຄັງ) */
const sameLines = (before, after) => before.length === after.length &&
    before.every((l, i) => {
        const r = after[i];
        return Number(l.account_id) === r.account_id
            && (0, money_1.round2)(Number(l.debit)) === r.debit
            && (0, money_1.round2)(Number(l.credit)) === r.credit
            && (0, money_1.round2)(Number(l.amount_currency)) === (0, money_1.round2)(r.amount_currency)
            && Number(l.treasury_account_id ?? 0) === Number(r.treasury_account_id ?? 0);
    });
/**
 * ລົງບັນຊີໃຫ້ເອກະສານ — ບໍ່ມີໃບ → ສ້າງໃໝ່. ມີໃບຢູ່ແລ້ວ (ແກ້ເອກະສານ):
 * - ວັນທີ ແລະ ຕົວເລກຄືເກົ່າ → ແກ້ສະເພາະເລກອ້າງອີງ/ຄຳອະທິບາຍ ໃນໃບເດີມ
 * - ປ່ຽນ → ກັບລາຍການໃບເດີມ ແລ້ວອອກໃບໃໝ່ (ບໍ່ທັບຂໍ້ມູນທີ່ລົງແລ້ວ — ກົດໝາຍບັນຊີ ມາດຕາ 20, 33: ຕ້ອງເຫັນຮ່ອງຮອຍການແກ້ໄຂ)
 */
const postSource = async (input, t) => {
    const existing = await (0, exports.activeEntryOf)(input.sourceType, input.sourceId, t);
    if (!existing)
        return (0, exports.postEntry)(input, t);
    await (0, exports.assertOpenPeriod)(existing.entry_date, t);
    await (0, exports.assertOpenPeriod)(input.date, t);
    const { rows } = await buildLines(input, t);
    const before = await journalLine_1.default.findAll({ where: { entry_id: existing._uuid }, order: [["line_no", "ASC"]], transaction: t });
    if (String(existing.entry_date) === input.date && sameLines(before, rows)) {
        const reference = input.reference ?? null;
        const description = input.description ?? null;
        if (existing.reference !== reference || existing.description !== description) {
            await existing.update({ reference, description, updatedAt: new Date() }, { transaction: t });
        }
        return existing;
    }
    await (0, exports.reverseEntry)(existing, t, {
        date: existing.entry_date,
        actorId: input.actorId,
        description: `ແກ້ໄຂເອກະສານ — ກັບລາຍການ ${existing.entry_number}${existing.description ? ` (${existing.description})` : ""}`,
    });
    return (0, exports.postEntry)(input, t);
};
exports.postSource = postSource;
/**
 * ບັນຊີໃນຜັງທີ່ຍອດຂອງບັນຊີເງິນຄັງ (treasuryId) ຢູ່ດຽວນີ້ — ຕອນຜູກບັນຊີເງິນຄັງກັບຜັງເທື່ອທຳອິດ ໃບ TREASURY_RECLASS
 * (treasuryGl.syncTreasuryGl) ຍ້າຍຍອດຈາກບັນຊີເກົ່າ (ເຊັ່ນ 1120) ໄປບັນຊີໃໝ່ (ເຊັ່ນ 102111) ເປັນຄູ່ແຖວທີ່ມີ treasury_account_id
 * ດຽວກັນ. ຕາມໄປຈົນຮອດບັນຊີສຸດທ້າຍ (ຍ້າຍຫຼາຍເທື່ອ); ບໍ່ເຄີຍຍ້າຍ = ບັນຊີເດີມ
 */
const currentTreasuryLedger = async (accountId, treasuryId, t) => {
    const visited = [accountId];
    for (;;) {
        const [row] = await database_1.default.query(`SELECT l2.account_id FROM tbl_journal_line l1
       JOIN tbl_journal_entry e ON e._uuid = l1.entry_id
       JOIN tbl_journal_line l2 ON l2.entry_id = e._uuid AND l2.treasury_account_id = l1.treasury_account_id AND l2.account_id NOT IN (:visited)
       WHERE e.source_type = 'TREASURY_RECLASS' AND e.reversed_by IS NULL AND e.reversal_of IS NULL
         AND l1.account_id = :current AND l1.treasury_account_id = :treasuryId AND ${(0, tenant_1.companySql)("e")}
       ORDER BY e._uuid DESC LIMIT 1`, { type: sequelize_1.QueryTypes.SELECT, replacements: { visited, current: visited[visited.length - 1], treasuryId }, transaction: t });
        if (!row)
            return visited[visited.length - 1];
        visited.push(Number(row.account_id));
    }
};
/**
 * ກັບລາຍການ — ໃບໃໝ່ທີ່ສະຫຼັບໜີ້/ມີ ຂອງໃບເດີມ. ວັນທີ: ບໍ່ສົ່ງ = ວັນທີຂອງໃບເດີມ ຖ້າງວດຍັງເປີດ, ປິດແລ້ວ = ມື້ນີ້.
 * ແຖວຂອງບັນຊີເງິນຄັງ ລົງບັນຊີທີ່ຍອດຂອງມັນຢູ່ດຽວນີ້ (currentTreasuryLedger) — ເອກະສານທີ່ລົງກ່ອນຍ້າຍຍອດ (1110 / 1120)
 * ກັບລາຍການແລ້ວເງິນຕ້ອງກັບເຂົ້າບັນຊີໃໝ່ ບໍ່ດັ່ງນັ້ນຍອດໃນສະໝຸດບັນຊີກັບຍອດເງິນຄັງບໍ່ກົງກັນ. ໃບຍ້າຍຍອດເອງບໍ່ປ່ຽນ
 */
const reverseEntry = async (entry, t, options = {}) => {
    if (entry.reversed_by)
        throw new GlError(`ໃບ ${entry.entry_number} ຖືກກັບລາຍການແລ້ວ`);
    if (entry.reversal_of)
        throw new GlError(`ໃບ ${entry.entry_number} ເປັນໃບກັບລາຍການ — ກັບຊ້ຳບໍ່ໄດ້`);
    const date = options.date ?? ((await (0, exports.periodLockReason)(entry.entry_date, t)) ? (0, moment_1.default)().utcOffset("+07:00").format("YYYY-MM-DD") : entry.entry_date);
    await (0, exports.assertOpenPeriod)(date, t);
    const lines = await journalLine_1.default.findAll({ where: { entry_id: entry._uuid }, order: [["line_no", "ASC"]], transaction: t });
    const accountIds = [];
    for (const l of lines) {
        accountIds.push(l.treasury_account_id && entry.source_type !== "TREASURY_RECLASS"
            ? await currentTreasuryLedger(Number(l.account_id), Number(l.treasury_account_id), t)
            : Number(l.account_id));
    }
    const reversal = await journalEntry_1.default.create({
        entry_number: await nextEntryNumber(date, t),
        entry_date: date,
        source_type: entry.source_type,
        source_id: entry.source_id,
        reference: entry.entry_number,
        description: options.description ?? `ກັບລາຍການ ${entry.entry_number}${entry.description ? ` — ${entry.description}` : ""}`,
        total_debit: entry.total_credit,
        total_credit: entry.total_debit,
        reversal_of: entry._uuid,
        status: 1,
        created_by: options.actorId || null,
    }, { transaction: t });
    await journalLine_1.default.bulkCreate(lines.map((l, i) => ({
        entry_id: reversal._uuid,
        line_no: l.line_no,
        account_id: accountIds[i],
        description: l.description,
        debit: l.credit,
        credit: l.debit,
        currency_id: l.currency_id,
        amount_currency: -Number(l.amount_currency),
        exchange_rate: l.exchange_rate,
        treasury_account_id: l.treasury_account_id,
    })), { transaction: t });
    await entry.update({ reversed_by: reversal._uuid, updatedAt: new Date() }, { transaction: t });
    return reversal;
};
exports.reverseEntry = reverseEntry;
/** ກັບລາຍການຂອງເອກະສານ (ຍົກເລີກລາຍຮັບ/ລາຍຈ່າຍ) — ບໍ່ມີໃບ (ລົງກ່ອນເປີດລະບົບ) ກໍ່ຂ້າມ */
const reverseSource = async (sourceType, sourceId, t, actorId) => {
    const entry = await (0, exports.activeEntryOf)(sourceType, sourceId, t);
    return entry ? (0, exports.reverseEntry)(entry, t, { actorId }) : null;
};
exports.reverseSource = reverseSource;
