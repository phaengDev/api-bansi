"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AssetCategoryRow = exports.AssetSetting = exports.AssetRequest = exports.AssetIssue = exports.AssetItem = exports.REQUEST_FULFILLED = exports.REQUEST_CANCELLED = exports.REQUEST_REJECTED = exports.REQUEST_APPROVED = exports.REQUEST_PENDING = exports.CONDITION_LOST = exports.CONDITION_DAMAGED = exports.CONDITION_GOOD = exports.ISSUE_RETURNED = exports.ISSUE_HOLDING = exports.ITEM_RETIRED = exports.ITEM_ACTIVE = exports.ASSET_CATEGORY_ICONS = exports.ASSET_CATEGORY_NAMES = exports.ASSET_CATEGORIES = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
const employee_1 = __importDefault(require("./employee"));
/**
 * ຊັບສິນ / ອຸປະກອນ ທີ່ບໍລິສັດເບີກໃຫ້ພະນັກງານໃຊ້ (HR) — ເບິ່ງໄດ້ວ່າໃຜຖືຫຍັງຢູ່.
 * - tbl_asset_item: ລາຍການ — HR ເພີ່ມເອງ (ໂທລະສັບ, ຊິມ, ກະແຈ, ເຄື່ອງແບບ…) ຫຼື ມາຈາກທະບຽນຊັບສົມບັດຄົງທີ່ຂອງບັນຊີ
 *   (fixed_asset_id — ລະບົບສ້າງ / ອັບເດດໃຫ້ເອງ: ລະຫັດ, ຊື່, ເລກເຄື່ອງ, ລາຄາ ມາຈາກທະບຽນ). quantity = ຈຳນວນທີ່ມີ (ຂອງທີ່ມີເລກເຄື່ອງ = 1),
 *   ຫວ່າງ = quantity − ທີ່ເບີກອອກຢູ່. status 1 ໃຊ້ງານ, 2 ເຊົາໃຊ້ (HR ປິດ / ທະບຽນຈຳໜ່າຍແລ້ວ)
 * - tbl_asset_issue: ການເບີກ 1 ເທື່ອ (ຈັກອັນ ໃຫ້ໃຜ ມື້ໃດ) → ພະນັກງານກົດຢືນຢັນຮັບໃນ app (received_at) → HR ຮັບຄືນ
 *   ພ້ອມສະພາບ (1 ດີ, 2 ເສຍຫາຍ, 3 ເສຍ/ຫາຍ). ເສຍຫາຍ / ເສຍ: HR ໃສ່ເງິນຫັກ (deduction) ແລະ ເດືອນເງິນເດືອນທີ່ຫັກ (deduct_period) —
 *   ເປັນສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ (currency_id, null = ກີບ) ແລະ ເຂົ້າໃບເງິນເດືອນເປັນແຖວ "ຫັກຄ່າຊັບສິນ"
 * - tbl_asset_request: ພະນັກງານຂໍເບີກໃນ app → ຜູ້ມີສິດ approve_asset ອະນຸມັດ (ເວັບ / app) → HR ເບີກໃຫ້ (fulfilled, issue_id)
 * - tbl_asset_setting: ຕັ້ງຄ່າຂອງບໍລິສັດ (handover_form 1 = ພິມໃບມອບ-ຮັບ A5 ໃຫ້ເຊັນ)
 */
