import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import Partner from "./partner";
import Employee from "./employee";
import Users from "./userModel";
import Currency from "./currencyModel";

/**
 * CRM — ໃບສະເໜີລາຄາ ແລະ ການຕິດຕາມ (controllers/crm/crmController.ts):
 * - CrmQuote: ບ່ອນຕິດຕາມເອກະສານທີ່ສົ່ງໃຫ້ລູກຄ້າ (tbl_partner — ລາຍຊື່ດຽວກັບບັນຊີລູກໜີ້).
 *   ເນື້ອໃນ = ໄຟລ໌ Excel (.xlsx) ທີ່ຂຽນໃນລະບົບ — ຮູບແບບອິດສະລະ (file_name ຢູ່ private/crm-files).
 *   doc_type: 1 ໃບສະເໜີລາຄາ, 2 ໃບປະມູນ, 3 ໃບເກັບເງິນ, 4 ໃບສັ່ງຊື້, 9 ອື່ນໆ.
 *   total + currency_id = ມູນຄ່າທີ່ປ້ອນເອງ (ໄວ້ລວມຍອດໃນພາບລວມ — ລະບົບບໍ່ອ່ານຈາກ Excel).
 *   status: 1 ຮ່າງ, 2 ກຳລັງຕິດຕາມ (ສົ່ງແລ້ວ), 3 ປິດໄດ້ (ລູກຄ້າຕົກລົງ), 4 ຍົກເລີກ (ບໍ່ໄດ້), 5 ພັກຕິດຕາມ.
 *   next_follow_up = ມື້ນັດຕິດຕາມເທື່ອໜ້າ (ກຳລັງຕິດຕາມ) ຫຼື ມື້ກັບມາຕິດຕາມຄືນ (ພັກ) — ມື້ນັ້ນແຈ້ງເຕືອນເຈົ້າຂອງ + ຜູ້ຕິດຕາມ.
 *   owner_id = ພະນັກງານທີ່ຮັບຜິດຊອບ (ແຈ້ງເຕືອນໄປຫາພະນັກງານ); createdbyid = ຜູ້ໃຊ້ເວັບທີ່ສ້າງ.
 *   ເຫັນໄດ້: ຜູ້ສ້າງ, ເຈົ້າຂອງ, ຜູ້ຕິດຕາມ; ເຈົ້າຂອງບັນຊີບໍລິສັດ (type_user 1) ເຫັນທັງໝົດ
 * - CrmFollower: ຜູ້ຕິດຕາມນຳ (UNIQUE quote_id + employee_id)
 * - CrmActivity: ປະຫວັດການຕິດຕາມ. kind: call | meeting | email | message | visit | note (ຜູ້ໃຊ້ບັນທຶກ),
 *   create | send | status (ລະບົບບັນທຶກເອງ — status = ສະຖານະໃໝ່). outcome: 1 ດີ, 2 ລໍຖ້າ, 3 ບໍ່ດີ, 4 ບໍ່ຮັບສາຍ.
 *   user_id = ຜູ້ໃຊ້ເວັບທີ່ບັນທຶກ; employee_id = ພະນັກງານທີ່ບັນທຶກຈາກ app (crmAppController — user_id = ບັນຊີເວັບທີ່ຜູກໄວ້ ຖ້າມີ)
 */

const stamps = () => ({
  createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
});
const id = () => ({ type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true });

