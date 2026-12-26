"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const partner_1 = __importDefault(require("./partner"));
/**
 * ຜູ້ຕິດຕໍ່ຂອງຄູ່ຄ້າ (tbl_partner_contact) — 1 ບໍລິສັດມີພະນັກງານທີ່ເຮົາຕິດຕໍ່ໄດ້ຫຼາຍຄົນ: ຊື່, ຕຳແໜ່ງ, ເບີໂທ, ອີເມວ, ລາຍລະອຽດ.
 * ຄົນທຳອິດ (sort_order ນ້ອຍສຸດ) = ຜູ້ຕິດຕໍ່ຫຼັກ ແລະ ຊື່ຂອງຄົນນັ້ນຢູ່ tbl_partner.contact_person ນຳ.
 * status: 1 ໃຊ້ຢູ່, 0 ເອົາອອກແລ້ວ (ເກັບແຖວໄວ້ — ໃບສະເໜີລາຄາເກົ່າຍັງບອກໄດ້ວ່າຕິດຕໍ່ກັບໃຜ)
 */
class PartnerContact extends sequelize_1.Model {
}
PartnerContact.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    partner_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    name: { type: sequelize_1.DataTypes.STRING(150), allowNull: false },
    position: sequelize_1.DataTypes.STRING(100),
    phone: sequelize_1.DataTypes.STRING(50),
    email: sequelize_1.DataTypes.STRING(150),
    description: sequelize_1.DataTypes.STRING(500),
    sort_order: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "PartnerContact", tableName: "tbl_partner_contact", timestamps: true });
partner_1.default.hasMany(PartnerContact, { foreignKey: "partner_id", as: "contacts", constraints: false });
(0, tenant_1.companyScoped)(PartnerContact);
(0, autoSync_1.autoSync)(PartnerContact);
exports.default = PartnerContact;
