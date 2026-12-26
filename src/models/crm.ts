import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import Partner from "./partner";
import PartnerContact from "./partnerContact";
import Employee from "./employee";
import Users from "./userModel";
import Currency from "./currencyModel";

/**
 * CRM — ໃບສະເໜີລາຄາ ແລະ ການຕິດຕາມ (controllers/crm/crmController.ts):
 * - CrmQuote: ບ່ອນຕິດຕາມເອກະສານທີ່ສົ່ງໃຫ້ລູກຄ້າ (tbl_partner — ລາຍຊື່ດຽວກັບບັນຊີລູກໜີ້).
 *   contact_id = ຄົນທີ່ຕິດຕໍ່ໃນໃບນີ້ (PartnerContact); contact_* = ສຳເນົາຕອນເລືອກ — ສະແດງຂອງ contact_id ກ່ອນ (ແກ້ເບີໂທໃນລາຍຊື່ = ປ່ຽນທຸກໃບ),
 *   ບໍ່ມີ contact_id = ເບີຂອງບໍລິສັດ ຫຼື ຊື່ທີ່ພິມເອງໃນໃບລຸ້ນເກົ່າ.
 *   ຕົວເອກະສານເຮັດຢູ່ນອກລະບົບ — ອັບໂຫຼດໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າມາໄວ້ (CrmQuoteFile). file_name / file_size / file_at / file_by =
 *   ໄຟລ໌ Excel ຂອງລຸ້ນເກົ່າທີ່ຂຽນໃນລະບົບ: ບໍ່ຂຽນໃໝ່ແລ້ວ, ຍົກໄປເປັນ CrmQuoteFile ຕອນເປີດ server (crmFiles.backfillCrmFiles).
 *   doc_type_id = ປະເພດເອກະສານທີ່ບໍລິສັດຕັ້ງເອງ (CrmDocType); doc_type = ເລກເກົ່າໃຫ້ app: 1 ໃບສະເໜີລາຄາ, 2 ໃບປະມູນ, 3 ໃບເກັບເງິນ, 4 ໃບສັ່ງຊື້, 9 ອື່ນໆ.
 *   total + currency_id = ມູນຄ່າທີ່ປ້ອນເອງ (ໄວ້ລວມຍອດໃນພາບລວມ — ລະບົບບໍ່ອ່ານຈາກໄຟລ໌).
 *   status: 1 ຮ່າງ, 2 ກຳລັງຕິດຕາມ (ສົ່ງແລ້ວ), 3 ປິດໄດ້ (ລູກຄ້າຕົກລົງ), 4 ຍົກເລີກ (ບໍ່ໄດ້), 5 ພັກຕິດຕາມ.
 *   next_follow_up = ມື້ນັດຕິດຕາມເທື່ອໜ້າ (ກຳລັງຕິດຕາມ) ຫຼື ມື້ກັບມາຕິດຕາມຄືນ (ພັກ) — ມື້ນັ້ນແຈ້ງເຕືອນເຈົ້າຂອງ + ຜູ້ຕິດຕາມ.
 *   owner_id = ພະນັກງານທີ່ຮັບຜິດຊອບ (ແຈ້ງເຕືອນໄປຫາພະນັກງານ); createdbyid = ຜູ້ໃຊ້ເວັບທີ່ສ້າງ; team_id = ທີມຂາຍ (CrmTeam).
 *   ເຫັນໄດ້ (ເວັບ): ທຸກຄົນທີ່ມີເມນູ CRM ເຫັນທັງໝົດ; ຄົນທີ່ບໍ່ມີເມນູ ເຫັນສະເພາະທີ່ຕົນສ້າງ / ຮັບຜິດຊອບ / ຕິດຕາມ
 * - CrmQuoteFile: ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ — 1 ໃບມີໄດ້ຫຼາຍໄຟລ໌ (file_name = ຊື່ໃນ private/crm-files, original_name = ຊື່ຕອນອັບໂຫຼດ)
 * - CrmFollower: ຜູ້ຕິດຕາມນຳ (UNIQUE quote_id + employee_id)
 * - CrmActivity: ປະຫວັດການຕິດຕາມ. kind: call | meeting | email | message | visit | note (ຜູ້ໃຊ້ບັນທຶກ),
 *   create | send | status (ລະບົບບັນທຶກເອງ — status = ສະຖານະໃໝ່). outcome: 1 ດີ, 2 ລໍຖ້າ, 3 ບໍ່ດີ, 4 ບໍ່ຮັບສາຍ.
 *   user_id = ຜູ້ໃຊ້ເວັບທີ່ບັນທຶກ; employee_id = ພະນັກງານທີ່ບັນທຶກຈາກ app (crmAppController — user_id = ບັນຊີເວັບທີ່ຜູກໄວ້ ຖ້າມີ)
 * - CrmStageLog: ເສັ້ນທາງຂອງໃບ — 1 ແຖວ = 1 ຊ່ວງທີ່ໃບຢູ່ໃນສະຖານະໜຶ່ງ (ເຂົ້າ entered_at → ອອກ left_at; null = ຢູ່ຂັ້ນນີ້ປັດຈຸບັນ).
 *   from_status = ສະຖານະກ່ອນໜ້າ (null = ສ້າງໃໝ່); note = ເຫດຜົນ / ໝາຍເຫດຕອນຍ້າຍ; activity_id = ການຕິດຕາມທີ່ພາຍ້າຍເອງ
 *   (ຮ່າງ + ນັດມື້ = ກຳລັງຕິດຕາມ) — ລຶບການຕິດຕາມນັ້ນ = ຖອນການຍ້າຍ. ຂຽນຜ່ານ controllers/crm/crmStages.ts ເທົ່ານັ້ນ
 * - CrmProject: ໂປຣເຈັກ (ທໍ່ການຂາຍໜຶ່ງ) — ຜູ້ມີເມນູ CRM ສ້າງເອງໄດ້; is_default = ໂປຣເຈັກທົ່ວໄປຂອງບໍລິສັດ; status 1 ໃຊ້ຢູ່, 2 ປິດ
 * - CrmStage: ຂັ້ນຕອນຂອງໂປຣເຈັກ (ຊື່, ສີ, ລຳດັບ ຕັ້ງເອງ). status = ປະເພດ (ສະຖານະຫຼັກ 1–5 ຂອງໃບ); removed 1 = ລຶບແລ້ວ (ເກັບຊື່ໄວ້ໃຫ້ປະຫວັດ).
 *   quote.status = status ຂອງ quote.stage_id ສະເໝີ. status_at = ເຂົ້າສະຖານະຫຼັກ, stage_at = ເຂົ້າຂັ້ນປັດຈຸບັນ (controllers/crm/crmProjects.ts)
 * - CrmDocType: ປະເພດເອກະສານຂອງແຕ່ລະບໍລິສັດ (controllers/crm/crmDocTypes.ts)
 * - CrmTeam: ທີມຂາຍ — ຜູ້ມີເມນູ CRM ສ້າງເອງໄດ້. leader_id = ຫົວໜ້າທີມ (ພະນັກງານ); status 1 ໃຊ້ຢູ່, 2 ປິດ (ໃບເກົ່າຍັງຢູ່ໃນທີມ)
 * - CrmTeamMember: ສະມາຊິກທີມ (UNIQUE team_id + employee_id) — ຫົວໜ້າບໍ່ຕ້ອງຢູ່ໃນລາຍຊື່ນີ້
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
  public contact_id!: number | null;
  public contact_name!: string | null;
  public contact_position!: string | null;
  public contact_phone!: string | null;
  public contact_email!: string | null;
  public title!: string;
  public quote_date!: string;
  public valid_until!: string | null;
  public doc_type!: number;
  public doc_type_id!: number | null;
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
  public team_id!: number | null;
  public project_id!: number | null;
  public stage_id!: number | null;
  public stage_at!: Date | null;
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
    contact_id: DataTypes.INTEGER,
    contact_name: DataTypes.STRING(150),
    contact_position: DataTypes.STRING(100),
    contact_phone: DataTypes.STRING(50),
    contact_email: DataTypes.STRING(150),
    title: { type: DataTypes.STRING(255), allowNull: false },
    quote_date: { type: DataTypes.DATEONLY, allowNull: false },
    valid_until: DataTypes.DATEONLY,
    doc_type: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    doc_type_id: DataTypes.INTEGER,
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
    team_id: DataTypes.INTEGER,
    project_id: DataTypes.INTEGER,
    stage_id: DataTypes.INTEGER,
    stage_at: DataTypes.DATE,
    createdbyid: DataTypes.INTEGER,
    updatedbyid: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "CrmQuote", tableName: "tbl_crm_quote", timestamps: true }
);

export class CrmQuoteFile extends Model {
  public _uuid!: number;
  public quote_id!: number;
  public file_name!: string;
  public original_name!: string;
  public mime_type!: string | null;
  public file_size!: number;
  public user_id!: number | null;
  public createdAt!: Date;
}

CrmQuoteFile.init(
  {
    _uuid: id(),
    quote_id: { type: DataTypes.INTEGER, allowNull: false },
    file_name: { type: DataTypes.STRING(120), allowNull: false },
    original_name: { type: DataTypes.STRING(255), allowNull: false },
    mime_type: DataTypes.STRING(100),
    file_size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    user_id: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "CrmQuoteFile", tableName: "tbl_crm_quote_file", timestamps: true }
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

export class CrmStageLog extends Model {
  public _uuid!: number;
  public quote_id!: number;
  public status!: number;
  public from_status!: number | null;
  public stage_id!: number | null;
  public from_stage_id!: number | null;
  public entered_at!: Date;
  public left_at!: Date | null;
  public note!: string | null;
  public activity_id!: number | null;
  public user_id!: number | null;
  public employee_id!: number | null;
}

CrmStageLog.init(
  {
    _uuid: id(),
    quote_id: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.TINYINT, allowNull: false },
    from_status: DataTypes.TINYINT,
    stage_id: DataTypes.INTEGER,
    from_stage_id: DataTypes.INTEGER,
    entered_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    left_at: DataTypes.DATE,
    note: DataTypes.STRING(500),
    activity_id: DataTypes.INTEGER,
    user_id: DataTypes.INTEGER,
    employee_id: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "CrmStageLog", tableName: "tbl_crm_stage_log", timestamps: true }
);

export class CrmProject extends Model {
  public _uuid!: number;
  public name!: string;
  public note!: string | null;
  public color!: string | null;
  public is_default!: number;
  public status!: number;
  public createdbyid!: number | null;
  public updatedbyid!: number | null;
}

CrmProject.init(
  {
    _uuid: id(),
    name: { type: DataTypes.STRING(100), allowNull: false },
    note: DataTypes.STRING(500),
    color: DataTypes.STRING(20),
    is_default: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: DataTypes.INTEGER,
    updatedbyid: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "CrmProject", tableName: "tbl_crm_project", timestamps: true }
);

export class CrmStage extends Model {
  public _uuid!: number;
  public project_id!: number;
  public name!: string;
  public status!: number;
  public color!: string | null;
  public sort_order!: number;
  public removed!: number;
}

CrmStage.init(
  {
    _uuid: id(),
    project_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(60), allowNull: false },
    status: { type: DataTypes.TINYINT, allowNull: false },
    color: DataTypes.STRING(20),
    sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    removed: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    ...stamps(),
  },
  { sequelize, modelName: "CrmStage", tableName: "tbl_crm_stage", timestamps: true }
);

export class CrmDocType extends Model {
  public _uuid!: number;
  public code!: number | null;
  public name!: string;
  public icon!: string | null;
  public sort_order!: number;
  public removed!: number;
}

CrmDocType.init(
  {
    _uuid: id(),
    code: DataTypes.TINYINT,
    name: { type: DataTypes.STRING(100), allowNull: false },
    icon: DataTypes.STRING(50),
    sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    removed: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    ...stamps(),
  },
  { sequelize, modelName: "CrmDocType", tableName: "tbl_crm_doc_type", timestamps: true }
);

export class CrmTeam extends Model {
  public _uuid!: number;
  public name!: string;
  public note!: string | null;
  public color!: string | null;
  public leader_id!: number | null;
  public status!: number;
  public createdbyid!: number | null;
  public updatedbyid!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

CrmTeam.init(
  {
    _uuid: id(),
    name: { type: DataTypes.STRING(100), allowNull: false },
    note: DataTypes.STRING(500),
    color: DataTypes.STRING(20),
    leader_id: DataTypes.INTEGER,
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: DataTypes.INTEGER,
    updatedbyid: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "CrmTeam", tableName: "tbl_crm_team", timestamps: true }
);

export class CrmTeamMember extends Model {
  public _uuid!: number;
  public team_id!: number;
  public employee_id!: number;
}

CrmTeamMember.init(
  {
    _uuid: id(),
    team_id: { type: DataTypes.INTEGER, allowNull: false },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    ...stamps(),
  },
  { sequelize, modelName: "CrmTeamMember", tableName: "tbl_crm_team_member", timestamps: true }
);

CrmQuote.belongsTo(Partner, { foreignKey: "partner_id", as: "partner", constraints: false });
CrmQuote.belongsTo(PartnerContact, { foreignKey: "contact_id", as: "contact", constraints: false });
CrmQuote.belongsTo(CrmTeam, { foreignKey: "team_id", as: "team", constraints: false });
CrmQuote.hasMany(CrmStageLog, { foreignKey: "quote_id", as: "stages", constraints: false });
CrmQuote.belongsTo(CrmDocType, { foreignKey: "doc_type_id", as: "doc", constraints: false });
CrmQuote.belongsTo(CrmProject, { foreignKey: "project_id", as: "project", constraints: false });
CrmQuote.belongsTo(CrmStage, { foreignKey: "stage_id", as: "stage", constraints: false });
CrmStageLog.belongsTo(CrmStage, { foreignKey: "stage_id", as: "stage", constraints: false });
CrmStageLog.belongsTo(CrmStage, { foreignKey: "from_stage_id", as: "from_stage", constraints: false });
CrmQuote.hasMany(CrmQuoteFile, { foreignKey: "quote_id", as: "files", constraints: false });
CrmQuoteFile.belongsTo(Users, { foreignKey: "user_id", as: "user", constraints: false });
CrmStageLog.belongsTo(Users, { foreignKey: "user_id", as: "user", constraints: false });
CrmStageLog.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
CrmTeam.belongsTo(Employee, { foreignKey: "leader_id", as: "leader", constraints: false });
CrmTeam.hasMany(CrmTeamMember, { foreignKey: "team_id", as: "members", constraints: false });
CrmTeamMember.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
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
companyScoped(CrmQuoteFile);
autoSync(CrmQuoteFile);
companyScoped(CrmFollower);
autoSync(CrmFollower);
companyScoped(CrmActivity);
autoSync(CrmActivity);
companyScoped(CrmStageLog);
autoSync(CrmStageLog);
companyScoped(CrmProject);
autoSync(CrmProject);
companyScoped(CrmStage);
autoSync(CrmStage);
companyScoped(CrmDocType);
autoSync(CrmDocType);
companyScoped(CrmTeam);
autoSync(CrmTeam);
companyScoped(CrmTeamMember);
autoSync(CrmTeamMember);

export default CrmQuote;
