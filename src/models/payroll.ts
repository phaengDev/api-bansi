import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import TreasuryAccount from "./treasuryAcount";

/**
 * ໃບເງິນເດືອນປະຈຳເດືອນ — 1 ໃບ ຕໍ່ ເດືອນ (UNIQUE period "YYYY-MM"), ລາຍຄົນຢູ່ tbl_payroll_line.
 * status: 1 ຮ່າງ (HR ແກ້ໄຂ/ຄິດໄລ່ໃໝ່ໄດ້) → 3 ສົ່ງໃຫ້ບັນຊີ (ລໍຖ້າບັນຊີຈ່າຍ, ລັອກ; HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ = ກັບເປັນຮ່າງ)
 * → 2 ຈ່າຍແລ້ວ (ບັນຊີຢືນຢັນ: ເງິນອອກຈາກ account_id (moveBalance "PAYROLL") + ລົງບັນຊີຄູ່ (source "PAYROLL"));
 * ຍົກເລີກການຈ່າຍ (ບັນຊີ) = ຄືນເງິນ + ກັບລາຍການ ແລ້ວກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ".
 * total_* = ຜົນລວມຂອງທຸກແຖວ (ຄິດໃໝ່ທຸກຄັ້ງທີ່ແຖວປ່ຽນ) — ເປັນສະກຸນຂອງໃບ (currency_id);
 * total_*_lak = ອາກອນ / ປກສ ເປັນກີບ (ນຳສົ່ງລັດ, ລົງບັນຊີ) — ໃບສະກຸນກີບເທົ່າກັບ total_* (ໃບເກົ່າທີ່ບໍ່ມີ = 0: ໃຊ້ total_*).
 * currency_id = ສະກຸນເງິນເດືອນ (null = ກີບ), fx_rate = 1 ໜ່ວຍ = ? ກີບ (ຄ່າເລີ່ມ: ອັດຕາແລກປ່ຽນຂອງວັນສິ້ນຮອບ;
 * fx_rate_manual = HR ແກ້ເອງ — ຄິດໄລ່ໃໝ່ບໍ່ທັບ). ໃບຮ່າງຕາມສະກຸນໃນຕັ້ງຄ່າ, ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ ຄົງສະກຸນ ແລະ ອັດຕາຂອງມັນ
 */
export const PAYROLL_DRAFT = 1;
export const PAYROLL_PAID = 2;
export const PAYROLL_SUBMITTED = 3;
/** ເດືອນທີ່ລັອກ: ສົ່ງໃຫ້ບັນຊີແລ້ວ ຫຼື ຈ່າຍແລ້ວ — ຂໍ້ມູນທີ່ກະທົບເງິນເດືອນ (ເຂົ້າວຽກ, OT, ລາພັກ …) ແກ້ບໍ່ໄດ້ ຈົນກວ່າຈະດຶງຄືນ */
export const PAYROLL_LOCKED = [PAYROLL_PAID, PAYROLL_SUBMITTED];

class Payroll extends Model {
  public _uuid!: number;
  public period!: string;
  /** ຮອບຂອງໃບ (ວັນຕັດຮອບ — controllers/hr/payCycle); null = ໃບເກົ່າ = ເດືອນປະຕິທິນ */
  public start_date!: string | null;
  public end_date!: string | null;
  public workdays!: number;
  public status!: number;
  public employees!: number;
  public total_base!: string;
  public total_attendance_deduction!: string;
  public total_additions!: string;
  public total_gross!: string;
  public total_sso_employee!: string;
  public total_sso_employer!: string;
  public total_tax!: string;
  public total_other_deduction!: string;
  public total_advance_deduction!: string;
  public total_net!: string;
  public total_sso_employee_lak!: string;
  public total_sso_employer_lak!: string;
  public total_tax_lak!: string;
  public currency_id!: number | null;
  public fx_rate!: string | null;
  public fx_rate_manual!: number;
  public number!: string | null;
  public pay_date!: string | null;
  public account_id!: number | null;
  public description!: string | null;
  public createdbyid!: number | null;
  public paidbyid!: number | null;
  public paidAt!: Date | null;
  /** ສົ່ງໃຫ້ບັນຊີ (HR) */
  public submittedbyid!: number | null;
  public submittedAt!: Date | null;
  /** ບັນຊີສົ່ງຄືນ HR ພ້ອມເຫດຜົນ (ລ້າງເມື່ອສົ່ງໃໝ່) */
  public return_note!: string | null;
  public returnedbyid!: number | null;
  public returnedAt!: Date | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

/** ສ້າງໃໝ່ທຸກຖັນ — Sequelize ແກ້ object ຂອງ attribute (field), ໃຊ້ object ດຽວກັນຫຼາຍຖັນ = ທຸກຖັນຊີ້ໄປຖັນທຳອິດ */
const money = () => ({ type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 });

Payroll.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    period: {
      type: DataTypes.STRING(7),
      allowNull: false
    },
    start_date: DataTypes.DATEONLY,
    end_date: DataTypes.DATEONLY,
    workdays: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    status: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    employees: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    total_base: money(),
    total_attendance_deduction: money(),
    total_additions: money(),
    total_gross: money(),
    total_sso_employee: money(),
    total_sso_employer: money(),
    total_tax: money(),
    total_other_deduction: money(),
    total_advance_deduction: money(),
    total_net: money(),
    total_sso_employee_lak: money(),
    total_sso_employer_lak: money(),
    total_tax_lak: money(),
    currency_id: DataTypes.INTEGER,
    fx_rate: { type: DataTypes.DECIMAL(16, 4), allowNull: true },
    fx_rate_manual: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    number: DataTypes.STRING(30),
    pay_date: DataTypes.DATEONLY,
    account_id: DataTypes.INTEGER,
    description: DataTypes.STRING(255),
    createdbyid: DataTypes.INTEGER,
    paidbyid: DataTypes.INTEGER,
    paidAt: DataTypes.DATE,
    submittedbyid: DataTypes.INTEGER,
    submittedAt: DataTypes.DATE,
    return_note: DataTypes.STRING(255),
    returnedbyid: DataTypes.INTEGER,
    returnedAt: DataTypes.DATE,
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
  },
  {
    sequelize,
    modelName: "Payroll",
    tableName: "tbl_payroll",
    timestamps: true
  }
);

Payroll.belongsTo(TreasuryAccount, { foreignKey: "account_id", as: "account", constraints: false });

companyScoped(Payroll);
autoSync(Payroll);
export default Payroll;
