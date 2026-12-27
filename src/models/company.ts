import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import type { Currency } from "../utils/currency";
import District from "./district";

export const BILLING_CYCLES = ["month", "year", "once"] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];

/**
 * ຂໍ້ມູນບໍລິສັດ — ມີແຖວດຽວ. ທີ່ຢູ່ເກັບແຕ່ district_id (ແຂວງເອົາຈາກ tbl_district.province_id). ພິກັດ + scan_radius (ແມັດ) = ຂອບເຂດທີ່ພະນັກງານສະແກນເຂົ້າ-ອອກວຽກໄດ້.
 * QR ສະແກນເຂົ້າ-ອອກວຽກ: scan_token = ລະຫັດລັບໃນ QR ທີ່ຕິດໄວ້ບໍລິສັດ (ສ້າງໃໝ່ = QR ເກົ່າໃຊ້ບໍ່ໄດ້), scan_require_qr = 1
 * ຕ້ອງສະແກນ QR ນຳ (ນອກຈາກ GPS). scan_token ບໍ່ສົ່ງອອກທາງ GET /company — ອ່ານໄດ້ສະເພາະ HR ຜ່ານ /company/scan-qr
 * work_start / work_end = "HH:mm"; break_start / break_end = ພັກທ່ຽງ "HH:mm" (ບໍ່ບັງຄັບ — null = ບໍລິສັດບໍ່ມີເວລາພັກທ່ຽງ,
 *   ກຳນົດແຕ່ເວລາເຂົ້າ-ອອກ); ມີ = ຊົ່ວໂມງວຽກຕໍ່ມື້ບໍ່ນັບເວລາພັກ ແລະ ມາຊ້າ/ອອກກ່ອນບໍ່ນັບນາທີທີ່ຢູ່ໃນເວລາພັກ. days_off = ວັນພັກປະຈຳອາທິດ "6,0" (0 ອາທິດ … 6 ເສົາ ຄື Date.getDay())
 * uniform_days = ເຄື່ອງແບບປະຈຳວັນ 7 ຄ່າ ລຽງຕາມ Date.getDay() (ອາທິດ → ເສົາ), ເຊັ່ນ "3,1,1,2,2,3,3":
 *   0 ບໍ່ກຳນົດ, 1 ເສື້ອໂປໂລບໍລິສັດ, 2 ເສື້ອເຊີດ, 3 ເສື້ອທຳມະດາ; null = ຍັງບໍ່ໄດ້ຕັ້ງ
 * uniform_photo_1..3 = ຮູບເສື້ອແທ້ຂອງແຕ່ລະແບບ (ຊື່ໄຟລ໌ໃນ uploads/company, ຄືໂລໂກ້) — null = ໃຊ້ໄອຄອນ
 */
