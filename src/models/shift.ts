import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ກະເຮັດວຽກ (ໃຊ້ເມື່ອເປີດ use_shifts ໃນ tbl_account_setting) — ເວລາ "HH:mm":
 * work_end ກ່ອນ/ເທົ່າ work_start = ກະຂ້າມທ່ຽງຄືນ (ເຊັ່ນ 22:00–06:00: ອອກວຽກມື້ຖັດໄປ, ນັບເປັນມື້ທີ່ເລີ່ມກະ).
 * break_* = ເວລາພັກ (ບໍ່ບັງຄັບ, ຢູ່ພາຍໃນກະ — ຫຼັງທ່ຽງຄືນໄດ້). days_off = ວັນພັກປະຈຳອາທິດຂອງຄົນທີ່ຢູ່ກະນີ້ປະຈຳ
 * ("6,0"; null = ຕາມສາຂາ / ບໍລິສັດ) — ຕາຕະລາງກະ (tbl_shift_roster) ທັບໄດ້ສະເໝີ.
 * weekly_off = ພັກໝູນ: ຈຳນວນມື້ພັກຕໍ່ອາທິດ (ຈັນ–ອາທິດ) ທີ່ຫົວໜ້າໝາຍເອງໃນຕາຕະລາງກະ (ໂຮງໝໍ, ຄລິນິກ) — ມີຄ່າ = days_off "" (ບໍ່ມີວັນພັກປະຈຳ,
 * ທຸກມື້ເປັນມື້ເຮັດວຽກຈົນກວ່າຈະໝາຍພັກ); ໃຊ້ເປັນເປົ້າໝາຍຂອງຕົວນັບມື້ພັກໃນຕາຕະລາງ ແລະ ສະແດງໃນ app. null = ບໍ່ແມ່ນກະພັກໝູນ.
 * allowance = ເງິນອຸດໜູນກະ (ກີບ) ຕໍ່ມື້ທີ່ມາວຽກໃນກະນີ້ — ເຂົ້າໃບເງິນເດືອນເອງ (0 = ບໍ່ມີ).
 * split = ກະແບ່ງ 2 ຊ່ວງ (ເຊັ່ນ 07:00–11:00 + 17:00–21:00): ເວລາພັກແບ່ງມື້ເປັນ 2 ຊ່ວງ ສະແກນເຂົ້າ-ອອກແຍກກັນ (4 ເທື່ອ),
 *   ມາຊ້າ / ອອກກ່ອນ ທຽບແຕ່ລະຊ່ວງ, ນັບເປັນ 1 ມື້; ຂາດ 1 ຊ່ວງ = ຂາດເຄິ່ງມື້ (workSchedule.blocksOf). ຕ້ອງມີເວລາພັກ
 * color = ສີຂອງກະໃນຕາຕະລາງ (#rrggbb). status 1 ເປີດ, 0 ປິດ (ເລືອກໃໝ່ບໍ່ໄດ້ ແຕ່ປະຫວັດ/ຕາຕະລາງເກົ່າຍັງໃຊ້ໄດ້)
 */
class Shift extends Model {
  public _uuid!: number;
  public code!: string;
  public name!: string;
  public color!: string | null;
  public work_start!: string;
  public work_end!: string;
  public break_start!: string | null;
  public break_end!: string | null;
  public days_off!: string | null;
  public weekly_off!: number | null;
  public allowance!: string;
  public split!: number;
  public sort!: number;
  public status!: number;
  public createdbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

Shift.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: { type: DataTypes.STRING(10), allowNull: false },
    name: { type: DataTypes.STRING(100), allowNull: false },
    color: DataTypes.STRING(7),
    work_start: { type: DataTypes.STRING(5), allowNull: false },
    work_end: { type: DataTypes.STRING(5), allowNull: false },
    break_start: DataTypes.STRING(5),
    break_end: DataTypes.STRING(5),
    days_off: DataTypes.STRING(20),
    weekly_off: DataTypes.TINYINT,
    allowance: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    split: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  {
    sequelize,
    modelName: "Shift",
    tableName: "tbl_shift",
    timestamps: true,
  }
);

companyScoped(Shift);
autoSync(Shift);
export default Shift;
