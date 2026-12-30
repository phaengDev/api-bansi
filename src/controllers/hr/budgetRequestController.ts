import { Request, Response } from "express";
import { Op, Transaction } from "sequelize";
import {
  BR_APPROVED, BR_CANCELLED, BR_DRAFT, BR_OVER, BR_PAID, BR_PENDING, BR_REJECTED, BR_RETURNED, BR_SETTLING, BR_WAITING,
  BUDGET_KINDS, BudgetRequest, BudgetRequestFile, BudgetRequestItem, BudgetRequestSetting, BudgetKind, FILE_QUOTE, FILE_RECEIPT,
} from "../../models/budgetRequest";
import Employee from "../../models/employee";
import FinanceSubCategory from "../../models/financeSubCategory";
import FinanceCategories from "../../models/typeIncomeModel";
import { companyHasAccounting, isAccounting } from "../../middleware/accountingAccess";
import { accountOfEmployee, activeAccount } from "../../queries/session";
import { currencyMap } from "../../queries/currencies";
import { readBranchScope } from "../../utils/branchScope";
import { acrossBranches, runInBranches } from "../../utils/tenant";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { round2 } from "../bansi/glCore";
import { approverIds, fullName, notifyApprovers } from "./approvers";
import { selfEmployee } from "./attendanceController";
import {
  KIND_NAMES, LogAction, actorName, addLog, amountDecimals, budgetApprover, budgetOf, canOpenBudget, canPayBudget, canPropose, dayText, discardUploads, fileLinkOf,
  fileOfLink, fxOf, leftOver, logsOf, myActions, n, notifyPayers, notifyProposer, numberOf, parseActual, parsePlan, partsInclude, personInclude,
  presentRequests, readSetting, replaceFiles, sendBudgetFile, staffActions, stateOf, statusOf, summaryLine, textOf,
} from "./budgetRequestKit";
import { BASE_FX, currencyFx, fxJson, moneyText } from "./payCurrency";
import { WORKING, nowLao } from "./workCalendar";

/**
 * ສະເໜີງົບ — ຫົວໜ້າວາງແຜນ + ລວມລາຍການ + ລວມເງິນ ແລ້ວສະເໜີໃຫ້ປະທານອະນຸມັດ (ຂັ້ນດຽວ) ກ່ອນໃຊ້ເງິນ:
 * ຮ່າງ → ລໍອະນຸມັດ → ອະນຸມັດແລ້ວ (ລໍຈ່າຍ) → ໄດ້ຮັບເງິນ (ລໍສະຫຼຸບ) → ລໍຢືນຢັນ → ຈົບ; ປະທານສົ່ງກັບໃຫ້ແກ້ໄດ້;
 * ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ = ປະທານອະນຸມັດສ່ວນເກີນກ່ອນ. ບັນຊີຈ່າຍ / ຢືນຢັນ ຢູ່ budgetRequestMoney.
 * - ຜູ້ສະເໜີ (app ແລະ ຂອງຂ້ອຍໃນເວັບ): /budget-request/me/…  - ຜູ້ອະນຸມັດ: /approve/me/budget (approvalController ເອີ້ນ handler ຢູ່ນີ້)
 * - HR / ບັນຊີ (ເວັບ): POST /budget-request/fetch, GET /budget-request/:id, ຕັ້ງຄ່າ; HR ສະເໜີແທນຫົວໜ້າ: /budget-request/create, /update/:id
 */

const NOT_FOUND = "ບໍ່ພົບໃບສະເໜີງົບ";
type Fail = (code: number, message: string) => Promise<void>;

/** ຫໍ່ transaction: fail() = rollback + ຕອບ; ໄຟລ໌ທີ່ອັບໂຫຼດມາແລ້ວຖືກລຶບເມື່ອບໍ່ສຳເລັດ */
const inTransaction = (label: string, work: (req: any, res: Response, t: Transaction, fail: Fail) => Promise<unknown>) => async (req: Request<any>, res: Response) => {
  const t = await BudgetRequest.sequelize!.transaction();
  let open = true;
  const fail: Fail = async (code, message) => {
    open = false;
    await t.rollback();
    discardUploads(req);
    res.status(code).json({ message });
  };
  try {
    await work(req, res, t, fail);
  } catch (error) {
    if (open && !(t as any).finished) {
      await t.rollback();
      discardUploads(req);
    }
    sendError(res, error, label);
  }
};

// ================= ຜູ້ສະເໜີ

type Me = { me: number; employee: Employee; name: string };
const selfOf = async (req: Request): Promise<Me | { code: number; message: string }> => {
  const self = await selfEmployee(req, []);
  if ("code" in self) return self;
  return { me: Number(self.employee._uuid), employee: self.employee, name: fullName(self.employee) };
};

/** ໃບຂອງຂ້ອຍ (ທຸກສາຂາ — ຂອງຕົນເອງ) */
const mineById = (id: number, me: number, t?: Transaction, include: any[] = []) => acrossBranches(() =>
  BudgetRequest.findOne({ where: { _uuid: id, employee_id: me }, include, transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}) }));

const myDetail = async (id: number, me: number) => {
  // ຂໍ້ມູນຜູ້ສະເໜີ ຕ້ອງມີໃນໃບພິມ
  const row = await mineById(id, me, undefined, [...partsInclude, personInclude]);
  if (!row) return null;
  return { ...(await presentRequests([row]))[0], can: myActions(statusOf(row)), logs: await logsOf(id) };
};

/** ມີຜູ້ອະນຸມັດຄົນອື່ນ (ບໍ່ແມ່ນຜູ້ສະເໜີເອງ) ບໍ — ບໍ່ມີ = ສົ່ງບໍ່ໄດ້ (ບໍ່ອະນຸມັດໃຫ້ຕົນເອງ) */
const hasApprover = async (employee: Employee) =>
  (await approverIds("budget", employee.branch_id ?? null)).some((id) => id !== Number(employee._uuid));
const NO_APPROVER = "ຍັງບໍ່ມີຜູ້ອະນຸມັດງົບ — ໃຫ້ HR ຕິກສິດ \"ອະນຸມັດງົບ\" ໃຫ້ປະທານ ໃນໜ້າຜູ້ໃຊ້ລະບົບ ກ່ອນ";

