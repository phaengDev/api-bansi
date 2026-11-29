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
exports.getContract = exports.getContracts = exports.updateRepayment = exports.undoDisbursement = exports.disburseApplication = exports.previewApplication = exports.deleteApplication = exports.routeApplication = exports.cancelApplication = exports.decideApplication = exports.updateApplication = exports.createApplication = exports.getApplication = exports.getApplications = exports.deleteCollateral = exports.updateCollateral = exports.createCollateral = exports.deleteCustomer = exports.updateCustomer = exports.createCustomer = exports.getCustomer = exports.getCustomers = exports.contractsWithSummary = exports.saveClassRules = exports.updateProduct = exports.createProduct = exports.getProducts = exports.APP = exports.userNames = void 0;
const sequelize_1 = require("sequelize");
const moment_1 = __importDefault(require("moment"));
const database_1 = __importDefault(require("../../config/database"));
const loan_1 = __importStar(require("../../models/loan"));
const loanCredit_1 = require("../../models/loanCredit");
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const loanTimeline_1 = require("../../utils/loanTimeline");
const userModel_1 = __importDefault(require("../../models/userModel"));
const mainMenuModel_1 = __importDefault(require("../../models/mainMenuModel"));
const menuController_1 = require("../menuController");
const creditRouting_1 = require("./creditRouting");
const employee_1 = __importDefault(require("../../models/employee"));
const glCore_1 = require("../bansi/glCore");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const journalHelpers_1 = require("../bansi/journalHelpers");
const hrHelpers_1 = require("../hr/hrHelpers");
const loanController_1 = require("../bansi/loanController");
const loanSchedule_1 = require("../../utils/loanSchedule");
const creditPenalty_1 = require("./creditPenalty");
Object.defineProperty(exports, "userNames", { enumerable: true, get: function () { return creditPenalty_1.userNames; } });
const riskController_1 = require("./riskController");
/**
 * ລະບົບສິນເຊື່ອ (sql/credit_system.sql): ຜະລິດຕະພັນ, ລູກຄ້າ (KYC), ຫຼັກຊັບ, ຄຳຮ້ອງ → ອະນຸມັດ (ຫຼາຍຂັ້ນ, maker-checker) → ປ່ອຍກູ້.
 * ປ່ອຍກູ້ = ສ້າງສັນຍາ tbl_loan (direction 2, CR-000001) ຈາກເງື່ອນໄຂທີ່ອະນຸມັດ → ຕາຕະລາງຜ່ອນ / ການຊຳລະ / ດອກເບ້ຍຄ້າງ / ລົງບັນຊີ
 * ໃຊ້ຂອງ loanController. ລົງບັນຊີປ່ອຍກູ້: ໜີ້ 1180 (ຍອດເຕັມ) / ມີ ເງິນສົດ-ທະນາຄານ (ຍອດຈ່າຍຈິງ) + ມີ 4230 ຄ່າທຳນຽມ
 */
const ACTIVE = 1;
// tbl_loan_application.status
exports.APP = { DRAFT: 1, PENDING: 2, APPROVED: 3, REJECTED: 4, DISBURSED: 5, CANCELLED: 6 };
// tbl_loan_approval.decision
const DECISION = { APPROVE: 1, REJECT: 2, RETURN: 3 };
const HELD = 1;
const RETURNED = 2;
const num = (value) => (0, glCore_1.round2)(Number(value) || 0);
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
const intOrNull = (value) => (value === null || value === undefined || value === "" ? null : Math.round(Number(value)) || 0);
/** ໄລຍະຈ່າຍທີ່ໃຊ້ໄດ້: ເປັນເດືອນ (1, 3, 6, 12) ຫຼື ເປັນມື້ (1 ທຸກມື້, 7 ອາທິດ, 14 ສອງອາທິດ) */
/** ລູກຄ້າຊຳລະແນວໃດ (tbl_loan.repay_mode): 1 ໂອນ / ຈ່າຍເອງ, 2 ທະນາຄານຕັດບັນຊີອັດຕະໂນມັດຕາມວັນນັດຈ່າຍ */
const REPAY_SELF = 1;
const REPAY_AUTO_DEBIT = 2;
/**
 * ວິທີຊຳລະ ແລະ ບັນຊີທະນາຄານຂອງລູກຄ້າ (ປ່ອຍກູ້ / ແກ້ໄຂສັນຍາ). ບໍ່ເລືອກທະນາຄານ = ບໍ່ມີບັນຊີ;
 * ຕັດບັນຊີອັດຕະໂນມັດ ຕ້ອງມີທະນາຄານ + ເລກບັນຊີ (ສົ່ງໃຫ້ທະນາຄານຕັດ)
 */
