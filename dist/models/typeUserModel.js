"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TypeUser = exports.USER_TYPE = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
/**
 * ປະເພດຜູ້ໃຊ້ (tbl_users.type_user) — ກຳນົດວ່າໃຜຈັດການຫຍັງໄດ້ ບໍ່ກ່ຽວກັບເມນູທີ່ຕິກ:
 * admin = ຜູ້ດູແລລະບົບ (ທຸກສາຂາ, ຈັດການທຸກບັນຊີ); head = ຫົວໜ້າສາຂາ (ສະເພາະສາຂາຕົນ, ສ້າງບັນຊີໃຫ້ພະນັກງານຂອງສາຂາ);
 * general = ຜູ້ໃຊ້ທົ່ວໄປ (ເຮັດວຽກຕາມເມນູທີ່ຕິກ, ຈັດການບັນຊີຜູ້ໃຊ້ບໍ່ໄດ້)
 */
exports.USER_TYPE = { admin: 1, head: 2, general: 3 };
// ✅ Define model
class TypeUser extends sequelize_1.Model {
}
exports.TypeUser = TypeUser;
// ✅ Initialize model
TypeUser.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
    },
    names: sequelize_1.DataTypes.STRING,
    status: sequelize_1.DataTypes.INTEGER,
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.default,
    modelName: "Typeuser",
    tableName: "tbl_typeuser",
    timestamps: false,
});
// ສ້າງ/ປັບຕາຕະລາງເອງຕອນເປີດ server (App.ts → runAutoSync)
(0, autoSync_1.autoSync)(TypeUser);
exports.default = TypeUser;
