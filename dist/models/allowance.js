"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmployeeAllowance = exports.PositionAllowance = exports.AllowanceType = exports.ALLOWANCE_PER_DAY = exports.ALLOWANCE_MONTHLY = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
/**
 * ເງິນອຸດໜູນ — ປະເພດ, ຈຳນວນຕາມຕຳແໜ່ງ ແລະ ຈຳນວນລາຍຄົນ (ໃບເງິນເດືອນຄິດໃຫ້ເອງ — controllers/hr/payTerms.ts):
 * - tbl_allowance_type: basis 1 = ລາຍເດືອນ (ແບ່ງຕາມມື້ເຮັດວຽກທີ່ເປັນພະນັກງານ), 2 = ຕໍ່ມື້ທີ່ມາວຽກ;
 *   taxable 1 = ຄິດອາກອນລາຍໄດ້, in_sso 1 = ນັບເຂົ້າຖານ ປກສ; status 0 = ປິດ (ບໍ່ຈ່າຍອີກ)
 * - tbl_position_allowance: ຈຳນວນຂອງແຕ່ລະປະເພດຕາມຕຳແໜ່ງ — ເລື່ອນຕຳແໜ່ງ = ໄດ້ຈຳນວນຂອງຕຳແໜ່ງໃໝ່ເອງ
 * - tbl_employee_allowance: ຈຳນວນລາຍຄົນມີວັນເລີ່ມ–ສິ້ນສຸດ (end_date null = ຍັງໃຊ້ຢູ່) — ທັບຈຳນວນຂອງຕຳແໜ່ງ
 *   ສຳລັບປະເພດນັ້ນ (0 = ບໍ່ໄດ້ຮັບ); ປ່ຽນຈຳນວນ = ປິດແຖວເກົ່າ ແລ້ວເປີດແຖວໃໝ່ຕັ້ງແຕ່ວັນມີຜົນ
 */
exports.ALLOWANCE_MONTHLY = 1;
exports.ALLOWANCE_PER_DAY = 2;
class AllowanceType extends sequelize_1.Model {
}
exports.AllowanceType = AllowanceType;
AllowanceType.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    basis: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.ALLOWANCE_MONTHLY },
    taxable: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    in_sso: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "AllowanceType", tableName: "tbl_allowance_type", timestamps: true });
class PositionAllowance extends sequelize_1.Model {
}
exports.PositionAllowance = PositionAllowance;
PositionAllowance.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    position_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    type_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    amount: { type: sequelize_1.DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "PositionAllowance", tableName: "tbl_position_allowance", timestamps: true });
class EmployeeAllowance extends sequelize_1.Model {
}
exports.EmployeeAllowance = EmployeeAllowance;
EmployeeAllowance.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    type_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    amount: { type: sequelize_1.DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    currency_id: sequelize_1.DataTypes.INTEGER,
    start_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    end_date: sequelize_1.DataTypes.DATEONLY,
    note: sequelize_1.DataTypes.STRING(255),
    createdbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "EmployeeAllowance", tableName: "tbl_employee_allowance", timestamps: true });
PositionAllowance.belongsTo(AllowanceType, { foreignKey: "type_id", as: "type", constraints: false });
EmployeeAllowance.belongsTo(AllowanceType, { foreignKey: "type_id", as: "type", constraints: false });
(0, tenant_1.companyScoped)(AllowanceType);
(0, tenant_1.companyScoped)(PositionAllowance);
(0, tenant_1.companyScoped)(EmployeeAllowance);
(0, autoSync_1.autoSync)(AllowanceType);
(0, autoSync_1.autoSync)(PositionAllowance);
(0, autoSync_1.autoSync)(EmployeeAllowance);
