import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { DEFAULT_CURRENCY, type Currency } from "../utils/currency";

/**
 * ແພັກເກດທີ່ຂາຍ (ຕາຕະລາງກາງ — ບໍ່ມີ company_id): ໂມດູນທີ່ໄດ້ (modules = JSON array ຂອງລະຫັດໃນ utils/plans MODULES),
 * ຈຳນວນບັນຊີຜູ້ໃຊ້ / ພະນັກງານທີ່ເຮັດວຽກຢູ່ ສູງສຸດ (null = ບໍ່ຈຳກັດ) ແລະ ລາຄາ ລາຍເດືອນ / ລາຍປີ / ຊື້ຂາດ ເປັນ currency (null = ຍັງບໍ່ໄດ້ຕັ້ງ).
 * ບໍລິສັດຖືແພັກເກດຢູ່ tbl_company.package_id; status 0 = ເຊົາຂາຍ (ບໍລິສັດທີ່ຖືຢູ່ແລ້ວ ຍັງໃຊ້ໄດ້ຕາມເດີມ)
 */
class Package extends Model {
  public _uuid!: number;
  public code!: string;
  public name_la!: string;
  public name_en!: string | null;
  public description!: string | null;
  public modules!: string | null;
  public max_users!: number | null;
  public max_employees!: number | null;
  public currency!: Currency;
  public price_month!: string | null;
  public price_year!: string | null;
  public price_once!: string | null;
  public sort!: number;
  public status!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

Package.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: { type: DataTypes.STRING(30), allowNull: false, unique: true },
    name_la: { type: DataTypes.STRING(100), allowNull: false },
    name_en: DataTypes.STRING(100),
    description: DataTypes.TEXT,
    modules: { type: DataTypes.TEXT, comment: "JSON array ຂອງລະຫັດໂມດູນ" },
    max_users: { type: DataTypes.INTEGER, comment: "null = ບໍ່ຈຳກັດ" },
    max_employees: { type: DataTypes.INTEGER, comment: "null = ບໍ່ຈຳກັດ" },
    currency: { type: DataTypes.STRING(3), allowNull: false, defaultValue: DEFAULT_CURRENCY, comment: "ສະກຸນຂອງ price_* (LAK | THB | USD | CNY)" },
    price_month: { type: DataTypes.DECIMAL(15, 2), comment: "ຕໍ່ເດືອນ — null = ຍັງບໍ່ໄດ້ຕັ້ງ" },
    price_year: { type: DataTypes.DECIMAL(15, 2), comment: "ຕໍ່ປີ — null = ຍັງບໍ່ໄດ້ຕັ້ງ" },
    price_once: { type: DataTypes.DECIMAL(15, 2), comment: "ຊື້ຂາດ (ບໍ່ມີວັນໝົດອາຍຸ) — null = ບໍ່ຂາຍແບບຊື້ຂາດ / ຍັງບໍ່ໄດ້ຕັ້ງ" },
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "Package", tableName: "tbl_package", timestamps: false },
);

autoSync(Package);
export default Package;
