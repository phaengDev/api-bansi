"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
/**
 * ຕັ້ງຄ່າເງິນເດືອນ (ແຖວດຽວ) — ນະໂຍບາຍເປີດ/ປິດ (sso_enabled, tax_enabled, deduct_absent, deduct_late: 0 = ບໍ່ຫັກ),
 * ປະກັນສັງຄົມ (% ພະນັກງານ / % ບໍລິສັດ / ເພດານເງິນເດືອນ), ຂັ້ນອາກອນລາຍໄດ້ (JSON
 * [{ upto, rate }] ຂັ້ນສຸດທ້າຍ upto = null), ເງິນເດືອນສູງສຸດທີ່ຄ່າລ່ວງເວລາບໍ່ເສຍອາກອນ (0 = ເສຍທຸກຄົນ),
 * ນາທີຜ່ອນຜັນມາຊ້າ/ອອກກ່ອນ ແລະ ຫັກຂາດວຽກ/ມາຊ້າ ອັດຕະໂນມັດ ຫຼື ບໍ່; ຄ່າລ່ວງເວລາ (OT): ຊົ່ວໂມງເຮັດວຽກຕໍ່ມື້
 * (ຄິດຄ່າແຮງຕໍ່ຊົ່ວໂມງ) ແລະ % ຂອງຄ່າແຮງຕໍ່ຊົ່ວໂມງ ຕາມປະເພດ OT (tbl_overtime.kind). ຍັງບໍ່ມີແຖວ = ໃຊ້ຄ່າເລີ່ມຕົ້ນ (hr/payrollRules.ts)
 * ເບີກລ່ວງໜ້າ: advance_enabled (ພະນັກງານຂໍຜ່ານ app ໄດ້ບໍ່), advance_max_percent (% ຂອງເງິນເດືອນພື້ນຖານ, 0 = ບໍ່ຈຳກັດ), advance_max_installments.
 * budget_category_id = ໝວດລາຍຈ່າຍທີ່ເງິນເດືອນນັບເຂົ້າງົບປະມານ (null = ບໍ່ນັບ)
 * cutoff_day = ວັນຕັດຮອບເງິນເດືອນ 1–30 (0 = ທ້າຍເດືອນ) — ຮອບ = ມື້ຖັດຈາກວັນຕັດຂອງເດືອນກ່ອນ ຫາ ວັນຕັດຂອງເດືອນນີ້ (hr/payCycle)
 * currency_id = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ (null = ກີບ): ເງິນເດືອນ, ເງິນອຸດໜູນ, OT, ໂບນັດ, ເງິນເບີກ ເປັນສະກຸນນີ້ທັງໝົດ;
 *   ອາກອນ ແລະ ປກສ ຄິດເປັນກີບ (ຂັ້ນອາກອນ / ເພດານ ເປັນກີບຕາມກົດໝາຍ) ດ້ວຍອັດຕາແລກປ່ຽນຂອງໃບເງິນເດືອນ
 * late_method = ຫັກມາຊ້າແບບໃດ: 1 ຕັດເງິນ, 2 ຕັດມື້ລາພັກ (late_leave_type_id — ນາທີລວມ ÷ ນາທີຕໍ່ມື້ ປັດຂຶ້ນເຄິ່ງມື້;
 *   ມື້ລາບໍ່ພໍ = ສ່ວນທີ່ເຫຼືອຕັດເງິນ)
 */
class PayrollSetting extends sequelize_1.Model {
}
PayrollSetting.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    sso_enabled: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    sso_employee_rate: {
        type: sequelize_1.DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 5.5
    },
    sso_employer_rate: {
        type: sequelize_1.DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 6
    },
    sso_salary_cap: {
        type: sequelize_1.DataTypes.DECIMAL(16, 2),
        allowNull: false,
        defaultValue: 4500000
    },
    tax_enabled: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    tax_brackets: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: false
    },
    ot_tax_free_salary: {
        type: sequelize_1.DataTypes.DECIMAL(16, 2),
        allowNull: false,
        defaultValue: 3000000
    },
    late_grace_minutes: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    deduct_absent: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    deduct_late: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    ot_hours_per_day: {
        type: sequelize_1.DataTypes.DECIMAL(4, 2),
        allowNull: false,
        defaultValue: 8
    },
    ot_rate_normal: {
        type: sequelize_1.DataTypes.DECIMAL(6, 2),
        allowNull: false,
        defaultValue: 150
    },
    ot_rate_night: {
        type: sequelize_1.DataTypes.DECIMAL(6, 2),
        allowNull: false,
        defaultValue: 200
    },
    ot_rate_dayoff: {
        type: sequelize_1.DataTypes.DECIMAL(6, 2),
        allowNull: false,
        defaultValue: 250
    },
    ot_rate_dayoff_night: {
        type: sequelize_1.DataTypes.DECIMAL(6, 2),
        allowNull: false,
        defaultValue: 300
    },
    ot_request_enabled: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    advance_enabled: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    advance_max_percent: {
        type: sequelize_1.DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 50
    },
    advance_max_installments: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 3
    },
    budget_category_id: sequelize_1.DataTypes.INTEGER,
    cutoff_day: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0
    },
    currency_id: sequelize_1.DataTypes.INTEGER,
    late_method: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    late_leave_type_id: sequelize_1.DataTypes.INTEGER,
    // ລາອອກ (controllers/hr/resignationRules.ts): % ເງິນຊົດເຊີຍຕາມເຫດຜົນ (JSON { "<kind>": % } — ບໍ່ມີ = ຄ່າເລີ່ມຕົ້ນຕາມກົດໝາຍແຮງງານ),
    // ເງິນຊົດເຊີຍບໍ່ຄິດອາກອນ / ບໍ່ນັບ ປກສ, ຈ່າຍຄືນມື້ລາພັກທີ່ເຫຼືອ (0 ບໍ່ຈ່າຍ / 1 ຈ່າຍ) ຂອງປະເພດລາ leave_payout_type_id
    severance_rates: sequelize_1.DataTypes.TEXT,
    severance_untaxed: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    severance_no_sso: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    leave_payout: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    leave_payout_type_id: sequelize_1.DataTypes.INTEGER,
    updatedbyid: sequelize_1.DataTypes.INTEGER,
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
    modelName: "PayrollSetting",
    tableName: "tbl_payroll_setting",
    timestamps: true
});
(0, tenant_1.companyScoped)(PayrollSetting);
(0, autoSync_1.autoSync)(PayrollSetting);
exports.default = PayrollSetting;
