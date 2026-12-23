import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";

/**
 * ກະເພີ່ມ — ເຮັດ 2 ກະໃນມື້ດຽວ (ບໍ່ແມ່ນ OT, ເຊັ່ນ ເຮັດແທນຄົນອື່ນ): 1 ແຖວ ຕໍ່ ຄົນ ຕໍ່ ມື້ (UNIQUE employee_id + work_date),
 * ນອກຈາກກະຫຼັກຂອງມື້ (ຕາຕະລາງກະ / ກະປະຈຳ / ເວລາປົກກະຕິ). ໃຊ້ໄດ້ສະເພາະມື້ເຮັດວຽກ ແລະ ເວລາບໍ່ທັບກັບກະຫຼັກ (shiftController.saveRoster).
 * ສະແກນເຂົ້າ-ອອກແຍກ (ຊ່ວງຂອງມື້ — workSchedule.blocksOf). ເງິນ = ຄ່າແຮງຕໍ່ຊົ່ວໂມງ × ຊົ່ວໂມງຂອງກະ (100%) + ເງິນອຸດໜູນຂອງກະ —
 * ສະເພາະກະທີ່ມາເຮັດແທ້ (ສະແກນເຂົ້າ ແລະ ອອກ). ມື້ທີ່ກະຫຼັກກາຍເປັນມື້ພັກ = ກະເພີ່ມບໍ່ນັບ (ລຶບອອກຕອນບັນທຶກຕາຕະລາງ)
 */
class ShiftExtra extends Model {
  public _uuid!: number;
  public employee_id!: number;
  public work_date!: string;
  public shift_id!: number;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

ShiftExtra.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    work_date: { type: DataTypes.DATEONLY, allowNull: false },
    shift_id: { type: DataTypes.INTEGER, allowNull: false },
    updatedbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  {
    sequelize,
    modelName: "ShiftExtra",
    tableName: "tbl_shift_extra",
    timestamps: true,
  }
);

companyScoped(ShiftExtra);
branchScoped(ShiftExtra);
autoSync(ShiftExtra);
export default ShiftExtra;
