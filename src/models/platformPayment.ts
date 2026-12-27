import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { DEFAULT_CURRENCY, type Currency } from "../utils/currency";
import type { BillingCycle } from "./company";

/**
 * ການຈ່າຍເງິນຂອງບໍລິສັດທີ່ຊື້ລະບົບ (ຕາຕະລາງກາງ — ເຈົ້າຂອງລະບົບບັນທຶກໃນ Ensure Line Office, ບໍລິສັດເບິ່ງບໍ່ໄດ້).
 * ບັນທຶກ 1 ຄັ້ງ = ຕໍ່ອາຍຸ: ລາຍເດືອນ / ລາຍປີ → plan_expires_at ເລື່ອນໄປ periods ເດືອນ / ປີ; ຊື້ຂາດ → ບໍ່ມີວັນໝົດອາຍຸ.
 * prev_* = ຄ່າຂອງບໍລິສັດກ່ອນບັນທຶກ — ຍົກເລີກການຈ່າຍຄັ້ງຫຼ້າສຸດ = ຄືນຄ່າເຫຼົ່ານີ້
 */
class PlatformPayment extends Model {
  public _uuid!: number;
  public company_id!: number;
  public package_id!: number | null;
  public billing_cycle!: BillingCycle;
  public periods!: number;
  public amount!: string;
  public currency!: Currency;
  public paid_at!: string;
  public method!: string;
  public note!: string | null;
  public period_from!: string | null;
  public period_to!: string | null;
  public prev_expires_at!: string | null;
  public prev_trial!: number;
  public prev_cycle!: string | null;
  public prev_price!: string | null;
  public prev_currency!: Currency | null;
  public created_by!: number | null;
  public createdAt!: Date;
}

PlatformPayment.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    company_id: { type: DataTypes.INTEGER, allowNull: false, comment: "tbl_company._uuid" },
    package_id: { type: DataTypes.INTEGER, comment: "ແພັກເກດຕອນຈ່າຍ (null = ທຸກໂມດູນ)" },
    billing_cycle: { type: DataTypes.STRING(10), allowNull: false, comment: "month | year | once" },
    periods: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, comment: "ຈຳນວນເດືອນ / ປີ ທີ່ຈ່າຍ (once = 1)" },
    amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0, comment: "ຕາມ currency" },
    currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: DEFAULT_CURRENCY, comment: "ສະກຸນທີ່ຮັບແທ້ (LAK | THB | USD | CNY)" },
    paid_at: { type: DataTypes.DATEONLY, allowNull: false },
    method: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "transfer", comment: "cash | transfer" },
    note: DataTypes.STRING(255),
    period_from: { type: DataTypes.DATEONLY, comment: "ເລີ່ມນັບງວດນີ້" },
    period_to: { type: DataTypes.DATEONLY, comment: "ໃຊ້ໄດ້ຮອດ (null = ຊື້ຂາດ)" },
    prev_expires_at: DataTypes.DATEONLY,
    prev_trial: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    prev_cycle: DataTypes.STRING(10),
    prev_price: { type: DataTypes.DECIMAL(15, 2), comment: "billing_price ກ່ອນບັນທຶກ" },
    prev_currency: { type: DataTypes.STRING(3), comment: "billing_currency ກ່ອນບັນທຶກ" },
    created_by: { type: DataTypes.INTEGER, comment: "tbl_platform_admin._uuid" },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "PlatformPayment", tableName: "tbl_platform_payment", timestamps: false },
);

autoSync(PlatformPayment);
export default PlatformPayment;
