import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import Payroll from "./payroll";

/**
 * ເງິນເດືອນລາຍຄົນຂອງໃບເງິນເດືອນ (UNIQUE payroll_id + employee_id). ຊື່/ພະແນກ/ບັນຊີທະນາຄານ ເກັບເປັນສຳເນົາ
 * ຕອນສ້າງ/ຄິດໄລ່ໃໝ່ (ໃບທີ່ຈ່າຍແລ້ວບໍ່ປ່ຽນຕາມຂໍ້ມູນພະນັກງານ). ສູດຢູ່ controllers/hr/payrollRules.ts:
 * ເງິນເດືອນຕາມວັນເຮັດວຽກ (base_pay) − ຫັກຂາດວຽກ − ຫັກມາຊ້າ + ເງິນອຸດໜູນ (ຕາມປະເພດ + ປ້ອນເອງ) + ລ່ວງເວລາ + ເງິນອຸດໜູນກະ + ໂບນັດ = gross;
 * net = gross − ປກສ ພະນັກງານ − ອາກອນ − ຫັກອື່ນ − ຫັກເງິນເບີກ. ລ່ວງເວລາ (overtime) ຄິດຈາກບັນທຶກ OT (overtime_mode 1) ຫຼື ປ້ອນເອງ (0).
 * ຫັກເງິນເບີກລ່ວງໜ້າ (advance_deduction): advance_mode 1 ຕາມງວດຂອງເດືອນ (advance_due), 0 ປ້ອນເອງ (ບໍ່ເກີນ advance_balance = ຍອດຄ້າງກ່ອນຫັກ).
 * deduction_mode / sso_mode / tax_mode = ນະໂຍບາຍສະເພາະຄົນຂອງແຕ່ລະກຸ່ມການຫັກ:
 * 1 ຕາມບໍລິສັດ, 3 ຫັກສະເໝີ, 2 ບໍ່ຫັກ, 0 ປ້ອນເອງ (MODE_* ໃນ payrollRules.ts)
 * ເງິນທຸກຖັນເປັນສະກຸນຂອງໃບ (tbl_payroll.currency_id); *_lak = ອາກອນ / ປກສ ທີ່ຄິດເປັນກີບ (ໃບກີບ = ເທົ່າກັນ, ແຖວເກົ່າ = 0).
 * late_leave_days = ມື້ລາທີ່ຕັດແທນເງິນເພາະມາຊ້າ (late_method 2) ຈາກປະເພດລາ late_leave_type_id — ນັບໃນສິດວັນລາຂອງປີ
 */
