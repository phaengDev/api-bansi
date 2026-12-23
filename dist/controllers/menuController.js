"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAllMainMenus = exports.getMainMenus = exports.allowedMenusOf = exports.menuOpenTo = exports.userAdminMenuId = exports.parseMenuAccess = exports.readMenuAccess = exports.menusBlockedForCompany = exports.USER_ADMIN_MENU_PATH = exports.ALWAYS_ON_PATHS = void 0;
const menus_1 = require("../queries/menus");
const session_1 = require("../queries/session");
const tenant_1 = require("../utils/tenant");
const plans_1 = require("../utils/plans");
const branchAccess_1 = require("../middleware/branchAccess");
const branchScope_1 = require("../utils/branchScope");
const branch_1 = __importDefault(require("../models/branch"));
/**
 * ເມນູໜ້າ desktop ບັນຊີ (tbl_main_menu types 2) ແລະ ສິດເຂົ້າເມນູຂອງແຕ່ລະບັນຊີ (tbl_users.menu_access:
 * JSON array ຂອງ _uuid, NULL = ທຸກເມນູ). ບໍ່ສົ່ງ hash ລະຫັດເມນູອອກໄປ — ສົ່ງແຕ່ locked
 */
/** ເມນູທີ່ທຸກບັນຊີໄດ້ສະເໝີ ບໍ່ຢູ່ໃນການຕິກສິດ — ປະຕິທິນ (ວັນທີລາວ ບໍ່ມີຂໍ້ມູນຂອງບໍລິສັດ) */
exports.ALWAYS_ON_PATHS = ["/calendar"];
/**
 * ເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ — ມີໜ້າຜູ້ໃຊ້ລະບົບ, ຖອນອອກຈາກບັນຊີຂອງຕົນເອງບໍ່ໄດ້ (ກັນລັອກຕົວເອງອອກ).
 * ບັນຊີຂອງສາຂາ: ມີແຕ່ໜ້າຜູ້ໃຊ້ລະບົບ ຈຶ່ງໄປກັບປະເພດ ຫົວໜ້າສາຂາ ບໍ່ແມ່ນການຕິກ
 */
exports.USER_ADMIN_MENU_PATH = "/hr";
/** ເມນູຂອງໂມດູນທີ່ບໍລິສັດນີ້ບໍ່ໄດ້ຊື້ (utils/plans) — ບໍ່ມີບໍລິສັດໃນ context = ບໍ່ປິດ */
const menusBlockedForCompany = async () => {
    const companyId = (0, tenant_1.currentCompanyId)();
    return companyId ? (0, plans_1.blockedMenus)(await (0, plans_1.planOf)(companyId)) : new Set();
};
exports.menusBlockedForCompany = menusBlockedForCompany;
/**
 * ເມນູທີ່ເປີດໃຊ້ ແລະ ຢູ່ໃນແພັກເກດຂອງບໍລິສັດ — path ດຽວກັນຫຼາຍແຖວ (seed ເຮັດພ້ອມກັນສອງ process) ເອົາແຖວທຳອິດ
 * (_uuid ນ້ອຍສຸດ) ບໍ່ໃຫ້ desktop ມີໄອຄອນຊ້ຳ ແລະ ຟອມສິດເຂົ້າເມນູ ມີຊ່ອງຊ້ຳ
 */
const activeMenus = async () => {
    const blocked = await (0, exports.menusBlockedForCompany)();
    const seen = new Set();
    return (await (0, menus_1.menuRows)()).filter((menu) => {
        if (Number(menu.status) !== 1 || blocked.has(menu.path) || seen.has(menu.path))
            return false;
        seen.add(menu.path);
        return true;
    });
};
/** ຄ່າໃນຖານຂໍ້ມູນ → ລາຍການ _uuid; NULL / ອ່ານບໍ່ໄດ້ = null (ທຸກເມນູ) */
const readMenuAccess = (value) => {
    if (value === null || value === undefined || value === "")
        return null;
    try {
        const list = typeof value === "string" ? JSON.parse(value) : value;
        return Array.isArray(list) ? list.map(Number).filter((id) => Number.isInteger(id) && id > 0) : null;
    }
    catch {
        return null;
    }
};
exports.readMenuAccess = readMenuAccess;
/**
 * ກວດ menu_access ຈາກຟອມ: null = ທຸກເມນູ; array = ສະເພາະ _uuid ທີ່ເປັນເມນູບັນຊີແທ້ (ອັນອື່ນຖືກຂ້າມ).
 * ຕິກຄົບທຸກເມນູ = ເກັບ NULL (ເມນູທີ່ເພີ່ມພາຍຫຼັງ ກໍ່ເຫັນ). ຄືນຄ່າທີ່ເກັບລົງຖັນ + ລາຍການ id (null = ທຸກເມນູ) ຫຼື error
 */
