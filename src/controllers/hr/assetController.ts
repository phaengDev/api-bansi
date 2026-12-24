import { Request, Response } from "express";
import moment from "moment";
import { Op, Transaction } from "sequelize";
import {
  AssetIssue, AssetItem, AssetRequest, AssetSetting, CONDITION_DAMAGED, CONDITION_GOOD,
  CONDITION_LOST, ISSUE_HOLDING, ISSUE_RETURNED, ITEM_ACTIVE, ITEM_RETIRED, REQUEST_APPROVED, REQUEST_CANCELLED, REQUEST_FULFILLED,
  REQUEST_PENDING, REQUEST_REJECTED,
} from "../../models/asset";
import FixedAsset from "../../models/fixedAsset";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import Users from "../../models/userModel";
import Payroll, { PAYROLL_LOCKED } from "../../models/payroll";
import Resignation, { RESIGN_APPROVED, RESIGN_PENDING } from "../../models/resignation";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { canSeeSalary } from "../../middleware/salaryAccess";
import { activeAccount } from "../../queries/session";
import { profileUrl } from "./hrHelpers";
import { notify } from "./notificationController";
import { fullName, notifyApprovers } from "./approvers";
import { selfEmployee } from "./attendanceController";
import { syncDraftPayroll } from "./payrollController";
import { employeePayFx } from "./payrollRules";
import { currencyFx, fxJson, moneyText, roundMoney, type PayFx } from "./payCurrency";
import { payrollPeriodOf } from "./payCycle";
import { openPeriodFrom } from "./advanceController";
import { WORKING, todayLao } from "./workCalendar";
import { acrossBranches, currentBranches } from "../../utils/tenant";
import { CONDITION_NAMES } from "./assetRules";
import { assetCategories, type AssetCategories } from "./assetCategories";

