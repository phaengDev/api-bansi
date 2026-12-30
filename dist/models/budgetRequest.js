"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BudgetRequestSetting = exports.BudgetRequestLog = exports.BudgetRequestFile = exports.BudgetRequestItem = exports.BudgetRequest = exports.BUDGET_KINDS = exports.FILE_RECEIPT = exports.FILE_QUOTE = exports.PAY_TO_SHOP = exports.PAY_TO_REQUESTER = exports.BR_WAITING = exports.BR_OVER = exports.BR_DRAFT = exports.BR_RETURNED = exports.BR_DONE = exports.BR_SETTLING = exports.BR_PAID = exports.BR_CANCELLED = exports.BR_REJECTED = exports.BR_APPROVED = exports.BR_PENDING = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
const employee_1 = __importDefault(require("./employee"));
/**
 * ສະເໜີງົບ (HR) — ຫົວໜ້າຂໍງົບຈັດງານ / ຈັດຊື້ ກ່ອນໃຊ້ເງິນ: ລາຍການ + ລາຄາ → ຜູ້ມີສິດ approve_budget (ປະທານ) ອະນຸມັດ → ບັນຊີຈ່າຍ.
 * - tbl_budget_request: ໃບສະເໜີ. currency_id null = ກີບ; amount = ລວມລາຍການ; sub_category_id = ລາຍການລາຍຈ່າຍ (ງົບປະມານທີ່ຕັດ)
 *   pay_mode 1 ມອບເງິນໃຫ້ຜູ້ສະເໜີ (ຕ້ອງສະຫຼຸບການໃຊ້ → ລາຍຈ່າຍບັນທຶກຕອນບັນຊີຢືນຢັນ), 2 ບັນຊີຈ່າຍໃຫ້ຮ້ານໂດຍກົງ (ລາຍຈ່າຍບັນທຶກທັນທີ = ຈົບ)
 * - tbl_budget_request_item: ລາຍການ (amount = ແຜນ, actual = ໃຊ້ຈິງ; extra 1 = ລາຍການທີ່ເພີ່ມຕອນສະຫຼຸບ)
 * - tbl_budget_request_file: kind 1 ໃບສະເໜີລາຄາ, 2 ໃບບິນຕອນສະຫຼຸບ (ໄຟລ໌ຢູ່ private/budget-files)
 * - tbl_budget_request_log: ເສັ້ນທາງຂອງໃບ (ໃຜ ເຮັດຫຍັງ ມື້ໃດ)
 * - tbl_budget_request_setting: extra_ids = ຄົນທີ່ HR ໃຫ້ສະເໜີໄດ້ນຳ (ຫົວໜ້າທີ່ມີລູກທີມ ໄດ້ເອງ), blocked_ids = ຫົວໜ້າທີ່ HR ປິດສິດ, settle_days = ຕ້ອງສະຫຼຸບພາຍໃນຈັກມື້
 */
exports.BR_PENDING = 1;
exports.BR_APPROVED = 2;
exports.BR_REJECTED = 3;
exports.BR_CANCELLED = 4;
/** ຜູ້ສະເໜີໄດ້ຮັບເງິນແລ້ວ — ລໍສະຫຼຸບການໃຊ້ */
exports.BR_PAID = 5;
/** ສະຫຼຸບແລ້ວ — ລໍບັນຊີຢືນຢັນ */
exports.BR_SETTLING = 6;
exports.BR_DONE = 7;
/** ປະທານ / ບັນຊີ ສົ່ງກັບໃຫ້ແກ້ */
exports.BR_RETURNED = 8;
exports.BR_DRAFT = 9;
/** ໃຊ້ຈິງເກີນເງິນທີ່ໄດ້ຮັບ — ລໍປະທານອະນຸມັດສ່ວນເກີນ */
exports.BR_OVER = 10;
/** ລໍຜູ້ມີສິດອະນຸມັດ */
exports.BR_WAITING = [exports.BR_PENDING, exports.BR_OVER];
exports.PAY_TO_REQUESTER = 1;
exports.PAY_TO_SHOP = 2;
exports.FILE_QUOTE = 1;
exports.FILE_RECEIPT = 2;
exports.BUDGET_KINDS = ["event", "purchase", "other"];
class BudgetRequest extends sequelize_1.Model {
}
exports.BudgetRequest = BudgetRequest;
/** ສ້າງໃໝ່ທຸກຖັນ (Sequelize ແກ້ object ຂອງ attribute) */
const money = () => ({ type: sequelize_1.DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 });
const id = () => ({ type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const stamps = () => ({
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
});
BudgetRequest.init({
    _uuid: id(),
    number: sequelize_1.DataTypes.STRING(30),
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    kind: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "other" },
    title: { type: sequelize_1.DataTypes.STRING(200), allowNull: false },
    reason: sequelize_1.DataTypes.STRING(1000),
    needed_date: sequelize_1.DataTypes.DATEONLY,
    currency_id: sequelize_1.DataTypes.INTEGER,
    amount: money(),
    sub_category_id: sequelize_1.DataTypes.INTEGER,
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.BR_DRAFT },
    submittedAt: sequelize_1.DataTypes.DATE,
    review_note: sequelize_1.DataTypes.STRING(255),
    reviewedbyid: sequelize_1.DataTypes.INTEGER,
    reviewedAt: sequelize_1.DataTypes.DATE,
    pay_mode: sequelize_1.DataTypes.TINYINT,
    /** ບັນຊີເງິນທີ່ຈ່າຍ (null = ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ) */
    account_id: sequelize_1.DataTypes.INTEGER,
    pay_date: sequelize_1.DataTypes.DATEONLY,
    /** ອັດຕາແລກປ່ຽນຕອນຈ່າຍ — ລ້າງເງິນລ່ວງໜ້າຕອນສະຫຼຸບດ້ວຍອັດຕາດຽວກັນ */
    pay_rate: sequelize_1.DataTypes.DECIMAL(18, 6),
    paid_amount: money(),
    paidbyid: sequelize_1.DataTypes.INTEGER,
    settle_due: sequelize_1.DataTypes.DATEONLY,
    last_reminded: sequelize_1.DataTypes.DATEONLY,
    actual: money(),
    settle_note: sequelize_1.DataTypes.STRING(1000),
    settledAt: sequelize_1.DataTypes.DATE,
    confirm_date: sequelize_1.DataTypes.DATEONLY,
    /** ບັນຊີທີ່ຮັບເງິນເຫຼືອຄືນ / ຈ່າຍເພີ່ມ */
    confirm_account_id: sequelize_1.DataTypes.INTEGER,
    confirmedAt: sequelize_1.DataTypes.DATE,
    /** tbl_expenses._uuid — ລາຍຈ່າຍທີ່ບັນທຶກຈາກໃບນີ້ */
    expense_id: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "BudgetRequest", tableName: "tbl_budget_request", timestamps: true });
