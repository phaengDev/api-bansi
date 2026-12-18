"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmployeeWelfare = exports.WelfareItem = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
/**
 * ສະຫວັດດີການ — ເຂົ້າໃບເງິນເດືອນເອງ ຄືເງິນອຸດໜູນລາຍເດືອນ (controllers/hr/payTerms.ts):
 * - tbl_welfare_item: ລາຍການກາງຂອງທັງລະບົບ (ບໍ່ມີ company_id) — ເຈົ້າຂອງລະບົບບັນທຶກເອງໃນຖານຂໍ້ມູນ, ບໍ່ມີຟອມ.
 *   name_la ຕ້ອງມີ (name_en / name_cn ບໍ່ບັງຄັບ); grp = ຊື່ກຸ່ມ: ລາຍການທີ່ grp ດຽວກັນ ພະນັກງານ 1 ຄົນໄດ້ອັນດຽວ
 *   (ເຊັ່ນ ຄ່າໂຮງຮຽນລູກ 1 / 2 / 3 ຄົນ); taxable 1 = ຄິດອາກອນລາຍໄດ້, in_sso 1 = ນັບເຂົ້າຖານ ປກສ;
 *   sort = ລຳດັບສະແດງ; status 0 = ປິດ (ບໍ່ສະແດງ ແລະ ບໍ່ຈ່າຍອີກ)
 * - tbl_employee_welfare: ຍອດຕໍ່ເດືອນຂອງແຕ່ລະຄົນທີ່ບໍລິສັດຕັ້ງ, ມີວັນເລີ່ມ–ສິ້ນສຸດ (end_date null = ຍັງໃຊ້ຢູ່);
 *   ປ່ຽນຍອດ = ປິດແຖວເກົ່າ ແລ້ວເປີດແຖວໃໝ່ຕັ້ງແຕ່ວັນມີຜົນ. ຄົນທີ່ບໍ່ມີແຖວ = ບໍ່ໄດ້ຮັບລາຍການນັ້ນ
 */
class WelfareItem extends sequelize_1.Model {
}
exports.WelfareItem = WelfareItem;
WelfareItem.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name_la: { type: sequelize_1.DataTypes.STRING(150), allowNull: false },
    name_en: sequelize_1.DataTypes.STRING(150),
    name_cn: sequelize_1.DataTypes.STRING(150),
    grp: sequelize_1.DataTypes.STRING(100),
    taxable: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    in_sso: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "WelfareItem", tableName: "tbl_welfare_item", timestamps: true });
class EmployeeWelfare extends sequelize_1.Model {
}
exports.EmployeeWelfare = EmployeeWelfare;
EmployeeWelfare.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    item_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    amount: { type: sequelize_1.DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    currency_id: sequelize_1.DataTypes.INTEGER,
    start_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    end_date: sequelize_1.DataTypes.DATEONLY,
    note: sequelize_1.DataTypes.STRING(255),
    createdbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "EmployeeWelfare", tableName: "tbl_employee_welfare", timestamps: true });
EmployeeWelfare.belongsTo(WelfareItem, { foreignKey: "item_id", as: "item", constraints: false });
(0, tenant_1.companyScoped)(EmployeeWelfare);
(0, autoSync_1.autoSync)(WelfareItem);
(0, autoSync_1.autoSync)(EmployeeWelfare);
