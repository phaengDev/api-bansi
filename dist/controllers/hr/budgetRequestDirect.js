"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.reopenBudgetOfExpense = exports.budgetPaidDirect = exports.lockBudgetToPay = void 0;
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const budgetRequest_1 = require("../../models/budgetRequest");
const budgetRequestKit_1 = require("./budgetRequestKit");
const payCurrency_1 = require("./payCurrency");
/**
 * ບັນຊີຈ່າຍໃຫ້ຮ້ານໂດຍກົງຕາມໃບສະເໜີງົບ = ບັນທຶກລາຍຈ່າຍທຳມະດາ (expenseController.createExpense ພ້ອມ budget_request_id) → ໃບຈົບເລີຍ.
 * ຍົກເລີກລາຍຈ່າຍນັ້ນ = ໃບກັບເປັນ ລໍຈ່າຍ. ແຍກຈາກ budgetRequestMoney (ທີ່ import expenseController) ເພື່ອບໍ່ໃຫ້ import ວົນກັນ
 */
/** ລັອກໃບທີ່ຈະຈ່າຍ: ຕ້ອງອະນຸມັດແລ້ວ ຍັງບໍ່ຈ່າຍ, ສະກຸນດຽວກັບບັນຊີ, ບໍ່ເກີນຍອດທີ່ອະນຸມັດ */
const lockBudgetToPay = async (id, account, total, t) => {
    const row = await budgetRequest_1.BudgetRequest.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row)
        return { error: "ບໍ່ພົບໃບສະເໜີງົບ" };
    if ((0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_APPROVED)
        return { error: "ໃບສະເໜີງົບນີ້ບໍ່ໄດ້ລໍຈ່າຍເງິນແລ້ວ" };
    const fx = await (0, budgetRequestKit_1.fxOf)(row);
    const type = await typeTreasury_1.default.findByPk(account.type_treasuryid, { attributes: ["currencyId"], transaction: t });
    if ((await (0, payCurrency_1.currencyFx)(type?.currencyId)).currency_id !== fx.currency_id) {
        return { error: `ໃບສະເໜີງົບນີ້ເປັນສະກຸນ ${fx.code} — ໃຊ້ໄດ້ສະເພາະບັນຊີສະກຸນ ${fx.code}` };
    }
    if (total > (0, budgetRequestKit_1.n)(row.amount)) {
        return { error: `ຍອດຈ່າຍ ${(0, payCurrency_1.moneyText)(total, fx)} ເກີນຍອດທີ່ອະນຸມັດ ${(0, payCurrency_1.moneyText)(row.amount, fx)} — ສົ່ງໃບກັບໃຫ້ຜູ້ສະເໜີແກ້ ແລ້ວຂໍອະນຸມັດໃໝ່` };
    }
    return { row };
};
exports.lockBudgetToPay = lockBudgetToPay;
/** ລາຍຈ່າຍບັນທຶກແລ້ວ → ໃບຈົບ; ຄືນຟັງຊັນແຈ້ງຜູ້ສະເໜີ (ເອີ້ນຫຼັງ commit) */
const budgetPaidDirect = async (row, expense, actorId, t) => {
    const total = (0, budgetRequestKit_1.n)(expense.balance_expense);
    const fx = await (0, budgetRequestKit_1.fxOf)(row);
    await row.update({
        status: budgetRequest_1.BR_DONE, pay_mode: budgetRequest_1.PAY_TO_SHOP, account_id: Number(expense.acount_id_fk), pay_date: expense.expense_date, paid_amount: total, actual: total,
        paidbyid: actorId, sub_category_id: Number(expense.sub_category_id), expense_id: Number(expense._uuid), confirm_date: expense.expense_date, confirmedAt: new Date(), updatedAt: new Date(),
    }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, "pay_shop", await (0, budgetRequestKit_1.actorName)(actorId), `${(0, payCurrency_1.moneyText)(total, fx)} · ${expense.number}`, t);
    return () => (0, budgetRequestKit_1.notifyProposer)(row, "ບັນຊີຈ່າຍໃຫ້ຮ້ານແລ້ວ ✅", [(0, budgetRequestKit_1.summaryLine)(row, fx, total), expense.payee_name ? `ຈ່າຍໃຫ້ ${expense.payee_name}` : null], actorId);
};
exports.budgetPaidDirect = budgetPaidDirect;
/** ຍົກເລີກລາຍຈ່າຍທີ່ຈ່າຍຕາມໃບນີ້ → ໃບກັບເປັນ ອະນຸມັດແລ້ວ ລໍຈ່າຍ */
const reopenBudgetOfExpense = async (expense, actorId, t) => {
    const row = await budgetRequest_1.BudgetRequest.findByPk(Number(expense.budget_request_id), { transaction: t, lock: t.LOCK.UPDATE });
    if (!row || (0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_DONE || Number(row.expense_id) !== Number(expense._uuid))
        return;
    await row.update({
        status: budgetRequest_1.BR_APPROVED, pay_mode: null, account_id: null, pay_date: null, paid_amount: 0, actual: 0, paidbyid: null, expense_id: null,
        confirm_date: null, confirmedAt: null, updatedAt: new Date(),
    }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, "unpay", await (0, budgetRequestKit_1.actorName)(actorId), expense.number, t);
};
exports.reopenBudgetOfExpense = reopenBudgetOfExpense;
