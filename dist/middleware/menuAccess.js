"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireUserAdmin = exports.requireMenu = exports.isUserAdmin = exports.hasMenu = void 0;
const menuController_1 = require("../controllers/menuController");
const menus_1 = require("../queries/menus");
const session_1 = require("../queries/session");
const auth_1 = require("./auth");
const branchAccess_1 = require("./branchAccess");
/**
 * ຜູ້ໃຊ້ລະບົບຄົນນີ້ມີສິດເຂົ້າເມນູ `path` ບໍ (menuOpenTo). token ພະນັກງານ / ບັນຊີປິດ / ເມນູຂອງໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີ
 */
const hasMenu = async (req, path) => {
    if (req.user?.typ === auth_1.EMPLOYEE_TOKEN)
        return false;
    // ໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີໃຜມີສິດ (ເຊັ່ນ ບໍ່ມີເງິນເດືອນ → ບໍ່ເຫັນເງິນເດືອນ)
    if ((await (0, menuController_1.menusBlockedForCompany)()).has(path))
        return false;
    const user = await (0, session_1.activeAccount)(req.user?.sub);
    return !!user && (0, menuController_1.menuOpenTo)(user, path, await (0, menus_1.menuIdOf)(path));
};
exports.hasMenu = hasMenu;
/** ຈັດການບັນຊີຜູ້ໃຊ້ໄດ້ບໍ: ປະເພດຜູ້ໃຊ້ (managesUsers) ແລະ ມີເມນູທີ່ມີໜ້າຜູ້ໃຊ້ລະບົບ */
const isUserAdmin = async (req) => (0, branchAccess_1.managesUsers)(await (0, session_1.activeAccount)(req.user?.sub)) && (0, exports.hasMenu)(req, menuController_1.USER_ADMIN_MENU_PATH);
exports.isUserAdmin = isUserAdmin;
const guard = (allowed, message) => async (req, res, next) => {
    try {
        if (!(await allowed(req))) {
            res.status(403).json({ message });
            return;
        }
        next();
    }
    catch (error) {
        console.error("menuAccess", error);
        res.status(500).json({ message: "Error checking menu access" });
    }
};
/** route ທີ່ໃຊ້ໄດ້ສະເພາະຜູ້ມີສິດເມນູ `path` — ບໍ່ມີ = 403 `message` */
const requireMenu = (path, message) => guard((req) => (0, exports.hasMenu)(req, path), message);
exports.requireMenu = requireMenu;
/** route ທີ່ໃຊ້ໄດ້ສະເພາະຜູ້ທີ່ຈັດການບັນຊີຜູ້ໃຊ້ໄດ້ */
exports.requireUserAdmin = guard(exports.isUserAdmin, "ສະເພາະຜູ້ດູແລລະບົບ ຫຼື ຫົວໜ້າສາຂາ ຈຶ່ງຈັດການຜູ້ໃຊ້ໄດ້");
