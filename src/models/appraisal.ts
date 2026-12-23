import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { branchScoped } from "../utils/branchScope";
import { companyScoped } from "../utils/tenant";
import Employee from "./employee";

/**
 * ການປະເມີນຜົນງານ (controllers/hr/appraisalController.ts):
 * - AppraisalCriterion: ເກນຂອງບໍລິສັດ (ຊື່, ນ້ຳໜັກ %, kind = ແຫຼ່ງຂໍ້ມູນ). ຊຸດເລີ່ມຕົ້ນສ້າງເອງຄັ້ງທຳອິດ
 * - AppraisalRound: ຮອບທີ່ HR ເປີດ (ຊ່ວງວັນທີ, ກຳນົດສົ່ງ). criteria = ສຳເນົາເກນຕອນເປີດຮອບ (ແກ້ເກນພາຍຫຼັງບໍ່ກະທົບຮອບນີ້)
 * - Appraisal: 1 ແຖວ ຕໍ່ ຄົນ ຕໍ່ ຮອບ. status 1 ລໍຫົວໜ້າປະເມີນ → 2 ລໍ HR ຢືນຢັນ → 3 ຢືນຢັນແລ້ວ (ພະນັກງານເຫັນໃນ app).
 *   reviewer_employee_id = ຫົວໜ້າສາຍງານຕອນເປີດຮອບ (null = HR ປະເມີນເອງ). metrics = ຕົວເລກທີ່ລະບົບຄິດ (ສຳເນົາຕອນວິເຄາະ / ຢືນຢັນ),
 *   ai = ບົດວິເຄາະຂອງ AI (JSON), scores = ຄະແນນລາຍເກນ JSON [{ criterion_id, score 1–5 | null, note }]
 * - AppraisalAiUsage: ຈຳນວນການວິເຄາະ AI ຕໍ່ບໍລິສັດຕໍ່ມື້ (ຈຳກັດ + ນັບ token)
 */
export const APPRAISAL_WAITING = 1;
export const APPRAISAL_SUBMITTED = 2;
export const APPRAISAL_CONFIRMED = 3;

export const ROUND_OPEN = 1;
export const ROUND_CLOSED = 2;
export const ROUND_DELETED = 0;

/** ແຫຼ່ງຂໍ້ມູນຂອງເກນ — manual = ຫົວໜ້າໃຫ້ຄະແນນເອງ (ບໍ່ມີຕົວເລກຈາກລະບົບ) */
export const CRITERION_KINDS = ["attendance", "tasks", "plans", "meetings", "manual"] as const;
export type CriterionKind = (typeof CRITERION_KINDS)[number];

const id = () => ({ type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const stamps = () => ({
  createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
});

export class AppraisalCriterion extends Model {
  public _uuid!: number;
  public name!: string;
  public description!: string | null;
  public kind!: CriterionKind;
  public weight!: number;
  public sort!: number;
  public status!: number;
}

AppraisalCriterion.init(
  {
    _uuid: id(),
    name: { type: DataTypes.STRING(120), allowNull: false },
    description: DataTypes.STRING(500),
    kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "manual" },
    /** ນ້ຳໜັກ % (ເກນທີ່ໃຊ້ງານລວມກັນ = 100) */
    weight: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    /** 1 ໃຊ້ງານ, 0 ປິດ */
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    ...stamps(),
  },
  { sequelize, modelName: "AppraisalCriterion", tableName: "tbl_appraisal_criterion", timestamps: true }
);

export class AppraisalRound extends Model {
  public _uuid!: number;
  public name!: string;
  public start_date!: string;
  public end_date!: string;
  public due_date!: string | null;
  public criteria!: string;
  public note!: string | null;
  public status!: number;
  public createdbyid!: number | null;
  public closedAt!: Date | null;
  public createdAt!: Date;
}

AppraisalRound.init(
  {
    _uuid: id(),
    name: { type: DataTypes.STRING(120), allowNull: false },
    /** ຊ່ວງວຽກທີ່ປະເມີນ */
    start_date: { type: DataTypes.DATEONLY, allowNull: false },
    end_date: { type: DataTypes.DATEONLY, allowNull: false },
    /** ກຳນົດໃຫ້ຫົວໜ້າປະເມີນໃຫ້ແລ້ວ (ບໍ່ບັງຄັບ) */
    due_date: DataTypes.DATEONLY,
    /** ສຳເນົາເກນຕອນເປີດຮອບ — JSON [{ id, name, description, kind, weight }] */
    criteria: { type: DataTypes.TEXT, allowNull: false },
    note: DataTypes.STRING(500),
    /** 1 ເປີດຢູ່, 2 ປິດແລ້ວ, 0 ລຶບ */
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: ROUND_OPEN },
    createdbyid: DataTypes.INTEGER,
    closedAt: DataTypes.DATE,
    ...stamps(),
  },
  { sequelize, modelName: "AppraisalRound", tableName: "tbl_appraisal_round", timestamps: true }
);

