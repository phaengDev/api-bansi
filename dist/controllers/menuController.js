"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAllMainMenus = exports.getMainMenus = exports.userAdminMenuId = exports.parseMenuAccess = exports.readMenuAccess = exports.menusBlockedForCompany = exports.USER_ADMIN_MENU_PATH = exports.ALWAYS_ON_PATHS = void 0;
const mainMenuModel_1 = __importDefault(require("../models/mainMenuModel"));
const userModel_1 = __importDefault(require("../models/userModel"));
const tenant_1 = require("../utils/tenant");
const plans_1 = require("../utils/plans");
/**
 * ເມນູໜ້າ desktop ບັນຊີ (tbl_main_menu types 2) ແລະ ສິດເຂົ້າເມນູຂອງແຕ່ລະບັນຊີ (tbl_users.menu_access:
 * JSON array ຂອງ _uuid, NULL = ທຸກເມນູ). ບໍ່ສົ່ງ hash ລະຫັດເມນູອອກໄປ — ສົ່ງແຕ່ locked
 */
/** ເມນູທີ່ທຸກບັນຊີໄດ້ສະເໝີ ບໍ່ຢູ່ໃນການຕິກສິດ — ປະຕິທິນ (ວັນທີລາວ ບໍ່ມີຂໍ້ມູນຂອງບໍລິສັດ) */
exports.ALWAYS_ON_PATHS = ["/calendar"];
/** ເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ — ມີໜ້າຜູ້ໃຊ້ລະບົບ, ຖອນອອກຈາກບັນຊີຂອງຕົນເອງບໍ່ໄດ້ (ກັນລັອກຕົວເອງອອກ) */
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
    const menus = await mainMenuModel_1.default.scope("withPassword").findAll({ where: { status: 1, types: 2 }, order: [["_uuid", "ASC"]] });
    const seen = new Set();
    return menus.filter((menu) => {
        if (blocked.has(menu.path) || seen.has(menu.path))
            return false;
        seen.add(menu.path);
        return true;
    });
};
const present = (menu) => {
    const { password, ...rest } = menu.get({ plain: true });
    return { ...rest, locked: !!password };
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
const userAdminMenuId = async () => {
    const row = await mainMenuModel_1.default.findOne({ where: { types: 2, path: exports.USER_ADMIN_MENU_PATH }, attributes: ["_uuid"], order: [["_uuid", "ASC"]] });
    return row ? Number(row._uuid) : null;
};
exports.userAdminMenuId = userAdminMenuId;
/**
 * GET /menu/main — ເມນູທີ່ຜູ້ໃຊ້ຄົນນີ້ເຂົ້າໄດ້ (ຕາມ menu_access) ພ້ອມສະຖານະລັອກ.
 * all = true → ໄດ້ທຸກເມນູ (DB ຍັງບໍ່ມີແຖວເມນູ → ໜ້າເວັບໃຊ້ທຸກໜ້າຂອງຕົນເອງ); false + data ວ່າງ = ບໍ່ມີເມນູໃດເລີຍ
 */
const getMainMenus = async (req, res) => {
    try {
        const user = await userModel_1.default.findByPk(Number(req.user?.sub), { attributes: ["user_uuid", "menu_access"] });
        const allowed = (0, exports.readMenuAccess)(user?.menu_access);
        const menus = await activeMenus();
        const data = (allowed ? menus.filter((menu) => allowed.includes(Number(menu._uuid)) || exports.ALWAYS_ON_PATHS.includes(menu.path)) : menus).map(present);
        res.status(200).json({ data, all: !allowed });
    }
    catch (error) {
        console.error("GET MAIN MENUS ERROR:", error);
        res.status(500).json({ error: "Internal server error" });
    }
};
exports.getMainMenus = getMainMenus;
/** GET /menu/all — ທຸກເມນູ (ຟອມຜູ້ໃຊ້ໃຊ້ຕິກສິດເຂົ້າເມນູ) */
const getAllMainMenus = async (_req, res) => {
    try {
        const menus = await activeMenus();
        res.status(200).json({ data: menus.map(present) });
    }
    catch (error) {
        console.error("GET ALL MAIN MENUS ERROR:", error);
        res.status(500).json({ error: "Internal server error" });
    }
};
exports.getAllMainMenus = getAllMainMenus;
