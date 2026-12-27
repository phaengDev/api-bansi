import { Request, Response } from "express";
import Company, { BILLING_CYCLES } from "../models/company";
import Package from "../models/package";
import Users from "../models/userModel";
import Employee from "../models/employee";
import { runAsSystem } from "../utils/tenant";
import { CURRENCIES, CURRENCY_ERROR, currencyOf, parseCurrency } from "../utils/currency";
import {
  ALL_MODULES, MODULES, blockedMenus, daysLeft, forgetPlanCache, isExpired, planOf, readModules, withRequired,
} from "../utils/plans";

/**
 * ແພັກເກດ: ບໍລິສັດເບິ່ງຂອງຕົນເອງ (GET /company/plan) ແລະ ເຈົ້າຂອງລະບົບຈັດການ (/platform/package, /platform/company/:id/plan)
 */

/** GET /company/plan — ແພັກເກດ, ໂມດູນ, ວັນໝົດອາຍຸ ແລະ ຈຳນວນທີ່ໃຊ້ຢູ່ (ໜ້າເວັບໃຊ້ຊ່ອນເມນູ + ແຈ້ງເຕືອນ) */
export const getMyPlan = async (req: Request, res: Response) => {
  try {
    const plan = await planOf(req.companyId!);
    const [users, employees] = await Promise.all([
      Users.count({ where: { status: 1 } }),
      Employee.count({ where: { status: 1, work_status: 1 } }),
    ]);
    res.status(200).json({
      data: {
        all_modules: plan.packageId === null,
        package: plan.packageId === null ? null : { code: plan.packageCode, name_la: plan.packageName, name_en: plan.packageNameEn },
        modules: ALL_MODULES.filter((code) => plan.modules.has(code)),
        blocked_menus: [...blockedMenus(plan)],
        expires_at: plan.expiresAt,
        days_left: daysLeft(plan),
        trial: plan.trial,
        billing_cycle: plan.billingCycle,
        expired: isExpired(plan),
        limits: { users: plan.maxUsers, employees: plan.maxEmployees },
        usage: { users, employees },
      },
    });
  } catch (error) {
    console.error("getMyPlan:", error);
    res.status(500).json({ message: "Error fetching plan" });
  }
};

/** GET /platform/me — ບັນຊີນີ້ເປັນເຈົ້າຂອງລະບົບບໍ (ຜ່ານ requirePlatformAdmin = ແມ່ນ) */
const presentPackage = (row: Package) => ({
  _uuid: row._uuid,
  code: row.code,
  name_la: row.name_la,
  name_en: row.name_en,
  description: row.description,
  modules: readModules(row.modules),
  max_users: row.max_users,
  max_employees: row.max_employees,
  currency: currencyOf(row.currency),
  price_month: row.price_month === null ? null : Number(row.price_month),
  price_year: row.price_year === null ? null : Number(row.price_year),
  price_once: row.price_once === null ? null : Number(row.price_once),
  sort: row.sort,
  status: row.status,
});

/** GET /platform/package — ທຸກແພັກເກດ + ລາຍການໂມດູນ (ຊື່, ໄອຄອນ, ສີ, ຄຳອະທິບາຍ, ໂມດູນທີ່ຕ້ອງມີນຳ) + ສະກຸນທີ່ບັນທຶກໄດ້ (office ກວດກ່ອນສົ່ງ) */
export const listPackages = async (_req: Request, res: Response) => {
  try {
    const rows = await Package.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] });
    res.status(200).json({
      data: rows.map(presentPackage),
      currencies: CURRENCIES,
      modules: MODULES.map((m) => ({
        code: m.code, name_la: m.name_la, name_en: m.name_en, icon: m.icon, tone: m.tone, description: m.description, requires: m.requires, menus: m.menus,
      })),
    });
  } catch (error) {
    console.error("listPackages:", error);
    res.status(500).json({ message: "Error fetching packages" });
  }
};

const CODE = /^[A-Z0-9_-]{2,30}$/;
const limitOf = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const priceOf = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
};

