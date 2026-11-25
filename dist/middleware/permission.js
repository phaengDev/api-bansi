"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requirePermission = exports.hasPermission = exports.currentUser = void 0;
const userModel_1 = __importDefault(require("../models/userModel"));
const auth_1 = require("./auth");
const plans_1 = require("../utils/plans");
const planAccess_1 = require("./planAccess");
const ALLOWED = 1;
/** ຜູ້ໃຊ້ທີ່ login (sub ຂອງ JWT) ທີ່ຍັງເປີດໃຊ້ງານ — ບໍ່ພົບ = null */
const currentUser = async (req) => {
    // token ຂອງ app ພະນັກງານ (sub = employee _uuid) ບໍ່ແມ່ນຜູ້ໃຊ້ລະບົບ — ບໍ່ໃຫ້ເລກ id ໄປກົງກັບ tbl_users ໂດຍບັງເອີນ
    if (req.user?.typ === auth_1.EMPLOYEE_TOKEN)
        return null;
    const id = Number(req.user?.sub);
    if (!Number.isInteger(id) || id <= 0)
        return null;
    const user = await userModel_1.default.findByPk(id, { attributes: ["user_uuid", "status", "creates", "updates", "deletes", "password"] });
    return user && Number(user.status) === 1 ? user : null;
};
exports.currentUser = currentUser;
const hasPermission = (user, flag) => !!user && Number(user[flag]) === ALLOWED;
exports.hasPermission = hasPermission;
const LABELS = { creates: "ເພີ່ມ", updates: "ແກ້ໄຂ", deletes: "ລຶບ" };
/**
 * ກວດສິດຂອງຜູ້ໃຊ້ຈາກຖານຂໍ້ມູນທຸກເທື່ອ (ບໍ່ເຊື່ອຄ່າໃນ localStorage ຂອງໜ້າເວັບ) — ໃຊ້ຫຼັງ verifyToken.
 * ບໍ່ມີສິດ = 403; ໃຫ້ຫຼາຍ flag = ມີສິດໃດສິດໜຶ່ງກໍ່ຜ່ານ; ແພັກເກດຂອງບໍລິສັດໝົດອາຍຸ = 402 (ອ່ານໄດ້ຢ່າງດຽວ)
 */
const requirePermission = (...flags) => async (req, res, next) => {
    try {
        const user = await (0, exports.currentUser)(req);
        if (!flags.some((flag) => (0, exports.hasPermission)(user, flag))) {
            res.status(403).json({ message: `ທ່ານບໍ່ມີສິດ${LABELS[flags[0]]}ຂໍ້ມູນ` });
            return;
        }
        // ແພັກເກດໝົດອາຍຸ = ອ່ານໄດ້ຢ່າງດຽວ (ທຸກ route ທີ່ເພີ່ມ / ແກ້ / ລຶບ ຜ່ານບ່ອນນີ້)
        if (await (0, planAccess_1.companyExpired)(req)) {
            res.status(402).json({ code: "PLAN_EXPIRED", message: plans_1.EXPIRED_MESSAGE });
            return;
        }
        next();
    }
    catch (error) {
        console.error("requirePermission", error);
        res.status(500).json({ message: "Error checking permission" });
    }
};
exports.requirePermission = requirePermission;
