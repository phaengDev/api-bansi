import { QueryTypes } from "sequelize";
import sequelize from "../../config/database";
import { companySql } from "../../utils/tenant";

/** ຍອດລວມຂອງລາຍງານສິນເຊື່ອ — ຈັດກຸ່ມໃນ SQL (ບໍ່ດຶງທຸກແຖວມາບວກເອງ). ຊ່ວງວັນທີລວມທັງສອງມື້ */
type Range = { from: string; to: string };
const select = <T extends object>(sql: string, replacements: Record<string, unknown>) => sequelize.query<T>(sql, { type: QueryTypes.SELECT, replacements });

export type MonthIncome = { month: string; interest: string; fee: string; penalty: string; recovery: string };

/** ເງິນທີ່ຮັບຈາກລູກຄ້າ ຕໍ່ເດືອນ — ການຊຳລະຫຼັງຕັດໜີ້ສູນ ນັບເປັນ ເກັບຄືນ (recovery) ບໍ່ແມ່ນດອກເບ້ຍ / ຄ່າທຳນຽມ */
export const incomeByMonth = (range: Range) => select<MonthIncome>(
  `SELECT DATE_FORMAT(p.pay_date, '%Y-%m') AS month,
     SUM(IF(w.loan_id IS NULL, p.interest, 0)) AS interest, SUM(IF(w.loan_id IS NULL, p.fee, 0)) AS fee,
     SUM(IF(w.loan_id IS NULL, p.penalty, 0)) AS penalty, SUM(IF(w.loan_id IS NULL, 0, p.principal + p.interest)) AS recovery
   FROM tbl_loan_payment p
   JOIN tbl_loan l ON l._uuid = p.loan_id AND l.customer_id IS NOT NULL AND l.status = 1
   LEFT JOIN (SELECT loan_id, MIN(writeoff_date) AS since FROM tbl_loan_writeoff WHERE status = 1 AND ${companySql()} GROUP BY loan_id) w
     ON w.loan_id = p.loan_id AND p.pay_date >= w.since
   WHERE p.status = 1 AND p.pay_date BETWEEN :from AND :to AND ${companySql("p")}
   GROUP BY DATE_FORMAT(p.pay_date, '%Y-%m')`, range);

/** ຄ່າທຳນຽມເປີດສິນເຊື່ອ ຕໍ່ເດືອນທີ່ປ່ອຍກູ້ */
export const upfrontFeesByMonth = (range: Range) => select<{ month: string; fee: string }>(
  `SELECT DATE_FORMAT(start_date, '%Y-%m') AS month, SUM(upfront_fee) AS fee FROM tbl_loan
   WHERE customer_id IS NOT NULL AND status = 1 AND start_date BETWEEN :from AND :to AND ${companySql()}
   GROUP BY DATE_FORMAT(start_date, '%Y-%m')`, range);

/** ຄ່າໃຊ້ຈ່າຍ (ໜີ້ − ມີ) ຂອງບັນຊີໜຶ່ງ ຕໍ່ເດືອນ ຈາກສະໝຸດບັນຊີ */
export const expenseByMonth = (accountId: number, range: Range) => select<{ month: string; total: string }>(
  `SELECT DATE_FORMAT(e.entry_date, '%Y-%m') AS month, SUM(l.debit - l.credit) AS total
   FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
   WHERE l.account_id = :accountId AND e.entry_date BETWEEN :from AND :to AND ${companySql("e")}
   GROUP BY DATE_FORMAT(e.entry_date, '%Y-%m')`, { ...range, accountId });

/** ເງິນທີ່ຮັບ ຕໍ່ພະນັກງານສິນເຊື່ອຂອງສັນຍາ (officer_id 0 = ບໍ່ມີ) */
export const collectedByOfficer = (range: Range) => select<{ officer_id: number; total: string; interest: string }>(
  `SELECT COALESCE(l.officer_id, 0) AS officer_id, SUM(p.principal + p.interest + p.penalty + p.fee) AS total, SUM(p.interest + p.penalty + p.fee) AS interest
   FROM tbl_loan_payment p JOIN tbl_loan l ON l._uuid = p.loan_id AND l.customer_id IS NOT NULL
   WHERE p.status = 1 AND p.pay_date BETWEEN :from AND :to AND ${companySql("p")}
   GROUP BY COALESCE(l.officer_id, 0)`, range);

/** ສັນຍາທີ່ປ່ອຍກູ້ຈາກຄຳຮ້ອງ ຕໍ່ພະນັກງານສິນເຊື່ອ */
export const disbursedByOfficer = (range: Range) => select<{ officer_id: number; n: number; total: string }>(
  `SELECT COALESCE(officer_id, 0) AS officer_id, COUNT(*) AS n, SUM(principal) AS total FROM tbl_loan
   WHERE customer_id IS NOT NULL AND status = 1 AND application_id > 0 AND start_date BETWEEN :from AND :to AND ${companySql()}
   GROUP BY COALESCE(officer_id, 0)`, range);

/** ຜົນຈັດຊັ້ນໜີ້ ຕໍ່ເດືອນ ຕໍ່ຊັ້ນ (period YYYY-MM) */
export const classTotals = (range: Range) => select<{ period: string; loan_class: number; n: number; outstanding: string; provision: string }>(
  `SELECT period, loan_class, COUNT(*) AS n, SUM(outstanding) AS outstanding, SUM(provision_amount) AS provision FROM tbl_loan_classification
   WHERE period BETWEEN :from AND :to AND ${companySql()} GROUP BY period, loan_class`, range);
