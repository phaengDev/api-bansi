import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ລາຍໄດ້ເພີ່ມ — ລາຍການທີ່ແຕ່ລະບໍລິສັດຕັ້ງເອງ ແລະ ສິ່ງທີ່ແຕ່ລະຄົນໄດ້ໃນແຕ່ລະເດືອນ (ຫົວຂໍ້ ເງິນເຄສ: ລູກຄ້າໃຊ້ບໍລິການ, ແພັກແກັດ …):
 * - tbl_extra_pay_item: ຊື່ລາຍການ; grp = ຫົວຂໍ້ໃຫຍ່ (null = ບໍ່ມີ — ສະລິບໃສ່ໃຕ້ "ລາຍໄດ້ເພີ່ມ"); price = ລາຄາຕໍ່ 1 ທີ່ຕັ້ງໄວ້ (ກີບ, null = ບໍ່ຕັ້ງ)
 *   — ໃສ່ໃຫ້ກ່ອນຕອນປ້ອນ, ແກ້ໄດ້ ແລະ ປ່ຽນແລ້ວບໍ່ກະທົບຍອດທີ່ປ້ອນໄປແລ້ວ; taxable 1 = ຄິດອາກອນລາຍໄດ້, in_sso 1 = ນັບເຂົ້າຖານ ປກສ;
 *   status 0 = ປິດ (ບໍ່ໃຫ້ປ້ອນໃໝ່ — ຍອດທີ່ປ້ອນແລ້ວຍັງຢູ່)
 * - tbl_extra_pay: 1 ແຖວ = 1 ຄົນ + 1 ລາຍການ + 1 ເດືອນຂອງໃບເງິນເດືອນ (period): amount = price × qty (server ຄິດ), ບໍ່ແບ່ງຕາມມື້.
 *   ເກັບແຍກຈາກໃບເງິນເດືອນ — ປ້ອນກ່ອນ ຫຼື ຫຼັງສ້າງໃບກໍ່ໄດ້, ຄິດໄລ່ໃໝ່ / ລຶບໃບຮ່າງແລ້ວສ້າງຄືນ ຍອດຍັງຢູ່
 */
export class ExtraPayItem extends Model {
  public _uuid!: number;
  public name!: string;
  public grp!: string | null;
  public price!: string | null;
  public taxable!: number;
  public in_sso!: number;
  public sort!: number;
  public status!: number;
  public createdbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

ExtraPayItem.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    grp: DataTypes.STRING(100),
    price: DataTypes.DECIMAL(15, 2),
    taxable: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    in_sso: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "ExtraPayItem", tableName: "tbl_extra_pay_item", timestamps: true }
);

export class ExtraPay extends Model {
  public _uuid!: number;
  /** ເດືອນຂອງໃບເງິນເດືອນ "YYYY-MM" */
  public period!: string;
  public employee_id!: number;
  public item_id!: number;
  /** ລາຄາຕໍ່ 1 × ຈຳນວນ = amount (ປັດຕາມທົດສະນິຍົມຂອງສະກຸນ) */
  public price!: string;
  public qty!: string;
  public amount!: string;
  /** ສະກຸນຂອງຍອດ ຄືກັບ tbl_payroll.currency_id (null = ກີບ) — ບໍ່ກົງກັບສະກຸນຂອງໃບເງິນເດືອນ = ບໍ່ຈ່າຍ */
  public currency_id!: number | null;
  public createdbyid!: number | null;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

ExtraPay.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    period: { type: DataTypes.STRING(7), allowNull: false },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    item_id: { type: DataTypes.INTEGER, allowNull: false },
    price: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    qty: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 1 },
    amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    currency_id: DataTypes.INTEGER,
    createdbyid: DataTypes.INTEGER,
    updatedbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "ExtraPay", tableName: "tbl_extra_pay", timestamps: true }
);

companyScoped(ExtraPayItem);
companyScoped(ExtraPay);
autoSync(ExtraPayItem);
autoSync(ExtraPay);