const parseMenuAccess = async (input) => {
    if (input === null)
        return { value: null, ids: null };
    if (!Array.isArray(input))
        return { error: "ຮູບແບບເມນູບໍ່ຖືກຕ້ອງ" };
    // ສະເພາະເມນູໃນແພັກເກດ ແລະ ບໍ່ນັບເມນູທີ່ໄດ້ສະເໝີ (ປະຕິທິນ) — ຕິກຄົບ = NULL ເພື່ອໃຫ້ເຫັນເມນູຂອງໂມດູນທີ່ຊື້ເພີ່ມພາຍຫຼັງນຳ
    const menus = (await activeMenus()).filter((m) => !exports.ALWAYS_ON_PATHS.includes(m.path));
    const valid = new Set(menus.map((m) => Number(m._uuid)));
    const ids = [...new Set(input.map(Number))].filter((id) => valid.has(id)).sort((a, b) => a - b);
    if (!ids.length)
        return { error: "ກະລຸນາເລືອກຢ່າງໜ້ອຍ 1 ເມນູ" };
    if (ids.length === valid.size)
        return { value: null, ids: null };
    return { value: JSON.stringify(ids), ids };
};
exports.parseMenuAccess = parseMenuAccess;
/** _uuid ຂອງເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ (null = ບໍ່ມີແຖວນີ້) */
const userAdminMenuId = () => (0, menus_1.menuIdOf)(exports.USER_ADMIN_MENU_PATH);
exports.userAdminMenuId = userAdminMenuId;
/**
 * ບັນຊີເປີດເມນູນີ້ໄດ້ບໍ: ຕາມທີ່ຕິກ (menu_access, NULL = ທຸກເມນູ). ບັນຊີຂອງສາຂາ = ສະເພາະເມນູທີ່ແຍກຕາມສາຂາແລ້ວ,
 * ສ່ວນໜ້າຜູ້ໃຊ້ລະບົບ = ຫົວໜ້າສາຂາ. menuId null = ບໍ່ມີແຖວເມນູນັ້ນໃນ DB (ລຸ້ນເກົ່າ) ຈຶ່ງບໍ່ປິດ
 */
const menuOpenTo = (user, path, menuId) => {
    if ((0, branchAccess_1.branchesOf)(user)) {
        if (path === exports.USER_ADMIN_MENU_PATH)
            return (0, branchAccess_1.managesUsers)(user);
        if (!branchAccess_1.BRANCH_MENUS.includes(path))
            return false;
    }
    const allowed = (0, exports.readMenuAccess)(user.menu_access);
    return !allowed || exports.ALWAYS_ON_PATHS.includes(path) || menuId === null || allowed.includes(menuId);
};
exports.menuOpenTo = menuOpenTo;
/**
 * ເມນູທີ່ບັນຊີນີ້ເປີດໄດ້ (tbl_users.menu_access + ແພັກເກດຂອງບໍລິສັດ) — GET /menu/main ແລະ ຜູ້ຊ່ວຍ AI ຂອງເວັບ (ອ່ານຂໍ້ມູນສະເພາະເມນູທີ່ມີສິດ).
 * ບັນຊີຖືກປິດ / ລຶບ (token ຍັງບໍ່ໝົດອາຍຸ) = ບໍ່ມີເມນູ; all = ບໍ່ໄດ້ຈຳກັດ (ທຸກເມນູ ລວມທັງເມນູທີ່ເພີ່ມພາຍຫຼັງ; ບັນຊີຂອງສາຂາ = false ສະເໝີ)
 */
