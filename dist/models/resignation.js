"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RESIGN_FROM_HR = exports.RESIGN_FROM_APP = exports.RESIGN_DONE = exports.RESIGN_CANCELLED = exports.RESIGN_REJECTED = exports.RESIGN_APPROVED = exports.RESIGN_PENDING = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
const employee_1 = __importDefault(require("./employee"));
/**
 * ການລາອອກ / ເລີກຈ້າງ — ພະນັກງານຂໍຜ່ານ app (source 1) ຫຼື HR ບັນທຶກ (source 2, ລວມທັງບໍລິສັດເລີກຈ້າງ) → ຜູ້ມີສິດ
 * approve_movement ອະນຸມັດ (ເວັບ ຫຼື app): status 1 ລໍຖ້າອະນຸມັດ → 2 ອະນຸມັດແລ້ວ ລໍວັນສຸດທ້າຍ (end_date ຂອງພະນັກງານ = last_day)
 * → 5 ອອກແລ້ວ (ມື້ຖັດຈາກ last_day ລະບົບຕັ້ງ work_status = ລາອອກ, ປິດບັນຊີ); 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ.
 * ເງິນຊົດເຊີຍ (severance_*) ແລະ ມື້ລາພັກທີ່ຈ່າຍຄືນ (leave_days) ເຂົ້າໃບເງິນເດືອນຂອງຮອບທີ່ last_day ຢູ່ (controllers/hr/resignationRules.ts);
 * severance_manual / leave_manual = 1 HR ແກ້ເອງ (ບໍ່ຄິດໃໝ່), 0 ລະບົບຄິດຕາມສູດ. ເງິນເປັນສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ (currency_id, null = ຂອງບໍລິສັດ)
 */
exports.RESIGN_PENDING = 1;
exports.RESIGN_APPROVED = 2;
exports.RESIGN_REJECTED = 3;
exports.RESIGN_CANCELLED = 4;
exports.RESIGN_DONE = 5;
/** ຜູ້ຂໍ: 1 ພະນັກງານ (app), 2 HR ບັນທຶກ */
exports.RESIGN_FROM_APP = 1;
exports.RESIGN_FROM_HR = 2;
class Resignation extends sequelize_1.Model {
}
const money = () => ({ type: sequelize_1.DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 });
Resignation.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    /** 1 ລາອອກເອງ, 2 ໝົດສັນຍາ, 3 ເລີກຈ້າງ (ຂາດຄວາມສາມາດ / ສຸຂະພາບ / ຫຼຸດພະນັກງານ), 4 ເລີກຈ້າງບໍ່ມີເຫດຜົນພຽງພໍ, 5 ໄລ່ອອກ (ຜິດວິໄນ), 6 ອື່ນໆ */
    kind: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    /** ວັນເຮັດວຽກມື້ສຸດທ້າຍ */
    last_day: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    /** ວັນແຈ້ງ / ຍື່ນໃບລາອອກ (ບໍ່ສົ່ງ = ວັນສ້າງ) */
    notice_date: sequelize_1.DataTypes.DATEONLY,
    reason: sequelize_1.DataTypes.STRING(500),
    source: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.RESIGN_FROM_HR },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.RESIGN_PENDING },
    /** ເດືອນທີ່ເຮັດວຽກ (ເຕັມເດືອນ), ເງິນເດືອນເດືອນສຸດທ້າຍ, % ຕາມເຫດຜົນ, ຈຳນວນ = ພື້ນຖານ × % × ເດືອນ (ຫຼື HR ແກ້) */
    severance_months: { type: sequelize_1.DataTypes.DECIMAL(6, 1), allowNull: false, defaultValue: 0 },
    severance_base: money(),
    severance_rate: { type: sequelize_1.DataTypes.DECIMAL(6, 2), allowNull: false, defaultValue: 0 },
    severance_amount: money(),
    severance_manual: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    /** ມື້ລາພັກປະຈຳປີທີ່ຍັງເຫຼືອ (ຈ່າຍຄືນ = ຄ່າແຮງຕໍ່ມື້ × ມື້) — leave_manual 0 = ຄິດຕອນເຮັດເງິນເດືອນ */
    leave_days: { type: sequelize_1.DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
    leave_manual: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    currency_id: sequelize_1.DataTypes.INTEGER,
    /** ໃບລາອອກ / ໜັງສືເລີກຈ້າງ (ເກັບນອກ uploads — ດາວໂຫຼດຜ່ານ API) */
    file_name: sequelize_1.DataTypes.STRING(255),
    original_name: sequelize_1.DataTypes.STRING(255),
    createdbyid: sequelize_1.DataTypes.INTEGER,
    reviewedbyid: sequelize_1.DataTypes.INTEGER,
    reviewedAt: sequelize_1.DataTypes.DATE,
    review_note: sequelize_1.DataTypes.STRING(255),
    doneAt: sequelize_1.DataTypes.DATE,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "Resignation", tableName: "tbl_resignation", timestamps: true });
Resignation.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
(0, tenant_1.companyScoped)(Resignation);
(0, branchScope_1.branchScoped)(Resignation);
(0, autoSync_1.autoSync)(Resignation);
exports.default = Resignation;
