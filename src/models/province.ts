import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";

/** ແຂວງ — ຂໍ້ມູນຕັ້ງຕົ້ນ 18 ແຂວງ ໃສ່ໃຫ້ຕອນເປີດ server (utils/seedDefaults.ts, utils/laoAddress.ts) */
class Province extends Model {
  public _uuid!: number;
  public province_name!: string;
  public province_name_en!: string | null;
  public province_name_cn!: string | null;
}

Province.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true
    },
    province_name: {
      type: DataTypes.STRING(150),
      allowNull: false
    },
    /** ຊື່ອັງກິດ / ຈີນ — DB ເກົ່າ ເຕີມໃຫ້ຕອນເປີດ server (seedDefaults) */
    province_name_en: DataTypes.STRING(150),
    province_name_cn: DataTypes.STRING(150),
  },
  {
    sequelize,
    modelName: "Province",
    tableName: "tbl_province",
    timestamps: false
  }
);

autoSync(Province);
export default Province;
