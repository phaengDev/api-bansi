"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.undoPrepay = exports.applyPrepay = exports.planPrepay = exports.regularPart = exports.MODE_CODE = void 0;
const sequelize_1 = require("sequelize");
const loan_1 = require("../../models/loan");
const loanCredit_1 = require("../../models/loanCredit");
const glCore_1 = require("../bansi/glCore");
const loanSchedule_1 = require("../../utils/loanSchedule");
exports.MODE_CODE = { term: 1, installment: 2 };
/** ສ່ວນທີ່ເປັນ "ຕາມງວດ": ງວດທີ່ຄົບກຳນົດແລ້ວ + ງວດຕໍ່ໄປ (ຈ່າຍເຕັມງວດ ລວມດອກເບ້ຍຂອງງວດນັ້ນ) */
const regularPart = (open, date) => {
    const due = open.filter((r) => r.due_date <= date);
    const upcoming = open.find((r) => r.due_date > date) ?? null;
    const rows = upcoming ? [...due, upcoming] : due;
    return {
        rows,
        last: rows[rows.length - 1] ?? null,
        interest: (0, glCore_1.round2)(rows.reduce((n, r) => n + r.due_interest, 0)),
        principal: (0, glCore_1.round2)(rows.reduce((n, r) => n + r.due_principal, 0)),
    };
};
exports.regularPart = regularPart;
/** ຕາຕະລາງທີ່ເຫຼືອຫຼັງງວດ j ຄິດໃໝ່ຈາກຍອດ balance (ງວດ j+1 … ລົງວັນທີເດີມ) */
const rebuild = (loan, rows, j, balance, mode, decimals) => {
    const after = rows.filter((r) => r.no > j);
    const anchor = rows.find((r) => r.no === j);
    if (!after.length || !anchor)
        return [];
    const terms = (term) => ({
        principal: balance, annual_rate: Number(loan.annual_rate), method: Number(loan.method), day_basis: Number(loan.day_basis) || 1,
        frequency_months: Number(loan.frequency_months) || 1, frequency_days: Number(loan.frequency_days) || null,
        term, start_date: anchor.due_date, first_due_date: after[0].due_date,
    });
    const keepTerm = mode === "installment" || Number(loan.method) === loanSchedule_1.METHODS.BULLET;
    if (keepTerm)
        return (0, loanSchedule_1.buildSchedule)(terms(after.length), decimals);
    // ຫຼຸດງວດ: ຈຳນວນງວດໜ້ອຍສຸດທີ່ເງິນຜ່ອນງວດທຳອິດບໍ່ເກີນເງິນຜ່ອນເດີມຂອງງວດຖັດໄປ
    const limit = Math.max(...after.map((r) => r.principal + r.interest)) + 0.5;
    for (let n = 1; n <= after.length; n += 1) {
        const plan = (0, loanSchedule_1.buildSchedule)(terms(n), decimals);
        if (plan[0] && plan[0].principal + plan[0].interest <= limit)
            return plan;
    }
    return (0, loanSchedule_1.buildSchedule)(terms(after.length), decimals);
};
/**
 * ວາງແຜນຈ່າຍລ່ວງໜ້າ (ບໍ່ບັນທຶກ): ສ່ວນເກີນ → ຕົ້ນທຶນ + ຄ່າທຳນຽມ, ຕາຕະລາງໃໝ່ ທັງສອງແບບ (ສະແດງໃນຟອມກ່ອນເລືອກ)
 * null = ບໍ່ແມ່ນການຈ່າຍລ່ວງໜ້າ (ຍອດບໍ່ເກີນງວດຕໍ່ໄປ)
 */
const planPrepay = (input) => {
    const { loan, stored, open, date, amount, penaltyDue, outstanding, feeRate, decimals } = input;
    const regular = (0, exports.regularPart)(open, date);
    if (!regular.last)
        return null;
    const regularTotal = (0, loanSchedule_1.roundTo)(penaltyDue + regular.interest + regular.principal, decimals);
    const excess = (0, loanSchedule_1.roundTo)(amount - regularTotal, decimals);
    if (excess <= 0.004)
        return null;
    const left = (0, glCore_1.round2)(outstanding - regular.principal);
    if (left <= 0.004)
        return null;
    const principal = (0, loanSchedule_1.roundTo)(Math.min(left, excess / (1 + feeRate / 100)), decimals);
    const fee = (0, loanSchedule_1.roundTo)(excess - principal, decimals);
    const balance = (0, glCore_1.round2)(left - principal);
    if (balance <= 0.004)
        throw new glCore_1.GlError("ຍອດທີ່ຮັບພໍປິດບັນຊີແລ້ວ — ເລືອກ ປິດບັນຊີ");
    const j = regular.last.no;
    const preview = (mode) => {
        const rows = rebuild(loan, stored, j, balance, mode, decimals);
        const first = rows[0];
        return { count: rows.length, payment: first ? (0, loanSchedule_1.roundTo)(first.principal + first.interest, decimals) : 0, last_due: rows[rows.length - 1]?.due_date ?? null, interest: (0, loanSchedule_1.roundTo)(rows.reduce((n, r) => n + r.interest, 0), decimals) };
    };
    const before = stored.filter((r) => r.no > j);
    return {
        regular, regularTotal, principal, fee, balance, j,
        before: { count: before.length, payment: before[0] ? (0, loanSchedule_1.roundTo)(before[0].principal + before[0].interest, decimals) : 0, interest: (0, loanSchedule_1.roundTo)(before.reduce((n, r) => n + r.interest, 0), decimals) },
        term: preview("term"),
        installment: preview("installment"),
    };
};
exports.planPrepay = planPrepay;
/**
 * ບັນທຶກຕາຕະລາງໃໝ່ຫຼັງຮັບເງິນ: ງວດ j ຮັບຕົ້ນທຶນທີ່ຈ່າຍລ່ວງໜ້າ (ໃຫ້ການແບ່ງຈ່າຍເກົ່າສຸດກ່ອນກົງກັນ), ງວດຫຼັງ j ຄິດໃໝ່;
 * ເກັບຕາຕະລາງເດີມໄວ້ໃນ tbl_loan_reschedule
 */
