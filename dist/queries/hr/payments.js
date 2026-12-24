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
exports.advanceRepayments = exports.outstandingAdvances = exports.paidAdvances = exports.paidPayrolls = void 0;
const sequelize_1 = require("sequelize");
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const employee_1 = __importDefault(require("../../models/employee"));
const payroll_1 = __importStar(require("../../models/payroll"));
const salaryAdvance_1 = __importDefault(require("../../models/salaryAdvance"));
const salaryAdvanceRepayment_1 = __importDefault(require("../../models/salaryAdvanceRepayment"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const hrHelpers_1 = require("../../controllers/hr/hrHelpers");
const payrollRules_1 = require("../../controllers/hr/payrollRules");
const users_1 = require("../users");
const payCurrency_1 = require("../../controllers/hr/payCurrency");
/**
 * ປະຫວັດການຈ່າຍ / ຮັບຄືນ ຂອງເງິນເດືອນ ແລະ ເງິນເບີກ — ດຶງສະເພາະຖັນທີ່ສະແດງ, ຂອງປີດຽວ, ຊື່ຜູ້ໃຊ້ໃນ query ດຽວ.
 * ໃຊ້ຮ່ວມ: ໜ້າຂອງບັນຊີ (ບັນທຶກບັນຊີປະຈຳວັນ) ແລະ ໜ້າເງິນເບີກຂອງ HR
 */
const n = (value) => Number(value) || 0;
const inYear = (year) => ({ [sequelize_1.Op.between]: [`${year}-01-01`, `${year}-12-31`] });
const employeeBrief = { model: employee_1.default, as: "employee", attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id"] };
const person = (e) => (e ? { _uuid: e._uuid, emp_code: e.emp_code, first_name: e.first_name, last_name: e.last_name, profile_url: (0, hrHelpers_1.profileUrl)(e.profile), branch_id: e.branch_id ?? null } : null);
/** ບັນຊີເງິນຄັງທີ່ເງິນອອກ / ເຂົ້າ — ທະນາຄານ · ຊື່ · ເລກ */
const accountBrief = {
    model: treasuryAcount_1.default, as: "account", attributes: ["_uuid", "acountName", "acount_number"],
    include: [{ model: bankModel_1.default, as: "banks", attributes: ["_uuid", "abbr"] }],
};
const PAYROLL_TOTALS = [
    "total_gross", "total_sso_employee", "total_sso_employer", "total_tax", "total_other_deduction", "total_advance_deduction", "total_net",
    // ໃບສະກຸນຕ່າງປະເທດ: ປກສ / ອາກອນ ເປັນກີບ (ນຳສົ່ງລັດ)
    "total_sso_employee_lak", "total_sso_employer_lak", "total_tax_lak",
];
/** ໃບເງິນເດືອນທີ່ຈ່າຍແລ້ວ (ຕາມວັນທີຈ່າຍ) — ຍອດລວມ, ບໍ່ມີລາຍຄົນ */
const paidPayrolls = async (year) => {
    const rows = await payroll_1.default.findAll({
        where: { status: payroll_1.PAYROLL_PAID, pay_date: inYear(year) },
        attributes: ["_uuid", "period", "start_date", "end_date", "status", "employees", "number", "pay_date", "account_id", "paidbyid", "paidAt", "currency_id", "fx_rate", ...PAYROLL_TOTALS],
        include: [accountBrief],
        order: [["pay_date", "DESC"], ["_uuid", "DESC"]],
    });
    const nameOf = await (0, users_1.userNames)(rows.map((r) => r.paidbyid));
    return Promise.all(rows.map(async (row) => {
        const r = row.get({ plain: true });
        return {
            ...r, ...Object.fromEntries(PAYROLL_TOTALS.map((f) => [f, n(r[f])])), employees: n(r.employees), paid_by: nameOf(r.paidbyid),
            currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.payrollFxOf)(r)),
        };
    }));
};
exports.paidPayrolls = paidPayrolls;
/** ເງິນເບີກທີ່ຈ່າຍແລ້ວ (ຕາມວັນທີຈ່າຍ) + ຍອດທີ່ຄືນແລ້ວ / ຄ້າງ */
const paidAdvances = async (year) => {
    const rows = await salaryAdvance_1.default.findAll({
        where: { pay_date: inYear(year) },
        attributes: ["_uuid", "number", "employee_id", "amount", "repaid", "installments", "monthly_deduction", "start_period", "reason", "status", "pay_date", "account_id", "paidbyid", "paidAt", "currency_id"],
        include: [employeeBrief, accountBrief],
        order: [["pay_date", "DESC"], ["_uuid", "DESC"]],
    });
    const nameOf = await (0, users_1.userNames)(rows.map((r) => r.paidbyid));
    return Promise.all(rows.map(async (row) => {
        const r = row.get({ plain: true });
        return {
            ...r, amount: n(r.amount), repaid: n(r.repaid), monthly_deduction: n(r.monthly_deduction),
            balance: Math.max(0, n(r.amount) - n(r.repaid)), employee: person(r.employee), paid_by: nameOf(r.paidbyid),
            currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.currencyFx)(r.currency_id)),
        };
    }));
};
exports.paidAdvances = paidAdvances;
/**
 * ເງິນເບີກທີ່ຍັງຄ້າງຄືນທັງໝົດ (ທຸກປີ) ແຍກຕາມສະກຸນ (ເງິນເດືອນລາຍຄົນ — ກີບ / ບາດ / ໂດລາ) — ກົງກັບບັນຊີ ເງິນລ່ວງໜ້າພະນັກງານ.
 * scope = ເງື່ອນໄຂເພີ່ມ (ເຊັ່ນ ພະນັກງານ / ປີ ຂອງໜ້າເງິນເບີກ HR)
 */