const parseRepayment = async (body, t) => {
    const mode = Number(body?.repay_mode) === REPAY_AUTO_DEBIT ? REPAY_AUTO_DEBIT : REPAY_SELF;
    const bankId = Number(body?.repay_bank_id) || null;
    const accountNo = bankId ? text(body?.repay_account_no, 50) : null;
    if (bankId && !(await bankModel_1.default.findByPk(bankId, { attributes: ["_uuid"], transaction: t })))
        throw new glCore_1.GlError("ບໍ່ພົບທະນາຄານ");
    if (bankId && !accountNo)
        throw new glCore_1.GlError("ກະລຸນາໃສ່ເລກບັນຊີຂອງລູກຄ້າ");
    if (accountNo && !/^\d[\d\s-]{3,48}\d$/.test(accountNo))
        throw new glCore_1.GlError("ເລກບັນຊີບໍ່ຖືກຕ້ອງ — ໃຊ້ຕົວເລກ, ຍະຫວ່າງ ຫຼື ຂີດ");
    if (mode === REPAY_AUTO_DEBIT && !bankId)
        throw new glCore_1.GlError("ທະນາຄານຕັດບັນຊີອັດຕະໂນມັດ ຕ້ອງມີທະນາຄານ ແລະ ເລກບັນຊີຂອງລູກຄ້າ");
    return { repay_mode: mode, repay_bank_id: bankId, repay_account_no: accountNo, repay_account_name: bankId ? text(body?.repay_account_name, 150) : null };
};
const FREQ_MONTHS = [1, 3, 6, 12];
const FREQ_DAYS = [1, 7, 14];
/** ຍອດຜ່ອນຕໍ່ເດືອນຂອງຍອດຕໍ່ງວດ — ໃຊ້ຄິດອັດຕາສ່ວນໜີ້ຕໍ່ລາຍຮັບ */
const monthlyOf = (payment, months, days) => (days ? (payment * 30) / days : payment / Math.max(1, months));
/** ລຳດັບເລກທີ ເຊັ່ນ APP-000001 / CUS-000001 / COL-000001 */
const nextNumber = async (model, field, prefix, t) => {
    const rows = await model.findAll({ attributes: [field], where: { [field]: { [sequelize_1.Op.like]: `${prefix}%` } }, raw: true, transaction: t });
    const max = rows.reduce((n, r) => Math.max(n, Number(String(r[field]).slice(prefix.length)) || 0), 0);
    return `${prefix}${String(max + 1).padStart(6, "0")}`;
};
// ================= ຜະລິດຕະພັນ
const presentProduct = (p) => ({
    ...p.get({ plain: true }),
    min_amount: num(p.min_amount), max_amount: num(p.max_amount), annual_rate: Number(p.annual_rate),
    upfront_fee_rate: Number(p.upfront_fee_rate), upfront_fee_fixed: num(p.upfront_fee_fixed), penalty_rate: Number(p.penalty_rate),
    prepayment_fee_rate: Number(p.prepayment_fee_rate), max_ltv: Number(p.max_ltv), max_debt_ratio: Number(p.max_debt_ratio),
});
const parseProduct = async (body, current) => {
    const pick = (key) => (body[key] !== undefined ? body[key] : current?.[key]);
    const code = String(pick("product_code") ?? "").trim().toUpperCase().slice(0, 30);
    const name = String(pick("name_la") ?? "").trim().slice(0, 150);
    if (!code || !name)
        throw new glCore_1.GlError("ກະລຸນາປ້ອນລະຫັດ ແລະ ຊື່ຜະລິດຕະພັນ");
    const minAmount = num(pick("min_amount"));
    const maxAmount = num(pick("max_amount"));
    if (!(maxAmount > 0) || minAmount < 0 || minAmount > maxAmount)
        throw new glCore_1.GlError("ວົງເງິນຕ່ຳສຸດ–ສູງສຸດ ບໍ່ຖືກຕ້ອງ");
    const minTerm = Math.round(Number(pick("min_term")));
    const maxTerm = Math.round(Number(pick("max_term")));
    if (!(minTerm >= 1 && maxTerm >= minTerm && maxTerm <= 600))
        throw new glCore_1.GlError("ຈຳນວນງວດຕ່ຳສຸດ–ສູງສຸດ ບໍ່ຖືກຕ້ອງ (1–600)");
    const annual = Number(pick("annual_rate"));
    if (!(annual >= 0 && annual <= 240))
        throw new glCore_1.GlError("ອັດຕາດອກເບ້ຍຕໍ່ປີ ຕ້ອງ 0–240%");
    const method = Number(pick("method"));
    if (![1, 2, 3, 4].includes(method))
        throw new glCore_1.GlError("ກະລຸນາເລືອກວິທີຄິດດອກເບ້ຍ");
    const days = Number(pick("frequency_days")) || null;
    const months = Number(pick("frequency_months")) || 1;
    if (days ? !FREQ_DAYS.includes(days) : !FREQ_MONTHS.includes(months))
        throw new glCore_1.GlError("ກະລຸນາເລືອກໄລຍະຈ່າຍ");
    const pct = (key, max, label) => {
        const v = Number(pick(key) ?? 0);
        if (!(v >= 0 && v <= max))
            throw new glCore_1.GlError(`${label} ຕ້ອງ 0–${max}%`);
        return v;
    };
    const accounts = {};
    for (const [key, groups, label] of [
        ["loan_account_id", [1], "ບັນຊີເງິນໃຫ້ກູ້"], ["interest_account_id", [4], "ບັນຊີດອກເບ້ຍຮັບ"],
        ["fee_account_id", [4], "ບັນຊີຄ່າທຳນຽມ"], ["penalty_account_id", [4], "ບັນຊີຄ່າປັບ"],
    ]) {
        accounts[key] = Number(pick(key)) || null;
        await (0, loanController_1.assertAccount)(accounts[key], [...groups], label);
    }
    return {
        product_code: code, name_la: name, name_en: text(pick("name_en"), 150),
        product_kind: [1, 2, 3].includes(Number(pick("product_kind"))) ? Number(pick("product_kind")) : 1,
        borrower_type: [1, 2, 3].includes(Number(pick("borrower_type"))) ? Number(pick("borrower_type")) : 3,
        currency_id: Number(pick("currency_id")) || (await (0, loanController_1.baseCurrencyId)()),
        min_amount: minAmount, max_amount: maxAmount, min_term: minTerm, max_term: maxTerm,
        annual_rate: annual, method, day_basis: Number(pick("day_basis")) === 2 ? 2 : 1,
        frequency_months: days ? 1 : months, frequency_days: days,
        upfront_fee_rate: pct("upfront_fee_rate", 50, "ຄ່າທຳນຽມ"), upfront_fee_fixed: num(pick("upfront_fee_fixed")),
        penalty_rate: pct("penalty_rate", 10, "ຄ່າປັບຕໍ່ວັນ"), penalty_base: Number(pick("penalty_base")) === 2 ? 2 : 1,
        grace_days: Math.max(0, Math.round(Number(pick("grace_days") ?? 0))),
        prepayment_fee_rate: pct("prepayment_fee_rate", 50, "ຄ່າທຳນຽມປິດກ່ອນກຳນົດ"),
        require_guarantor: pick("require_guarantor") ? 1 : 0, require_collateral: pick("require_collateral") ? 1 : 0,
        max_ltv: pct("max_ltv", 100, "LTV"), max_debt_ratio: pct("max_debt_ratio", 100, "ອັດຕາສ່ວນໜີ້ຕໍ່ລາຍຮັບ"),
        approval_levels: Math.min(5, Math.max(1, Math.round(Number(pick("approval_levels") ?? 1)))),
        ...accounts,
        note: text(pick("note"), 255),
        status: Number(pick("status") ?? 1) === 0 ? 0 : 1,
    };
};
/** GET /credit/product — ຜະລິດຕະພັນ + ເກນຈັດຊັ້ນໜີ້ */
const getProducts = async (_req, res) => {
    try {
        const [rows, rules] = await Promise.all([
            loanCredit_1.LoanProduct.findAll({ order: [["status", "DESC"], ["product_code", "ASC"]] }),
            loanCredit_1.LoanClassRule.findAll({ order: [["loan_class", "ASC"]] }),
        ]);
        res.status(200).json({ data: rows.map(presentProduct), class_rules: rules.map((r) => ({ ...r.get({ plain: true }), provision_rate: Number(r.provision_rate) })) });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting loan products");
    }
};
exports.getProducts = getProducts;
/** POST /credit/product */
const createProduct = async (req, res) => {
    try {
        const input = await parseProduct(req.body ?? {});
        if (await loanCredit_1.LoanProduct.count({ where: { product_code: input.product_code } }))
            throw new glCore_1.GlError(`ລະຫັດ ${input.product_code} ມີແລ້ວ`);
        const row = await loanCredit_1.LoanProduct.create({ ...input, created_by: Number((0, bansiHelpers_1.actorOf)(req)) || null });
        res.status(200).json({ message: "Successfully created product", data: presentProduct(row) });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error creating loan product");
    }
};
exports.createProduct = createProduct;
/** PUT /credit/product/:id — ຄຳຮ້ອງ / ສັນຍາທີ່ສ້າງແລ້ວ ໃຊ້ເງື່ອນໄຂທີ່ຄັດລອກໄປແລ້ວ ບໍ່ປ່ຽນຕາມ */
const updateProduct = async (req, res) => {
    try {
        const row = await loanCredit_1.LoanProduct.findByPk(Number(req.params.id));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຜະລິດຕະພັນ");
        const input = await parseProduct(req.body ?? {}, row);
        if (input.product_code !== row.product_code && (await loanCredit_1.LoanProduct.count({ where: { product_code: input.product_code } }))) {
            throw new glCore_1.GlError(`ລະຫັດ ${input.product_code} ມີແລ້ວ`);
        }
        await row.update({ ...input, updatedAt: new Date() });
        res.status(200).json({ message: "Successfully updated product", data: presentProduct(row) });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error updating loan product");
    }
};
exports.updateProduct = updateProduct;
/** PUT /credit/class-rule — [{ loan_class, min_days, max_days, provision_rate, is_npl, name_la }] ຈັດຊັ້ນໜີ້ A–E */
const saveClassRules = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const rows = Array.isArray(req.body?.rules) ? req.body.rules : [];
        if (rows.length !== 5)
            throw new glCore_1.GlError("ຕ້ອງມີ 5 ຊັ້ນ (A–E)");
        let next = 0;
        for (const [i, r] of rows.entries()) {
            const min = Math.round(Number(r.min_days));
            const max = r.max_days === null || r.max_days === "" || r.max_days === undefined ? null : Math.round(Number(r.max_days));
            if (min !== next)
                throw new glCore_1.GlError(`ຊັ້ນ ${"ABCDE"[i]}: ຕ້ອງເລີ່ມຈາກ ${next} ວັນ (ຕໍ່ຈາກຊັ້ນກ່ອນ)`);
            if (i < 4 && (max === null || max < min))
                throw new glCore_1.GlError(`ຊັ້ນ ${"ABCDE"[i]}: ກະລຸນາປ້ອນວັນສູງສຸດ`);
            const rate = Number(r.provision_rate);
            if (!(rate >= 0 && rate <= 100))
                throw new glCore_1.GlError("ອັດຕາເງິນແຮ ຕ້ອງ 0–100%");
            await loanCredit_1.LoanClassRule.update({
                min_days: min, max_days: i === 4 ? null : max, provision_rate: rate, is_npl: r.is_npl ? 1 : 0,
                name_la: String(r.name_la ?? "").trim().slice(0, 100) || undefined, updatedAt: new Date(),
            }, { where: { loan_class: i + 1 }, transaction: t });
            next = (max ?? 0) + 1;
        }
        await t.commit();
        res.status(200).json({ message: "Successfully saved class rules" });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error saving class rules");
    }
};
exports.saveClassRules = saveClassRules;
// ================= ລູກຄ້າ (KYC)
const parseCustomer = (body, current) => {
    const pick = (key) => (body[key] !== undefined ? body[key] : current?.[key]);
    const name = String(pick("full_name") ?? "").trim().slice(0, 200);
    if (!name)
        throw new glCore_1.GlError("ກະລຸນາປ້ອນຊື່ລູກຄ້າ");
    const phone = text(pick("phone"), 50);
    if (!phone)
        throw new glCore_1.GlError("ກະລຸນາປ້ອນເບີໂທ");
    const blacklisted = pick("blacklisted") ? 1 : 0;
    if (blacklisted && !text(pick("blacklist_reason"), 255))
        throw new glCore_1.GlError("ກະລຸນາບອກເຫດຜົນທີ່ໃສ່ບັນຊີດຳ");
    return {
        customer_type: Number(pick("customer_type")) === 2 ? 2 : 1,
        full_name: name, name_en: text(pick("name_en"), 200),
        gender: intOrNull(pick("gender")), birth_date: (0, bansiHelpers_1.toDateOnly)(pick("birth_date")), nationality: text(pick("nationality"), 50),
        id_type: [1, 2, 3, 4].includes(Number(pick("id_type"))) ? Number(pick("id_type")) : 1,
        id_no: text(pick("id_no"), 50), id_issue_date: (0, bansiHelpers_1.toDateOnly)(pick("id_issue_date")), id_expiry_date: (0, bansiHelpers_1.toDateOnly)(pick("id_expiry_date")),
        tax_number: text(pick("tax_number"), 50),
        phone, phone2: text(pick("phone2"), 50), email: text(pick("email"), 150),
        village: text(pick("village"), 150), district_id: Number(pick("district_id")) || null, province_id: Number(pick("province_id")) || null,
        address: text(pick("address"), 255),
        marital_status: intOrNull(pick("marital_status")), spouse_name: text(pick("spouse_name"), 200), spouse_id_no: text(pick("spouse_id_no"), 50),
        occupation: text(pick("occupation"), 150), workplace: text(pick("workplace"), 200),
        monthly_income: num(pick("monthly_income")), monthly_expense: num(pick("monthly_expense")),
        credit_limit: num(pick("credit_limit")), risk_level: [1, 2, 3].includes(Number(pick("risk_level"))) ? Number(pick("risk_level")) : 1,
        officer_id: Number(pick("officer_id")) || null,
        blacklisted, blacklist_reason: blacklisted ? text(pick("blacklist_reason"), 255) : null,
        note: text(pick("note"), 255),
        status: Number(pick("status") ?? 1) === 0 ? 0 : 1,
    };
};
/** ລູກຄ້າຊ້ຳຈາກເລກບັດ (ທຸກປະເພດບັດ) */
const assertUniqueId = async (idNo, exceptId) => {
    if (!idNo)
        return;
    const other = await loanCredit_1.LoanCustomer.findOne({ where: { id_no: idNo, ...(exceptId ? { _uuid: { [sequelize_1.Op.ne]: exceptId } } : {}) }, attributes: ["customer_code", "full_name"] });
    if (other)
        throw new glCore_1.GlError(`ເລກບັດ ${idNo} ມີແລ້ວ: ${other.customer_code} ${other.full_name}`);
};
/** ສັນຍາສິນເຊື່ອ (tbl_loan) ພ້ອມສະຫຼຸບ + ຄ່າປັບຄ້າງ ແລະ ມື້ກາຍກຳນົດ (ຮອດມື້ນີ້) — ໃຊ້ຮ່ວມ: ລາຍການສັນຍາ, ລູກຄ້າ, ຕິດຕາມໜີ້, ພາບລວມ */
const contractsWithSummary = async (where) => {
    const [loans, currencies] = await Promise.all([
        loan_1.default.findAll({ where: { direction: loanController_1.LENT, customer_id: { [sequelize_1.Op.ne]: null }, ...where }, order: [["_uuid", "DESC"]] }),
        (0, loanController_1.currencyMap)(),
    ]);
    if (!loans.length)
        return [];
    const ids = loans.map((l) => l._uuid);
    const today = (0, journalHelpers_1.todayLao)();
    const [installments, payments, products, customers, ledger] = await Promise.all([
        loan_1.LoanInstallment.findAll({ where: { loan_id: ids }, order: [["loan_id", "ASC"], ["no", "ASC"]] }),
        loan_1.LoanPayment.findAll({ where: { loan_id: ids, status: ACTIVE } }),
        loanCredit_1.LoanProduct.findAll({ attributes: ["_uuid", "product_code", "name_la"], raw: true }),
        loanCredit_1.LoanCustomer.findAll({ where: { _uuid: [...new Set(loans.map((l) => l.customer_id))] }, attributes: ["_uuid", "customer_code", "full_name", "phone"], raw: true }),
        loanCredit_1.LoanPenalty.findAll({ where: { loan_id: ids } }),
    ]);
    return loans.map((loan) => {
        const stored = installments.filter((r) => r.loan_id === loan._uuid).map((r) => ({
            no: r.no, due_date: String(r.due_date), principal: num(r.principal), interest: num(r.interest), settled: Number(r.settled) === 1,
        }));
        const paid = payments.filter((p) => p.loan_id === loan._uuid);
        const special = (0, creditPenalty_1.closedSpecially)(loan);
        const raw = (0, loanController_1.summarize)(loan, stored, (0, loanController_1.paymentsOf)(paid)).summary;
        const summary = special ? (0, creditPenalty_1.specialSummary)(raw) : raw;
        const product = products.find((p) => p._uuid === loan.product_id);
        const customer = customers.find((c) => c._uuid === loan.customer_id);
        const penalty = (0, creditPenalty_1.penaltyState)(loan, stored, paid, ledger.filter((x) => x.loan_id === loan._uuid), today, (0, loanSchedule_1.decimalsOf)(currencies.get(Number(loan.currency_id))?.name));
        const daysOverdue = summary.closed ? 0 : penalty.days_overdue;
        return {
            ...(0, loanController_1.presentLoan)(loan, currencies), ...summary, upfront_fee: num(loan.upfront_fee),
            paid_penalty: (0, glCore_1.round2)(paid.reduce((n, p) => n + num(p.penalty), 0)),
            penalty_due: special ? 0 : penalty.due, days_overdue: daysOverdue, aging: (0, creditPenalty_1.agingOf)(daysOverdue),
            /** ຄຳຂໍຍົກເວັ້ນຄ່າປັບທີ່ລໍຄົນທີສອງອະນຸມັດ */
            waive_pending: (0, glCore_1.round2)(ledger.filter((x) => x.loan_id === loan._uuid && Number(x.status) === creditPenalty_1.PENALTY_WAIVE_PENDING).reduce((n, x) => n + num(x.waived_amount), 0)),
            /** ຍອດຕົ້ນທຶນທີ່ຕັດເປັນໜີ້ສູນ / ຍ້າຍໄປສັນຍາໃໝ່ (ສະແດງໃນລາຍການ) */
            closed_balance: special ? raw.outstanding : 0,
            product: product ? { _uuid: product._uuid, code: product.product_code, name: product.name_la } : null,
            customer: customer ? { _uuid: customer._uuid, code: customer.customer_code, name: customer.full_name, phone: customer.phone } : null,
        };
    });
};
exports.contractsWithSummary = contractsWithSummary;
/** GET /credit/customer — ລູກຄ້າ + ສັນຍາທີ່ຍັງຜ່ອນ, ຍອດຄົງເຫຼືອ, ກາຍກຳນົດ, ຄຳຮ້ອງທີ່ຄ້າງ */
const getCustomers = async (_req, res) => {
    try {
        const [customers, loans, pending] = await Promise.all([
            loanCredit_1.LoanCustomer.findAll({ include: [hrHelpers_1.districtInclude], order: [["_uuid", "DESC"]] }),
            (0, exports.contractsWithSummary)({}),
            loanCredit_1.LoanApplication.findAll({ where: { status: [exports.APP.DRAFT, exports.APP.PENDING, exports.APP.APPROVED] }, attributes: ["customer_id"], raw: true }),
        ]);
        res.status(200).json({
            data: customers.map((c) => {
                const open = loans.filter((l) => l.customer_id === c._uuid && !l.closed);
                return {
                    ...c.get({ plain: true }), monthly_income: num(c.monthly_income), monthly_expense: num(c.monthly_expense), credit_limit: num(c.credit_limit),
                    loans: loans.filter((l) => l.customer_id === c._uuid).length,
                    active_loans: open.length,
                    outstanding: (0, glCore_1.round2)(open.reduce((n, l) => n + l.outstanding, 0)),
                    overdue: open.filter((l) => l.overdue_count > 0).length,
                    pending: pending.filter((a) => a.customer_id === c._uuid).length,
                };
            }),
            next_code: await nextNumber(loanCredit_1.LoanCustomer, "customer_code", "CUS-"),
        });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting loan customers");
    }
};
exports.getCustomers = getCustomers;
/** GET /credit/customer/:id — KYC + ຄຳຮ້ອງ + ສັນຍາ + ຫຼັກຊັບ + ເປັນຜູ້ຄ້ຳໃຫ້ໃຜ */
const getCustomer = async (req, res) => {
    try {
        const c = await loanCredit_1.LoanCustomer.findByPk(Number(req.params.id), { include: [hrHelpers_1.districtInclude] });
        if (!c)
            throw new glCore_1.GlError("ບໍ່ພົບລູກຄ້າ");
        const [loans, applications, collaterals, guaranteeing] = await Promise.all([
            (0, exports.contractsWithSummary)({ customer_id: c._uuid }),
            loanCredit_1.LoanApplication.findAll({ where: { customer_id: c._uuid }, order: [["_uuid", "DESC"]] }),
            loanCredit_1.LoanCollateral.findAll({ where: { customer_id: c._uuid }, order: [["status", "ASC"], ["_uuid", "DESC"]] }),
            loanCredit_1.LoanGuarantor.findAll({ where: { customer_id: c._uuid }, attributes: ["application_id", "loan_id"], raw: true }),
        ]);
        res.status(200).json({
            data: {
                ...c.get({ plain: true }), monthly_income: num(c.monthly_income), monthly_expense: num(c.monthly_expense), credit_limit: num(c.credit_limit),
                loans,
                applications: applications.map((a) => ({ ...a.get({ plain: true }), requested_amount: num(a.requested_amount) })),
                collaterals: collaterals.map((x) => ({ ...x.get({ plain: true }), market_value: num(x.market_value), appraised_value: num(x.appraised_value) })),
                guaranteeing: guaranteeing.length,
            },
        });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting loan customer");
    }
};
exports.getCustomer = getCustomer;
/** POST /credit/customer */
const createCustomer = async (req, res) => {
    try {
        const input = parseCustomer(req.body ?? {});
        await assertUniqueId(input.id_no);
        const code = String(req.body?.customer_code ?? "").trim().slice(0, 30) || (await nextNumber(loanCredit_1.LoanCustomer, "customer_code", "CUS-"));
        if (await loanCredit_1.LoanCustomer.count({ where: { customer_code: code } }))
            throw new glCore_1.GlError(`ລະຫັດ ${code} ມີແລ້ວ`);
        const row = await loanCredit_1.LoanCustomer.create({ ...input, customer_code: code, created_by: Number((0, bansiHelpers_1.actorOf)(req)) || null });
        res.status(200).json({ message: "Successfully created customer", data: row });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error creating loan customer");
    }
};
exports.createCustomer = createCustomer;
/** PUT /credit/customer/:id */
const updateCustomer = async (req, res) => {
    try {
        const row = await loanCredit_1.LoanCustomer.findByPk(Number(req.params.id));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບລູກຄ້າ");
        const input = parseCustomer(req.body ?? {}, row);
        await assertUniqueId(input.id_no, row._uuid);
        await row.update({ ...input, updatedAt: new Date() });
        res.status(200).json({ message: "Successfully updated customer", data: row });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error updating loan customer");
    }
};
exports.updateCustomer = updateCustomer;
/** DELETE /credit/customer/:id — ສະເພາະລູກຄ້າທີ່ບໍ່ເຄີຍມີຄຳຮ້ອງ / ສັນຍາ */
const deleteCustomer = async (req, res) => {
    try {
        const row = await loanCredit_1.LoanCustomer.findByPk(Number(req.params.id));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບລູກຄ້າ");
        if ((await loanCredit_1.LoanApplication.count({ where: { customer_id: row._uuid } })) + (await loan_1.default.count({ where: { customer_id: row._uuid } }))) {
            throw new glCore_1.GlError("ລູກຄ້າມີຄຳຮ້ອງ / ສັນຍາແລ້ວ ລຶບບໍ່ໄດ້ — ປິດໃຊ້ງານແທນ");
        }
        await loanCredit_1.LoanCollateral.destroy({ where: { customer_id: row._uuid } });
        await row.destroy();
        res.status(200).json({ message: "Successfully deleted customer" });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error deleting loan customer");
    }
};
exports.deleteCustomer = deleteCustomer;
// ================= ຫຼັກຊັບຄ້ຳປະກັນ
const parseCollateral = (body, current) => {
    const pick = (key) => (body[key] !== undefined ? body[key] : current?.[key]);
    const description = String(pick("description") ?? "").trim().slice(0, 255);
    if (!description)
        throw new glCore_1.GlError("ກະລຸນາປ້ອນລາຍລະອຽດຫຼັກຊັບ");
    const appraised = num(pick("appraised_value"));
    if (!(appraised > 0))
        throw new glCore_1.GlError("ມູນຄ່າປະເມີນຕ້ອງຫຼາຍກວ່າ 0");
    return {
        collateral_type: [1, 2, 3, 4, 5, 6, 9].includes(Number(pick("collateral_type"))) ? Number(pick("collateral_type")) : 9,
        description, document_no: text(pick("document_no"), 100), owner_name: text(pick("owner_name"), 200), location: text(pick("location"), 255),
        market_value: num(pick("market_value")), appraised_value: appraised,
        appraisal_date: (0, bansiHelpers_1.toDateOnly)(pick("appraisal_date")), appraiser: text(pick("appraiser"), 150),
        insurance_expiry: (0, bansiHelpers_1.toDateOnly)(pick("insurance_expiry")), storage: text(pick("storage"), 150),
        received_date: (0, bansiHelpers_1.toDateOnly)(pick("received_date")), note: text(pick("note"), 255),
    };
};
/** ຫຼັກຊັບທີ່ຜູກກັບສັນຍາທີ່ຍັງບໍ່ປິດ ຫຼື ຄຳຮ້ອງທີ່ຍັງດຳເນີນ = ສົ່ງຄືນ / ລຶບ ບໍ່ໄດ້ */
const collateralInUse = async (c) => {
    if (c.loan_id) {
        const loan = await loan_1.default.findByPk(c.loan_id);
        if (loan) {
            const { summary } = (0, loanController_1.summarize)(loan, await (0, loanController_1.installmentsOf)(loan._uuid), (0, loanController_1.paymentsOf)(await loan_1.LoanPayment.findAll({ where: { loan_id: loan._uuid, status: ACTIVE } })));
            if (!summary.closed && !loan.closed_date)
                return `ສັນຍາ ${loan.loan_code} ຍັງຈ່າຍບໍ່ຄົບ`;
        }
    }
    if (c.application_id && (await loanCredit_1.LoanApplication.count({ where: { _uuid: c.application_id, status: [exports.APP.DRAFT, exports.APP.PENDING, exports.APP.APPROVED] } }))) {
        return "ຜູກກັບຄຳຮ້ອງທີ່ຍັງດຳເນີນຢູ່";
    }
    return null;
};
/** POST /credit/collateral { customer_id, … } */
const createCollateral = async (req, res) => {
    try {
        const customer = await loanCredit_1.LoanCustomer.findByPk(Number(req.body?.customer_id));
        if (!customer)
            throw new glCore_1.GlError("ບໍ່ພົບລູກຄ້າ");
        const row = await loanCredit_1.LoanCollateral.create({
            ...parseCollateral(req.body ?? {}), customer_id: customer._uuid, status: HELD,
            collateral_code: await nextNumber(loanCredit_1.LoanCollateral, "collateral_code", "COL-"),
        });
        res.status(200).json({ message: "Successfully created collateral", data: row });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error creating collateral");
    }
};
exports.createCollateral = createCollateral;
/** PUT /credit/collateral/:id — ແກ້ລາຍລະອຽດ; { status: 2 } = ສົ່ງຄືນ (ສັນຍາປິດແລ້ວ), { status: 3 } = ຍຶດ */
const updateCollateral = async (req, res) => {
    try {
        const row = await loanCredit_1.LoanCollateral.findByPk(Number(req.params.id));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຫຼັກຊັບ");
        if (req.body?.status !== undefined) {
            const status = [1, 2, 3].includes(Number(req.body.status)) ? Number(req.body.status) : HELD;
            if (status === RETURNED) {
                const busy = await collateralInUse(row);
                if (busy)
                    throw new glCore_1.GlError(`ສົ່ງຄືນບໍ່ໄດ້: ${busy}`);
            }
            await row.update({ status, returned_date: status === RETURNED ? (0, bansiHelpers_1.toDateOnly)(req.body.date) ?? (0, journalHelpers_1.todayLao)() : null, updatedAt: new Date() });
        }
        else {
            await row.update({ ...parseCollateral(req.body ?? {}, row), updatedAt: new Date() });
        }
        res.status(200).json({ message: "Successfully updated collateral", data: row });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error updating collateral");
    }
};
exports.updateCollateral = updateCollateral;
/** DELETE /credit/collateral/:id — ສະເພາະທີ່ບໍ່ໄດ້ໃຊ້ຄ້ຳສັນຍາ / ຄຳຮ້ອງ ທີ່ຍັງເປີດ */
const deleteCollateral = async (req, res) => {
    try {
        const row = await loanCredit_1.LoanCollateral.findByPk(Number(req.params.id));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຫຼັກຊັບ");
        const busy = await collateralInUse(row);
        if (busy || row.loan_id)
            throw new glCore_1.GlError(`ລຶບບໍ່ໄດ້: ${busy ?? "ເຄີຍໃຊ້ຄ້ຳສັນຍາແລ້ວ"}`);
        await row.destroy();
        res.status(200).json({ message: "Successfully deleted collateral" });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error deleting collateral");
    }
};
exports.deleteCollateral = deleteCollateral;
const parseGuarantors = (list) => (Array.isArray(list) ? list : []).map((g) => ({
    customer_id: Number(g?.customer_id) || null,
    full_name: String(g?.full_name ?? "").trim().slice(0, 200),
    relationship: text(g?.relationship, 100), id_type: [1, 2, 3, 4].includes(Number(g?.id_type)) ? Number(g.id_type) : 1,
    id_no: text(g?.id_no, 50), phone: text(g?.phone, 50), address: text(g?.address, 255), occupation: text(g?.occupation, 150),
    monthly_income: num(g?.monthly_income), guarantee_amount: num(g?.guarantee_amount), note: text(g?.note, 255),
})).filter((g) => g.full_name);
/** ຕົວຢ່າງຕາຕະລາງ + ຍອດຜ່ອນຕໍ່ເດືອນ ຂອງເງື່ອນໄຂ */
const scheduleOf = (amount, term, product, rate, decimals, start, firstDue) => {
    const days = Number(product.frequency_days) || null;
    const months = Number(product.frequency_months) || 1;
    const first = firstDue ?? (days ? (0, moment_1.default)(start).add(days, "days") : (0, moment_1.default)(start).add(months, "months")).format("YYYY-MM-DD");
    const terms = {
        principal: amount, annual_rate: rate, method: Number(product.method), day_basis: Number(product.day_basis),
        frequency_months: months, frequency_days: days, term, start_date: start, first_due_date: first,
    };
    const error = (0, loanSchedule_1.termsError)(terms);
    if (error)
        throw new glCore_1.GlError(error);
    const rows = (0, loanSchedule_1.buildSchedule)(terms, decimals);
    const peak = Math.max(...rows.map((r) => r.payment));
    return { rows, terms, monthly: (0, loanSchedule_1.roundTo)(monthlyOf(peak, months, days), decimals) };
};
/**
 * ກວດຄຳຮ້ອງຕາມຜະລິດຕະພັນ ແລະ ລູກຄ້າ: ປະເພດຜູ້ກູ້, ວົງເງິນ / ງວດ, ບັນຊີດຳ, ວົງເງິນຂອງລູກຄ້າ, ຫຼັກຊັບ + LTV,
 * ຜູ້ຄ້ຳ, ອັດຕາສ່ວນໜີ້ຕໍ່ລາຍຮັບ. strict = ຕອນສົ່ງພິຈາລະນາ / ອະນຸມັດ (ຮ່າງເກັບໄດ້ເຖິງຍັງບໍ່ຄົບ)
 */
