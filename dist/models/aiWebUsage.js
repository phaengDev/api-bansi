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
 * ການໃຊ້ຜູ້ຊ່ວຍ AI ຂອງເວັບ (Claude) ແຕ່ລະມື້ — 1 ແຖວ ຕໍ່ ບັນຊີຜູ້ໃຊ້ (tbl_users) ຕໍ່ ມື້.
 * ຈຳກັດຈຳນວນຄຳຖາມຕໍ່ຄົນ (AI_WEB_DAILY_LIMIT) ແລະ ຕໍ່ບໍລິສັດ (AI_COMPANY_DAILY_LIMIT), ນັບ token ໄວ້ຄິດຄ່າໃຊ້ຈ່າຍ.
 * app ພະນັກງານນັບແຍກຢູ່ tbl_ai_usage (ຕໍ່ພະນັກງານ)
 */
class AiWebUsage extends sequelize_1.Model {
}
AiWebUsage.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    usage_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: false
    },
    requests: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    /** ລວມ token ທີ່ອ່ານຈາກ cache — ຄ່າໃຊ້ຈ່າຍໂດຍປະມານ */
    input_tokens: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    /** ລວມ token ຂອງການຄິດ (thinking) */
    output_tokens: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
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
    modelName: "AiWebUsage",
    tableName: "tbl_ai_web_usage",
    timestamps: true,
    indexes: [{ fields: ["user_id", "usage_date"] }]
});
(0, tenant_1.companyScoped)(AiWebUsage);
(0, autoSync_1.autoSync)(AiWebUsage);
exports.default = AiWebUsage;