class PayrollLine extends Model {
  public _uuid!: number;
  public payroll_id!: number;
  public employee_id!: number;
  public emp_code!: string;
  public employee_name!: string;
  public department_name!: string | null;
  public position_name!: string | null;
  public bank_name!: string | null;
  public bank_account_no!: string | null;
  public bank_account_name!: string | null;
  public basic_salary!: string;
  public workdays!: number;
  public employed_days!: number;
  public present_days!: number;
  public leave_days!: number;
  public unpaid_days!: number;
  public absent_days!: number;
  public late_days!: number;
  public late_minutes!: number;
  /** ສຳເນົາຮູບແບບການເຂົ້າວຽກຂອງພະນັກງານ (ATT_* ໃນ workCalendar) — 1 / 2 = ບໍ່ຫັກຂາດ/ຊ້າ */
  public attendance_mode!: number;
  public base_pay!: string;
  public absence_deduction!: string;
  public late_deduction!: string;
  public allowance!: string;
  public overtime!: string;
  public ot_hours!: string;
  public ot_weighted_hours!: string;
  public ot_fixed_amount!: string;
  public overtime_mode!: number;
  public shift_days!: number;
  public shift_allowance!: string;
  public extra_shifts!: number;
  public extra_shift_minutes!: number;
  public extra_shift_allowance!: string;
  public extra_shift_pay!: string;
  public minutes_per_day!: number | null;
  public allowance_auto!: string;
  public allowance_untaxed!: string;
  public allowance_no_sso!: string;
  public allowance_items!: string | null;
  public prorated_base!: string | null;
  public salary_segments!: string | null;
  public bonus!: string;
  public gross!: string;
  public sso_base!: string;
  public sso_employee!: string;
  public gross_lak!: string;
  public sso_base_lak!: string;
  public sso_employee_lak!: string;
  public sso_employer_lak!: string;
  public taxable_lak!: string;
  public tax_lak!: string;
  public late_leave_days!: string;
  public late_leave_type_id!: number | null;
  public severance_pay!: string;
  public leave_payout_days!: string;
  public leave_payout!: string;
  public resignation_id!: number | null;
  public asset_deduction!: string;
  public asset_note!: string | null;
  public sso_employer!: string;
  public taxable!: string;
  public tax!: string;
  public other_deduction!: string;
  public advance_due!: string;
  public advance_balance!: string;
  public advance_deduction!: string;
  public advance_mode!: number;
  public net!: string;
  public deduction_mode!: number;
  public sso_mode!: number;
  public tax_mode!: number;
  public note!: string | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

/** ສ້າງໃໝ່ທຸກຖັນ — Sequelize ແກ້ object ຂອງ attribute (field), ໃຊ້ object ດຽວກັນຫຼາຍຖັນ = ທຸກຖັນຊີ້ໄປຖັນທຳອິດ */
const money = () => ({ 
  type: DataTypes.DECIMAL(16, 2), 
  allowNull: false, 
  defaultValue: 0 });
const count = () => ({ 
  type: DataTypes.INTEGER, 
  allowNull: false, 
  defaultValue: 0 });
/** ມື້ທີ່ມີເຄິ່ງມື້ໄດ້ (ລາເຄິ່ງມື້ / ຂາດເຄິ່ງມື້) — ເກົ່າເປັນ INTEGER, autoSync ປ່ຽນ type ໃຫ້ (retype) */
const halfDays = () => ({
  type: DataTypes.DECIMAL(6, 1),
  allowNull: false,
  defaultValue: 0 });
const mode = () => ({ 
  type: DataTypes.TINYINT, 
  allowNull: false, 
  defaultValue: 1 });

PayrollLine.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    payroll_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    employee_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    emp_code: {
      type: DataTypes.STRING(30),
      allowNull: false
    },
    employee_name: {
      type: DataTypes.STRING(200),
      allowNull: false
    },
    department_name: DataTypes.STRING(150),
    position_name: DataTypes.STRING(150),
    bank_name: DataTypes.STRING(100),
    bank_account_no: DataTypes.STRING(50),
    bank_account_name: DataTypes.STRING(150),
    basic_salary: money(),
    workdays: count(),
    employed_days: count(),
    present_days: halfDays(),
    leave_days: halfDays(),
    unpaid_days: halfDays(),
    absent_days: halfDays(),
    late_days: count(),
    late_minutes: count(),
    /** ສຳເນົາ tbl_employee.attendance_mode ຕອນຄິດ: 1 ບໍ່ຕ້ອງສະແກນ / 2 ສະແກນແຕ່ບໍ່ຫັກ = ບໍ່ຫັກຂາດ ແລະ ຊ້າ (ລາບໍ່ໄດ້ເງິນຍັງຫັກ) */
    attendance_mode: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    base_pay: money(),
    absence_deduction: money(),
    late_deduction: money(),
    allowance: money(),
    overtime: money(),
    // ຊົ່ວໂມງ OT ຂອງເດືອນ (tbl_overtime) ແລະ ຊົ່ວໂມງຄູນອັດຕາ (Σ ຊົ່ວໂມງ × % ÷ 100) ຕອນສ້າງ/ຄິດໄລ່ໃໝ່
    ot_hours: { type: DataTypes.DECIMAL(8, 2), allowNull: false, defaultValue: 0 },
    ot_weighted_hours: { type: DataTypes.DECIMAL(8, 2), allowNull: false, defaultValue: 0 },
    // OT ທີ່ກຳນົດເງິນເອງ (ຕໍ່ຊົ່ວໂມງ × ຊົ່ວໂມງ + ເໝົາຈ່າຍ) — ບວກເພີ່ມຈາກສ່ວນທີ່ຄິດຕາມອັດຕາ
    ot_fixed_amount: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 },
    // 1 ຄິດຈາກບັນທຶກ OT, 0 ປ້ອນເອງ — ຄ່າເລີ່ມຕົ້ນຂອງຖັນ 0: ແຖວທີ່ມີກ່ອນມີບັນທຶກ OT ຍັງເປັນຈຳນວນທີ່ປ້ອນໄວ້; ແຖວໃໝ່ = 1
    overtime_mode: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    // ເງິນອຸດໜູນກະ (tbl_shift.allowance) — ມື້ທີ່ມາວຽກໃນກະທີ່ມີເງິນອຸດໜູນ ແລະ ຍອດລວມ; ເຂົ້າ gross ເອງ
    shift_days: count(),
    shift_allowance: money(),
    // ກະເພີ່ມ (ເຮັດ 2 ກະໃນມື້ດຽວ — ບໍ່ແມ່ນ OT): ຈຳນວນກະທີ່ມາເຮັດ, ນາທີລວມຂອງກະເຫຼົ່ານັ້ນ, ເງິນອຸດໜູນຂອງກະເຫຼົ່ານັ້ນ,
    // ເງິນ = ຄ່າແຮງຕໍ່ຊົ່ວໂມງ × ຊົ່ວໂມງ (100%) + ເງິນອຸດໜູນ — ເຂົ້າ gross (ຄິດອາກອນ ແລະ ປກສ ຄືເງິນເດືອນ)
    extra_shifts: count(),
    extra_shift_minutes: count(),
    extra_shift_allowance: money(),
    extra_shift_pay: money(),
    // ນາທີເຮັດວຽກຕໍ່ມື້ (ສະເລ່ຍຂອງມື້ເຮັດວຽກໃນເດືອນ ຕາມກະ/ສາຂາ) — ໃຊ້ຄິດຫັກມາຊ້າ; null = ແຖວເກົ່າ (ໃຊ້ເວລາຂອງບໍລິສັດ)
    minutes_per_day: DataTypes.INTEGER,
    // ເງິນອຸດໜູນຕາມປະເພດ (ຕຳແໜ່ງ / ລາຍຄົນ — controllers/hr/payTerms.ts): ລວມ, ສ່ວນທີ່ບໍ່ຄິດອາກອນ, ສ່ວນທີ່ບໍ່ນັບ ປກສ,
    // ລາຍການ (JSON [{ type_id, name, basis, amount, days, taxable, in_sso }]); allowance = ເງິນອຸດໜູນອື່ນທີ່ປ້ອນເອງ
    allowance_auto: money(),
    allowance_untaxed: money(),
    allowance_no_sso: money(),
    allowance_items: DataTypes.TEXT,
    // ເງິນເດືອນປ່ຽນກາງເດືອນ: ເງິນເດືອນຕາມວັນທີ່ແບ່ງຕາມມື້ ແລະ ຊ່ວງເງິນເດືອນ (JSON [{ from, to, salary }]) — null = ບໍ່ປ່ຽນ
    prorated_base: { type: DataTypes.DECIMAL(16, 2), allowNull: true },
    salary_segments: DataTypes.TEXT,
    bonus: money(),
    gross: money(),
    sso_base: money(),
    sso_employee: money(),
    sso_employer: money(),
    taxable: money(),
    tax: money(),
    other_deduction: money(),
    advance_due: money(),
    advance_balance: money(),
    advance_deduction: money(),
    advance_mode: mode(),
    net: money(),
    gross_lak: money(),
    sso_base_lak: money(),
    sso_employee_lak: money(),
    sso_employer_lak: money(),
    taxable_lak: money(),
    tax_lak: money(),
    late_leave_days: { type: DataTypes.DECIMAL(6, 1), allowNull: false, defaultValue: 0 },
    late_leave_type_id: DataTypes.INTEGER,
    // ລາອອກໃນຮອບນີ້ (tbl_resignation): ເງິນຊົດເຊີຍ, ມື້ລາພັກທີ່ຈ່າຍຄືນ ແລະ ເງິນ (ຄ່າແຮງຕໍ່ມື້ × ມື້) — ເຂົ້າ gross
    severance_pay: money(),
    leave_payout_days: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
    leave_payout: money(),
    resignation_id: DataTypes.INTEGER,
    // ຫັກຄ່າຊັບສິນທີ່ເສຍຫາຍ / ເສຍ (tbl_asset_issue.deduct_period = ເດືອນນີ້, ສະກຸນດຽວກັບໃບ) — ຫັກຫຼັງອາກອນ ຄືຫັກອື່ນ
    asset_deduction: money(),
    asset_note: DataTypes.STRING(255),
    deduction_mode: mode(),
    sso_mode: mode(),
    tax_mode: mode(),
    note: DataTypes.STRING(255),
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
    modelName: "PayrollLine",
    tableName: "tbl_payroll_line",
    timestamps: true
  }
);

Payroll.hasMany(PayrollLine, { foreignKey: "payroll_id", as: "lines", constraints: false });
PayrollLine.belongsTo(Payroll, { foreignKey: "payroll_id", as: "payroll", constraints: false });

companyScoped(PayrollLine);
autoSync(PayrollLine, {
  rename: { deduction_auto: "deduction_mode", sso_auto: "sso_mode", tax_auto: "tax_mode" },
  retype: ["present_days", "leave_days", "unpaid_days", "absent_days"],
});

export default PayrollLine;
