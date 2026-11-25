import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import TypeTreasury from "./typeTreasury";
import Banks from "./bankModel";
class TreasuryAccount extends Model {
  public _uuid!: number;
  public type_treasuryid!: number;
  /** ລະຫັດບັນຊີ = ລະຫັດປະເພດ + ເລກລຳດັບ (1021 → 10211, 10212…) — ອອກໃຫ້ເອງຕອນສ້າງ, ປ່ຽນບໍ່ໄດ້ */
  public account_code!: string | null;
  public bankId!: number | null;
  public acountName!: string;
  public acount_number!: string;
  public balance_treasury!: number;
  public balance_unable!: number;
  public status!: number;
  /** ລຳດັບໃນກຸ່ມ (ໜ້າ ເງິນສົດ ແລະ ທະນາຄານ — ລາກຍ້າຍບັດ) ແລະ ໃນລາຍການເລືອກບັນຊີ; ເທົ່າກັນ = ຕາມລຳດັບທີ່ສ້າງ */
  public sort!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

TreasuryAccount.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    type_treasuryid: DataTypes.INTEGER,
    account_code: DataTypes.STRING(30),
    bankId: DataTypes.INTEGER || null,
    acountName: DataTypes.STRING,
    acount_number: DataTypes.STRING,
    balance_treasury: DataTypes.INTEGER,
    balance_unable: DataTypes.INTEGER,
   status: {
      type: DataTypes.INTEGER,
      defaultValue: 1
    },
    sort: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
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
    modelName: "TreasuryAccount",
    tableName: "tbl_treasury_account",
    timestamps: true,
  }
);

TreasuryAccount.belongsTo(TypeTreasury, { foreignKey: "type_treasuryid",as:"treasury" });
TreasuryAccount.belongsTo(Banks, { foreignKey: "bankId",as:"banks" });
companyScoped(TreasuryAccount);
autoSync(TreasuryAccount);
export default TreasuryAccount;