const checkApplication = async (app, strict, t) => {
    const customer = await loanCredit_1.LoanCustomer.findByPk(app.customer_id, { transaction: t });
    if (!customer || Number(customer.status) !== 1)
        throw new glCore_1.GlError("ກະລຸນາເລືອກລູກຄ້າ (ໃຊ້ງານຢູ່)");
    if (Number(customer.blacklisted) === 1)
        throw new glCore_1.GlError(`${customer.full_name} ຢູ່ໃນບັນຊີດຳ — ${customer.blacklist_reason ?? ""}`.trim());
    const product = await loanCredit_1.LoanProduct.findByPk(app.product_id, { transaction: t });
    if (!product)
        throw new glCore_1.GlError("ກະລຸນາເລືອກຜະລິດຕະພັນ");
    if (Number(product.borrower_type) !== 3 && Number(product.borrower_type) !== Number(customer.customer_type)) {
        throw new glCore_1.GlError(`${product.name_la} ສຳລັບ${Number(product.borrower_type) === 1 ? "ບຸກຄົນ" : "ນິຕິບຸກຄົນ"}ເທົ່ານັ້ນ`);
    }
    const decimals = await (0, loanController_1.currencyDecimals)(product.currency_id, t);
    const issues = [];
    if (!(app.amount >= num(product.min_amount) && app.amount <= num(product.max_amount))) {
        issues.push(`ວົງເງິນຂອງ ${product.name_la}: ${num(product.min_amount).toLocaleString("en-US")} – ${num(product.max_amount).toLocaleString("en-US")}`);
    }
    if (!(app.term >= product.min_term && app.term <= product.max_term))
        issues.push(`ຈຳນວນງວດຂອງ ${product.name_la}: ${product.min_term} – ${product.max_term}`);
    // ວົງເງິນຂອງລູກຄ້າ = ຍອດຄ້າງຂອງສັນຍາທີ່ຍັງເປີດ + ຍອດນີ້
    if (num(customer.credit_limit) > 0) {
        const open = (await (0, exports.contractsWithSummary)({ customer_id: customer._uuid })).filter((l) => !l.closed);
        const exposure = (0, glCore_1.round2)(open.reduce((n, l) => n + l.outstanding, 0) + app.amount);
        if (exposure > num(customer.credit_limit) + 0.004) {
            issues.push(`ເກີນວົງເງິນຂອງລູກຄ້າ (${num(customer.credit_limit).toLocaleString("en-US")}) — ລວມຍອດຄ້າງ ${exposure.toLocaleString("en-US")}`);
        }
    }
    const collaterals = app.collateralIds.length
        ? await loanCredit_1.LoanCollateral.findAll({ where: { _uuid: app.collateralIds, customer_id: customer._uuid, status: HELD }, transaction: t })
        : [];
    if (collaterals.length !== app.collateralIds.length)
        throw new glCore_1.GlError("ຫຼັກຊັບທີ່ເລືອກບໍ່ແມ່ນຂອງລູກຄ້າຄົນນີ້ ຫຼື ສົ່ງຄືນແລ້ວ");
    for (const c of collaterals) {
        if (c.application_id && c.application_id !== app.applicationId
            && (await loanCredit_1.LoanApplication.count({ where: { _uuid: c.application_id, status: [exports.APP.DRAFT, exports.APP.PENDING, exports.APP.APPROVED] }, transaction: t }))) {
            throw new glCore_1.GlError(`ຫຼັກຊັບ "${c.description}" ໃຊ້ຄ້ຳຄຳຮ້ອງອື່ນຢູ່`);
        }
        if (c.loan_id && (await collateralInUse(c)))
            throw new glCore_1.GlError(`ຫຼັກຊັບ "${c.description}" ຍັງຄ້ຳສັນຍາອື່ນຢູ່`);
    }
    const collateralValue = (0, glCore_1.round2)(collaterals.reduce((n, c) => n + num(c.appraised_value), 0));
    if (Number(product.require_collateral) === 1 && !collaterals.length)
        issues.push(`${product.name_la} ຕ້ອງມີຫຼັກຊັບຄ້ຳປະກັນ`);
    const ltv = collateralValue > 0 ? (0, glCore_1.round2)((app.amount / collateralValue) * 100) : null;
    if (Number(product.max_ltv) > 0 && collaterals.length && ltv > Number(product.max_ltv) + 0.004) {
        issues.push(`LTV ${ltv}% ເກີນ ${Number(product.max_ltv)}% (ກູ້ໄດ້ສູງສຸດ ${(0, glCore_1.round2)((collateralValue * Number(product.max_ltv)) / 100).toLocaleString("en-US")})`);
    }
    if (Number(product.require_guarantor) === 1 && !app.guarantors)
        issues.push(`${product.name_la} ຕ້ອງມີຜູ້ຄ້ຳປະກັນ`);
    const { monthly } = scheduleOf(app.amount, app.term, product, app.rate, decimals, (0, journalHelpers_1.todayLao)());
    const income = num(customer.monthly_income);
    const debtRatio = income > 0 ? (0, glCore_1.round2)((monthly / income) * 100) : null;
    if (Number(product.max_debt_ratio) > 0 && (debtRatio === null || debtRatio > Number(product.max_debt_ratio) + 0.004)) {
        issues.push(debtRatio === null
            ? "ຍັງບໍ່ມີລາຍຮັບຂອງລູກຄ້າ — ຄິດອັດຕາສ່ວນໜີ້ຕໍ່ລາຍຮັບບໍ່ໄດ້"
            : `ອັດຕາສ່ວນໜີ້ຕໍ່ລາຍຮັບ ${debtRatio}% ເກີນເພດານ ${Number(product.max_debt_ratio)}%`);
    }
    if (strict && issues.length)
        throw new glCore_1.GlError(issues.join(" · "));
    return { customer, product, collaterals, collateralValue, ltv, debtRatio, monthly, decimals, issues };
};
const presentApplication = (a, extra = {}) => ({
    ...a.get({ plain: true }),
    requested_amount: num(a.requested_amount), annual_rate: Number(a.annual_rate), item_price: num(a.item_price), down_payment: num(a.down_payment),
    debt_ratio: a.debt_ratio === null ? null : Number(a.debt_ratio),
    approved_amount: a.approved_amount === null ? null : num(a.approved_amount), approved_rate: a.approved_rate === null ? null : Number(a.approved_rate),
    ...extra,
});
/** GET /credit/application — ທຸກຄຳຮ້ອງ (ລູກຄ້າ, ຜະລິດຕະພັນ, ຂັ້ນອະນຸມັດ) */
const getApplications = async (_req, res) => {
    try {
        const [apps, customers, products, loans] = await Promise.all([
            loanCredit_1.LoanApplication.findAll({ order: [["_uuid", "DESC"]] }),
            loanCredit_1.LoanCustomer.findAll({ attributes: ["_uuid", "customer_code", "full_name", "phone"], raw: true }),
            loanCredit_1.LoanProduct.findAll({ attributes: ["_uuid", "product_code", "name_la", "approval_levels"], raw: true }),
            loan_1.default.findAll({ where: { application_id: { [sequelize_1.Op.ne]: null } }, attributes: ["_uuid", "loan_code", "application_id"], raw: true }),
        ]);
        const assignees = await (0, creditPenalty_1.userNames)(apps.filter((a) => Number(a.status) === exports.APP.PENDING).map((a) => a.assigned_to));
        res.status(200).json({
            data: apps.map((a) => {
                const c = customers.find((x) => x._uuid === a.customer_id);
                const p = products.find((x) => x._uuid === a.product_id);
                return presentApplication(a, {
                    customer: c ? { _uuid: c._uuid, code: c.customer_code, name: c.full_name, phone: c.phone } : null,
                    product: p ? { _uuid: p._uuid, code: p.product_code, name: p.name_la, approval_levels: p.approval_levels } : null,
                    loan_code: loans.find((l) => l.application_id === a._uuid)?.loan_code ?? null,
                    assigned_name: a.assigned_to ? assignees.get(Number(a.assigned_to)) ?? null : null,
                });
            }),
            next_no: await nextNumber(loanCredit_1.LoanApplication, "application_no", "APP-"),
        });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting applications");
    }
};
exports.getApplications = getApplications;
/** GET /credit/application/:id — ຄຳຮ້ອງ + ລູກຄ້າ + ຜະລິດຕະພັນ + ຕາຕະລາງຕົວຢ່າງ + ຫຼັກຊັບ + ຜູ້ຄ້ຳ + ປະຫວັດອະນຸມັດ + ຜົນກວດ */
/**
 * ຜູ້ທີ່ພິຈາລະນາຂັ້ນຕໍ່ໄປໄດ້ (ສະແດງໃນຄຳຮ້ອງ ໃຫ້ຮູ້ວ່າລໍໃຜ — decide ກວດສິດເອງ): ຜູ້ໃຊ້ທີ່ເປີດໃຊ້ ແລະ ມີສິດແກ້ໄຂ,
 * ບໍ່ແມ່ນຄົນສ້າງ, ບໍ່ແມ່ນຄົນທີ່ອະນຸມັດຂັ້ນກ່ອນໃນຮອບນີ້ (maker-checker), ແລະ ເຂົ້າເມນູ ຄຳຮ້ອງຂໍກູ້ ໄດ້ (menu_access)
 */
