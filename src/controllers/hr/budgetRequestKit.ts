import fs from "fs";
import path from "path";
import jwt from "jsonwebtoken";
import { createHmac } from "crypto";
import { Request, Response } from "express";
import moment from "moment";
import { Transaction } from "sequelize";
import {
  BR_APPROVED, BR_CANCELLED, BR_DONE, BR_DRAFT, BR_OVER, BR_PAID, BR_PENDING, BR_REJECTED, BR_RETURNED, BR_SETTLING, BR_WAITING,
  BudgetRequest, BudgetRequestFile, BudgetRequestItem, BudgetRequestLog, BudgetRequestSetting, BudgetKind, FILE_QUOTE, FILE_RECEIPT, PAY_TO_SHOP,
} from "../../models/budgetRequest";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import Users from "../../models/userModel";
import FinanceSubCategory from "../../models/financeSubCategory";
import FinanceCategories from "../../models/typeIncomeModel";
import TreasuryAccount from "../../models/treasuryAcount";
import { adminJwtConfig } from "../../config/jwtConfig";
import { acrossBranches } from "../../utils/tenant";
import { activeAccount } from "../../queries/session";
import { rowsById } from "../../queries/group";
import { userNames } from "../../queries/users";
import { companyHasAccounting, isAccounting } from "../../middleware/accountingAccess";
import { hasMenu } from "../../middleware/menuAccess";
import { actorOf } from "../bansi/bansiHelpers";
import { budgetStateOf } from "../bansi/budgetController";
import { menuEmployeeIds, notifyAccounting } from "./accountingDesk";
import { fullName } from "./approvers";
import { BUDGET_FILE_DIR, MAX_BUDGET_FILES, originalNameOf, profileUrl, removeQuietly } from "./hrHelpers";
import { notify } from "./notificationController";
import { PayFx, currencyFx, fxJson, moneyText, roundMoney } from "./payCurrency";
import { WORKING, todayLao } from "./workCalendar";

/**
 * ສ່ວນກາງຂອງ ສະເໜີງົບ (budgetRequestController = ຜູ້ສະເໜີ + ຜູ້ອະນຸມັດ + HR, budgetRequestMoney = ບັນຊີ, budgetRequestDirect = ຈ່າຍໃຫ້ຮ້ານ):
 * ສິດ, ອ່ານ / ສະແດງໃບ, ລາຍການ, ໄຟລ໌, ເສັ້ນທາງ ແລະ ແຈ້ງເຕືອນ
 */
export const BUDGET_MENU = "/hr/budget-requests";

export const KIND_NAMES: Record<BudgetKind, string> = { event: "ຈັດງານ", purchase: "ຈັດຊື້", other: "ອື່ນໆ" };

/** ສະຖານະເປັນຄຳ — ໜ້າເວັບ ແລະ app ໃຊ້ຄຳນີ້ (ບໍ່ໃຊ້ເລກ) */
const STATES: Record<number, string> = {
  [BR_PENDING]: "pending", [BR_APPROVED]: "approved", [BR_REJECTED]: "rejected", [BR_CANCELLED]: "cancelled", [BR_PAID]: "paid",
  [BR_SETTLING]: "settling", [BR_DONE]: "done", [BR_RETURNED]: "returned", [BR_DRAFT]: "draft", [BR_OVER]: "over",
};
export const stateOf = (status: unknown) => STATES[Number(status)] ?? "cancelled";

