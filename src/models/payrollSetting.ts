import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ຕັ້ງຄ່າເງິນເດືອນ (ແຖວດຽວ) — ນະໂຍບາຍເປີດ/ປິດ (sso_enabled, tax_enabled, deduct_absent, deduct_late: 0 = ບໍ່ຫັກ),
 * ປະກັນສັງຄົມ (% ພະນັກງານ / % ບໍລິສັດ / ເພດານເງິນເດືອນ), ຂັ້ນອາກອນລາຍໄດ້ (JSON
 * [{ upto, rate }] ຂັ້ນສຸດທ້າຍ upto = null), ເງິນເດືອນສູງສຸດທີ່ຄ່າລ່ວງເວລາບໍ່ເສຍອາກອນ (0 = ເສຍທຸກຄົນ),
 * ນາທີຜ່ອນຜັນມາຊ້າ/ອອກກ່ອນ ແລະ ຫັກຂາດວຽກ/ມາຊ້າ ອັດຕະໂນມັດ ຫຼື ບໍ່; ຄ່າລ່ວງເວລາ (OT): ຊົ່ວໂມງເຮັດວຽກຕໍ່ມື້
 * (ຄິດຄ່າແຮງຕໍ່ຊົ່ວໂມງ) ແລະ % ຂອງຄ່າແຮງຕໍ່ຊົ່ວໂມງ ຕາມປະເພດ OT (tbl_overtime.kind). ຍັງບໍ່ມີແຖວ = ໃຊ້ຄ່າເລີ່ມຕົ້ນ (hr/payrollRules.ts)
 * ເບີກລ່ວງໜ້າ: advance_enabled (ພະນັກງານຂໍຜ່ານ app ໄດ້ບໍ່), advance_max_percent (% ຂອງເງິນເດືອນພື້ນຖານ, 0 = ບໍ່ຈຳກັດ), advance_max_installments.
 * budget_category_id = ໝວດລາຍຈ່າຍທີ່ເງິນເດືອນນັບເຂົ້າງົບປະມານ (null = ບໍ່ນັບ)
 * cutoff_day = ວັນຕັດຮອບເງິນເດືອນ 1–30 (0 = ທ້າຍເດືອນ) — ຮອບ = ມື້ຖັດຈາກວັນຕັດຂອງເດືອນກ່ອນ ຫາ ວັນຕັດຂອງເດືອນນີ້ (hr/payCycle)
 * currency_id = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ (null = ກີບ): ເງິນເດືອນ, ເງິນອຸດໜູນ, OT, ໂບນັດ, ເງິນເບີກ ເປັນສະກຸນນີ້ທັງໝົດ;
 *   ອາກອນ ແລະ ປກສ ຄິດເປັນກີບ (ຂັ້ນອາກອນ / ເພດານ ເປັນກີບຕາມກົດໝາຍ) ດ້ວຍອັດຕາແລກປ່ຽນຂອງໃບເງິນເດືອນ
 * late_method = ຫັກມາຊ້າແບບໃດ: 1 ຕັດເງິນ, 2 ຕັດມື້ລາພັກ (late_leave_type_id — ນາທີລວມ ÷ ນາທີຕໍ່ມື້ ປັດຂຶ້ນເຄິ່ງມື້;
 *   ມື້ລາບໍ່ພໍ = ສ່ວນທີ່ເຫຼືອຕັດເງິນ)
 */
class PayrollSetting extends Model {
  public _uuid!: number;
  public sso_enabled!: number;
  public sso_employee_rate!: string;
  public sso_employer_rate!: string;
  public sso_salary_cap!: string;
  public tax_enabled!: number;
  public tax_brackets!: string;
  public ot_tax_free_salary!: string;
  public late_grace_minutes!: number;
  public deduct_absent!: number;
  public deduct_late!: number;
  public ot_hours_per_day!: string;
  public ot_rate_normal!: string;
  public ot_rate_night!: string;
  public ot_rate_dayoff!: string;
  public ot_rate_dayoff_night!: string;
  public advance_enabled!: number;
  /** ພະນັກງານຂໍ OT ຜ່ານ app ໄດ້ບໍ່ (1 = ໄດ້, ຄ່າເລີ່ມຕົ້ນ) — HR ບັນທຶກ OT ໄດ້ສະເໝີ */
  public ot_request_enabled!: number;
  public advance_max_percent!: string;
  public advance_max_installments!: number;
  public budget_category_id!: number | null;
  public cutoff_day!: number;
  public currency_id!: number | null;
  public late_method!: number;
  public late_leave_type_id!: number | null;
  public severance_rates!: string | null;
  public severance_untaxed!: number;
  public severance_no_sso!: number;
  public leave_payout!: number;
  public leave_payout_type_id!: number | null;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

PayrollSetting.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    sso_enabled: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    sso_employee_rate: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 5.5
    },
    sso_employer_rate: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 6
    },
    sso_salary_cap: {
      type: DataTypes.DECIMAL(16, 2),
      allowNull: false,
      defaultValue: 4500000
    },
    tax_enabled: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    tax_brackets: {
      type: DataTypes.TEXT,
      allowNull: false
    },
    ot_tax_free_salary: {
      type: DataTypes.DECIMAL(16, 2),
      allowNull: false,
      defaultValue: 3000000
    },
    late_grace_minutes: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    deduct_absent: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    deduct_late: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    ot_hours_per_day: {
      type: DataTypes.DECIMAL(4, 2),
      allowNull: false,
      defaultValue: 8
    },
    ot_rate_normal: {
      type: DataTypes.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: 150
    },
    ot_rate_night: {
      type: DataTypes.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: 200
    },
    ot_rate_dayoff: {
      type: DataTypes.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: 250
    },
    ot_rate_dayoff_night: {
      type: DataTypes.DECIMAL(6, 2),
      allowNull: false,
      defaultValue: 300
    },
    ot_request_enabled: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    advance_enabled: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    advance_max_percent: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 50
    },
    advance_max_installments: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 3
    },
    budget_category_id: DataTypes.INTEGER,
    cutoff_day: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 0
    },
    currency_id: DataTypes.INTEGER,
    late_method: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    late_leave_type_id: DataTypes.INTEGER,
    // ລາອອກ (controllers/hr/resignationRules.ts): % ເງິນຊົດເຊີຍຕາມເຫດຜົນ (JSON { "<kind>": % } — ບໍ່ມີ = ຄ່າເລີ່ມຕົ້ນຕາມກົດໝາຍແຮງງານ),
    // ເງິນຊົດເຊີຍບໍ່ຄິດອາກອນ / ບໍ່ນັບ ປກສ, ຈ່າຍຄືນມື້ລາພັກທີ່ເຫຼືອ (0 ບໍ່ຈ່າຍ / 1 ຈ່າຍ) ຂອງປະເພດລາ leave_payout_type_id
    severance_rates: DataTypes.TEXT,
    severance_untaxed: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    severance_no_sso: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    leave_payout: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    leave_payout_type_id: DataTypes.INTEGER,
    updatedbyid: DataTypes.INTEGER,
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
    modelName: "PayrollSetting",
    tableName: "tbl_payroll_setting",
    timestamps: true
  }
);

companyScoped(PayrollSetting);
autoSync(PayrollSetting);
export default PayrollSetting;