const nextApprovers = async (a, approvals) => {
    const excluded = new Set([
        Number(a.created_by) || 0,
        ...approvals.filter((x) => Number(x.decision) === DECISION.APPROVE && Number(x.level) <= Number(a.approval_level)).map((x) => Number(x.approver_id)),
    ]);
    const [menu, users] = await Promise.all([
        mainMenuModel_1.default.findOne({ where: { types: 2, path: "/credit/applications" }, attributes: ["_uuid"] }),
        userModel_1.default.findAll({ where: { status: 1, updates: 1 }, attributes: ["user_uuid", "user_name", "menu_access"], order: [["user_name", "ASC"]] }),
    ]);
    return users
        .filter((u) => !excluded.has(Number(u.user_uuid)))
        .filter((u) => {
        const allowed = (0, menuController_1.readMenuAccess)(u.menu_access);
        return !allowed || !menu || allowed.includes(Number(menu._uuid));
    })
        .map((u) => ({ _uuid: Number(u.user_uuid), name: u.user_name }));
};
const getApplication = async (req, res) => {
    try {
        const a = await loanCredit_1.LoanApplication.findByPk(Number(req.params.id));
        if (!a)
            throw new glCore_1.GlError("ບໍ່ພົບຄຳຮ້ອງ");
        const [customer, product, collaterals, guarantors, approvals, currencies] = await Promise.all([
            loanCredit_1.LoanCustomer.findByPk(a.customer_id, { include: [hrHelpers_1.districtInclude] }),
            loanCredit_1.LoanProduct.findByPk(a.product_id),
            loanCredit_1.LoanCollateral.findAll({ where: { application_id: a._uuid } }),
            loanCredit_1.LoanGuarantor.findAll({ where: { application_id: a._uuid } }),
            loanCredit_1.LoanApproval.findAll({ where: { application_id: a._uuid }, order: [["_uuid", "ASC"]] }),
            (0, loanController_1.currencyMap)(),
        ]);
        const users = await (0, creditPenalty_1.userNames)([
            ...approvals.map((x) => x.approver_id), ...approvals.map((x) => x.forward_to), a.created_by, a.assigned_to, a.assigned_by,
        ]);
        const pending = Number(a.status) === exports.APP.PENDING;
        const lastForward = [...approvals].reverse().find((x) => Number(x.decision) === creditRouting_1.FORWARD);
        const amount = a.approved_amount !== null ? num(a.approved_amount) : num(a.requested_amount);
        const term = a.approved_term ?? a.requested_term;
        const rate = a.approved_rate !== null ? Number(a.approved_rate) : Number(a.annual_rate);
        let check = null;
        try {
            check = await checkApplication({
                customer_id: a.customer_id, product_id: a.product_id, amount, term, rate,
                collateralIds: collaterals.filter((c) => Number(c.status) === HELD).map((c) => c._uuid), guarantors: guarantors.length, applicationId: a._uuid,
            }, false);
        }
        catch (e) {
            check = { issues: [e.message] };
        }
        const schedule = product ? scheduleOf(amount, term, product, rate, await (0, loanController_1.currencyDecimals)(product.currency_id), (0, journalHelpers_1.todayLao)()) : null;
        const currency = product?.currency_id ? currencies.get(Number(product.currency_id)) : null;
        const loan = a.loan_id ? await loan_1.default.findByPk(a.loan_id, { attributes: ["_uuid", "loan_code"] }) : null;
        res.status(200).json({
            data: presentApplication(a, {
                customer: customer && { ...customer.get({ plain: true }), monthly_income: num(customer.monthly_income), monthly_expense: num(customer.monthly_expense), credit_limit: num(customer.credit_limit) },
                product: product && presentProduct(product),
                currency: currency ? { _id: currency._id, name: currency.name, genus: currency.genus } : null,
                collaterals: collaterals.map((c) => ({ ...c.get({ plain: true }), market_value: num(c.market_value), appraised_value: num(c.appraised_value) })),
                guarantors: guarantors.map((g) => ({ ...g.get({ plain: true }), monthly_income: num(g.monthly_income), guarantee_amount: num(g.guarantee_amount) })),
                approvals: approvals.map((x) => ({
                    ...x.get({ plain: true }), approved_amount: x.approved_amount === null ? null : num(x.approved_amount),
                    approved_rate: x.approved_rate === null ? null : Number(x.approved_rate), approver_name: users.get(Number(x.approver_id)) ?? null,
                    forward_name: x.forward_to ? users.get(Number(x.forward_to)) ?? null : null,
                })),
                created_by_name: users.get(Number(a.created_by)) ?? null,
                // ລໍໃຜ: ສົ່ງໃຫ້ຄົນໃດຄົນໜຶ່ງ (assigned) ຫຼື ຄຳຮ້ອງເກົ່າທີ່ບໍ່ໄດ້ກຳນົດ → ທຸກຄົນທີ່ມີສິດ (approvers)
                assigned: pending && a.assigned_to ? {
                    to: Number(a.assigned_to), to_name: users.get(Number(a.assigned_to)) ?? null, by: Number(a.assigned_by) || null,
                    by_name: users.get(Number(a.assigned_by)) ?? null, at: a.assigned_at, mode: lastForward ? Number(lastForward.forward_mode) || null : null,
                } : null,
                approvers: pending && !a.assigned_to ? await nextApprovers(a, approvals) : null,
                check: { issues: check?.issues ?? [], ltv: check?.ltv ?? null, debt_ratio: check?.debtRatio ?? null, monthly: check?.monthly ?? null, collateral_value: check?.collateralValue ?? 0 },
                schedule: schedule?.rows ?? [],
                fee: product ? feeOf(product, amount, await (0, loanController_1.currencyDecimals)(product.currency_id)) : 0,
                loan: loan && { _uuid: loan._uuid, loan_code: loan.loan_code },
            }),
        });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting application");
    }
};
exports.getApplication = getApplication;
/** ຄ່າທຳນຽມເປີດສິນເຊື່ອ = % ຂອງຍອດ + ຈຳນວນຄົງທີ່ */
const feeOf = (p, amount, decimals) => (0, loanSchedule_1.roundTo)((amount * Number(p.upfront_fee_rate)) / 100 + num(p.upfront_fee_fixed), decimals);
/** ຄ່າຈາກຟອມຄຳຮ້ອງ */
const applicationValues = (body, current) => {
    const pick = (key) => (body[key] !== undefined ? body[key] : current?.[key]);
    return {
        customer_id: Number(pick("customer_id")),
        product_id: Number(pick("product_id")),
        officer_id: Number(pick("officer_id")) || null,
        apply_date: (0, bansiHelpers_1.toDateOnly)(pick("apply_date")) ?? (0, journalHelpers_1.todayLao)(),
        requested_amount: num(pick("requested_amount")),
        requested_term: Math.round(Number(pick("requested_term")) || 0),
        annual_rate: body.annual_rate !== undefined && body.annual_rate !== "" ? Number(body.annual_rate) : null,
        purpose: text(pick("purpose"), 255), repayment_source: text(pick("repayment_source"), 255),
        item_description: text(pick("item_description"), 255), item_price: num(pick("item_price")), down_payment: num(pick("down_payment")),
        note: text(pick("note"), 255),
    };
};
/** ຜູກຫຼັກຊັບ + ບັນທຶກຜູ້ຄ້ຳ ຂອງຄຳຮ້ອງ (ແທນຂອງເກົ່າ) */
const saveApplicationLinks = async (applicationId, collateralIds, guarantors, t) => {
    await loanCredit_1.LoanCollateral.update({ application_id: null }, { where: { application_id: applicationId, _uuid: { [sequelize_1.Op.notIn]: collateralIds.concat(0) } }, transaction: t });
    if (collateralIds.length)
        await loanCredit_1.LoanCollateral.update({ application_id: applicationId }, { where: { _uuid: collateralIds }, transaction: t });
    if (guarantors) {
        await loanCredit_1.LoanGuarantor.destroy({ where: { application_id: applicationId, loan_id: null }, transaction: t });
        if (guarantors.length)
            await loanCredit_1.LoanGuarantor.bulkCreate(guarantors.map((g) => ({ ...g, application_id: applicationId, status: 1 })), { transaction: t });
    }
};
/** POST /credit/application — ສ້າງຄຳຮ້ອງ (ຮ່າງ); submit = true → ສົ່ງພິຈາລະນາທັນທີ */
const createApplication = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const body = req.body ?? {};
        const values = applicationValues(body);
        const product = await loanCredit_1.LoanProduct.findByPk(values.product_id, { transaction: t });
        if (!product || Number(product.status) !== 1)
            throw new glCore_1.GlError("ກະລຸນາເລືອກຜະລິດຕະພັນ (ທີ່ເປີດໃຊ້)");
        const rate = values.annual_rate ?? Number(product.annual_rate);
        const collateralIds = Array.isArray(body.collateral_ids) ? [...new Set(body.collateral_ids.map(Number).filter(Boolean))] : [];
        const guarantors = parseGuarantors(body.guarantors);
        const submit = !!body.submit;
        const check = await checkApplication({ ...values, amount: values.requested_amount, term: values.requested_term, rate, collateralIds, guarantors: guarantors.length }, submit, t);
        const row = await loanCredit_1.LoanApplication.create({
            ...values, annual_rate: rate, application_no: await nextNumber(loanCredit_1.LoanApplication, "application_no", "APP-", t),
            currency_id: product.currency_id, method: product.method, frequency_months: product.frequency_months, frequency_days: product.frequency_days,
            debt_ratio: check.debtRatio, status: submit ? exports.APP.PENDING : exports.APP.DRAFT, created_by: Number((0, bansiHelpers_1.actorOf)(req)) || null,
        }, { transaction: t });
        await saveApplicationLinks(row._uuid, collateralIds, guarantors, t);
        if (submit)
            await (0, creditRouting_1.assignRoute)(row, await (0, creditRouting_1.resolveRoute)(body.route, row, Number((0, bansiHelpers_1.actorOf)(req)) || 0, t, 1), 1, Number((0, bansiHelpers_1.actorOf)(req)) || 0, null, t);
        await t.commit();
        if (submit)
            void (0, creditRouting_1.notifyAssignee)(row, 1, Number(product.approval_levels), Number((0, bansiHelpers_1.actorOf)(req)) || 0, { customer: check.customer?.full_name, amount: `₭ ${values.requested_amount.toLocaleString("en-US")}` });
        res.status(200).json({ message: "Successfully created application", data: row, issues: check.issues });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error creating application");
    }
};
exports.createApplication = createApplication;
/** PUT /credit/application/:id — ແກ້ໄດ້ສະເພາະຮ່າງ; submit = true → ສົ່ງພິຈາລະນາ */
const updateApplication = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const row = await loanCredit_1.LoanApplication.findByPk(Number(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຄຳຮ້ອງ");
        if (Number(row.status) !== exports.APP.DRAFT)
            throw new glCore_1.GlError("ແກ້ໄດ້ສະເພາະຄຳຮ້ອງທີ່ເປັນຮ່າງ (ສົ່ງກັບໃຫ້ແກ້ໄຂກ່ອນ)");
        const body = req.body ?? {};
        const values = applicationValues(body, row);
        const product = await loanCredit_1.LoanProduct.findByPk(values.product_id, { transaction: t });
        if (!product)
            throw new glCore_1.GlError("ກະລຸນາເລືອກຜະລິດຕະພັນ");
        const rate = values.annual_rate ?? (values.product_id !== row.product_id ? Number(product.annual_rate) : Number(row.annual_rate));
        const collateralIds = body.collateral_ids !== undefined
            ? [...new Set(body.collateral_ids.map(Number).filter(Boolean))]
            : (await loanCredit_1.LoanCollateral.findAll({ where: { application_id: row._uuid }, transaction: t })).map((c) => c._uuid);
        const guarantors = body.guarantors !== undefined ? parseGuarantors(body.guarantors) : null;
        const guarantorCount = guarantors ? guarantors.length : await loanCredit_1.LoanGuarantor.count({ where: { application_id: row._uuid }, transaction: t });
        const submit = !!body.submit;
        const check = await checkApplication({
            ...values, amount: values.requested_amount, term: values.requested_term, rate, collateralIds, guarantors: guarantorCount, applicationId: row._uuid,
        }, submit, t);
        await row.update({
            ...values, annual_rate: rate, currency_id: product.currency_id, method: product.method,
            frequency_months: product.frequency_months, frequency_days: product.frequency_days, debt_ratio: check.debtRatio,
            status: submit ? exports.APP.PENDING : exports.APP.DRAFT, updatedAt: new Date(),
        }, { transaction: t });
        await saveApplicationLinks(row._uuid, collateralIds, guarantors, t);
        if (submit)
            await (0, creditRouting_1.assignRoute)(row, await (0, creditRouting_1.resolveRoute)(body.route, row, Number((0, bansiHelpers_1.actorOf)(req)) || 0, t, 1), 1, Number((0, bansiHelpers_1.actorOf)(req)) || 0, null, t);
        await t.commit();
        if (submit)
            void (0, creditRouting_1.notifyAssignee)(row, 1, Number(product.approval_levels), Number((0, bansiHelpers_1.actorOf)(req)) || 0, { customer: check.customer?.full_name, amount: `₭ ${values.requested_amount.toLocaleString("en-US")}` });
        res.status(200).json({ message: "Successfully updated application", data: row, issues: check.issues });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error updating application");
    }
};
exports.updateApplication = updateApplication;
/**
 * POST /credit/application/:id/decide { decision: 1 ອະນຸມັດ | 2 ປະຕິເສດ | 3 ສົ່ງກັບແກ້ໄຂ, approved_amount?, approved_term?, approved_rate?, comment? }
 * maker-checker: ຄົນສ້າງຄຳຮ້ອງ ອະນຸມັດຂອງຕົນເອງບໍ່ໄດ້ ແລະ ຄົນດຽວອະນຸມັດສອງຂັ້ນບໍ່ໄດ້.
 * ອະນຸມັດຄົບຈຳນວນຂັ້ນຂອງຜະລິດຕະພັນ → ອະນຸມັດແລ້ວ (ເງື່ອນໄຂຂອງຂັ້ນສຸດທ້າຍ)
 */
