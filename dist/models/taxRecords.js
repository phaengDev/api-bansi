"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TaxPayment = exports.WithholdingTax = exports.ProfitTax = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const treasuryAcount_1 = __importDefault(require("./treasuryAcount"));
const tenant_1 = require("../utils/tenant");
const money = () => ({ type: sequelize_1.DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 });
const stamps = () => ({
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
});
/**
 * ການຄິດອາກອນກຳໄລຂອງປີການເງິນ (ແຖວດຽວຕໍ່ປີ): ກຳໄລກ່ອນອາກອນ (ຈາກສະໝຸດບັນຊີ ຕອນຄິດ) + ລາຍຈ່າຍທີ່ບໍ່ຫັກໄດ້ − ລາຍຮັບທີ່ບໍ່ຕ້ອງເສຍ
 * = ກຳໄລເສຍອາກອນ × ອັດຕາ. ລົງບັນຊີ PROFIT_TAX (source_id FY-{fiscal_id}): ໜີ້ ລາຍຈ່າຍອາກອນກຳໄລ / ມີ ອາກອນກຳໄລຄ້າງຈ່າຍ
 */
class ProfitTax extends sequelize_1.Model {
}
exports.ProfitTax = ProfitTax;
ProfitTax.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    fiscal_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    profit_before_tax: money(),
    add_back: money(),
    deduction: money(),
    rate: {
        type: sequelize_1.DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 20
    },
    taxable: money(),
    tax: money(),
    entry_date: sequelize_1.DataTypes.DATEONLY,
    note: sequelize_1.DataTypes.STRING(255),
    created_by: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default,
    modelName: "ProfitTax",
    tableName: "tbl_profit_tax",
    timestamps: true });
/**
 * ອາກອນຫັກ ນ ທີ່ຈ່າຍ — ແຕ່ລະຄັ້ງທີ່ຫັກອາກອນໄວ້ຈາກການຈ່າຍ (ຜູ້ໃຫ້ບໍລິການຕ່າງປະເທດ, ເງິນປັນຜົນ, ດອກເບ້ຍ…).
 * ລົງບັນຊີ WHT (source_id = _uuid): ໜີ້ debit_account (ລາຍຈ່າຍ ຫຼື ເຈົ້າໜີ້) / ມີ ອາກອນຫັກ ນ ທີ່ຈ່າຍ ຄ້າງນຳສົ່ງ.
 * income_type: 1 ບໍລິການຈາກຕ່າງປະເທດ, 2 ເງິນປັນຜົນ, 3 ດອກເບ້ຍ, 4 ຄ່າລິຂະສິດ, 5 ຄ່າເຊົ່າ, 6 ຄ່ານາຍໜ້າ/ທີ່ປຶກສາ/ຄ່າບໍລິການ,
 *   7 ກໍ່ສ້າງ-ສ້ອມແປງ, 8 ຂາຍອອນລາຍ, 9 ອື່ນໆ (ກົດໝາຍອາກອນລາຍໄດ້ 2025). status 1 ໃຊ້, 2 ຍົກເລີກ
 */
class WithholdingTax extends sequelize_1.Model {
}
exports.WithholdingTax = WithholdingTax;
WithholdingTax.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    wht_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: false
    },
    payee_name: {
        type: sequelize_1.DataTypes.STRING(200),
        allowNull: false
    },
    payee_tax_id: sequelize_1.DataTypes.STRING(50),
    income_type: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    gross_amount: money(),
    rate: {
        type: sequelize_1.DataTypes.DECIMAL(5, 2),
        allowNull: false,
        defaultValue: 0
    },
    wht_amount: money(),
    reference: sequelize_1.DataTypes.STRING(100),
    debit_account_id: sequelize_1.DataTypes.INTEGER,
    note: sequelize_1.DataTypes.STRING(255),
    status: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    created_by: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default,
    modelName: "WithholdingTax",
    tableName: "tbl_withholding_tax",
    timestamps: true
});
/**
 * ນຳສົ່ງອາກອນໃຫ້ລັດ — ລ້າງຍອດອາກອນຄ້າງຈ່າຍ (ຮອດວັນທີ period_end) ດ້ວຍເງິນຈາກບັນຊີເງິນຄັງສະກຸນກີບ.
 * tax_kind: 1 ອາກອນມູນຄ່າເພີ່ມ (ໜີ້ ຂາອອກ / ມີ ຂາເຂົ້າ + ເງິນ — vat_output/vat_input = ຍອດທີ່ຫັກກັນ),
 * 2 ອາກອນລາຍໄດ້ເງິນເດືອນ, 3 ປະກັນສັງຄົມ, 4 ອາກອນຫັກ ນ ທີ່ຈ່າຍ, 5 ອາກອນກຳໄລ (ໜີ້ ຄ້າງຈ່າຍ / ມີ ເງິນ).
 * status 1 ໃຊ້, 2 ຍົກເລີກ. ລົງບັນຊີ TAX_PAYMENT (source_id = _uuid), ເງິນອອກ = tbl_account_movement TAX_PAYMENT
 */
class TaxPayment extends sequelize_1.Model {
}
exports.TaxPayment = TaxPayment;
TaxPayment.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    number: sequelize_1.DataTypes.STRING(30),
    tax_kind: { type: sequelize_1.DataTypes.TINYINT, allowNull: false },
    period_end: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    pay_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    treasury_account_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    amount: money(),
    vat_output: money(),
    vat_input: money(),
    sso_employee: { type: sequelize_1.DataTypes.DECIMAL(18, 2), allowNull: true },
    sso_employer: { type: sequelize_1.DataTypes.DECIMAL(18, 2), allowNull: true },
    reference: sequelize_1.DataTypes.STRING(100),
    note: sequelize_1.DataTypes.STRING(255),
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    created_by: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "TaxPayment", tableName: "tbl_tax_payment", timestamps: true });
(0, tenant_1.companyScoped)(ProfitTax);
(0, autoSync_1.autoSync)(ProfitTax);
(0, tenant_1.companyScoped)(WithholdingTax);
(0, autoSync_1.autoSync)(WithholdingTax);
(0, tenant_1.companyScoped)(TaxPayment);
(0, autoSync_1.autoSync)(TaxPayment);
TaxPayment.belongsTo(treasuryAcount_1.default, { foreignKey: "treasury_account_id", as: "account", constraints: false });
