"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PAYROLL_LOCKED = exports.PAYROLL_SUBMITTED = exports.PAYROLL_PAID = exports.PAYROLL_DRAFT = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const treasuryAcount_1 = __importDefault(require("./treasuryAcount"));
/**
 * ໃບເງິນເດືອນປະຈຳເດືອນ — 1 ໃບ ຕໍ່ ເດືອນ (UNIQUE period "YYYY-MM"), ລາຍຄົນຢູ່ tbl_payroll_line.
 * status: 1 ຮ່າງ (HR ແກ້ໄຂ/ຄິດໄລ່ໃໝ່ໄດ້) → 3 ສົ່ງໃຫ້ບັນຊີ (ລໍຖ້າບັນຊີຈ່າຍ, ລັອກ; HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ = ກັບເປັນຮ່າງ)
 * → 2 ຈ່າຍແລ້ວ (ບັນຊີຢືນຢັນ: ເງິນອອກຈາກ account_id (moveBalance "PAYROLL") + ລົງບັນຊີຄູ່ (source "PAYROLL"));
 * ຍົກເລີກການຈ່າຍ (ບັນຊີ) = ຄືນເງິນ + ກັບລາຍການ ແລ້ວກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ".
 * total_* = ຜົນລວມຂອງທຸກແຖວ (ຄິດໃໝ່ທຸກຄັ້ງທີ່ແຖວປ່ຽນ) — ເປັນສະກຸນຂອງໃບ (currency_id);
 * total_*_lak = ອາກອນ / ປກສ ເປັນກີບ (ນຳສົ່ງລັດ, ລົງບັນຊີ) — ໃບສະກຸນກີບເທົ່າກັບ total_* (ໃບເກົ່າທີ່ບໍ່ມີ = 0: ໃຊ້ total_*).
 * currency_id = ສະກຸນເງິນເດືອນ (null = ກີບ), fx_rate = 1 ໜ່ວຍ = ? ກີບ (ຄ່າເລີ່ມ: ອັດຕາແລກປ່ຽນຂອງວັນສິ້ນຮອບ;
 * fx_rate_manual = HR ແກ້ເອງ — ຄິດໄລ່ໃໝ່ບໍ່ທັບ). ໃບຮ່າງຕາມສະກຸນໃນຕັ້ງຄ່າ, ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ ຄົງສະກຸນ ແລະ ອັດຕາຂອງມັນ
 */
exports.PAYROLL_DRAFT = 1;
exports.PAYROLL_PAID = 2;
exports.PAYROLL_SUBMITTED = 3;
/** ເດືອນທີ່ລັອກ: ສົ່ງໃຫ້ບັນຊີແລ້ວ ຫຼື ຈ່າຍແລ້ວ — ຂໍ້ມູນທີ່ກະທົບເງິນເດືອນ (ເຂົ້າວຽກ, OT, ລາພັກ …) ແກ້ບໍ່ໄດ້ ຈົນກວ່າຈະດຶງຄືນ */
exports.PAYROLL_LOCKED = [exports.PAYROLL_PAID, exports.PAYROLL_SUBMITTED];
class Payroll extends sequelize_1.Model {
}
/** ສ້າງໃໝ່ທຸກຖັນ — Sequelize ແກ້ object ຂອງ attribute (field), ໃຊ້ object ດຽວກັນຫຼາຍຖັນ = ທຸກຖັນຊີ້ໄປຖັນທຳອິດ */
const money = () => ({ type: sequelize_1.DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 });
Payroll.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    period: {
        type: sequelize_1.DataTypes.STRING(7),
        allowNull: false
    },
    start_date: sequelize_1.DataTypes.DATEONLY,
    end_date: sequelize_1.DataTypes.DATEONLY,
    workdays: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    status: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    employees: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    total_base: money(),
    total_attendance_deduction: money(),
    total_additions: money(),
    total_gross: money(),
    total_sso_employee: money(),
    total_sso_employer: money(),
    total_tax: money(),
    total_other_deduction: money(),
    total_advance_deduction: money(),
    total_net: money(),
    total_sso_employee_lak: money(),
    total_sso_employer_lak: money(),
    total_tax_lak: money(),
    currency_id: sequelize_1.DataTypes.INTEGER,
    fx_rate: { type: sequelize_1.DataTypes.DECIMAL(16, 4), allowNull: true },
    fx_rate_manual: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    number: sequelize_1.DataTypes.STRING(30),
    pay_date: sequelize_1.DataTypes.DATEONLY,
    account_id: sequelize_1.DataTypes.INTEGER,
    description: sequelize_1.DataTypes.STRING(255),
    createdbyid: sequelize_1.DataTypes.INTEGER,
    paidbyid: sequelize_1.DataTypes.INTEGER,
    paidAt: sequelize_1.DataTypes.DATE,
    submittedbyid: sequelize_1.DataTypes.INTEGER,
    submittedAt: sequelize_1.DataTypes.DATE,
    return_note: sequelize_1.DataTypes.STRING(255),
    returnedbyid: sequelize_1.DataTypes.INTEGER,
    returnedAt: sequelize_1.DataTypes.DATE,
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
}, {
    sequelize: database_1.default,
    modelName: "Payroll",
    tableName: "tbl_payroll",
    timestamps: true
});
Payroll.belongsTo(treasuryAcount_1.default, { foreignKey: "account_id", as: "account", constraints: false });
(0, tenant_1.companyScoped)(Payroll);
(0, autoSync_1.autoSync)(Payroll);
exports.default = Payroll;