/** ຟອມແພັກເກດ → ຄ່າທີ່ເກັບ ຫຼື error (partial = ແກ້: ສົ່ງສະເພາະຖັນທີ່ປ່ຽນ) */
const parsePackage = (body: any, partial: boolean) => {
  const out: Record<string, unknown> = {};
  const has = (key: string) => !partial || body[key] !== undefined;
  if (has("code")) {
    const code = String(body.code ?? "").trim().toUpperCase();
    if (!CODE.test(code)) return { error: "ລະຫັດແພັກເກດ: A-Z, 0-9, _ ຫຼື - (2–30 ຕົວ)" };
    out.code = code;
  }
  if (has("name_la")) {
    const name = String(body.name_la ?? "").trim();
    if (!name) return { error: "ກະລຸນາໃສ່ຊື່ແພັກເກດ" };
    out.name_la = name.slice(0, 100);
  }
  if (has("name_en")) out.name_en = String(body.name_en ?? "").trim().slice(0, 100) || null;
  if (has("description")) out.description = String(body.description ?? "").trim() || null;
  if (has("modules")) {
    const modules = [...withRequired(readModules(body.modules))];
    if (!modules.length) return { error: "ກະລຸນາເລືອກຢ່າງໜ້ອຍ 1 ໂມດູນ" };
    out.modules = JSON.stringify(ALL_MODULES.filter((code) => modules.includes(code)));
  }
  for (const key of ["max_users", "max_employees"]) {
    if (!has(key)) continue;
    const value = limitOf(body[key]);
    if (value === undefined) return { error: "ຈຳນວນສູງສຸດຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ບໍ່ຈຳກັດ)" };
    out[key] = value;
  }
  if (has("currency")) {
    const currency = parseCurrency(body.currency);
    if (!currency) return { error: CURRENCY_ERROR };
    out.currency = currency;
  }
  for (const key of ["price_month", "price_year", "price_once"]) {
    if (!has(key)) continue;
    const value = priceOf(body[key]);
    if (value === undefined) return { error: "ລາຄາຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ຍັງບໍ່ໄດ້ຕັ້ງ)" };
    out[key] = value;
  }
  if (has("sort")) out.sort = Math.floor(Number(body.sort) || 0);
  if (body.status !== undefined) out.status = Number(body.status) === 0 ? 0 : 1;
  return out;
};

/** ລະຫັດນີ້ມີແພັກເກດອື່ນໃຊ້ແລ້ວບໍ */
const sameCode = async (code: unknown, exceptId?: number) => {
  if (typeof code !== "string") return false;
  const hit = await Package.findOne({ where: { code }, attributes: ["_uuid"] });
  return !!hit && hit._uuid !== exceptId;
};

/** POST /platform/package */
export const createPackage = async (req: Request, res: Response) => {
  try {
    const input = parsePackage(req.body ?? {}, false);
    if ("error" in input) return void res.status(400).json({ message: input.error });
    if (await sameCode(input.code)) return void res.status(400).json({ message: `ລະຫັດ ${input.code} ມີແລ້ວ` });
    const row = await Package.create({ ...input, createdAt: new Date(), updatedAt: new Date() } as any);
    res.status(201).json({ message: "ສ້າງແພັກເກດແລ້ວ", data: presentPackage(row) });
  } catch (error) {
    console.error("createPackage:", error);
    res.status(500).json({ message: "Error creating package" });
  }
};

