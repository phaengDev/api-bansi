"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.taxPaidLater = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const tenant_1 = require("../../utils/tenant");
/**
 * ການນຳສົ່ງທີ່ຈ່າຍຫຼັງວັນທີ end ສຳລັບງວດທີ່ສິ້ນສຸດກ່ອນ/ໃນວັນທີ end (ປະເພດອາກອນ → ຍອດ) — ຍອດຂອງສະໝຸດບັນຊີຮອດ end ຍັງບໍ່ລວມ
 * (ລົງວັນທີຈ່າຍ) ຈຶ່ງຕ້ອງຫັກອອກ ບໍ່ດັ່ງນັ້ນງວດດຽວກັນຈະຈ່າຍຊ້ຳໄດ້ (ເຊັ່ນ ອາກອນເດືອນ 10 ຈ່າຍວັນທີ 12/11)
 */
const taxPaidLater = async (end, t) => {
    const rows = await database_1.default.query(`SELECT tax_kind, SUM(amount) AS amount, SUM(vat_output) AS vat_output, SUM(vat_input) AS vat_input FROM tbl_tax_payment
     WHERE status = 1 AND period_end <= :end AND pay_date > :end AND ${(0, tenant_1.companySql)()} GROUP BY tax_kind`, { type: sequelize_1.QueryTypes.SELECT, replacements: { end }, transaction: t });
    return new Map(rows.map((r) => [
        Number(r.tax_kind), { amount: Number(r.amount) || 0, output: Number(r.vat_output) || 0, input: Number(r.vat_input) || 0 },
    ]));
};
exports.taxPaidLater = taxPaidLater;
