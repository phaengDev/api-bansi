import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";

/**
 * ບັນຊີເຈົ້າຂອງລະບົບ (ຕາຕະລາງກາງ — ບໍ່ມີ company_id): ເຂົ້າ Ensure Line Office ເພື່ອຈັດການບໍລິສັດທີ່ຊື້ລະບົບ.
 * ແຍກຈາກ tbl_users (ບັນຊີຂອງແຕ່ລະບໍລິສັດ) — ບັນຊີບໍລິສັດເຂົ້າ office ບໍ່ໄດ້ ແລະ ບັນຊີນີ້ເຂົ້າຂໍ້ມູນບໍລິສັດບໍ່ໄດ້.
 * ບັນຊີທຳອິດສ້າງດ້ວຍ `npm run platform-admin -- <ເບີໂທ> "<ຊື່>"` (scripts/platformAdmin.ts); ຕໍ່ໄປສ້າງໃນ office ໄດ້
 */
class PlatformAdmin extends Model {
  public _uuid!: number;
  public name!: string;
  public phone!: string;
  public password!: string;
  public status!: number;
  public last_login_at!: Date | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

PlatformAdmin.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    phone: { type: DataTypes.STRING(20), allowNull: false, unique: true, comment: "ໃຊ້ເຂົ້າລະບົບ (ຕົວເລກ)" },
    password: { type: DataTypes.STRING, allowNull: false, comment: "bcrypt" },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1, comment: "1 ໃຊ້ງານ, 0 ປິດ" },
    last_login_at: { type: DataTypes.DATE },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "PlatformAdmin", tableName: "tbl_platform_admin", timestamps: false },
);

autoSync(PlatformAdmin);
export default PlatformAdmin;