/**
 * ຊັບສິນ / ອຸປະກອນ ທີ່ເບີກໃຫ້ພະນັກງານ (ໂມດູນ HR — ເບິ່ງ models/asset.ts):
 * - ລາຍການ = ຂອງທີ່ HR ເພີ່ມເອງ + ທະບຽນຊັບສົມບັດຄົງທີ່ຂອງບັນຊີ (ລະບົບສ້າງ / ອັບເດດໃຫ້ເອງທຸກເທື່ອທີ່ເປີດລາຍການ)
 * - HR ເບີກໃຫ້ (ເວັບ) → ພະນັກງານເຫັນໃນ app ແລະ ກົດຢືນຢັນຮັບ; ພະນັກງານຂໍເບີກໃນ app → ຜູ້ມີສິດ approve_asset ອະນຸມັດ → HR ເບີກໃຫ້
 * - HR ຮັບຄືນພ້ອມສະພາບ: ເສຍຫາຍ / ເສຍ ໃສ່ເງິນຫັກ + ເດືອນເງິນເດືອນທີ່ຫັກ (ໃບຮ່າງອັບເດດເອງ; ເດືອນທີ່ສົ່ງ / ຈ່າຍແລ້ວ ເລືອກບໍ່ໄດ້)
 * - ເງິນຫັກເຊື່ອງ (null) ສຳລັບຜູ້ບໍ່ມີສິດເບິ່ງເງິນເດືອນ
 */

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
const count = (value: unknown, fallback = 1) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : fallback;
};
const day = (date: unknown) => moment(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const periodText = (period: string) => moment(`${period}-01`).format("MM/YYYY");
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

const REQUEST_STATES: Record<number, string> = {
  [REQUEST_PENDING]: "ລໍຖ້າອະນຸມັດ",
  [REQUEST_APPROVED]: "ອະນຸມັດແລ້ວ — ລໍ HR ເບີກໃຫ້",
  [REQUEST_REJECTED]: "ບໍ່ອະນຸມັດ",
  [REQUEST_CANCELLED]: "ຍົກເລີກ",
  [REQUEST_FULFILLED]: "ເບີກໃຫ້ແລ້ວ",
};

const personInclude = {
  model: Employee,
  as: "employee",
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status", "currency_id"],
  include: [
    { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
  ],
};
const itemInclude = { model: AssetItem, as: "item" };

const personOf = (e: any) => (e ? {
  _uuid: e._uuid,
  emp_code: e.emp_code,
  name: fullName(e),
  profile_url: profileUrl(e.profile),
  department: e.department?.depart_name ?? null,
  position: e.position?.position_name ?? null,
  branch_id: e.branch_id ?? null,
  working: Number(e.work_status) === WORKING,
} : null);

/** ຊື່ຜູ້ເບີກ / ຮັບຄືນ / ອະນຸມັດ (ຊື່ພະນັກງານທີ່ຜູກ ຫຼື ຊື່ບັນຊີ) */
const userNames = async (ids: unknown[]) => {
  const unique = [...new Set(ids.map(Number).filter((id) => id > 0))];
  const users = unique.length
    ? await Users.findAll({ where: { user_uuid: unique }, attributes: ["user_uuid", "user_name"], include: [{ model: Employee, as: "employee", attributes: ["first_name", "last_name"] }] })
    : [];
  return new Map(users.map((u: any) => [Number(u.user_uuid), fullName(u.employee) || String(u.user_name)]));
};

/** ສະກຸນຂອງເງິນຫັກແຕ່ລະແຖວ (ອ່ານເທື່ອດຽວຕໍ່ສະກຸນ) */
const fxsOf = async (rows: { currency_id?: unknown }[]) => {
  const fxs = new Map<number, PayFx>();
  for (const id of new Set(rows.map((r) => Number(r.currency_id) || 0))) fxs.set(id, await currencyFx(id || null));
  return (id: unknown) => fxs.get(Number(id) || 0)!;
};

/** ເດືອນເງິນເດືອນທີ່ລັອກແລ້ວ (ສົ່ງ / ຈ່າຍ) ຂອງແຕ່ລະສະກຸນ — "YYYY-MM|ສະກຸນ" */
const lockedPeriods = async (rows: { deduct_period?: unknown; currency_id?: unknown }[]) => {
  const periods = [...new Set(rows.map((r) => r.deduct_period).filter(Boolean).map(String))];
  const paid = periods.length
    ? await Payroll.findAll({ where: { period: { [Op.in]: periods }, status: PAYROLL_LOCKED }, attributes: ["period", "currency_id"], raw: true })
    : [];
  const set = new Set((paid as any[]).map((p) => `${p.period}|${Number(p.currency_id) || 0}`));
  return (r: { deduct_period?: unknown; currency_id?: unknown }) => !!r.deduct_period && set.has(`${r.deduct_period}|${Number(r.currency_id) || 0}`);
};

const presentItem = (item: any, cats: AssetCategories) => ({
  _uuid: item._uuid,
  code: item.code ?? null,
  name: item.name,
  category: item.category,
  category_name: cats.nameOf(item.category),
  category_icon: cats.iconOf(item.category),
  serial_no: item.serial_no ?? null,
  quantity: Number(item.quantity) || 0,
  unit: item.unit ?? null,
  value: Number(item.value) || 0,
  purchase_date: item.purchase_date ?? null,
  fixed_asset_id: item.fixed_asset_id ?? null,
  from_register: !!item.fixed_asset_id,
  note: item.note ?? null,
  status: Number(item.status),
});

/** ແຖວການເບີກ → ຮູບແບບສົ່ງອອກ (ເງິນຫັກ null ເມື່ອບໍ່ມີສິດເບິ່ງເງິນເດືອນ) */
const presentIssues = async (rows: AssetIssue[], showMoney: boolean) => {
  const [names, fxOf, locked, cats] = await Promise.all([
    userNames(rows.flatMap((r) => [r.issuedbyid, r.returnedbyid])),
    fxsOf(rows),
    lockedPeriods(rows),
    assetCategories(),
  ]);
  return rows.map((row) => {
    const r: any = row.get({ plain: true });
    const fx = fxOf(r.currency_id);
    const deduction = Number(r.deduction) || 0;
    return {
      _uuid: r._uuid,
      item: r.item ? presentItem(r.item, cats) : null,
      employee: personOf(r.employee),
      qty: Number(r.qty) || 1,
      issued_date: r.issued_date,
      issue_note: r.issue_note ?? null,
      issued_by: names.get(Number(r.issuedbyid)) ?? null,
      received_at: r.received_at ?? null,
      status: Number(r.status),
      returned_date: r.returned_date ?? null,
      return_condition: r.return_condition ? Number(r.return_condition) : null,
      condition_name: r.return_condition ? CONDITION_NAMES[Number(r.return_condition)] ?? null : null,
      return_note: r.return_note ?? null,
      returned_by: names.get(Number(r.returnedbyid)) ?? null,
      deduction: showMoney ? deduction : null,
      has_deduction: deduction > 0,
      deduct_period: deduction > 0 ? r.deduct_period ?? null : null,
      /** ເດືອນທີ່ຫັກສົ່ງ / ຈ່າຍແລ້ວ = ຫັກແລ້ວ (ແກ້ / ຍົກເລີກ ບໍ່ໄດ້) */
      deducted: deduction > 0 && locked(r),
      currency: fxJson(fx),
      request_id: r.request_id ?? null,
      createdAt: r.createdAt,
    };
  });
};

/**
 * ທະບຽນຊັບສົມບັດຄົງທີ່ → ລາຍການ: ຊັບສົມບັດທີ່ຍັງໃຊ້ງານ ແລະ ຍັງບໍ່ມີລາຍການ = ສ້າງ (ປະເພດ "ອື່ນໆ" — HR ປ່ຽນໄດ້);
 * ມີແລ້ວ = ອັບເດດລະຫັດ / ຊື່ / ເລກເຄື່ອງ / ລາຄາ ຕາມທະບຽນ; ຈຳໜ່າຍແລ້ວ = ເຊົາໃຊ້; ຖືກລຶບຈາກທະບຽນ = ກາຍເປັນລາຍການຂອງ HR
 */
const syncRegister = async (cats: AssetCategories) => {
  const [assets, linked] = await Promise.all([
    FixedAsset.findAll({ attributes: ["_uuid", "asset_code", "name", "serial_no", "cost", "acquisition_date", "status"] }),
    AssetItem.findAll({ where: { fixed_asset_id: { [Op.ne]: null } } }),
  ]);
  const byAsset = new Map(linked.map((item) => [Number(item.fixed_asset_id), item]));
  const now = new Date();
  for (const asset of assets) {
    const item = byAsset.get(Number(asset._uuid));
    const fields = {
      code: asset.asset_code, name: asset.name, serial_no: asset.serial_no ?? null, value: asset.cost, purchase_date: asset.acquisition_date,
    };
    if (!item) {
      if (Number(asset.status) === 1) await AssetItem.create({ ...fields, fixed_asset_id: asset._uuid, category: cats.pick("other"), quantity: 1, status: ITEM_ACTIVE, createdAt: now, updatedAt: now });
      continue;
    }
    byAsset.delete(Number(asset._uuid));
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) if (String((item as any)[key] ?? "") !== String(value ?? "")) patch[key] = value;
    if (Number(asset.status) !== 1 && Number(item.status) === ITEM_ACTIVE) patch.status = ITEM_RETIRED;
    if (Object.keys(patch).length) await item.update({ ...patch, updatedAt: now });
  }
  for (const item of byAsset.values()) await item.update({ fixed_asset_id: null, updatedAt: now });
};

/** ຈຳນວນທີ່ເບີກອອກຢູ່ ແລະ ທີ່ເສຍ / ຫາຍ ຂອງແຕ່ລະລາຍການ */
const usageOf = async (itemIds?: number[]) => {
  const where: any = { [Op.or]: [{ status: ISSUE_HOLDING }, { status: ISSUE_RETURNED, return_condition: CONDITION_LOST }] };
  if (itemIds) where.item_id = { [Op.in]: itemIds };
  // ຂອງອັນດຽວກັນ ສາຂາອື່ນອາດຖືຢູ່ — ນັບທັງບໍລິສັດ ບໍ່ດັ່ງນັ້ນ ຈະເບີກຊ້ຳ
  const rows = await acrossBranches(() => AssetIssue.findAll({ where, attributes: ["item_id", "qty", "status"], raw: true }));
  const held = new Map<number, number>();
  const lost = new Map<number, number>();
  for (const r of rows as any[]) {
    const map = Number(r.status) === ISSUE_HOLDING ? held : lost;
    map.set(Number(r.item_id), (map.get(Number(r.item_id)) ?? 0) + (Number(r.qty) || 1));
  }
  return { held: (id: number) => held.get(id) ?? 0, lost: (id: number) => lost.get(id) ?? 0 };
};

/** ຜູ້ມີສິດອະນຸມັດຄຳຂໍເບີກຊັບສິນ (ບັນຊີທີ່ login) */
const assetApprover = async (req: Request) => {
  const user = await activeAccount(actorOf(req));
  return user && Number(user.approve_asset) === 1 ? user : null;
};

/** ລາຍການຊັບສິນເປັນຂອງທັງບໍລິສັດ — ບັນຊີຂອງສາຂາ ແກ້ / ລຶບໄດ້ສະເພາະອັນທີ່ຕົນເອງເພີ່ມ */
const mayEditItem = (req: Request, item: Pick<AssetItem, "createdbyid">) =>
  !currentBranches() || (!!item.createdbyid && Number(item.createdbyid) === Number(actorOf(req)));
const NOT_MY_ITEM = "ລາຍການນີ້ບໍ່ແມ່ນທ່ານເປັນຜູ້ເພີ່ມ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ແກ້";

const settingOf = async () => (await AssetSetting.findOne()) ?? null;

/** GET /asset/fetch — ລາຍການ + ຜູ້ຖືແຕ່ລະລາຍການ, ຕັ້ງຄ່າ, ສິດອະນຸມັດ, ຄຳຂໍທີ່ລໍຖ້າ */
export const getAssets = async (req: Request, res: Response) => {
  try {
    const cats = await assetCategories();
    await syncRegister(cats);
    const [items, holding, setting, approver, pending, approved] = await Promise.all([
      AssetItem.findAll({ order: [["status", "ASC"], ["category", "ASC"], ["name", "ASC"], ["_uuid", "ASC"]] }),
      AssetIssue.findAll({ where: { status: ISSUE_HOLDING }, include: [personInclude], order: [["issued_date", "ASC"], ["_uuid", "ASC"]] }),
      settingOf(),
      assetApprover(req),
      AssetRequest.count({ where: { status: REQUEST_PENDING } }),
      AssetRequest.count({ where: { status: REQUEST_APPROVED } }),
    ]);
    const usage = await usageOf();
    const holders = new Map<number, any[]>();
    for (const issue of holding) {
      const list = holders.get(Number(issue.item_id)) ?? [];
      list.push({ issue_id: issue._uuid, qty: Number(issue.qty) || 1, issued_date: issue.issued_date, received: !!issue.received_at, employee: personOf(issue.employee) });
      holders.set(Number(issue.item_id), list);
    }
    res.status(200).json({
      data: items.map((item) => {
        const id = Number(item._uuid);
        const held = usage.held(id);
        const lost = usage.lost(id);
        return {
          ...presentItem(item, cats),
          held,
          lost,
          available: Number(item.status) === ITEM_ACTIVE ? Math.max(0, (Number(item.quantity) || 0) - held - lost) : 0,
          holders: holders.get(id) ?? [],
          /** ທີ່ສາຂາອື່ນຖືຢູ່ (ບັນຊີຂອງສາຂາ ບໍ່ເຫັນວ່າແມ່ນໃຜ) */
          held_elsewhere: currentBranches() ? Math.max(0, held - (holders.get(id) ?? []).reduce((sum, h) => sum + h.qty, 0)) : 0,
          can_edit: mayEditItem(req, item),
        };
      }),
      categories: cats.active,
      setting: { handover_form: Number(setting?.handover_form) === 1 },
      can_approve: !!approver,
      self_employee_id: approver?.employee_id ?? (await activeAccount(actorOf(req)))?.employee_id ?? null,
      pending_requests: pending,
      approved_requests: approved,
    });
  } catch (error) {
    sendError(res, error, "Error getting assets");
  }
};

/** ຟອມລາຍການ → ຄ່າທີ່ບັນທຶກ (ລາຍການຈາກທະບຽນ: ແກ້ໄດ້ແຕ່ປະເພດ, ໜ່ວຍ, ໝາຍເຫດ, ສະຖານະ) */
const itemInput = (body: any, fromRegister: boolean, cats: AssetCategories, keep?: string | null) => {
  const input: Record<string, unknown> = {
    category: cats.pick(body.category, keep),
    unit: text(body.unit, 30),
    note: text(body.note, 255),
  };
  if (body.status !== undefined) input.status = Number(body.status) === ITEM_RETIRED ? ITEM_RETIRED : ITEM_ACTIVE;
  if (fromRegister) return { input };
  const name = text(body.name, 200);
  if (!name) return { error: "ກະລຸນາໃສ່ຊື່ຊັບສິນ" };
  const quantity = count(body.quantity);
  if (quantity < 1 || quantity > 100000) return { error: "ຈຳນວນຕ້ອງແຕ່ 1 ຂຶ້ນໄປ" };
  const value = Number(String(body.value ?? 0).replace(/,/g, ""));
  if (!(value >= 0)) return { error: "ລາຄາຕ້ອງເປັນຕົວເລກ" };
  return {
    input: {
      ...input, name, code: text(body.code, 40), serial_no: text(body.serial_no, 100), quantity, value: roundMoney(value, 2),
      purchase_date: toDateOnly(body.purchase_date),
    },
  };
};

/**
 * ລະຫັດທີ່ມີແລ້ວໃນບໍລິສັດ — ທຸກລາຍການ (ລວມທີ່ເຊົາໃຊ້ ແລະ ທີ່ມາຈາກທະບຽນ); MySQL ທຽບບໍ່ສົນຕົວພິມໃຫຍ່ / ນ້ອຍ.
 * ຄືນຂໍ້ຄວາມບອກລະຫັດທີ່ຊ້ຳ (ສູງສຸດ 5) ຫຼື null
 */
const codesTaken = async (codes: string[], exceptId?: number, transaction?: Transaction) => {
  if (!codes.length) return null;
  const rows = (await AssetItem.findAll({
    where: { code: { [Op.in]: codes }, ...(exceptId ? { _uuid: { [Op.ne]: exceptId } } : {}) },
    attributes: ["code", "name"], raw: true, transaction,
  })) as any[];
  if (!rows.length) return null;
  if (rows.length === 1) return `ລະຫັດ "${rows[0].code}" ມີແລ້ວ (${rows[0].name}) — ໃຊ້ລະຫັດອື່ນ`;
  const shown = rows.slice(0, 5).map((r) => r.code).join(", ");
  return `ລະຫັດ ${shown}${rows.length > 5 ? ` ແລະ ອີກ ${rows.length - 5}` : ""} ມີແລ້ວ — ໃຊ້ລະຫັດອື່ນ`;
};

/** POST /asset/item { name, code?, category, serial_no?, quantity, unit?, value?, purchase_date?, note? } */
export const createAssetItem = async (req: Request, res: Response) => {
  try {
    const cats = await assetCategories();
    const parsed = itemInput(req.body || {}, false, cats);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }
    const taken = await codesTaken(parsed.input.code ? [String(parsed.input.code)] : []);
    if (taken) {
      res.status(400).json({ message: taken });
      return;
    }
    const now = new Date();
    const item = await AssetItem.create({ ...parsed.input, status: ITEM_ACTIVE, createdbyid: Number(actorOf(req)) || null, createdAt: now, updatedAt: now });
    res.status(201).json({ message: "ເພີ່ມຊັບສິນແລ້ວ", data: presentItem(item, cats) });
  } catch (error) {
    sendError(res, error, "Error creating asset item");
  }
};

