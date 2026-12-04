"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.userNames = void 0;
const userModel_1 = __importDefault(require("../models/userModel"));
/**
 * ຊື່ຜູ້ໃຊ້ຂອງຫຼາຍ id ໃນ query ດຽວ (ສະເພາະ id ທີ່ມີ — ບໍ່ມີ = ບໍ່ query) — ຄືນຟັງຊັນ id → ຊື່ ຫຼື null.
 * ໃຊ້ແທນການ findByPk ທີລະແຖວ: ຜູ້ຈ່າຍ, ຜູ້ບັນທຶກ, ຜູ້ຢືນຢັນ …
 */
const userNames = async (...ids) => {
    const wanted = [...new Set(ids.flat().map(Number).filter(Boolean))];
    const rows = wanted.length
        ? (await userModel_1.default.findAll({ where: { user_uuid: wanted }, attributes: ["user_uuid", "user_name"], raw: true }))
        : [];
    const names = new Map(rows.map((u) => [Number(u.user_uuid), u.user_name]));
    return (id) => names.get(Number(id)) ?? null;
};
exports.userNames = userNames;