const decideApplication = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const row = await loanCredit_1.LoanApplication.findByPk(Number(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຄຳຮ້ອງ");
        if (Number(row.status) !== exports.APP.PENDING)
            throw new glCore_1.GlError("ພິຈາລະນາໄດ້ສະເພາະຄຳຮ້ອງທີ່ລໍຖ້າພິຈາລະນາ");
        const actorId = Number((0, bansiHelpers_1.actorOf)(req)) || 0;
        if (actorId && actorId === Number(row.created_by))
            throw new glCore_1.GlError("ຄົນສ້າງຄຳຮ້ອງ ພິຈາລະນາຄຳຮ້ອງຂອງຕົນເອງບໍ່ໄດ້ (maker-checker)");
        if (row.assigned_to && Number(row.assigned_to) !== actorId) {
            const who = (await (0, creditPenalty_1.userNames)([row.assigned_to])).get(Number(row.assigned_to));
            throw new glCore_1.GlError(`ຄຳຮ້ອງນີ້ສົ່ງໃຫ້ ${who ?? "ຄົນອື່ນ"} ພິຈາລະນາ — ຜູ້ສົ່ງປ່ຽນຜູ້ພິຈາລະນາໄດ້`);
        }
        const decision = Number(req.body?.decision);
        if (![DECISION.APPROVE, DECISION.REJECT, DECISION.RETURN].includes(decision))
            throw new glCore_1.GlError("ກະລຸນາເລືອກຜົນການພິຈາລະນາ");
        const comment = text(req.body?.comment, 500);
        if (decision !== DECISION.APPROVE && !comment)
            throw new glCore_1.GlError("ກະລຸນາບອກເຫດຜົນ");
        const level = Number(row.approval_level) + 1;
        const product = await loanCredit_1.LoanProduct.findByPk(row.product_id, { transaction: t });
        if (!product)
            throw new glCore_1.GlError("ບໍ່ພົບຜະລິດຕະພັນ");
        let next = null;
        if (decision === DECISION.APPROVE) {
            if (await loanCredit_1.LoanApproval.count({ where: { application_id: row._uuid, approver_id: actorId, decision: DECISION.APPROVE, level: { [sequelize_1.Op.lte]: row.approval_level } }, transaction: t })) {
                throw new glCore_1.GlError("ທ່ານອະນຸມັດຂັ້ນກ່ອນແລ້ວ — ຂັ້ນຕໍ່ໄປຕ້ອງເປັນຄົນອື່ນ");
            }
            const prev = row.approved_amount !== null ? num(row.approved_amount) : num(row.requested_amount);
            const amount = req.body?.approved_amount !== undefined && req.body.approved_amount !== "" ? num(req.body.approved_amount) : prev;
            const term = req.body?.approved_term !== undefined && req.body.approved_term !== "" ? Math.round(Number(req.body.approved_term)) : row.approved_term ?? row.requested_term;
            const rate = req.body?.approved_rate !== undefined && req.body.approved_rate !== "" ? Number(req.body.approved_rate)
                : row.approved_rate !== null ? Number(row.approved_rate) : Number(row.annual_rate);
            if (amount > num(row.requested_amount) + 0.004)
                throw new glCore_1.GlError("ຍອດອະນຸມັດຕ້ອງບໍ່ເກີນຍອດທີ່ຂໍ");
            const collateralIds = (await loanCredit_1.LoanCollateral.findAll({ where: { application_id: row._uuid, status: HELD }, transaction: t })).map((c) => c._uuid);
            const guarantors = await loanCredit_1.LoanGuarantor.count({ where: { application_id: row._uuid }, transaction: t });
            await checkApplication({ customer_id: row.customer_id, product_id: row.product_id, amount, term, rate, collateralIds, guarantors, applicationId: row._uuid }, true, t);
            // ຂັ້ນສຸດທ້າຍ: ວົງເງິນອະນຸມັດຂອງຜູ້ອະນຸມັດ (ກີບ) ຕ້ອງພໍກັບຍອດ — ບໍ່ພໍ = ສົ່ງຕໍ່ໃຫ້ຜູ້ທີ່ມີວົງເງິນສູງກວ່າ
            if (level >= Number(product.approval_levels)) {
                const me = await userModel_1.default.findByPk(actorId, { attributes: ["credit_approve_limit"], transaction: t });
                const limit = me?.credit_approve_limit === null || me?.credit_approve_limit === undefined ? null : Number(me.credit_approve_limit);
                const amountLak = await (0, creditRouting_1.lakOf)(amount, product.currency_id, t);
                if (limit !== null && amountLak > limit + 0.004) {
                    throw new glCore_1.GlError(`ວົງເງິນອະນຸມັດຂອງທ່ານ ${limit.toLocaleString("en-US")} ກີບ ບໍ່ພໍກັບຍອດ ${amountLak.toLocaleString("en-US")} ກີບ — ສົ່ງຕໍ່ໃຫ້ຜູ້ທີ່ມີວົງເງິນສູງກວ່າ`);
                }
            }
            await loanCredit_1.LoanApproval.create({ application_id: row._uuid, level, approver_id: actorId, decision, approved_amount: amount, approved_term: term, approved_rate: rate, comment }, { transaction: t });
            const done = level >= Number(product.approval_levels);
            await row.update({
                approval_level: level, approved_amount: amount, approved_term: term, approved_rate: rate,
                status: done ? exports.APP.APPROVED : exports.APP.PENDING, assigned_to: null, assigned_by: null, assigned_at: null, updatedAt: new Date(),
            }, { transaction: t });
            // ຍັງມີຂັ້ນຕໍ່ໄປ → ຜູ້ອະນຸມັດຂັ້ນນີ້ສົ່ງຕໍ່ (ອັດຕະໂນມັດ / ເລືອກຄົນທີ່ຕຳແໜ່ງສູງກວ່າຕົນ)
            if (!done) {
                await (0, creditRouting_1.assignRoute)(row, await (0, creditRouting_1.resolveRoute)(req.body?.route, row, actorId, t, level + 1), level + 1, actorId, null, t);
                next = { level: level + 1, levels: Number(product.approval_levels), amount };
            }
        }
        else {
            await loanCredit_1.LoanApproval.create({ application_id: row._uuid, level, approver_id: actorId, decision, comment }, { transaction: t });
            await row.update(decision === DECISION.REJECT
                ? { status: exports.APP.REJECTED, reject_reason: comment, assigned_to: null, assigned_by: null, assigned_at: null, updatedAt: new Date() }
                : { status: exports.APP.DRAFT, approval_level: 0, approved_amount: null, approved_term: null, approved_rate: null, assigned_to: null, assigned_by: null, assigned_at: null, updatedAt: new Date() }, { transaction: t });
            if (decision === DECISION.REJECT)
                await loanCredit_1.LoanCollateral.update({ application_id: null }, { where: { application_id: row._uuid }, transaction: t });
        }
        await t.commit();
        if (next) {
            const customer = await loanCredit_1.LoanCustomer.findByPk(row.customer_id, { attributes: ["full_name"] });
            void (0, creditRouting_1.notifyAssignee)(row, next.level, next.levels, actorId, { customer: customer?.full_name, amount: `₭ ${next.amount.toLocaleString("en-US")}` });
        }
        res.status(200).json({ message: "Successfully recorded decision", data: { status: row.status, approval_level: row.approval_level } });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error recording decision");
    }
};
exports.decideApplication = decideApplication;
/** POST /credit/application/:id/cancel { comment } — ຍົກເລີກ (ກ່ອນປ່ອຍກູ້) */
const cancelApplication = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const row = await loanCredit_1.LoanApplication.findByPk(Number(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຄຳຮ້ອງ");
        if (![exports.APP.DRAFT, exports.APP.PENDING, exports.APP.APPROVED].includes(Number(row.status)))
            throw new glCore_1.GlError("ຍົກເລີກໄດ້ສະເພາະກ່ອນປ່ອຍກູ້");
        await row.update({ status: exports.APP.CANCELLED, note: text(req.body?.comment, 255) ?? row.note, assigned_to: null, assigned_by: null, assigned_at: null, updatedAt: new Date() }, { transaction: t });
        await loanCredit_1.LoanCollateral.update({ application_id: null }, { where: { application_id: row._uuid }, transaction: t });
        await t.commit();
        res.status(200).json({ message: "Successfully cancelled application" });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error cancelling application");
    }
};
exports.cancelApplication = cancelApplication;
/**
 * POST /credit/application/:id/route { route: { mode: "auto" | "manual", to? }, comment? } — ປ່ຽນ / ສົ່ງຕໍ່ຜູ້ພິຈາລະນາຂັ້ນທີ່ລໍຢູ່.
 * ຜູ້ສົ່ງ (assigned_by) ປ່ຽນຄົນໄດ້; ຄົນທີ່ຖືກສົ່ງໃຫ້ສົ່ງຕໍ່ໃຫ້ຄົນທີ່ຕຳແໜ່ງສູງກວ່າຕົນໄດ້; ຄຳຮ້ອງທີ່ບໍ່ໄດ້ກຳນົດຄົນ = ຜູ້ສ້າງສົ່ງໄດ້
 */
