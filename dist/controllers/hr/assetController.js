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
exports.cancelMyAssetRequest = exports.createMyAssetRequest = exports.confirmMyAsset = exports.getMyAssets = exports.saveAssetSetting = exports.getAssetSetting = exports.rejectAssetRequest = exports.approveAssetRequest = exports.assetRequestLines = exports.assetRequestTitle = exports.getAssetRequests = exports.undoAssetReturn = exports.returnAssetIssue = exports.getAssetReturnInfo = exports.deleteAssetIssue = exports.updateAssetIssue = exports.createAssetIssue = exports.getAssetIssues = exports.deleteAssetItem = exports.updateAssetItem = exports.createAssetItems = exports.createAssetItem = exports.getAssets = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const asset_1 = require("../../models/asset");
const fixedAsset_1 = __importDefault(require("../../models/fixedAsset"));
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const payroll_1 = __importStar(require("../../models/payroll"));
const resignation_1 = __importStar(require("../../models/resignation"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const salaryAccess_1 = require("../../middleware/salaryAccess");
const session_1 = require("../../queries/session");
const hrHelpers_1 = require("./hrHelpers");
const notificationController_1 = require("./notificationController");
const approvers_1 = require("./approvers");
const attendanceController_1 = require("./attendanceController");
const payrollController_1 = require("./payrollController");
const payrollRules_1 = require("./payrollRules");
const payCurrency_1 = require("./payCurrency");
const payCycle_1 = require("./payCycle");
const advanceController_1 = require("./advanceController");
const workCalendar_1 = require("./workCalendar");
const tenant_1 = require("../../utils/tenant");
const assetRules_1 = require("./assetRules");
const assetCategories_1 = require("./assetCategories");
/**
 * ຊັບສິນ / ອຸປະກອນ ທີ່ເບີກໃຫ້ພະນັກງານ (ໂມດູນ HR — ເບິ່ງ models/asset.ts):
 * - ລາຍການ = ຂອງທີ່ HR ເພີ່ມເອງ + ທະບຽນຊັບສົມບັດຄົງທີ່ຂອງບັນຊີ (ລະບົບສ້າງ / ອັບເດດໃຫ້ເອງທຸກເທື່ອທີ່ເປີດລາຍການ)
 * - HR ເບີກໃຫ້ (ເວັບ) → ພະນັກງານເຫັນໃນ app ແລະ ກົດຢືນຢັນຮັບ; ພະນັກງານຂໍເບີກໃນ app → ຜູ້ມີສິດ approve_asset ອະນຸມັດ → HR ເບີກໃຫ້
 * - HR ຮັບຄືນພ້ອມສະພາບ: ເສຍຫາຍ / ເສຍ ໃສ່ເງິນຫັກ + ເດືອນເງິນເດືອນທີ່ຫັກ (ໃບຮ່າງອັບເດດເອງ; ເດືອນທີ່ສົ່ງ / ຈ່າຍແລ້ວ ເລືອກບໍ່ໄດ້)
 * - ເງິນຫັກເຊື່ອງ (null) ສຳລັບຜູ້ບໍ່ມີສິດເບິ່ງເງິນເດືອນ
 */
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
const count = (value, fallback = 1) => {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) ? n : fallback;
};
const day = (date) => (0, moment_1.default)(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const periodText = (period) => (0, moment_1.default)(`${period}-01`).format("MM/YYYY");
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const REQUEST_STATES = {
    [asset_1.REQUEST_PENDING]: "ລໍຖ້າອະນຸມັດ",
    [asset_1.REQUEST_APPROVED]: "ອະນຸມັດແລ້ວ — ລໍ HR ເບີກໃຫ້",
    [asset_1.REQUEST_REJECTED]: "ບໍ່ອະນຸມັດ",
    [asset_1.REQUEST_CANCELLED]: "ຍົກເລີກ",
    [asset_1.REQUEST_FULFILLED]: "ເບີກໃຫ້ແລ້ວ",
};
const personInclude = {
    model: employee_1.default,
    as: "employee",
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status", "currency_id"],
    include: [
        { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
        { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
    ],
};
const itemInclude = { model: asset_1.AssetItem, as: "item" };
const personOf = (e) => (e ? {
    _uuid: e._uuid,
    emp_code: e.emp_code,
    name: (0, approvers_1.fullName)(e),
    profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
    department: e.department?.depart_name ?? null,
    position: e.position?.position_name ?? null,
    branch_id: e.branch_id ?? null,
    working: Number(e.work_status) === workCalendar_1.WORKING,
} : null);
/** ຊື່ຜູ້ເບີກ / ຮັບຄືນ / ອະນຸມັດ (ຊື່ພະນັກງານທີ່ຜູກ ຫຼື ຊື່ບັນຊີ) */
const userNames = async (ids) => {
    const unique = [...new Set(ids.map(Number).filter((id) => id > 0))];
    const users = unique.length
        ? await userModel_1.default.findAll({ where: { user_uuid: unique }, attributes: ["user_uuid", "user_name"], include: [{ model: employee_1.default, as: "employee", attributes: ["first_name", "last_name"] }] })
        : [];
    return new Map(users.map((u) => [Number(u.user_uuid), (0, approvers_1.fullName)(u.employee) || String(u.user_name)]));
};
/** ສະກຸນຂອງເງິນຫັກແຕ່ລະແຖວ (ອ່ານເທື່ອດຽວຕໍ່ສະກຸນ) */
const fxsOf = async (rows) => {
    const fxs = new Map();
    for (const id of new Set(rows.map((r) => Number(r.currency_id) || 0)))
        fxs.set(id, await (0, payCurrency_1.currencyFx)(id || null));
    return (id) => fxs.get(Number(id) || 0);
};
/** ເດືອນເງິນເດືອນທີ່ລັອກແລ້ວ (ສົ່ງ / ຈ່າຍ) ຂອງແຕ່ລະສະກຸນ — "YYYY-MM|ສະກຸນ" */
const lockedPeriods = async (rows) => {
    const periods = [...new Set(rows.map((r) => r.deduct_period).filter(Boolean).map(String))];
    const paid = periods.length
        ? await payroll_1.default.findAll({ where: { period: { [sequelize_1.Op.in]: periods }, status: payroll_1.PAYROLL_LOCKED }, attributes: ["period", "currency_id"], raw: true })
        : [];
    const set = new Set(paid.map((p) => `${p.period}|${Number(p.currency_id) || 0}`));
    return (r) => !!r.deduct_period && set.has(`${r.deduct_period}|${Number(r.currency_id) || 0}`);
};
const presentItem = (item, cats) => ({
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
const presentIssues = async (rows, showMoney) => {
    const [names, fxOf, locked, cats] = await Promise.all([
        userNames(rows.flatMap((r) => [r.issuedbyid, r.returnedbyid])),
        fxsOf(rows),
        lockedPeriods(rows),
        (0, assetCategories_1.assetCategories)(),
    ]);
    return rows.map((row) => {
        const r = row.get({ plain: true });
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
            condition_name: r.return_condition ? assetRules_1.CONDITION_NAMES[Number(r.return_condition)] ?? null : null,
            return_note: r.return_note ?? null,
            returned_by: names.get(Number(r.returnedbyid)) ?? null,
            deduction: showMoney ? deduction : null,
            has_deduction: deduction > 0,
            deduct_period: deduction > 0 ? r.deduct_period ?? null : null,
            /** ເດືອນທີ່ຫັກສົ່ງ / ຈ່າຍແລ້ວ = ຫັກແລ້ວ (ແກ້ / ຍົກເລີກ ບໍ່ໄດ້) */
            deducted: deduction > 0 && locked(r),
            currency: (0, payCurrency_1.fxJson)(fx),
            request_id: r.request_id ?? null,
            createdAt: r.createdAt,
        };
    });
};
/**
 * ທະບຽນຊັບສົມບັດຄົງທີ່ → ລາຍການ: ຊັບສົມບັດທີ່ຍັງໃຊ້ງານ ແລະ ຍັງບໍ່ມີລາຍການ = ສ້າງ (ປະເພດ "ອື່ນໆ" — HR ປ່ຽນໄດ້);
 * ມີແລ້ວ = ອັບເດດລະຫັດ / ຊື່ / ເລກເຄື່ອງ / ລາຄາ ຕາມທະບຽນ; ຈຳໜ່າຍແລ້ວ = ເຊົາໃຊ້; ຖືກລຶບຈາກທະບຽນ = ກາຍເປັນລາຍການຂອງ HR
 */
const syncRegister = async (cats) => {
    const [assets, linked] = await Promise.all([
        fixedAsset_1.default.findAll({ attributes: ["_uuid", "asset_code", "name", "serial_no", "cost", "acquisition_date", "status"] }),
        asset_1.AssetItem.findAll({ where: { fixed_asset_id: { [sequelize_1.Op.ne]: null } } }),
    ]);
    const byAsset = new Map(linked.map((item) => [Number(item.fixed_asset_id), item]));
    const now = new Date();
    for (const asset of assets) {
        const item = byAsset.get(Number(asset._uuid));
        const fields = {
            code: asset.asset_code, name: asset.name, serial_no: asset.serial_no ?? null, value: asset.cost, purchase_date: asset.acquisition_date,
        };
        if (!item) {
            if (Number(asset.status) === 1)
                await asset_1.AssetItem.create({ ...fields, fixed_asset_id: asset._uuid, category: cats.pick("other"), quantity: 1, status: asset_1.ITEM_ACTIVE, createdAt: now, updatedAt: now });
            continue;
        }
        byAsset.delete(Number(asset._uuid));
        const patch = {};
        for (const [key, value] of Object.entries(fields))
            if (String(item[key] ?? "") !== String(value ?? ""))
                patch[key] = value;
        if (Number(asset.status) !== 1 && Number(item.status) === asset_1.ITEM_ACTIVE)
            patch.status = asset_1.ITEM_RETIRED;
        if (Object.keys(patch).length)
            await item.update({ ...patch, updatedAt: now });
    }
    for (const item of byAsset.values())
        await item.update({ fixed_asset_id: null, updatedAt: now });
};
/** ຈຳນວນທີ່ເບີກອອກຢູ່ ແລະ ທີ່ເສຍ / ຫາຍ ຂອງແຕ່ລະລາຍການ */
const usageOf = async (itemIds) => {
    const where = { [sequelize_1.Op.or]: [{ status: asset_1.ISSUE_HOLDING }, { status: asset_1.ISSUE_RETURNED, return_condition: asset_1.CONDITION_LOST }] };
    if (itemIds)
        where.item_id = { [sequelize_1.Op.in]: itemIds };
    // ຂອງອັນດຽວກັນ ສາຂາອື່ນອາດຖືຢູ່ — ນັບທັງບໍລິສັດ ບໍ່ດັ່ງນັ້ນ ຈະເບີກຊ້ຳ
    const rows = await (0, tenant_1.acrossBranches)(() => asset_1.AssetIssue.findAll({ where, attributes: ["item_id", "qty", "status"], raw: true }));
    const held = new Map();
    const lost = new Map();
    for (const r of rows) {
        const map = Number(r.status) === asset_1.ISSUE_HOLDING ? held : lost;
        map.set(Number(r.item_id), (map.get(Number(r.item_id)) ?? 0) + (Number(r.qty) || 1));
    }
    return { held: (id) => held.get(id) ?? 0, lost: (id) => lost.get(id) ?? 0 };
};
/** ຜູ້ມີສິດອະນຸມັດຄຳຂໍເບີກຊັບສິນ (ບັນຊີທີ່ login) */
const assetApprover = async (req) => {
    const user = await (0, session_1.activeAccount)((0, bansiHelpers_1.actorOf)(req));
    return user && Number(user.approve_asset) === 1 ? user : null;
};
/** ລາຍການຊັບສິນເປັນຂອງທັງບໍລິສັດ — ບັນຊີຂອງສາຂາ ແກ້ / ລຶບໄດ້ສະເພາະອັນທີ່ຕົນເອງເພີ່ມ */
const mayEditItem = (req, item) => !(0, tenant_1.currentBranches)() || (!!item.createdbyid && Number(item.createdbyid) === Number((0, bansiHelpers_1.actorOf)(req)));
const NOT_MY_ITEM = "ລາຍການນີ້ບໍ່ແມ່ນທ່ານເປັນຜູ້ເພີ່ມ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ແກ້";
const settingOf = async () => (await asset_1.AssetSetting.findOne()) ?? null;
/** GET /asset/fetch — ລາຍການ + ຜູ້ຖືແຕ່ລະລາຍການ, ຕັ້ງຄ່າ, ສິດອະນຸມັດ, ຄຳຂໍທີ່ລໍຖ້າ */
const getAssets = async (req, res) => {
    try {
        const cats = await (0, assetCategories_1.assetCategories)();
        await syncRegister(cats);
        const [items, holding, setting, approver, pending, approved] = await Promise.all([
            asset_1.AssetItem.findAll({ order: [["status", "ASC"], ["category", "ASC"], ["name", "ASC"], ["_uuid", "ASC"]] }),
            asset_1.AssetIssue.findAll({ where: { status: asset_1.ISSUE_HOLDING }, include: [personInclude], order: [["issued_date", "ASC"], ["_uuid", "ASC"]] }),
            settingOf(),
            assetApprover(req),
            asset_1.AssetRequest.count({ where: { status: asset_1.REQUEST_PENDING } }),
            asset_1.AssetRequest.count({ where: { status: asset_1.REQUEST_APPROVED } }),
        ]);
        const usage = await usageOf();
        const holders = new Map();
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
                    available: Number(item.status) === asset_1.ITEM_ACTIVE ? Math.max(0, (Number(item.quantity) || 0) - held - lost) : 0,
                    holders: holders.get(id) ?? [],
                    /** ທີ່ສາຂາອື່ນຖືຢູ່ (ບັນຊີຂອງສາຂາ ບໍ່ເຫັນວ່າແມ່ນໃຜ) */
                    held_elsewhere: (0, tenant_1.currentBranches)() ? Math.max(0, held - (holders.get(id) ?? []).reduce((sum, h) => sum + h.qty, 0)) : 0,
                    can_edit: mayEditItem(req, item),
                };
            }),
            categories: cats.active,
            setting: { handover_form: Number(setting?.handover_form) === 1 },
            can_approve: !!approver,
            self_employee_id: approver?.employee_id ?? (await (0, session_1.activeAccount)((0, bansiHelpers_1.actorOf)(req)))?.employee_id ?? null,
            pending_requests: pending,
            approved_requests: approved,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting assets");
    }
};
exports.getAssets = getAssets;
/** ຟອມລາຍການ → ຄ່າທີ່ບັນທຶກ (ລາຍການຈາກທະບຽນ: ແກ້ໄດ້ແຕ່ປະເພດ, ໜ່ວຍ, ໝາຍເຫດ, ສະຖານະ) */
const itemInput = (body, fromRegister, cats, keep) => {
    const input = {
        category: cats.pick(body.category, keep),
        unit: text(body.unit, 30),
        note: text(body.note, 255),
    };
    if (body.status !== undefined)
        input.status = Number(body.status) === asset_1.ITEM_RETIRED ? asset_1.ITEM_RETIRED : asset_1.ITEM_ACTIVE;
    if (fromRegister)
        return { input };
    const name = text(body.name, 200);
    if (!name)
        return { error: "ກະລຸນາໃສ່ຊື່ຊັບສິນ" };
    const quantity = count(body.quantity);
    if (quantity < 1 || quantity > 100000)
        return { error: "ຈຳນວນຕ້ອງແຕ່ 1 ຂຶ້ນໄປ" };
    const value = Number(String(body.value ?? 0).replace(/,/g, ""));
    if (!(value >= 0))
        return { error: "ລາຄາຕ້ອງເປັນຕົວເລກ" };
    return {
        input: {
            ...input, name, code: text(body.code, 40), serial_no: text(body.serial_no, 100), quantity, value: (0, payCurrency_1.roundMoney)(value, 2),
            purchase_date: (0, bansiHelpers_1.toDateOnly)(body.purchase_date),
        },
    };
};
/**
 * ລະຫັດທີ່ມີແລ້ວໃນບໍລິສັດ — ທຸກລາຍການ (ລວມທີ່ເຊົາໃຊ້ ແລະ ທີ່ມາຈາກທະບຽນ); MySQL ທຽບບໍ່ສົນຕົວພິມໃຫຍ່ / ນ້ອຍ.
 * ຄືນຂໍ້ຄວາມບອກລະຫັດທີ່ຊ້ຳ (ສູງສຸດ 5) ຫຼື null
 */
const codesTaken = async (codes, exceptId, transaction) => {
    if (!codes.length)
        return null;
    const rows = (await asset_1.AssetItem.findAll({
        where: { code: { [sequelize_1.Op.in]: codes }, ...(exceptId ? { _uuid: { [sequelize_1.Op.ne]: exceptId } } : {}) },
        attributes: ["code", "name"], raw: true, transaction,
    }));
    if (!rows.length)
        return null;
    if (rows.length === 1)
        return `ລະຫັດ "${rows[0].code}" ມີແລ້ວ (${rows[0].name}) — ໃຊ້ລະຫັດອື່ນ`;
    const shown = rows.slice(0, 5).map((r) => r.code).join(", ");
    return `ລະຫັດ ${shown}${rows.length > 5 ? ` ແລະ ອີກ ${rows.length - 5}` : ""} ມີແລ້ວ — ໃຊ້ລະຫັດອື່ນ`;
};
/** POST /asset/item { name, code?, category, serial_no?, quantity, unit?, value?, purchase_date?, note? } */
const createAssetItem = async (req, res) => {
    try {
        const cats = await (0, assetCategories_1.assetCategories)();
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
        const item = await asset_1.AssetItem.create({ ...parsed.input, status: asset_1.ITEM_ACTIVE, createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null, createdAt: now, updatedAt: now });
        res.status(201).json({ message: "ເພີ່ມຊັບສິນແລ້ວ", data: presentItem(item, cats) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating asset item");
    }
};
exports.createAssetItem = createAssetItem;
const BULK_MAX = 200;
/**
 * POST /asset/item/bulk { name, category, unit?, value?, purchase_date?, note?, units: [{ code, serial_no? }] }
 * — ຂອງຊະນິດດຽວກັນຫຼາຍເຄື່ອງ (ຄອມ 20 ເຄື່ອງ): 1 ລາຍການຕໍ່ເຄື່ອງ (ຈຳນວນ 1, ລະຫັດ + ເລກເຄື່ອງຂອງມັນເອງ) ເພື່ອຮູ້ວ່າໃຜຖືເຄື່ອງໃດ.
 * ທຸກເຄື່ອງຕ້ອງມີລະຫັດ, ບໍ່ຊ້ຳກັນ ແລະ ບໍ່ຊ້ຳກັບທີ່ມີແລ້ວ; ສ້າງພ້ອມກັນທັງໝົດ ຫຼື ບໍ່ສ້າງຈັກເຄື່ອງ
 */
const createAssetItems = async (req, res) => {
    try {
        const body = req.body || {};
        const units = Array.isArray(body.units) ? body.units : [];
        if (units.length < 2 || units.length > BULK_MAX) {
            res.status(400).json({ message: `ເພີ່ມແຍກແຕ່ລະເຄື່ອງໄດ້ເທື່ອລະ 2–${BULK_MAX} ເຄື່ອງ` });
            return;
        }
        const cats = await (0, assetCategories_1.assetCategories)();
        const parsed = itemInput({ ...body, quantity: 1, code: null, serial_no: null }, false, cats);
        if ("error" in parsed) {
            res.status(400).json({ message: parsed.error });
            return;
        }
        const rows = units.map((u) => ({ code: text(u?.code, 40), serial_no: text(u?.serial_no, 100) }));
        if (rows.some((r) => !r.code)) {
            res.status(400).json({ message: "ທຸກເຄື່ອງຕ້ອງມີລະຫັດ" });
            return;
        }
        const seen = new Set();
        const repeated = rows.map((r) => r.code).filter((code) => {
            const key = code.toLowerCase();
            if (seen.has(key))
                return true;
            seen.add(key);
            return false;
        });
        if (repeated.length) {
            res.status(400).json({ message: `ລະຫັດ ${[...new Set(repeated)].slice(0, 5).join(", ")} ຊ້ຳກັນໃນລາຍການນີ້` });
            return;
        }
        const t = await asset_1.AssetItem.sequelize.transaction();
        try {
            const taken = await codesTaken(rows.map((r) => r.code), undefined, t);
            if (taken) {
                await t.rollback();
                res.status(400).json({ message: taken });
                return;
            }
            const now = new Date();
            const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
            const created = [];
            for (const r of rows) {
                created.push(await asset_1.AssetItem.create({ ...parsed.input, ...r, status: asset_1.ITEM_ACTIVE, createdbyid: actor, createdAt: now, updatedAt: now }, { transaction: t }));
            }
            await t.commit();
            res.status(201).json({ message: `ເພີ່ມຊັບສິນ ${created.length} ເຄື່ອງແລ້ວ`, data: created.map((item) => presentItem(item, cats)) });
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating asset items");
    }
};
exports.createAssetItems = createAssetItems;
/** PUT /asset/item/:id — ແກ້ລາຍການ; ຈຳນວນຕ້ອງບໍ່ໜ້ອຍກວ່າທີ່ເບີກອອກຢູ່ */
const updateAssetItem = async (req, res) => {
    try {
        const item = await asset_1.AssetItem.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!item) {
            res.status(404).json({ message: "ບໍ່ພົບຊັບສິນ" });
            return;
        }
        if (!mayEditItem(req, item)) {
            res.status(403).json({ message: NOT_MY_ITEM });
            return;
        }
        const cats = await (0, assetCategories_1.assetCategories)();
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
        if (parsed.input.status === asset_1.ITEM_RETIRED && held > 0) {
            res.status(400).json({ message: "ຍັງມີຄົນຖືຢູ່ — ຮັບຄືນກ່ອນ ຈຶ່ງເຊົາໃຊ້ໄດ້" });
            return;
        }
        await item.update({ ...parsed.input, updatedAt: new Date() });
        res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: presentItem(item, cats) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating asset item");
    }
};
exports.updateAssetItem = updateAssetItem;
/** DELETE /asset/item/:id — ສະເພາະລາຍການທີ່ HR ເພີ່ມ ແລະ ບໍ່ເຄີຍເບີກ (ເຄີຍເບີກ = ເຊົາໃຊ້ແທນ ເພື່ອເກັບປະຫວັດ) */
const deleteAssetItem = async (req, res) => {
    try {
        const item = await asset_1.AssetItem.findByPk((0, bansiHelpers_1.decodeId)(req));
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
        if (await (0, tenant_1.acrossBranches)(() => asset_1.AssetIssue.count({ where: { item_id: item._uuid } }))) {
            res.status(400).json({ message: "ເຄີຍເບີກແລ້ວ — ຕັ້ງເປັນເຊົາໃຊ້ແທນ (ເກັບປະຫວັດໄວ້)" });
            return;
        }
        await item.destroy();
        res.status(200).json({ message: "ລຶບແລ້ວ" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting asset item");
    }
};
exports.deleteAssetItem = deleteAssetItem;
/** GET /asset/issues?employee_id=&item_id=&status= — ປະຫວັດການເບີກ (ໃໝ່ສຸດກ່ອນ) */
const getAssetIssues = async (req, res) => {
    try {
        const employeeId = Number(req.query.employee_id) || null;
        const itemId = Number(req.query.item_id) || null;
        const status = Number(req.query.status) || null;
        const rows = await asset_1.AssetIssue.findAll({
            where: { ...(employeeId ? { employee_id: employeeId } : {}), ...(itemId ? { item_id: itemId } : {}), ...(status ? { status } : {}) },
            include: [itemInclude, personInclude],
            order: [["status", "ASC"], ["issued_date", "DESC"], ["_uuid", "DESC"]],
            limit: 2000,
        });
        res.status(200).json({ data: await presentIssues(rows, await (0, salaryAccess_1.canSeeSalary)(req)) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting asset issues");
    }
};
exports.getAssetIssues = getAssetIssues;
const issueOf = (id) => asset_1.AssetIssue.findByPk(id, { include: [itemInclude, personInclude] });
const replyIssue = async (req, res, id, message, code = 200) => {
    const row = await issueOf(id);
    res.status(code).json({ message, data: row ? (await presentIssues([row], await (0, salaryAccess_1.canSeeSalary)(req)))[0] : null });
};
/** ແຈ້ງພະນັກງານໃນ app (ເບີກໃຫ້ / ຮັບຄືນ / ຄຳຂໍ) — ref asset:<ຊະນິດ>:<id> */
const notifyStaff = (employeeId, title, body, ref, actor) => (0, notificationController_1.notify)([{ employee_id: employeeId, type: "asset", title, body, ref, createdbyid: actor, push: true }]);
/** POST /asset/issue { item_id, employee_id, qty?, issued_date?, note?, request_id? } — ເບີກໃຫ້ (ຕາມຄຳຂໍທີ່ອະນຸມັດແລ້ວ ໄດ້) */
const createAssetIssue = async (req, res) => {
    try {
        const body = req.body || {};
        const [item, employee] = await Promise.all([
            asset_1.AssetItem.findByPk(Number(body.item_id) || 0),
            employee_1.default.findByPk(Number(body.employee_id) || 0, { attributes: ["_uuid", "first_name", "last_name", "work_status"] }),
        ]);
        if (!item || Number(item.status) !== asset_1.ITEM_ACTIVE) {
            res.status(400).json({ message: item ? "ຊັບສິນນີ້ເຊົາໃຊ້ແລ້ວ" : "ກະລຸນາເລືອກຊັບສິນ" });
            return;
        }
        if (!employee || Number(employee.work_status) !== workCalendar_1.WORKING) {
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
        const issuedDate = (0, bansiHelpers_1.toDateOnly)(body.issued_date) ?? (0, workCalendar_1.todayLao)();
        let request = null;
        if (body.request_id) {
            request = await asset_1.AssetRequest.findByPk(Number(body.request_id) || 0);
            if (!request || Number(request.status) !== asset_1.REQUEST_APPROVED || Number(request.employee_id) !== Number(employee._uuid)) {
                res.status(400).json({ message: "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າເບີກ (ຕ້ອງອະນຸມັດແລ້ວ ແລະ ເປັນຂອງພະນັກງານຄົນດຽວກັນ)" });
                return;
            }
        }
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const now = new Date();
        const issue = await asset_1.AssetIssue.create({
            item_id: item._uuid, employee_id: employee._uuid, qty, issued_date: issuedDate, issue_note: text(body.note, 255), issuedbyid: actor,
            status: asset_1.ISSUE_HOLDING, request_id: request?._uuid ?? null, createdAt: now, updatedAt: now,
        });
        if (request)
            await request.update({ status: asset_1.REQUEST_FULFILLED, issue_id: issue._uuid, updatedAt: now });
        await notifyStaff(Number(employee._uuid), `ທ່ານໄດ້ຮັບຊັບສິນ: ${item.name}`, `${qty > 1 ? `${[qty, item.unit].filter(Boolean).join(" ")} · ` : ""}ວັນທີ ${day(issuedDate)} — ກົດຢືນຢັນວ່າໄດ້ຮັບແລ້ວ ໃນໜ້າ ຊັບສິນທີ່ຂ້ອຍຖື`, `asset:issue:${issue._uuid}`, actor);
        await replyIssue(req, res, issue._uuid, "ເບີກໃຫ້ແລ້ວ", 201);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error issuing asset");
    }
};
exports.createAssetIssue = createAssetIssue;
/** PUT /asset/issue/:id { qty?, issued_date?, note? } — ແກ້ການເບີກທີ່ຍັງຖືຢູ່ */
const updateAssetIssue = async (req, res) => {
    try {
        const issue = await asset_1.AssetIssue.findByPk((0, bansiHelpers_1.decodeId)(req), { include: [itemInclude] });
        if (!issue || Number(issue.status) !== asset_1.ISSUE_HOLDING) {
            res.status(400).json({ message: issue ? "ຮັບຄືນແລ້ວ — ແກ້ບໍ່ໄດ້" : "ບໍ່ພົບການເບີກ" });
            return;
        }
        const body = req.body || {};
        const patch = { updatedAt: new Date() };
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
        if (body.issued_date !== undefined)
            patch.issued_date = (0, bansiHelpers_1.toDateOnly)(body.issued_date) ?? issue.issued_date;
        if (body.note !== undefined)
            patch.issue_note = text(body.note, 255);
        await issue.update(patch);
        await replyIssue(req, res, issue._uuid, "ບັນທຶກແລ້ວ");
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating asset issue");
    }
};
exports.updateAssetIssue = updateAssetIssue;
/** DELETE /asset/issue/:id — ລຶບການເບີກທີ່ບັນທຶກຜິດ (ສະເພາະທີ່ຍັງຖືຢູ່); ຄຳຂໍທີ່ເບີກໃຫ້ ກັບເປັນລໍຖ້າເບີກ */
const deleteAssetIssue = async (req, res) => {
    try {
        const issue = await asset_1.AssetIssue.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!issue || Number(issue.status) !== asset_1.ISSUE_HOLDING) {
            res.status(400).json({ message: issue ? "ຮັບຄືນແລ້ວ — ລຶບບໍ່ໄດ້ (ຍົກເລີກການຮັບຄືນກ່ອນ)" : "ບໍ່ພົບການເບີກ" });
            return;
        }
        if (issue.request_id) {
            await asset_1.AssetRequest.update({ status: asset_1.REQUEST_APPROVED, issue_id: null, updatedAt: new Date() }, { where: { _uuid: issue.request_id, issue_id: issue._uuid } });
        }
        await issue.destroy();
        res.status(200).json({ message: "ລຶບແລ້ວ" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting asset issue");
    }
};
exports.deleteAssetIssue = deleteAssetIssue;
/** ໃບເງິນເດືອນເດືອນນີ້ ສະກຸນນີ້ ສົ່ງ / ຈ່າຍແລ້ວບໍ່ */
const periodLocked = async (period, currencyId) => !!(await payroll_1.default.findOne({ where: { period, status: payroll_1.PAYROLL_LOCKED, currency_id: currencyId ?? null }, attributes: ["_uuid"] }));
/**
 * ເດືອນທີ່ຄວນຫັກ: ຄົນທີ່ກຳລັງລາອອກ (ລໍຖ້າ / ອະນຸມັດແລ້ວ) = ເດືອນຂອງມື້ສຸດທ້າຍ (ເງິນເດືອນສຸດທ້າຍ), ອື່ນໆ = ເດືອນທີ່ຍັງບໍ່ໄດ້ຈ່າຍ
 * ທຳອິດ (ຕັ້ງແຕ່ເດືອນນີ້)
 */
const defaultPeriodOf = async (employeeId, fx) => {
    const leaving = await resignation_1.default.findOne({
        where: { employee_id: employeeId, status: { [sequelize_1.Op.in]: [resignation_1.RESIGN_PENDING, resignation_1.RESIGN_APPROVED] } }, attributes: ["last_day"], order: [["_uuid", "DESC"]],
    });
    const from = leaving ? await (0, payCycle_1.payrollPeriodOf)(String(leaving.last_day)) : null;
    return { period: await (0, advanceController_1.openPeriodFrom)(from, fx.currency_id), last_day: leaving ? String(leaving.last_day) : null };
};
/** GET /asset/issue/:id/return-info — ສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ, ເດືອນທີ່ຄວນຫັກ, ລາຄາ (ຄ່າເລີ່ມຕົ້ນຂອງຟອມຮັບຄືນ) */
const getAssetReturnInfo = async (req, res) => {
    try {
        const issue = await asset_1.AssetIssue.findByPk((0, bansiHelpers_1.decodeId)(req), { include: [itemInclude, personInclude] });
        if (!issue) {
            res.status(404).json({ message: "ບໍ່ພົບການເບີກ" });
            return;
        }
        const fx = Number(issue.status) === asset_1.ISSUE_RETURNED && Number(issue.deduction) > 0 ? await (0, payCurrency_1.currencyFx)(issue.currency_id) : await (0, payrollRules_1.employeePayFx)(issue.employee);
        const fallback = await defaultPeriodOf(Number(issue.employee_id), fx);
        res.status(200).json({
            currency: (0, payCurrency_1.fxJson)(fx),
            default_period: fallback.period,
            resign_last_day: fallback.last_day,
            value: (Number(issue.item?.value) || 0) * (Number(issue.qty) || 1),
            can_see_money: await (0, salaryAccess_1.canSeeSalary)(req),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting asset return info");
    }
};
exports.getAssetReturnInfo = getAssetReturnInfo;
/**
 * PUT /asset/issue/:id/return { returned_date, condition (1 ດີ / 2 ເສຍຫາຍ / 3 ເສຍ), note?, deduction?, deduct_period? } — ຮັບຄືນ (ແກ້ການຮັບຄືນໄດ້
 * ຈົນກວ່າເດືອນທີ່ຫັກຈະສົ່ງ / ຈ່າຍ). ເງິນຫັກ = ສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ; ໃບຮ່າງຂອງເດືອນທີ່ຫັກ (ເກົ່າ ແລະ ໃໝ່) ຄິດໃໝ່ເອງ
 */
const returnAssetIssue = async (req, res) => {
    try {
        const issue = await asset_1.AssetIssue.findByPk((0, bansiHelpers_1.decodeId)(req), { include: [itemInclude, personInclude] });
        if (!issue) {
            res.status(404).json({ message: "ບໍ່ພົບການເບີກ" });
            return;
        }
        const body = req.body || {};
        const showMoney = await (0, salaryAccess_1.canSeeSalary)(req);
        const returned = Number(issue.status) === asset_1.ISSUE_RETURNED;
        const before = { deduction: Number(issue.deduction) || 0, period: issue.deduct_period, currency_id: issue.currency_id ?? null };
        if (returned && before.deduction > 0 && before.period && await periodLocked(before.period, before.currency_id)) {
            res.status(400).json({ message: `ເງິນເດືອນ ${periodText(before.period)} ສົ່ງ / ຈ່າຍແລ້ວ — ແກ້ການຮັບຄືນນີ້ບໍ່ໄດ້` });
            return;
        }
        const condition = [asset_1.CONDITION_GOOD, asset_1.CONDITION_DAMAGED, asset_1.CONDITION_LOST].includes(Number(body.condition)) ? Number(body.condition) : 0;
        if (!condition) {
            res.status(400).json({ message: "ກະລຸນາເລືອກສະພາບຕອນຮັບຄືນ" });
            return;
        }
        const returnedDate = (0, bansiHelpers_1.toDateOnly)(body.returned_date) ?? (0, workCalendar_1.todayLao)();
        if (returnedDate < String(issue.issued_date)) {
            res.status(400).json({ message: "ວັນທີຮັບຄືນຕ້ອງບໍ່ກ່ອນວັນທີເບີກ" });
            return;
        }
        // ເງິນຫັກ: ສະເພາະເສຍຫາຍ / ເສຍ ແລະ ຜູ້ມີສິດເບິ່ງເງິນເດືອນ (ບໍ່ມີສິດ = ຮັກສາຄ່າເດີມ)
        const fx = await (0, payrollRules_1.employeePayFx)(issue.employee);
        let deduction = before.deduction;
        let period = before.period;
        let currencyId = before.currency_id;
        if (condition === asset_1.CONDITION_GOOD) {
            deduction = 0;
            period = null;
        }
        else if (showMoney && body.deduction !== undefined) {
            deduction = (0, payCurrency_1.roundMoney)(Number(String(body.deduction ?? 0).replace(/,/g, "")) || 0, fx.decimals);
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
                if (await periodLocked(period, currencyId)) {
                    res.status(400).json({ message: `ເງິນເດືອນ ${periodText(period)} ສົ່ງ / ຈ່າຍແລ້ວ — ເລືອກເດືອນຖັດໄປ` });
                    return;
                }
            }
        }
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        await issue.update({
            status: asset_1.ISSUE_RETURNED, returned_date: returnedDate, return_condition: condition, return_note: text(body.note, 255), returnedbyid: actor,
            deduction, deduct_period: deduction > 0 ? period : null, currency_id: deduction > 0 ? currencyId : null, updatedAt: new Date(),
        });
        // ໃບຮ່າງຂອງເດືອນທີ່ຫັກ (ເກົ່າ / ໃໝ່) ຄິດໃໝ່
        for (const p of new Set([before.deduction > 0 ? before.period : null, deduction > 0 ? period : null].filter(Boolean))) {
            await (0, payrollController_1.syncDraftPayroll)(p, [Number(issue.employee_id)]);
        }
        if (!returned) {
            const money = deduction > 0 ? ` · ຫັກ ${(0, payCurrency_1.moneyText)(deduction, fx)} ໃນເງິນເດືອນ ${periodText(period)}` : "";
            await notifyStaff(Number(issue.employee_id), `ສົ່ງຄືນຊັບສິນແລ້ວ: ${issue.item?.name ?? ""}`, `${assetRules_1.CONDITION_NAMES[condition]} · ວັນທີ ${day(returnedDate)}${money}`, `asset:issue:${issue._uuid}`, actor);
        }
        await replyIssue(req, res, issue._uuid, returned ? "ແກ້ການຮັບຄືນແລ້ວ" : "ຮັບຄືນແລ້ວ");
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error returning asset");
    }
};
exports.returnAssetIssue = returnAssetIssue;
/** PUT /asset/issue/:id/undo-return — ຍົກເລີກການຮັບຄືນ (ບັນທຶກຜິດ) → ກັບມາຖືຢູ່; ເດືອນທີ່ຫັກສົ່ງ / ຈ່າຍແລ້ວ = ບໍ່ໄດ້ */
const undoAssetReturn = async (req, res) => {
    try {
        const issue = await asset_1.AssetIssue.findByPk((0, bansiHelpers_1.decodeId)(req), { include: [itemInclude] });
        if (!issue || Number(issue.status) !== asset_1.ISSUE_RETURNED) {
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
        if (Number(issue.item?.status) !== asset_1.ITEM_ACTIVE && !issue.item?.fixed_asset_id) {
            res.status(400).json({ message: "ຊັບສິນນີ້ເຊົາໃຊ້ແລ້ວ — ເປີດໃຊ້ກ່ອນ" });
            return;
        }
        const usage = await usageOf([issue.item_id]);
        const lostBack = Number(issue.return_condition) === asset_1.CONDITION_LOST ? Number(issue.qty) || 1 : 0;
        const free = (Number(issue.item?.quantity) || 0) - usage.held(issue.item_id) - usage.lost(issue.item_id) + lostBack;
        if (free < (Number(issue.qty) || 1)) {
            res.status(400).json({ message: "ເບີກໃຫ້ຄົນອື່ນແລ້ວ — ຍົກເລີກການຮັບຄືນບໍ່ໄດ້" });
            return;
        }
        await issue.update({
            status: asset_1.ISSUE_HOLDING, returned_date: null, return_condition: null, return_note: null, returnedbyid: null,
            deduction: 0, deduct_period: null, currency_id: null, updatedAt: new Date(),
        });
        if (period)
            await (0, payrollController_1.syncDraftPayroll)(period, [Number(issue.employee_id)]);
        await replyIssue(req, res, issue._uuid, "ຍົກເລີກການຮັບຄືນແລ້ວ");
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error undoing asset return");
    }
};
exports.undoAssetReturn = undoAssetReturn;
/** ຄຳຂໍ → ຮູບແບບສົ່ງອອກ */
const presentRequests = async (rows) => {
    const [names, cats] = await Promise.all([userNames(rows.map((r) => r.reviewedbyid)), (0, assetCategories_1.assetCategories)()]);
    return rows.map((row) => {
        const r = row.get({ plain: true });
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
const getAssetRequests = async (req, res) => {
    try {
        const status = Number(req.query.status) || null;
        const rows = await asset_1.AssetRequest.findAll({
            where: status ? { status } : {},
            include: [personInclude],
            order: [["status", "ASC"], ["createdAt", "DESC"], ["_uuid", "DESC"]],
            limit: 1000,
        });
        res.status(200).json({ data: await presentRequests(rows) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting asset requests");
    }
};
exports.getAssetRequests = getAssetRequests;
/** ຫົວຂໍ້ຄຳຂໍ (ແຈ້ງເຕືອນ / ໜ້າອະນຸມັດໃນ app) */
const assetRequestTitle = (row) => `ຂໍເບີກ ${row.title}${Number(row.qty) > 1 ? ` × ${row.qty}` : ""}`;
exports.assetRequestTitle = assetRequestTitle;
/** ລາຍລະອຽດຂອງຄຳຂໍ (ໜ້າອະນຸມັດໃນ app) */
const assetRequestLines = (row, cats) => [
    cats.nameOf(row.category),
    ...(row.needed_date ? [`ຕ້ອງການວັນທີ ${day(row.needed_date)}`] : []),
    ...(Number(row.status) === asset_1.REQUEST_FULFILLED ? ["HR ເບີກໃຫ້ແລ້ວ"] : Number(row.status) === asset_1.REQUEST_APPROVED ? ["ອະນຸມັດແລ້ວ — ລໍ HR ເບີກໃຫ້"] : []),
];
exports.assetRequestLines = assetRequestLines;
/** PUT /asset/request/approve/:id { note? } — ຜູ້ມີສິດ approve_asset (ບໍ່ແມ່ນຄຳຂໍຂອງຕົນເອງ) */
const approveAssetRequest = async (req, res) => decideRequest(req, res, true);
exports.approveAssetRequest = approveAssetRequest;
/** PUT /asset/request/reject/:id { note? } */
const rejectAssetRequest = async (req, res) => decideRequest(req, res, false);
exports.rejectAssetRequest = rejectAssetRequest;
const decideRequest = async (req, res, approve) => {
    try {
        const approver = await assetApprover(req);
        if (!approver) {
            res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍເບີກຊັບສິນ" });
            return;
        }
        const row = await asset_1.AssetRequest.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || Number(row.status) !== asset_1.REQUEST_PENDING) {
            res.status(400).json({ message: row ? "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບຄຳຂໍ" });
            return;
        }
        if (approver.employee_id && Number(approver.employee_id) === Number(row.employee_id)) {
            res.status(403).json({ message: "ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ" });
            return;
        }
        const note = text(req.body?.note, 255);
        await row.update({
            status: approve ? asset_1.REQUEST_APPROVED : asset_1.REQUEST_REJECTED, reviewedbyid: Number(approver.user_uuid), reviewedAt: new Date(), review_note: note, updatedAt: new Date(),
        });
        await notifyStaff(Number(row.employee_id), approve ? `ອະນຸມັດຄຳຂໍເບີກແລ້ວ: ${row.title}` : `ຄຳຂໍເບີກບໍ່ໄດ້ຮັບອະນຸມັດ: ${row.title}`, approve ? `ລໍ HR ເບີກໃຫ້${note ? ` · ${note}` : ""}` : note ?? "ຕິດຕໍ່ HR ສຳລັບລາຍລະອຽດ", `asset:request:${row._uuid}`, Number(approver.user_uuid));
        const saved = await asset_1.AssetRequest.findByPk(row._uuid, { include: [personInclude] });
        res.status(200).json({ message: approve ? "ອະນຸມັດແລ້ວ" : "ບໍ່ອະນຸມັດແລ້ວ", data: saved ? (await presentRequests([saved]))[0] : null });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deciding asset request");
    }
};
/** GET /asset/setting */
const getAssetSetting = async (_req, res) => {
    try {
        res.status(200).json({ data: { handover_form: Number((await settingOf())?.handover_form) === 1 } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting asset setting");
    }
};
exports.getAssetSetting = getAssetSetting;
/** PUT /asset/setting { handover_form } — ພິມໃບມອບ-ຮັບຊັບສິນ (A5) ຫຼື ບໍ່ (ແຕ່ລະບໍລິສັດເລືອກ) */
const saveAssetSetting = async (req, res) => {
    try {
        const value = req.body?.handover_form === true || Number(req.body?.handover_form) === 1 ? 1 : 0;
        const row = await settingOf();
        const now = new Date();
        if (row)
            await row.update({ handover_form: value, updatedAt: now });
        else
            await asset_1.AssetSetting.create({ handover_form: value, createdAt: now, updatedAt: now });
        res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: { handover_form: value === 1 } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving asset setting");
    }
};
exports.saveAssetSetting = saveAssetSetting;
// ======================= app ພະນັກງານ (ຂອງຕົນເອງ) =======================
const RETURNED_LIMIT = 50;
/** GET /asset/me — ຊັບສິນທີ່ຂ້ອຍຖື (ທີ່ຍັງບໍ່ຢືນຢັນຮັບກ່ອນ), ທີ່ສົ່ງຄືນແລ້ວ, ຄຳຂໍຂອງຂ້ອຍ, ປະເພດ */
const getMyAssets = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const me = Number(self.employee._uuid);
        const [holding, returned, requests, cats] = await Promise.all([
            asset_1.AssetIssue.findAll({ where: { employee_id: me, status: asset_1.ISSUE_HOLDING }, include: [itemInclude], order: [["issued_date", "DESC"], ["_uuid", "DESC"]] }),
            asset_1.AssetIssue.findAll({ where: { employee_id: me, status: asset_1.ISSUE_RETURNED }, include: [itemInclude], order: [["returned_date", "DESC"], ["_uuid", "DESC"]], limit: RETURNED_LIMIT }),
            asset_1.AssetRequest.findAll({ where: { employee_id: me }, order: [["createdAt", "DESC"], ["_uuid", "DESC"]], limit: RETURNED_LIMIT }),
            (0, assetCategories_1.assetCategories)(),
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
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my assets");
    }
};
exports.getMyAssets = getMyAssets;
/** PUT /asset/me/confirm/:id — ຢືນຢັນວ່າໄດ້ຮັບແລ້ວ */
const confirmMyAsset = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const issue = await asset_1.AssetIssue.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!issue || Number(issue.employee_id) !== Number(self.employee._uuid)) {
            res.status(404).json({ message: "ບໍ່ພົບຊັບສິນ" });
            return;
        }
        if (Number(issue.status) !== asset_1.ISSUE_HOLDING) {
            res.status(400).json({ message: "ສົ່ງຄືນແລ້ວ" });
            return;
        }
        if (!issue.received_at)
            await issue.update({ received_at: new Date(), updatedAt: new Date() });
        res.status(200).json({ message: "ຢືນຢັນຮັບແລ້ວ", data: (await presentIssues([(await issueOf(issue._uuid))], true))[0] });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error confirming asset");
    }
};
exports.confirmMyAsset = confirmMyAsset;
/** POST /asset/me/request { category, title, qty?, reason?, needed_date? } — ຂໍເບີກ → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
const createMyAssetRequest = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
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
        const needed = (0, bansiHelpers_1.toDateOnly)(body.needed_date);
        if (needed && needed < (0, workCalendar_1.todayLao)()) {
            res.status(400).json({ message: "ວັນທີຕ້ອງການຕ້ອງບໍ່ກ່ອນມື້ນີ້" });
            return;
        }
        const me = Number(self.employee._uuid);
        const now = new Date();
        const cats = await (0, assetCategories_1.assetCategories)();
        const row = await asset_1.AssetRequest.create({
            employee_id: me, category: cats.pick(body.category), title, qty, reason: text(body.reason, 500), needed_date: needed,
            status: asset_1.REQUEST_PENDING, createdAt: now, updatedAt: now,
        });
        await (0, approvers_1.notifyApprovers)("asset", me, row._uuid, "ຄຳຂໍເບີກຊັບສິນໃໝ່", `${(0, approvers_1.fullName)(self.employee)}: ${(0, exports.assetRequestTitle)(row)}${row.reason ? ` — ${row.reason}` : ""}`);
        res.status(201).json({ message: "ສົ່ງຄຳຂໍແລ້ວ", data: (await presentRequests([row]))[0] });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating asset request");
    }
};
exports.createMyAssetRequest = createMyAssetRequest;
/** PUT /asset/me/cancel/:id — ຍົກເລີກຄຳຂໍທີ່ຍັງລໍຖ້າອະນຸມັດ */
const cancelMyAssetRequest = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const row = await asset_1.AssetRequest.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || Number(row.employee_id) !== Number(self.employee._uuid)) {
            res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
            return;
        }
        if (Number(row.status) !== asset_1.REQUEST_PENDING) {
            res.status(400).json({ message: "ຄຳຂໍນີ້ຕັດສິນແລ້ວ — ຍົກເລີກບໍ່ໄດ້" });
            return;
        }
        await row.update({ status: asset_1.REQUEST_CANCELLED, updatedAt: new Date() });
        res.status(200).json({ message: "ຍົກເລີກແລ້ວ", data: (await presentRequests([row]))[0] });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error cancelling asset request");
    }
};
exports.cancelMyAssetRequest = cancelMyAssetRequest;
