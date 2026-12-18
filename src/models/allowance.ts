import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ເງິນອຸດໜູນ — ປະເພດ, ຈຳນວນຕາມຕຳແໜ່ງ ແລະ ຈຳນວນລາຍຄົນ (ໃບເງິນເດືອນຄິດໃຫ້ເອງ — controllers/hr/payTerms.ts):
 * - tbl_allowance_type: basis 1 = ລາຍເດືອນ (ແບ່ງຕາມມື້ເຮັດວຽກທີ່ເປັນພະນັກງານ), 2 = ຕໍ່ມື້ທີ່ມາວຽກ;
 *   taxable 1 = ຄິດອາກອນລາຍໄດ້, in_sso 1 = ນັບເຂົ້າຖານ ປກສ; status 0 = ປິດ (ບໍ່ຈ່າຍອີກ)
 * - tbl_position_allowance: ຈຳນວນຂອງແຕ່ລະປະເພດຕາມຕຳແໜ່ງ — ເລື່ອນຕຳແໜ່ງ = ໄດ້ຈຳນວນຂອງຕຳແໜ່ງໃໝ່ເອງ
 * - tbl_employee_allowance: ຈຳນວນລາຍຄົນມີວັນເລີ່ມ–ສິ້ນສຸດ (end_date null = ຍັງໃຊ້ຢູ່) — ທັບຈຳນວນຂອງຕຳແໜ່ງ
 *   ສຳລັບປະເພດນັ້ນ (0 = ບໍ່ໄດ້ຮັບ); ປ່ຽນຈຳນວນ = ປິດແຖວເກົ່າ ແລ້ວເປີດແຖວໃໝ່ຕັ້ງແຕ່ວັນມີຜົນ
 */
export const ALLOWANCE_MONTHLY = 1;
export const ALLOWANCE_PER_DAY = 2;

export class AllowanceType extends Model {
  public _uuid!: number;
  public name!: string;
  public basis!: number;
  public taxable!: number;
  public in_sso!: number;
  public sort!: number;
  public status!: number;
  public createdbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

AllowanceType.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    basis: { type: DataTypes.TINYINT, allowNull: false, defaultValue: ALLOWANCE_MONTHLY },
    taxable: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    in_sso: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "AllowanceType", tableName: "tbl_allowance_type", timestamps: true }
);

export class PositionAllowance extends Model {
  public _uuid!: number;
  public position_id!: number;
  public type_id!: number;
  public amount!: string;
  public createdAt!: Date;
  public updatedAt!: Date;
}

PositionAllowance.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    position_id: { type: DataTypes.INTEGER, allowNull: false },
    type_id: { type: DataTypes.INTEGER, allowNull: false },
    amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "PositionAllowance", tableName: "tbl_position_allowance", timestamps: true }
);

export class EmployeeAllowance extends Model {
  public _uuid!: number;
  public employee_id!: number;
  public type_id!: number;
  public amount!: string;
  /** ສະກຸນຂອງຈຳນວນ = ສະກຸນເງິນເດືອນຂອງຄົນນີ້ຕອນເລີ່ມ (null = ຕາມບໍລິສັດ) — ສະກຸນບໍ່ກົງກັບໃບເງິນເດືອນ = ບໍ່ຈ່າຍ */
  public currency_id!: number | null;
  public start_date!: string;
  public end_date!: string | null;
  public note!: string | null;
  public createdbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

EmployeeAllowance.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    type_id: { type: DataTypes.INTEGER, allowNull: false },
    amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    currency_id: DataTypes.INTEGER,
    start_date: { type: DataTypes.DATEONLY, allowNull: false },
    end_date: DataTypes.DATEONLY,
    note: DataTypes.STRING(255),
    createdbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "EmployeeAllowance", tableName: "tbl_employee_allowance", timestamps: true }
);

PositionAllowance.belongsTo(AllowanceType, { foreignKey: "type_id", as: "type", constraints: false });
EmployeeAllowance.belongsTo(AllowanceType, { foreignKey: "type_id", as: "type", constraints: false });

companyScoped(AllowanceType);
companyScoped(PositionAllowance);
companyScoped(EmployeeAllowance);
autoSync(AllowanceType);
autoSync(PositionAllowance);
autoSync(EmployeeAllowance);