/** GET /budget-request/me — ໃບຂອງຂ້ອຍ (ໃໝ່ສຸດກ່ອນ) + ສະເໜີໄດ້ບໍ */
export const getMyBudgetRequests = async (req: Request, res: Response) => {
  try {
    const self = await selfOf(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const [rows, allowed] = await Promise.all([
      acrossBranches(() => BudgetRequest.findAll({ where: { employee_id: self.me }, order: [["_uuid", "DESC"]] })),
      canPropose(self.me),
    ]);
    const data = (await presentRequests(rows)).map((r, i) => ({ ...r, can: myActions(statusOf(rows[i])) }));
    res.status(200).json({ data, can_propose: allowed, to_settle: data.filter((r) => r.state === "paid").length });
  } catch (error) {
    sendError(res, error, "Error getting my budget requests");
  }
};

/** ຂໍ້ມູນສຳລັບຟອມ: ປະເພດ, ສະກຸນ, ລາຍການລາຍຈ່າຍ (ບໍລິສັດທີ່ມີໂມດູນບັນຊີ), ກຳນົດສະຫຼຸບ */
const formOptions = async () => {
  const [books, currencies, setting] = await Promise.all([companyHasAccounting(), currencyMap(), readSetting()]);
  const subs: any[] = books
    ? await FinanceSubCategory.findAll({
      where: { status: 1 }, attributes: ["_uuid", "name"],
      include: [{ model: FinanceCategories, as: "category", attributes: ["type_code", "type_name"], where: { typestatus: 2, status: 1 }, required: true }],
      order: [[{ model: FinanceCategories, as: "category" }, "type_code", "ASC"], ["sort", "ASC"], ["_uuid", "ASC"]],
    })
    : [];
  const foreign = await Promise.all([...currencies.keys()].map((id) => currencyFx(id)));
  return {
    kinds: BUDGET_KINDS.map((code) => ({ code, name: KIND_NAMES[code] })),
    currencies: [BASE_FX, ...foreign.filter((fx) => fx.currency_id !== null)].map((fx) => ({ ...fxJson(fx), amount_decimals: books ? 0 : fx.decimals })),
    subs: subs.map((s) => ({ _uuid: s._uuid, name: s.name, category: s.category.type_name })),
    settle_days: setting.settle_days,
  };
};

/** GET /budget-request/me/options — ຟອມຂອງຜູ້ສະເໜີ + ມີຜູ້ອະນຸມັດບໍ */
export const getMyBudgetOptions = async (req: Request, res: Response) => {
  try {
    const self = await selfOf(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const [options, approver] = await Promise.all([formOptions(), hasApprover(self.employee)]);
    res.status(200).json({ data: { ...options, has_approver: approver } });
  } catch (error) {
    sendError(res, error, "Error getting budget request options");
  }
};

/** GET /budget-request/me/:id */
export const getMyBudgetRequest = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfOf(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const data = await myDetail(Number(decodeId(req)) || 0, self.me);
    if (!data) {
      res.status(404).json({ message: NOT_FOUND });
      return;
    }
    res.status(200).json({ data });
  } catch (error) {
    sendError(res, error, "Error getting my budget request");
  }
};

/** ຜູ້ບັນທຶກໃບ: ຜູ້ສະເໜີເອງ ຫຼື HR ສະເໜີແທນ (forOther) */
type Writer = { name: string | null; userId: number | null; forOther: boolean };
type Saved = { error: string; code?: number } | { row: BudgetRequest; done: () => Promise<void> };

/**
 * ບັນທຶກໃບຂອງ [owner] (multipart ຫຼື JSON): { kind, title, reason, needed_date, currency_id?, sub_category_id?,
 * items: [{ name, quantity, unit?, unit_price }], keep_files?: [id], files (ໃບສະເໜີລາຄາ) }.
 * submit false = ເກັບຮ່າງ (ໃສ່ບໍ່ຄົບໄດ້), true = ສົ່ງໃຫ້ປະທານ. done() ເອີ້ນຫຼັງ commit (ລຶບໄຟລ໌ເກົ່າ + ແຈ້ງເຕືອນ)
 */
const saveRequest = async (req: Request, t: Transaction, owner: Employee, existing: BudgetRequest | null, submit: boolean, by: Writer): Promise<Saved> => {
  const ownerId = Number(owner._uuid);
  // ໃບທີ່ຖືກສົ່ງກັບໃຫ້ແກ້ = ວຽກທີ່ດຳເນີນຢູ່ ແກ້ຕໍ່ໄດ້ ເຖິງຖືກປິດສິດພາຍຫຼັງ
  const underway = !!existing && statusOf(existing) === BR_RETURNED;
  if (!underway && !(await canPropose(ownerId))) return { code: 403, error: "ບໍ່ມີສິດສະເໜີງົບ — HR ເປີດສິດໃຫ້ໄດ້ໃນ ສະເໜີງົບ → ຕັ້ງຄ່າ" };

  const body = req.body || {};
  const kind = (BUDGET_KINDS as readonly string[]).includes(body.kind) ? (body.kind as BudgetKind) : null;
  const title = textOf(body.title, 200);
  const reason = textOf(body.reason, 1000);
  const neededDate = body.needed_date ? toDateOnly(body.needed_date) : null;
  if (!title) return { error: "ກະລຸນາປ້ອນຊື່ງານ / ສິ່ງທີ່ຈະຊື້" };
  if (body.needed_date && !neededDate) return { error: "ວັນທີທີ່ຕ້ອງໃຊ້ເງິນບໍ່ຖືກຕ້ອງ" };
  const currencyId = Number(body.currency_id) || null;
  if (currencyId && !(await currencyMap()).has(currencyId)) return { error: "ບໍ່ພົບສະກຸນເງິນ" };
  const fx = await currencyFx(currencyId);
  const plan = parsePlan(body.items, await amountDecimals(fx));
  if ("error" in plan) return plan;
  const subId = Number(body.sub_category_id) || null;
  if (subId) {
    const sub: any = await FinanceSubCategory.findOne({
      where: { _uuid: subId }, include: [{ model: FinanceCategories, as: "category", where: { typestatus: 2 }, required: true }], transaction: t,
    });
    if (!sub) return { error: "ບໍ່ພົບລາຍການລາຍຈ່າຍ" };
  }
  if (submit) {
    if (!kind) return { error: "ກະລຸນາເລືອກປະເພດ" };
    if (!reason) return { error: "ກະລຸນາປ້ອນເຫດຜົນ / ລາຍລະອຽດຂອງແຜນ" };
    if (!neededDate) return { error: "ກະລຸນາເລືອກວັນທີທີ່ຕ້ອງໃຊ້ເງິນ" };
    if (!plan.items.length) return { error: "ກະລຸນາເພີ່ມລາຍການຢ່າງໜ້ອຍ 1 ລາຍການ" };
    if (plan.total <= 0) return { error: "ຍອດລວມຕ້ອງຫຼາຍກວ່າ 0" };
    if (!(await hasApprover(owner))) return { error: NO_APPROVER };
  }

  const values: any = {
    kind: kind ?? "other", title, reason, needed_date: neededDate, currency_id: fx.currency_id, sub_category_id: subId, amount: plan.total, updatedAt: new Date(),
    ...(submit ? { status: BR_PENDING, submittedAt: new Date(), review_note: null, reviewedbyid: null, reviewedAt: null } : {}),
  };
  const row = existing ?? await acrossBranches(() => BudgetRequest.create({ ...values, employee_id: ownerId, status: submit ? BR_PENDING : BR_DRAFT }, { transaction: t }));
  if (existing) await existing.update(values, { transaction: t });
  if (!row.number) await row.update({ number: numberOf(row._uuid) }, { transaction: t });
  await BudgetRequestItem.destroy({ where: { request_id: row._uuid }, transaction: t });
  if (plan.items.length) {
    await BudgetRequestItem.bulkCreate(plan.items.map((item, index) => ({ ...item, request_id: row._uuid, line_no: index + 1 })), { transaction: t });
  }
  const files = await replaceFiles(row._uuid, FILE_QUOTE, body.keep_files, req, t);
  if ("error" in files) return files;
  const ownerName = fullName(owner);
  if (submit) await addLog(row._uuid, "submit", by.name, by.forOther ? `ສະເໜີໃນນາມ ${ownerName}` : null, t);
  return {
    row,
    done: async () => {
      files.cleanup();
      if (!submit) return;
      const writer = by.forOther && by.name ? `ບັນທຶກແທນໂດຍ ${by.name}` : null;
      await announceToApprovers(row, ownerName, writer);
      // ເຈົ້າຂອງໃບຕ້ອງຮູ້ວ່າມີໃບໃນນາມຕົນ — ບໍ່ຖືກກໍຖອນຄືນ / ຍົກເລີກເອງໄດ້
      if (by.forOther) await notifyProposer(row, "ມີໃບສະເໜີງົບໃນນາມທ່ານ 📋", [summaryLine(row, fx), writer, "ບໍ່ຖືກຕ້ອງ = ເປີດໃບ ແລ້ວຖອນຄືນ ຫຼື ຍົກເລີກໄດ້"], by.userId);
    },
  };
};

/** POST /budget-request/me, PUT /budget-request/me/:id — + { submit: 0|1 } (0 = ເກັບຮ່າງ) */
const saveMine = (creating: boolean) => inTransaction("Error saving budget request", async (req, res, t, fail) => {
  const self = await selfOf(req);
  if ("code" in self) return fail(self.code, self.message);
  const existing = creating ? null : await mineById(Number(decodeId(req)) || 0, self.me, t);
  if (!creating && !existing) return fail(404, NOT_FOUND);
  if (existing && !myActions(statusOf(existing)).edit) return fail(400, "ແກ້ໄດ້ສະເພາະຮ່າງ ຫຼື ໃບທີ່ຖືກສົ່ງກັບໃຫ້ແກ້");
  const submit = Number(req.body?.submit) === 1;
  const saved = await saveRequest(req, t, self.employee, existing, submit, { name: self.name, userId: null, forOther: false });
  if ("error" in saved) return fail(saved.code ?? 400, saved.error);
  await t.commit();
  await saved.done();
  res.status(200).json({ message: submit ? "ສົ່ງໃຫ້ປະທານອະນຸມັດແລ້ວ" : "ເກັບຮ່າງໄວ້ແລ້ວ", data: await myDetail(saved.row._uuid, self.me) });
});
export const createMyBudgetRequest = saveMine(true);
export const updateMyBudgetRequest = saveMine(false);

const announceToApprovers = async (row: BudgetRequest, name: string, writer: string | null) => {
  const fx = await fxOf(row);
  await notifyApprovers("budget", Number(row.employee_id), row._uuid, `📋 ${name} ສະເໜີງົບ${KIND_NAMES[row.kind] ?? ""}`,
    [summaryLine(row, fx), row.needed_date ? `ຕ້ອງໃຊ້ ${dayText(row.needed_date)}` : null, writer].filter(Boolean).join("\n"));
};

/** ຂັ້ນຕອນນ້ອຍຂອງຜູ້ສະເໜີ: ຖອນຄືນມາແກ້ / ຍົກເລີກ */
const changeMine = (action: "recall" | "cancel", status: number, message: string, refused: string) =>
  inTransaction("Error updating budget request", async (req, res, t, fail) => {
    const self = await selfOf(req);
    if ("code" in self) return fail(self.code, self.message);
    const row = await mineById(Number(decodeId(req)) || 0, self.me, t);
    if (!row) return fail(404, NOT_FOUND);
    if (!myActions(statusOf(row))[action]) return fail(400, refused);
    const wasApproved = statusOf(row) === BR_APPROVED;
    await row.update({ status, updatedAt: new Date() }, { transaction: t });
    await addLog(row._uuid, action, self.name, null, t);
    await t.commit();
    // ບັນຊີຖືກແຈ້ງໃຫ້ຈ່າຍແລ້ວ
    if (wasApproved) await notifyPayers(row, "ໃບສະເໜີງົບຖືກຍົກເລີກ — ບໍ່ຕ້ອງຈ່າຍ", [summaryLine(row, await fxOf(row)), self.name], null);
    res.status(200).json({ message, data: await myDetail(row._uuid, self.me) });
  });
/** PUT /budget-request/me/:id/recall — ຍັງລໍອະນຸມັດ: ຖອນຄືນມາເປັນຮ່າງ ເພື່ອແກ້ */
export const recallMyBudgetRequest = changeMine("recall", BR_DRAFT, "ຖອນຄືນມາແກ້ແລ້ວ — ແກ້ແລ້ວກົດສົ່ງໃໝ່", "ຖອນຄືນໄດ້ສະເພາະໃບທີ່ຍັງລໍອະນຸມັດ");
/** PUT /budget-request/me/:id/cancel — ຍັງບໍ່ໄດ້ຮັບເງິນ */
export const cancelMyBudgetRequest = changeMine("cancel", BR_CANCELLED, "ຍົກເລີກໃບສະເໜີງົບແລ້ວ", "ຍົກເລີກບໍ່ໄດ້ — ໃບນີ້ຈ່າຍເງິນແລ້ວ ຫຼື ຈົບແລ້ວ");

/** DELETE /budget-request/me/:id — ລຶບຮ່າງ */
export const deleteMyBudgetRequest = inTransaction("Error deleting budget request", async (req, res, t, fail) => {
  const self = await selfOf(req);
  if ("code" in self) return fail(self.code, self.message);
  const row = await mineById(Number(decodeId(req)) || 0, self.me, t);
  if (!row) return fail(404, NOT_FOUND);
  if (!myActions(statusOf(row)).remove) return fail(400, "ລຶບໄດ້ສະເພາະຮ່າງ");
  const files = await replaceFiles(row._uuid, FILE_QUOTE, [], req, t);
  if ("error" in files) return fail(400, files.error);
  await BudgetRequestItem.destroy({ where: { request_id: row._uuid }, transaction: t });
  // ຮ່າງທີ່ເຄີຍສົ່ງແລ້ວ (ຖອນຄືນມາ) ເກັບເປັນ "ຍົກເລີກ" ເພື່ອໃຫ້ຍັງເຫັນເສັ້ນທາງ
  if (row.submittedAt) {
    await row.update({ status: BR_CANCELLED, updatedAt: new Date() }, { transaction: t });
    await addLog(row._uuid, "cancel", self.name, null, t);
  } else {
    await acrossBranches(() => row.destroy({ transaction: t }));
  }
  await t.commit();
  files.cleanup();
  res.status(200).json({ message: "ລຶບຮ່າງແລ້ວ" });
});

/**
 * ສະຫຼຸບການໃຊ້ (multipart): { items: [{ _uuid, actual } | { name, actual }], note?, keep_files?, files (ໃບບິນ) } —
 * ບໍ່ເກີນເງິນທີ່ໄດ້ຮັບ = ລໍບັນຊີຢືນຢັນ; ເກີນ = ລໍປະທານອະນຸມັດສ່ວນເກີນກ່ອນ
 */
const settleRow = async (req: Request, row: BudgetRequest, name: string | null, actorId: number | null, t: Transaction): Promise<{ error: string } | { done: () => Promise<void> }> => {
  if (statusOf(row) !== BR_PAID) return { error: "ສະຫຼຸບໄດ້ສະເພາະໃບທີ່ໄດ້ຮັບເງິນແລ້ວ ແລະ ຍັງບໍ່ໄດ້ສະຫຼຸບ" };
  const body = req.body || {};
  const fx = await fxOf(row);
  const items = await BudgetRequestItem.findAll({ where: { request_id: row._uuid }, order: [["line_no", "ASC"]], transaction: t });
  const parsed = parseActual(body.items, items, await amountDecimals(fx));
  if ("error" in parsed) return { error: parsed.error! };
  const paid = n(row.paid_amount);
  const over = parsed.total > paid;
  const note = textOf(body.note, 1000);
  if (over && !note) return { error: "ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ — ກະລຸນາບອກເຫດຜົນ ເພື່ອໃຫ້ປະທານພິຈາລະນາ" };
  await BudgetRequestItem.destroy({ where: { request_id: row._uuid, extra: 1 }, transaction: t });
  for (const item of items) if (Number(item.extra) === 0) await item.update({ actual: parsed.actual.get(item._uuid) ?? 0 } as any, { transaction: t });
  if (parsed.extras.length) {
    await BudgetRequestItem.bulkCreate(parsed.extras.map((extra, index) => ({
      request_id: row._uuid, line_no: items.length + index + 1, name: extra.name, quantity: 1, unit_price: 0, amount: 0, actual: extra.actual, extra: 1,
    })), { transaction: t });
  }
  const files = await replaceFiles(row._uuid, FILE_RECEIPT, body.keep_files, req, t);
  if ("error" in files) return { error: files.error };
  await row.update({ status: over ? BR_OVER : BR_SETTLING, actual: parsed.total, settle_note: note, settledAt: new Date(), updatedAt: new Date() }, { transaction: t });
  await addLog(row._uuid, "settle", name, `ໃຊ້ຈິງ ${moneyText(parsed.total, fx)}`, t);
  return {
    done: async () => {
      files.cleanup();
      const left = leftOver(row);
      const line = `ໄດ້ຮັບ ${moneyText(paid, fx)} · ໃຊ້ຈິງ ${moneyText(parsed.total, fx)}`;
      if (over) {
        await notifyApprovers("budget", Number(row.employee_id), row._uuid, `⚠️ ${name ?? ""} ໃຊ້ເກີນງົບທີ່ໄດ້ຮັບ ${moneyText(-left, fx)}`.trim(), `${row.title}\n${line}\n${note ?? ""}`.trim());
      } else {
        await notifyPayers(row, "ສະຫຼຸບງົບແລ້ວ — ລໍຢືນຢັນ 🧾", [`${row.title} · ${name ?? ""}`, line, left > 0 ? `ສົ່ງເງິນຄືນ ${moneyText(left, fx)}` : null], actorId);
      }
    },
  };
};

/** PUT /budget-request/me/:id/settle */
export const settleMyBudgetRequest = inTransaction("Error settling budget request", async (req, res, t, fail) => {
  const self = await selfOf(req);
  if ("code" in self) return fail(self.code, self.message);
  const row = await mineById(Number(decodeId(req)) || 0, self.me, t);
  if (!row) return fail(404, NOT_FOUND);
  const result = await settleRow(req, row, self.name, null, t);
  if ("error" in result) return fail(400, result.error);
  await t.commit();
  await result.done();
  res.status(200).json({
    message: statusOf(row) === BR_OVER ? "ສົ່ງສະຫຼຸບແລ້ວ — ລໍປະທານອະນຸມັດສ່ວນເກີນ" : "ສົ່ງສະຫຼຸບແລ້ວ — ລໍຢືນຢັນ", data: await myDetail(row._uuid, self.me),
  });
});

/** ໄຟລ໌ທີ່ຂ້ອຍເປີດໄດ້: ຂອງໃບຕົນເອງ ຫຼື ມີສິດອະນຸມັດງົບ (ສາຂາທີ່ຄຸມ) */
const myFile = async (req: Request<{ id: string }>): Promise<BudgetRequestFile | null | { code: number; message: string }> => {
  const self = await selfOf(req);
  if ("code" in self) return self;
  const file = await BudgetRequestFile.findByPk(Number(decodeId(req)) || 0);
  if (!file) return null;
  if (await mineById(file.request_id, self.me)) return file;
  const user = await accountOfEmployee(self.me);
  if (!user || Number(user.approve_budget) !== 1) return null;
  const row = await runInBranches(readBranchScope(user.branch_scope), () => BudgetRequest.findByPk(file.request_id, { attributes: ["_uuid", "status"] }));
  return row && statusOf(row) !== BR_DRAFT ? file : null;
};
const isFailure = (value: unknown): value is { code: number; message: string } => !!value && typeof value === "object" && "code" in value;

/** GET /budget-request/me/file/:id */
export const getMyBudgetFile = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const file = await myFile(req);
    if (isFailure(file)) {
      res.status(file.code).json({ message: file.message });
      return;
    }
    sendBudgetFile(res, file);
  } catch (error) {
    sendError(res, error, "Error getting budget file");
  }
};