const BULK_MAX = 200;

/**
 * POST /asset/item/bulk { name, category, unit?, value?, purchase_date?, note?, units: [{ code, serial_no? }] }
 * — ຂອງຊະນິດດຽວກັນຫຼາຍເຄື່ອງ (ຄອມ 20 ເຄື່ອງ): 1 ລາຍການຕໍ່ເຄື່ອງ (ຈຳນວນ 1, ລະຫັດ + ເລກເຄື່ອງຂອງມັນເອງ) ເພື່ອຮູ້ວ່າໃຜຖືເຄື່ອງໃດ.
 * ທຸກເຄື່ອງຕ້ອງມີລະຫັດ, ບໍ່ຊ້ຳກັນ ແລະ ບໍ່ຊ້ຳກັບທີ່ມີແລ້ວ; ສ້າງພ້ອມກັນທັງໝົດ ຫຼື ບໍ່ສ້າງຈັກເຄື່ອງ
 */
export const createAssetItems = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const units = Array.isArray(body.units) ? body.units : [];
    if (units.length < 2 || units.length > BULK_MAX) {
      res.status(400).json({ message: `ເພີ່ມແຍກແຕ່ລະເຄື່ອງໄດ້ເທື່ອລະ 2–${BULK_MAX} ເຄື່ອງ` });
      return;
    }
    const cats = await assetCategories();
    const parsed = itemInput({ ...body, quantity: 1, code: null, serial_no: null }, false, cats);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }
    const rows = units.map((u: any) => ({ code: text(u?.code, 40), serial_no: text(u?.serial_no, 100) }));
    if (rows.some((r: { code: string | null }) => !r.code)) {
      res.status(400).json({ message: "ທຸກເຄື່ອງຕ້ອງມີລະຫັດ" });
      return;
    }
    const seen = new Set<string>();
    const repeated = rows.map((r: { code: string }) => r.code).filter((code: string) => {
      const key = code.toLowerCase();
      if (seen.has(key)) return true;
      seen.add(key);
      return false;
    });
    if (repeated.length) {
      res.status(400).json({ message: `ລະຫັດ ${[...new Set(repeated)].slice(0, 5).join(", ")} ຊ້ຳກັນໃນລາຍການນີ້` });
      return;
    }
    const t = await AssetItem.sequelize!.transaction();
    try {
      const taken = await codesTaken(rows.map((r: { code: string }) => r.code), undefined, t);
      if (taken) {
        await t.rollback();
        res.status(400).json({ message: taken });
        return;
      }
      const now = new Date();
      const actor = Number(actorOf(req)) || null;
      const created: AssetItem[] = [];
      for (const r of rows) {
        created.push(await AssetItem.create({ ...parsed.input, ...r, status: ITEM_ACTIVE, createdbyid: actor, createdAt: now, updatedAt: now }, { transaction: t }));
      }
      await t.commit();
      res.status(201).json({ message: `ເພີ່ມຊັບສິນ ${created.length} ເຄື່ອງແລ້ວ`, data: created.map((item) => presentItem(item, cats)) });
    } catch (error) {
      await t.rollback();
      throw error;
    }
  } catch (error) {
    sendError(res, error, "Error creating asset items");
  }
};