export const n = (value: unknown) => Number(value) || 0;
export const statusOf = (row: { status: unknown }) => Number(row.status);
export const textOf = (value: unknown, max = 255) => String(value ?? "").trim().slice(0, max) || null;
export const dayText = (date: unknown) => moment(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
export const fxOf = (row: { currency_id?: unknown }) => currencyFx(row.currency_id);
export const numberOf = (id: number) => `BR-${String(id).padStart(5, "0")}`;
/** ທົດສະນິຍົມຂອງຍອດເງິນ: ຍອດບັນຊີເງິນຄັງເກັບເປັນຈຳນວນເຕັມທຸກສະກຸນ (ຄືກັບລາຍຈ່າຍ) — ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ ໃຊ້ຕາມສະກຸນ */
export const amountDecimals = async (fx: PayFx) => ((await companyHasAccounting()) ? 0 : fx.decimals);
/** ເງິນເຫຼືອ (+) / ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ (−) */
export const leftOver = (row: { paid_amount: unknown; actual: unknown }) => roundMoney(n(row.paid_amount) - n(row.actual), 2);

// ================= ສິດ

/** ບັນຊີຜູ້ໃຊ້ທີ່ login ມີສິດອະນຸມັດງົບບໍ (approve_budget) */
export const budgetApprover = async (req: Request) => {
  const user = await activeAccount(actorOf(req));
  return user && Number(user.approve_budget) === 1 ? user : null;
};

/** ຜູ້ຈ່າຍເງິນ: ບໍລິສັດມີໂມດູນບັນຊີ = ຝ່າຍບັນຊີ, ບໍ່ມີ = HR (ເມນູສະເໜີງົບ) */
export const canPayBudget = async (req: Request) => ((await companyHasAccounting()) ? isAccounting(req) : hasMenu(req, BUDGET_MENU));

/** ເປີດເບິ່ງໃບຂອງທຸກຄົນໄດ້: HR (ເມນູ), ບັນຊີ, ຜູ້ມີສິດອະນຸມັດ */
export const canOpenBudget = async (req: Request) =>
  (await hasMenu(req, BUDGET_MENU)) || (await isAccounting(req)) || !!(await budgetApprover(req));

/** ລາຍການລະຫັດພະນັກງານທີ່ເກັບເປັນ JSON */
const idsOf = (raw: string | null | undefined): number[] => {
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [];
  } catch {
    return [];
  }
};

export const readSetting = async () => {
  const row = await BudgetRequestSetting.findOne({ order: [["_uuid", "ASC"]] });
  return { row, extra_ids: idsOf(row?.extra_ids), blocked_ids: idsOf(row?.blocked_ids), settle_days: row ? Number(row.settle_days) : 7 };
};

/** ສະເໜີງົບໄດ້: ຫົວໜ້າ (ມີລູກທີມໃນໂຄງຮ່າງ) ຫຼື ຄົນທີ່ HR ເພີ່ມ — ຍົກເວັ້ນຄົນທີ່ HR ປິດສິດ */
export const canPropose = async (employeeId: number) => {
  const { extra_ids, blocked_ids } = await readSetting();
  if (blocked_ids.includes(employeeId)) return false;
  if (extra_ids.includes(employeeId)) return true;
  return !!(await acrossBranches(() => Employee.findOne({ where: { reports_to_id: employeeId, work_status: WORKING }, attributes: ["_uuid"] })));
};

// ================= ອ່ານ ແລະ ສະແດງ

export const personInclude = {
  model: Employee,
  as: "employee",
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status"],
  include: [
    { model: Department, as: "department", attributes: ["depart_name"] },
    { model: Position, as: "position", attributes: ["position_name"] },
  ],
};
export const partsInclude = [{ model: BudgetRequestItem, as: "items" }, { model: BudgetRequestFile, as: "files" }];

const fileJson = (f: any) => ({ _uuid: f._uuid, original_name: f.original_name, mime_type: f.mime_type, file_size: Number(f.file_size) || 0 });

const itemJson = (item: any) => ({
  _uuid: item._uuid, name: item.name, quantity: n(item.quantity), unit: item.unit, unit_price: n(item.unit_price), amount: n(item.amount),
  actual: item.actual === null || item.actual === undefined ? null : n(item.actual), extra: Number(item.extra) === 1,
});