/** GET /budget-request/me/file/:id/link — ລິ້ງຊົ່ວຄາວເປີດໃນ browser ຂອງມືຖື */
export const getMyBudgetFileLink = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const file = await myFile(req);
    if (isFailure(file)) {
      res.status(file.code).json({ message: file.message });
      return;
    }
    if (!file) {
      res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
      return;
    }
    res.status(200).json({ url: fileLinkOf(file._uuid) });
  } catch (error) {
    sendError(res, error, "Error creating budget file link");
  }
};

/** GET /budget-request/file/open/:token — public (ຢູ່ເທິງ verifyToken) */
export const openBudgetFile = async (req: Request<{ token: string }>, res: Response) => {
  try {
    const id = fileOfLink(req.params.token);
    if (!id) {
      res.status(401).json({ message: "ລິ້ງໝົດອາຍຸແລ້ວ — ກົດເປີດໄຟລ໌ໃນແອັບອີກຄັ້ງ" });
      return;
    }
    sendBudgetFile(res, await BudgetRequestFile.findByPk(id));
  } catch (error) {
    sendError(res, error, "Error opening budget file");
  }
};

// ================= HR / ບັນຊີ / ຜູ້ອະນຸມັດ (ເວັບ)

const NO_ACCESS = "ທ່ານບໍ່ມີສິດເບິ່ງໃບສະເໜີງົບ";

