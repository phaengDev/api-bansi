import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";
import Employee from "./employee";

/**
 * ການເຂົ້າ-ອອກວຽກ — 1 ແຖວ ຕໍ່ ພະນັກງານ ຕໍ່ ວັນ (UNIQUE employee_id + work_date).
 * check_in / check_out ເປັນເວລາຈິງ (DATETIME), ພິກັດ + ໄລຍະຫ່າງຈາກບໍລິສັດ (ແມັດ) ເກັບໄວ້ກວດຄືນ.
 * late_minutes / early_minutes ຄິດຕອນບັນທຶກ ຈາກເວລາເຮັດວຽກຂອງມື້ນັ້ນ (ກະ / ສາຂາ / ບໍລິສັດ) ໃນຕອນນັ້ນ (ປ່ຽນເວລາພາຍຫຼັງ ປະຫວັດບໍ່ປ່ຽນ).
 * ກະຂ້າມທ່ຽງຄືນ: work_date = ມື້ເລີ່ມກະ, check_out ຢູ່ມື້ຖັດໄປ.
 * status: 1 ມາວຽກ, 2 ລາພັກ (ໄດ້ເງິນເດືອນ), 3 ລາພັກບໍ່ໄດ້ເງິນເດືອນ; source: 1 ສະແກນ (app), 2 HR ບັນທຶກ/ແກ້ໄຂ.
 * ລາເຄິ່ງມື້: half_leave 1 ລາເຄິ່ງເຊົ້າ / 2 ລາເຄິ່ງບ່າຍ, half_leave_status 2 | 3 (ໄດ້ / ບໍ່ໄດ້ເງິນເດືອນ) — ຕອນອະນຸມັດ status = ລາພັກ,
 * ສະແກນອີກເຄິ່ງແລ້ວ status = 1 (ມາຊ້າ/ອອກກ່ອນ ທຽບສະເພາະເຄິ່ງນັ້ນ); ຜ່ານມື້ໄປບໍ່ສະແກນ = ຂາດເຄິ່ງມື້ (workCalendar.dayStateOf)
 * ມື້ທີ່ມີຫຼາຍຊ່ວງ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ — workSchedule.blocksOf): parts = JSON ແຕ່ລະຊ່ວງ (ເວລາຂອງຊ່ວງ, ເຂົ້າ, ອອກ, ຊ້າ, ກ່ອນ —
 * dayParts.ts); check_in / check_out / late / early ຂອງແຖວ = ສະຫຼຸບ (ເຂົ້າທຳອິດ, ອອກຂອງຊ່ວງລ່າສຸດ, ລວມນາທີ) ໃຫ້ທຸກໜ້າເກົ່າໃຊ້ຄືເດີມ.
 * null = ມື້ປົກກະຕິ (1 ຊ່ວງ)
 */
class Attendance extends Model {
  public _uuid!: number;
  public employee_id!: number;
  public work_date!: string;
  public check_in!: Date | null;
  public check_out!: Date | null;
  public in_latitude!: string | null;
  public in_longitude!: string | null;
  public in_distance!: number | null;
  public in_accuracy!: number | null;
  public out_latitude!: string | null;
  public out_longitude!: string | null;
  public out_distance!: number | null;
  public out_accuracy!: number | null;
  public in_branch_id!: number | null;
  public out_branch_id!: number | null;
  public shift_id!: number | null;
  public late_minutes!: number;
  public early_minutes!: number;
  public status!: number;
  public source!: number;
  public note!: string | null;
  public half_leave!: number | null;
  public half_leave_status!: number | null;
  public parts!: string | null;
  public ot_skip!: number | null;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

Attendance.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    employee_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    work_date: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    check_in: DataTypes.DATE,
    check_out: DataTypes.DATE,
    in_latitude: DataTypes.DECIMAL(10, 7),
    in_longitude: DataTypes.DECIMAL(10, 7),
    in_distance: DataTypes.INTEGER,
    in_accuracy: DataTypes.INTEGER,
    out_latitude: DataTypes.DECIMAL(10, 7),
    out_longitude: DataTypes.DECIMAL(10, 7),
    out_distance: DataTypes.INTEGER,
    out_accuracy: DataTypes.INTEGER,
    /** ສາຂາທີ່ສະແກນເຂົ້າ / ອອກ (null = ສຳນັກງານໃຫຍ່ ຫຼື HR ບັນທຶກ) */
    in_branch_id: DataTypes.INTEGER,
    out_branch_id: DataTypes.INTEGER,
    /** ກະຂອງມື້ນັ້ນຕອນບັນທຶກ (null = ເວລາປົກກະຕິ) — ມາຊ້າ/ອອກກ່ອນ ຄິດຈາກກະນີ້ */
    shift_id: DataTypes.INTEGER,
    late_minutes: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    early_minutes: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    status: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    source: {
      type: DataTypes.TINYINT,
      allowNull: false,
      defaultValue: 1
    },
    note: DataTypes.STRING(255),
    /** ລາເຄິ່ງມື້ (null = ບໍ່ແມ່ນ): 1 ເຄິ່ງເຊົ້າ, 2 ເຄິ່ງບ່າຍ — ຈາກຄຳຂໍລາທີ່ອະນຸມັດ */
    half_leave: DataTypes.TINYINT,
    /** ເຄິ່ງທີ່ລາ ໄດ້ເງິນເດືອນ (2) ຫຼື ບໍ່ໄດ້ (3) */
    half_leave_status: DataTypes.TINYINT,
    /** ຊ່ວງຂອງມື້ທີ່ສະແກນຫຼາຍເທື່ອ (JSON — dayParts.ts); null = 1 ຊ່ວງ */
    parts: DataTypes.TEXT,
    /** 1 = ມາວຽກວັນພັກ ແຕ່ HR ໝາຍວ່າ "ບໍ່ແມ່ນ OT" — ບໍ່ຂຶ້ນລາຍການ ມາວຽກວັນພັກ ແຕ່ບໍ່ມີ OT ອີກ */
    ot_skip: DataTypes.TINYINT,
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
    modelName: "Attendance",
    tableName: "tbl_attendance",
    timestamps: true
  }
);

Attendance.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });

companyScoped(Attendance);
branchScoped(Attendance);
autoSync(Attendance);
export default Attendance;
