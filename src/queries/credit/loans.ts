import { Op, QueryTypes, type Transaction } from "sequelize";
import sequelize from "../../config/database";
import { LoanInstallment, LoanPayment } from "../../models/loan";
import { LoanPenalty } from "../../models/loanCredit";
import type { StoredInstallment } from "../../utils/loanSchedule";
import { round2 } from "../../utils/money";
import { companySql } from "../../utils/tenant";
import { rowsBy } from "../group";

/**
 * ຂໍ້ມູນທີ່ໃຊ້ຄິດຍອດຂອງຫຼາຍສັນຍາ: ຕາຕະລາງຜ່ອນ, ການຊຳລະ, ຄ່າປັບ — query ດຽວຕໍ່ຕາຕະລາງ, ສະເພາະຖັນທີ່ໃຊ້ຄິດ.
 * ຄືນຟັງຊັນ loan_id → ແຖວຂອງສັນຍານັ້ນ; loanIds = null ແມ່ນທຸກສັນຍາຂອງບໍລິສັດ
 */

const ACTIVE = 1;
type Ids = number[] | null;
const ofLoans = (loanIds: Ids) => (loanIds ? { loan_id: loanIds } : {});
const none = (loanIds: Ids) => !!loanIds && !loanIds.length;

export const installmentsByLoan = async (loanIds: Ids, t?: Transaction) => {
  const rows = none(loanIds) ? [] : (await LoanInstallment.findAll({
    where: ofLoans(loanIds), attributes: ["loan_id", "no", "due_date", "principal", "interest", "settled"],
    order: [["loan_id", "ASC"], ["no", "ASC"]], raw: true, transaction: t,
  }));
  return rowsBy(rows.map((r): StoredInstallment & { loan_id: number } => ({
    loan_id: r.loan_id, no: r.no, due_date: String(r.due_date), principal: round2(r.principal), interest: round2(r.interest), settled: Number(r.settled) === 1,
  })), (r) => r.loan_id);
};

export type Paid = { loan_id: number; pay_date: string; principal: number; interest: number; fee: number; penalty: number };

/** ການຊຳລະທີ່ໃຊ້ງານ (ບໍ່ລວມທີ່ຍົກເລີກ) — from / to = ຊ່ວງວັນທີຊຳລະ */
export const paymentsByLoan = async (loanIds: Ids, { from, to, t }: { from?: string; to?: string; t?: Transaction } = {}) => {
  const range = { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lte]: to } : {}) };
  const rows = none(loanIds) ? [] : (await LoanPayment.findAll({
    where: { ...ofLoans(loanIds), status: ACTIVE, ...(from || to ? { pay_date: range } : {}) },
    attributes: ["loan_id", "pay_date", "principal", "interest", "fee", "penalty"], order: [["_uuid", "ASC"]], raw: true, transaction: t,
  }));
  return rowsBy(rows.map((p): Paid => ({
    loan_id: p.loan_id, pay_date: String(p.pay_date), principal: round2(p.principal), interest: round2(p.interest), fee: round2(p.fee), penalty: round2(p.penalty),
  })), (p) => p.loan_id);
};

export type PenaltyEntry = { loan_id: number; installment_no: number; status: number; amount: string; waived_amount: string };

/** ຄ່າປັບທີ່ຈ່າຍ / ຍົກເວັ້ນ / ຂໍຍົກເວັ້ນ (tbl_loan_penalty) */
export const penaltiesByLoan = async (loanIds: Ids, t?: Transaction) => {
  const rows = none(loanIds) ? [] : (await LoanPenalty.findAll({
    where: ofLoans(loanIds), attributes: ["loan_id", "installment_no", "status", "amount", "waived_amount"], raw: true, transaction: t,
  })) as unknown as PenaltyEntry[];
  return rowsBy(rows, (r) => r.loan_id);
};

/** ມີສັນຍາສິນເຊື່ອທີ່ຍັງຄ້າງຕົ້ນທຶນ ນ ວັນທີ end ບໍ (ຢຸດທັນທີທີ່ພົບສັນຍາທຳອິດ) */
export const hasOpenContracts = async (end: string) => {
  const rows = await sequelize.query(
    `SELECT l._uuid FROM tbl_loan l
     WHERE l.direction = 2 AND l.customer_id IS NOT NULL AND l.status = 1 AND l.start_date <= :end
       AND (l.closed_date IS NULL OR l.closed_date > :end) AND ${companySql("l")}
       AND l.principal
         - COALESCE((SELECT SUM(i.principal) FROM tbl_loan_installment i WHERE i.loan_id = l._uuid AND i.settled = 1), 0)
         - COALESCE((SELECT SUM(p.principal) FROM tbl_loan_payment p WHERE p.loan_id = l._uuid AND p.status = 1 AND p.pay_date <= :end), 0) > 0.004
     LIMIT 1`,
    { type: QueryTypes.SELECT, replacements: { end } }
  );
  return rows.length > 0;
};

/** ຊັ້ນໜີ້ປັດຈຸບັນຂອງສັນຍາ = ຜົນຈັດຊັ້ນຂອງເດືອນນີ້ (tbl_loan_classification → tbl_loan) */
export const applyLoanClasses = async (period: string, t: Transaction) => {
  await sequelize.query(
    `UPDATE tbl_loan l JOIN tbl_loan_classification c ON c.loan_id = l._uuid AND c.period = :period AND ${companySql("c")}
     SET l.loan_class = c.loan_class, l.days_overdue = c.days_overdue, l.updatedAt = UTC_TIMESTAMP()
     WHERE ${companySql("l")}`,
    { type: QueryTypes.UPDATE, replacements: { period }, transaction: t }
  );
};
