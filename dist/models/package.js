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
 * ແພັກເກດທີ່ຂາຍ (ຕາຕະລາງກາງ — ບໍ່ມີ company_id): ໂມດູນທີ່ໄດ້ (modules = JSON array ຂອງລະຫັດໃນ utils/plans MODULES),
 * ຈຳນວນບັນຊີຜູ້ໃຊ້ / ພະນັກງານທີ່ເຮັດວຽກຢູ່ ສູງສຸດ (null = ບໍ່ຈຳກັດ) ແລະ ລາຄາ ລາຍເດືອນ / ລາຍປີ / ຊື້ຂາດ ເປັນ currency (null = ຍັງບໍ່ໄດ້ຕັ້ງ).
 * ບໍລິສັດຖືແພັກເກດຢູ່ tbl_company.package_id; status 0 = ເຊົາຂາຍ (ບໍລິສັດທີ່ຖືຢູ່ແລ້ວ ຍັງໃຊ້ໄດ້ຕາມເດີມ)
 */
class Package extends sequelize_1.Model {
}
Package.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: { type: sequelize_1.DataTypes.STRING(30), allowNull: false, unique: true },
    name_la: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    name_en: sequelize_1.DataTypes.STRING(100),
    description: sequelize_1.DataTypes.TEXT,
    modules: { type: sequelize_1.DataTypes.TEXT, comment: "JSON array ຂອງລະຫັດໂມດູນ" },
    max_users: { type: sequelize_1.DataTypes.INTEGER, comment: "null = ບໍ່ຈຳກັດ" },
    max_employees: { type: sequelize_1.DataTypes.INTEGER, comment: "null = ບໍ່ຈຳກັດ" },
    currency: { type: sequelize_1.DataTypes.STRING(3), allowNull: false, defaultValue: currency_1.DEFAULT_CURRENCY, comment: "ສະກຸນຂອງ price_* (LAK | THB | USD | CNY)" },
    price_month: { type: sequelize_1.DataTypes.DECIMAL(15, 2), comment: "ຕໍ່ເດືອນ — null = ຍັງບໍ່ໄດ້ຕັ້ງ" },
    price_year: { type: sequelize_1.DataTypes.DECIMAL(15, 2), comment: "ຕໍ່ປີ — null = ຍັງບໍ່ໄດ້ຕັ້ງ" },
    price_once: { type: sequelize_1.DataTypes.DECIMAL(15, 2), comment: "ຊື້ຂາດ (ບໍ່ມີວັນໝົດອາຍຸ) — null = ບໍ່ຂາຍແບບຊື້ຂາດ / ຍັງບໍ່ໄດ້ຕັ້ງ" },
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "Package", tableName: "tbl_package", timestamps: false });
(0, autoSync_1.autoSync)(Package);
exports.default = Package;