/** PUT /asset/item/:id — ແກ້ລາຍການ; ຈຳນວນຕ້ອງບໍ່ໜ້ອຍກວ່າທີ່ເບີກອອກຢູ່ */
export const updateAssetItem = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const item = await AssetItem.findByPk(decodeId(req));
    if (!item) {
      res.status(404).json({ message: "ບໍ່ພົບຊັບສິນ" });
      return;
    }
    if (!mayEditItem(req, item)) {
      res.status(403).json({ message: NOT_MY_ITEM });
      return;
    }
    const cats = await assetCategories();
    const parsed = itemInput(req.body || {}, !!item.fixed_asset_id, cats, item.category);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }
    // ກວດຊ້ຳສະເພາະເມື່ອປ່ຽນລະຫັດ (ລະຫັດຊ້ຳເກົ່າທີ່ມີກ່ອນ ບໍ່ກີດຂວາງການແກ້ອື່ນ)
    const code = parsed.input.code ? String(parsed.input.code) : null;
    if (code && code.toLowerCase() !== String(item.code ?? "").toLowerCase()) {
      const taken = await codesTaken([code], item._uuid);
      if (taken) {
        res.status(400).json({ message: taken });
        return;
      }
    }
    const usage = await usageOf([item._uuid]);
    const held = usage.held(item._uuid);
    if (parsed.input.quantity !== undefined && Number(parsed.input.quantity) < held + usage.lost(item._uuid)) {
      res.status(400).json({ message: `ເບີກອອກຢູ່ ${held} — ຈຳນວນຕ້ອງບໍ່ໜ້ອຍກວ່ານີ້` });
      return;
    }
    if (parsed.input.status === ITEM_RETIRED && held > 0) {
      res.status(400).json({ message: "ຍັງມີຄົນຖືຢູ່ — ຮັບຄືນກ່ອນ ຈຶ່ງເຊົາໃຊ້ໄດ້" });
      return;
    }
    await item.update({ ...parsed.input, updatedAt: new Date() });
    res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: presentItem(item, cats) });
  } catch (error) {
    sendError(res, error, "Error updating asset item");
  }
};

/** DELETE /asset/item/:id — ສະເພາະລາຍການທີ່ HR ເພີ່ມ ແລະ ບໍ່ເຄີຍເບີກ (ເຄີຍເບີກ = ເຊົາໃຊ້ແທນ ເພື່ອເກັບປະຫວັດ) */
export const deleteAssetItem = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const item = await AssetItem.findByPk(decodeId(req));
    if (!item) {
      res.status(404).json({ message: "ບໍ່ພົບຊັບສິນ" });
      return;
    }
    if (!mayEditItem(req, item)) {
      res.status(403).json({ message: NOT_MY_ITEM });
      return;
    }
    if (item.fixed_asset_id) {
      res.status(400).json({ message: "ລາຍການນີ້ມາຈາກທະບຽນຊັບສົມບັດຄົງທີ່ — ລຶບຢູ່ທະບຽນ ຫຼື ຕັ້ງເຊົາໃຊ້" });
      return;
    }
    if (await acrossBranches(() => AssetIssue.count({ where: { item_id: item._uuid } }))) {
      res.status(400).json({ message: "ເຄີຍເບີກແລ້ວ — ຕັ້ງເປັນເຊົາໃຊ້ແທນ (ເກັບປະຫວັດໄວ້)" });
      return;
    }
    await item.destroy();
    res.status(200).json({ message: "ລຶບແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error deleting asset item");
  }
};

/** GET /asset/issues?employee_id=&item_id=&status= — ປະຫວັດການເບີກ (ໃໝ່ສຸດກ່ອນ) */
export const getAssetIssues = async (req: Request, res: Response) => {
  try {
    const employeeId = Number(req.query.employee_id) || null;
    const itemId = Number(req.query.item_id) || null;
    const status = Number(req.query.status) || null;
    const rows = await AssetIssue.findAll({
      where: { ...(employeeId ? { employee_id: employeeId } : {}), ...(itemId ? { item_id: itemId } : {}), ...(status ? { status } : {}) },
      include: [itemInclude, personInclude],
      order: [["status", "ASC"], ["issued_date", "DESC"], ["_uuid", "DESC"]],
      limit: 2000,
    });
    res.status(200).json({ data: await presentIssues(rows, await canSeeSalary(req)) });
  } catch (error) {
    sendError(res, error, "Error getting asset issues");
  }
};

const issueOf = (id: number) => AssetIssue.findByPk(id, { include: [itemInclude, personInclude] });

const replyIssue = async (req: Request, res: Response, id: number, message: string, code = 200) => {
  const row = await issueOf(id);
  res.status(code).json({ message, data: row ? (await presentIssues([row], await canSeeSalary(req)))[0] : null });
};