export const staffDetail = async (req: Request, id: number) => {
  const row = await BudgetRequest.findOne({ where: { _uuid: id, status: { [Op.ne]: BR_DRAFT } }, include: [personInclude, ...partsInclude] });
  if (!row) return null;
  // ງົບປະມານທີ່ເຫຼືອ: ສະເພາະຜູ້ອະນຸມັດ ແລະ ບັນຊີ
  const seesBudget = !!(await budgetApprover(req)) || (await isAccounting(req));
  const [json, logs, budget, can] = await Promise.all([
    presentRequests([row]), logsOf(id), seesBudget && [BR_PENDING, BR_OVER, BR_APPROVED].includes(statusOf(row)) ? budgetOf(row) : null, staffActions(req, row),
  ]);
  return { ...json[0], logs, budget, can };
};
export const replyDetail = async (req: Request, res: Response, id: number, message: string) => {
  res.status(200).json({ message, data: await staffDetail(req, id) });
};

/**
 * POST /budget-request/fetch { year? } — ທຸກໃບ (ບໍ່ລວມຮ່າງ): ທີ່ຍັງບໍ່ຈົບສະແດງທຸກປີ, ທີ່ຈົບແລ້ວ ຕາມປີທີ່ສົ່ງ
 */
export const getBudgetRequests = async (req: Request, res: Response) => {
  try {
    if (!(await canOpenBudget(req))) {
      res.status(403).json({ message: NO_ACCESS });
      return;
    }
    const year = /^\d{4}$/.test(String(req.body?.year ?? "")) ? Number(req.body.year) : nowLao().year();
    const [rows, books, pay, approver] = await Promise.all([
      BudgetRequest.findAll({
        where: {
          status: { [Op.ne]: BR_DRAFT },
          [Op.or]: [
            { status: { [Op.in]: [...BR_WAITING, BR_APPROVED, BR_PAID, BR_SETTLING, BR_RETURNED] } },
            { submittedAt: { [Op.between]: [new Date(`${year}-01-01T00:00:00+07:00`), new Date(`${year}-12-31T23:59:59+07:00`)] } },
          ],
        },
        include: [personInclude],
        order: [["submittedAt", "DESC"], ["_uuid", "DESC"]],
      }),
      companyHasAccounting(), canPayBudget(req), budgetApprover(req),
    ]);
    res.status(200).json({ data: await presentRequests(rows), year, has_accounting: books, can: { pay, approve: !!approver } });
  } catch (error) {
    sendError(res, error, "Error getting budget requests");
  }
};

