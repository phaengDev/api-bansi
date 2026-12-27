"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.setCompanyPlan = exports.updatePackage = exports.createPackage = exports.listPackages = exports.getMyPlan = void 0;
const company_1 = __importStar(require("../models/company"));
const package_1 = __importDefault(require("../models/package"));
const userModel_1 = __importDefault(require("../models/userModel"));
const employee_1 = __importDefault(require("../models/employee"));
const tenant_1 = require("../utils/tenant");
const currency_1 = require("../utils/currency");
const plans_1 = require("../utils/plans");
/**
 * ແພັກເກດ: ບໍລິສັດເບິ່ງຂອງຕົນເອງ (GET /company/plan) ແລະ ເຈົ້າຂອງລະບົບຈັດການ (/platform/package, /platform/company/:id/plan)
 */
/** GET /company/plan — ແພັກເກດ, ໂມດູນ, ວັນໝົດອາຍຸ ແລະ ຈຳນວນທີ່ໃຊ້ຢູ່ (ໜ້າເວັບໃຊ້ຊ່ອນເມນູ + ແຈ້ງເຕືອນ) */
const getMyPlan = async (req, res) => {
    try {
        const plan = await (0, plans_1.planOf)(req.companyId);
        const [users, employees] = await Promise.all([
            userModel_1.default.count({ where: { status: 1 } }),
            employee_1.default.count({ where: { status: 1, work_status: 1 } }),
        ]);
        res.status(200).json({
            data: {
                all_modules: plan.packageId === null,
                package: plan.packageId === null ? null : { code: plan.packageCode, name_la: plan.packageName, name_en: plan.packageNameEn },
                modules: plans_1.ALL_MODULES.filter((code) => plan.modules.has(code)),
                blocked_menus: [...(0, plans_1.blockedMenus)(plan)],
                expires_at: plan.expiresAt,
                days_left: (0, plans_1.daysLeft)(plan),
                trial: plan.trial,
                billing_cycle: plan.billingCycle,
                expired: (0, plans_1.isExpired)(plan),
                limits: { users: plan.maxUsers, employees: plan.maxEmployees },
                usage: { users, employees },
            },
        });
    }
    catch (error) {
        console.error("getMyPlan:", error);
        res.status(500).json({ message: "Error fetching plan" });
    }
};
exports.getMyPlan = getMyPlan;
/** GET /platform/me — ບັນຊີນີ້ເປັນເຈົ້າຂອງລະບົບບໍ (ຜ່ານ requirePlatformAdmin = ແມ່ນ) */
const presentPackage = (row) => ({
    _uuid: row._uuid,
    code: row.code,
    name_la: row.name_la,
    name_en: row.name_en,
    description: row.description,
    modules: (0, plans_1.readModules)(row.modules),
    max_users: row.max_users,
    max_employees: row.max_employees,
    currency: (0, currency_1.currencyOf)(row.currency),
    price_month: row.price_month === null ? null : Number(row.price_month),
    price_year: row.price_year === null ? null : Number(row.price_year),
    price_once: row.price_once === null ? null : Number(row.price_once),
    sort: row.sort,
    status: row.status,
});
/** GET /platform/package — ທຸກແພັກເກດ + ລາຍການໂມດູນ (ຊື່, ໄອຄອນ, ສີ, ຄຳອະທິບາຍ, ໂມດູນທີ່ຕ້ອງມີນຳ) + ສະກຸນທີ່ບັນທຶກໄດ້ (office ກວດກ່ອນສົ່ງ) */
const listPackages = async (_req, res) => {
    try {
        const rows = await package_1.default.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] });
        res.status(200).json({
            data: rows.map(presentPackage),
            currencies: currency_1.CURRENCIES,
            modules: plans_1.MODULES.map((m) => ({
                code: m.code, name_la: m.name_la, name_en: m.name_en, icon: m.icon, tone: m.tone, description: m.description, requires: m.requires, menus: m.menus,
            })),
        });
    }
    catch (error) {
        console.error("listPackages:", error);
        res.status(500).json({ message: "Error fetching packages" });
    }
};
exports.listPackages = listPackages;
const CODE = /^[A-Z0-9_-]{2,30}$/;
const limitOf = (value) => {
    if (value === null || value === undefined || value === "")
        return null;
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const priceOf = (value) => {
    if (value === null || value === undefined || value === "")
        return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
};
/** ຟອມແພັກເກດ → ຄ່າທີ່ເກັບ ຫຼື error (partial = ແກ້: ສົ່ງສະເພາະຖັນທີ່ປ່ຽນ) */
const parsePackage = (body, partial) => {
    const out = {};
    const has = (key) => !partial || body[key] !== undefined;
    if (has("code")) {
        const code = String(body.code ?? "").trim().toUpperCase();
        if (!CODE.test(code))
            return { error: "ລະຫັດແພັກເກດ: A-Z, 0-9, _ ຫຼື - (2–30 ຕົວ)" };
        out.code = code;
    }
    if (has("name_la")) {
        const name = String(body.name_la ?? "").trim();
        if (!name)
            return { error: "ກະລຸນາໃສ່ຊື່ແພັກເກດ" };
        out.name_la = name.slice(0, 100);
    }
    if (has("name_en"))
        out.name_en = String(body.name_en ?? "").trim().slice(0, 100) || null;
    if (has("description"))
        out.description = String(body.description ?? "").trim() || null;
    if (has("modules")) {
        const modules = [...(0, plans_1.withRequired)((0, plans_1.readModules)(body.modules))];
        if (!modules.length)
            return { error: "ກະລຸນາເລືອກຢ່າງໜ້ອຍ 1 ໂມດູນ" };
        out.modules = JSON.stringify(plans_1.ALL_MODULES.filter((code) => modules.includes(code)));
    }
    for (const key of ["max_users", "max_employees"]) {
        if (!has(key))
            continue;
        const value = limitOf(body[key]);
        if (value === undefined)
            return { error: "ຈຳນວນສູງສຸດຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ບໍ່ຈຳກັດ)" };
        out[key] = value;
    }
    if (has("currency")) {
        const currency = (0, currency_1.parseCurrency)(body.currency);
        if (!currency)
            return { error: currency_1.CURRENCY_ERROR };
        out.currency = currency;
    }
    for (const key of ["price_month", "price_year", "price_once"]) {
        if (!has(key))
            continue;
        const value = priceOf(body[key]);
        if (value === undefined)
            return { error: "ລາຄາຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ຍັງບໍ່ໄດ້ຕັ້ງ)" };
        out[key] = value;
    }
    if (has("sort"))
        out.sort = Math.floor(Number(body.sort) || 0);
    if (body.status !== undefined)
        out.status = Number(body.status) === 0 ? 0 : 1;
    return out;
};
/** ລະຫັດນີ້ມີແພັກເກດອື່ນໃຊ້ແລ້ວບໍ */
const sameCode = async (code, exceptId) => {
    if (typeof code !== "string")
        return false;
    const hit = await package_1.default.findOne({ where: { code }, attributes: ["_uuid"] });
    return !!hit && hit._uuid !== exceptId;
};
/** POST /platform/package */
const createPackage = async (req, res) => {
    try {
        const input = parsePackage(req.body ?? {}, false);
        if ("error" in input)
            return void res.status(400).json({ message: input.error });
        if (await sameCode(input.code))
            return void res.status(400).json({ message: `ລະຫັດ ${input.code} ມີແລ້ວ` });
        const row = await package_1.default.create({ ...input, createdAt: new Date(), updatedAt: new Date() });
        res.status(201).json({ message: "ສ້າງແພັກເກດແລ້ວ", data: presentPackage(row) });
    }
    catch (error) {
        console.error("createPackage:", error);
        res.status(500).json({ message: "Error creating package" });
    }
};
exports.createPackage = createPackage;
/** PUT /platform/package/:id — ປ່ຽນໂມດູນ / ຈຳນວນ = ທຸກບໍລິສັດທີ່ຖືແພັກເກດນີ້ຕາມທັນທີ */
const updatePackage = async (req, res) => {
    try {
        const row = await package_1.default.findByPk(Number(req.params.id));
        if (!row)
            return void res.status(404).json({ message: "ບໍ່ພົບແພັກເກດ" });
        const input = parsePackage(req.body ?? {}, true);
        if ("error" in input)
            return void res.status(400).json({ message: input.error });
        if (input.code && (await sameCode(input.code, row._uuid)))
            return void res.status(400).json({ message: `ລະຫັດ ${input.code} ມີແລ້ວ` });
        await row.update({ ...input, updatedAt: new Date() });
        (0, plans_1.forgetPlanCache)();
        res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: presentPackage(row) });
    }
    catch (error) {
        console.error("updatePackage:", error);
        res.status(500).json({ message: "Error updating package" });
    }
};
exports.updatePackage = updatePackage;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * PUT /platform/company/:id/plan { package_id (null = ທຸກໂມດູນ), expires_at (null = ບໍ່ໝົດອາຍຸ), trial, addons[],
 * max_users, max_employees (null = ຕາມແພັກເກດ), billing_cycle (month | year | once | null), billing_price (null = ຕາມແພັກເກດ),
 * billing_currency (ສະກຸນຂອງ billing_price — ບໍ່ສົ່ງ = ກີບ; ໃຊ້ພ້ອມ billing_price ເທົ່ານັ້ນ) }
 * — ສົ່ງສະເພາະຖັນທີ່ປ່ຽນກໍ່ໄດ້ (ລະບົບຂາຍພາຍນອກໃຊ້ໄດ້ຄືກັນ). ຮັບເງິນ / ຕໍ່ອາຍຸ ໃຊ້ POST /platform/company/:id/payment
 */
