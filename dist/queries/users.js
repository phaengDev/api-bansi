"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.userNames = void 0;
const userModel_1 = __importDefault(require("../models/userModel"));
const group_1 = require("./group");
/**
 * ຊື່ຜູ້ໃຊ້ຂອງຫຼາຍ id ໃນ query ດຽວ (ສະເພາະ id ທີ່ມີ — ບໍ່ມີ = ບໍ່ query) — ຄືນຟັງຊັນ id → ຊື່ ຫຼື null.
 * ໃຊ້ແທນການ findByPk ທີລະແຖວ: ຜູ້ຈ່າຍ, ຜູ້ບັນທຶກ, ຜູ້ຢືນຢັນ …
 */
const userNames = async (...ids) => {
    const userOf = await (0, group_1.rowsById)(userModel_1.default, ids.flat(), ["user_name"], { key: "user_uuid" });
    return (id) => userOf(id)?.user_name ?? null;
};
exports.userNames = userNames;