/** GET /budget-request/:id */
export const getBudgetRequest = async (req: Request<{ id: string }>, res: Response) => {
  try {
    if (!(await canOpenBudget(req))) {
      res.status(403).json({ message: NO_ACCESS });
      return;
    }
    const data = await staffDetail(req, Number(decodeId(req)) || 0);
    if (!data) {
      res.status(404).json({ message: NOT_FOUND });
      return;
    }
    res.status(200).json({ data });
  } catch (error) {
    sendError(res, error, "Error getting budget request");
  }
};

/** GET /budget-request/file/download/:id */
export const downloadBudgetFile = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const file = (await canOpenBudget(req)) ? await BudgetRequestFile.findByPk(Number(decodeId(req)) || 0) : null;
    // ໃບຂອງສາຂາອື່ນ (ບັນຊີທີ່ຈຳກັດສາຂາ) / ຮ່າງ = ບໍ່ພົບ
    const row = file && await BudgetRequest.findByPk(file.request_id, { attributes: ["_uuid", "status"] });
    sendBudgetFile(res, row && statusOf(row) !== BR_DRAFT ? file : null);
  } catch (error) {
    sendError(res, error, "Error downloading budget file");
  }
};

// ================= ການຕັດສິນ (ເວັບ + app ຜ່ານ approvalController)

type Decision = "approve" | "reject" | "return";
/** [ສະຖານະໃໝ່, ເສັ້ນທາງ, ຂໍ້ຄວາມ] ຕາມສະຖານະທີ່ລໍ: ໃບສະເໜີ (PENDING) / ສ່ວນເກີນຕອນສະຫຼຸບ (OVER) */
const OUTCOMES: Record<number, Partial<Record<Decision, [number, LogAction, string]>>> = {
  [BR_PENDING]: {
    approve: [BR_APPROVED, "approve", "ອະນຸມັດງົບແລ້ວ"],
    reject: [BR_REJECTED, "reject", "ບໍ່ອະນຸມັດງົບແລ້ວ"],
    return: [BR_RETURNED, "return", "ສົ່ງກັບໃຫ້ແກ້ແລ້ວ"],
  },
  [BR_OVER]: {
    approve: [BR_SETTLING, "over_ok", "ອະນຸມັດສ່ວນເກີນແລ້ວ"],
    reject: [BR_PAID, "settle_return", "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ແລ້ວ"],
    return: [BR_PAID, "settle_return", "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ແລ້ວ"],
  },
  // ບັນຊີເຫັນວ່າໃບບໍ່ຖືກ (ລາຄາປ່ຽນ, ລາຍການຜິດ) — ສົ່ງກັບກ່ອນຈ່າຍ ແລ້ວຂໍອະນຸມັດໃໝ່
  [BR_APPROVED]: { return: [BR_RETURNED, "return", "ສົ່ງກັບໃຫ້ແກ້ແລ້ວ"] },
};

