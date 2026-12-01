import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import Currency from "./currencyModel";
import TypeAcount from "./typeAcount";
import TreasuryCategory from "./treasuryCategory";

/**
 * ຊັ້ນສະກຸນເງິນຂອງປະເພດບັນຊີເງິນຄັງ (ເຊັ່ນ 10221 ເງິນຝາກທະນາຄານເປັນເງິນຕາຕ່າງປະເທດ ໂດລາ) — ຢູ່ພາຍໃຕ້ປະເພດ
 * (tbl_treasury_category, categoryId) ແລະ ບັນຊີແທ້ (tbl_treasury_account) ຢູ່ພາຍໃຕ້ມັນ.
 * typeId = ໝວດ (ຄືກັບຂອງປະເພດ) — ເກັບໄວ້ນຳ ເພາະຫຼາຍບ່ອນອ່ານໝວດ (ເງິນສົດ / ທະນາຄານ) ຜ່ານມັນ
 */
class TypeTreasury extends Model {
  public _uuid!: number;
  public typeId!: number;
  /** ປະເພດ (tbl_treasury_category) — null = ຂໍ້ມູນເກົ່າທີ່ຍັງບໍ່ໄດ້ຈັດເຂົ້າປະເພດ */
  public categoryId!: number | null;
  public currencyId!: number;
  public treasury_code!: string;
  public treasury_name!: string;
  public description!: string;
  public status!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

TypeTreasury.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    typeId: DataTypes.INTEGER,
    categoryId: { type: DataTypes.INTEGER, allowNull: true },
    currencyId: DataTypes.INTEGER,
    treasury_code: DataTypes.STRING,
    treasury_name: DataTypes.STRING,
    description: DataTypes.STRING,
   status: {
      type: DataTypes.INTEGER,
      defaultValue: 1
    },
    createdAt:{
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    }
  },
  {
    sequelize,
    modelName: "TypeTreasury",
    tableName: "tbl_type_treasury",
    timestamps: true,
  }
);

TypeTreasury.belongsTo(Currency, { foreignKey: "currencyId", as: "currency" });
TypeTreasury.belongsTo(TypeAcount, { foreignKey: "typeId", as: "types" });
TypeTreasury.belongsTo(TreasuryCategory, { foreignKey: "categoryId", as: "category", constraints: false });
TreasuryCategory.hasMany(TypeTreasury, { foreignKey: "categoryId", as: "currencies", constraints: false });

companyScoped(TypeTreasury);
autoSync(TypeTreasury);
export default TypeTreasury;
