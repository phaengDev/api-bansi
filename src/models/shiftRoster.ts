import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";

/**
 * ຕາຕະລາງໝູນກະ — 1 ແຖວ ຕໍ່ ພະນັກງານ ຕໍ່ ວັນ (UNIQUE employee_id + work_date), ທັບກະປະຈຳຂອງພະນັກງານສະເພາະມື້ນັ້ນ:
 * shift_id = ກະຂອງມື້ນັ້ນ (ເຮັດວຽກ ເຖິງຈະກົງວັນພັກປະຈຳອາທິດ), null = ມື້ພັກ. ບໍ່ມີແຖວ = ຕາມກະປະຈຳ / ເວລາປົກກະຕິ.
 * ວັນພັກທົ່ວບໍລິສັດ (tbl_holiday) ຍັງເປັນວັນພັກສະເໝີ (ມາວຽກ = ມາເຮັດວຽກວັນພັກ ຄືເກົ່າ)
 */
class ShiftRoster extends Model {
  public _uuid!: number;
  public employee_id!: number;
  public work_date!: string;
  public shift_id!: number | null;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

ShiftRoster.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    work_date: { type: DataTypes.DATEONLY, allowNull: false },
    shift_id: DataTypes.INTEGER,
    updatedbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  {
    sequelize,
    modelName: "ShiftRoster",
    tableName: "tbl_shift_roster",
    timestamps: true,
  }
);

companyScoped(ShiftRoster);
branchScoped(ShiftRoster);
autoSync(ShiftRoster);
export default ShiftRoster;