const routeApplication = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const row = await loanCredit_1.LoanApplication.findByPk(Number(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຄຳຮ້ອງ");
        if (Number(row.status) !== exports.APP.PENDING)
            throw new glCore_1.GlError("ສົ່ງຕໍ່ໄດ້ສະເພາະຄຳຮ້ອງທີ່ລໍຖ້າພິຈາລະນາ");
        const actorId = Number((0, bansiHelpers_1.actorOf)(req)) || 0;
        const allowed = row.assigned_to
            ? [Number(row.assigned_by), Number(row.assigned_to)].includes(actorId)
            : actorId === Number(row.created_by) || (await loanCredit_1.LoanApproval.count({ where: { application_id: row._uuid, approver_id: actorId, decision: DECISION.APPROVE, level: Number(row.approval_level) }, transaction: t })) > 0;
        if (!allowed)
            throw new glCore_1.GlError("ສະເພາະຜູ້ສົ່ງ ຫຼື ຜູ້ທີ່ຖືກສົ່ງໃຫ້ ຈຶ່ງປ່ຽນຜູ້ພິຈາລະນາໄດ້");
        const resolved = await (0, creditRouting_1.resolveRoute)(req.body?.route ?? { mode: "auto" }, row, actorId, t, Number(row.approval_level) + 1);
        if (!resolved.to)
            throw new glCore_1.GlError("ກະລຸນາເລືອກຜູ້ພິຈາລະນາ");
        if (Number(row.assigned_to) === resolved.to._uuid)
            throw new glCore_1.GlError(`ຄຳຮ້ອງນີ້ລໍ ${resolved.to.name} ຢູ່ແລ້ວ`);
        const level = Number(row.approval_level) + 1;
        await (0, creditRouting_1.assignRoute)(row, resolved, level, actorId, text(req.body?.comment, 500), t);
        const product = await loanCredit_1.LoanProduct.findByPk(row.product_id, { attributes: ["approval_levels"], transaction: t });
        await t.commit();
        const customer = await loanCredit_1.LoanCustomer.findByPk(row.customer_id, { attributes: ["full_name"] });
        const amount = row.approved_amount !== null ? num(row.approved_amount) : num(row.requested_amount);
        void (0, creditRouting_1.notifyAssignee)(row, level, Number(product?.approval_levels) || level, actorId, { customer: customer?.full_name, amount: `₭ ${amount.toLocaleString("en-US")}` });
        res.status(200).json({ message: "Successfully routed application", data: { assigned_to: resolved.to } });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error routing application");
    }
};
exports.routeApplication = routeApplication;
/** DELETE /credit/application/:id — ສະເພາະຮ່າງ / ປະຕິເສດ / ຍົກເລີກ ທີ່ບໍ່ມີປະຫວັດອະນຸມັດ */
const deleteApplication = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const row = await loanCredit_1.LoanApplication.findByPk(Number(req.params.id), { transaction: t });
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບຄຳຮ້ອງ");
        if (![exports.APP.DRAFT, exports.APP.REJECTED, exports.APP.CANCELLED].includes(Number(row.status)))
            throw new glCore_1.GlError("ລຶບໄດ້ສະເພາະຮ່າງ / ປະຕິເສດ / ຍົກເລີກ");
        if (await loanCredit_1.LoanApproval.count({ where: { application_id: row._uuid, decision: { [sequelize_1.Op.ne]: creditRouting_1.FORWARD } }, transaction: t }))
            throw new glCore_1.GlError("ມີປະຫວັດການພິຈາລະນາແລ້ວ ລຶບບໍ່ໄດ້ — ຍົກເລີກແທນ");
        await loanCredit_1.LoanApproval.destroy({ where: { application_id: row._uuid, decision: creditRouting_1.FORWARD }, transaction: t });
        await loanCredit_1.LoanCollateral.update({ application_id: null }, { where: { application_id: row._uuid }, transaction: t });
        await loanCredit_1.LoanGuarantor.destroy({ where: { application_id: row._uuid, loan_id: null }, transaction: t });
        await row.destroy({ transaction: t });
        await t.commit();
        res.status(200).json({ message: "Successfully deleted application" });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error deleting application");
    }
};
exports.deleteApplication = deleteApplication;
/** POST /credit/preview { product_id, amount, term, annual_rate?, customer_id? } — ຕາຕະລາງ, ຄ່າທຳນຽມ, ເງິນທີ່ໄດ້ຮັບ, ອັດຕາສ່ວນໜີ້ */
const previewApplication = async (req, res) => {
    try {
        const product = await loanCredit_1.LoanProduct.findByPk(Number(req.body?.product_id));
        if (!product)
            throw new glCore_1.GlError("ກະລຸນາເລືອກຜະລິດຕະພັນ");
        const decimals = await (0, loanController_1.currencyDecimals)(product.currency_id);
        const amount = (0, loanSchedule_1.roundTo)(Number(req.body?.amount) || 0, decimals);
        const rate = req.body?.annual_rate !== undefined && req.body.annual_rate !== "" ? Number(req.body.annual_rate) : Number(product.annual_rate);
        const { rows, monthly } = scheduleOf(amount, Math.round(Number(req.body?.term) || 0), product, rate, decimals, (0, bansiHelpers_1.toDateOnly)(req.body?.start_date) ?? (0, journalHelpers_1.todayLao)());
        const customer = req.body?.customer_id ? await loanCredit_1.LoanCustomer.findByPk(Number(req.body.customer_id), { attributes: ["_uuid", "monthly_income"] }) : null;
        const income = num(customer?.monthly_income);
        const fee = feeOf(product, amount, decimals);
        res.status(200).json({
            data: rows, fee, net: (0, loanSchedule_1.roundTo)(amount - fee, decimals), monthly,
            debt_ratio: income > 0 ? (0, glCore_1.round2)((monthly / income) * 100) : null,
            total_interest: (0, loanSchedule_1.roundTo)(rows.reduce((n, r) => n + r.interest, 0), decimals),
            total_payment: (0, loanSchedule_1.roundTo)(rows.reduce((n, r) => n + r.payment, 0), decimals),
        });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error previewing application");
    }
};
exports.previewApplication = previewApplication;
// ================= ປ່ອຍກູ້ → ສັນຍາ
/**
 * POST /credit/application/:id/disburse { date, treasury_account_id, first_due_date?, contract_no? } — ສ້າງສັນຍາ (tbl_loan) ຈາກເງື່ອນໄຂທີ່ອະນຸມັດ,
 * ຕາຕະລາງຜ່ອນ, ລົງບັນຊີ ແລະ ເງິນອອກ (ຍອດກູ້ − ຄ່າທຳນຽມ); ຫຼັກຊັບ / ຜູ້ຄ້ຳ ຜູກກັບສັນຍາ
 */
