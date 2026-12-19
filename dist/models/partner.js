"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PARTNER_FOLDER = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const utils_1 = require("../utils");
/** ໂລໂກ້ຄູ່ຄ້າ — uploads/partner (ເປີດຜ່ານ /image ຄືໂລໂກ້ບໍລິສັດ) */
exports.PARTNER_FOLDER = "partner";
/**
 * ຄູ່ຄ້າ (tbl_partner) — partner_type 1 ລູກຄ້າ (ລູກໜີ້), 2 ຜູ້ສະໜອງ (ເຈົ້າໜີ້), 3 ທັງສອງ.
 * logo = ຊື່ໄຟລ໌; logo_url = ລິ້ງເຕັມ (ຄຳນວນເອງ ບໍ່ຢູ່ໃນ DB — include ທີ່ບອກ attributes ໃສ່ "logo_url" ໄດ້ເລີຍ)
 * ຕາຕະລາງສ້າງດ້ວຍ autoSync (index ໃສ່ໃຫ້ຕອນເປີດ server — controllers/bansi/glSeed.ts)
 */
class Partner extends sequelize_1.Model {
}
Partner.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    // ຫ້າມຊ້ຳພາຍໃນບໍລິສັດ — unique (company_id, partner_code) ສ້າງໃນ utils/tenantSchema
    partner_code: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: false
    },
    name: {
        type: sequelize_1.DataTypes.STRING(200),
        allowNull: false
    },
    partner_type: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    contact_person: {
        type: sequelize_1.DataTypes.STRING(150),
        allowNull: true
    },
    phone: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true
    },
    email: {
        type: sequelize_1.DataTypes.STRING(150),
        allowNull: true
    },
    address: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true
    },
    tax_number: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true
    },
    credit_days: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    receivable_account_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true
    },
    payable_account_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true
    },
    description: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true
    },
    logo: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true
    },
    logo_url: {
        type: new sequelize_1.DataTypes.VIRTUAL(sequelize_1.DataTypes.STRING, ["logo"]),
        get() {
            const file = this.getDataValue("logo");
            return file ? `${(0, utils_1.url)()}/${exports.PARTNER_FOLDER}/${file}` : null;
        }
    },
    status: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1
    },
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW
    },
}, {
    sequelize: database_1.default,
    modelName: "Partner",
    tableName: "tbl_partner",
    timestamps: true
});
(0, tenant_1.companyScoped)(Partner);
(0, autoSync_1.autoSync)(Partner);
exports.default = Partner;