/** ແຈ້ງພະນັກງານໃນ app (ເບີກໃຫ້ / ຮັບຄືນ / ຄຳຂໍ) — ref asset:<ຊະນິດ>:<id> */
const notifyStaff = (employeeId: number, title: string, body: string, ref: string, actor: number | null) =>
  notify([{ employee_id: employeeId, type: "asset", title, body, ref, createdbyid: actor, push: true }]);

/** POST /asset/issue { item_id, employee_id, qty?, issued_date?, note?, request_id? } — ເບີກໃຫ້ (ຕາມຄຳຂໍທີ່ອະນຸມັດແລ້ວ ໄດ້) */
export const createAssetIssue = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const [item, employee] = await Promise.all([
      AssetItem.findByPk(Number(body.item_id) || 0),
      Employee.findByPk(Number(body.employee_id) || 0, { attributes: ["_uuid", "first_name", "last_name", "work_status"] }),
    ]);
    if (!item || Number(item.status) !== ITEM_ACTIVE) {
      res.status(400).json({ message: item ? "ຊັບສິນນີ້ເຊົາໃຊ້ແລ້ວ" : "ກະລຸນາເລືອກຊັບສິນ" });
      return;
    }
    if (!employee || Number(employee.work_status) !== WORKING) {
      res.status(400).json({ message: employee ? "ພະນັກງານນີ້ບໍ່ໄດ້ເຮັດວຽກຢູ່ແລ້ວ" : "ກະລຸນາເລືອກພະນັກງານ" });
      return;
    }
    const qty = count(body.qty);
    const usage = await usageOf([item._uuid]);
    const available = (Number(item.quantity) || 0) - usage.held(item._uuid) - usage.lost(item._uuid);
    if (qty < 1 || qty > available) {
      res.status(400).json({ message: available > 0 ? `ຫວ່າງ ${available} ${item.unit ?? ""}`.trim() + " — ເບີກເກີນບໍ່ໄດ້" : "ຊັບສິນນີ້ບໍ່ຫວ່າງ (ເບີກອອກໝົດແລ້ວ)" });
      return;
    }
    const issuedDate = toDateOnly(body.issued_date) ?? todayLao();
    let request: AssetRequest | null = null;
    if (body.request_id) {
      request = await AssetRequest.findByPk(Number(body.request_id) || 0);
      if (!request || Number(request.status) !== REQUEST_APPROVED || Number(request.employee_id) !== Number(employee._uuid)) {
        res.status(400).json({ message: "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າເບີກ (ຕ້ອງອະນຸມັດແລ້ວ ແລະ ເປັນຂອງພະນັກງານຄົນດຽວກັນ)" });
        return;
      }
    }
    const actor = Number(actorOf(req)) || null;
    const now = new Date();
    const issue = await AssetIssue.create({
      item_id: item._uuid, employee_id: employee._uuid, qty, issued_date: issuedDate, issue_note: text(body.note, 255), issuedbyid: actor,
      status: ISSUE_HOLDING, request_id: request?._uuid ?? null, createdAt: now, updatedAt: now,
    });
    if (request) await request.update({ status: REQUEST_FULFILLED, issue_id: issue._uuid, updatedAt: now });
    await notifyStaff(
      Number(employee._uuid),
      `ທ່ານໄດ້ຮັບຊັບສິນ: ${item.name}`,
      `${qty > 1 ? `${[qty, item.unit].filter(Boolean).join(" ")} · ` : ""}ວັນທີ ${day(issuedDate)} — ກົດຢືນຢັນວ່າໄດ້ຮັບແລ້ວ ໃນໜ້າ ຊັບສິນທີ່ຂ້ອຍຖື`,
      `asset:issue:${issue._uuid}`,
      actor,
    );
    await replyIssue(req, res, issue._uuid, "ເບີກໃຫ້ແລ້ວ", 201);
  } catch (error) {
    sendError(res, error, "Error issuing asset");
  }
};

/** PUT /asset/issue/:id { qty?, issued_date?, note? } — ແກ້ການເບີກທີ່ຍັງຖືຢູ່ */
export const updateAssetIssue = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const issue = await AssetIssue.findByPk(decodeId(req), { include: [itemInclude] });
    if (!issue || Number(issue.status) !== ISSUE_HOLDING) {
      res.status(400).json({ message: issue ? "ຮັບຄືນແລ້ວ — ແກ້ບໍ່ໄດ້" : "ບໍ່ພົບການເບີກ" });
      return;
    }
    const body = req.body || {};
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (body.qty !== undefined) {
      const qty = count(body.qty);
      const usage = await usageOf([issue.item_id]);
      const available = (Number(issue.item?.quantity) || 0) - usage.held(issue.item_id) - usage.lost(issue.item_id) + (Number(issue.qty) || 1);
      if (qty < 1 || qty > available) {
        res.status(400).json({ message: `ເບີກໄດ້ສູງສຸດ ${available}` });
        return;
      }
      patch.qty = qty;
    }
    if (body.issued_date !== undefined) patch.issued_date = toDateOnly(body.issued_date) ?? issue.issued_date;
    if (body.note !== undefined) patch.issue_note = text(body.note, 255);
    await issue.update(patch);
    await replyIssue(req, res, issue._uuid, "ບັນທຶກແລ້ວ");
  } catch (error) {
    sendError(res, error, "Error updating asset issue");
  }
};

/** DELETE /asset/issue/:id — ລຶບການເບີກທີ່ບັນທຶກຜິດ (ສະເພາະທີ່ຍັງຖືຢູ່); ຄຳຂໍທີ່ເບີກໃຫ້ ກັບເປັນລໍຖ້າເບີກ */
export const deleteAssetIssue = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const issue = await AssetIssue.findByPk(decodeId(req));
    if (!issue || Number(issue.status) !== ISSUE_HOLDING) {
      res.status(400).json({ message: issue ? "ຮັບຄືນແລ້ວ — ລຶບບໍ່ໄດ້ (ຍົກເລີກການຮັບຄືນກ່ອນ)" : "ບໍ່ພົບການເບີກ" });
      return;
    }
    if (issue.request_id) {
      await AssetRequest.update({ status: REQUEST_APPROVED, issue_id: null, updatedAt: new Date() } as any, { where: { _uuid: issue.request_id, issue_id: issue._uuid } });
    }
    await issue.destroy();
    res.status(200).json({ message: "ລຶບແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error deleting asset issue");
  }
};

/** ໃບເງິນເດືອນເດືອນນີ້ ສະກຸນນີ້ ສົ່ງ / ຈ່າຍແລ້ວບໍ່ */
const periodLocked = async (period: string, currencyId: number | null) =>
  !!(await Payroll.findOne({ where: { period, status: PAYROLL_LOCKED, currency_id: currencyId ?? null }, attributes: ["_uuid"] }));

/**
 * ເດືອນທີ່ຄວນຫັກ: ຄົນທີ່ກຳລັງລາອອກ (ລໍຖ້າ / ອະນຸມັດແລ້ວ) = ເດືອນຂອງມື້ສຸດທ້າຍ (ເງິນເດືອນສຸດທ້າຍ), ອື່ນໆ = ເດືອນທີ່ຍັງບໍ່ໄດ້ຈ່າຍ
 * ທຳອິດ (ຕັ້ງແຕ່ເດືອນນີ້)
 */
