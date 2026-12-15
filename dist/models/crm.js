"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CrmActivity = exports.CrmFollower = exports.CrmQuote = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const partner_1 = __importDefault(require("./partner"));
const employee_1 = __importDefault(require("./employee"));
const userModel_1 = __importDefault(require("./userModel"));
const currencyModel_1 = __importDefault(require("./currencyModel"));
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
    contact_name: sequelize_1.DataTypes.STRING(150),
    contact_phone: sequelize_1.DataTypes.STRING(50),
    contact_email: sequelize_1.DataTypes.STRING(150),
    title: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    quote_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    valid_until: sequelize_1.DataTypes.DATEONLY,
    doc_type: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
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
    createdbyid: sequelize_1.DataTypes.INTEGER,
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "CrmQuote", tableName: "tbl_crm_quote", timestamps: true });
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
CrmQuote.belongsTo(partner_1.default, { foreignKey: "partner_id", as: "partner", constraints: false });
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
(0, tenant_1.companyScoped)(CrmFollower);
(0, autoSync_1.autoSync)(CrmFollower);
(0, tenant_1.companyScoped)(CrmActivity);
(0, autoSync_1.autoSync)(CrmActivity);
exports.default = CrmQuote;
