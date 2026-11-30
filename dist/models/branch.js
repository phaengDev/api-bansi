"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const district_1 = __importDefault(require("./district"));
/**
 * ສາຂາຂອງບໍລິສັດ (ໃຊ້ເມື່ອເປີດ use_branches ໃນ tbl_account_setting) — ສຳນັກງານໃຫຍ່ = ຂໍ້ມູນບໍລິສັດເອງ (tbl_company),
 * ບໍ່ແມ່ນແຖວໃນນີ້: ພະນັກງານ branch_id = null ຢູ່ສຳນັກງານໃຫຍ່.
 * ແຕ່ລະສາຂາມີຈຸດສະແກນຂອງຕົນເອງ: ພິກັດ + scan_radius (ແມັດ), QR (scan_token — ສ້າງໃໝ່ = QR ເກົ່າໃຊ້ບໍ່ໄດ້), scan_require_qr.
 * ເວລາເຮັດວຽກ (ບໍ່ບັງຄັບ): work_start / work_end / break_* / days_off = null → ໃຊ້ເວລາຂອງບໍລິສັດ.
 * status 1 ເປີດ, 0 ປິດ (ພະນັກງານທີ່ຍັງຢູ່ສາຂານີ້ ສະແກນບໍ່ໄດ້ຈົນກວ່າຈະຍ້າຍ)
 */
class Branch extends sequelize_1.Model {
}
Branch.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    branch_code: { type: sequelize_1.DataTypes.STRING(20), allowNull: false },
    name: { type: sequelize_1.DataTypes.STRING(150), allowNull: false },
    phone: sequelize_1.DataTypes.STRING(30),
    district_id: sequelize_1.DataTypes.INTEGER,
    village: sequelize_1.DataTypes.STRING(150),
    latitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    longitude: sequelize_1.DataTypes.DECIMAL(10, 7),
    scan_radius: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 50 },
    scan_require_qr: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    scan_token: sequelize_1.DataTypes.STRING(64),
    scan_token_at: sequelize_1.DataTypes.DATE,
    work_start: sequelize_1.DataTypes.STRING(5),
    work_end: sequelize_1.DataTypes.STRING(5),
    break_start: sequelize_1.DataTypes.STRING(5),
    break_end: sequelize_1.DataTypes.STRING(5),
    days_off: sequelize_1.DataTypes.STRING(20),
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.default,
    modelName: "Branch",
    tableName: "tbl_branch",
    timestamps: true,
});
Branch.belongsTo(district_1.default, { foreignKey: "district_id", as: "district", constraints: false });
(0, tenant_1.companyScoped)(Branch);
(0, autoSync_1.autoSync)(Branch);
exports.default = Branch;
