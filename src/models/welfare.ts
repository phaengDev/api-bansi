import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ສະຫວັດດີການ — ເຂົ້າໃບເງິນເດືອນເອງ ຄືເງິນອຸດໜູນລາຍເດືອນ (controllers/hr/payTerms.ts):
 * - tbl_welfare_item: ລາຍການກາງຂອງທັງລະບົບ (ບໍ່ມີ company_id) — ເຈົ້າຂອງລະບົບບັນທຶກເອງໃນຖານຂໍ້ມູນ, ບໍ່ມີຟອມ.
 *   name_la ຕ້ອງມີ (name_en / name_cn ບໍ່ບັງຄັບ); grp = ຊື່ກຸ່ມ: ລາຍການທີ່ grp ດຽວກັນ ພະນັກງານ 1 ຄົນໄດ້ອັນດຽວ
 *   (ເຊັ່ນ ຄ່າໂຮງຮຽນລູກ 1 / 2 / 3 ຄົນ); taxable 1 = ຄິດອາກອນລາຍໄດ້, in_sso 1 = ນັບເຂົ້າຖານ ປກສ;
 *   sort = ລຳດັບສະແດງ; status 0 = ປິດ (ບໍ່ສະແດງ ແລະ ບໍ່ຈ່າຍອີກ)
 * - tbl_employee_welfare: ຍອດຕໍ່ເດືອນຂອງແຕ່ລະຄົນທີ່ບໍລິສັດຕັ້ງ, ມີວັນເລີ່ມ–ສິ້ນສຸດ (end_date null = ຍັງໃຊ້ຢູ່);
 *   ປ່ຽນຍອດ = ປິດແຖວເກົ່າ ແລ້ວເປີດແຖວໃໝ່ຕັ້ງແຕ່ວັນມີຜົນ. ຄົນທີ່ບໍ່ມີແຖວ = ບໍ່ໄດ້ຮັບລາຍການນັ້ນ
 */

export class WelfareItem extends Model {
  public _uuid!: number;
  public name_la!: string;
  public name_en!: string | null;
  public name_cn!: string | null;
  public grp!: string | null;
  public taxable!: number;
  public in_sso!: number;
  public sort!: number;
  public status!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

WelfareItem.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name_la: { type: DataTypes.STRING(150), allowNull: false },
    name_en: DataTypes.STRING(150),
    name_cn: DataTypes.STRING(150),
    grp: DataTypes.STRING(100),
    taxable: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    in_sso: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "WelfareItem", tableName: "tbl_welfare_item", timestamps: true }
);

export class EmployeeWelfare extends Model {
  public _uuid!: number;
  public employee_id!: number;
  public item_id!: number;
  public amount!: string;
  /** ສະກຸນຂອງຍອດ = ສະກຸນເງິນເດືອນຂອງຄົນນີ້ຕອນເລີ່ມ (null = ຕາມບໍລິສັດ) — ບໍ່ກົງກັບໃບເງິນເດືອນ = ບໍ່ຈ່າຍ */
  public currency_id!: number | null;
  public start_date!: string;
  public end_date!: string | null;
  public note!: string | null;
  public createdbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

EmployeeWelfare.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    item_id: { type: DataTypes.INTEGER, allowNull: false },
    amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    currency_id: DataTypes.INTEGER,
    start_date: { type: DataTypes.DATEONLY, allowNull: false },
    end_date: DataTypes.DATEONLY,
    note: DataTypes.STRING(255),
    createdbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "EmployeeWelfare", tableName: "tbl_employee_welfare", timestamps: true }
);

EmployeeWelfare.belongsTo(WelfareItem, { foreignKey: "item_id", as: "item", constraints: false });

companyScoped(EmployeeWelfare);
autoSync(WelfareItem);
autoSync(EmployeeWelfare);
