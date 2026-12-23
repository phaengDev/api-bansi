"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seatLimitMessage = exports.seatsLeft = exports.requireActivePlan = exports.companyExpired = exports.appExpiredGuard = exports.moduleGate = void 0;
const userModel_1 = __importDefault(require("../models/userModel"));
const employee_1 = __importDefault(require("../models/employee"));
const plans_1 = require("../utils/plans");
const auth_1 = require("./auth");
const tenant_1 = require("../utils/tenant");
/**
 * ກວດແພັກເກດຂອງບໍລິສັດ (utils/plans) ໃນທຸກ request ຫຼັງ verifyToken:
 * - moduleGate: API ຂອງໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = 403 { code: "MODULE_OFF" }
 * - app ພະນັກງານ (ບໍ່ຜ່ານ requirePermission) ບັນທຶກບໍ່ໄດ້ເມື່ອໝົດອາຍຸ = 402 { code: "PLAN_EXPIRED" };
 *   ຜູ້ໃຊ້ເວັບ ກວດໃນ requirePermission (ທຸກ route ທີ່ຂຽນມີ)
 */
/** ສິ່ງທີ່ app ພະນັກງານຍັງເຮັດໄດ້ເມື່ອໝົດອາຍຸ — ປ່ຽນລະຫັດຜ່ານ, ລົງທະບຽນຮັບແຈ້ງເຕືອນ, ອ່ານແຈ້ງເຕືອນ */
const APP_WRITES_WHEN_EXPIRED = /^\/(?:app\/password|app\/device-token|notification\/me(?:\/|$))/;
const moduleGate = async (req, res, next) => {
    try {
        const mod = (0, plans_1.moduleOfPath)(req.path);
        if (!mod || !req.companyId)
            return next();
        const plan = await (0, plans_1.planOf)(req.companyId);
        if (!plan.modules.has(mod.code)) {
            res.status(403).json({ code: "MODULE_OFF", module: mod.code, message: `ບໍລິສັດຂອງທ່ານຍັງບໍ່ໄດ້ເປີດໃຊ້ "${mod.name_la}"` });
            return;
        }
        if (req.user?.typ === auth_1.EMPLOYEE_TOKEN && req.method !== "GET" && (0, plans_1.isExpired)(plan) && !APP_WRITES_WHEN_EXPIRED.test(req.path)) {
            res.status(402).json({ code: "PLAN_EXPIRED", message: plans_1.EXPIRED_MESSAGE });
            return;
        }
        next();
    }
    catch (error) {
        console.error("moduleGate", error);
        res.status(500).json({ message: "Error checking company plan" });
    }
};
exports.moduleGate = moduleGate;
/** app ພະນັກງານ: route ທີ່ບໍ່ຂຶ້ນກັບໂມດູນ ແຕ່ບັນທຶກຂໍ້ມູນ (ເຊັ່ນ ອະນຸມັດ) — ໝົດອາຍຸ = 402 */
const appExpiredGuard = async (req, res, next) => {
    try {
        if (req.user?.typ !== auth_1.EMPLOYEE_TOKEN || req.method === "GET" || !req.companyId || APP_WRITES_WHEN_EXPIRED.test(req.path))
            return next();
        if ((0, plans_1.isExpired)(await (0, plans_1.planOf)(req.companyId))) {
            res.status(402).json({ code: "PLAN_EXPIRED", message: plans_1.EXPIRED_MESSAGE });
            return;
        }
        next();
    }
    catch (error) {
        console.error("appExpiredGuard", error);
        res.status(500).json({ message: "Error checking company plan" });
    }
};
exports.appExpiredGuard = appExpiredGuard;
/** ບໍລິສັດຂອງ request ໝົດອາຍຸແລ້ວບໍ (requirePermission ໃຊ້ປິດການຂຽນ) */
const companyExpired = async (req) => !!req.companyId && (0, plans_1.isExpired)(await (0, plans_1.planOf)(req.companyId));
exports.companyExpired = companyExpired;
/** route ທີ່ຂຽນຂໍ້ມູນແຕ່ບໍ່ຜ່ານ requirePermission (ພະນັກງານເຮັດເອງຜ່ານ /…/me ຢູ່ໜ້າເວັບ) — ໝົດອາຍຸ = 402 */
const requireActivePlan = async (req, res, next) => {
    try {
        if (await (0, exports.companyExpired)(req)) {
            res.status(402).json({ code: "PLAN_EXPIRED", message: plans_1.EXPIRED_MESSAGE });
            return;
        }
        next();
    }
    catch (error) {
        console.error("requireActivePlan", error);
        res.status(500).json({ message: "Error checking company plan" });
    }
};
exports.requireActivePlan = requireActivePlan;
/** ບ່ອນທີ່ຍັງເຫຼືອຕາມແພັກເກດ — null = ບໍ່ຈຳກັດ (ນຳເຂົ້າພະນັກງານຈາກ Excel ກວດທັງໄຟລ໌ເທື່ອດຽວ) */
const seatsLeft = async (req, seat) => {
    if (!req.companyId)
        return null;
    const plan = await (0, plans_1.planOf)(req.companyId);
    const max = seat === "users" ? plan.maxUsers : plan.maxEmployees;
    if (max === null)
        return null;
    const used = seat === "users"
        ? await userModel_1.default.count({ where: { status: 1 } })
        : await (0, tenant_1.acrossBranches)(() => employee_1.default.count({ where: { status: 1, work_status: 1 } }));
    return { max, used, left: Math.max(0, max - used) };
};
exports.seatsLeft = seatsLeft;
/**
 * ເພີ່ມ / ເປີດຄືນ ບັນຊີຜູ້ໃຊ້ ຫຼື ພະນັກງານທີ່ເຮັດວຽກ ອີກ 1 ຄົນ ເກີນແພັກເກດບໍ — ເກີນ = ຂໍ້ຄວາມ, ບໍ່ເກີນ = null.
 * ນັບສະເພາະບັນຊີທີ່ເປີດໃຊ້ (status 1) / ພະນັກງານທີ່ຍັງເຮັດວຽກ (work_status 1) ຂອງບໍລິສັດນີ້
 */
const seatLimitMessage = async (req, seat) => {
    if (!req.companyId)
        return null;
    const plan = await (0, plans_1.planOf)(req.companyId);
    const max = seat === "users" ? plan.maxUsers : plan.maxEmployees;
    if (max === null)
        return null;
    const used = seat === "users"
        ? await userModel_1.default.count({ where: { status: 1 } })
        : await (0, tenant_1.acrossBranches)(() => employee_1.default.count({ where: { status: 1, work_status: 1 } }));
    if (used < max)
        return null;
    return seat === "users"
        ? `ແພັກເກດຂອງທ່ານໃຊ້ບັນຊີຜູ້ໃຊ້ໄດ້ ${max} ບັນຊີ (ເປີດໃຊ້ຢູ່ ${used}) — ປິດບັນຊີທີ່ບໍ່ໃຊ້ ຫຼື ເພີ່ມແພັກເກດ`
        : `ແພັກເກດຂອງທ່ານມີພະນັກງານໄດ້ ${max} ຄົນ (ເຮັດວຽກຢູ່ ${used}) — ຕັ້ງຄົນທີ່ອອກແລ້ວເປັນລາອອກ ຫຼື ເພີ່ມແພັກເກດ`;
};
exports.seatLimitMessage = seatLimitMessage;