const applyPrepay = async (loan, paymentId, plan, mode, stored, decimals, actorId, t) => {
    const rows = rebuild(loan, stored, plan.j, plan.balance, mode, decimals);
    const before = await loan_1.LoanInstallment.findAll({ where: { loan_id: loan._uuid }, order: [["no", "ASC"]], transaction: t });
    await loanCredit_1.LoanReschedule.create({
        loan_id: loan._uuid, payment_id: paymentId, mode: exports.MODE_CODE[mode], prepaid_principal: plan.principal,
        term_before: Number(loan.term), term_after: plan.j + rows.length, created_by: actorId,
        before_json: JSON.stringify(before.map((r) => r.get({ plain: true }))),
    }, { transaction: t });
    // ງວດ j: ຕົ້ນທຶນເພີ່ມເທົ່າທີ່ຈ່າຍລ່ວງໜ້າ — ຍອດສະສົມຕາມຕາຕະລາງ = ຕົ້ນທຶນທີ່ຈ່າຍແລ້ວແທ້
    const through = (0, glCore_1.round2)(Number(loan.principal) - plan.balance);
    const beforeJ = (0, glCore_1.round2)(stored.filter((r) => r.no < plan.j).reduce((n, r) => n + r.principal, 0));
    await loan_1.LoanInstallment.update({ principal: (0, glCore_1.round2)(through - beforeJ), balance: plan.balance }, { where: { loan_id: loan._uuid, no: plan.j }, transaction: t });
    await loan_1.LoanInstallment.destroy({ where: { loan_id: loan._uuid, no: { [sequelize_1.Op.gt]: plan.j } }, transaction: t });
    await loan_1.LoanInstallment.bulkCreate(rows.map((r, i) => ({
        loan_id: loan._uuid, no: plan.j + i + 1, due_date: r.due_date, principal: r.principal, interest: r.interest, balance: r.balance, settled: 0,
    })), { transaction: t });
    await loan.update({ term: plan.j + rows.length }, { transaction: t });
    return rows;
};
exports.applyPrepay = applyPrepay;
/**
 * ຍົກເລີກການຊຳລະທີ່ມີການຄິດຕາຕະລາງໃໝ່ → ຄືນຕາຕະລາງເດີມ. ຕ້ອງເປັນການຊຳລະຫຼ້າສຸດຂອງສັນຍາ (ຍົກເລີກອັນທີ່ໃໝ່ກວ່າກ່ອນ)
 * ເອີ້ນກ່ອນກັບລາຍການບັນຊີ (ຢູ່ໃນ transaction ດຽວກັນ)
 */
const undoPrepay = async (paymentId, loan, t) => {
    const plan = await loanCredit_1.LoanReschedule.findOne({ where: { payment_id: paymentId, status: 1 }, transaction: t });
    if (!plan || !loan)
        return false;
    const later = await loan_1.LoanPayment.count({ where: { loan_id: loan._uuid, status: 1, _uuid: { [sequelize_1.Op.gt]: paymentId } }, transaction: t });
    if (later)
        throw new glCore_1.GlError("ການຊຳລະນີ້ມີການຄິດຕາຕະລາງຜ່ອນໃໝ່ — ຍົກເລີກການຊຳລະທີ່ຫຼັງກວ່າກ່ອນ");
    const rows = JSON.parse(plan.before_json);
    await loan_1.LoanInstallment.destroy({ where: { loan_id: loan._uuid }, transaction: t });
    await loan_1.LoanInstallment.bulkCreate(rows.map(({ _uuid, ...r }) => r), { transaction: t });
    await loan.update({ term: plan.term_before }, { transaction: t });
    await plan.update({ status: 0 }, { transaction: t });
    return true;
};
exports.undoPrepay = undoPrepay;
