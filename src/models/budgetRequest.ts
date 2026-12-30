import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";
import Employee from "./employee";

/**
 * ສະເໜີງົບ (HR) — ຫົວໜ້າຂໍງົບຈັດງານ / ຈັດຊື້ ກ່ອນໃຊ້ເງິນ: ລາຍການ + ລາຄາ → ຜູ້ມີສິດ approve_budget (ປະທານ) ອະນຸມັດ → ບັນຊີຈ່າຍ.
 * - tbl_budget_request: ໃບສະເໜີ. currency_id null = ກີບ; amount = ລວມລາຍການ; sub_category_id = ລາຍການລາຍຈ່າຍ (ງົບປະມານທີ່ຕັດ)
 *   pay_mode 1 ມອບເງິນໃຫ້ຜູ້ສະເໜີ (ຕ້ອງສະຫຼຸບການໃຊ້ → ລາຍຈ່າຍບັນທຶກຕອນບັນຊີຢືນຢັນ), 2 ບັນຊີຈ່າຍໃຫ້ຮ້ານໂດຍກົງ (ລາຍຈ່າຍບັນທຶກທັນທີ = ຈົບ)
 * - tbl_budget_request_item: ລາຍການ (amount = ແຜນ, actual = ໃຊ້ຈິງ; extra 1 = ລາຍການທີ່ເພີ່ມຕອນສະຫຼຸບ)
 * - tbl_budget_request_file: kind 1 ໃບສະເໜີລາຄາ, 2 ໃບບິນຕອນສະຫຼຸບ (ໄຟລ໌ຢູ່ private/budget-files)
 * - tbl_budget_request_log: ເສັ້ນທາງຂອງໃບ (ໃຜ ເຮັດຫຍັງ ມື້ໃດ)
 * - tbl_budget_request_setting: extra_ids = ຄົນທີ່ HR ໃຫ້ສະເໜີໄດ້ນຳ (ຫົວໜ້າທີ່ມີລູກທີມ ໄດ້ເອງ), blocked_ids = ຫົວໜ້າທີ່ HR ປິດສິດ, settle_days = ຕ້ອງສະຫຼຸບພາຍໃນຈັກມື້
 */
export const BR_PENDING = 1;
export const BR_APPROVED = 2;
export const BR_REJECTED = 3;
export const BR_CANCELLED = 4;
/** ຜູ້ສະເໜີໄດ້ຮັບເງິນແລ້ວ — ລໍສະຫຼຸບການໃຊ້ */
export const BR_PAID = 5;
/** ສະຫຼຸບແລ້ວ — ລໍບັນຊີຢືນຢັນ */
export const BR_SETTLING = 6;
export const BR_DONE = 7;
/** ປະທານ / ບັນຊີ ສົ່ງກັບໃຫ້ແກ້ */
export const BR_RETURNED = 8;
export const BR_DRAFT = 9;
/** ໃຊ້ຈິງເກີນເງິນທີ່ໄດ້ຮັບ — ລໍປະທານອະນຸມັດສ່ວນເກີນ */
export const BR_OVER = 10;
/** ລໍຜູ້ມີສິດອະນຸມັດ */
export const BR_WAITING = [BR_PENDING, BR_OVER];

export const PAY_TO_REQUESTER = 1;
export const PAY_TO_SHOP = 2;

export const FILE_QUOTE = 1;
export const FILE_RECEIPT = 2;

export const BUDGET_KINDS = ["event", "purchase", "other"] as const;
export type BudgetKind = (typeof BUDGET_KINDS)[number];

export class BudgetRequest extends Model {
  declare _uuid: number;
  declare number: string | null;
  declare employee_id: number;
  declare kind: BudgetKind;
  declare title: string;
  declare reason: string | null;
  declare needed_date: string | null;
  declare currency_id: number | null;
  declare amount: string;
  declare sub_category_id: number | null;
  declare status: number;
  declare submittedAt: Date | null;
  declare review_note: string | null;
  declare reviewedbyid: number | null;
  declare reviewedAt: Date | null;
  declare pay_mode: number | null;
  declare account_id: number | null;
  declare pay_date: string | null;
  declare pay_rate: string | null;
  declare paid_amount: string;
  declare paidbyid: number | null;
  declare settle_due: string | null;
  declare last_reminded: string | null;
  declare actual: string;
  declare settle_note: string | null;
  declare settledAt: Date | null;
  declare confirm_date: string | null;
  declare confirm_account_id: number | null;
  declare confirmedAt: Date | null;
  declare expense_id: number | null;
  declare createdAt: Date;
  declare updatedAt: Date;
  declare employee?: Employee;
  declare items?: BudgetRequestItem[];
  declare files?: BudgetRequestFile[];
}