const setCompanyPlan = async (req, res) => {
    try {
        const body = req.body ?? {};
        const row = await (0, tenant_1.runAsSystem)(() => company_1.default.findByPk(Number(req.params.id)));
        if (!row)
            return void res.status(404).json({ message: "ບໍ່ພົບບໍລິສັດ" });
        const input = {};
        if (body.package_id !== undefined) {
            if (body.package_id === null || body.package_id === "")
                input.package_id = null;
            else {
                const pkg = await package_1.default.findByPk(Number(body.package_id), { attributes: ["_uuid"] });
                if (!pkg)
                    return void res.status(400).json({ message: "ບໍ່ພົບແພັກເກດ" });
                input.package_id = pkg._uuid;
            }
        }
        if (body.expires_at !== undefined) {
            const date = body.expires_at ? String(body.expires_at).slice(0, 10) : null;
            if (date !== null && !DATE.test(date))
                return void res.status(400).json({ message: "ວັນໝົດອາຍຸບໍ່ຖືກຕ້ອງ (YYYY-MM-DD)" });
            input.plan_expires_at = date;
        }
        if (body.trial !== undefined)
            input.plan_trial = body.trial ? 1 : 0;
        if (body.addons !== undefined) {
            const addons = (0, plans_1.readModules)(body.addons);
            input.plan_addons = addons.length ? JSON.stringify(addons) : null;
        }
        for (const [key, column] of [["max_users", "plan_max_users"], ["max_employees", "plan_max_employees"]]) {
            if (body[key] === undefined)
                continue;
            const value = limitOf(body[key]);
            if (value === undefined)
                return void res.status(400).json({ message: "ຈຳນວນສູງສຸດຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ຕາມແພັກເກດ)" });
            input[column] = value;
        }
        if (body.billing_cycle !== undefined) {
            if (body.billing_cycle !== null && body.billing_cycle !== "" && !company_1.BILLING_CYCLES.includes(body.billing_cycle)) {
                return void res.status(400).json({ message: "ແບບການຂາຍ: month, year ຫຼື once" });
            }
            input.billing_cycle = body.billing_cycle || null;
        }
        if (body.billing_price !== undefined) {
            const value = priceOf(body.billing_price);
            if (value === undefined)
                return void res.status(400).json({ message: "ລາຄາຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ (ວ່າງ = ຕາມແພັກເກດ)" });
            const currency = (0, currency_1.parseCurrency)(body.billing_currency);
            if (!currency)
                return void res.status(400).json({ message: currency_1.CURRENCY_ERROR });
            input.billing_price = value;
            input.billing_currency = value === null ? null : currency;
        }
        await row.update({ ...input, updatedAt: new Date() });
        (0, plans_1.forgetPlanCache)();
        res.status(200).json({ message: "ບັນທຶກແພັກເກດແລ້ວ", data: { _uuid: row._uuid } });
    }
    catch (error) {
        console.error("setCompanyPlan:", error);
        res.status(500).json({ message: "Error updating company plan" });
    }
};
exports.setCompanyPlan = setCompanyPlan;