/** PUT /platform/package/:id — ປ່ຽນໂມດູນ / ຈຳນວນ = ທຸກບໍລິສັດທີ່ຖືແພັກເກດນີ້ຕາມທັນທີ */
export const updatePackage = async (req: Request, res: Response) => {
  try {
    const row = await Package.findByPk(Number(req.params.id));
    if (!row) return void res.status(404).json({ message: "ບໍ່ພົບແພັກເກດ" });
    const input = parsePackage(req.body ?? {}, true);
    if ("error" in input) return void res.status(400).json({ message: input.error });
    if (input.code && (await sameCode(input.code, row._uuid))) return void res.status(400).json({ message: `ລະຫັດ ${input.code} ມີແລ້ວ` });
    await row.update({ ...input, updatedAt: new Date() } as any);
    forgetPlanCache();
    res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: presentPackage(row) });
  } catch (error) {
    console.error("updatePackage:", error);
    res.status(500).json({ message: "Error updating package" });
  }
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * PUT /platform/company/:id/plan { package_id (null = ທຸກໂມດູນ), expires_at (null = ບໍ່ໝົດອາຍຸ), trial, addons[],
 * max_users, max_employees (null = ຕາມແພັກເກດ), billing_cycle (month | year | once | null), billing_price (null = ຕາມແພັກເກດ),
 * billing_currency (ສະກຸນຂອງ billing_price — ບໍ່ສົ່ງ = ກີບ; ໃຊ້ພ້ອມ billing_price ເທົ່ານັ້ນ) }
 * — ສົ່ງສະເພາະຖັນທີ່ປ່ຽນກໍ່ໄດ້ (ລະບົບຂາຍພາຍນອກໃຊ້ໄດ້ຄືກັນ). ຮັບເງິນ / ຕໍ່ອາຍຸ ໃຊ້ POST /platform/company/:id/payment
 */
export const setCompanyPlan = async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const row = await runAsSystem(() => Company.findByPk(Number(req.params.id)));
    if (!row) return void res.status(404).json({ message: "ບໍ່ພົບບໍລິສັດ" });
    const input: Record<string, unknown> = {};
    if (body.package_id !== undefined) {
      if (body.package_id === null || body.package_id === "") input.package_id = null;
      else {
        const pkg = await Package.findByPk(Number(body.package_id), { attributes: ["_uuid"] });
        if (!pkg) return void res.status(400).json({ message: "ບໍ່ພົບແພັກເກດ" });
        input.package_id = pkg._uuid;
      }
    }
    if (body.expires_at !== undefined) {
      const date = body.expires_at ? String(body.expires_at).slice(0, 10) : null;
      if (date !== null && !DATE.test(date)) return void res.status(400).json({ message: "ວັນໝົດອາຍຸບໍ່ຖືກຕ້ອງ (YYYY-MM-DD)" });
      input.plan_expires_at = date;
    }
    if (body.trial !== undefined) input.plan_trial = body.trial ? 1 : 0;
    if (body.addons !== undefined) {
      const addons = readModules(body.addons);
      input.plan_addons = addons.length ? JSON.stringify(addons) : null;
    }
    for (const [key, column] of [["max_users", "plan_max_users"], ["max_employees", "plan_max_employees"]] as const) {
      if (body[key] === undefined) continue;
      const value = limitOf(body[key]);
      if (value === undefined) return void res.status(400).json({ message: "ຈຳນວນສູງສຸດຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ຕາມແພັກເກດ)" });
      input[column] = value;
    }
    if (body.billing_cycle !== undefined) {
      if (body.billing_cycle !== null && body.billing_cycle !== "" && !BILLING_CYCLES.includes(body.billing_cycle)) {
        return void res.status(400).json({ message: "ແບບການຂາຍ: month, year ຫຼື once" });
      }
      input.billing_cycle = body.billing_cycle || null;
    }
    if (body.billing_price !== undefined) {
      const value = priceOf(body.billing_price);
      if (value === undefined) return void res.status(400).json({ message: "ລາຄາຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ຕາມແພັກເກດ)" });
      const currency = parseCurrency(body.billing_currency);
      if (!currency) return void res.status(400).json({ message: CURRENCY_ERROR });
      input.billing_price = value;
      input.billing_currency = value === null ? null : currency;
    }
    await row.update({ ...input, updatedAt: new Date() } as any);
    forgetPlanCache();
    res.status(200).json({ message: "ບັນທຶກແພັກເກດແລ້ວ", data: { _uuid: row._uuid } });
  } catch (error) {
    console.error("setCompanyPlan:", error);
    res.status(500).json({ message: "Error updating company plan" });
  }
};
