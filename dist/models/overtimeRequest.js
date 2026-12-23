"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ShiftSwap = exports.OvertimeRequest = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
const employee_1 = __importDefault(require("./employee"));
/**
 * ຄຳຂໍ OT ຈາກ app ພະນັກງານ — ຂໍລ່ວງໜ້າ (timing 1: ເວລາທີ່ຈະເຮັດ) ຫຼື ແຈ້ງຫຼັງເຮັດ (timing 2).
 * ຂັ້ນຕອນ: ຫົວໜ້າທີມ (lead_*, ຄືກັບລາພັກ) → ຜູ້ມີສິດ approve_overtime / HR ໃນເວັບ (reviewed*).
 * ອະນຸມັດສຸດທ້າຍ = ສ້າງແຖວ tbl_overtime (overtime_id) ຈ່າຍຕາມອັດຕາ → ເງິນເດືອນຮ່າງຄິດໃໝ່.
 * status: 1 ລໍຖ້າ, 2 ອະນຸມັດ, 3 ບໍ່ອະນຸມັດ, 4 ພະນັກງານຍົກເລີກ. kind = ປະເພດ OT ທີ່ລະບົບຄິດຕອນຂໍ (HR ປ່ຽນໄດ້ຕອນອະນຸມັດ)
 */
class OvertimeRequest extends sequelize_1.Model {
}
exports.OvertimeRequest = OvertimeRequest;
OvertimeRequest.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    work_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    start_time: { type: sequelize_1.DataTypes.STRING(5), allowNull: false },
    end_time: { type: sequelize_1.DataTypes.STRING(5), allowNull: false },
    hours: { type: sequelize_1.DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    kind: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    timing: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    reason: { type: sequelize_1.DataTypes.STRING(500), allowNull: false, defaultValue: "" },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    lead_id: sequelize_1.DataTypes.INTEGER,
    lead_status: sequelize_1.DataTypes.TINYINT,
    lead_note: sequelize_1.DataTypes.STRING(255),
    lead_at: sequelize_1.DataTypes.DATE,
    reviewedbyid: sequelize_1.DataTypes.INTEGER,
    reviewedAt: sequelize_1.DataTypes.DATE,
    review_note: sequelize_1.DataTypes.STRING(255),
    overtime_id: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "OvertimeRequest", tableName: "tbl_overtime_request", timestamps: true });
OvertimeRequest.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
OvertimeRequest.belongsTo(employee_1.default, { foreignKey: "lead_id", as: "lead", constraints: false });
(0, tenant_1.companyScoped)(OvertimeRequest);
(0, branchScope_1.branchScoped)(OvertimeRequest);
(0, autoSync_1.autoSync)(OvertimeRequest);
/**
 * ຄຳຂໍແລກກະກັບເພື່ອນ ມື້ດຽວກັນ (ສະເພາະບໍລິສັດທີ່ເປີດໃຊ້ກະ) — ຜູ້ຂໍ (employee_id) ແລະ ເພື່ອນ (partner_id) ເອົາກະຂອງກັນ ແລະ ກັນ
 * ໃນວັນທີ work_date; ກະ null = ມື້ພັກ (ເພື່ອນພັກ = ເພື່ອນມາເຮັດກະຂອງຜູ້ຂໍ, ຜູ້ຂໍໄດ້ພັກ).
 * my_shift_id / partner_shift_id = ກະຂອງແຕ່ລະຄົນຕອນຂໍ — ຕາຕະລາງປ່ຽນກ່ອນອະນຸມັດ = ອະນຸມັດບໍ່ໄດ້.
 * ຂັ້ນຕອນ: ເພື່ອນຕອບຮັບ (partner_status 1 ລໍ / 2 ຮັບ / 3 ບໍ່ຮັບ) → ຫົວໜ້າທີມຂອງຜູ້ຂໍ (lead_*) → ຜູ້ມີສິດ approve_overtime / HR.
 * ອະນຸມັດສຸດທ້າຍ = ຂຽນຕາຕະລາງກະ (tbl_shift_roster) ຂອງທັງສອງຄົນ. status ຄືກັບ OvertimeRequest
 */
class ShiftSwap extends sequelize_1.Model {
}
exports.ShiftSwap = ShiftSwap;
ShiftSwap.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    partner_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    work_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    my_shift_id: sequelize_1.DataTypes.INTEGER,
    partner_shift_id: sequelize_1.DataTypes.INTEGER,
    reason: { type: sequelize_1.DataTypes.STRING(500), allowNull: false, defaultValue: "" },
    partner_status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    partner_note: sequelize_1.DataTypes.STRING(255),
    partner_at: sequelize_1.DataTypes.DATE,
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    lead_id: sequelize_1.DataTypes.INTEGER,
    lead_status: sequelize_1.DataTypes.TINYINT,
    lead_note: sequelize_1.DataTypes.STRING(255),
    lead_at: sequelize_1.DataTypes.DATE,
    reviewedbyid: sequelize_1.DataTypes.INTEGER,
    reviewedAt: sequelize_1.DataTypes.DATE,
    review_note: sequelize_1.DataTypes.STRING(255),
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "ShiftSwap", tableName: "tbl_shift_swap", timestamps: true });
ShiftSwap.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
ShiftSwap.belongsTo(employee_1.default, { foreignKey: "partner_id", as: "partner", constraints: false });
ShiftSwap.belongsTo(employee_1.default, { foreignKey: "lead_id", as: "lead", constraints: false });
(0, tenant_1.companyScoped)(ShiftSwap);
(0, branchScope_1.branchScoped)(ShiftSwap);
(0, autoSync_1.autoSync)(ShiftSwap);
