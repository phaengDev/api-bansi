import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import District from "./district";

/**
 * ສາຂາຂອງບໍລິສັດ (ໃຊ້ເມື່ອເປີດ use_branches ໃນ tbl_account_setting) — ສຳນັກງານໃຫຍ່ = ຂໍ້ມູນບໍລິສັດເອງ (tbl_company),
 * ບໍ່ແມ່ນແຖວໃນນີ້: ພະນັກງານ branch_id = null ຢູ່ສຳນັກງານໃຫຍ່.
 * ແຕ່ລະສາຂາມີຈຸດສະແກນຂອງຕົນເອງ: ພິກັດ + scan_radius (ແມັດ), QR (scan_token — ສ້າງໃໝ່ = QR ເກົ່າໃຊ້ບໍ່ໄດ້), scan_require_qr.
 * ເວລາເຮັດວຽກ (ບໍ່ບັງຄັບ): work_start / work_end / break_* / days_off = null → ໃຊ້ເວລາຂອງບໍລິສັດ.
 * status 1 ເປີດ, 0 ປິດ (ພະນັກງານທີ່ຍັງຢູ່ສາຂານີ້ ສະແກນບໍ່ໄດ້ຈົນກວ່າຈະຍ້າຍ)
 */
class Branch extends Model {
  public _uuid!: number;
  public branch_code!: string;
  public name!: string;
  public phone!: string | null;
  public district_id!: number | null;
  public village!: string | null;
  public latitude!: string | null;
  public longitude!: string | null;
  public scan_radius!: number;
  public scan_require_qr!: number;
  public scan_token!: string | null;
  public scan_token_at!: Date | null;
  public work_start!: string | null;
  public work_end!: string | null;
  public break_start!: string | null;
  public break_end!: string | null;
  public days_off!: string | null;
  public sort!: number;
  public status!: number;
  public createdbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

Branch.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    branch_code: { type: DataTypes.STRING(20), allowNull: false },
    name: { type: DataTypes.STRING(150), allowNull: false },
    phone: DataTypes.STRING(30),
    district_id: DataTypes.INTEGER,
    village: DataTypes.STRING(150),
    latitude: DataTypes.DECIMAL(10, 7),
    longitude: DataTypes.DECIMAL(10, 7),
    scan_radius: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 50 },
    scan_require_qr: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    scan_token: DataTypes.STRING(64),
    scan_token_at: DataTypes.DATE,
    work_start: DataTypes.STRING(5),
    work_end: DataTypes.STRING(5),
    break_start: DataTypes.STRING(5),
    break_end: DataTypes.STRING(5),
    days_off: DataTypes.STRING(20),
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  {
    sequelize,
    modelName: "Branch",
    tableName: "tbl_branch",
    timestamps: true,
  }
);

Branch.belongsTo(District, { foreignKey: "district_id", as: "district", constraints: false });

companyScoped(Branch);
autoSync(Branch);
export default Branch;