/** ລາຍການລາຍຈ່າຍ (+ ປະເພດ) ຂອງຫຼາຍໃບ ໃນ query ດຽວ */
const subsOf = async (rows: any[]) => {
  const ids = [...new Set(rows.map((r) => Number(r.sub_category_id)).filter(Boolean))];
  const subs: any[] = ids.length
    ? await FinanceSubCategory.findAll({ where: { _uuid: ids }, include: [{ model: FinanceCategories, as: "category", attributes: ["_uuid", "type_name"] }] })
    : [];
  const byId = new Map(subs.map((s) => [Number(s._uuid), { _uuid: Number(s._uuid), name: s.name as string, category_id: Number(s.category_id), category: (s.category?.type_name ?? "") as string }]));
  return (id: unknown) => byId.get(Number(id)) ?? null;
};

/** ສະກຸນຂອງໃບ + ທົດສະນິຍົມທີ່ຍອດເງິນຖືກປັດ (ຟອມຄິດລວມໃຫ້ຕົງກັບ server) */
const moneyOf = async (row: any, books: boolean) => {
  const fx = await fxOf(row);
  return { currency: fxJson(fx), amount_decimals: books ? 0 : fx.decimals };
};

/** ໃບ → ຂໍ້ມູນສຳລັບໜ້າຈໍ (ເວັບ ແລະ app ໃຊ້ຮູບແບບດຽວ) */
export const presentRequests = async (rows: BudgetRequest[]) => {
  const plain = rows.map((row) => row.get({ plain: true }) as any);
  const [subOf, reviewer, accountOf] = await Promise.all([
    subsOf(plain),
    reviewerNamesOf(plain),
    rowsById<{ acountName: string }>(TreasuryAccount, plain.map((r) => r.account_id), ["acountName"]),
  ]);
  const today = todayLao();
  const books = await companyHasAccounting();
  return Promise.all(plain.map(async (r) => {
    const e = r.employee;
    const status = Number(r.status);
    const paid = [BR_PAID, BR_SETTLING, BR_OVER, BR_DONE].includes(status);
    const settled = [BR_SETTLING, BR_OVER, BR_DONE].includes(status);
    return {
      _uuid: r._uuid,
      number: r.number,
      state: stateOf(status),
      kind: r.kind,
      title: r.title,
      reason: r.reason,
      needed_date: r.needed_date,
      ...(await moneyOf(r, books)),
      amount: n(r.amount),
      sub: subOf(r.sub_category_id),
      submitted_at: r.submittedAt,
      created_at: r.createdAt,
      review_note: r.review_note,
      reviewer: reviewer(r.reviewedbyid),
      reviewed_at: r.reviewedAt,
      pay_mode: r.pay_mode === null ? null : Number(r.pay_mode),
      pay_date: r.pay_date,
      account_id: r.account_id,
      account: accountOf(r.account_id)?.acountName ?? null,
      paid_amount: paid ? n(r.paid_amount) : null,
      settle_due: r.settle_due,
      overdue: status === BR_PAID && !!r.settle_due && String(r.settle_due) < today,
      actual: settled ? n(r.actual) : null,
      left: settled ? leftOver(r) : null,
      settle_note: r.settle_note,
      settled_at: r.settledAt,
      confirm_date: r.confirm_date,
      expense_id: r.expense_id,
      ...(r.items ? { items: [...r.items].sort((a: any, b: any) => a.line_no - b.line_no || a._uuid - b._uuid).map(itemJson) } : {}),
      ...(r.files ? {
        quotes: r.files.filter((f: any) => Number(f.kind) === FILE_QUOTE).map(fileJson),
        receipts: r.files.filter((f: any) => Number(f.kind) === FILE_RECEIPT).map(fileJson),
      } : {}),
      ...(e ? {
        employee: {
          _uuid: e._uuid, emp_code: e.emp_code, name: fullName(e), profile_url: profileUrl(e.profile), working: Number(e.work_status) === WORKING,
          department: e.department?.depart_name ?? null, position: e.position?.position_name ?? null, branch_id: e.branch_id ?? null,
        },
      } : {}),
    };
  }));
};
export type BudgetRequestJson = Awaited<ReturnType<typeof presentRequests>>[number];

