import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";
import Employee from "./employee";

/**
 * ການລາອອກ / ເລີກຈ້າງ — ພະນັກງານຂໍຜ່ານ app (source 1) ຫຼື HR ບັນທຶກ (source 2, ລວມທັງບໍລິສັດເລີກຈ້າງ) → ຜູ້ມີສິດ
 * approve_movement ອະນຸມັດ (ເວັບ ຫຼື app): status 1 ລໍຖ້າອະນຸມັດ → 2 ອະນຸມັດແລ້ວ ລໍວັນສຸດທ້າຍ (end_date ຂອງພະນັກງານ = last_day)
 * → 5 ອອກແລ້ວ (ມື້ຖັດຈາກ last_day ລະບົບຕັ້ງ work_status = ລາອອກ, ປິດບັນຊີ); 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ.
 * ເງິນຊົດເຊີຍ (severance_*) ແລະ ມື້ລາພັກທີ່ຈ່າຍຄືນ (leave_days) ເຂົ້າໃບເງິນເດືອນຂອງຮອບທີ່ last_day ຢູ່ (controllers/hr/resignationRules.ts);
 * severance_manual / leave_manual = 1 HR ແກ້ເອງ (ບໍ່ຄິດໃໝ່), 0 ລະບົບຄິດຕາມສູດ. ເງິນເປັນສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ (currency_id, null = ຂອງບໍລິສັດ)
 */
export const RESIGN_PENDING = 1;
export const RESIGN_APPROVED = 2;
export const RESIGN_REJECTED = 3;
export const RESIGN_CANCELLED = 4;
export const RESIGN_DONE = 5;

/** ຜູ້ຂໍ: 1 ພະນັກງານ (app), 2 HR ບັນທຶກ */
export const RESIGN_FROM_APP = 1;
export const RESIGN_FROM_HR = 2;

class Resignation extends Model {
  public _uuid!: number;
  public employee_id!: number;
  public kind!: number;
  public last_day!: string;
  public notice_date!: string | null;
  public reason!: string | null;
  public source!: number;
  public status!: number;
  public severance_months!: string;
  public severance_base!: string;
  public severance_rate!: string;
  public severance_amount!: string;
  public severance_manual!: number;
  public leave_days!: string;
  public leave_manual!: number;
  public currency_id!: number | null;
  public file_name!: string | null;
  public original_name!: string | null;
  public createdbyid!: number | null;
  public reviewedbyid!: number | null;
  public reviewedAt!: Date | null;
  public review_note!: string | null;
  public doneAt!: Date | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

const money = () => ({ type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 });

Resignation.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    /** 1 ລາອອກເອງ, 2 ໝົດສັນຍາ, 3 ເລີກຈ້າງ (ຂາດຄວາມສາມາດ / ສຸຂະພາບ / ຫຼຸດພະນັກງານ), 4 ເລີກຈ້າງບໍ່ມີເຫດຜົນພຽງພໍ, 5 ໄລ່ອອກ (ຜິດວິໄນ), 6 ອື່ນໆ */
    kind: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    /** ວັນເຮັດວຽກມື້ສຸດທ້າຍ */
    last_day: { type: DataTypes.DATEONLY, allowNull: false },
    /** ວັນແຈ້ງ / ຍື່ນໃບລາອອກ (ບໍ່ສົ່ງ = ວັນສ້າງ) */
    notice_date: DataTypes.DATEONLY,
    reason: DataTypes.STRING(500),
    source: { type: DataTypes.TINYINT, allowNull: false, defaultValue: RESIGN_FROM_HR },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: RESIGN_PENDING },
    /** ເດືອນທີ່ເຮັດວຽກ (ເຕັມເດືອນ), ເງິນເດືອນເດືອນສຸດທ້າຍ, % ຕາມເຫດຜົນ, ຈຳນວນ = ພື້ນຖານ × % × ເດືອນ (ຫຼື HR ແກ້) */
    severance_months: { type: DataTypes.DECIMAL(6, 1), allowNull: false, defaultValue: 0 },
    severance_base: money(),
    severance_rate: { type: DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 0 },
    severance_amount: money(),
    severance_manual: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    /** ມື້ລາພັກປະຈຳປີທີ່ຍັງເຫຼືອ (ຈ່າຍຄືນ = ຄ່າແຮງຕໍ່ມື້ × ມື້) — leave_manual 0 = ຄິດຕອນເຮັດເງິນເດືອນ */
    leave_days: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
    leave_manual: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    currency_id: DataTypes.INTEGER,
    /** ໃບລາອອກ / ໜັງສືເລີກຈ້າງ (ເກັບນອກ uploads — ດາວໂຫຼດຜ່ານ API) */
    file_name: DataTypes.STRING(255),
    original_name: DataTypes.STRING(255),
    createdbyid: DataTypes.INTEGER,
    reviewedbyid: DataTypes.INTEGER,
    reviewedAt: DataTypes.DATE,
    review_note: DataTypes.STRING(255),
    doneAt: DataTypes.DATE,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "Resignation", tableName: "tbl_resignation", timestamps: true }
);

Resignation.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });

companyScoped(Resignation);
branchScoped(Resignation);
autoSync(Resignation);
export default Resignation;
