import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ການໃຊ້ຜູ້ຊ່ວຍ AI ຂອງເວັບ (Claude) ແຕ່ລະມື້ — 1 ແຖວ ຕໍ່ ບັນຊີຜູ້ໃຊ້ (tbl_users) ຕໍ່ ມື້.
 * ຈຳກັດຈຳນວນຄຳຖາມຕໍ່ຄົນ (AI_WEB_DAILY_LIMIT) ແລະ ຕໍ່ບໍລິສັດ (AI_COMPANY_DAILY_LIMIT), ນັບ token ໄວ້ຄິດຄ່າໃຊ້ຈ່າຍ.
 * app ພະນັກງານນັບແຍກຢູ່ tbl_ai_usage (ຕໍ່ພະນັກງານ)
 */
class AiWebUsage extends Model {
  public _uuid!: number;
  public user_id!: number;
  public usage_date!: string;
  public requests!: number;
  public input_tokens!: number;
  public output_tokens!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

AiWebUsage.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    user_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    usage_date: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    requests: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    /** ລວມ token ທີ່ອ່ານຈາກ cache — ຄ່າໃຊ້ຈ່າຍໂດຍປະມານ */
    input_tokens: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    /** ລວມ token ຂອງການຄິດ (thinking) */
    output_tokens: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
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
    modelName: "AiWebUsage",
    tableName: "tbl_ai_web_usage",
    timestamps: true,
    indexes: [{ fields: ["user_id", "usage_date"] }]
  }
);

companyScoped(AiWebUsage);
autoSync(AiWebUsage);
export default AiWebUsage;