const disburseApplication = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        if (!(await (0, glCore_1.glReady)(t)))
            throw new glCore_1.GlError("ຍັງບໍ່ໄດ້ເປີດໃຊ້ລະບົບບັນຊີຄູ່");
        const app = await loanCredit_1.LoanApplication.findByPk(Number(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });
        if (!app)
            throw new glCore_1.GlError("ບໍ່ພົບຄຳຮ້ອງ");
        if (Number(app.status) !== exports.APP.APPROVED)
            throw new glCore_1.GlError("ປ່ອຍກູ້ໄດ້ສະເພາະຄຳຮ້ອງທີ່ອະນຸມັດແລ້ວ");
        const [product, customer] = await Promise.all([
            loanCredit_1.LoanProduct.findByPk(app.product_id, { transaction: t }), loanCredit_1.LoanCustomer.findByPk(app.customer_id, { transaction: t }),
        ]);
        if (!product || !customer)
            throw new glCore_1.GlError("ບໍ່ພົບຜະລິດຕະພັນ / ລູກຄ້າ");
        if (Number(customer.blacklisted) === 1)
            throw new glCore_1.GlError(`${customer.full_name} ຢູ່ໃນບັນຊີດຳ — ປ່ອຍກູ້ບໍ່ໄດ້`);
        const date = (0, bansiHelpers_1.toDateOnly)(req.body?.date) ?? (0, journalHelpers_1.todayLao)();
        if (date > (0, journalHelpers_1.todayLao)())
            throw new glCore_1.GlError("ວັນທີປ່ອຍກູ້ ຕ້ອງບໍ່ເກີນມື້ນີ້");
        const treasuryId = Number(req.body?.treasury_account_id);
        if (!treasuryId)
            throw new glCore_1.GlError("ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເງິນ");
        const currencyId = Number(app.currency_id) || (await (0, loanController_1.baseCurrencyId)(t));
        if ((await (0, loanController_1.treasuryCurrencyId)(treasuryId, t)) !== Number(currencyId))
            throw new glCore_1.GlError("ບັນຊີເງິນຄັງຕ້ອງເປັນສະກຸນດຽວກັບສັນຍາ");
        const decimals = await (0, loanController_1.currencyDecimals)(currencyId, t);
        const amount = num(app.approved_amount);
        const term = Number(app.approved_term);
        const rate = Number(app.approved_rate);
        const { terms } = scheduleOf(amount, term, product, rate, decimals, date, (0, bansiHelpers_1.toDateOnly)(req.body?.first_due_date));
        const loanAccount = product.loan_account_id ?? (await (0, glCore_1.roleAccountId)("LOAN_RECEIVABLE", t));
        await (0, loanController_1.assertAccount)(loanAccount, [1], "ບັນຊີເງິນໃຫ້ກູ້", t);
        const actorId = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const loan = await loan_1.default.create({
            loan_code: await (0, loanController_1.nextCode)(t, "CR-", 6), direction: loanController_1.LENT, counterparty: customer.full_name,
            customer_id: customer._uuid, product_id: product._uuid, application_id: app._uuid, officer_id: app.officer_id ?? customer.officer_id,
            contract_no: text(req.body?.contract_no, 100), currency_id: currencyId,
            principal: amount, annual_rate: rate, method: terms.method, day_basis: terms.day_basis,
            frequency_months: terms.frequency_months, frequency_days: terms.frequency_days, term,
            start_date: date, first_due_date: terms.first_due_date, start_mode: 1, treasury_account_id: treasuryId,
            loan_account_id: loanAccount, interest_account_id: product.interest_account_id, purpose: app.purpose, note: app.note,
            status: ACTIVE, created_by: actorId,
            upfront_fee: feeOf(product, amount, decimals), penalty_rate: Number(product.penalty_rate), penalty_base: product.penalty_base,
            grace_days: product.grace_days, ...(await parseRepayment(req.body, t)),
        }, { transaction: t });
        await (0, loanController_1.writeInstallments)(loan, t);
        await (0, loanController_1.applyStart)(loan, t, actorId);
        await loanCredit_1.LoanCollateral.update({ loan_id: loan._uuid }, { where: { application_id: app._uuid, status: HELD }, transaction: t });
        await loanCredit_1.LoanGuarantor.update({ loan_id: loan._uuid }, { where: { application_id: app._uuid }, transaction: t });
        await app.update({ status: exports.APP.DISBURSED, loan_id: loan._uuid, updatedAt: new Date() }, { transaction: t });
        await t.commit();
        res.status(200).json({ message: "Successfully disbursed", data: { loan_id: loan._uuid, loan_code: loan.loan_code, net: (0, glCore_1.round2)(amount - num(loan.upfront_fee)) } });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error disbursing");
    }
};
exports.disburseApplication = disburseApplication;
/** POST /credit/contract/:id/undo-disburse — ຍົກເລີກການປ່ອຍກູ້ (ຍັງບໍ່ມີການຊຳລະ / ດອກເບ້ຍຄ້າງ) → ຄຳຮ້ອງກັບເປັນອະນຸມັດແລ້ວ */
const undoDisbursement = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const loan = await loan_1.default.findByPk(Number(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });
        if (!loan || !loan.application_id)
            throw new glCore_1.GlError("ບໍ່ພົບສັນຍາສິນເຊື່ອ");
        if (await loan_1.LoanPayment.count({ where: { loan_id: loan._uuid, status: ACTIVE }, transaction: t }))
            throw new glCore_1.GlError("ມີການຊຳລະແລ້ວ — ຍົກເລີກການຊຳລະກ່ອນ");
        if (await loan_1.LoanAccrual.count({ where: { loan_id: loan._uuid }, transaction: t }))
            throw new glCore_1.GlError("ຄິດດອກເບ້ຍຄ້າງຂອງສັນຍານີ້ແລ້ວ — ຍົກເລີກເດືອນນັ້ນກ່ອນ");
        await (0, loanController_1.undoStart)(loan, t, Number((0, bansiHelpers_1.actorOf)(req)) || null);
        await loan_1.LoanInstallment.destroy({ where: { loan_id: loan._uuid }, transaction: t });
        await loanCredit_1.LoanCollateral.update({ loan_id: null }, { where: { loan_id: loan._uuid }, transaction: t });
        await loanCredit_1.LoanGuarantor.update({ loan_id: null }, { where: { loan_id: loan._uuid }, transaction: t });
        await loanCredit_1.LoanApplication.update({ status: exports.APP.APPROVED, loan_id: null, updatedAt: new Date() }, { where: { _uuid: loan.application_id }, transaction: t });
        await loan_1.LoanPayment.destroy({ where: { loan_id: loan._uuid }, transaction: t });
        await loan.destroy({ transaction: t });
        await t.commit();
        res.status(200).json({ message: "Successfully undid disbursement" });
    }
    catch (error) {
        await t.rollback();
        (0, loanController_1.fail)(res, error, "Error undoing disbursement");
    }
};
exports.undoDisbursement = undoDisbursement;
/** PUT /credit/contract/:id/repayment — ປ່ຽນວິທີຊຳລະ / ບັນຊີທະນາຄານຂອງລູກຄ້າ (ບໍ່ກະທົບບັນຊີ); ສັນຍາທີ່ປິດແລ້ວປ່ຽນບໍ່ໄດ້ */
const updateRepayment = async (req, res) => {
    try {
        const loan = await loan_1.default.findByPk(Number(req.params.id));
        if (!loan || !loan.customer_id)
            throw new glCore_1.GlError("ບໍ່ພົບສັນຍາສິນເຊື່ອ");
        if (loan.closed_date)
            throw new glCore_1.GlError("ສັນຍານີ້ປິດແລ້ວ — ປ່ຽນວິທີຊຳລະບໍ່ໄດ້");
        await loan.update({ ...(await parseRepayment(req.body)), updatedAt: new Date() });
        res.status(200).json({ message: "Successfully updated" });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error updating repayment account");
    }
};
exports.updateRepayment = updateRepayment;
/** ຄວາມຄືບໜ້າຂອງສັນຍາອື່ນ (ສັນຍາໃໝ່ທີ່ຍົກຍອດໄປ) — ຈ່າຍໄປຈັກງວດ, ຄ້າງເທົ່າໃດ, ປິດແລ້ວບໍ */
const progressOf = async (loanId) => {
    const other = await loan_1.default.findByPk(loanId);
    if (!other)
        return null;
    const [stored, pays] = await Promise.all([(0, loanController_1.installmentsOf)(other._uuid), loan_1.LoanPayment.findAll({ where: { loan_id: other._uuid, status: ACTIVE } })]);
    const { summary } = (0, loanController_1.summarize)(other, stored, (0, loanController_1.paymentsOf)(pays));
    return {
        _uuid: other._uuid, loan_code: other.loan_code, start_date: other.start_date, maturity: stored[stored.length - 1]?.due_date ?? null,
        principal: num(other.principal), annual_rate: Number(other.annual_rate), outstanding: summary.outstanding, closed: summary.closed || !!other.closed_date,
        close_reason: other.close_reason ? Number(other.close_reason) : null, closed_date: other.closed_date,
        installments: summary.installments, paid_installments: summary.paid_installments, overdue_count: summary.overdue_count,
        total_interest: summary.total_interest, paid_interest: summary.paid_interest,
    };
};
/** GET /credit/contract — ສັນຍາສິນເຊື່ອທັງໝົດ ພ້ອມສະຫຼຸບ */
const getContracts = async (_req, res) => {
    try {
        if (!(await (0, glCore_1.glReady)()))
            throw new glCore_1.GlError("ຍັງບໍ່ໄດ້ເປີດໃຊ້ລະບົບບັນຊີຄູ່");
        res.status(200).json({ data: await (0, exports.contractsWithSummary)({}) });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting contracts");
    }
};
exports.getContracts = getContracts;
/** GET /credit/contract/:id — ສັນຍາ + ລູກຄ້າ + ຜະລິດຕະພັນ + ຕາຕະລາງ + ການຊຳລະ + ຫຼັກຊັບ + ຜູ້ຄ້ຳ */
const getContract = async (req, res) => {
    try {
        const loan = await loan_1.default.findByPk(Number(req.params.id));
        if (!loan || !loan.customer_id)
            throw new glCore_1.GlError("ບໍ່ພົບສັນຍາສິນເຊື່ອ");
        const [currencies, customer, product, collaterals, guarantors, payments, officer] = await Promise.all([
            (0, loanController_1.currencyMap)(),
            loanCredit_1.LoanCustomer.findByPk(loan.customer_id, { include: [hrHelpers_1.districtInclude] }),
            loan.product_id ? loanCredit_1.LoanProduct.findByPk(loan.product_id) : null,
            loanCredit_1.LoanCollateral.findAll({ where: { loan_id: loan._uuid } }),
            loanCredit_1.LoanGuarantor.findAll({ where: { loan_id: loan._uuid } }),
            loan_1.LoanPayment.findAll({ where: { loan_id: loan._uuid }, order: [["pay_date", "DESC"], ["_uuid", "DESC"]] }),
            loan.officer_id ? employee_1.default.findByPk(loan.officer_id, { attributes: ["_uuid", "first_name", "last_name"] }) : null,
        ]);
        const stored = await (0, loanController_1.installmentsOf)(loan._uuid);
        const active = payments.filter((p) => Number(p.status) === ACTIVE);
        const special = (0, creditPenalty_1.closedSpecially)(loan);
        const base = (0, loanController_1.summarize)(loan, stored, (0, loanController_1.paymentsOf)(active));
        const summary = special ? (0, creditPenalty_1.specialSummary)(base.summary) : base.summary;
        // ປິດແບບພິເສດ: ງວດທີ່ຍັງຄ້າງ = ປິດ (ບໍ່ສະແດງເປັນກາຍກຳນົດ)
        const rows = special ? base.rows.map((r) => (["overdue", "partial", "upcoming"].includes(r.state) ? { ...r, state: "closed" } : r)) : base.rows;
        const app = loan.application_id ? await loanCredit_1.LoanApplication.findByPk(loan.application_id, { attributes: ["_uuid", "application_no"] }) : null;
        const { treasury, payments: paymentRows } = await (0, loanController_1.presentPayments)(loan, payments);
        const [ledger, logs, notices] = await Promise.all([
            loanCredit_1.LoanPenalty.findAll({ where: { loan_id: loan._uuid }, order: [["_uuid", "DESC"]] }),
            loanCredit_1.LoanCollection.findAll({ where: { loan_id: loan._uuid }, order: [["contact_date", "DESC"], ["_uuid", "DESC"]] }),
            loanCredit_1.LoanNotice.findAll({ where: { loan_id: loan._uuid }, order: [["sent_at", "DESC"], ["_uuid", "DESC"]] }),
        ]);
        const decimals = (0, loanSchedule_1.decimalsOf)(currencies.get(Number(loan.currency_id))?.name);
        const penalty = (0, creditPenalty_1.penaltyState)(loan, stored, active, ledger, (0, journalHelpers_1.todayLao)(), decimals);
        // ປະຫວັດການຈ່າຍແຕ່ລະງວດ + ການຄິດຕາຕະລາງໃໝ່ (ຈ່າຍຕົ້ນທຶນລ່ວງໜ້າ) + ສັນຍາໃໝ່ທີ່ຍົກຍອດໄປ
        const closure = await (0, riskController_1.closureOf)(loan);
        const [reschedules, bank, nextContract] = await Promise.all([
            loanCredit_1.LoanReschedule.findAll({ where: { loan_id: loan._uuid, status: ACTIVE }, order: [["_uuid", "ASC"]] }),
            loan.repay_bank_id ? bankModel_1.default.findByPk(loan.repay_bank_id, { attributes: ["_uuid", "abbr", "name_la", "name_en"] }) : null,
            closure.restructured_into?.other_id ? progressOf(Number(closure.restructured_into.other_id)) : null,
        ]);
        const payDate = new Map(active.map((p) => [p._uuid, String(p.pay_date)]));
        const interestOf = (json) => (0, glCore_1.round2)(JSON.parse(json).reduce((n, r) => n + num(r.interest), 0));
        const lastDueOf = (json) => JSON.parse(json).map((r) => String(r.due_date)).sort().pop() ?? null;
        const currentInterest = (0, glCore_1.round2)(stored.reduce((n, r) => n + r.interest, 0));
        const reschedulesOut = reschedules.map((r, i) => ({
            payment_id: r.payment_id, date: payDate.get(Number(r.payment_id)) ?? null, mode: Number(r.mode), prepaid_principal: num(r.prepaid_principal),
            term_before: r.term_before, term_after: r.term_after,
            interest_before: interestOf(r.before_json), interest_after: i + 1 < reschedules.length ? interestOf(reschedules[i + 1].before_json) : currentInterest,
        }));
        const names = await (0, creditPenalty_1.userNames)([...ledger.map((x) => x.waived_by), ...ledger.map((x) => x.requested_by), ...logs.map((x) => x.created_by)]);
        // ຍອດຄົງເຫຼືອຫຼັງແຕ່ລະການຊຳລະ (ໃບຮັບເງິນ) — ຕາມລຳດັບວັນທີ
        let balance = num(loan.principal) - stored.filter((r) => r.settled).reduce((n, r) => n + r.principal, 0);
        const after = new Map();
        [...active].sort((a, b) => String(a.pay_date).localeCompare(String(b.pay_date)) || a._uuid - b._uuid).forEach((p) => {
            balance = (0, glCore_1.round2)(balance - num(p.principal));
            after.set(p._uuid, Math.max(0, balance));
        });
        res.status(200).json({
            data: {
                ...(0, loanController_1.presentLoan)(loan, currencies), ...summary,
                treasury, upfront_fee: num(loan.upfront_fee), penalty_rate: Number(loan.penalty_rate),
                penalty: special ? { ...penalty, due: 0, days_overdue: 0 } : { ...penalty, days_overdue: summary.closed ? 0 : penalty.days_overdue },
                closure, closed_balance: special ? base.summary.outstanding : 0,
                repay_bank: bank && { _uuid: bank._uuid, abbr: bank.abbr, name_la: bank.name_la, name_en: bank.name_en },
                timeline: {
                    rows: (0, loanTimeline_1.timelineOf)(String(loan.start_date), stored, active.map((p) => ({
                        _uuid: p._uuid, number: p.number, pay_date: String(p.pay_date), principal: num(p.principal), interest: num(p.interest), payment_type: Number(p.payment_type) || 1,
                    })), (0, journalHelpers_1.todayLao)(), special, decimals),
                    reschedules: reschedulesOut,
                    /** ດອກເບ້ຍ ແລະ ວັນສິ້ນສຸດ ຕາມຕາຕະລາງທຳອິດ (ກ່ອນຈ່າຍຕົ້ນທຶນລ່ວງໜ້າ) */
                    original_interest: reschedules.length ? interestOf(reschedules[0].before_json) : currentInterest,
                    original_maturity: reschedules.length ? lastDueOf(reschedules[0].before_json) : stored[stored.length - 1]?.due_date ?? null,
                    maturity: stored[stored.length - 1]?.due_date ?? null,
                    next_contract: nextContract,
                },
                // ຄຳຂໍຍົກເວັ້ນທີ່ລໍຄົນທີສອງອະນຸມັດ (ລວມທຸກງວດ)
                waive_pending: (() => {
                    const rows = ledger.filter((x) => Number(x.status) === creditPenalty_1.PENALTY_WAIVE_PENDING);
                    return rows.length ? {
                        amount: (0, glCore_1.round2)(rows.reduce((n, x) => n + num(x.waived_amount), 0)), reason: rows[0].waive_reason,
                        requested_by: Number(rows[0].requested_by) || null, by: names.get(Number(rows[0].requested_by)) ?? null, at: rows[0].createdAt,
                    } : null;
                })(),
                waivers: ledger.filter((x) => Number(x.status) === creditPenalty_1.PENALTY_WAIVED).map((x) => ({
                    _uuid: x._uuid, installment_no: x.installment_no, date: x.calc_date, amount: num(x.waived_amount), reason: x.waive_reason, by: names.get(Number(x.waived_by)) ?? null,
                })),
                collections: logs.map((x) => ({ ...x.get({ plain: true }), promise_amount: num(x.promise_amount), by: names.get(Number(x.created_by)) ?? null })),
                notices: notices.map((x) => x.get({ plain: true })),
                customer: customer && { ...customer.get({ plain: true }), monthly_income: num(customer.monthly_income) },
                product: product && presentProduct(product),
                officer: officer ? [officer.first_name, officer.last_name].filter(Boolean).join(" ") : null,
                application: app && { _uuid: app._uuid, application_no: app.application_no },
                collaterals: collaterals.map((c) => ({ ...c.get({ plain: true }), market_value: num(c.market_value), appraised_value: num(c.appraised_value) })),
                guarantors: guarantors.map((g) => ({ ...g.get({ plain: true }), monthly_income: num(g.monthly_income) })),
                schedule: rows,
                payments: paymentRows.map((p) => ({ ...p, balance_after: after.get(p._uuid) ?? null })),
                locked: active.length > 0 || (await loan_1.LoanAccrual.count({ where: { loan_id: loan._uuid } })) > 0,
            },
        });
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting contract");
    }
};
exports.getContract = getContract;
