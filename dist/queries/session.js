"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.accountOfEmployee = exports.activeAccount = void 0;
const userModel_1 = __importDefault(require("../models/userModel"));
const remember_1 = require("./remember");
/**
 * ບັນຊີຜູ້ໃຊ້ທີ່ login — ທຸກ request ຕ້ອງກວດ (ຍັງເປີດໃຊ້ບໍ, ສິດ, ເມນູ, ພະນັກງານທີ່ຜູກ). ບໍ່ມີລະຫັດຜ່ານ: ບ່ອນທີ່ກວດລະຫັດ ອ່ານສົດເອງ
 */
const FIELDS = [
    "user_uuid", "user_name", "type_user", "status", "creates", "updates", "deletes", "employee_id", "menu_access", "branch_scope",
    "approve_leave", "approve_correction", "approve_advance", "approve_movement", "approve_asset", "approve_overtime", "approve_budget", "crm_director",
];
const ACTIVE = 1;
const accountBy = (column) => (0, remember_1.remember)([userModel_1.default], (id) => userModel_1.default.findOne({ where: { [column]: id, status: ACTIVE }, attributes: [...FIELDS], raw: true }));
const byUser = accountBy("user_uuid");
const byEmployee = accountBy("employee_id");
const find = (load) => async (id) => {
    const key = Number(id);
    return Number.isInteger(key) && key > 0 ? load(key) : null;
};
/** ບັນຊີຜູ້ໃຊ້ທີ່ຍັງເປີດໃຊ້ງານ — ບໍ່ພົບ / ຖືກປິດ = null */
exports.activeAccount = find(byUser);
/** ບັນຊີຜູ້ໃຊ້ທີ່ເປີດໃຊ້ຢູ່ ທີ່ຜູກກັບພະນັກງານຄົນນີ້ — ບໍ່ມີ = null */
exports.accountOfEmployee = find(byEmployee);