/** ສ້າງໃໝ່ທຸກຖັນ (Sequelize ແກ້ object ຂອງ attribute) */
const money = () => ({ type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 });
const id = () => ({ type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const stamps = () => ({
  createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
});

BudgetRequest.init(
  {
    _uuid: id(),
    number: DataTypes.STRING(30),
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "other" },
    title: { type: DataTypes.STRING(200), allowNull: false },
    reason: DataTypes.STRING(1000),
    needed_date: DataTypes.DATEONLY,
    currency_id: DataTypes.INTEGER,
    amount: money(),
    sub_category_id: DataTypes.INTEGER,
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: BR_DRAFT },
    submittedAt: DataTypes.DATE,
    review_note: DataTypes.STRING(255),
    reviewedbyid: DataTypes.INTEGER,
    reviewedAt: DataTypes.DATE,
    pay_mode: DataTypes.TINYINT,
    /** ບັນຊີເງິນທີ່ຈ່າຍ (null = ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ) */
    account_id: DataTypes.INTEGER,
    pay_date: DataTypes.DATEONLY,
    /** ອັດຕາແລກປ່ຽນຕອນຈ່າຍ — ລ້າງເງິນລ່ວງໜ້າຕອນສະຫຼຸບດ້ວຍອັດຕາດຽວກັນ */
    pay_rate: DataTypes.DECIMAL(18, 6),
    paid_amount: money(),
    paidbyid: DataTypes.INTEGER,
    settle_due: DataTypes.DATEONLY,
    last_reminded: DataTypes.DATEONLY,
    actual: money(),
    settle_note: DataTypes.STRING(1000),
    settledAt: DataTypes.DATE,
    confirm_date: DataTypes.DATEONLY,
    /** ບັນຊີທີ່ຮັບເງິນເຫຼືອຄືນ / ຈ່າຍເພີ່ມ */
    confirm_account_id: DataTypes.INTEGER,
    confirmedAt: DataTypes.DATE,
    /** tbl_expenses._uuid — ລາຍຈ່າຍທີ່ບັນທຶກຈາກໃບນີ້ */
    expense_id: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "BudgetRequest", tableName: "tbl_budget_request", timestamps: true }
);

export class BudgetRequestItem extends Model {
  declare _uuid: number;
  declare request_id: number;
  declare line_no: number;
  declare name: string;
  declare quantity: string;
  declare unit: string | null;
  declare unit_price: string;
  declare amount: string;
  declare actual: string | null;
  declare extra: number;
}

BudgetRequestItem.init(
  {
    _uuid: id(),
    request_id: { type: DataTypes.INTEGER, allowNull: false },
    line_no: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    name: { type: DataTypes.STRING(255), allowNull: false },
    quantity: { type: DataTypes.DECIMAL(14, 3), allowNull: false, defaultValue: 1 },
    unit: DataTypes.STRING(50),
    unit_price: money(),
    amount: money(),
    actual: DataTypes.DECIMAL(16, 2),
    extra: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    ...stamps(),
  },
  { sequelize, modelName: "BudgetRequestItem", tableName: "tbl_budget_request_item", timestamps: true }
);

export class BudgetRequestFile extends Model {
  declare _uuid: number;
  declare request_id: number;
  declare kind: number;
  declare file_name: string;
  declare original_name: string;
  declare mime_type: string | null;
  declare file_size: number;
  declare request?: BudgetRequest;
}

BudgetRequestFile.init(
  {
    _uuid: id(),
    request_id: { type: DataTypes.INTEGER, allowNull: false },
    kind: { type: DataTypes.TINYINT, allowNull: false, defaultValue: FILE_QUOTE },
    file_name: { type: DataTypes.STRING(255), allowNull: false },
    original_name: { type: DataTypes.STRING(255), allowNull: false },
    mime_type: DataTypes.STRING(100),
    file_size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ...stamps(),
  },
  { sequelize, modelName: "BudgetRequestFile", tableName: "tbl_budget_request_file", timestamps: true }
);

export class BudgetRequestLog extends Model {
  declare _uuid: number;
  declare request_id: number;
  declare action: string;
  declare note: string | null;
  declare actor_name: string | null;
  declare createdAt: Date;
}

BudgetRequestLog.init(
  {
    _uuid: id(),
    request_id: { type: DataTypes.INTEGER, allowNull: false },
    action: { type: DataTypes.STRING(20), allowNull: false },
    note: DataTypes.STRING(1000),
    actor_name: DataTypes.STRING(150),
    ...stamps(),
  },
  { sequelize, modelName: "BudgetRequestLog", tableName: "tbl_budget_request_log", timestamps: true }
);

export class BudgetRequestSetting extends Model {
  declare _uuid: number;
  declare extra_ids: string | null;
  declare blocked_ids: string | null;
  declare settle_days: number;
}

BudgetRequestSetting.init(
  {
    _uuid: id(),
    extra_ids: DataTypes.TEXT,
    blocked_ids: DataTypes.TEXT,
    settle_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 7 },
    ...stamps(),
  },
  { sequelize, modelName: "BudgetRequestSetting", tableName: "tbl_budget_request_setting", timestamps: true }
);

BudgetRequest.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
BudgetRequest.hasMany(BudgetRequestItem, { foreignKey: "request_id", as: "items", constraints: false });
BudgetRequest.hasMany(BudgetRequestFile, { foreignKey: "request_id", as: "files", constraints: false });
BudgetRequestFile.belongsTo(BudgetRequest, { foreignKey: "request_id", as: "request", constraints: false });

companyScoped(BudgetRequest);
companyScoped(BudgetRequestItem);
companyScoped(BudgetRequestFile);
companyScoped(BudgetRequestLog);
companyScoped(BudgetRequestSetting);
branchScoped(BudgetRequest);
autoSync(BudgetRequest);
autoSync(BudgetRequestItem);
autoSync(BudgetRequestFile);
autoSync(BudgetRequestLog);
autoSync(BudgetRequestSetting);