const defaultPeriodOf = async (employeeId: number, fx: PayFx) => {
  const leaving = await Resignation.findOne({
    where: { employee_id: employeeId, status: { [Op.in]: [RESIGN_PENDING, RESIGN_APPROVED] } }, attributes: ["last_day"], order: [["_uuid", "DESC"]],
  });
  const from = leaving ? await payrollPeriodOf(String(leaving.last_day)) : null;
  return { period: await openPeriodFrom(from, fx.currency_id), last_day: leaving ? String(leaving.last_day) : null };
};

/** GET /asset/issue/:id/return-info — ສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ, ເດືອນທີ່ຄວນຫັກ, ລາຄາ (ຄ່າເລີ່ມຕົ້ນຂອງຟອມຮັບຄືນ) */
export const getAssetReturnInfo = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const issue = await AssetIssue.findByPk(decodeId(req), { include: [itemInclude, personInclude] });
    if (!issue) {
      res.status(404).json({ message: "ບໍ່ພົບການເບີກ" });
      return;
    }
    const fx = Number(issue.status) === ISSUE_RETURNED && Number(issue.deduction) > 0 ? await currencyFx(issue.currency_id) : await employeePayFx(issue.employee);
    const fallback = await defaultPeriodOf(Number(issue.employee_id), fx);
    res.status(200).json({
      currency: fxJson(fx),
      default_period: fallback.period,
      resign_last_day: fallback.last_day,
      value: (Number(issue.item?.value) || 0) * (Number(issue.qty) || 1),
      can_see_money: await canSeeSalary(req),
    });
  } catch (error) {
    sendError(res, error, "Error getting asset return info");
  }
};

/**
 * PUT /asset/issue/:id/return { returned_date, condition (1 ດີ / 2 ເສຍຫາຍ / 3 ເສຍ), note?, deduction?, deduct_period? } — ຮັບຄືນ (ແກ້ການຮັບຄືນໄດ້
 * ຈົນກວ່າເດືອນທີ່ຫັກຈະສົ່ງ / ຈ່າຍ). ເງິນຫັກ = ສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ; ໃບຮ່າງຂອງເດືອນທີ່ຫັກ (ເກົ່າ ແລະ ໃໝ່) ຄິດໃໝ່ເອງ
 */
export const returnAssetIssue = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const issue = await AssetIssue.findByPk(decodeId(req), { include: [itemInclude, personInclude] });
    if (!issue) {
      res.status(404).json({ message: "ບໍ່ພົບການເບີກ" });
      return;
    }
    const body = req.body || {};
    const showMoney = await canSeeSalary(req);
    const returned = Number(issue.status) === ISSUE_RETURNED;
    const before = { deduction: Number(issue.deduction) || 0, period: issue.deduct_period, currency_id: issue.currency_id ?? null };
    if (returned && before.deduction > 0 && before.period && await periodLocked(before.period, before.currency_id)) {
      res.status(400).json({ message: `ເງິນເດືອນ ${periodText(before.period)} ສົ່ງ / ຈ່າຍແລ້ວ — ແກ້ການຮັບຄືນນີ້ບໍ່ໄດ້` });
      return;
    }
    const condition = [CONDITION_GOOD, CONDITION_DAMAGED, CONDITION_LOST].includes(Number(body.condition)) ? Number(body.condition) : 0;
    if (!condition) {
      res.status(400).json({ message: "ກະລຸນາເລືອກສະພາບຕອນຮັບຄືນ" });
      return;
    }
    const returnedDate = toDateOnly(body.returned_date) ?? todayLao();
    if (returnedDate < String(issue.issued_date)) {
      res.status(400).json({ message: "ວັນທີຮັບຄືນຕ້ອງບໍ່ກ່ອນວັນທີເບີກ" });
      return;
    }
    // ເງິນຫັກ: ສະເພາະເສຍຫາຍ / ເສຍ ແລະ ຜູ້ມີສິດເບິ່ງເງິນເດືອນ (ບໍ່ມີສິດ = ຮັກສາຄ່າເດີມ)
    const fx = await employeePayFx(issue.employee);
    let deduction = before.deduction;
    let period = before.period;
    let currencyId = before.currency_id;
    if (condition === CONDITION_GOOD) {
      deduction = 0;
      period = null;
    } else if (showMoney && body.deduction !== undefined) {
      deduction = roundMoney(Number(String(body.deduction ?? 0).replace(/,/g, "")) || 0, fx.decimals);
      if (deduction < 0) {
        res.status(400).json({ message: "ເງິນຫັກຕ້ອງບໍ່ຕິດລົບ" });
        return;
      }
      period = deduction > 0 ? String(body.deduct_period ?? "") : null;
      currencyId = fx.currency_id;
      if (deduction > 0) {
        if (!PERIOD.test(period ?? "")) {
          res.status(400).json({ message: "ກະລຸນາເລືອກເດືອນເງິນເດືອນທີ່ຫັກ" });
          return;
        }
        if (await periodLocked(period!, currencyId)) {
          res.status(400).json({ message: `ເງິນເດືອນ ${periodText(period!)} ສົ່ງ / ຈ່າຍແລ້ວ — ເລືອກເດືອນຖັດໄປ` });
          return;
        }
      }
    }
    const actor = Number(actorOf(req)) || null;
    await issue.update({
      status: ISSUE_RETURNED, returned_date: returnedDate, return_condition: condition, return_note: text(body.note, 255), returnedbyid: actor,
      deduction, deduct_period: deduction > 0 ? period : null, currency_id: deduction > 0 ? currencyId : null, updatedAt: new Date(),
    });
    // ໃບຮ່າງຂອງເດືອນທີ່ຫັກ (ເກົ່າ / ໃໝ່) ຄິດໃໝ່
    for (const p of new Set([before.deduction > 0 ? before.period : null, deduction > 0 ? period : null].filter(Boolean) as string[])) {
      await syncDraftPayroll(p, [Number(issue.employee_id)]);
    }
    if (!returned) {
      const money = deduction > 0 ? ` · ຫັກ ${moneyText(deduction, fx)} ໃນເງິນເດືອນ ${periodText(period!)}` : "";
      await notifyStaff(
        Number(issue.employee_id),
        `ສົ່ງຄືນຊັບສິນແລ້ວ: ${issue.item?.name ?? ""}`,
        `${CONDITION_NAMES[condition]} · ວັນທີ ${day(returnedDate)}${money}`,
        `asset:issue:${issue._uuid}`,
        actor,
      );
    }
    await replyIssue(req, res, issue._uuid, returned ? "ແກ້ການຮັບຄືນແລ້ວ" : "ຮັບຄືນແລ້ວ");
  } catch (error) {
    sendError(res, error, "Error returning asset");
  }
};