class BudgetRequestItem extends sequelize_1.Model {
}
exports.BudgetRequestItem = BudgetRequestItem;
BudgetRequestItem.init({
    _uuid: id(),
    request_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    line_no: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    name: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    quantity: { type: sequelize_1.DataTypes.DECIMAL(14, 3), allowNull: false, defaultValue: 1 },
    unit: sequelize_1.DataTypes.STRING(50),
    unit_price: money(),
    amount: money(),
    actual: sequelize_1.DataTypes.DECIMAL(16, 2),
    extra: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "BudgetRequestItem", tableName: "tbl_budget_request_item", timestamps: true });
class BudgetRequestFile extends sequelize_1.Model {
}
exports.BudgetRequestFile = BudgetRequestFile;
BudgetRequestFile.init({
    _uuid: id(),
    request_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    kind: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.FILE_QUOTE },
    file_name: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    original_name: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    mime_type: sequelize_1.DataTypes.STRING(100),
    file_size: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "BudgetRequestFile", tableName: "tbl_budget_request_file", timestamps: true });
class BudgetRequestLog extends sequelize_1.Model {
}
exports.BudgetRequestLog = BudgetRequestLog;
BudgetRequestLog.init({
    _uuid: id(),
    request_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    action: { type: sequelize_1.DataTypes.STRING(20), allowNull: false },
    note: sequelize_1.DataTypes.STRING(1000),
    actor_name: sequelize_1.DataTypes.STRING(150),
    ...stamps(),
}, { sequelize: database_1.default, modelName: "BudgetRequestLog", tableName: "tbl_budget_request_log", timestamps: true });
class BudgetRequestSetting extends sequelize_1.Model {
}
exports.BudgetRequestSetting = BudgetRequestSetting;
BudgetRequestSetting.init({
    _uuid: id(),
    extra_ids: sequelize_1.DataTypes.TEXT,
    blocked_ids: sequelize_1.DataTypes.TEXT,
    settle_days: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 7 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "BudgetRequestSetting", tableName: "tbl_budget_request_setting", timestamps: true });
BudgetRequest.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
BudgetRequest.hasMany(BudgetRequestItem, { foreignKey: "request_id", as: "items", constraints: false });
BudgetRequest.hasMany(BudgetRequestFile, { foreignKey: "request_id", as: "files", constraints: false });
BudgetRequestFile.belongsTo(BudgetRequest, { foreignKey: "request_id", as: "request", constraints: false });
(0, tenant_1.companyScoped)(BudgetRequest);
(0, tenant_1.companyScoped)(BudgetRequestItem);
(0, tenant_1.companyScoped)(BudgetRequestFile);
(0, tenant_1.companyScoped)(BudgetRequestLog);
(0, tenant_1.companyScoped)(BudgetRequestSetting);
(0, branchScope_1.branchScoped)(BudgetRequest);
(0, autoSync_1.autoSync)(BudgetRequest);
(0, autoSync_1.autoSync)(BudgetRequestItem);
(0, autoSync_1.autoSync)(BudgetRequestFile);
(0, autoSync_1.autoSync)(BudgetRequestLog);
(0, autoSync_1.autoSync)(BudgetRequestSetting);
