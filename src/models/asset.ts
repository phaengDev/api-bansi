import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import { branchScoped } from "../utils/branchScope";
import Employee from "./employee";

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
export const ASSET_CATEGORIES = ["it", "phone", "vehicle", "furniture", "uniform", "key", "tool", "other"] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];
export const ASSET_CATEGORY_NAMES: Record<AssetCategory, string> = {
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
export const ASSET_CATEGORY_ICONS: Record<AssetCategory, string> = {
  it: "fa-laptop",
  phone: "fa-mobile-screen",
  vehicle: "fa-motorcycle",
  furniture: "fa-chair",
  uniform: "fa-shirt",
  key: "fa-key",
  tool: "fa-screwdriver-wrench",
  other: "fa-box",
};

export const ITEM_ACTIVE = 1;
export const ITEM_RETIRED = 2;

export const ISSUE_HOLDING = 1;
export const ISSUE_RETURNED = 2;

export const CONDITION_GOOD = 1;
export const CONDITION_DAMAGED = 2;
export const CONDITION_LOST = 3;

export const REQUEST_PENDING = 1;
export const REQUEST_APPROVED = 2;
export const REQUEST_REJECTED = 3;
export const REQUEST_CANCELLED = 4;
export const REQUEST_FULFILLED = 5;

export class AssetItem extends Model {
  declare _uuid: number;
  declare code: string | null;
  declare name: string;
  declare category: string;
  declare serial_no: string | null;
  declare quantity: number;
  declare unit: string | null;
  declare value: string;
  declare purchase_date: string | null;
  declare fixed_asset_id: number | null;
  declare note: string | null;
  declare status: number;
  declare createdbyid: number | null;
  declare createdAt: Date;
  declare updatedAt: Date;
}

AssetItem.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: DataTypes.STRING(40),
    name: { type: DataTypes.STRING(200), allowNull: false },
    category: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "other" },
    serial_no: DataTypes.STRING(100),
    quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    unit: DataTypes.STRING(30),
    /** ລາຄາຕໍ່ອັນ (ສະກຸນຂອງບໍລິສັດ — ຂໍ້ມູນ ແລະ ຄ່າເລີ່ມຕົ້ນຂອງເງິນຫັກ) */
    value: { type: DataTypes.DECIMAL(18, 2), allowNull: false, defaultValue: 0 },
    purchase_date: DataTypes.DATEONLY,
    /** tbl_fixed_asset._uuid — ລາຍການທີ່ມາຈາກທະບຽນຊັບສົມບັດຄົງທີ່ */
    fixed_asset_id: DataTypes.INTEGER,
    note: DataTypes.STRING(255),
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: ITEM_ACTIVE },
    createdbyid: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "AssetItem", tableName: "tbl_asset_item", timestamps: true }
);

export class AssetIssue extends Model {
  declare _uuid: number;
  declare item_id: number;
  declare employee_id: number;
  declare qty: number;
  declare issued_date: string;
  declare issue_note: string | null;
  declare issuedbyid: number | null;
  declare received_at: Date | null;
  declare status: number;
  declare returned_date: string | null;
  declare return_condition: number | null;
  declare return_note: string | null;
  declare returnedbyid: number | null;
  declare deduction: string;
  declare deduct_period: string | null;
  declare currency_id: number | null;
  declare request_id: number | null;
  declare createdAt: Date;
  declare updatedAt: Date;
  declare item?: AssetItem;
  declare employee?: Employee;
}

AssetIssue.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    item_id: { type: DataTypes.INTEGER, allowNull: false },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    issued_date: { type: DataTypes.DATEONLY, allowNull: false },
    issue_note: DataTypes.STRING(255),
    issuedbyid: DataTypes.INTEGER,
    /** ພະນັກງານກົດຢືນຢັນວ່າໄດ້ຮັບແລ້ວ (app) */
    received_at: DataTypes.DATE,
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: ISSUE_HOLDING },
    returned_date: DataTypes.DATEONLY,
    return_condition: DataTypes.TINYINT,
    return_note: DataTypes.STRING(255),
    returnedbyid: DataTypes.INTEGER,
    /** ເງິນຫັກຈາກເງິນເດືອນ (ເສຍຫາຍ / ເສຍ) — ສະກຸນ currency_id, ເດືອນເງິນເດືອນ deduct_period (YYYY-MM) */
    deduction: { type: DataTypes.DECIMAL(16, 2), allowNull: false, defaultValue: 0 },
    deduct_period: DataTypes.STRING(7),
    currency_id: DataTypes.INTEGER,
    request_id: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "AssetIssue", tableName: "tbl_asset_issue", timestamps: true }
);

