import { Transaction } from "sequelize";
import TypeTreasury from "../../models/typeTreasury";
import { BR_APPROVED, BR_DONE, BudgetRequest, PAY_TO_SHOP } from "../../models/budgetRequest";
import { actorName, addLog, fxOf, n, notifyProposer, statusOf, summaryLine } from "./budgetRequestKit";
import { currencyFx, moneyText } from "./payCurrency";

/**
 * ບັນຊີຈ່າຍໃຫ້ຮ້ານໂດຍກົງຕາມໃບສະເໜີງົບ = ບັນທຶກລາຍຈ່າຍທຳມະດາ (expenseController.createExpense ພ້ອມ budget_request_id) → ໃບຈົບເລີຍ.
 * ຍົກເລີກລາຍຈ່າຍນັ້ນ = ໃບກັບເປັນ ລໍຈ່າຍ. ແຍກຈາກ budgetRequestMoney (ທີ່ import expenseController) ເພື່ອບໍ່ໃຫ້ import ວົນກັນ
 */

/** ລັອກໃບທີ່ຈະຈ່າຍ: ຕ້ອງອະນຸມັດແລ້ວ ຍັງບໍ່ຈ່າຍ, ສະກຸນດຽວກັບບັນຊີ, ບໍ່ເກີນຍອດທີ່ອະນຸມັດ */
export const lockBudgetToPay = async (id: number, account: any, total: number, t: Transaction): Promise<{ row: BudgetRequest } | { error: string }> => {
  const row = await BudgetRequest.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
  if (!row) return { error: "ບໍ່ພົບໃບສະເໜີງົບ" };
  if (statusOf(row) !== BR_APPROVED) return { error: "ໃບສະເໜີງົບນີ້ບໍ່ໄດ້ລໍຈ່າຍເງິນແລ້ວ" };
  const fx = await fxOf(row);
  const type: any = await TypeTreasury.findByPk(account.type_treasuryid, { attributes: ["currencyId"], transaction: t });
  if ((await currencyFx(type?.currencyId)).currency_id !== fx.currency_id) {
    return { error: `ໃບສະເໜີງົບນີ້ເປັນສະກຸນ ${fx.code} — ໃຊ້ໄດ້ສະເພາະບັນຊີສະກຸນ ${fx.code}` };
  }
  if (total > n(row.amount)) {
    return { error: `ຍອດຈ່າຍ ${moneyText(total, fx)} ເກີນຍອດທີ່ອະນຸມັດ ${moneyText(row.amount, fx)} — ສົ່ງໃບກັບໃຫ້ຜູ້ສະເໜີແກ້ ແລ້ວຂໍອະນຸມັດໃໝ່` };
  }
  return { row };
};

/** ລາຍຈ່າຍບັນທຶກແລ້ວ → ໃບຈົບ; ຄືນຟັງຊັນແຈ້ງຜູ້ສະເໜີ (ເອີ້ນຫຼັງ commit) */
export const budgetPaidDirect = async (row: BudgetRequest, expense: any, actorId: number | null, t: Transaction) => {
  const total = n(expense.balance_expense);
  const fx = await fxOf(row);
  await row.update({
    status: BR_DONE, pay_mode: PAY_TO_SHOP, account_id: Number(expense.acount_id_fk), pay_date: expense.expense_date, paid_amount: total, actual: total,
    paidbyid: actorId, sub_category_id: Number(expense.sub_category_id), expense_id: Number(expense._uuid), confirm_date: expense.expense_date, confirmedAt: new Date(), updatedAt: new Date(),
  }, { transaction: t });
  await addLog(row._uuid, "pay_shop", await actorName(actorId), `${moneyText(total, fx)} · ${expense.number}`, t);
  return () => notifyProposer(row, "ບັນຊີຈ່າຍໃຫ້ຮ້ານແລ້ວ ✅", [summaryLine(row, fx, total), expense.payee_name ? `ຈ່າຍໃຫ້ ${expense.payee_name}` : null], actorId);
};

/** ຍົກເລີກລາຍຈ່າຍທີ່ຈ່າຍຕາມໃບນີ້ → ໃບກັບເປັນ ອະນຸມັດແລ້ວ ລໍຈ່າຍ */
export const reopenBudgetOfExpense = async (expense: any, actorId: number | null, t: Transaction) => {
  const row = await BudgetRequest.findByPk(Number(expense.budget_request_id), { transaction: t, lock: t.LOCK.UPDATE });
  if (!row || statusOf(row) !== BR_DONE || Number(row.expense_id) !== Number(expense._uuid)) return;
  await row.update({
    status: BR_APPROVED, pay_mode: null, account_id: null, pay_date: null, paid_amount: 0, actual: 0, paidbyid: null, expense_id: null,
    confirm_date: null, confirmedAt: null, updatedAt: new Date(),
  }, { transaction: t });
  await addLog(row._uuid, "unpay", await actorName(actorId), expense.number, t);
};