const outstandingAdvances = async (scope = {}) => {
    const rows = (await salaryAdvance_1.default.findAll({
        where: { ...scope, status: payrollRules_1.ADVANCE_ACTIVE },
        attributes: ["currency_id", [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("amount - repaid")), "balance"]],
        group: ["currency_id"],
        raw: true,
    }));
    const list = await Promise.all(rows.map(async (r) => ({ currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.currencyFx)(r.currency_id)), amount: n(r.balance) })));
    return list.filter((x) => x.amount > 0).sort((a, b) => Number(a.currency.currency_id ?? 0) - Number(b.currency.currency_id ?? 0));
};
exports.outstandingAdvances = outstandingAdvances;
/** ການສົ່ງຄືນເງິນເບີກ (ຫັກຈາກເງິນເດືອນ / ເງິນສົດ-ໂອນ, ລວມທີ່ລໍຖ້າບັນຊີຢືນຢັນ) — ຕາມວັນທີສົ່ງຄືນ, ໃໝ່ສຸດກ່ອນ */
const advanceRepayments = async (year) => {
    const rows = await salaryAdvanceRepayment_1.default.findAll({
        where: { repay_date: inYear(year) },
        attributes: ["_uuid", "advance_id", "kind", "amount", "repay_date", "period", "note", "status", "createdbyid", "createdAt", "confirmedbyid", "confirmedAt", "account_id"],
        include: [
            { model: salaryAdvance_1.default, as: "advance", attributes: ["_uuid", "number", "currency_id"], include: [employeeBrief] },
            accountBrief,
        ],
        order: [["repay_date", "DESC"], ["_uuid", "DESC"]],
    });
    const nameOf = await (0, users_1.userNames)(rows.map((r) => [r.createdbyid, r.confirmedbyid]).flat());
    return Promise.all(rows.map(async (row) => {
        const { advance, ...r } = row.get({ plain: true });
        return {
            ...r, amount: n(r.amount), number: advance?.number ?? null, employee: person(advance?.employee),
            recorded_by: nameOf(r.createdbyid), confirmed_by: nameOf(r.confirmedbyid), currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.currencyFx)(advance?.currency_id)),
        };
    }));
};
exports.advanceRepayments = advanceRepayments;