/** ຊື່ຜູ້ອະນຸມັດ: ພະນັກງານທີ່ຜູກ, ບໍ່ຜູກ = ຊື່ບັນຊີ */
const reviewerNamesOf = async (rows: any[]) => {
  const ids = [...new Set(rows.map((r) => Number(r.reviewedbyid)).filter(Boolean))];
  if (!ids.length) return () => null as string | null;
  const [users, nameOf] = await Promise.all([
    acrossBranches(() => Users.findAll({
      where: { user_uuid: ids }, attributes: ["user_uuid"], include: [{ model: Employee, as: "employee", attributes: ["first_name", "last_name"] }],
    })),
    userNames(ids),
  ]);
  const people = new Map(users.map((u: any) => [Number(u.user_uuid), fullName(u.employee)]));
  return (id: unknown) => (people.get(Number(id)) || nameOf(id)) as string | null;
};

export const logsOf = async (requestId: number) =>
  ((await BudgetRequestLog.findAll({ where: { request_id: requestId }, order: [["_uuid", "ASC"]], raw: true })) as any[])
    .map((l) => ({ _uuid: l._uuid, action: l.action, note: l.note, actor: l.actor_name, at: l.createdAt }));

/** ງົບປະມານຂອງລາຍການລາຍຈ່າຍໃນໃບ (ໃຊ້ແລ້ວ, ຈອງ, ເຫຼືອຫຼັງໃບນີ້) — ບໍລິສັດບໍ່ມີໂມດູນບັນຊີ ຫຼື ບໍ່ໄດ້ເລືອກລາຍການ = null */
export const budgetOf = async (row: BudgetRequest) => {
  if (!row.sub_category_id || !(await companyHasAccounting())) return null;
  const sub: any = await FinanceSubCategory.findByPk(row.sub_category_id, { attributes: ["_uuid", "category_id"], raw: true });
  if (!sub) return null;
  return budgetStateOf({
    categoryId: Number(sub.category_id), subId: Number(sub._uuid), date: row.needed_date ?? todayLao(),
    amount: statusOf(row) === BR_OVER ? n(row.actual) : n(row.amount), currencyId: row.currency_id, excludeRequestId: row._uuid,
  });
};

// ================= ລາຍການ ແລະ ໄຟລ໌

