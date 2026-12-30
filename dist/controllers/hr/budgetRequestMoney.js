"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.undoBudgetSettle = exports.returnBudgetSettle = exports.confirmBudgetSettle = exports.unpayBudgetRequest = exports.payBudgetRequest = void 0;
const moment_1 = __importDefault(require("moment"));
const budgetRequest_1 = require("../../models/budgetRequest");
const employee_1 = __importDefault(require("../../models/employee"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const accountingAccess_1 = require("../../middleware/accountingAccess");
const tenant_1 = require("../../utils/tenant");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const journalHelpers_1 = require("../bansi/journalHelpers");
const accountMovement_1 = require("../bansi/accountMovement");
const glCore_1 = require("../bansi/glCore");
const glPosting_1 = require("../bansi/glPosting");
const expenseController_1 = require("../bansi/expenseController");
const budgetRequestKit_1 = require("./budgetRequestKit");
const budgetRequestController_1 = require("./budgetRequestController");
const approvers_1 = require("./approvers");
const cashAccount_1 = require("./cashAccount");
const payCurrency_1 = require("./payCurrency");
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
/** ລັອກໃບ + transaction; ລົງບັນຊີບໍ່ໄດ້ (ຍັງບໍ່ຜູກບັນຊີ, ງວດປິດ, ບໍ່ມີອັດຕາ) = ບໍ່ເຮັດຫຍັງເລີຍ */
const moneyStep = (label, work) => async (req, res) => {
    const t = await budgetRequest_1.BudgetRequest.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const row = await budgetRequest_1.BudgetRequest.findByPk(Number((0, bansiHelpers_1.decodeId)(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
        if (!row)
            return void await fail(404, NOT_FOUND);
        const result = await work(row, req, t, fail, Number((0, bansiHelpers_1.actorOf)(req)) || null);
        if (!result)
            return;
        await t.commit();
        await result.after?.();
        await (0, budgetRequestController_1.replyDetail)(req, res, row._uuid, result.message);
    }
    catch (error) {
        if (!t.finished)
            await t.rollback();
        if ((0, glCore_1.replyGlError)(res, error))
            return;
        (0, bansiHelpers_1.sendError)(res, error, label);
    }
};
const lockAccount = (id, t) => treasuryAcount_1.default.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
const move = (account, row, direction, source, amount, what, actorId, t, date) => (0, accountMovement_1.moveBalance)(account, {
    direction, amount, source, sourceId: row._uuid, docNumber: row.number, date, description: `${what} ${row.number} ${row.title}`.slice(0, 255), actorId,
}, t);
/** ລາຍການລາຍຈ່າຍທີ່ບັນຊີເລືອກ (ບໍ່ສົ່ງ = ທີ່ຢູ່ໃນໃບ) */
const pickSub = async (raw, row, t) => {
    const wanted = Number(raw) || Number(row.sub_category_id) || 0;
    return wanted ? (0, journalHelpers_1.resolveSubCategory)(wanted, EXPENSE_KIND, { t, keepId: row.sub_category_id }) : null;
};
/** PUT /budget-request/pay/:id { account_id, pay_date?, sub_category_id?, to_shop? (ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ: HR ຈ່າຍໃຫ້ຮ້ານເອງ = ຈົບ) } */
exports.payBudgetRequest = moneyStep("Error paying budget request", async (row, req, t, fail, actorId) => {
    if ((0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_APPROVED)
        return void await fail(400, "ຈ່າຍໄດ້ສະເພາະໃບທີ່ອະນຸມັດແລ້ວ ແລະ ຍັງບໍ່ໄດ້ຈ່າຍ");
    const body = req.body || {};
    const payDate = (0, journalHelpers_1.entryDateOf)(body.pay_date, "ວັນທີຈ່າຍ");
    if ("error" in payDate)
        return void await fail(400, payDate.error);
    const fx = await (0, budgetRequestKit_1.fxOf)(row);
    const hasBooks = await (0, accountingAccess_1.companyHasAccounting)();
    const amount = (0, payCurrency_1.roundMoney)(row.amount, await (0, budgetRequestKit_1.amountDecimals)(fx));
    const toShop = !hasBooks && Number(body.to_shop) === 1;
    let accountId = null;
    let subId = row.sub_category_id;
    if (hasBooks) {
        accountId = Number(body.account_id) || null;
        if (!accountId)
            return void await fail(400, "ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເງິນ");
        const sub = await pickSub(body.sub_category_id, row, t);
        if (sub && "error" in sub)
            return void await fail(400, sub.error);
        const account = await (0, cashAccount_1.cashAccountOf)(accountId, fx, THIS_DOC, t);
        if ("error" in account)
            return void await fail(400, account.error);
        if ((0, budgetRequestKit_1.n)(account.balance_treasury) < amount)
            return void await fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍ");
        await move(account, row, accountMovement_1.MOVE_OUT, "BUDGET_PAY", amount, "ຈ່າຍງົບ", actorId, t, payDate.date);
        if (sub)
            subId = sub.sub._uuid;
    }
    const { settle_days: days } = await (0, budgetRequestKit_1.readSetting)();
    const from = row.needed_date && String(row.needed_date) > payDate.date ? String(row.needed_date) : payDate.date;
    await row.update({
        status: toShop ? budgetRequest_1.BR_DONE : budgetRequest_1.BR_PAID, pay_mode: toShop ? budgetRequest_1.PAY_TO_SHOP : budgetRequest_1.PAY_TO_REQUESTER, account_id: accountId, sub_category_id: subId,
        pay_date: payDate.date, paid_amount: amount,
        pay_rate: fx.currency_id && hasBooks ? await (0, glCore_1.rateOf)(fx.currency_id, payDate.date, t) : null, paidbyid: actorId,
        settle_due: toShop ? null : (0, moment_1.default)(from).add(days, "days").format("YYYY-MM-DD"), last_reminded: null,
        actual: toShop ? amount : 0, ...(toShop ? { confirm_date: payDate.date, confirmedAt: new Date() } : {}), updatedAt: new Date(),
    }, { transaction: t });
    if (hasBooks)
        await (0, glPosting_1.postBudgetPay)(row, t, actorId);
    await (0, budgetRequestKit_1.addLog)(row._uuid, toShop ? "pay_shop" : "pay", await (0, budgetRequestKit_1.actorName)(actorId), (0, payCurrency_1.moneyText)(amount, fx), t);
    return {
        message: toShop ? "ບັນທຶກວ່າຈ່າຍໃຫ້ຮ້ານແລ້ວ" : "ຈ່າຍເງິນແລ້ວ — ລໍຜູ້ສະເໜີສະຫຼຸບການໃຊ້",
        after: () => (0, budgetRequestKit_1.notifyProposer)(row, toShop ? "ຈ່າຍໃຫ້ຮ້ານແລ້ວ ✅" : "ຈ່າຍເງິນງົບໃຫ້ແລ້ວ 💵", [
            (0, budgetRequestKit_1.summaryLine)(row, fx), toShop ? null : `ໃຊ້ແລ້ວ ສະຫຼຸບພ້ອມໃບບິນ ພາຍໃນ ${(0, budgetRequestKit_1.dayText)(row.settle_due)}`,
        ], actorId),
    };
});
/** PUT /budget-request/unpay/:id — ຍົກເລີກການຈ່າຍ: ເງິນກັບເຂົ້າບັນຊີ + ກັບລາຍການບັນຊີຄູ່ → ລໍຈ່າຍ */
exports.unpayBudgetRequest = moneyStep("Error cancelling budget payment", async (row, _req, t, fail, actorId) => {
    const shopByHr = (0, budgetRequestKit_1.statusOf)(row) === budgetRequest_1.BR_DONE && Number(row.pay_mode) === budgetRequest_1.PAY_TO_SHOP && !row.expense_id;
    if ((0, budgetRequestKit_1.statusOf)(row) === budgetRequest_1.BR_DONE && row.expense_id && Number(row.pay_mode) === budgetRequest_1.PAY_TO_SHOP) {
        return void await fail(400, "ໃບນີ້ຈ່າຍດ້ວຍລາຍຈ່າຍ — ຍົກເລີກລາຍຈ່າຍນັ້ນແທນ");
    }
    if ((0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_PAID && !shopByHr)
        return void await fail(400, "ຍົກເລີກການຈ່າຍໄດ້ສະເພາະໃບທີ່ຍັງບໍ່ໄດ້ສະຫຼຸບ");
    const account = row.account_id ? await lockAccount(row.account_id, t) : null;
    if (account)
        await move(account, row, accountMovement_1.MOVE_IN, "BUDGET_PAY_CANCEL", (0, budgetRequestKit_1.n)(row.paid_amount), "ຍົກເລີກຈ່າຍງົບ", actorId, t);
    await (0, glCore_1.reverseSource)("BUDGET_PAY", row._uuid, t, actorId);
    // ການສະຫຼຸບທີ່ເຄີຍສົ່ງມາ (ແລ້ວຖືກສົ່ງກັບ) ໃຊ້ບໍ່ໄດ້ແລ້ວ
    await budgetRequest_1.BudgetRequestItem.destroy({ where: { request_id: row._uuid, extra: 1 }, transaction: t });
    await budgetRequest_1.BudgetRequestItem.update({ actual: null }, { where: { request_id: row._uuid }, transaction: t });
    await row.update({
        status: budgetRequest_1.BR_APPROVED, pay_mode: null, account_id: null, pay_date: null, pay_rate: null, paid_amount: 0, paidbyid: null, settle_due: null, last_reminded: null,
        actual: 0, settle_note: null, settledAt: null, confirm_date: null, confirmedAt: null, updatedAt: new Date(),
    }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, "unpay", await (0, budgetRequestKit_1.actorName)(actorId), null, t);
    return { message: "ຍົກເລີກການຈ່າຍແລ້ວ" };
});
/** PUT /budget-request/settle/confirm/:id { confirm_date?, account_id? (ບັນຊີຮັບເງິນເຫຼືອ / ຈ່າຍເພີ່ມ), sub_category_id? } */
exports.confirmBudgetSettle = moneyStep("Error confirming budget settlement", async (row, req, t, fail, actorId) => {
    if ((0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_SETTLING)
        return void await fail(400, "ຢືນຢັນໄດ້ສະເພາະໃບທີ່ສະຫຼຸບແລ້ວ ແລະ ລໍຢືນຢັນ");
    const body = req.body || {};
    const date = (0, journalHelpers_1.entryDateOf)(body.confirm_date, "ວັນທີຢືນຢັນ");
    if ("error" in date)
        return void await fail(400, date.error);
    if (row.pay_date && date.date < String(row.pay_date))
        return void await fail(400, `ວັນທີຢືນຢັນຕ້ອງບໍ່ກ່ອນວັນທີຈ່າຍເງິນ (${(0, budgetRequestKit_1.dayText)(row.pay_date)})`);
    const fx = await (0, budgetRequestKit_1.fxOf)(row);
    const actual = (0, budgetRequestKit_1.n)(row.actual);
    const left = (0, budgetRequestKit_1.leftOver)(row);
    // ຈ່າຍໂດຍ HR ຕອນບໍ່ມີໂມດູນບັນຊີ (ບໍ່ມີ account_id) = ເງິນບໍ່ເຄີຍຢູ່ໃນບັນຊີ
    const inBooks = !!row.account_id;
    let expenseId = null;
    let confirmAccount = null;
    let subId = row.sub_category_id;
    const name = await (0, budgetRequestKit_1.actorName)(actorId);
    if (inBooks) {
        const sub = await pickSub(body.sub_category_id, row, t);
        if (actual > 0 && !sub)
            return void await fail(400, "ກະລຸນາເລືອກລາຍການລາຍຈ່າຍ");
        if (sub && "error" in sub)
            return void await fail(400, sub.error);
        if (sub)
            subId = sub.sub._uuid;
        if (left) {
            confirmAccount = Number(body.account_id) || null;
            if (!confirmAccount)
                return void await fail(400, left > 0 ? "ກະລຸນາເລືອກບັນຊີທີ່ຮັບເງິນເຫຼືອຄືນ" : "ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເພີ່ມ");
            const account = await (0, cashAccount_1.cashAccountOf)(confirmAccount, fx, THIS_DOC, t);
            if ("error" in account)
                return void await fail(400, account.error);
            if (left < 0 && (0, budgetRequestKit_1.n)(account.balance_treasury) < -left)
                return void await fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍເພີ່ມ");
            if (left > 0)
                await move(account, row, accountMovement_1.MOVE_IN, "BUDGET_REFUND", left, "ຮັບເງິນງົບທີ່ເຫຼືອຄືນ", actorId, t, date.date);
            else
                await move(account, row, accountMovement_1.MOVE_OUT, "BUDGET_EXTRA", -left, "ຈ່າຍງົບເພີ່ມ", actorId, t, date.date);
        }
        if (actual > 0 && sub) {
            const items = await budgetRequest_1.BudgetRequestItem.findAll({ where: { request_id: row._uuid }, order: [["line_no", "ASC"], ["_uuid", "ASC"]], transaction: t });
            const proposer = await (0, tenant_1.acrossBranches)(() => employee_1.default.findByPk(row.employee_id, { attributes: ["first_name", "last_name"] }));
            const expense = await (0, expenseController_1.recordLinkedExpense)({
                link: { budget_settle_id: row._uuid }, billNo: row.number, payee: (0, approvers_1.fullName)(proposer), itemName: row.title, sub: { _uuid: sub.sub._uuid, name: sub.sub.name },
                account: await lockAccount(row.account_id, t), amount: actual, date: date.date, description: `ສະຫຼຸບງົບ ${row.number} — ${row.title}`.slice(0, 500), actorId,
                items: (0, budgetRequestKit_1.itemsForExpense)(items),
            }, t);
            expenseId = expense._uuid;
        }
    }
    await row.update({
        status: budgetRequest_1.BR_DONE, sub_category_id: subId, confirm_date: date.date, confirm_account_id: confirmAccount, confirmedAt: new Date(), expense_id: expenseId, updatedAt: new Date(),
    }, { transaction: t });
    if (inBooks)
        await (0, glPosting_1.postBudgetSettle)(row, t, actorId);
    await (0, budgetRequestKit_1.addLog)(row._uuid, "confirm", name, left > 0 ? `ຮັບເງິນຄືນ ${(0, payCurrency_1.moneyText)(left, fx)}` : left < 0 ? `ຈ່າຍເພີ່ມ ${(0, payCurrency_1.moneyText)(-left, fx)}` : null, t);
    return {
        message: "ຢືນຢັນການສະຫຼຸບແລ້ວ",
        after: () => (0, budgetRequestKit_1.notifyProposer)(row, "ຢືນຢັນການສະຫຼຸບງົບແລ້ວ ✅", [
            `${row.title} · ໃຊ້ຈິງ ${(0, payCurrency_1.moneyText)(actual, fx)}`,
            left > 0 ? `ໄດ້ຮັບເງິນຄືນ ${(0, payCurrency_1.moneyText)(left, fx)}` : left < 0 ? `ຈ່າຍເພີ່ມໃຫ້ ${(0, payCurrency_1.moneyText)(-left, fx)}` : null,
        ], actorId),
    };
});
/** PUT /budget-request/settle/return/:id { note } — ໃບບິນ / ຍອດບໍ່ຖືກ: ໃຫ້ຜູ້ສະເໜີສະຫຼຸບໃໝ່ */
exports.returnBudgetSettle = moneyStep("Error returning budget settlement", async (row, req, t, fail, actorId) => {
    if ((0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_SETTLING)
        return void await fail(400, "ສົ່ງກັບໄດ້ສະເພາະໃບທີ່ລໍຢືນຢັນ");
    const note = (0, budgetRequestKit_1.textOf)(req.body?.note);
    if (!note)
        return void await fail(400, "ກະລຸນາບອກວ່າໃຫ້ແກ້ຫຍັງ");
    const name = await (0, budgetRequestKit_1.actorName)(actorId);
    await row.update({ status: budgetRequest_1.BR_PAID, review_note: note, updatedAt: new Date() }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, "settle_return", name, note, t);
    return {
        message: "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ແລ້ວ",
        after: () => (0, budgetRequestKit_1.notifyProposer)(row, "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ ↩️", [row.title, note, name ? `ໂດຍ ${name}` : null], actorId),
    };
});
/** PUT /budget-request/settle/undo/:id — ຍົກເລີກການຢືນຢັນ: ລຶບລາຍຈ່າຍທີ່ບັນທຶກຄູ່, ກັບລາຍການເງິນ ແລະ ບັນຊີ → ລໍຢືນຢັນ */
exports.undoBudgetSettle = moneyStep("Error undoing budget settlement", async (row, _req, t, fail, actorId) => {
    if ((0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_DONE || Number(row.pay_mode) !== budgetRequest_1.PAY_TO_REQUESTER)
        return void await fail(400, "ຍົກເລີກໄດ້ສະເພາະການສະຫຼຸບທີ່ຢືນຢັນແລ້ວ");
    const left = (0, budgetRequestKit_1.leftOver)(row);
    const account = left && row.confirm_account_id ? await lockAccount(row.confirm_account_id, t) : null;
    if (account && left > 0) {
        if ((0, budgetRequestKit_1.n)(account.balance_treasury) < (0, glCore_1.round2)(left))
            return void await fail(400, "ຍອດເງິນໃນບັນຊີບໍ່ພໍຄືນ — ຍົກເລີກບໍ່ໄດ້");
        await move(account, row, accountMovement_1.MOVE_OUT, "BUDGET_REFUND_CANCEL", left, "ຍົກເລີກຮັບເງິນງົບຄືນ", actorId, t);
    }
    else if (account) {
        await move(account, row, accountMovement_1.MOVE_IN, "BUDGET_EXTRA_CANCEL", -left, "ຍົກເລີກຈ່າຍງົບເພີ່ມ", actorId, t);
    }
    await (0, glCore_1.reverseSource)("BUDGET_SETTLE", row._uuid, t, actorId);
    await (0, expenseController_1.removeLinkedExpenses)({ budget_settle_id: row._uuid }, t);
    await row.update({ status: budgetRequest_1.BR_SETTLING, confirm_date: null, confirm_account_id: null, confirmedAt: null, expense_id: null, updatedAt: new Date() }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, "undo", await (0, budgetRequestKit_1.actorName)(actorId), null, t);
    return { message: "ຍົກເລີກການຢືນຢັນແລ້ວ — ກັບເປັນລໍຢືນຢັນ" };
});
