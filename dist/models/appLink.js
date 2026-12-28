"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
/**
 * ລິ້ງຕິດຕັ້ງແອັບພະນັກງານ (HR Dots) ທີ່ບໍ່ແມ່ນໄຟລ໌ APK — iPhone: ລິ້ງ TestFlight ຈົນກວ່າຈະຂຶ້ນ App Store ແລ້ວແປະລິ້ງໃໝ່ແທນ.
 * ຕາຕະລາງກາງຄື tbl_app_release (ແອັບອັນດຽວກັນທຸກບໍລິສັດ), 1 ແຖວຕໍ່ platform
 */
class AppLink extends sequelize_1.Model {
}
AppLink.init({
    /** ios */
    platform: {
        type: sequelize_1.DataTypes.STRING(10),
        primaryKey: true
    },
    url: {
        type: sequelize_1.DataTypes.STRING(300),
        allowNull: false
    },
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
    modelName: "AppLink",
    tableName: "tbl_app_link",
    timestamps: true
});
(0, autoSync_1.autoSync)(AppLink);
exports.default = AppLink;
