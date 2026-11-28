import { Op, Transaction } from "sequelize";
import Loan, { LoanInstallment, LoanPayment } from "../../models/loan";
import { LoanReschedule } from "../../models/loanCredit";
import { GlError, round2 } from "../bansi/glCore";
import { METHODS, buildSchedule, roundTo } from "../../utils/loanSchedule";

/**
 * ຈ່າຍຕົ້ນທຶນລ່ວງໜ້າບາງສ່ວນ (ສັນຍາສິນເຊື່ອ): ການຮັບທີ່ເກີນ ຄ່າປັບ + ງວດທີ່ຄົບກຳນົດ + ງວດຕໍ່ໄປ → ສ່ວນເກີນຫັກຕົ້ນທຶນຢ່າງດຽວ
 * (ບໍ່ເກັບດອກເບ້ຍຂອງງວດທີ່ຍັງບໍ່ເກີດ) ແລ້ວຄິດຕາຕະລາງທີ່ເຫຼືອໃໝ່ຈາກຍອດຄົງເຫຼືອ:
 *  - "term" ຫຼຸດຈຳນວນງວດ — ເງິນຜ່ອນຕໍ່ງວດບໍ່ເກີນເທົ່າເດີມ (ແບບຈ່າຍກ້ອນທ້າຍ = ຫຼຸດເງິນຜ່ອນແທນ)
 *  - "installment" ຫຼຸດເງິນຜ່ອນຕໍ່ງວດ — ຈຳນວນງວດເທົ່າເດີມ
 * ຄ່າທຳນຽມຈ່າຍກ່ອນກຳນົດ = % ຂອງຕົ້ນທຶນທີ່ຈ່າຍລ່ວງໜ້າ (ຜະລິດຕະພັນ). ຕາຕະລາງເດີມເກັບໄວ້ (tbl_loan_reschedule) ໃຫ້ຍົກເລີກຄືນໄດ້
 */
export type PrepayMode = "term" | "installment";
export const MODE_CODE: Record<PrepayMode, number> = { term: 1, installment: 2 };

type Row = { no: number; due_date: string; principal: number; interest: number; settled: boolean };
type OpenRow = { no: number; due_date: string; due_interest: number; due_principal: number };

/** ສ່ວນທີ່ເປັນ "ຕາມງວດ": ງວດທີ່ຄົບກຳນົດແລ້ວ + ງວດຕໍ່ໄປ (ຈ່າຍເຕັມງວດ ລວມດອກເບ້ຍຂອງງວດນັ້ນ) */
export const regularPart = (open: OpenRow[], date: string) => {
  const due = open.filter((r) => r.due_date <= date);
  const upcoming = open.find((r) => r.due_date > date) ?? null;
  const rows = upcoming ? [...due, upcoming] : due;
  return {
    rows,
    last: rows[rows.length - 1] ?? null,
    interest: round2(rows.reduce((n, r) => n + r.due_interest, 0)),
    principal: round2(rows.reduce((n, r) => n + r.due_principal, 0)),
  };
};

/** ຕາຕະລາງທີ່ເຫຼືອຫຼັງງວດ j ຄິດໃໝ່ຈາກຍອດ balance (ງວດ j+1 … ລົງວັນທີເດີມ) */
const rebuild = (loan: Loan, rows: Row[], j: number, balance: number, mode: PrepayMode, decimals: number) => {
  const after = rows.filter((r) => r.no > j);
  const anchor = rows.find((r) => r.no === j);
  if (!after.length || !anchor) return [];
  const terms = (term: number) => ({
    principal: balance, annual_rate: Number(loan.annual_rate), method: Number(loan.method), day_basis: Number(loan.day_basis) || 1,
    frequency_months: Number(loan.frequency_months) || 1, frequency_days: Number(loan.frequency_days) || null,
    term, start_date: anchor.due_date, first_due_date: after[0].due_date,
  });
  const keepTerm = mode === "installment" || Number(loan.method) === METHODS.BULLET;
  if (keepTerm) return buildSchedule(terms(after.length), decimals);
  // ຫຼຸດງວດ: ຈຳນວນງວດໜ້ອຍສຸດທີ່ເງິນຜ່ອນງວດທຳອິດບໍ່ເກີນເງິນຜ່ອນເດີມຂອງງວດຖັດໄປ
  const limit = Math.max(...after.map((r) => r.principal + r.interest)) + 0.5;
  for (let n = 1; n <= after.length; n += 1) {
    const plan = buildSchedule(terms(n), decimals);
    if (plan[0] && plan[0].principal + plan[0].interest <= limit) return plan;
  }
  return buildSchedule(terms(after.length), decimals);
};

/**
 * ວາງແຜນຈ່າຍລ່ວງໜ້າ (ບໍ່ບັນທຶກ): ສ່ວນເກີນ → ຕົ້ນທຶນ + ຄ່າທຳນຽມ, ຕາຕະລາງໃໝ່ ທັງສອງແບບ (ສະແດງໃນຟອມກ່ອນເລືອກ)
 * null = ບໍ່ແມ່ນການຈ່າຍລ່ວງໜ້າ (ຍອດບໍ່ເກີນງວດຕໍ່ໄປ)
 */