const decide = (decision: Decision) => inTransaction("Error deciding budget request", async (req, res, t, fail) => {
  const row = await BudgetRequest.findByPk(Number(decodeId(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
  if (!row || statusOf(row) === BR_DRAFT) return fail(404, NOT_FOUND);
  const before = statusOf(row);
  const outcome = OUTCOMES[before]?.[decision];
  if (!outcome) return fail(400, "ໃບນີ້ບໍ່ໄດ້ລໍອະນຸມັດແລ້ວ");
  const approver = await budgetApprover(req);
  if (before === BR_APPROVED ? !approver && !(await canPayBudget(req)) : !approver) return fail(403, "ທ່ານບໍ່ມີສິດອະນຸມັດງົບ");
  if (approver?.employee_id && Number(approver.employee_id) === Number(row.employee_id) && before !== BR_APPROVED) {
    return fail(403, "ອະນຸມັດໃບຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ");
  }
  const note = textOf(req.body?.note);
  if (decision === "return" && !note) return fail(400, "ກະລຸນາບອກວ່າໃຫ້ແກ້ຫຍັງ");
  const actorId = Number(actorOf(req)) || null;
  const name = await actorName(actorId);
  const [status, action, message] = outcome;
  await row.update({ status, review_note: note, reviewedbyid: actorId, reviewedAt: new Date(), updatedAt: new Date() }, { transaction: t });
  await addLog(row._uuid, action, name, note, t);
  await t.commit();

  const fx = await fxOf(row);
  const line = summaryLine(row, fx);
  const by = name ? `ໂດຍ ${name}` : null;
  if (before === BR_OVER) {
    const extra = moneyText(-leftOver(row), fx);
    if (status === BR_SETTLING) {
      await notifyProposer(row, "ອະນຸມັດສ່ວນເກີນແລ້ວ ✅", [`${row.title} · ຈ່າຍເພີ່ມ ${extra}`, "ລໍຢືນຢັນ", note], actorId);
      await notifyPayers(row, "ສະຫຼຸບງົບ — ລໍຢືນຢັນ ແລະ ຈ່າຍເພີ່ມ 🧾", [`${row.title} · ຈ່າຍເພີ່ມ ${extra}`], actorId);
    } else {
      await notifyProposer(row, "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ ↩️", [row.title, note, by], actorId);
    }
  } else if (status === BR_APPROVED) {
    await notifyProposer(row, "ງົບຂອງທ່ານໄດ້ຮັບອະນຸມັດແລ້ວ ✅", [line, "ລໍຈ່າຍເງິນ", note], actorId);
    const proposer = await acrossBranches(() => Employee.findByPk(row.employee_id, { attributes: ["emp_code", "first_name", "last_name"] }));
    await notifyPayers(row, "ສະເໜີງົບ ລໍຈ່າຍເງິນ 💵", [line, `${proposer?.emp_code ?? ""} ${fullName(proposer)}`.trim(), row.needed_date ? `ຕ້ອງໃຊ້ ${dayText(row.needed_date)}` : null], actorId);
  } else if (status === BR_REJECTED) {
    await notifyProposer(row, "ງົບຂອງທ່ານບໍ່ໄດ້ຮັບອະນຸມັດ ❌", [line, note, by], actorId);
  } else {
    await notifyProposer(row, "ສົ່ງໃບສະເໜີງົບກັບໃຫ້ແກ້ ↩️", [line, note, by], actorId);
  }
  // app ຂອງຜູ້ອະນຸມັດ ອ່ານລາຍການໃໝ່ເອງ — ເວັບໃຊ້ data
  await replyDetail(req, res, row._uuid, message);
});
/** PUT /budget-request/approve|reject|return/:id { note? } */
export const approveBudgetRequest = decide("approve");
export const rejectBudgetRequest = decide("reject");
export const returnBudgetRequest = decide("return");

/** PUT /budget-request/cancel/:id { note } — HR ຍົກເລີກແທນ (ຍັງບໍ່ຈ່າຍເງິນ) */
export const cancelBudgetRequest = inTransaction("Error cancelling budget request", async (req, res, t, fail) => {
  const row = await BudgetRequest.findByPk(Number(decodeId(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
  if (!row) return fail(404, NOT_FOUND);
  if (![BR_PENDING, BR_RETURNED, BR_APPROVED].includes(statusOf(row))) return fail(400, "ຍົກເລີກໄດ້ສະເພາະໃບທີ່ຍັງບໍ່ຈ່າຍເງິນ");
  const note = textOf(req.body?.note);
  if (!note) return fail(400, "ກະລຸນາບອກເຫດຜົນທີ່ຍົກເລີກ");
  const actorId = Number(actorOf(req)) || null;
  await row.update({ status: BR_CANCELLED, review_note: note, updatedAt: new Date() }, { transaction: t });
  await addLog(row._uuid, "cancel", await actorName(actorId), note, t);
  await t.commit();
  await notifyProposer(row, "ໃບສະເໜີງົບຖືກຍົກເລີກ", [summaryLine(row, await fxOf(row)), note], actorId);
  await replyDetail(req, res, row._uuid, "ຍົກເລີກໃບສະເໜີງົບແລ້ວ");
});

/** ຄົນທີ່ສະເໜີງົບໄດ້ (ຍັງເຮັດວຽກຢູ່): ຫົວໜ້າທີ່ມີລູກທີມ + ຄົນທີ່ HR ເພີ່ມ − ຄົນທີ່ຖືກປິດສິດ (ຄືກັບ canPropose) — ບັນຊີສາຂາ ເຫັນສະເພາະຄົນຂອງສາຂາຕົນ */
const proposers = async () => {
  const attributes = ["_uuid", "branch_id"];
  const [team, setting, people] = await Promise.all([
    acrossBranches(() => Employee.findAll({ where: { work_status: WORKING, reports_to_id: { [Op.ne]: null } }, attributes: ["reports_to_id"], raw: true })),
    readSetting(),
    Employee.findAll({ where: { work_status: WORKING }, attributes, raw: true }),
  ]);
  const allowed = new Set([...team.map((e: any) => Number(e.reports_to_id)), ...setting.extra_ids]);
  setting.blocked_ids.forEach((id) => allowed.delete(id));
  return people.filter((p) => allowed.has(Number(p._uuid)));
};

/** GET /budget-request/options — ຟອມທີ່ HR ສະເໜີແທນ: ສະເໜີໃນນາມໃຜໄດ້ແດ່ + ແຕ່ລະຄົນມີຜູ້ອະນຸມັດບໍ (ບໍ່ນັບຕົນເອງ) */
export const getBudgetOptions = async (_req: Request, res: Response) => {
  try {
    const [options, people] = await Promise.all([formOptions(), proposers()]);
    const branches = [...new Set(people.map((p) => Number(p.branch_id) || null))];
    const approvers = new Map(await Promise.all(branches.map(async (id) => [id, await approverIds("budget", id)] as const)));
    const list = people.map((p) => ({
      _uuid: Number(p._uuid), has_approver: approvers.get(Number(p.branch_id) || null)!.some((id) => id !== Number(p._uuid)),
    }));
    res.status(200).json({ data: { ...options, has_approver: list.some((p) => p.has_approver), proposers: list } });
  } catch (error) {
    sendError(res, error, "Error getting budget request options");
  }
};

/**
 * POST /budget-request/create { employee_id, … }, PUT /budget-request/update/:id — HR ສະເໜີແທນຫົວໜ້າ / ແກ້ໃບທີ່ຖືກສົ່ງກັບ ແລ້ວສົ່ງໃໝ່.
 * ໃບເປັນຂອງຫົວໜ້າຄົນນັ້ນ (ຮັບເງິນ ແລະ ສະຫຼຸບເອງ), ເສັ້ນທາງບອກວ່າໃຜບັນທຶກແທນ. ບໍ່ມີຮ່າງ: HR ບໍ່ເຫັນຮ່າງ
 */
const saveFor = (creating: boolean) => inTransaction("Error saving budget request", async (req, res, t, fail) => {
  const existing = creating ? null : await BudgetRequest.findByPk(Number(decodeId(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
  if (!creating && (!existing || statusOf(existing) === BR_DRAFT)) return fail(404, NOT_FOUND);
  if (existing && statusOf(existing) !== BR_RETURNED) return fail(400, "ແກ້ໄດ້ສະເພາະໃບທີ່ຖືກສົ່ງກັບໃຫ້ແກ້");
  const ownerId = Number(existing ? existing.employee_id : req.body?.employee_id) || 0;
  if (!ownerId) return fail(400, "ກະລຸນາເລືອກວ່າສະເໜີໃນນາມໃຜ");
  // ບັນຊີສາຂາ: Employee ຖືກກັ່ນຕາມສາຂາ — ຄົນຂອງສາຂາອື່ນ = ບໍ່ພົບ
  const owner = await Employee.findOne({ where: { _uuid: ownerId, work_status: WORKING }, transaction: t });
  if (!owner) return fail(404, "ບໍ່ພົບພະນັກງານ ຫຼື ລາອອກແລ້ວ");
  const actorId = Number(actorOf(req)) || null;
  const account = await activeAccount(actorId);
  const forOther = Number(account?.employee_id) !== ownerId;
  const saved = await saveRequest(req, t, owner, existing, true, { name: await actorName(actorId), userId: actorId, forOther });
  if ("error" in saved) return fail(saved.code ?? 400, saved.error);
  await t.commit();
  await saved.done();
  await replyDetail(req, res, saved.row._uuid, "ສົ່ງໃຫ້ປະທານອະນຸມັດແລ້ວ");
});
export const createBudgetFor = saveFor(true);
export const updateBudgetFor = saveFor(false);

/** PUT /budget-request/settle/:id — HR ສະຫຼຸບແທນ (ເຊັ່ນ ຜູ້ສະເໜີລາອອກແລ້ວ) */
export const settleBudgetFor = inTransaction("Error settling budget request", async (req, res, t, fail) => {
  const row = await BudgetRequest.findByPk(Number(decodeId(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
  if (!row) return fail(404, NOT_FOUND);
  const actorId = Number(actorOf(req)) || null;
  const result = await settleRow(req, row, await actorName(actorId), actorId, t);
  if ("error" in result) return fail(400, result.error);
  await t.commit();
  await result.done();
  await replyDetail(req, res, row._uuid, "ບັນທຶກການສະຫຼຸບແລ້ວ");
});

// ================= ລາຍການອະນຸມັດ (app + ຂອງຂ້ອຍໃນເວັບ)

/** ໃບ → ລາຍການໃນໜ້າອະນຸມັດ: ຫົວຂໍ້, ລາຍລະອຽດ, ຄຳເຕືອນງົບ + budget (ລາຍການ, ໄຟລ໌, ຍອດງົບ) */
export const budgetApproval = async (rows: BudgetRequest[]) => {
  const json = await presentRequests(rows);
  const books = await companyHasAccounting();
  return Promise.all(rows.map(async (row, index) => {
    const r = json[index];
    const fx = await fxOf(row);
    const waiting = BR_WAITING.includes(statusOf(row));
    const over = statusOf(row) === BR_OVER;
    const budget = waiting ? await budgetOf(row) : null;
    const lines = [
      `${KIND_NAMES[r.kind as BudgetKind] ?? ""} · ລວມ ${moneyText(r.amount, fx)}`,
      ...(r.needed_date ? [`ຕ້ອງໃຊ້ ${dayText(r.needed_date)}`] : []),
      ...(over ? [`ໄດ້ຮັບເງິນ ${moneyText(r.paid_amount, fx)} · ໃຊ້ຈິງ ${moneyText(row.actual, fx)}`] : []),
    ];
    const warn: string[] = [];
    if (over) warn.push(`ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ ${moneyText(-leftOver(row), fx)}${r.settle_note ? ` — ${r.settle_note}` : ""}`);
    if (waiting && books) {
      if (!r.sub) lines.push("ບໍ່ໄດ້ເລືອກລາຍການລາຍຈ່າຍ — ທຽບງົບປະມານບໍ່ໄດ້");
      else if (!budget?.has_budget) lines.push(`${r.sub.name}: ບໍ່ໄດ້ຕັ້ງງົບປະມານໄວ້`);
      else {
        lines.push(`ງົບ ${budget.sub_name ?? r.sub.category}: ເຫຼືອ ${moneyText(round2(budget.after + (budget.amount_lak ?? 0)), BASE_FX)}`);
        if (budget.after < 0) warn.push(`ເກີນງົບປະມານ ${moneyText(-budget.after, BASE_FX)}`);
      }
    }
    return {
      title: r.title, lines, warn, state: waiting ? "pending" : ["rejected", "cancelled", "returned"].includes(r.state) ? r.state : "approved",
      actions: !waiting ? [] : over ? ["approve", "return"] : ["approve", "return", "reject"],
      budget: { ...r, state: stateOf(row.status), remaining: budget },
    };
  }));
};

// ================= ຕັ້ງຄ່າ

/** GET /budget-request/setting — ຜູ້ສະເໜີໄດ້ເອງ (ຫົວໜ້າທີ່ມີລູກທີມ) + ໃຜຖືກປິດສິດ, ຄົນທີ່ HR ເພີ່ມ, ກຳນົດສະຫຼຸບ, ມີຜູ້ອະນຸມັດຈັກຄົນ */
export const getBudgetSetting = async (_req: Request, res: Response) => {
  try {
    const setting = await readSetting();
    const attributes = ["_uuid", "emp_code", "first_name", "last_name", "reports_to_id"];
    const people: any[] = await acrossBranches(() => Employee.findAll({ where: { work_status: WORKING }, attributes, raw: true }));
    const leaders = new Set(people.map((p) => Number(p.reports_to_id)).filter(Boolean));
    const brief = (p: any) => ({ _uuid: Number(p._uuid), name: `${p.emp_code ?? ""} ${fullName(p)}`.trim() });
    const approvers = await approverIds("budget", null);
    res.status(200).json({
      data: {
        settle_days: setting.settle_days,
        extra_ids: setting.extra_ids.filter((id) => people.some((p) => Number(p._uuid) === id)),
        blocked_ids: setting.blocked_ids.filter((id) => leaders.has(id)),
        heads: people.filter((p) => leaders.has(Number(p._uuid))).map(brief),
        approvers: people.filter((p) => approvers.includes(Number(p._uuid))).map(brief),
      },
    });
  } catch (error) {
    sendError(res, error, "Error getting budget request setting");
  }
};

const idList = (raw: unknown) => (Array.isArray(raw) ? [...new Set(raw.map(Number).filter(Boolean))] : []);

/** PUT /budget-request/setting { extra_ids: number[], blocked_ids?: number[], settle_days } — blocked_ids: ສະເພາະຫົວໜ້າທີ່ມີລູກທີມ; ບໍ່ສົ່ງ = ຄືເກົ່າ */
export const saveBudgetSetting = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const days = Number(body.settle_days);
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      res.status(400).json({ message: "ກຳນົດສະຫຼຸບຕ້ອງຢູ່ລະຫວ່າງ 1–90 ມື້" });
      return;
    }
    const { row, blocked_ids: before } = await readSetting();
    const toBlock = body.blocked_ids === undefined ? before : idList(body.blocked_ids);
    const leaders: any[] = toBlock.length
      ? await acrossBranches(() => Employee.findAll({ where: { reports_to_id: toBlock, work_status: WORKING }, attributes: ["reports_to_id"], raw: true }))
      : [];
    const blocked = toBlock.filter((id) => leaders.some((e) => Number(e.reports_to_id) === id));
    const wanted = idList(body.extra_ids).filter((id) => !blocked.includes(id));
    const found = wanted.length ? await Employee.findAll({ where: { _uuid: wanted }, attributes: ["_uuid"], raw: true }) : [];
    const values = {
      extra_ids: JSON.stringify(found.map((e: any) => Number(e._uuid))), blocked_ids: JSON.stringify(blocked), settle_days: days, updatedAt: new Date(),
    };
    if (row) await row.update(values);
    else await BudgetRequestSetting.create(values);
    await getBudgetSetting(req, res);
  } catch (error) {
    sendError(res, error, "Error saving budget request setting");
  }
};

// ================= ໃຊ້ໂດຍໂມດູນອື່ນ

/** ຜູ້ສະເໜີລາອອກ → ໃບທີ່ຍັງບໍ່ຈ່າຍເງິນ ຍົກເລີກ (ຈ່າຍແລ້ວ ຍັງຕ້ອງສະຫຼຸບ — HR ສະຫຼຸບແທນໄດ້) */
export const closeBudgetsOfResigned = async (employeeId: number) => {
  const rows = await BudgetRequest.findAll({ where: { employee_id: employeeId, status: [BR_DRAFT, BR_PENDING, BR_RETURNED, BR_APPROVED] } });
  for (const row of rows) {
    await row.update({ status: BR_CANCELLED, review_note: "ພະນັກງານລາອອກ", updatedAt: new Date() });
    await addLog(row._uuid, "cancel", null, "ພະນັກງານລາອອກ");
  }
};

/** ເມນູ "ສະເໜີງົບ" ຂອງພະນັກງານຄົນໜຶ່ງ (GET /approve/me) — ຄົນທີ່ສະເໜີບໍ່ໄດ້ ແລະ ບໍ່ເຄີຍມີໃບ = ບໍ່ສະແດງ */
export const myBudgetMenu = async (employeeId: number) => {
  const [statuses, allowed] = await Promise.all([
    acrossBranches(() => BudgetRequest.findAll({ where: { employee_id: employeeId }, attributes: ["status"], raw: true })) as Promise<{ status: number }[]>,
    canPropose(employeeId),
  ]);
  return {
    show: allowed || statuses.length > 0,
    can_propose: allowed,
    to_settle: statuses.filter((r) => Number(r.status) === BR_PAID).length,
    returned: statuses.filter((r) => Number(r.status) === BR_RETURNED).length,
  };
};

/** ຈຳນວນວຽກຂອງ HR: ລໍອະນຸມັດ + (ບໍລິສັດບໍ່ມີໂມດູນບັນຊີ) ລໍຈ່າຍ / ລໍຢືນຢັນ */
export const pendingBudgets = async () => BudgetRequest.count({
  where: { status: { [Op.in]: (await companyHasAccounting()) ? BR_WAITING : [...BR_WAITING, BR_APPROVED, BR_SETTLING] } },
});

/** ຢູ່ໃນລາຍການອະນຸມັດ "ທີ່ຕັດສິນແລ້ວ": ທຸກໃບທີ່ບໍ່ແມ່ນຮ່າງ ແລະ ບໍ່ໄດ້ລໍ */
export const DECIDED = { [Op.notIn]: [...BR_WAITING, BR_DRAFT] };