export class CrmQuote extends Model {
  public _uuid!: number;
  public quote_no!: string;
  public partner_id!: number;
  public contact_name!: string | null;
  public contact_phone!: string | null;
  public contact_email!: string | null;
  public title!: string;
  public quote_date!: string;
  public valid_until!: string | null;
  public doc_type!: number;
  public currency_id!: number | null;
  public total!: string | number;
  public note!: string | null;
  public file_name!: string | null;
  public file_size!: number | null;
  public file_at!: Date | null;
  public file_by!: number | null;
  public status!: number;
  public status_reason!: string | null;
  public status_at!: Date | null;
  public next_follow_up!: string | null;
  public sent_at!: Date | null;
  public last_activity_at!: Date | null;
  public owner_id!: number | null;
  public createdbyid!: number | null;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

CrmQuote.init(
  {
    _uuid: id(),
    quote_no: { type: DataTypes.STRING(40), allowNull: false },
    partner_id: { type: DataTypes.INTEGER, allowNull: false },
    contact_name: DataTypes.STRING(150),
    contact_phone: DataTypes.STRING(50),
    contact_email: DataTypes.STRING(150),
    title: { type: DataTypes.STRING(255), allowNull: false },
    quote_date: { type: DataTypes.DATEONLY, allowNull: false },
    valid_until: DataTypes.DATEONLY,
    doc_type: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    currency_id: DataTypes.INTEGER,
    total: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
    note: DataTypes.TEXT,
    file_name: DataTypes.STRING(120),
    file_size: DataTypes.INTEGER,
    file_at: DataTypes.DATE,
    file_by: DataTypes.INTEGER,
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    status_reason: DataTypes.STRING(500),
    status_at: DataTypes.DATE,
    next_follow_up: DataTypes.DATEONLY,
    sent_at: DataTypes.DATE,
    last_activity_at: DataTypes.DATE,
    owner_id: DataTypes.INTEGER,
    createdbyid: DataTypes.INTEGER,
    updatedbyid: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "CrmQuote", tableName: "tbl_crm_quote", timestamps: true }
);

export class CrmFollower extends Model {
  public _uuid!: number;
  public quote_id!: number;
  public employee_id!: number;
}

CrmFollower.init(
  {
    _uuid: id(),
    quote_id: { type: DataTypes.INTEGER, allowNull: false },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    ...stamps(),
  },
  { sequelize, modelName: "CrmFollower", tableName: "tbl_crm_follower", timestamps: true }
);

export class CrmActivity extends Model {
  public _uuid!: number;
  public quote_id!: number;
  public kind!: string;
  public note!: string | null;
  public outcome!: number | null;
  public status!: number | null;
  public happened_at!: Date;
  public next_follow_up!: string | null;
  public user_id!: number | null;
  public employee_id!: number | null;
  public createdAt!: Date;
}

CrmActivity.init(
  {
    _uuid: id(),
    quote_id: { type: DataTypes.INTEGER, allowNull: false },
    kind: { type: DataTypes.STRING(20), allowNull: false },
    note: DataTypes.TEXT,
    outcome: DataTypes.TINYINT,
    status: DataTypes.TINYINT,
    happened_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    next_follow_up: DataTypes.DATEONLY,
    user_id: DataTypes.INTEGER,
    employee_id: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "CrmActivity", tableName: "tbl_crm_activity", timestamps: true }
);

CrmQuote.belongsTo(Partner, { foreignKey: "partner_id", as: "partner", constraints: false });
CrmQuote.belongsTo(Employee, { foreignKey: "owner_id", as: "owner", constraints: false });
CrmQuote.belongsTo(Users, { foreignKey: "createdbyid", as: "creator", constraints: false });
CrmQuote.belongsTo(Currency, { foreignKey: "currency_id", targetKey: "_id", as: "currency", constraints: false });
CrmQuote.hasMany(CrmFollower, { foreignKey: "quote_id", as: "followers", constraints: false });
CrmQuote.hasMany(CrmActivity, { foreignKey: "quote_id", as: "activities", constraints: false });
CrmFollower.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
CrmActivity.belongsTo(Users, { foreignKey: "user_id", as: "user", constraints: false });
CrmActivity.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });

companyScoped(CrmQuote);
autoSync(CrmQuote);
companyScoped(CrmFollower);
autoSync(CrmFollower);
companyScoped(CrmActivity);
autoSync(CrmActivity);

export default CrmQuote;
