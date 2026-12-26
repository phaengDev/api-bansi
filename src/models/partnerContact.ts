import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import Partner from "./partner";

/**
 * ຜູ້ຕິດຕໍ່ຂອງຄູ່ຄ້າ (tbl_partner_contact) — 1 ບໍລິສັດມີພະນັກງານທີ່ເຮົາຕິດຕໍ່ໄດ້ຫຼາຍຄົນ: ຊື່, ຕຳແໜ່ງ, ເບີໂທ, ອີເມວ, ລາຍລະອຽດ.
 * ຄົນທຳອິດ (sort_order ນ້ອຍສຸດ) = ຜູ້ຕິດຕໍ່ຫຼັກ ແລະ ຊື່ຂອງຄົນນັ້ນຢູ່ tbl_partner.contact_person ນຳ.
 * status: 1 ໃຊ້ຢູ່, 0 ເອົາອອກແລ້ວ (ເກັບແຖວໄວ້ — ໃບສະເໜີລາຄາເກົ່າຍັງບອກໄດ້ວ່າຕິດຕໍ່ກັບໃຜ)
 */
class PartnerContact extends Model {
  public _uuid!: number;
  public partner_id!: number;
  public name!: string;
  public position!: string | null;
  public phone!: string | null;
  public email!: string | null;
  public description!: string | null;
  public sort_order!: number;
  public status!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

PartnerContact.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    partner_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(150), allowNull: false },
    position: DataTypes.STRING(100),
    phone: DataTypes.STRING(50),
    email: DataTypes.STRING(150),
    description: DataTypes.STRING(500),
    sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "PartnerContact", tableName: "tbl_partner_contact", timestamps: true }
);

Partner.hasMany(PartnerContact, { foreignKey: "partner_id", as: "contacts", constraints: false });

companyScoped(PartnerContact);
autoSync(PartnerContact);
export default PartnerContact;
