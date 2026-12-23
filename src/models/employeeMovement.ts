import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";
import Employee from "./employee";

/**
 * ການເຄື່ອນໄຫວພະນັກງານ (ເລື່ອນ / ຫຼຸດຕຳແໜ່ງ, ຍ້າຍ, ປັບເງິນເດືອນ, ຜ່ານທົດລອງວຽກ, ຕໍ່ສັນຍາ …) — ຕ້ອງມີຜູ້ອະນຸມັດ
 * (tbl_users.approve_movement): status 1 ລໍຖ້າອະນຸມັດ → 2 ອະນຸມັດແລ້ວ ລໍວັນມີຜົນ → 5 ມີຜົນແລ້ວ (ຂໍ້ມູນພະນັກງານປ່ຽນແລ້ວ);
 * 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ. fields = ຊ່ອງທີ່ປ່ຽນ ("position,salary"); from_* = ຄ່າເດີມຕອນສະເໜີ, to_* = ຄ່າໃໝ່.
 * ເງິນເດືອນຂອງເດືອນທີ່ມີການປ່ຽນ ແບ່ງຄິດຕາມມື້ (ກ່ອນວັນມີຜົນ = ຄ່າເກົ່າ) — controllers/hr/payTerms.ts
 */
export const MOVEMENT_PENDING = 1;
export const MOVEMENT_APPROVED = 2;
export const MOVEMENT_REJECTED = 3;
export const MOVEMENT_CANCELLED = 4;
export const MOVEMENT_APPLIED = 5;

class EmployeeMovement extends Model {
  public _uuid!: number;
  public employee_id!: number;
  public kind!: number;
  public effective_date!: string;
  public fields!: string;
  public from_department_id!: number | null;
  public to_department_id!: number | null;
  public from_position_id!: number | null;
  public to_position_id!: number | null;
  public from_branch_id!: number | null;
  public to_branch_id!: number | null;
  public from_salary!: string | null;
  public to_salary!: string | null;
  public from_employee_type_id!: number | null;
  public to_employee_type_id!: number | null;
  public from_contract_end!: string | null;
  public to_contract_end!: string | null;
  public from_currency_id!: number | null;
  public to_currency_id!: number | null;
  public decision_no!: string | null;
  public reason!: string | null;
  public file_name!: string | null;
  public original_name!: string | null;
  public status!: number;
  public createdbyid!: number | null;
  public reviewedbyid!: number | null;
  public reviewedAt!: Date | null;
  public review_note!: string | null;
  public appliedAt!: Date | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

const ref = () => ({ type: DataTypes.INTEGER, allowNull: true });
const money = () => ({ type: DataTypes.DECIMAL(16, 2), allowNull: true });

EmployeeMovement.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    /** 1 ເລື່ອນຕຳແໜ່ງ, 2 ຫຼຸດຕຳແໜ່ງ, 3 ຍ້າຍ, 4 ປັບເງິນເດືອນ, 5 ຜ່ານທົດລອງວຽກ, 6 ຕໍ່ສັນຍາ, 7 ອື່ນໆ */
    kind: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 7 },
    effective_date: { type: DataTypes.DATEONLY, allowNull: false },
    fields: { type: DataTypes.STRING(120), allowNull: false, defaultValue: "" },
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
    from_contract_end: DataTypes.DATEONLY,
    to_contract_end: DataTypes.DATEONLY,
    /** ສະກຸນເງິນເດືອນ (null = ຕາມບໍລິສັດ) — ມີຜົນມື້ທຳອິດຂອງຮອບເງິນເດືອນ, ປ່ຽນພ້ອມເງິນເດືອນ */
    from_currency_id: ref(),
    to_currency_id: ref(),
    /** ເລກທີຂໍ້ຕົກລົງ / ໃບແຕ່ງຕັ້ງ */
    decision_no: DataTypes.STRING(60),
    reason: DataTypes.STRING(500),
    /** ໄຟລ໌ຂໍ້ຕົກລົງ (ເກັບນອກ uploads — ດາວໂຫຼດຜ່ານ API) */
    file_name: DataTypes.STRING(255),
    original_name: DataTypes.STRING(255),
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: MOVEMENT_PENDING },
    createdbyid: DataTypes.INTEGER,
    reviewedbyid: DataTypes.INTEGER,
    reviewedAt: DataTypes.DATE,
    review_note: DataTypes.STRING(255),
    appliedAt: DataTypes.DATE,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "EmployeeMovement", tableName: "tbl_employee_movement", timestamps: true }
);

EmployeeMovement.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });

companyScoped(EmployeeMovement);
branchScoped(EmployeeMovement);
autoSync(EmployeeMovement);
export default EmployeeMovement;
