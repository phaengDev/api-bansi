"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExtraPay = exports.ExtraPayItem = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
/**
 * ລາຍໄດ້ເພີ່ມ — ລາຍການທີ່ແຕ່ລະບໍລິສັດຕັ້ງເອງ ແລະ ສິ່ງທີ່ແຕ່ລະຄົນໄດ້ໃນແຕ່ລະເດືອນ (ຫົວຂໍ້ ເງິນເຄສ: ລູກຄ້າໃຊ້ບໍລິການ, ແພັກແກັດ …):
 * - tbl_extra_pay_item: ຊື່ລາຍການ; grp = ຫົວຂໍ້ໃຫຍ່ (null = ບໍ່ມີ — ສະລິບໃສ່ໃຕ້ "ລາຍໄດ້ເພີ່ມ"); price = ລາຄາຕໍ່ 1 ທີ່ຕັ້ງໄວ້ (ກີບ, null = ບໍ່ຕັ້ງ)
 *   — ໃສ່ໃຫ້ກ່ອນຕອນປ້ອນ, ແກ້ໄດ້ ແລະ ປ່ຽນແລ້ວບໍ່ກະທົບຍອດທີ່ປ້ອນໄປແລ້ວ; taxable 1 = ຄິດອາກອນລາຍໄດ້, in_sso 1 = ນັບເຂົ້າຖານ ປກສ;
 *   status 0 = ປິດ (ບໍ່ໃຫ້ປ້ອນໃໝ່ — ຍອດທີ່ປ້ອນແລ້ວຍັງຢູ່)
 * - tbl_extra_pay: 1 ແຖວ = 1 ຄົນ + 1 ລາຍການ + 1 ເດືອນຂອງໃບເງິນເດືອນ (period): amount = price × qty (server ຄິດ), ບໍ່ແບ່ງຕາມມື້.
 *   ເກັບແຍກຈາກໃບເງິນເດືອນ — ປ້ອນກ່ອນ ຫຼື ຫຼັງສ້າງໃບກໍ່ໄດ້, ຄິດໄລ່ໃໝ່ / ລຶບໃບຮ່າງແລ້ວສ້າງຄືນ ຍອດຍັງຢູ່
 */
class ExtraPayItem extends sequelize_1.Model {
}
exports.ExtraPayItem = ExtraPayItem;
ExtraPayItem.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    grp: sequelize_1.DataTypes.STRING(100),
    price: sequelize_1.DataTypes.DECIMAL(15, 2),
    taxable: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    in_sso: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "ExtraPayItem", tableName: "tbl_extra_pay_item", timestamps: true });
class ExtraPay extends sequelize_1.Model {
}
exports.ExtraPay = ExtraPay;
ExtraPay.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    period: { type: sequelize_1.DataTypes.STRING(7), allowNull: false },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    item_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    price: { type: sequelize_1.DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    qty: { type: sequelize_1.DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 1 },
    amount: { type: sequelize_1.DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    currency_id: sequelize_1.DataTypes.INTEGER,
    createdbyid: sequelize_1.DataTypes.INTEGER,
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "ExtraPay", tableName: "tbl_extra_pay", timestamps: true });
(0, tenant_1.companyScoped)(ExtraPayItem);
(0, tenant_1.companyScoped)(ExtraPay);
(0, autoSync_1.autoSync)(ExtraPayItem);
(0, autoSync_1.autoSync)(ExtraPay);
