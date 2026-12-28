import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";

/**
 * ລິ້ງຕິດຕັ້ງແອັບພະນັກງານ (HR Dots) ທີ່ບໍ່ແມ່ນໄຟລ໌ APK — iPhone: ລິ້ງ TestFlight ຈົນກວ່າຈະຂຶ້ນ App Store ແລ້ວແປະລິ້ງໃໝ່ແທນ.
 * ຕາຕະລາງກາງຄື tbl_app_release (ແອັບອັນດຽວກັນທຸກບໍລິສັດ), 1 ແຖວຕໍ່ platform
 */
class AppLink extends Model {
  public platform!: string;
  public url!: string;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

AppLink.init(
  {
    /** ios */
    platform: {
      type: DataTypes.STRING(10),
      primaryKey: true
    },
    url: {
      type: DataTypes.STRING(300),
      allowNull: false
    },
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
    modelName: "AppLink",
    tableName: "tbl_app_link",
    timestamps: true
  }
);

autoSync(AppLink);
export default AppLink;