/** PUT /asset/issue/:id/undo-return — ຍົກເລີກການຮັບຄືນ (ບັນທຶກຜິດ) → ກັບມາຖືຢູ່; ເດືອນທີ່ຫັກສົ່ງ / ຈ່າຍແລ້ວ = ບໍ່ໄດ້ */
export const undoAssetReturn = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const issue = await AssetIssue.findByPk(decodeId(req), { include: [itemInclude] });
    if (!issue || Number(issue.status) !== ISSUE_RETURNED) {
      res.status(400).json({ message: issue ? "ຍັງບໍ່ໄດ້ຮັບຄືນ" : "ບໍ່ພົບການເບີກ" });
      return;
    }
    const deduction = Number(issue.deduction) || 0;
    const period = deduction > 0 ? issue.deduct_period : null;
    if (period && await periodLocked(period, issue.currency_id ?? null)) {
      res.status(400).json({ message: `ເງິນເດືອນ ${periodText(period)} ສົ່ງ / ຈ່າຍແລ້ວ — ຍົກເລີກບໍ່ໄດ້` });
      return;
    }
    // ເສຍ / ຫາຍ ທີ່ຍົກເລີກ ຕ້ອງມີບ່ອນຫວ່າງໃຫ້ກັບມາຖື (ລາຍການເຊົາໃຊ້ / ເບີກໃຫ້ຄົນອື່ນແລ້ວ = ບໍ່ໄດ້)
    if (Number(issue.item?.status) !== ITEM_ACTIVE && !issue.item?.fixed_asset_id) {
      res.status(400).json({ message: "ຊັບສິນນີ້ເຊົາໃຊ້ແລ້ວ — ເປີດໃຊ້ກ່ອນ" });
      return;
    }
    const usage = await usageOf([issue.item_id]);
    const lostBack = Number(issue.return_condition) === CONDITION_LOST ? Number(issue.qty) || 1 : 0;
    const free = (Number(issue.item?.quantity) || 0) - usage.held(issue.item_id) - usage.lost(issue.item_id) + lostBack;
    if (free < (Number(issue.qty) || 1)) {
      res.status(400).json({ message: "ເບີກໃຫ້ຄົນອື່ນແລ້ວ — ຍົກເລີກການຮັບຄືນບໍ່ໄດ້" });
      return;
    }
    await issue.update({
      status: ISSUE_HOLDING, returned_date: null, return_condition: null, return_note: null, returnedbyid: null,
      deduction: 0, deduct_period: null, currency_id: null, updatedAt: new Date(),
    });
    if (period) await syncDraftPayroll(period, [Number(issue.employee_id)]);
    await replyIssue(req, res, issue._uuid, "ຍົກເລີກການຮັບຄືນແລ້ວ");
  } catch (error) {
    sendError(res, error, "Error undoing asset return");
  }
};

/** ຄຳຂໍ → ຮູບແບບສົ່ງອອກ */
const presentRequests = async (rows: AssetRequest[]) => {
  const [names, cats] = await Promise.all([userNames(rows.map((r) => r.reviewedbyid)), assetCategories()]);
  return rows.map((row) => {
    const r: any = row.get({ plain: true });
    return {
      _uuid: r._uuid,
      employee: personOf(r.employee),
      category: r.category,
      category_name: cats.nameOf(r.category),
      category_icon: cats.iconOf(r.category),
      title: r.title,
      qty: Number(r.qty) || 1,
      reason: r.reason ?? null,
      needed_date: r.needed_date ?? null,
      status: Number(r.status),
      status_name: REQUEST_STATES[Number(r.status)] ?? "",
      reviewer: names.get(Number(r.reviewedbyid)) ?? null,
      reviewed_at: r.reviewedAt ?? null,
      review_note: r.review_note ?? null,
      issue_id: r.issue_id ?? null,
      createdAt: r.createdAt,
    };
  });
};

/** GET /asset/requests?status= — ຄຳຂໍເບີກ (ລໍຖ້າ / ລໍເບີກ ກ່ອນ) */
export const getAssetRequests = async (req: Request, res: Response) => {
  try {
    const status = Number(req.query.status) || null;
    const rows = await AssetRequest.findAll({
      where: status ? { status } : {},
      include: [personInclude],
      order: [["status", "ASC"], ["createdAt", "DESC"], ["_uuid", "DESC"]],
      limit: 1000,
    });
    res.status(200).json({ data: await presentRequests(rows) });
  } catch (error) {
    sendError(res, error, "Error getting asset requests");
  }
};

/** ຫົວຂໍ້ຄຳຂໍ (ແຈ້ງເຕືອນ / ໜ້າອະນຸມັດໃນ app) */
export const assetRequestTitle = (row: { title: unknown; qty: unknown }) => `ຂໍເບີກ ${row.title}${Number(row.qty) > 1 ? ` × ${row.qty}` : ""}`;

/** ລາຍລະອຽດຂອງຄຳຂໍ (ໜ້າອະນຸມັດໃນ app) */
export const assetRequestLines = (row: any, cats: AssetCategories) => [
  cats.nameOf(row.category),
  ...(row.needed_date ? [`ຕ້ອງການວັນທີ ${day(row.needed_date)}`] : []),
  ...(Number(row.status) === REQUEST_FULFILLED ? ["HR ເບີກໃຫ້ແລ້ວ"] : Number(row.status) === REQUEST_APPROVED ? ["ອະນຸມັດແລ້ວ — ລໍ HR ເບີກໃຫ້"] : []),
];

/** PUT /asset/request/approve/:id { note? } — ຜູ້ມີສິດ approve_asset (ບໍ່ແມ່ນຄຳຂໍຂອງຕົນເອງ) */
export const approveAssetRequest = async (req: Request<{ id: string }>, res: Response) => decideRequest(req, res, true);
/** PUT /asset/request/reject/:id { note? } */
export const rejectAssetRequest = async (req: Request<{ id: string }>, res: Response) => decideRequest(req, res, false);

const decideRequest = async (req: Request<{ id: string }>, res: Response, approve: boolean) => {
  try {
    const approver = await assetApprover(req);
    if (!approver) {
      res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍເບີກຊັບສິນ" });
      return;
    }
    const row = await AssetRequest.findByPk(decodeId(req));
    if (!row || Number(row.status) !== REQUEST_PENDING) {
      res.status(400).json({ message: row ? "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບຄຳຂໍ" });
      return;
    }
    if (approver.employee_id && Number(approver.employee_id) === Number(row.employee_id)) {
      res.status(403).json({ message: "ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ" });
      return;
    }
    const note = text(req.body?.note, 255);
    await row.update({
      status: approve ? REQUEST_APPROVED : REQUEST_REJECTED, reviewedbyid: Number(approver.user_uuid), reviewedAt: new Date(), review_note: note, updatedAt: new Date(),
    });
    await notifyStaff(
      Number(row.employee_id),
      approve ? `ອະນຸມັດຄຳຂໍເບີກແລ້ວ: ${row.title}` : `ຄຳຂໍເບີກບໍ່ໄດ້ຮັບອະນຸມັດ: ${row.title}`,
      approve ? `ລໍ HR ເບີກໃຫ້${note ? ` · ${note}` : ""}` : note ?? "ຕິດຕໍ່ HR ສຳລັບລາຍລະອຽດ",
      `asset:request:${row._uuid}`,
      Number(approver.user_uuid),
    );
    const saved = await AssetRequest.findByPk(row._uuid, { include: [personInclude] });
    res.status(200).json({ message: approve ? "ອະນຸມັດແລ້ວ" : "ບໍ່ອະນຸມັດແລ້ວ", data: saved ? (await presentRequests([saved]))[0] : null });
  } catch (error) {
    sendError(res, error, "Error deciding asset request");
  }
};