class Company extends Model {
  public _uuid!: number;
  public name_la!: string;
  public name_en!: string | null;
  public logo!: string | null;
  public phone1!: string | null;
  public phone2!: string | null;
  public district_id!: number | null;
  public village!: string | null;
  public latitude!: string | null;
  public longitude!: string | null;
  public scan_radius!: number;
  public scan_require_qr!: number;
  public scan_token!: string | null;
  public scan_token_at!: Date | null;
  public work_start!: string;
  public work_end!: string;
  public break_start!: string | null;
  public break_end!: string | null;
  public days_off!: string;
  public uniform_days!: string | null;
  public uniform_photo_1!: string | null;
  public uniform_photo_2!: string | null;
  public uniform_photo_3!: string | null;
  public updatedbyid!: number | null;
  public status!: number;
  public package_id!: number | null;
  public plan_expires_at!: string | null;
  public plan_trial!: number;
  public plan_addons!: string | null;
  public plan_max_users!: number | null;
  public plan_max_employees!: number | null;
  public billing_cycle!: BillingCycle | null;
  public billing_price!: string | null;
  public billing_currency!: Currency | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

Company.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    name_la: {
      type: DataTypes.STRING(200),
      allowNull: false
    },
    name_en: DataTypes.STRING(200),
    logo: DataTypes.STRING(255),
    phone1: DataTypes.STRING(30),
    phone2: DataTypes.STRING(30),
    district_id: DataTypes.INTEGER,
    village: DataTypes.STRING(150),
    latitude: DataTypes.DECIMAL(10, 7),
    longitude: DataTypes.DECIMAL(10, 7),
    scan_radius: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 50
    },
    scan_require_qr: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 0
    },
    scan_token: DataTypes.STRING(64),
    scan_token_at: DataTypes.DATE,
    work_start: {
      type: DataTypes.STRING(5),
      allowNull: false,
      defaultValue: "08:00"
    },
    work_end: {
      type: DataTypes.STRING(5),
      allowNull: false,
      defaultValue: "17:00"
    },
    break_start: DataTypes.STRING(5),
    break_end: DataTypes.STRING(5),
    days_off: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "6,0"
    },
    uniform_days: {
      type: DataTypes.STRING(20),
      allowNull: true,
      defaultValue: null
    },
    uniform_photo_1: { type: DataTypes.STRING(255), allowNull: true },
    uniform_photo_2: { type: DataTypes.STRING(255), allowNull: true },
    uniform_photo_3: { type: DataTypes.STRING(255), allowNull: true },
    updatedbyid: DataTypes.INTEGER,
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
    /** 1 ເປີດໃຊ້, 0 ລະງັບ — ທຸກບັນຊີຂອງບໍລິສັດ (web + app ພະນັກງານ) login / ໃຊ້ API ບໍ່ໄດ້ */
    status: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    // ---- ແພັກເກດທີ່ຊື້ (utils/plans) — ຕັ້ງໄດ້ສະເພາະເຈົ້າຂອງລະບົບ (/platform) ----
    /** tbl_package._uuid — null = ທຸກໂມດູນ ບໍ່ຈຳກັດ (ບໍລິສັດຂອງເຮົາເອງ / ຕິດຕັ້ງແຍກ) */
    package_id: DataTypes.INTEGER,
    /** ໃຊ້ໄດ້ຮອດມື້ນີ້ (ລວມ) ຕາມເວລາລາວ — null = ບໍ່ໝົດອາຍຸ; ກາຍແລ້ວ = ອ່ານ / ດາວໂຫຼດໄດ້ຢ່າງດຽວ */
    plan_expires_at: DataTypes.DATEONLY,
    /** 1 = ກຳລັງທົດລອງໃຊ້ (ລົງທະບຽນເອງ) */
    plan_trial: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    /** ໂມດູນທີ່ຊື້ເພີ່ມນອກແພັກເກດ (add-on) — JSON array ຂອງລະຫັດໂມດູນ */
    plan_addons: DataTypes.TEXT,
    /** ຈຳນວນບັນຊີຜູ້ໃຊ້ / ພະນັກງານ ສູງສຸດ ສະເພາະບໍລິສັດນີ້ (ແທນຄ່າຂອງແພັກເກດ) — null = ຕາມແພັກເກດ */
    plan_max_users: DataTypes.INTEGER,
    plan_max_employees: DataTypes.INTEGER,
    // ---- ການຂາຍ (ເຈົ້າຂອງລະບົບຕິດຕາມການຈ່າຍເງິນ — tbl_platform_payment) ----
    /** month = ຈ່າຍລາຍເດືອນ, year = ລາຍປີ (ຄົບກຳນົດຈ່າຍ = plan_expires_at), once = ຊື້ຂາດ (ບໍ່ມີວັນໝົດອາຍຸ); null = ຍັງບໍ່ໄດ້ຕັ້ງ / ທົດລອງ */
    billing_cycle: { type: DataTypes.STRING(10), comment: "month | year | once" },
    /** ລາຄາທີ່ຕົກລົງຕໍ່ງວດ (ຕາມ billing_currency) — null = ຕາມລາຄາ ແລະ ສະກຸນຂອງແພັກເກດ */
    billing_price: DataTypes.DECIMAL(15, 2),
    /** ສະກຸນຂອງ billing_price (LAK | THB | USD | CNY) — null ແຕ່ມີລາຄາ = ກີບ (ແຖວເກົ່າ) */
    billing_currency: DataTypes.STRING(3),
  },
  {
    sequelize,
    modelName: "Company",
    tableName: "tbl_company",
    timestamps: true
  }
);

Company.belongsTo(District, { foreignKey: "district_id", as: "district" });

autoSync(Company);
export default Company;
