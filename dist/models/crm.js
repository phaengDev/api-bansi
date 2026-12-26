"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CrmTeamMember = exports.CrmTeam = exports.CrmDocType = exports.CrmStage = exports.CrmProject = exports.CrmStageLog = exports.CrmActivity = exports.CrmFollower = exports.CrmQuoteFile = exports.CrmQuote = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const partner_1 = __importDefault(require("./partner"));
const partnerContact_1 = __importDefault(require("./partnerContact"));
const employee_1 = __importDefault(require("./employee"));
const userModel_1 = __importDefault(require("./userModel"));
const currencyModel_1 = __importDefault(require("./currencyModel"));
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
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
});
const id = () => ({ type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
class CrmQuote extends sequelize_1.Model {
}
exports.CrmQuote = CrmQuote;
CrmQuote.init({
    _uuid: id(),
    quote_no: { type: sequelize_1.DataTypes.STRING(40), allowNull: false },
    partner_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    contact_id: sequelize_1.DataTypes.INTEGER,
    contact_name: sequelize_1.DataTypes.STRING(150),
    contact_position: sequelize_1.DataTypes.STRING(100),
    contact_phone: sequelize_1.DataTypes.STRING(50),
    contact_email: sequelize_1.DataTypes.STRING(150),
    title: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    quote_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    valid_until: sequelize_1.DataTypes.DATEONLY,
    doc_type: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    doc_type_id: sequelize_1.DataTypes.INTEGER,
    currency_id: sequelize_1.DataTypes.INTEGER,
    total: { type: sequelize_1.DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
    note: sequelize_1.DataTypes.TEXT,
    file_name: sequelize_1.DataTypes.STRING(120),
    file_size: sequelize_1.DataTypes.INTEGER,
    file_at: sequelize_1.DataTypes.DATE,
    file_by: sequelize_1.DataTypes.INTEGER,
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    status_reason: sequelize_1.DataTypes.STRING(500),
    status_at: sequelize_1.DataTypes.DATE,
    next_follow_up: sequelize_1.DataTypes.DATEONLY,
    sent_at: sequelize_1.DataTypes.DATE,
    last_activity_at: sequelize_1.DataTypes.DATE,
    owner_id: sequelize_1.DataTypes.INTEGER,
    team_id: sequelize_1.DataTypes.INTEGER,
    project_id: sequelize_1.DataTypes.INTEGER,
    stage_id: sequelize_1.DataTypes.INTEGER,
    stage_at: sequelize_1.DataTypes.DATE,
    createdbyid: sequelize_1.DataTypes.INTEGER,
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmQuote", tableName: "tbl_crm_quote", timestamps: true });
class CrmQuoteFile extends sequelize_1.Model {
}
exports.CrmQuoteFile = CrmQuoteFile;
CrmQuoteFile.init({
    _uuid: id(),
    quote_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    file_name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    original_name: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    mime_type: sequelize_1.DataTypes.STRING(100),
    file_size: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    user_id: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmQuoteFile", tableName: "tbl_crm_quote_file", timestamps: true });
class CrmFollower extends sequelize_1.Model {
}
exports.CrmFollower = CrmFollower;
CrmFollower.init({
    _uuid: id(),
    quote_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmFollower", tableName: "tbl_crm_follower", timestamps: true });
class CrmActivity extends sequelize_1.Model {
}
exports.CrmActivity = CrmActivity;
CrmActivity.init({
    _uuid: id(),
    quote_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    kind: { type: sequelize_1.DataTypes.STRING(20), allowNull: false },
    note: sequelize_1.DataTypes.TEXT,
    outcome: sequelize_1.DataTypes.TINYINT,
    status: sequelize_1.DataTypes.TINYINT,
    happened_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    next_follow_up: sequelize_1.DataTypes.DATEONLY,
    user_id: sequelize_1.DataTypes.INTEGER,
    employee_id: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmActivity", tableName: "tbl_crm_activity", timestamps: true });
class CrmStageLog extends sequelize_1.Model {
}
exports.CrmStageLog = CrmStageLog;
CrmStageLog.init({
    _uuid: id(),
    quote_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false },
    from_status: sequelize_1.DataTypes.TINYINT,
    stage_id: sequelize_1.DataTypes.INTEGER,
    from_stage_id: sequelize_1.DataTypes.INTEGER,
    entered_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    left_at: sequelize_1.DataTypes.DATE,
    note: sequelize_1.DataTypes.STRING(500),
    activity_id: sequelize_1.DataTypes.INTEGER,
    user_id: sequelize_1.DataTypes.INTEGER,
    employee_id: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmStageLog", tableName: "tbl_crm_stage_log", timestamps: true });
class CrmProject extends sequelize_1.Model {
}
exports.CrmProject = CrmProject;
CrmProject.init({
    _uuid: id(),
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    note: sequelize_1.DataTypes.STRING(500),
    color: sequelize_1.DataTypes.STRING(20),
    is_default: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmProject", tableName: "tbl_crm_project", timestamps: true });
class CrmStage extends sequelize_1.Model {
}
exports.CrmStage = CrmStage;
CrmStage.init({
    _uuid: id(),
    project_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    name: { type: sequelize_1.DataTypes.STRING(60), allowNull: false },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false },
    color: sequelize_1.DataTypes.STRING(20),
    sort_order: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    removed: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmStage", tableName: "tbl_crm_stage", timestamps: true });
class CrmDocType extends sequelize_1.Model {
}
exports.CrmDocType = CrmDocType;
CrmDocType.init({
    _uuid: id(),
    code: sequelize_1.DataTypes.TINYINT,
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    icon: sequelize_1.DataTypes.STRING(50),
    sort_order: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    removed: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmDocType", tableName: "tbl_crm_doc_type", timestamps: true });
class CrmTeam extends sequelize_1.Model {
}
exports.CrmTeam = CrmTeam;
CrmTeam.init({
    _uuid: id(),
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    note: sequelize_1.DataTypes.STRING(500),
    color: sequelize_1.DataTypes.STRING(20),
    leader_id: sequelize_1.DataTypes.INTEGER,
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmTeam", tableName: "tbl_crm_team", timestamps: true });
class CrmTeamMember extends sequelize_1.Model {
}
exports.CrmTeamMember = CrmTeamMember;
CrmTeamMember.init({
    _uuid: id(),
    team_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmTeamMember", tableName: "tbl_crm_team_member", timestamps: true });
CrmQuote.belongsTo(partner_1.default, { foreignKey: "partner_id", as: "partner", constraints: false });
CrmQuote.belongsTo(partnerContact_1.default, { foreignKey: "contact_id", as: "contact", constraints: false });
CrmQuote.belongsTo(CrmTeam, { foreignKey: "team_id", as: "team", constraints: false });
CrmQuote.hasMany(CrmStageLog, { foreignKey: "quote_id", as: "stages", constraints: false });
CrmQuote.belongsTo(CrmDocType, { foreignKey: "doc_type_id", as: "doc", constraints: false });
CrmQuote.belongsTo(CrmProject, { foreignKey: "project_id", as: "project", constraints: false });
CrmQuote.belongsTo(CrmStage, { foreignKey: "stage_id", as: "stage", constraints: false });
CrmStageLog.belongsTo(CrmStage, { foreignKey: "stage_id", as: "stage", constraints: false });
CrmStageLog.belongsTo(CrmStage, { foreignKey: "from_stage_id", as: "from_stage", constraints: false });
CrmQuote.hasMany(CrmQuoteFile, { foreignKey: "quote_id", as: "files", constraints: false });
CrmQuoteFile.belongsTo(userModel_1.default, { foreignKey: "user_id", as: "user", constraints: false });
CrmStageLog.belongsTo(userModel_1.default, { foreignKey: "user_id", as: "user", constraints: false });
CrmStageLog.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
CrmTeam.belongsTo(employee_1.default, { foreignKey: "leader_id", as: "leader", constraints: false });
CrmTeam.hasMany(CrmTeamMember, { foreignKey: "team_id", as: "members", constraints: false });
CrmTeamMember.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
CrmQuote.belongsTo(employee_1.default, { foreignKey: "owner_id", as: "owner", constraints: false });
CrmQuote.belongsTo(userModel_1.default, { foreignKey: "createdbyid", as: "creator", constraints: false });
CrmQuote.belongsTo(currencyModel_1.default, { foreignKey: "currency_id", targetKey: "_id", as: "currency", constraints: false });
CrmQuote.hasMany(CrmFollower, { foreignKey: "quote_id", as: "followers", constraints: false });
CrmQuote.hasMany(CrmActivity, { foreignKey: "quote_id", as: "activities", constraints: false });
CrmFollower.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
CrmActivity.belongsTo(userModel_1.default, { foreignKey: "user_id", as: "user", constraints: false });
CrmActivity.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
(0, tenant_1.companyScoped)(CrmQuote);
(0, autoSync_1.autoSync)(CrmQuote);
(0, tenant_1.companyScoped)(CrmQuoteFile);
(0, autoSync_1.autoSync)(CrmQuoteFile);
(0, tenant_1.companyScoped)(CrmFollower);
(0, autoSync_1.autoSync)(CrmFollower);
(0, tenant_1.companyScoped)(CrmActivity);
(0, autoSync_1.autoSync)(CrmActivity);
(0, tenant_1.companyScoped)(CrmStageLog);
(0, autoSync_1.autoSync)(CrmStageLog);
(0, tenant_1.companyScoped)(CrmProject);
(0, autoSync_1.autoSync)(CrmProject);
(0, tenant_1.companyScoped)(CrmStage);
(0, autoSync_1.autoSync)(CrmStage);
(0, tenant_1.companyScoped)(CrmDocType);
(0, autoSync_1.autoSync)(CrmDocType);
(0, tenant_1.companyScoped)(CrmTeam);
(0, autoSync_1.autoSync)(CrmTeam);
(0, tenant_1.companyScoped)(CrmTeamMember);
(0, autoSync_1.autoSync)(CrmTeamMember);
exports.default = CrmQuote;
