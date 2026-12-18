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
 * ກະເຮັດວຽກ (ໃຊ້ເມື່ອເປີດ use_shifts ໃນ tbl_account_setting) — ເວລາ "HH:mm":
 * work_end ກ່ອນ/ເທົ່າ work_start = ກະຂ້າມທ່ຽງຄືນ (ເຊັ່ນ 22:00–06:00: ອອກວຽກມື້ຖັດໄປ, ນັບເປັນມື້ທີ່ເລີ່ມກະ).
 * break_* = ເວລາພັກ (ບໍ່ບັງຄັບ, ຢູ່ພາຍໃນກະ — ຫຼັງທ່ຽງຄືນໄດ້). days_off = ວັນພັກປະຈຳອາທິດຂອງຄົນທີ່ຢູ່ກະນີ້ປະຈຳ
 * ("6,0"; null = ຕາມສາຂາ / ບໍລິສັດ) — ຕາຕະລາງກະ (tbl_shift_roster) ທັບໄດ້ສະເໝີ.
 * weekly_off = ພັກໝູນ: ຈຳນວນມື້ພັກຕໍ່ອາທິດ (ຈັນ–ອາທິດ) ທີ່ຫົວໜ້າໝາຍເອງໃນຕາຕະລາງກະ (ໂຮງໝໍ, ຄລິນິກ) — ມີຄ່າ = days_off "" (ບໍ່ມີວັນພັກປະຈຳ,
 * ທຸກມື້ເປັນມື້ເຮັດວຽກຈົນກວ່າຈະໝາຍພັກ); ໃຊ້ເປັນເປົ້າໝາຍຂອງຕົວນັບມື້ພັກໃນຕາຕະລາງ ແລະ ສະແດງໃນ app. null = ບໍ່ແມ່ນກະພັກໝູນ.
 * allowance = ເງິນອຸດໜູນກະ (ກີບ) ຕໍ່ມື້ທີ່ມາວຽກໃນກະນີ້ — ເຂົ້າໃບເງິນເດືອນເອງ (0 = ບໍ່ມີ).
 * split = ກະແບ່ງ 2 ຊ່ວງ (ເຊັ່ນ 07:00–11:00 + 17:00–21:00): ເວລາພັກແບ່ງມື້ເປັນ 2 ຊ່ວງ ສະແກນເຂົ້າ-ອອກແຍກກັນ (4 ເທື່ອ),
 *   ມາຊ້າ / ອອກກ່ອນ ທຽບແຕ່ລະຊ່ວງ, ນັບເປັນ 1 ມື້; ຂາດ 1 ຊ່ວງ = ຂາດເຄິ່ງມື້ (workSchedule.blocksOf). ຕ້ອງມີເວລາພັກ
 * color = ສີຂອງກະໃນຕາຕະລາງ (#rrggbb). status 1 ເປີດ, 0 ປິດ (ເລືອກໃໝ່ບໍ່ໄດ້ ແຕ່ປະຫວັດ/ຕາຕະລາງເກົ່າຍັງໃຊ້ໄດ້)
 */
class Shift extends sequelize_1.Model {
}
Shift.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: { type: sequelize_1.DataTypes.STRING(10), allowNull: false },
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    color: sequelize_1.DataTypes.STRING(7),
    work_start: { type: sequelize_1.DataTypes.STRING(5), allowNull: false },
    work_end: { type: sequelize_1.DataTypes.STRING(5), allowNull: false },
    break_start: sequelize_1.DataTypes.STRING(5),
    break_end: sequelize_1.DataTypes.STRING(5),
    days_off: sequelize_1.DataTypes.STRING(20),
    weekly_off: sequelize_1.DataTypes.TINYINT,
    allowance: { type: sequelize_1.DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
    split: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.default,
    modelName: "Shift",
    tableName: "tbl_shift",
    timestamps: true,
});
(0, tenant_1.companyScoped)(Shift);
(0, autoSync_1.autoSync)(Shift);
exports.default = Shift;