export class AssetRequest extends Model {
  declare _uuid: number;
  declare employee_id: number;
  declare category: string;
  declare title: string;
  declare qty: number;
  declare reason: string | null;
  declare needed_date: string | null;
  declare status: number;
  declare reviewedbyid: number | null;
  declare reviewedAt: Date | null;
  declare review_note: string | null;
  declare issue_id: number | null;
  declare createdAt: Date;
  declare updatedAt: Date;
  declare employee?: Employee;
}

AssetRequest.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    category: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "other" },
    /** ຂໍຫຍັງ (ເຊັ່ນ "ໂນດບຸກ ສຳລັບງານອອກແບບ") */
    title: { type: DataTypes.STRING(200), allowNull: false },
    qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    reason: DataTypes.STRING(500),
    needed_date: DataTypes.DATEONLY,
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: REQUEST_PENDING },
    reviewedbyid: DataTypes.INTEGER,
    reviewedAt: DataTypes.DATE,
    review_note: DataTypes.STRING(255),
    /** ການເບີກທີ່ HR ເຮັດໃຫ້ຕາມຄຳຂໍນີ້ */
    issue_id: DataTypes.INTEGER,
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "AssetRequest", tableName: "tbl_asset_request", timestamps: true }
);

export class AssetSetting extends Model {
  declare _uuid: number;
  declare handover_form: number;
  declare createdAt: Date;
  declare updatedAt: Date;
}

AssetSetting.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    /** 1 = ພິມໃບມອບ-ຮັບຊັບສິນ (A5) ໃຫ້ພະນັກງານເຊັນຕອນເບີກ / ຮັບຄືນ */
    handover_form: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "AssetSetting", tableName: "tbl_asset_setting", timestamps: true }
);

/**
 * tbl_asset_category: ປະເພດຊັບສິນຂອງບໍລິສັດ — ເລີ່ມຕົ້ນ 8 ປະເພດ (code = it, phone…), HR ເພີ່ມ / ປ່ຽນຊື່ / ໄອຄອນ / ລຳດັບ / ລຶບເອງ.
 * key ທີ່ເກັບໃນ item.category / request.category = code (ປະເພດເລີ່ມຕົ້ນ) ຫຼື "c<_uuid>" (ປະເພດທີ່ເພີ່ມເອງ).
 * ລຶບແລ້ວເກັບແຖວໄວ້ (removed = 1) ໃຫ້ລາຍການເກົ່າຍັງມີຊື່
 */
export class AssetCategoryRow extends Model {
  declare _uuid: number;
  declare code: string | null;
  declare name: string;
  declare icon: string | null;
  declare sort_order: number;
  declare removed: number;
  declare createdAt: Date;
  declare updatedAt: Date;
}

AssetCategoryRow.init(
  {
    _uuid: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    code: DataTypes.STRING(20),
    name: { type: DataTypes.STRING(100), allowNull: false },
    icon: DataTypes.STRING(50),
    sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    removed: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { sequelize, modelName: "AssetCategoryRow", tableName: "tbl_asset_category", timestamps: true }
);

AssetIssue.belongsTo(AssetItem, { foreignKey: "item_id", as: "item", constraints: false });
AssetIssue.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
AssetItem.hasMany(AssetIssue, { foreignKey: "item_id", as: "issues", constraints: false });
AssetRequest.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });

for (const model of [AssetItem, AssetIssue, AssetRequest, AssetSetting, AssetCategoryRow]) {
  companyScoped(model);
  autoSync(model);
}
branchScoped(AssetIssue);
branchScoped(AssetRequest);
