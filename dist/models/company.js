"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BILLING_CYCLES = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const district_1 = __importDefault(require("./district"));
exports.BILLING_CYCLES = ["month", "year", "once"];
/**
 * ຂໍ້ມູນບໍລິສັດ — ມີແຖວດຽວ. ທີ່ຢູ່ເກັບແຕ່ district_id (ແຂວງເອົາຈາກ tbl_district.province_id). ພິກັດ + scan_radius (ແມັດ) = ຂອບເຂດທີ່ພະນັກງານສະແກນເຂົ້າ-ອອກວຽກໄດ້.
 * QR ສະແກນເຂົ້າ-ອອກວຽກ: scan_token = ລະຫັດລັບໃນ QR ທີ່ຕິດໄວ້ບໍລິສັດ (ສ້າງໃໝ່ = QR ເກົ່າໃຊ້ບໍ່ໄດ້), scan_require_qr = 1
 * ຕ້ອງສະແກນ QR ນຳ (ນອກຈາກ GPS). scan_token ບໍ່ສົ່ງອອກທາງ GET /company — ອ່ານໄດ້ສະເພາະ HR ຜ່ານ /company/scan-qr
 * work_start / work_end = "HH:mm"; break_start / break_end = ພັກທ່ຽງ "HH:mm" (ບໍ່ບັງຄັບ — null = ບໍລິສັດບໍ່ມີເວລາພັກທ່ຽງ,
 *   ກຳນົດແຕ່ເວລາເຂົ້າ-ອອກ); ມີ = ຊົ່ວໂມງວຽກຕໍ່ມື້ບໍ່ນັບເວລາພັກ ແລະ ມາຊ້າ/ອອກກ່ອນບໍ່ນັບນາທີທີ່ຢູ່ໃນເວລາພັກ. days_off = ວັນພັກປະຈຳອາທິດ "6,0" (0 ອາທິດ … 6 ເສົາ ຄື Date.getDay())
 * uniform_days = ເຄື່ອງແບບປະຈຳວັນ 7 ຄ່າ ລຽງຕາມ Date.getDay() (ອາທິດ → ເສົາ), ເຊັ່ນ "3,1,1,2,2,3,3":
 *   0 ບໍ່ກຳນົດ, 1 ເສື້ອໂປໂລບໍລິສັດ, 2 ເສື້ອເຊີດ, 3 ເສື້ອທຳມະດາ; null = ຍັງບໍ່ໄດ້ຕັ້ງ
 * uniform_photo_1..3 = ຮູບເສື້ອແທ້ຂອງແຕ່ລະແບບ (ຊື່ໄຟລ໌ໃນ uploads/company, ຄືໂລໂກ້) — null = ໃຊ້ໄອຄອນ
 */
class Company extends sequelize_1.Model {
}
Company.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    name_la: {
        type: sequelize_1.DataTypes.STRING(200),
        allowNull: false
    },
    name_en: sequelize_1.DataTypes.STRING(200),
    logo: sequelize_1.DataTypes.STRING(255),
    phone1: sequelize_1.DataTypes.STRING(30),
    phone2: sequelize_1.DataTypes.STRING(30),
    district_id: sequelize_1.DataTypes.INTEGER,
    village: sequelize_1.DataTypes.STRING(150),
    latitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    longitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    scan_radius: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 50
    },
    scan_require_qr: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0
    },
    scan_token: sequelize_1.DataTypes.STRING(64),
    scan_token_at: sequelize_1.DataTypes.DATE,
    work_start: {
        type: sequelize_1.DataTypes.STRING(5),
        allowNull: false,
        defaultValue: "08:00"
    },
    work_end: {
        type: sequelize_1.DataTypes.STRING(5),
        allowNull: false,
        defaultValue: "17:00"
    },
    break_start: sequelize_1.DataTypes.STRING(5),
    break_end: sequelize_1.DataTypes.STRING(5),
    days_off: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "6,0"
    },
    uniform_days: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: true,
        defaultValue: null
    },
    uniform_photo_1: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    uniform_photo_2: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    uniform_photo_3: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    updatedbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    /** 1 ເປີດໃຊ້, 0 ລະງັບ — ທຸກບັນຊີຂອງບໍລິສັດ (web + app ພະນັກງານ) login / ໃຊ້ API ບໍ່ໄດ້ */
    status: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 1
    },
    // ---- ແພັກເກດທີ່ຊື້ (utils/plans) — ຕັ້ງໄດ້ສະເພາະເຈົ້າຂອງລະບົບ (/platform) ----
    /** tbl_package._uuid — null = ທຸກໂມດູນ ບໍ່ຈຳກັດ (ບໍລິສັດຂອງເຮົາເອງ / ຕິດຕັ້ງແຍກ) */
    package_id: sequelize_1.DataTypes.INTEGER,
    /** ໃຊ້ໄດ້ຮອດມື້ນີ້ (ລວມ) ຕາມເວລາລາວ — null = ບໍ່ໝົດອາຍຸ; ກາຍແລ້ວ = ອ່ານ / ດາວໂຫຼດໄດ້ຢ່າງດຽວ */
    plan_expires_at: sequelize_1.DataTypes.DATEONLY,
    /** 1 = ກຳລັງທົດລອງໃຊ້ (ລົງທະບຽນເອງ) */
    plan_trial: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    /** ໂມດູນທີ່ຊື້ເພີ່ມນອກແພັກເກດ (add-on) — JSON array ຂອງລະຫັດໂມດູນ */
    plan_addons: sequelize_1.DataTypes.TEXT,
    /** ຈຳນວນບັນຊີຜູ້ໃຊ້ / ພະນັກງານ ສູງສຸດ ສະເພາະບໍລິສັດນີ້ (ແທນຄ່າຂອງແພັກເກດ) — null = ຕາມແພັກເກດ */
    plan_max_users: sequelize_1.DataTypes.INTEGER,
    plan_max_employees: sequelize_1.DataTypes.INTEGER,
    // ---- ການຂາຍ (ເຈົ້າຂອງລະບົບຕິດຕາມການຈ່າຍເງິນ — tbl_platform_payment) ----
    /** month = ຈ່າຍລາຍເດືອນ, year = ລາຍປີ (ຄົບກຳນົດຈ່າຍ = plan_expires_at), once = ຊື້ຂາດ (ບໍ່ມີວັນໝົດອາຍຸ); null = ຍັງບໍ່ໄດ້ຕັ້ງ / ທົດລອງ */
    billing_cycle: { type: sequelize_1.DataTypes.STRING(10), comment: "month | year | once" },
    /** ລາຄາທີ່ຕົກລົງຕໍ່ງວດ (ຕາມ billing_currency) — null = ຕາມລາຄາ ແລະ ສະກຸນຂອງແພັກເກດ */
    billing_price: sequelize_1.DataTypes.DECIMAL(15, 2),
    /** ສະກຸນຂອງ billing_price (LAK | THB | USD | CNY) — null ແຕ່ມີລາຄາ = ກີບ (ແຖວເກົ່າ) */
    billing_currency: sequelize_1.DataTypes.STRING(3),
}, {
    sequelize: database_1.default,
    modelName: "Company",
    tableName: "tbl_company",
    timestamps: true
});
Company.belongsTo(district_1.default, { foreignKey: "district_id", as: "district" });
(0, autoSync_1.autoSync)(Company);
exports.default = Company;
