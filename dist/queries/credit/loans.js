"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyLoanClasses = exports.hasOpenContracts = exports.penaltiesByLoan = exports.paymentsByLoan = exports.installmentsByLoan = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const loan_1 = require("../../models/loan");
const loanCredit_1 = require("../../models/loanCredit");
const money_1 = require("../../utils/money");
const tenant_1 = require("../../utils/tenant");
const group_1 = require("../group");
/**
 * ຂໍ້ມູນທີ່ໃຊ້ຄິດຍອດຂອງຫຼາຍສັນຍາ: ຕາຕະລາງຜ່ອນ, ການຊຳລະ, ຄ່າປັບ — query ດຽວຕໍ່ຕາຕະລາງ, ສະເພາະຖັນທີ່ໃຊ້ຄິດ.
 * ຄືນຟັງຊັນ loan_id → ແຖວຂອງສັນຍານັ້ນ; loanIds = null ແມ່ນທຸກສັນຍາຂອງບໍລິສັດ
 */
const ACTIVE = 1;
const ofLoans = (loanIds) => (loanIds ? { loan_id: loanIds } : {});
const none = (loanIds) => !!loanIds && !loanIds.length;
const installmentsByLoan = async (loanIds, t) => {
    const rows = none(loanIds) ? [] : (await loan_1.LoanInstallment.findAll({
        where: ofLoans(loanIds), attributes: ["loan_id", "no", "due_date", "principal", "interest", "settled"],
        order: [["loan_id", "ASC"], ["no", "ASC"]], raw: true, transaction: t,
    }));
    return (0, group_1.rowsBy)(rows.map((r) => ({
        loan_id: r.loan_id, no: r.no, due_date: String(r.due_date), principal: (0, money_1.round2)(r.principal), interest: (0, money_1.round2)(r.interest), settled: Number(r.settled) === 1,
    })), (r) => r.loan_id);
};
exports.installmentsByLoan = installmentsByLoan;
/** ການຊຳລະທີ່ໃຊ້ງານ (ບໍ່ລວມທີ່ຍົກເລີກ) — from / to = ຊ່ວງວັນທີຊຳລະ */
const paymentsByLoan = async (loanIds, { from, to, t } = {}) => {
    const range = { ...(from ? { [sequelize_1.Op.gte]: from } : {}), ...(to ? { [sequelize_1.Op.lte]: to } : {}) };
    const rows = none(loanIds) ? [] : (await loan_1.LoanPayment.findAll({
        where: { ...ofLoans(loanIds), status: ACTIVE, ...(from || to ? { pay_date: range } : {}) },
        attributes: ["loan_id", "pay_date", "principal", "interest", "fee", "penalty"], order: [["_uuid", "ASC"]], raw: true, transaction: t,
    }));
    return (0, group_1.rowsBy)(rows.map((p) => ({
        loan_id: p.loan_id, pay_date: String(p.pay_date), principal: (0, money_1.round2)(p.principal), interest: (0, money_1.round2)(p.interest), fee: (0, money_1.round2)(p.fee), penalty: (0, money_1.round2)(p.penalty),
    })), (p) => p.loan_id);
};
exports.paymentsByLoan = paymentsByLoan;
/** ຄ່າປັບທີ່ຈ່າຍ / ຍົກເວັ້ນ / ຂໍຍົກເວັ້ນ (tbl_loan_penalty) */
const penaltiesByLoan = async (loanIds, t) => {
    const rows = none(loanIds) ? [] : (await loanCredit_1.LoanPenalty.findAll({
        where: ofLoans(loanIds), attributes: ["loan_id", "installment_no", "status", "amount", "waived_amount"], raw: true, transaction: t,
    }));
    return (0, group_1.rowsBy)(rows, (r) => r.loan_id);
};
exports.penaltiesByLoan = penaltiesByLoan;
/** ມີສັນຍາສິນເຊື່ອທີ່ຍັງຄ້າງຕົ້ນທຶນ ນ ວັນທີ end ບໍ (ຢຸດທັນທີທີ່ພົບສັນຍາທຳອິດ) */
const hasOpenContracts = async (end) => {
    const rows = await database_1.default.query(`SELECT l._uuid FROM tbl_loan l
     WHERE l.direction = 2 AND l.customer_id IS NOT NULL AND l.status = 1 AND l.start_date <= :end
       AND (l.closed_date IS NULL OR l.closed_date > :end) AND ${(0, tenant_1.companySql)("l")}
       AND l.principal
         - COALESCE((SELECT SUM(i.principal) FROM tbl_loan_installment i WHERE i.loan_id = l._uuid AND i.settled = 1), 0)
         - COALESCE((SELECT SUM(p.principal) FROM tbl_loan_payment p WHERE p.loan_id = l._uuid AND p.status = 1 AND p.pay_date <= :end), 0) > 0.004
     LIMIT 1`, { type: sequelize_1.QueryTypes.SELECT, replacements: { end } });
    return rows.length > 0;
};
exports.hasOpenContracts = hasOpenContracts;
/** ຊັ້ນໜີ້ປັດຈຸບັນຂອງສັນຍາ = ຜົນຈັດຊັ້ນຂອງເດືອນນີ້ (tbl_loan_classification → tbl_loan) */
const applyLoanClasses = async (period, t) => {
    await database_1.default.query(`UPDATE tbl_loan l JOIN tbl_loan_classification c ON c.loan_id = l._uuid AND c.period = :period AND ${(0, tenant_1.companySql)("c")}
     SET l.loan_class = c.loan_class, l.days_overdue = c.days_overdue, l.updatedAt = UTC_TIMESTAMP()
     WHERE ${(0, tenant_1.companySql)("l")}`, { type: sequelize_1.QueryTypes.UPDATE, replacements: { period }, transaction: t });
};
exports.applyLoanClasses = applyLoanClasses;
