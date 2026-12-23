"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
/**
 * ກະເພີ່ມ — ເຮັດ 2 ກະໃນມື້ດຽວ (ບໍ່ແມ່ນ OT, ເຊັ່ນ ເຮັດແທນຄົນອື່ນ): 1 ແຖວ ຕໍ່ ຄົນ ຕໍ່ ມື້ (UNIQUE employee_id + work_date),
 * ນອກຈາກກະຫຼັກຂອງມື້ (ຕາຕະລາງກະ / ກະປະຈຳ / ເວລາປົກກະຕິ). ໃຊ້ໄດ້ສະເພາະມື້ເຮັດວຽກ ແລະ ເວລາບໍ່ທັບກັບກະຫຼັກ (shiftController.saveRoster).
 * ສະແກນເຂົ້າ-ອອກແຍກ (ຊ່ວງຂອງມື້ — workSchedule.blocksOf). ເງິນ = ຄ່າແຮງຕໍ່ຊົ່ວໂມງ × ຊົ່ວໂມງຂອງກະ (100%) + ເງິນອຸດໜູນຂອງກະ —
 * ສະເພາະກະທີ່ມາເຮັດແທ້ (ສະແກນເຂົ້າ ແລະ ອອກ). ມື້ທີ່ກະຫຼັກກາຍເປັນມື້ພັກ = ກະເພີ່ມບໍ່ນັບ (ລຶບອອກຕອນບັນທຶກຕາຕະລາງ)
 */
class ShiftExtra extends sequelize_1.Model {
}
ShiftExtra.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    work_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    shift_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.default,
    modelName: "ShiftExtra",
    tableName: "tbl_shift_extra",
    timestamps: true,
});
(0, tenant_1.companyScoped)(ShiftExtra);
(0, branchScope_1.branchScoped)(ShiftExtra);
(0, autoSync_1.autoSync)(ShiftExtra);
exports.default = ShiftExtra;