exports.ASSET_CATEGORIES = ["it", "phone", "vehicle", "furniture", "uniform", "key", "tool", "other"];
exports.ASSET_CATEGORY_NAMES = {
    it: "ຄອມພິວເຕີ / IT",
    phone: "ໂທລະສັບ / ຊິມ",
    vehicle: "ພາຫະນະ",
    furniture: "ເຟີນີເຈີ",
    uniform: "ເຄື່ອງແບບ",
    key: "ກະແຈ / ບັດ",
    tool: "ເຄື່ອງມື",
    other: "ອື່ນໆ",
};
/** ໄອຄອນ (Font Awesome) ຂອງ 8 ປະເພດເລີ່ມຕົ້ນ — ບໍລິສັດປ່ຽນໄດ້ */
exports.ASSET_CATEGORY_ICONS = {
    it: "fa-laptop",
    phone: "fa-mobile-screen",
    vehicle: "fa-motorcycle",
    furniture: "fa-chair",
    uniform: "fa-shirt",
    key: "fa-key",
    tool: "fa-screwdriver-wrench",
    other: "fa-box",
};
exports.ITEM_ACTIVE = 1;
exports.ITEM_RETIRED = 2;
exports.ISSUE_HOLDING = 1;
exports.ISSUE_RETURNED = 2;
exports.CONDITION_GOOD = 1;
exports.CONDITION_DAMAGED = 2;
exports.CONDITION_LOST = 3;
exports.REQUEST_PENDING = 1;
exports.REQUEST_APPROVED = 2;
exports.REQUEST_REJECTED = 3;
exports.REQUEST_CANCELLED = 4;
exports.REQUEST_FULFILLED = 5;
class AssetItem extends sequelize_1.Model {
}
exports.AssetItem = AssetItem;
AssetItem.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: sequelize_1.DataTypes.STRING(40),
    name: { type: sequelize_1.DataTypes.STRING(200), allowNull: false },
    category: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "other" },
    serial_no: sequelize_1.DataTypes.STRING(100),
    quantity: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    unit: sequelize_1.DataTypes.STRING(30),
    /** ລາຄາຕໍ່ອັນ (ສະກຸນຂອງບໍລິສັດ — ຂໍ້ມູນ ແລະ ຄ່າເລີ່ມຕົ້ນຂອງເງິນຫັກ) */
    value: { type: sequelize_1.DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
    purchase_date: sequelize_1.DataTypes.DATEONLY,
    /** tbl_fixed_asset._uuid — ລາຍການທີ່ມາຈາກທະບຽນຊັບສົມບັດຄົງທີ່ */
    fixed_asset_id: sequelize_1.DataTypes.INTEGER,
    note: sequelize_1.DataTypes.STRING(255),
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.ITEM_ACTIVE },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "AssetItem", tableName: "tbl_asset_item", timestamps: true });
class AssetIssue extends sequelize_1.Model {
}
exports.AssetIssue = AssetIssue;
AssetIssue.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    item_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    qty: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    issued_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    issue_note: sequelize_1.DataTypes.STRING(255),
    issuedbyid: sequelize_1.DataTypes.INTEGER,
    /** ພະນັກງານກົດຢືນຢັນວ່າໄດ້ຮັບແລ້ວ (app) */
    received_at: sequelize_1.DataTypes.DATE,
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.ISSUE_HOLDING },
    returned_date: sequelize_1.DataTypes.DATEONLY,
    return_condition: sequelize_1.DataTypes.TINYINT,
    return_note: sequelize_1.DataTypes.STRING(255),
    returnedbyid: sequelize_1.DataTypes.INTEGER,
    /** ເງິນຫັກຈາກເງິນເດືອນ (ເສຍຫາຍ / ເສຍ) — ສະກຸນ currency_id, ເດືອນເງິນເດືອນ deduct_period (YYYY-MM) */
    deduction: { type: sequelize_1.DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 },
    deduct_period: sequelize_1.DataTypes.STRING(7),
    currency_id: sequelize_1.DataTypes.INTEGER,
    request_id: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "AssetIssue", tableName: "tbl_asset_issue", timestamps: true });
class AssetRequest extends sequelize_1.Model {
}
exports.AssetRequest = AssetRequest;
AssetRequest.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    category: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "other" },
    /** ຂໍຫຍັງ (ເຊັ່ນ "ໂນດບຸກ ສຳລັບງານອອກແບບ") */
    title: { type: sequelize_1.DataTypes.STRING(200), allowNull: false },
    qty: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    reason: sequelize_1.DataTypes.STRING(500),
    needed_date: sequelize_1.DataTypes.DATEONLY,
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.REQUEST_PENDING },
    reviewedbyid: sequelize_1.DataTypes.INTEGER,
    reviewedAt: sequelize_1.DataTypes.DATE,
    review_note: sequelize_1.DataTypes.STRING(255),
    /** ການເບີກທີ່ HR ເຮັດໃຫ້ຕາມຄຳຂໍນີ້ */
    issue_id: sequelize_1.DataTypes.INTEGER,
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "AssetRequest", tableName: "tbl_asset_request", timestamps: true });
class AssetSetting extends sequelize_1.Model {
}
exports.AssetSetting = AssetSetting;
AssetSetting.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    /** 1 = ພິມໃບມອບ-ຮັບຊັບສິນ (A5) ໃຫ້ພະນັກງານເຊັນຕອນເບີກ / ຮັບຄືນ */
    handover_form: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "AssetSetting", tableName: "tbl_asset_setting", timestamps: true });
/**
 * tbl_asset_category: ປະເພດຊັບສິນຂອງບໍລິສັດ — ເລີ່ມຕົ້ນ 8 ປະເພດ (code = it, phone…), HR ເພີ່ມ / ປ່ຽນຊື່ / ໄອຄອນ / ລຳດັບ / ລຶບເອງ.
 * key ທີ່ເກັບໃນ item.category / request.category = code (ປະເພດເລີ່ມຕົ້ນ) ຫຼື "c<_uuid>" (ປະເພດທີ່ເພີ່ມເອງ).
 * ລຶບແລ້ວເກັບແຖວໄວ້ (removed = 1) ໃຫ້ລາຍການເກົ່າຍັງມີຊື່
 */
class AssetCategoryRow extends sequelize_1.Model {
}
exports.AssetCategoryRow = AssetCategoryRow;
AssetCategoryRow.init({
    _uuid: { type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: sequelize_1.DataTypes.STRING(20),
    name: { type: sequelize_1.DataTypes.STRING(100), allowNull: false },
    icon: sequelize_1.DataTypes.STRING(50),
    sort_order: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    removed: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, { sequelize: database_1.default, modelName: "AssetCategoryRow", tableName: "tbl_asset_category", timestamps: true });
AssetIssue.belongsTo(AssetItem, { foreignKey: "item_id", as: "item", constraints: false });
AssetIssue.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
AssetItem.hasMany(AssetIssue, { foreignKey: "item_id", as: "issues", constraints: false });
AssetRequest.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
for (const model of [AssetItem, AssetIssue, AssetRequest, AssetSetting, AssetCategoryRow]) {
    (0, tenant_1.companyScoped)(model);
    (0, autoSync_1.autoSync)(model);
}
(0, branchScope_1.branchScoped)(AssetIssue);
(0, branchScope_1.branchScoped)(AssetRequest);
