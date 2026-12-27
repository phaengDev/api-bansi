"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const currency_1 = require("../utils/currency");
/**
 * ການຈ່າຍເງິນຂອງບໍລິສັດທີ່ຊື້ລະບົບ (ຕາຕະລາງກາງ — ເຈົ້າຂອງລະບົບບັນທຶກໃນ Ensure Line Office, ບໍລິສັດເບິ່ງບໍ່ໄດ້).
 * ບັນທຶກ 1 ຄັ້ງ = ຕໍ່ອາຍຸ: ລາຍເດືອນ / ລາຍປີ → plan_expires_at ເລື່ອນໄປ periods ເດືອນ / ປີ; ຊື້ຂາດ → ບໍ່ມີວັນໝົດອາຍຸ.
 * prev_* = ຄ່າຂອງບໍລິສັດກ່ອນບັນທຶກ — ຍົກເລີກການຈ່າຍຄັ້ງຫຼ້າສຸດ = ຄືນຄ່າເຫຼົ່ານີ້
 */
class PlatformPayment extends sequelize_1.Model {
}
PlatformPayment.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    company_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, comment: "tbl_company._uuid" },
    package_id: { type: sequelize_1.DataTypes.INTEGER, comment: "ແພັກເກດຕອນຈ່າຍ (null = ທຸກໂມດູນ)" },
    billing_cycle: { type: sequelize_1.DataTypes.STRING(10), allowNull: false, comment: "month | year | once" },
    periods: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1, comment: "ຈຳນວນເດືອນ / ປີ ທີ່ຈ່າຍ (once = 1)" },
    amount: { type: sequelize_1.DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, comment: "ຕາມ currency" },
    currency: { type: sequelize_1.DataTypes.STRING(3), allowNull: false, defaultValue: currency_1.DEFAULT_CURRENCY, comment: "ສະກຸນທີ່ຮັບແທ້ (LAK | THB | USD | CNY)" },
    paid_at: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    method: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "transfer", comment: "cash | transfer" },
    note: sequelize_1.DataTypes.STRING(255),
    period_from: { type: sequelize_1.DataTypes.DATEONLY, comment: "ເລີ່ມນັບງວດນີ້" },
    period_to: { type: sequelize_1.DataTypes.DATEONLY, comment: "ໃຊ້ໄດ້ຮອດ (null = ຊື້ຂາດ)" },
    prev_expires_at: sequelize_1.DataTypes.DATEONLY,
    prev_trial: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    prev_cycle: sequelize_1.DataTypes.STRING(10),
    prev_price: { type: sequelize_1.DataTypes.DECIMAL(15, 2), comment: "billing_price ກ່ອນບັນທຶກ" },
    prev_currency: { type: sequelize_1.DataTypes.STRING(3), comment: "billing_currency ກ່ອນບັນທຶກ" },
    created_by: { type: sequelize_1.DataTypes.INTEGER, comment: "tbl_platform_admin._uuid" },
    createdAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "PlatformPayment", tableName: "tbl_platform_payment", timestamps: false });
(0, autoSync_1.autoSync)(PlatformPayment);
exports.default = PlatformPayment;
