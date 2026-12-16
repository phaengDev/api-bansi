import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ຄຳແປຂໍ້ມູນຂອງບໍລິສັດ (AI) ສຳລັບແອັບພະນັກງານເມື່ອເລືອກພາສາ English / 中文 — POST /translate/me (translateController.ts).
 * 1 ແຖວ ຕໍ່ ບໍລິສັດ ຕໍ່ ພາສາ ຕໍ່ ຂໍ້ຄວາມລາວ: ແປເທື່ອດຽວ ທຸກຄົນໃນບໍລິສັດໃຊ້ຮ່ວມກັນ.
 * ຂໍ້ຄວາມຍາວສຸດ 600 ຕົວ (ແອັບບໍ່ສົ່ງຍາວກວ່ານັ້ນ) — unique ດ້ວຍ sha256 ຂອງຕົ້ນສະບັບ (TEXT ເຮັດ unique index ບໍ່ໄດ້)
 */
class Translation extends Model {
  public _uuid!: number;
  public lang!: string;
  public source_hash!: string;
  public source!: string;
  public text!: string;
  public createdAt!: Date;
  public updatedAt!: Date;
}

Translation.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    /** ພາສາປາຍທາງ: en | zh */
    lang: {
      type: DataTypes.STRING(8),
      allowNull: false
    },
    /** sha256 (hex) ຂອງ source */
    source_hash: {
      type: DataTypes.CHAR(64),
      allowNull: false
    },
    /** ຂໍ້ຄວາມພາສາລາວ (ຕົ້ນສະບັບ) */
    source: {
      type: DataTypes.TEXT,
      allowNull: false
    },
    /** ຄຳແປ */
    text: {
      type: DataTypes.TEXT,
      allowNull: false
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
    modelName: "Translation",
    tableName: "tbl_translation",
    timestamps: true,
    // company_id ມາຈາກ companyScoped (ສ້າງພ້ອມຕາຕະລາງ) — ສອງຄົນແປຂໍ້ຄວາມດຽວກັນພ້ອມກັນ = INSERT IGNORE ແຖວທີສອງ
    indexes: [{ unique: true, fields: ["company_id", "lang", "source_hash"] }]
  }
);

companyScoped(Translation);
autoSync(Translation);
export default Translation;
