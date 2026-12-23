"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
/**
 * ຕາຕະລາງໝູນກະ — 1 ແຖວ ຕໍ່ ພະນັກງານ ຕໍ່ ວັນ (UNIQUE employee_id + work_date), ທັບກະປະຈຳຂອງພະນັກງານສະເພາະມື້ນັ້ນ:
 * shift_id = ກະຂອງມື້ນັ້ນ (ເຮັດວຽກ ເຖິງຈະກົງວັນພັກປະຈຳອາທິດ), null = ມື້ພັກ. ບໍ່ມີແຖວ = ຕາມກະປະຈຳ / ເວລາປົກກະຕິ.
 * ວັນພັກທົ່ວບໍລິສັດ (tbl_holiday) ຍັງເປັນວັນພັກສະເໝີ (ມາວຽກ = ມາເຮັດວຽກວັນພັກ ຄືເກົ່າ)
 */
class ShiftRoster extends sequelize_1.Model {
}
ShiftRoster.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    work_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    shift_id: sequelize_1.DataTypes.INTEGER,
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.default,
    modelName: "ShiftRoster",
    tableName: "tbl_shift_roster",
    timestamps: true,
});
(0, tenant_1.companyScoped)(ShiftRoster);
(0, branchScope_1.branchScoped)(ShiftRoster);
(0, autoSync_1.autoSync)(ShiftRoster);
exports.default = ShiftRoster;
