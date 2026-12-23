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
const employee_1 = __importDefault(require("./employee"));
/**
 * ການເຂົ້າ-ອອກວຽກ — 1 ແຖວ ຕໍ່ ພະນັກງານ ຕໍ່ ວັນ (UNIQUE employee_id + work_date).
 * check_in / check_out ເປັນເວລາຈິງ (DATETIME), ພິກັດ + ໄລຍະຫ່າງຈາກບໍລິສັດ (ແມັດ) ເກັບໄວ້ກວດຄືນ.
 * late_minutes / early_minutes ຄິດຕອນບັນທຶກ ຈາກເວລາເຮັດວຽກຂອງມື້ນັ້ນ (ກະ / ສາຂາ / ບໍລິສັດ) ໃນຕອນນັ້ນ (ປ່ຽນເວລາພາຍຫຼັງ ປະຫວັດບໍ່ປ່ຽນ).
 * ກະຂ້າມທ່ຽງຄືນ: work_date = ມື້ເລີ່ມກະ, check_out ຢູ່ມື້ຖັດໄປ.
 * status: 1 ມາວຽກ, 2 ລາພັກ (ໄດ້ເງິນເດືອນ), 3 ລາພັກບໍ່ໄດ້ເງິນເດືອນ; source: 1 ສະແກນ (app), 2 HR ບັນທຶກ/ແກ້ໄຂ.
 * ລາເຄິ່ງມື້: half_leave 1 ລາເຄິ່ງເຊົ້າ / 2 ລາເຄິ່ງບ່າຍ, half_leave_status 2 | 3 (ໄດ້ / ບໍ່ໄດ້ເງິນເດືອນ) — ຕອນອະນຸມັດ status = ລາພັກ,
 * ສະແກນອີກເຄິ່ງແລ້ວ status = 1 (ມາຊ້າ/ອອກກ່ອນ ທຽບສະເພາະເຄິ່ງນັ້ນ); ຜ່ານມື້ໄປບໍ່ສະແກນ = ຂາດເຄິ່ງມື້ (workCalendar.dayStateOf)
 * ມື້ທີ່ມີຫຼາຍຊ່ວງ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ — workSchedule.blocksOf): parts = JSON ແຕ່ລະຊ່ວງ (ເວລາຂອງຊ່ວງ, ເຂົ້າ, ອອກ, ຊ້າ, ກ່ອນ —
 * dayParts.ts); check_in / check_out / late / early ຂອງແຖວ = ສະຫຼຸບ (ເຂົ້າທຳອິດ, ອອກຂອງຊ່ວງລ່າສຸດ, ລວມນາທີ) ໃຫ້ທຸກໜ້າເກົ່າໃຊ້ຄືເດີມ.
 * null = ມື້ປົກກະຕິ (1 ຊ່ວງ)
 */
class Attendance extends sequelize_1.Model {
}
Attendance.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    employee_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    work_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: false
    },
    check_in: sequelize_1.DataTypes.DATE,
    check_out: sequelize_1.DataTypes.DATE,
    in_latitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    in_longitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    in_distance: sequelize_1.DataTypes.INTEGER,
    in_accuracy: sequelize_1.DataTypes.INTEGER,
    out_latitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    out_longitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    out_distance: sequelize_1.DataTypes.INTEGER,
    out_accuracy: sequelize_1.DataTypes.INTEGER,
    /** ສາຂາທີ່ສະແກນເຂົ້າ / ອອກ (null = ສຳນັກງານໃຫຍ່ ຫຼື HR ບັນທຶກ) */
    in_branch_id: sequelize_1.DataTypes.INTEGER,
    out_branch_id: sequelize_1.DataTypes.INTEGER,
    /** ກະຂອງມື້ນັ້ນຕອນບັນທຶກ (null = ເວລາປົກກະຕິ) — ມາຊ້າ/ອອກກ່ອນ ຄິດຈາກກະນີ້ */
    shift_id: sequelize_1.DataTypes.INTEGER,
    late_minutes: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    early_minutes: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    status: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    source: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    note: sequelize_1.DataTypes.STRING(255),
    /** ລາເຄິ່ງມື້ (null = ບໍ່ແມ່ນ): 1 ເຄິ່ງເຊົ້າ, 2 ເຄິ່ງບ່າຍ — ຈາກຄຳຂໍລາທີ່ອະນຸມັດ */
    half_leave: sequelize_1.DataTypes.TINYINT,
    /** ເຄິ່ງທີ່ລາ ໄດ້ເງິນເດືອນ (2) ຫຼື ບໍ່ໄດ້ (3) */
    half_leave_status: sequelize_1.DataTypes.TINYINT,
    /** ຊ່ວງຂອງມື້ທີ່ສະແກນຫຼາຍເທື່ອ (JSON — dayParts.ts); null = 1 ຊ່ວງ */
    parts: sequelize_1.DataTypes.TEXT,
    /** 1 = ມາວຽກວັນພັກ ແຕ່ HR ໝາຍວ່າ "ບໍ່ແມ່ນ OT" — ບໍ່ຂຶ້ນລາຍການ ມາວຽກວັນພັກ ແຕ່ບໍ່ມີ OT ອີກ */
    ot_skip: sequelize_1.DataTypes.TINYINT,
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
    modelName: "Attendance",
    tableName: "tbl_attendance",
    timestamps: true
});
Attendance.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
(0, tenant_1.companyScoped)(Attendance);
(0, branchScope_1.branchScoped)(Attendance);
(0, autoSync_1.autoSync)(Attendance);
exports.default = Attendance;