export class Appraisal extends Model {
  public _uuid!: number;
  public round_id!: number;
  public employee_id!: number;
  public reviewer_employee_id!: number | null;
  public status!: number;
  public metrics!: string | null;
  public ai!: string | null;
  public ai_at!: Date | null;
  public scores!: string | null;
  public total!: number | null;
  public grade!: string | null;
  public reviewer_comment!: string | null;
  public hr_comment!: string | null;
  public return_note!: string | null;
  public submitted_at!: Date | null;
  public submitted_by!: string | null;
  public confirmed_at!: Date | null;
  public confirmedbyid!: number | null;
  public acknowledged_at!: Date | null;
  /** HR ໝາຍ "ບໍ່ປະເມີນ" — ຍັງຢູ່ໃນຮອບ ແຕ່ບໍ່ນັບ ແລະ ຫົວໜ້າບໍ່ເຫັນ; null = ປະເມີນຕາມປົກກະຕິ */
  public excluded_at!: Date | null;
  public exclude_reason!: string | null;
  public excludedbyid!: number | null;
  public updatedAt!: Date;
  public employee?: Employee;
  public reviewer?: Employee | null;
}

Appraisal.init(
  {
    _uuid: id(),
    round_id: { type: DataTypes.INTEGER, allowNull: false },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    /** ຫົວໜ້າສາຍງານທີ່ປະເມີນ — null = HR ປະເມີນເອງ */
    reviewer_employee_id: DataTypes.INTEGER,
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: APPRAISAL_WAITING },
    /** ຕົວເລກຈາກລະບົບ (JSON) — ສຳເນົາຕອນ AI ວິເຄາະ ແລະ ຕອນຢືນຢັນ */
    metrics: DataTypes.TEXT("medium"),
    /** ບົດວິເຄາະຂອງ AI (JSON { summary, strengths, weaknesses, advice, criteria, data_notes }) */
    ai: DataTypes.TEXT,
    ai_at: DataTypes.DATE,
    /** ຄະແນນລາຍເກນ JSON [{ criterion_id, score, note }] */
    scores: DataTypes.TEXT,
    /** ຄະແນນລວມ (ເຕັມ 100) ແລະ ເກຣດ A–E */
    total: DataTypes.DECIMAL(5, 1),
    grade: DataTypes.STRING(2),
    reviewer_comment: DataTypes.TEXT,
    hr_comment: DataTypes.TEXT,
    /** HR ສົ່ງຄືນໃຫ້ຫົວໜ້າ — ເຫດຜົນ */
    return_note: DataTypes.STRING(500),
    submitted_at: DataTypes.DATE,
    /** ຊື່ຜູ້ສົ່ງ (ຫົວໜ້າ ຫຼື HR ແທນ) */
    submitted_by: DataTypes.STRING(150),
    confirmed_at: DataTypes.DATE,
    confirmedbyid: DataTypes.INTEGER,
    /** ພະນັກງານກົດ "ຮັບຊາບ" ໃນ app */
    acknowledged_at: DataTypes.DATE,
    /** HR ໝາຍ "ບໍ່ປະເມີນ" (ເຫດຜົນ + ໃຜ) — ຄະແນນທີ່ມີຢູ່ເກັບໄວ້ຄືເດີມ, ເອົາກັບຄືນໄດ້ຕອນຮອບຍັງເປີດ */
    excluded_at: DataTypes.DATE,
    exclude_reason: DataTypes.STRING(255),
    excludedbyid: DataTypes.INTEGER,
    ...stamps(),
  },
  {
    sequelize, modelName: "Appraisal", tableName: "tbl_appraisal", timestamps: true,
    indexes: [{ unique: true, fields: ["round_id", "employee_id"], name: "uq_appraisal_round_employee" }],
  }
);

Appraisal.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
Appraisal.belongsTo(Employee, { foreignKey: "reviewer_employee_id", as: "reviewer", constraints: false });
Appraisal.belongsTo(AppraisalRound, { foreignKey: "round_id", as: "round", constraints: false });

export class AppraisalAiUsage extends Model {
  public _uuid!: number;
  public usage_date!: string;
  public requests!: number;
  public input_tokens!: number;
  public output_tokens!: number;
}

AppraisalAiUsage.init(
  {
    _uuid: id(),
    usage_date: { type: DataTypes.DATEONLY, allowNull: false },
    requests: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    input_tokens: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    output_tokens: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ...stamps(),
  },
  { sequelize, modelName: "AppraisalAiUsage", tableName: "tbl_appraisal_ai_usage", timestamps: true }
);

for (const model of [AppraisalCriterion, AppraisalRound, Appraisal, AppraisalAiUsage]) {
  companyScoped(model);
  autoSync(model);
}
branchScoped(Appraisal);