export const planPrepay = (input: {
  loan: Loan; stored: Row[]; open: OpenRow[]; date: string; amount: number; penaltyDue: number; outstanding: number; feeRate: number; decimals: number;
}) => {
  const { loan, stored, open, date, amount, penaltyDue, outstanding, feeRate, decimals } = input;
  const regular = regularPart(open, date);
  if (!regular.last) return null;
  const regularTotal = roundTo(penaltyDue + regular.interest + regular.principal, decimals);
  const excess = roundTo(amount - regularTotal, decimals);
  if (excess <= 0.004) return null;
  const left = round2(outstanding - regular.principal);
  if (left <= 0.004) return null;
  const principal = roundTo(Math.min(left, excess / (1 + feeRate / 100)), decimals);
  const fee = roundTo(excess - principal, decimals);
  const balance = round2(left - principal);
  if (balance <= 0.004) throw new GlError("ຍອດທີ່ຮັບພໍປິດບັນຊີແລ້ວ — ເລືອກ ປິດບັນຊີ");
  const j = regular.last.no;
  const preview = (mode: PrepayMode) => {
    const rows = rebuild(loan, stored, j, balance, mode, decimals);
    const first = rows[0];
    return { count: rows.length, payment: first ? roundTo(first.principal + first.interest, decimals) : 0, last_due: rows[rows.length - 1]?.due_date ?? null, interest: roundTo(rows.reduce((n, r) => n + r.interest, 0), decimals) };
  };
  const before = stored.filter((r) => r.no > j);
  return {
    regular, regularTotal, principal, fee, balance, j,
    before: { count: before.length, payment: before[0] ? roundTo(before[0].principal + before[0].interest, decimals) : 0, interest: roundTo(before.reduce((n, r) => n + r.interest, 0), decimals) },
    term: preview("term"),
    installment: preview("installment"),
  };
};

/**
 * ບັນທຶກຕາຕະລາງໃໝ່ຫຼັງຮັບເງິນ: ງວດ j ຮັບຕົ້ນທຶນທີ່ຈ່າຍລ່ວງໜ້າ (ໃຫ້ການແບ່ງຈ່າຍເກົ່າສຸດກ່ອນກົງກັນ), ງວດຫຼັງ j ຄິດໃໝ່;
 * ເກັບຕາຕະລາງເດີມໄວ້ໃນ tbl_loan_reschedule
 */
export const applyPrepay = async (loan: Loan, paymentId: number, plan: NonNullable<ReturnType<typeof planPrepay>>, mode: PrepayMode, stored: Row[], decimals: number, actorId: number | null, t: Transaction) => {
  const rows = rebuild(loan, stored, plan.j, plan.balance, mode, decimals);
  const before = await LoanInstallment.findAll({ where: { loan_id: loan._uuid }, order: [["no", "ASC"]], transaction: t });
  await LoanReschedule.create({
    loan_id: loan._uuid, payment_id: paymentId, mode: MODE_CODE[mode], prepaid_principal: plan.principal,
    term_before: Number(loan.term), term_after: plan.j + rows.length, created_by: actorId,
    before_json: JSON.stringify(before.map((r) => r.get({ plain: true }))),
  } as any, { transaction: t });
  // ງວດ j: ຕົ້ນທຶນເພີ່ມເທົ່າທີ່ຈ່າຍລ່ວງໜ້າ — ຍອດສະສົມຕາມຕາຕະລາງ = ຕົ້ນທຶນທີ່ຈ່າຍແລ້ວແທ້
  const through = round2(Number(loan.principal) - plan.balance);
  const beforeJ = round2(stored.filter((r) => r.no < plan.j).reduce((n, r) => n + r.principal, 0));
  await LoanInstallment.update({ principal: round2(through - beforeJ), balance: plan.balance } as any, { where: { loan_id: loan._uuid, no: plan.j }, transaction: t });
  await LoanInstallment.destroy({ where: { loan_id: loan._uuid, no: { [Op.gt]: plan.j } }, transaction: t });
  await LoanInstallment.bulkCreate(rows.map((r, i) => ({
    loan_id: loan._uuid, no: plan.j + i + 1, due_date: r.due_date, principal: r.principal, interest: r.interest, balance: r.balance, settled: 0,
  })) as any, { transaction: t });
  await loan.update({ term: plan.j + rows.length } as any, { transaction: t });
  return rows;
};

/**
 * ຍົກເລີກການຊຳລະທີ່ມີການຄິດຕາຕະລາງໃໝ່ → ຄືນຕາຕະລາງເດີມ. ຕ້ອງເປັນການຊຳລະຫຼ້າສຸດຂອງສັນຍາ (ຍົກເລີກອັນທີ່ໃໝ່ກວ່າກ່ອນ)
 * ເອີ້ນກ່ອນກັບລາຍການບັນຊີ (ຢູ່ໃນ transaction ດຽວກັນ)
 */
export const undoPrepay = async (paymentId: number, loan: Loan | null, t: Transaction) => {
  const plan = await LoanReschedule.findOne({ where: { payment_id: paymentId, status: 1 }, transaction: t });
  if (!plan || !loan) return false;
  const later = await LoanPayment.count({ where: { loan_id: loan._uuid, status: 1, _uuid: { [Op.gt]: paymentId } }, transaction: t });
  if (later) throw new GlError("ການຊຳລະນີ້ມີການຄິດຕາຕະລາງຜ່ອນໃໝ່ — ຍົກເລີກການຊຳລະທີ່ຫຼັງກວ່າກ່ອນ");
  const rows = JSON.parse(plan.before_json) as Record<string, unknown>[];
  await LoanInstallment.destroy({ where: { loan_id: loan._uuid }, transaction: t });
  await LoanInstallment.bulkCreate(rows.map(({ _uuid, ...r }) => r) as any, { transaction: t });
  await loan.update({ term: plan.term_before } as any, { transaction: t });
  await plan.update({ status: 0 } as any, { transaction: t });
  return true;
};