const MAX_ITEMS = 100;
/** ຂອບເຂດຂອງ DECIMAL(16,2) */
const MAX_TOTAL = 9_999_999_999_999;
const jsonList = (raw: unknown): any[] | null => {
  try {
    const list = typeof raw === "string" ? JSON.parse(raw) : raw ?? [];
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
};

export type PlanItem = { name: string; quantity: number; unit: string | null; unit_price: number; amount: number };

/** ລາຍການແຜນ [{ name, quantity, unit?, unit_price }] — ລະບົບຄິດລວມເອງ */
export const parsePlan = (raw: unknown, decimals: number): { items: PlanItem[]; total: number } | { error: string } => {
  const list = jsonList(raw);
  if (!list) return { error: "ຂໍ້ມູນລາຍການບໍ່ຖືກຕ້ອງ" };
  if (list.length > MAX_ITEMS) return { error: `ລາຍການຫຼາຍເກີນ ${MAX_ITEMS} ແຖວ` };
  const items: PlanItem[] = [];
  for (const [index, row] of list.entries()) {
    const no = index + 1;
    const name = textOf(row?.name);
    const quantity = Math.round(Number(row?.quantity) * 1000) / 1000;
    const price = roundMoney(row?.unit_price, 2);
    if (!name) return { error: `ລາຍການທີ ${no}: ກະລຸນາປ້ອນຊື່ລາຍການ` };
    if (!Number.isFinite(quantity) || quantity <= 0) return { error: `ລາຍການທີ ${no}: ຈຳນວນຕ້ອງຫຼາຍກວ່າ 0` };
    if (!Number.isFinite(Number(row?.unit_price)) || price < 0) return { error: `ລາຍການທີ ${no}: ລາຄາບໍ່ຖືກຕ້ອງ` };
    items.push({ name, quantity, unit: textOf(row?.unit, 50), unit_price: price, amount: roundMoney(quantity * price, decimals) });
  }
  const total = roundMoney(items.reduce((sum, item) => sum + item.amount, 0), 2);
  if (total > MAX_TOTAL) return { error: "ຍອດລວມໃຫຍ່ເກີນກຳນົດ" };
  return { items, total };
};

/**
 * ລາຍການໃຊ້ຈິງຕອນສະຫຼຸບ: [{ _uuid, actual }] ຂອງລາຍການໃນແຜນ (ບໍ່ສົ່ງ = 0) + [{ name, actual }] ລາຍການທີ່ເພີ່ມ
 */
export const parseActual = (raw: unknown, plan: BudgetRequestItem[], decimals: number) => {
  const list = jsonList(raw);
  if (!list || !list.length) return { error: "ກະລຸນາປ້ອນຍອດທີ່ໃຊ້ຈິງ" };
  if (list.length > MAX_ITEMS) return { error: `ລາຍການຫຼາຍເກີນ ${MAX_ITEMS} ແຖວ` };
  const actual = new Map<number, number>();
  const extras: { name: string; actual: number }[] = [];
  for (const row of list) {
    const value = Number(row?.actual);
    if (!Number.isFinite(value) || value < 0) return { error: "ຍອດໃຊ້ຈິງບໍ່ຖືກຕ້ອງ" };
    const amount = roundMoney(value, decimals);
    const item = plan.find((p) => p._uuid === Number(row?._uuid) && Number(p.extra) === 0);
    if (item) {
      actual.set(item._uuid, amount);
      continue;
    }
    const name = textOf(row?.name);
    if (!name && !amount) continue;
    if (!name) return { error: "ກະລຸນາປ້ອນຊື່ຂອງລາຍການທີ່ເພີ່ມ" };
    extras.push({ name, actual: amount });
  }
  const total = roundMoney([...actual.values(), ...extras.map((e) => e.actual)].reduce((sum, v) => sum + v, 0), 2);
  if (total > MAX_TOTAL) return { error: "ຍອດລວມໃຫຍ່ເກີນກຳນົດ" };
  return { actual, extras, total };
};

/** ລາຍການໃຊ້ຈິງ → ລາຍການຂອງລາຍຈ່າຍ (ຈຳນວນ × ລາຄາ ຫານບໍ່ລົງ = ໃສ່ຈຳນວນໄວ້ໃນຊື່); ທີ່ບໍ່ໄດ້ໃຊ້ (0) ບໍ່ເອົາ */
export const itemsForExpense = (items: BudgetRequestItem[]) => items.filter((item) => n(item.actual) > 0).map((item) => {
  const amount = roundMoney(item.actual, 2);
  const quantity = n(item.quantity) || 1;
  const price = roundMoney(amount / quantity, 2);
  if (roundMoney(price * quantity, 2) === amount) return { item_name: item.name, quantity, unit: item.unit, unit_price: price, amount };
  return { item_name: `${item.name} × ${quantity}${item.unit ? ` ${item.unit}` : ""}`.slice(0, 255), quantity: 1, unit: null, unit_price: amount, amount };
});

export const uploadedFiles = (req: Request) => ((req as any).files as Express.Multer.File[] | undefined) ?? [];
/** ການບັນທຶກລົ້ມ — ລຶບໄຟລ໌ທີ່ multer ບັນທຶກໄວ້ແລ້ວ */
export const discardUploads = (req: Request) => uploadedFiles(req).forEach((f) => removeQuietly(f.path));

/**
 * ເອົາໄຟລ໌ໃໝ່ເຂົ້າ ແລະ ເອົາໄຟລ໌ເກົ່າທີ່ບໍ່ຢູ່ໃນ keep ອອກ (keep ບໍ່ສົ່ງ = ເກັບໝົດ) — ຄືນຟັງຊັນລຶບໄຟລ໌ໃນເຄື່ອງ (ເອີ້ນຫຼັງ commit)
 */
export const replaceFiles = async (requestId: number, kind: number, keepRaw: unknown, req: Request, t: Transaction): Promise<{ error: string } | { cleanup: () => void }> => {
  const current = await BudgetRequestFile.findAll({ where: { request_id: requestId, kind }, transaction: t });
  const keep = keepRaw === undefined ? null : jsonList(keepRaw)?.map(Number) ?? [];
  const removed = keep ? current.filter((f) => !keep.includes(f._uuid)) : [];
  const added = uploadedFiles(req);
  if (current.length - removed.length + added.length > MAX_BUDGET_FILES) return { error: `ແນບໄດ້ສູງສຸດ ${MAX_BUDGET_FILES} ໄຟລ໌` };
  if (removed.length) await BudgetRequestFile.destroy({ where: { _uuid: removed.map((f) => f._uuid) }, transaction: t });
  if (added.length) {
    await BudgetRequestFile.bulkCreate(added.map((f) => ({
      request_id: requestId, kind, file_name: f.filename, original_name: originalNameOf(f).slice(0, 255), mime_type: f.mimetype?.slice(0, 100) ?? null, file_size: f.size,
    })), { transaction: t });
  }
  return { cleanup: () => removed.forEach((f) => removeQuietly(path.join(BUDGET_FILE_DIR, path.basename(f.file_name)))) };
};

/** ເປີດໃນ browser / app ເລີຍ (inline) */
export const sendBudgetFile = (res: Response, file: BudgetRequestFile | null) => {
  const filePath = file && path.join(BUDGET_FILE_DIR, path.basename(file.file_name));
  if (!file || !filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
    return;
  }
  res.setHeader("Cache-Control", "private, max-age=86400");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.original_name)}`);
  res.sendFile(filePath);
};

const FILE_LINK_TTL = "10m";
/** ກະແຈຂອງລິ້ງເປີດໄຟລ໌ — ແຍກຈາກ login ແລະ ລິ້ງອື່ນ */
const fileLinkSecret = () => createHmac("sha256", adminJwtConfig.secret).update("budget-file-link").digest("hex");
export const fileLinkOf = (fileId: number) =>
  `/budget-request/file/open/${jwt.sign({ file: fileId }, fileLinkSecret(), { algorithm: "HS256", expiresIn: FILE_LINK_TTL })}`;
/** ລິ້ງໝົດອາຍຸ / ບໍ່ຖືກ = null */
export const fileOfLink = (token: string) => {
  try {
    return Number((jwt.verify(token, fileLinkSecret(), { algorithms: ["HS256"] }) as jwt.JwtPayload).file) || null;
  } catch {
    return null;
  }
};

// ================= ເສັ້ນທາງ ແລະ ແຈ້ງເຕືອນ

export type LogAction =
  | "submit" | "recall" | "approve" | "reject" | "return" | "cancel" | "pay" | "pay_shop" | "unpay"
  | "settle" | "over_ok" | "settle_return" | "confirm" | "undo";

/** ຊື່ຜູ້ເຮັດ: ພະນັກງານທີ່ຜູກກັບບັນຊີ ຫຼື ຊື່ບັນຊີ */
export const actorName = async (userId: number | null | undefined) => {
  if (!userId) return null;
  const user: any = await acrossBranches(() => Users.findByPk(userId, {
    attributes: ["user_name"], include: [{ model: Employee, as: "employee", attributes: ["first_name", "last_name"] }],
  }));
  return fullName(user?.employee) || user?.user_name || null;
};

export const addLog = async (requestId: number, action: LogAction, actor: string | null, note?: string | null, t?: Transaction) => {
  await BudgetRequestLog.create({ request_id: requestId, action, actor_name: actor?.slice(0, 150) ?? null, note: note ?? null }, { transaction: t });
};

const clean = (lines: (string | null | undefined)[]) => lines.filter(Boolean).join("\n").slice(0, 500);
export const summaryLine = (row: BudgetRequest, fx: PayFx, amount: unknown = row.amount) => `${row.title} · ${moneyText(amount, fx)}`;

/** ແຈ້ງຜູ້ສະເໜີ (ref budget:<id> → ເປີດໃບໃນ ສະເໜີງົບຂອງຂ້ອຍ) */
export const notifyProposer = async (row: BudgetRequest, title: string, lines: (string | null | undefined)[], actorId: number | null) => {
  try {
    await notify([{
      employee_id: Number(row.employee_id), type: "budget", title, body: clean(lines) || null, ref: `budget:${row._uuid}`, createdbyid: actorId, push: true,
    }]);
  } catch (error) {
    console.error("notifyProposer", error);
  }
};

/** ມີວຽກໃຫ້ຜູ້ຈ່າຍເງິນ: ຝ່າຍບັນຊີ (ວຽກຈາກ HR) ຫຼື HR ເອງ ເມື່ອບໍລິສັດບໍ່ມີໂມດູນບັນຊີ */
export const notifyPayers = async (row: BudgetRequest, title: string, lines: (string | null | undefined)[], actorId: number | null) => {
  const body = clean(lines);
  if (await companyHasAccounting()) {
    await notifyAccounting({ title, body, ref: `acct:budget:${row._uuid}`, actorId });
    return;
  }
  try {
    const ids = (await menuEmployeeIds(BUDGET_MENU)).filter((id) => id !== Number(row.employee_id));
    if (ids.length) await notify(ids.map((employee_id) => ({ employee_id, type: "budget", title, body, ref: `hr-budget:${row._uuid}`, createdbyid: actorId, push: true })));
  } catch (error) {
    console.error("notifyPayers", error);
  }
};

// ================= ສິ່ງທີ່ເຮັດໄດ້ກັບໃບ (ໜ້າຈໍສະແດງປຸ່ມຕາມນີ້)

/** ຜູ້ສະເໜີ */
export const myActions = (status: number) => ({
  edit: status === BR_DRAFT || status === BR_RETURNED,
  recall: status === BR_PENDING,
  cancel: [BR_PENDING, BR_RETURNED, BR_APPROVED].includes(status),
  remove: status === BR_DRAFT,
  settle: status === BR_PAID,
});

/** HR / ບັນຊີ / ຜູ້ອະນຸມັດ ໃນໜ້າເວັບ */
export const staffActions = async (req: Request, row: BudgetRequest) => {
  const [approver, pay, manage] = await Promise.all([budgetApprover(req), canPayBudget(req), hasMenu(req, BUDGET_MENU)]);
  const status = statusOf(row);
  const mine = !!approver?.employee_id && Number(approver.employee_id) === Number(row.employee_id);
  const decide = !!approver && !mine && BR_WAITING.includes(status);
  return {
    approve: decide,
    // ສ່ວນເກີນຂອງການສະຫຼຸບ: ອະນຸມັດ ຫຼື ສົ່ງກັບ (ເງິນຈ່າຍໄປແລ້ວ ຈຶ່ງບໍ່ມີ "ບໍ່ອະນຸມັດ")
    reject: decide && status === BR_PENDING,
    return: decide || (pay && status === BR_APPROVED),
    pay: pay && status === BR_APPROVED,
    unpay: pay && (status === BR_PAID || (status === BR_DONE && Number(row.pay_mode) === PAY_TO_SHOP && !row.expense_id)),
    confirm: pay && status === BR_SETTLING,
    settle_return: pay && status === BR_SETTLING,
    undo: pay && status === BR_DONE && Number(row.pay_mode) !== PAY_TO_SHOP,
    // HR ເຮັດແທນຜູ້ສະເໜີ: ແກ້ໃບທີ່ຖືກສົ່ງກັບ, ສະຫຼຸບ, ຍົກເລີກ
    edit: manage && status === BR_RETURNED,
    settle: manage && status === BR_PAID,
    cancel: manage && [BR_PENDING, BR_RETURNED, BR_APPROVED].includes(status),
  };
};
