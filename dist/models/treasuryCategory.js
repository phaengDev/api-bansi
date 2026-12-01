"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const typeAcount_1 = __importDefault(require("./typeAcount"));
/**
 * ປະເພດບັນຊີເງິນຄັງຕາມຜັງບັນຊີທາງການ (ເຊັ່ນ 1021 ເງິນຝາກທະນາຄານເປັນເງິນກີບ, 1022 ເງິນຝາກທະນາຄານເປັນເງິນຕາຕ່າງປະເທດ) —
 * ບໍ່ຜູກສະກຸນເງິນ. ໂຄງສ້າງ 4 ຊັ້ນ:
 *   ໝວດ (tbl_type_account 102) → ປະເພດ (ຕາຕະລາງນີ້ 1022) → ສະກຸນເງິນ (tbl_type_treasury 10221 USD, 10222 THB)
 *   → ບັນຊີແທ້ (tbl_treasury_account 102211 BCEL USD, 102212 LDB USD)
 * ລະຫັດ = ລະຫັດຊັ້ນເທິງ + ເລກລຳດັບ, ອອກໃຫ້ເອງຕອນສ້າງ ແລະ ປ່ຽນບໍ່ໄດ້
 */
class TreasuryCategory extends sequelize_1.Model {
}
TreasuryCategory.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    typeId: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    category_code: { type: sequelize_1.DataTypes.STRING(20), allowNull: false },
    category_name: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    description: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    status: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "TreasuryCategory", tableName: "tbl_treasury_category", timestamps: true });
TreasuryCategory.belongsTo(typeAcount_1.default, { foreignKey: "typeId", as: "types", constraints: false });
(0, tenant_1.companyScoped)(TreasuryCategory);
(0, autoSync_1.autoSync)(TreasuryCategory);
exports.default = TreasuryCategory;
