"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireMenu = exports.hasMenu = void 0;
const menuController_1 = require("../controllers/menuController");
const menus_1 = require("../queries/menus");
const session_1 = require("../queries/session");
const auth_1 = require("./auth");
const branchAccess_1 = require("./branchAccess");
/**
 * ຜູ້ໃຊ້ລະບົບຄົນນີ້ມີສິດເຂົ້າເມນູ `path` ບໍ (tbl_users.menu_access; NULL = ທຸກເມນູໃນແພັກເກດ). token ພະນັກງານ / ບັນຊີປິດ /
 * ເມນູຂອງໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີ.
 * ບໍ່ມີແຖວເມນູນັ້ນໃນ DB (ລຸ້ນເກົ່າ) = ຈຳກັດຕາມເມນູບໍ່ໄດ້ ຈຶ່ງບໍ່ປິດ
 */
const hasMenu = async (req, path) => {
    if (req.user?.typ === auth_1.EMPLOYEE_TOKEN)
        return false;
    // ໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີໃຜມີສິດ (ເຊັ່ນ ບໍ່ມີເງິນເດືອນ → ບໍ່ເຫັນເງິນເດືອນ)
    if ((await (0, menuController_1.menusBlockedForCompany)()).has(path))
        return false;
    const user = await (0, session_1.activeAccount)(req.user?.sub);
    if (!user)
        return false;
    // ຫົວໜ້າສາຂາ: ສະເພາະເມນູທີ່ແຍກຕາມສາຂາແລ້ວ
    if ((0, branchAccess_1.branchesOf)(user) && !branchAccess_1.BRANCH_MENUS.includes(path))
        return false;
    const allowed = (0, menuController_1.readMenuAccess)(user.menu_access);
    if (!allowed || menuController_1.ALWAYS_ON_PATHS.includes(path))
        return true;
    const menuId = await (0, menus_1.menuIdOf)(path);
    return menuId === null || allowed.includes(menuId);
};
exports.hasMenu = hasMenu;
/** route ທີ່ໃຊ້ໄດ້ສະເພາະຜູ້ມີສິດເມນູ `path` — ບໍ່ມີ = 403 `message` */
const requireMenu = (path, message) => async (req, res, next) => {
    try {
        if (!(await (0, exports.hasMenu)(req, path))) {
            res.status(403).json({ message });
            return;
        }
        next();
    }
    catch (error) {
        console.error("requireMenu", error);
        res.status(500).json({ message: "Error checking menu access" });
    }
};
exports.requireMenu = requireMenu;