const allowedMenusOf = async (userId) => {
    const [user, active] = await Promise.all([(0, session_1.activeAccount)(userId), activeMenus()]);
    if (!user)
        return { menus: [], all: false, branches: null, userAdmin: false };
    const branches = (0, branchAccess_1.branchesOf)(user);
    return {
        menus: active.filter((menu) => (0, exports.menuOpenTo)(user, menu.path, Number(menu._uuid))),
        all: !branches && !(0, exports.readMenuAccess)(user.menu_access),
        branches,
        userAdmin: (0, branchAccess_1.managesUsers)(user),
    };
};
exports.allowedMenusOf = allowedMenusOf;
/** ຊື່ຂອງສາຂາໃນຂອບເຂດ (ສຳນັກງານໃຫຍ່ກ່ອນ; name ຂອງມັນ = null — ໜ້າເວັບແປເອງ) */
const branchNames = async (ids) => {
    const rows = await branch_1.default.findAll({ where: { _uuid: ids }, attributes: ["_uuid", "name"], order: [["sort", "ASC"], ["_uuid", "ASC"]], raw: true });
    return [
        ...(ids.includes(branchScope_1.HEAD_OFFICE) ? [{ _uuid: branchScope_1.HEAD_OFFICE, name: null }] : []),
        ...rows.map((row) => ({ _uuid: Number(row._uuid), name: row.name })),
    ];
};
/**
 * GET /menu/main — ເມນູທີ່ຜູ້ໃຊ້ຄົນນີ້ເຂົ້າໄດ້ (ຕາມ menu_access) ພ້ອມສະຖານະລັອກ.
 * branches = ສາຂາທີ່ບັນຊີນີ້ຄຸມ ([{ _uuid (0 = ສຳນັກງານໃຫຍ່), name }]) — null = ທຸກສາຂາ.
 * user_admin = ຈັດການບັນຊີຜູ້ໃຊ້ໄດ້ (ຜູ້ດູແລລະບົບ / ຫົວໜ້າສາຂາ).
 * all = true → ໄດ້ທຸກເມນູ (DB ຍັງບໍ່ມີແຖວເມນູ → ໜ້າເວັບໃຊ້ທຸກໜ້າຂອງຕົນເອງ); false + data ວ່າງ = ບໍ່ມີເມນູໃດເລີຍ
 */
const getMainMenus = async (req, res) => {
    try {
        const { menus, all, branches, userAdmin } = await (0, exports.allowedMenusOf)(req.user?.sub);
        res.status(200).json({ data: menus, all, branches: branches && (await branchNames(branches)), user_admin: userAdmin });
    }
    catch (error) {
        console.error("GET MAIN MENUS ERROR:", error);
        res.status(500).json({ error: "Internal server error" });
    }
};
exports.getMainMenus = getMainMenus;
/** GET /menu/all — ທຸກເມນູ (ຟອມຜູ້ໃຊ້ໃຊ້ຕິກສິດເຂົ້າເມນູ); branch_ok = ຕິກໃຫ້ບັນຊີຂອງສາຂາໄດ້. ຫົວໜ້າສາຂາໄດ້ສະເພາະເມນູທີ່ຕົນເອງມີ (ໃຫ້ຕໍ່ໄດ້) */
const getAllMainMenus = async (req, res) => {
    try {
        const { menus, branches } = await (0, exports.allowedMenusOf)(req.user?.sub);
        const rows = (branches ? menus : await activeMenus()).map((menu) => ({ ...menu, branch_ok: branchAccess_1.BRANCH_MENUS.includes(menu.path) && menu.path !== exports.USER_ADMIN_MENU_PATH }));
        res.status(200).json({ data: rows });
    }
    catch (error) {
        console.error("GET ALL MAIN MENUS ERROR:", error);
        res.status(500).json({ error: "Internal server error" });
    }
};
exports.getAllMainMenus = getAllMainMenus;
