"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MOVEMENT_APPLIED = exports.MOVEMENT_CANCELLED = exports.MOVEMENT_REJECTED = exports.MOVEMENT_APPROVED = exports.MOVEMENT_PENDING = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
const employee_1 = __importDefault(require("./employee"));
/**
 * ການເຄື່ອນໄຫວພະນັກງານ (ເລື່ອນ / ຫຼຸດຕຳແໜ່ງ, ຍ້າຍ, ປັບເງິນເດືອນ, ຜ່ານທົດລອງວຽກ, ຕໍ່ສັນຍາ …) — ຕ້ອງມີຜູ້ອະນຸມັດ
 * (tbl_users.approve_movement): status 1 ລໍຖ້າອະນຸມັດ → 2 ອະນຸມັດແລ້ວ ລໍວັນມີຜົນ → 5 ມີຜົນແລ້ວ (ຂໍ້ມູນພະນັກງານປ່ຽນແລ້ວ);
 * 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ. fields = ຊ່ອງທີ່ປ່ຽນ ("position,salary"); from_* = ຄ່າເດີມຕອນສະເໜີ, to_* = ຄ່າໃໝ່.
 * ເງິນເດືອນຂອງເດືອນທີ່ມີການປ່ຽນ ແບ່ງຄິດຕາມມື້ (ກ່ອນວັນມີຜົນ = ຄ່າເກົ່າ) — controllers/hr/payTerms.ts
 */
exports.MOVEMENT_PENDING = 1;
exports.MOVEMENT_APPROVED = 2;
exports.MOVEMENT_REJECTED = 3;
exports.MOVEMENT_CANCELLED = 4;
exports.MOVEMENT_APPLIED = 5;
class EmployeeMovement extends sequelize_1.Model {
}
const ref = () => ({ type: sequelize_1.DataTypes.INTEGER, allowNull: true });
const money = () => ({ type: sequelize_1.DataTypes.DECIMAL(16, 2), allowNull: true });
EmployeeMovement.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    /** 1 ເລື່ອນຕຳແໜ່ງ, 2 ຫຼຸດຕຳແໜ່ງ, 3 ຍ້າຍ, 4 ປັບເງິນເດືອນ, 5 ຜ່ານທົດລອງວຽກ, 6 ຕໍ່ສັນຍາ, 7 ອື່ນໆ */
    kind: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 7 },
    effective_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    fields: { type: sequelize_1.DataTypes.STRING(120), allowNull: false, defaultValue: "" },
    from_department_id: ref(),
    to_department_id: ref(),
    from_position_id: ref(),
    to_position_id: ref(),
    from_branch_id: ref(),
    to_branch_id: ref(),
    from_salary: money(),
    to_salary: money(),
    from_employee_type_id: ref(),
    to_employee_type_id: ref(),
    from_contract_end: sequelize_1.DataTypes.DATEONLY,
    to_contract_end: sequelize_1.DataTypes.DATEONLY,
    /** ສະກຸນເງິນເດືອນ (null = ຕາມບໍລິສັດ) — ມີຜົນມື້ທຳອິດຂອງຮອບເງິນເດືອນ, ປ່ຽນພ້ອມເງິນເດືອນ */
    from_currency_id: ref(),
    to_currency_id: ref(),
    /** ເລກທີຂໍ້ຕົກລົງ / ໃບແຕ່ງຕັ້ງ */
    decision_no: sequelize_1.DataTypes.STRING(60),
    reason: sequelize_1.DataTypes.STRING(500),
    /** ໄຟລ໌ຂໍ້ຕົກລົງ (ເກັບນອກ uploads — ດາວໂຫຼດຜ່ານ API) */
    file_name: sequelize_1.DataTypes.STRING(255),
    original_name: sequelize_1.DataTypes.STRING(255),
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.MOVEMENT_PENDING },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    reviewedbyid: sequelize_1.DataTypes.INTEGER,
    reviewedAt: sequelize_1.DataTypes.DATE,
    review_note: sequelize_1.DataTypes.STRING(255),
    appliedAt: sequelize_1.DataTypes.DATE,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "EmployeeMovement", tableName: "tbl_employee_movement", timestamps: true });
EmployeeMovement.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
(0, tenant_1.companyScoped)(EmployeeMovement);
(0, branchScope_1.branchScoped)(EmployeeMovement);
(0, autoSync_1.autoSync)(EmployeeMovement);
exports.default = EmployeeMovement;
