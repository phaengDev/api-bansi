import { Request, Response } from "express";
import { Transaction } from "sequelize";
import moment from "moment";
import {
  BR_APPROVED, BR_DONE, BR_PAID, BR_SETTLING, BudgetRequest, BudgetRequestItem, PAY_TO_REQUESTER, PAY_TO_SHOP,
} from "../../models/budgetRequest";
import Employee from "../../models/employee";
import TreasuryAccount from "../../models/treasuryAcount";
import { companyHasAccounting } from "../../middleware/accountingAccess";
import { acrossBranches } from "../../utils/tenant";
import { actorOf, decodeId, sendError } from "../bansi/bansiHelpers";
import { entryDateOf, resolveSubCategory } from "../bansi/journalHelpers";
import { MOVE_IN, MOVE_OUT, MovementSource, moveBalance } from "../bansi/accountMovement";
import { replyGlError, reverseSource, rateOf, round2 } from "../bansi/glCore";
import { postBudgetPay, postBudgetSettle } from "../bansi/glPosting";
import { recordLinkedExpense, removeLinkedExpenses } from "../bansi/expenseController";
import { addLog, actorName, amountDecimals, dayText, fxOf, itemsForExpense, leftOver, n, notifyProposer, readSetting, statusOf, summaryLine, textOf } from "./budgetRequestKit";
import { replyDetail } from "./budgetRequestController";
import { fullName } from "./approvers";
import { cashAccountOf } from "./cashAccount";
import { moneyText, roundMoney } from "./payCurrency";

/**
 * ສະເໜີງົບ — ສ່ວນເງິນ (ຝ່າຍບັນຊີ; ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ = HR ກົດຢືນຢັນເອງ ບໍ່ມີບັນຊີເງິນຄັງ / ບໍ່ລົງບັນຊີ):
 * - PUT /budget-request/pay/:id — ມອບເງິນໃຫ້ຜູ້ສະເໜີ: ເງິນອອກ + ໜີ້ ເງິນລ່ວງໜ້າພະນັກງານ (ຍັງບໍ່ແມ່ນລາຍຈ່າຍ) → ລໍສະຫຼຸບ
 *   (ຈ່າຍໃຫ້ຮ້ານໂດຍກົງ = ບັນທຶກລາຍຈ່າຍ: POST /expense/create ພ້ອມ budget_request_id)
 * - PUT /budget-request/unpay/:id — ຍົກເລີກການຈ່າຍ (ຍັງບໍ່ສະຫຼຸບ)
 * - PUT /budget-request/settle/confirm/:id — ຢືນຢັນການສະຫຼຸບ: ບັນທຶກລາຍຈ່າຍ = ໃຊ້ຈິງ, ຮັບເງິນເຫຼືອຄືນ / ຈ່າຍເພີ່ມ, ລ້າງເງິນລ່ວງໜ້າ → ຈົບ
 * - PUT /budget-request/settle/return/:id — ສະຫຼຸບບໍ່ຖືກ ສົ່ງກັບ; PUT /budget-request/settle/undo/:id — ຍົກເລີກການຢືນຢັນ
 */

const EXPENSE_KIND = 2;
const NOT_FOUND = "ບໍ່ພົບໃບສະເໜີງົບ";
const THIS_DOC = "ໃບສະເໜີງົບນີ້";
type Fail = (code: number, message: string) => Promise<void>;

