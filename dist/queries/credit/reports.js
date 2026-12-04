"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.classTotals = exports.disbursedByOfficer = exports.collectedByOfficer = exports.expenseByMonth = exports.upfrontFeesByMonth = exports.incomeByMonth = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const tenant_1 = require("../../utils/tenant");
const select = (sql, replacements) => database_1.default.query(sql, { type: sequelize_1.QueryTypes.SELECT, replacements });
/** ເງິນທີ່ຮັບຈາກລູກຄ້າ ຕໍ່ເດືອນ — ການຊຳລະຫຼັງຕັດໜີ້ສູນ ນັບເປັນ ເກັບຄືນ (recovery) ບໍ່ແມ່ນດອກເບ້ຍ / ຄ່າທຳນຽມ */
const incomeByMonth = (range) => select(`SELECT DATE_FORMAT(p.pay_date, '%Y-%m') AS month,
     SUM(IF(w.loan_id IS NULL, p.interest, 0)) AS interest, SUM(IF(w.loan_id IS NULL, p.fee, 0)) AS fee,
     SUM(IF(w.loan_id IS NULL, p.penalty, 0)) AS penalty, SUM(IF(w.loan_id IS NULL, 0, p.principal + p.interest)) AS recovery
   FROM tbl_loan_payment p
   JOIN tbl_loan l ON l._uuid = p.loan_id AND l.customer_id IS NOT NULL AND l.status = 1
   LEFT JOIN (SELECT loan_id, MIN(writeoff_date) AS since FROM tbl_loan_writeoff WHERE status = 1 AND ${(0, tenant_1.companySql)()} GROUP BY loan_id) w
     ON w.loan_id = p.loan_id AND p.pay_date >= w.since
   WHERE p.status = 1 AND p.pay_date BETWEEN :from AND :to AND ${(0, tenant_1.companySql)("p")}
   GROUP BY DATE_FORMAT(p.pay_date, '%Y-%m')`, range);
exports.incomeByMonth = incomeByMonth;
/** ຄ່າທຳນຽມເປີດສິນເຊື່ອ ຕໍ່ເດືອນທີ່ປ່ອຍກູ້ */
const upfrontFeesByMonth = (range) => select(`SELECT DATE_FORMAT(start_date, '%Y-%m') AS month, SUM(upfront_fee) AS fee FROM tbl_loan
   WHERE customer_id IS NOT NULL AND status = 1 AND start_date BETWEEN :from AND :to AND ${(0, tenant_1.companySql)()}
   GROUP BY DATE_FORMAT(start_date, '%Y-%m')`, range);
exports.upfrontFeesByMonth = upfrontFeesByMonth;
/** ຄ່າໃຊ້ຈ່າຍ (ໜີ້ − ມີ) ຂອງບັນຊີໜຶ່ງ ຕໍ່ເດືອນ ຈາກສະໝຸດບັນຊີ */
const expenseByMonth = (accountId, range) => select(`SELECT DATE_FORMAT(e.entry_date, '%Y-%m') AS month, SUM(l.debit - l.credit) AS total
   FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
   WHERE l.account_id = :accountId AND e.entry_date BETWEEN :from AND :to AND ${(0, tenant_1.companySql)("e")}
   GROUP BY DATE_FORMAT(e.entry_date, '%Y-%m')`, { ...range, accountId });
exports.expenseByMonth = expenseByMonth;
/** ເງິນທີ່ຮັບ ຕໍ່ພະນັກງານສິນເຊື່ອຂອງສັນຍາ (officer_id 0 = ບໍ່ມີ) */
const collectedByOfficer = (range) => select(`SELECT COALESCE(l.officer_id, 0) AS officer_id, SUM(p.principal + p.interest + p.penalty + p.fee) AS total, SUM(p.interest + p.penalty + p.fee) AS interest
   FROM tbl_loan_payment p JOIN tbl_loan l ON l._uuid = p.loan_id AND l.customer_id IS NOT NULL
   WHERE p.status = 1 AND p.pay_date BETWEEN :from AND :to AND ${(0, tenant_1.companySql)("p")}
   GROUP BY COALESCE(l.officer_id, 0)`, range);
exports.collectedByOfficer = collectedByOfficer;
/** ສັນຍາທີ່ປ່ອຍກູ້ຈາກຄຳຮ້ອງ ຕໍ່ພະນັກງານສິນເຊື່ອ */
const disbursedByOfficer = (range) => select(`SELECT COALESCE(officer_id, 0) AS officer_id, COUNT(*) AS n, SUM(principal) AS total FROM tbl_loan
   WHERE customer_id IS NOT NULL AND status = 1 AND application_id > 0 AND start_date BETWEEN :from AND :to AND ${(0, tenant_1.companySql)()}
   GROUP BY COALESCE(officer_id, 0)`, range);
exports.disbursedByOfficer = disbursedByOfficer;
/** ຜົນຈັດຊັ້ນໜີ້ ຕໍ່ເດືອນ ຕໍ່ຊັ້ນ (period YYYY-MM) */
const classTotals = (range) => select(`SELECT period, loan_class, COUNT(*) AS n, SUM(outstanding) AS outstanding, SUM(provision_amount) AS provision FROM tbl_loan_classification
   WHERE period BETWEEN :from AND :to AND ${(0, tenant_1.companySql)()} GROUP BY period, loan_class`, range);
exports.classTotals = classTotals;
