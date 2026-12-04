"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.menuIdOf = exports.menuRows = void 0;
const mainMenuModel_1 = __importDefault(require("../models/mainMenuModel"));
const remember_1 = require("./remember");
/** ເມນູ desktop (tbl_main_menu types 2) — ບໍ່ມີ hash ລະຫັດ ມີແຕ່ locked */
const FIELDS = ["_uuid", "name_la", "name_en", "name_cn", "icons", "path", "status"];
/** ທຸກເມນູຂອງບໍລິສັດ ລຽງຕາມ _uuid (ລວມທີ່ປິດ — ຜູ້ໃຊ້ກັ່ນ status ເອງ) */
exports.menuRows = (0, remember_1.remember)([mainMenuModel_1.default], async () => {
    const rows = await mainMenuModel_1.default.scope("withPassword").findAll({
        where: { types: 2 }, attributes: [...FIELDS, "password"], order: [["_uuid", "ASC"]], raw: true,
    });
    return rows.map(({ password, ...menu }) => ({ ...menu, locked: !!password }));
});
/** _uuid ຂອງເມນູ path ນີ້ — ບໍ່ມີແຖວ (ລຸ້ນເກົ່າ) = null */
const menuIdOf = async (path) => {
    const menu = (await (0, exports.menuRows)()).find((m) => m.path === path);
    return menu ? Number(menu._uuid) : null;
};
exports.menuIdOf = menuIdOf;