/** ລັອກໃບ + transaction; ລົງບັນຊີບໍ່ໄດ້ (ຍັງບໍ່ຜູກບັນຊີ, ງວດປິດ, ບໍ່ມີອັດຕາ) = ບໍ່ເຮັດຫຍັງເລີຍ */
const moneyStep = (label: string, work: (row: BudgetRequest, req: Request<{ id: string }>, t: Transaction, fail: Fail, actorId: number | null) => Promise<{ message: string; after?: () => Promise<unknown> } | void>) =>
  async (req: Request<{ id: string }>, res: Response) => {
    const t = await BudgetRequest.sequelize!.transaction();
    const fail: Fail = async (code, message) => {
      await t.rollback();
      res.status(code).json({ message });
    };
    try {
      const row = await BudgetRequest.findByPk(Number(decodeId(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
      if (!row) return void await fail(404, NOT_FOUND);
      const result = await work(row, req, t, fail, Number(actorOf(req)) || null);
      if (!result) return;
      await t.commit();
      await result.after?.();
      await replyDetail(req, res, row._uuid, result.message);
    } catch (error) {
      if (!(t as any).finished) await t.rollback();
      if (replyGlError(res, error)) return;
      sendError(res, error, label);
    }
  };

const lockAccount = (id: number, t: Transaction): Promise<any> => TreasuryAccount.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
const move = (account: any, row: BudgetRequest, direction: typeof MOVE_IN | typeof MOVE_OUT, source: MovementSource, amount: number, what: string, actorId: number | null, t: Transaction, date?: string) =>
  moveBalance(account, {
    direction, amount, source, sourceId: row._uuid, docNumber: row.number, date, description: `${what} ${row.number} ${row.title}`.slice(0, 255), actorId,
  }, t);

/** ລາຍການລາຍຈ່າຍທີ່ບັນຊີເລືອກ (ບໍ່ສົ່ງ = ທີ່ຢູ່ໃນໃບ) */
const pickSub = async (raw: unknown, row: BudgetRequest, t: Transaction) => {
  const wanted = Number(raw) || Number(row.sub_category_id) || 0;
  return wanted ? resolveSubCategory(wanted, EXPENSE_KIND, { t, keepId: row.sub_category_id }) : null;
};

/** PUT /budget-request/pay/:id { account_id, pay_date?, sub_category_id?, to_shop? (ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ: HR ຈ່າຍໃຫ້ຮ້ານເອງ = ຈົບ) } */
export const payBudgetRequest = moneyStep("Error paying budget request", async (row, req, t, fail, actorId) => {
  if (statusOf(row) !== BR_APPROVED) return void await fail(400, "ຈ່າຍໄດ້ສະເພາະໃບທີ່ອະນຸມັດແລ້ວ ແລະ ຍັງບໍ່ໄດ້ຈ່າຍ");
  const body = req.body || {};
  const payDate = entryDateOf(body.pay_date, "ວັນທີຈ່າຍ");
  if ("error" in payDate) return void await fail(400, payDate.error);
  const fx = await fxOf(row);
  const hasBooks = await companyHasAccounting();
  const amount = roundMoney(row.amount, await amountDecimals(fx));
  const toShop = !hasBooks && Number(body.to_shop) === 1;
  let accountId: number | null = null;
  let subId = row.sub_category_id;
  if (hasBooks) {
    accountId = Number(body.account_id) || null;
    if (!accountId) return void await fail(400, "ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເງິນ");
    const sub = await pickSub(body.sub_category_id, row, t);
    if (sub && "error" in sub) return void await fail(400, sub.error);
    const account = await cashAccountOf(accountId, fx, THIS_DOC, t);
    if ("error" in account) return void await fail(400, account.error);
    if (n(account.balance_treasury) < amount) return void await fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍ");
    await move(account, row, MOVE_OUT, "BUDGET_PAY", amount, "ຈ່າຍງົບ", actorId, t, payDate.date);
    if (sub) subId = sub.sub._uuid;
  }
  const { settle_days: days } = await readSetting();
  const from = row.needed_date && String(row.needed_date) > payDate.date ? String(row.needed_date) : payDate.date;
  await row.update({
    status: toShop ? BR_DONE : BR_PAID, pay_mode: toShop ? PAY_TO_SHOP : PAY_TO_REQUESTER, account_id: accountId, sub_category_id: subId,
    pay_date: payDate.date, paid_amount: amount,
    pay_rate: fx.currency_id && hasBooks ? await rateOf(fx.currency_id, payDate.date, t) : null, paidbyid: actorId,
    settle_due: toShop ? null : moment(from).add(days, "days").format("YYYY-MM-DD"), last_reminded: null,
    actual: toShop ? amount : 0, ...(toShop ? { confirm_date: payDate.date, confirmedAt: new Date() } : {}), updatedAt: new Date(),
  }, { transaction: t });
  if (hasBooks) await postBudgetPay(row, t, actorId);
  await addLog(row._uuid, toShop ? "pay_shop" : "pay", await actorName(actorId), moneyText(amount, fx), t);
  return {
    message: toShop ? "ບັນທຶກວ່າຈ່າຍໃຫ້ຮ້ານແລ້ວ" : "ຈ່າຍເງິນແລ້ວ — ລໍຜູ້ສະເໜີສະຫຼຸບການໃຊ້",
    after: () => notifyProposer(row, toShop ? "ຈ່າຍໃຫ້ຮ້ານແລ້ວ ✅" : "ຈ່າຍເງິນງົບໃຫ້ແລ້ວ 💵", [
      summaryLine(row, fx), toShop ? null : `ໃຊ້ແລ້ວ ສະຫຼຸບພ້ອມໃບບິນ ພາຍໃນ ${dayText(row.settle_due)}`,
    ], actorId),
  };
});

/** PUT /budget-request/unpay/:id — ຍົກເລີກການຈ່າຍ: ເງິນກັບເຂົ້າບັນຊີ + ກັບລາຍການບັນຊີຄູ່ → ລໍຈ່າຍ */
export const unpayBudgetRequest = moneyStep("Error cancelling budget payment", async (row, _req, t, fail, actorId) => {
  const shopByHr = statusOf(row) === BR_DONE && Number(row.pay_mode) === PAY_TO_SHOP && !row.expense_id;
  if (statusOf(row) === BR_DONE && row.expense_id && Number(row.pay_mode) === PAY_TO_SHOP) {
    return void await fail(400, "ໃບນີ້ຈ່າຍດ້ວຍລາຍຈ່າຍ — ຍົກເລີກລາຍຈ່າຍນັ້ນແທນ");
  }
  if (statusOf(row) !== BR_PAID && !shopByHr) return void await fail(400, "ຍົກເລີກການຈ່າຍໄດ້ສະເພາະໃບທີ່ຍັງບໍ່ໄດ້ສະຫຼຸບ");
  const account = row.account_id ? await lockAccount(row.account_id, t) : null;
  if (account) await move(account, row, MOVE_IN, "BUDGET_PAY_CANCEL", n(row.paid_amount), "ຍົກເລີກຈ່າຍງົບ", actorId, t);
  await reverseSource("BUDGET_PAY", row._uuid, t, actorId);
  // ການສະຫຼຸບທີ່ເຄີຍສົ່ງມາ (ແລ້ວຖືກສົ່ງກັບ) ໃຊ້ບໍ່ໄດ້ແລ້ວ
  await BudgetRequestItem.destroy({ where: { request_id: row._uuid, extra: 1 }, transaction: t });
  await BudgetRequestItem.update({ actual: null } as any, { where: { request_id: row._uuid }, transaction: t });
  await row.update({
    status: BR_APPROVED, pay_mode: null, account_id: null, pay_date: null, pay_rate: null, paid_amount: 0, paidbyid: null, settle_due: null, last_reminded: null,
    actual: 0, settle_note: null, settledAt: null, confirm_date: null, confirmedAt: null, updatedAt: new Date(),
  }, { transaction: t });
  await addLog(row._uuid, "unpay", await actorName(actorId), null, t);
  return { message: "ຍົກເລີກການຈ່າຍແລ້ວ" };
});

/** PUT /budget-request/settle/confirm/:id { confirm_date?, account_id? (ບັນຊີຮັບເງິນເຫຼືອ / ຈ່າຍເພີ່ມ), sub_category_id? } */
export const confirmBudgetSettle = moneyStep("Error confirming budget settlement", async (row, req, t, fail, actorId) => {
  if (statusOf(row) !== BR_SETTLING) return void await fail(400, "ຢືນຢັນໄດ້ສະເພາະໃບທີ່ສະຫຼຸບແລ້ວ ແລະ ລໍຢືນຢັນ");
  const body = req.body || {};
  const date = entryDateOf(body.confirm_date, "ວັນທີຢືນຢັນ");
  if ("error" in date) return void await fail(400, date.error);
  if (row.pay_date && date.date < String(row.pay_date)) return void await fail(400, `ວັນທີຢືນຢັນຕ້ອງບໍ່ກ່ອນວັນທີຈ່າຍເງິນ (${dayText(row.pay_date)})`);
  const fx = await fxOf(row);
  const actual = n(row.actual);
  const left = leftOver(row);
  // ຈ່າຍໂດຍ HR ຕອນບໍ່ມີໂມດູນບັນຊີ (ບໍ່ມີ account_id) = ເງິນບໍ່ເຄີຍຢູ່ໃນບັນຊີ
  const inBooks = !!row.account_id;
  let expenseId: number | null = null;
  let confirmAccount: number | null = null;
  let subId = row.sub_category_id;
  const name = await actorName(actorId);
  if (inBooks) {
    const sub = await pickSub(body.sub_category_id, row, t);
    if (actual > 0 && !sub) return void await fail(400, "ກະລຸນາເລືອກລາຍການລາຍຈ່າຍ");
    if (sub && "error" in sub) return void await fail(400, sub.error);
    if (sub) subId = sub.sub._uuid;
    if (left) {
      confirmAccount = Number(body.account_id) || null;
      if (!confirmAccount) return void await fail(400, left > 0 ? "ກະລຸນາເລືອກບັນຊີທີ່ຮັບເງິນເຫຼືອຄືນ" : "ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເພີ່ມ");
      const account = await cashAccountOf(confirmAccount, fx, THIS_DOC, t);
      if ("error" in account) return void await fail(400, account.error);
      if (left < 0 && n(account.balance_treasury) < -left) return void await fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍເພີ່ມ");
      if (left > 0) await move(account, row, MOVE_IN, "BUDGET_REFUND", left, "ຮັບເງິນງົບທີ່ເຫຼືອຄືນ", actorId, t, date.date);
      else await move(account, row, MOVE_OUT, "BUDGET_EXTRA", -left, "ຈ່າຍງົບເພີ່ມ", actorId, t, date.date);
    }
    if (actual > 0 && sub) {
      const items = await BudgetRequestItem.findAll({ where: { request_id: row._uuid }, order: [["line_no", "ASC"], ["_uuid", "ASC"]], transaction: t });
      const proposer = await acrossBranches(() => Employee.findByPk(row.employee_id, { attributes: ["first_name", "last_name"] }));
      const expense = await recordLinkedExpense({
        link: { budget_settle_id: row._uuid }, billNo: row.number, payee: fullName(proposer), itemName: row.title, sub: { _uuid: sub.sub._uuid, name: sub.sub.name },
        account: await lockAccount(row.account_id!, t), amount: actual, date: date.date, description: `ສະຫຼຸບງົບ ${row.number} — ${row.title}`.slice(0, 500), actorId,
        items: itemsForExpense(items),
      }, t);
      expenseId = expense._uuid;
    }
  }
  await row.update({
    status: BR_DONE, sub_category_id: subId, confirm_date: date.date, confirm_account_id: confirmAccount, confirmedAt: new Date(), expense_id: expenseId, updatedAt: new Date(),
  }, { transaction: t });
  if (inBooks) await postBudgetSettle(row, t, actorId);
  await addLog(row._uuid, "confirm", name, left > 0 ? `ຮັບເງິນຄືນ ${moneyText(left, fx)}` : left < 0 ? `ຈ່າຍເພີ່ມ ${moneyText(-left, fx)}` : null, t);
  return {
    message: "ຢືນຢັນການສະຫຼຸບແລ້ວ",
    after: () => notifyProposer(row, "ຢືນຢັນການສະຫຼຸບງົບແລ້ວ ✅", [
      `${row.title} · ໃຊ້ຈິງ ${moneyText(actual, fx)}`,
      left > 0 ? `ໄດ້ຮັບເງິນຄືນ ${moneyText(left, fx)}` : left < 0 ? `ຈ່າຍເພີ່ມໃຫ້ ${moneyText(-left, fx)}` : null,
    ], actorId),
  };
});

/** PUT /budget-request/settle/return/:id { note } — ໃບບິນ / ຍອດບໍ່ຖືກ: ໃຫ້ຜູ້ສະເໜີສະຫຼຸບໃໝ່ */
export const returnBudgetSettle = moneyStep("Error returning budget settlement", async (row, req, t, fail, actorId) => {
  if (statusOf(row) !== BR_SETTLING) return void await fail(400, "ສົ່ງກັບໄດ້ສະເພາະໃບທີ່ລໍຢືນຢັນ");
  const note = textOf(req.body?.note);
  if (!note) return void await fail(400, "ກະລຸນາບອກວ່າໃຫ້ແກ້ຫຍັງ");
  const name = await actorName(actorId);
  await row.update({ status: BR_PAID, review_note: note, updatedAt: new Date() }, { transaction: t });
  await addLog(row._uuid, "settle_return", name, note, t);
  return {
    message: "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ແລ້ວ",
    after: () => notifyProposer(row, "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ ↩️", [row.title, note, name ? `ໂດຍ ${name}` : null], actorId),
  };
});

/** PUT /budget-request/settle/undo/:id — ຍົກເລີກການຢືນຢັນ: ລຶບລາຍຈ່າຍທີ່ບັນທຶກຄູ່, ກັບລາຍການເງິນ ແລະ ບັນຊີ → ລໍຢືນຢັນ */
export const undoBudgetSettle = moneyStep("Error undoing budget settlement", async (row, _req, t, fail, actorId) => {
  if (statusOf(row) !== BR_DONE || Number(row.pay_mode) !== PAY_TO_REQUESTER) return void await fail(400, "ຍົກເລີກໄດ້ສະເພາະການສະຫຼຸບທີ່ຢືນຢັນແລ້ວ");
  const left = leftOver(row);
  const account = left && row.confirm_account_id ? await lockAccount(row.confirm_account_id, t) : null;
  if (account && left > 0) {
    if (n(account.balance_treasury) < round2(left)) return void await fail(400, "ຍອດເງິນໃນບັນຊີບໍ່ພໍຄືນ — ຍົກເລີກບໍ່ໄດ້");
    await move(account, row, MOVE_OUT, "BUDGET_REFUND_CANCEL", left, "ຍົກເລີກຮັບເງິນງົບຄືນ", actorId, t);
  } else if (account) {
    await move(account, row, MOVE_IN, "BUDGET_EXTRA_CANCEL", -left, "ຍົກເລີກຈ່າຍງົບເພີ່ມ", actorId, t);
  }
  await reverseSource("BUDGET_SETTLE", row._uuid, t, actorId);
  await removeLinkedExpenses({ budget_settle_id: row._uuid }, t);
  await row.update({ status: BR_SETTLING, confirm_date: null, confirm_account_id: null, confirmedAt: null, expense_id: null, updatedAt: new Date() }, { transaction: t });
  await addLog(row._uuid, "undo", await actorName(actorId), null, t);
  return { message: "ຍົກເລີກການຢືນຢັນແລ້ວ — ກັບເປັນລໍຢືນຢັນ" };
});
