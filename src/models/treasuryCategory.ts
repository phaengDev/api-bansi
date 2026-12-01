import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import TypeAcount from "./typeAcount";

/**
 * ປະເພດບັນຊີເງິນຄັງຕາມຜັງບັນຊີທາງການ (ເຊັ່ນ 1021 ເງິນຝາກທະນາຄານເປັນເງິນກີບ, 1022 ເງິນຝາກທະນາຄານເປັນເງິນຕາຕ່າງປະເທດ) —
 * ບໍ່ຜູກສະກຸນເງິນ. ໂຄງສ້າງ 4 ຊັ້ນ:
 *   ໝວດ (tbl_type_account 102) → ປະເພດ (ຕາຕະລາງນີ້ 1022) → ສະກຸນເງິນ (tbl_type_treasury 10221 USD, 10222 THB)
 *   → ບັນຊີແທ້ (tbl_treasury_account 102211 BCEL USD, 102212 LDB USD)
 * ລະຫັດ = ລະຫັດຊັ້ນເທິງ + ເລກລຳດັບ, ອອກໃຫ້ເອງຕອນສ້າງ ແລະ ປ່ຽນບໍ່ໄດ້
 */
class TreasuryCategory extends Model {
  public _uuid!: number;
  /** ໝວດ (tbl_type_account) */
  public typeId!: number;
  public category_code!: string;
  public category_name!: string;
  public description!: string | null;
  public status!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

TreasuryCategory.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    typeId: { type: DataTypes.INTEGER, allowNull: false },
    category_code: { type: DataTypes.STRING(20), allowNull: false },
    category_name: { type: DataTypes.STRING(255), allowNull: false },
    description: { type: DataTypes.STRING(255), allowNull: true },
    status: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "TreasuryCategory", tableName: "tbl_treasury_category", timestamps: true }
);

TreasuryCategory.belongsTo(TypeAcount, { foreignKey: "typeId", as: "types", constraints: false });

companyScoped(TreasuryCategory);
autoSync(TreasuryCategory);
export default TreasuryCategory;
