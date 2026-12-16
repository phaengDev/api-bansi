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
 * ຄຳແປຂໍ້ມູນຂອງບໍລິສັດ (AI) ສຳລັບແອັບພະນັກງານເມື່ອເລືອກພາສາ English / 中文 — POST /translate/me (translateController.ts).
 * 1 ແຖວ ຕໍ່ ບໍລິສັດ ຕໍ່ ພາສາ ຕໍ່ ຂໍ້ຄວາມລາວ: ແປເທື່ອດຽວ ທຸກຄົນໃນບໍລິສັດໃຊ້ຮ່ວມກັນ.
 * ຂໍ້ຄວາມຍາວສຸດ 600 ຕົວ (ແອັບບໍ່ສົ່ງຍາວກວ່ານັ້ນ) — unique ດ້ວຍ sha256 ຂອງຕົ້ນສະບັບ (TEXT ເຮັດ unique index ບໍ່ໄດ້)
 */
class Translation extends sequelize_1.Model {
}
Translation.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    /** ພາສາປາຍທາງ: en | zh */
    lang: {
        type: sequelize_1.DataTypes.STRING(8),
        allowNull: false
    },
    /** sha256 (hex) ຂອງ source */
    source_hash: {
        type: sequelize_1.DataTypes.CHAR(64),
        allowNull: false
    },
    /** ຂໍ້ຄວາມພາສາລາວ (ຕົ້ນສະບັບ) */
    source: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: false
    },
    /** ຄຳແປ */
    text: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: false
    },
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
    modelName: "Translation",
    tableName: "tbl_translation",
    timestamps: true,
    // company_id ມາຈາກ companyScoped (ສ້າງພ້ອມຕາຕະລາງ) — ສອງຄົນແປຂໍ້ຄວາມດຽວກັນພ້ອມກັນ = INSERT IGNORE ແຖວທີສອງ
    indexes: [{ unique: true, fields: ["company_id", "lang", "source_hash"] }]
});
(0, tenant_1.companyScoped)(Translation);
(0, autoSync_1.autoSync)(Translation);
exports.default = Translation;