/** GET /asset/setting */
export const getAssetSetting = async (_req: Request, res: Response) => {
  try {
    res.status(200).json({ data: { handover_form: Number((await settingOf())?.handover_form) === 1 } });
  } catch (error) {
    sendError(res, error, "Error getting asset setting");
  }
};

/** PUT /asset/setting { handover_form } — ພິມໃບມອບ-ຮັບຊັບສິນ (A5) ຫຼື ບໍ່ (ແຕ່ລະບໍລິສັດເລືອກ) */
export const saveAssetSetting = async (req: Request, res: Response) => {
  try {
    const value = req.body?.handover_form === true || Number(req.body?.handover_form) === 1 ? 1 : 0;
    const row = await settingOf();
    const now = new Date();
    if (row) await row.update({ handover_form: value, updatedAt: now });
    else await AssetSetting.create({ handover_form: value, createdAt: now, updatedAt: now });
    res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: { handover_form: value === 1 } });
  } catch (error) {
    sendError(res, error, "Error saving asset setting");
  }
};

// ======================= app ພະນັກງານ (ຂອງຕົນເອງ) =======================

const RETURNED_LIMIT = 50;

/** GET /asset/me — ຊັບສິນທີ່ຂ້ອຍຖື (ທີ່ຍັງບໍ່ຢືນຢັນຮັບກ່ອນ), ທີ່ສົ່ງຄືນແລ້ວ, ຄຳຂໍຂອງຂ້ອຍ, ປະເພດ */
export const getMyAssets = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const me = Number(self.employee._uuid);
    const [holding, returned, requests, cats] = await Promise.all([
      AssetIssue.findAll({ where: { employee_id: me, status: ISSUE_HOLDING }, include: [itemInclude], order: [["issued_date", "DESC"], ["_uuid", "DESC"]] }),
      AssetIssue.findAll({ where: { employee_id: me, status: ISSUE_RETURNED }, include: [itemInclude], order: [["returned_date", "DESC"], ["_uuid", "DESC"]], limit: RETURNED_LIMIT }),
      AssetRequest.findAll({ where: { employee_id: me }, order: [["createdAt", "DESC"], ["_uuid", "DESC"]], limit: RETURNED_LIMIT }),
      assetCategories(),
    ]);
    // ເງິນຫັກຂອງຕົນເອງ ເຫັນສະເໝີ
    const [held, back] = await Promise.all([presentIssues(holding, true), presentIssues(returned, true)]);
    held.sort((a, b) => Number(!!a.received_at) - Number(!!b.received_at));
    res.status(200).json({
      holding: held,
      returned: back,
      requests: await presentRequests(requests),
      // app ໃຊ້ code = key ຂອງປະເພດ (ປະເພດທີ່ບໍລິສັດເພີ່ມເອງມີ key ເປັນ "c<id>")
      categories: cats.active.map((c) => ({ code: c.key, name: c.name, icon: c.icon })),
      to_confirm: held.filter((h) => !h.received_at).length,
    });
  } catch (error) {
    sendError(res, error, "Error getting my assets");
  }
};

/** PUT /asset/me/confirm/:id — ຢືນຢັນວ່າໄດ້ຮັບແລ້ວ */
export const confirmMyAsset = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const issue = await AssetIssue.findByPk(decodeId(req));
    if (!issue || Number(issue.employee_id) !== Number(self.employee._uuid)) {
      res.status(404).json({ message: "ບໍ່ພົບຊັບສິນ" });
      return;
    }
    if (Number(issue.status) !== ISSUE_HOLDING) {
      res.status(400).json({ message: "ສົ່ງຄືນແລ້ວ" });
      return;
    }
    if (!issue.received_at) await issue.update({ received_at: new Date(), updatedAt: new Date() });
    res.status(200).json({ message: "ຢືນຢັນຮັບແລ້ວ", data: (await presentIssues([(await issueOf(issue._uuid))!], true))[0] });
  } catch (error) {
    sendError(res, error, "Error confirming asset");
  }
};

/** POST /asset/me/request { category, title, qty?, reason?, needed_date? } — ຂໍເບີກ → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
export const createMyAssetRequest = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const body = req.body || {};
    const title = text(body.title, 200);
    if (!title) {
      res.status(400).json({ message: "ກະລຸນາບອກວ່າຂໍເບີກຫຍັງ" });
      return;
    }
    const qty = count(body.qty);
    if (qty < 1 || qty > 1000) {
      res.status(400).json({ message: "ຈຳນວນຕ້ອງແຕ່ 1 ຂຶ້ນໄປ" });
      return;
    }
    const needed = toDateOnly(body.needed_date);
    if (needed && needed < todayLao()) {
      res.status(400).json({ message: "ວັນທີຕ້ອງການຕ້ອງບໍ່ກ່ອນມື້ນີ້" });
      return;
    }
    const me = Number(self.employee._uuid);
    const now = new Date();
    const cats = await assetCategories();
    const row = await AssetRequest.create({
      employee_id: me, category: cats.pick(body.category), title, qty, reason: text(body.reason, 500), needed_date: needed,
      status: REQUEST_PENDING, createdAt: now, updatedAt: now,
    });
    await notifyApprovers("asset", me, row._uuid, "ຄຳຂໍເບີກຊັບສິນໃໝ່", `${fullName(self.employee)}: ${assetRequestTitle(row)}${row.reason ? ` — ${row.reason}` : ""}`);
    res.status(201).json({ message: "ສົ່ງຄຳຂໍແລ້ວ", data: (await presentRequests([row]))[0] });
  } catch (error) {
    sendError(res, error, "Error creating asset request");
  }
};

/** PUT /asset/me/cancel/:id — ຍົກເລີກຄຳຂໍທີ່ຍັງລໍຖ້າອະນຸມັດ */
export const cancelMyAssetRequest = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const row = await AssetRequest.findByPk(decodeId(req));
    if (!row || Number(row.employee_id) !== Number(self.employee._uuid)) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
      return;
    }
    if (Number(row.status) !== REQUEST_PENDING) {
      res.status(400).json({ message: "ຄຳຂໍນີ້ຕັດສິນແລ້ວ — ຍົກເລີກບໍ່ໄດ້" });
      return;
    }
    await row.update({ status: REQUEST_CANCELLED, updatedAt: new Date() });
    res.status(200).json({ message: "ຍົກເລີກແລ້ວ", data: (await presentRequests([row]))[0] });
  } catch (error) {
    sendError(res, error, "Error cancelling asset request");
  }
};
