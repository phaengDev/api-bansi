"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
/**
 * ບັນຊີເຈົ້າຂອງລະບົບ (ຕາຕະລາງກາງ — ບໍ່ມີ company_id): ເຂົ້າ Ensure Line Office ເພື່ອຈັດການບໍລິສັດທີ່ຊື້ລະບົບ.
 * ແຍກຈາກ tbl_users (ບັນຊີຂອງແຕ່ລະບໍລິສັດ) — ບັນຊີບໍລິສັດເຂົ້າ office ບໍ່ໄດ້ ແລະ ບັນຊີນີ້ເຂົ້າຂໍ້ມູນບໍລິສັດບໍ່ໄດ້.
 * ບັນຊີທຳອິດສ້າງດ້ວຍ `npm run platform-admin -- <ເບີໂທ> "<ຊື່>"` (scripts/platformAdmin.ts); ຕໍ່ໄປສ້າງໃນ office ໄດ້
 */
class PlatformAdmin extends sequelize_1.Model {
}
PlatformAdmin.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    phone: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, unique: true, comment: "ໃຊ້ເຂົ້າລະບົບ (ຕົວເລກ)" },
    password: { type: sequelize_1.DataTypes.STRING, allowNull: false, comment: "bcrypt" },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1, comment: "1 ໃຊ້ງານ, 0 ປິດ" },
    last_login_at: { type: sequelize_1.DataTypes.DATE },
    createdAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "PlatformAdmin", tableName: "tbl_platform_admin", timestamps: false });
(0, autoSync_1.autoSync)(PlatformAdmin);
exports.default = PlatformAdmin;
