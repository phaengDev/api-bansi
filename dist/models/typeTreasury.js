"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const currencyModel_1 = __importDefault(require("./currencyModel"));
const typeAcount_1 = __importDefault(require("./typeAcount"));
const treasuryCategory_1 = __importDefault(require("./treasuryCategory"));
/**
 * ຊັ້ນສະກຸນເງິນຂອງປະເພດບັນຊີເງິນຄັງ (ເຊັ່ນ 10221 ເງິນຝາກທະນາຄານເປັນເງິນຕາຕ່າງປະເທດ ໂດລາ) — ຢູ່ພາຍໃຕ້ປະເພດ
 * (tbl_treasury_category, categoryId) ແລະ ບັນຊີແທ້ (tbl_treasury_account) ຢູ່ພາຍໃຕ້ມັນ.
 * typeId = ໝວດ (ຄືກັບຂອງປະເພດ) — ເກັບໄວ້ນຳ ເພາະຫຼາຍບ່ອນອ່ານໝວດ (ເງິນສົດ / ທະນາຄານ) ຜ່ານມັນ
 */
class TypeTreasury extends sequelize_1.Model {
}
TypeTreasury.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
    },
    typeId: sequelize_1.DataTypes.INTEGER,
    categoryId: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
    currencyId: sequelize_1.DataTypes.INTEGER,
    treasury_code: sequelize_1.DataTypes.STRING,
    treasury_name: sequelize_1.DataTypes.STRING,
    description: sequelize_1.DataTypes.STRING,
    status: {
        type: sequelize_1.DataTypes.INTEGER,
        defaultValue: 1
    },
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    }
}, {
    sequelize: database_1.default,
    modelName: "TypeTreasury",
    tableName: "tbl_type_treasury",
    timestamps: true,
});
TypeTreasury.belongsTo(currencyModel_1.default, { foreignKey: "currencyId", as: "currency" });
TypeTreasury.belongsTo(typeAcount_1.default, { foreignKey: "typeId", as: "types" });
TypeTreasury.belongsTo(treasuryCategory_1.default, { foreignKey: "categoryId", as: "category", constraints: false });
treasuryCategory_1.default.hasMany(TypeTreasury, { foreignKey: "categoryId", as: "currencies", constraints: false });
(0, tenant_1.companyScoped)(TypeTreasury);
(0, autoSync_1.autoSync)(TypeTreasury);
exports.default = TypeTreasury;
