import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";
import Employee from "./employee";

/**
 * ຄຳຂໍ OT ຈາກ app ພະນັກງານ — ຂໍລ່ວງໜ້າ (timing 1: ເວລາທີ່ຈະເຮັດ) ຫຼື ແຈ້ງຫຼັງເຮັດ (timing 2).
 * ຂັ້ນຕອນ: ຫົວໜ້າທີມ (lead_*, ຄືກັບລາພັກ) → ຜູ້ມີສິດ approve_overtime / HR ໃນເວັບ (reviewed*).
 * ອະນຸມັດສຸດທ້າຍ = ສ້າງແຖວ tbl_overtime (overtime_id) ຈ່າຍຕາມອັດຕາ → ເງິນເດືອນຮ່າງຄິດໃໝ່.
 * status: 1 ລໍຖ້າ, 2 ອະນຸມັດ, 3 ບໍ່ອະນຸມັດ, 4 ພະນັກງານຍົກເລີກ. kind = ປະເພດ OT ທີ່ລະບົບຄິດຕອນຂໍ (HR ປ່ຽນໄດ້ຕອນອະນຸມັດ)
 */
export class OvertimeRequest extends Model {
  declare _uuid: number;
  declare employee_id: number;
  declare work_date: string;
  declare start_time: string;
  declare end_time: string;
  declare hours: string | number;
  declare kind: number;
  declare timing: number;
  declare reason: string;
  declare status: number;
  declare lead_id: number | null;
  declare lead_status: number | null;
  declare lead_note: string | null;
  declare lead_at: Date | null;
  declare reviewedbyid: number | null;
  declare reviewedAt: Date | null;
  declare review_note: string | null;
  declare overtime_id: number | null;
  declare createdAt: Date;
  declare updatedAt: Date;
  declare employee?: Employee;
  declare lead?: Employee | null;
}

OvertimeRequest.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    work_date: { type: DataTypes.DATEONLY, allowNull: false },
    start_time: { type: DataTypes.STRING(5), allowNull: false },
    end_time: { type: DataTypes.STRING(5), allowNull: false },
    hours: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    kind: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    timing: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    reason: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "" },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    lead_id: DataTypes.INTEGER,
    lead_status: DataTypes.TINYINT,
    lead_note: DataTypes.STRING(255),
    lead_at: DataTypes.DATE,
    reviewedbyid: DataTypes.INTEGER,
    reviewedAt: DataTypes.DATE,
    review_note: DataTypes.STRING(255),
    overtime_id: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "OvertimeRequest", tableName: "tbl_overtime_request", timestamps: true },
);
OvertimeRequest.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
OvertimeRequest.belongsTo(Employee, { foreignKey: "lead_id", as: "lead", constraints: false });
companyScoped(OvertimeRequest);
branchScoped(OvertimeRequest);
autoSync(OvertimeRequest);

/**
 * ຄຳຂໍແລກກະກັບເພື່ອນ ມື້ດຽວກັນ (ສະເພາະບໍລິສັດທີ່ເປີດໃຊ້ກະ) — ຜູ້ຂໍ (employee_id) ແລະ ເພື່ອນ (partner_id) ເອົາກະຂອງກັນ ແລະ ກັນ
 * ໃນວັນທີ work_date; ກະ null = ມື້ພັກ (ເພື່ອນພັກ = ເພື່ອນມາເຮັດກະຂອງຜູ້ຂໍ, ຜູ້ຂໍໄດ້ພັກ).
 * my_shift_id / partner_shift_id = ກະຂອງແຕ່ລະຄົນຕອນຂໍ — ຕາຕະລາງປ່ຽນກ່ອນອະນຸມັດ = ອະນຸມັດບໍ່ໄດ້.
 * ຂັ້ນຕອນ: ເພື່ອນຕອບຮັບ (partner_status 1 ລໍ / 2 ຮັບ / 3 ບໍ່ຮັບ) → ຫົວໜ້າທີມຂອງຜູ້ຂໍ (lead_*) → ຜູ້ມີສິດ approve_overtime / HR.
 * ອະນຸມັດສຸດທ້າຍ = ຂຽນຕາຕະລາງກະ (tbl_shift_roster) ຂອງທັງສອງຄົນ. status ຄືກັບ OvertimeRequest
 */
export class ShiftSwap extends Model {
  declare _uuid: number;
  declare employee_id: number;
  declare partner_id: number;
  declare work_date: string;
  declare my_shift_id: number | null;
  declare partner_shift_id: number | null;
  declare reason: string;
  declare partner_status: number;
  declare partner_note: string | null;
  declare partner_at: Date | null;
  declare status: number;
  declare lead_id: number | null;
  declare lead_status: number | null;
  declare lead_note: string | null;
  declare lead_at: Date | null;
  declare reviewedbyid: number | null;
  declare reviewedAt: Date | null;
  declare review_note: string | null;
  declare createdAt: Date;
  declare updatedAt: Date;
  declare employee?: Employee;
  declare partner?: Employee;
  declare lead?: Employee | null;
}

ShiftSwap.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    partner_id: { type: DataTypes.INTEGER, allowNull: false },
    work_date: { type: DataTypes.DATEONLY, allowNull: false },
    my_shift_id: DataTypes.INTEGER,
    partner_shift_id: DataTypes.INTEGER,
    reason: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "" },
    partner_status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    partner_note: DataTypes.STRING(255),
    partner_at: DataTypes.DATE,
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    lead_id: DataTypes.INTEGER,
    lead_status: DataTypes.TINYINT,
    lead_note: DataTypes.STRING(255),
    lead_at: DataTypes.DATE,
    reviewedbyid: DataTypes.INTEGER,
    reviewedAt: DataTypes.DATE,
    review_note: DataTypes.STRING(255),
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "ShiftSwap", tableName: "tbl_shift_swap", timestamps: true },
);
ShiftSwap.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
ShiftSwap.belongsTo(Employee, { foreignKey: "partner_id", as: "partner", constraints: false });
ShiftSwap.belongsTo(Employee, { foreignKey: "lead_id", as: "lead", constraints: false });
companyScoped(ShiftSwap);
branchScoped(ShiftSwap);
autoSync(ShiftSwap);
