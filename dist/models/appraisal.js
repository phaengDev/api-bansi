"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppraisalAiUsage = exports.Appraisal = exports.AppraisalRound = exports.AppraisalCriterion = exports.CRITERION_KINDS = exports.ROUND_DELETED = exports.ROUND_CLOSED = exports.ROUND_OPEN = exports.APPRAISAL_CONFIRMED = exports.APPRAISAL_SUBMITTED = exports.APPRAISAL_WAITING = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const branchScope_1 = require("../utils/branchScope");
const tenant_1 = require("../utils/tenant");
const employee_1 = __importDefault(require("./employee"));
/**
 * ການປະເມີນຜົນງານ (controllers/hr/appraisalController.ts):
 * - AppraisalCriterion: ເກນຂອງບໍລິສັດ (ຊື່, ນ້ຳໜັກ %, kind = ແຫຼ່ງຂໍ້ມູນ). ຊຸດເລີ່ມຕົ້ນສ້າງເອງຄັ້ງທຳອິດ
 * - AppraisalRound: ຮອບທີ່ HR ເປີດ (ຊ່ວງວັນທີ, ກຳນົດສົ່ງ). criteria = ສຳເນົາເກນຕອນເປີດຮອບ (ແກ້ເກນພາຍຫຼັງບໍ່ກະທົບຮອບນີ້)
 * - Appraisal: 1 ແຖວ ຕໍ່ ຄົນ ຕໍ່ ຮອບ. status 1 ລໍຫົວໜ້າປະເມີນ → 2 ລໍ HR ຢືນຢັນ → 3 ຢືນຢັນແລ້ວ (ພະນັກງານເຫັນໃນ app).
 *   reviewer_employee_id = ຫົວໜ້າສາຍງານຕອນເປີດຮອບ (null = HR ປະເມີນເອງ). metrics = ຕົວເລກທີ່ລະບົບຄິດ (ສຳເນົາຕອນວິເຄາະ / ຢືນຢັນ),
 *   ai = ບົດວິເຄາະຂອງ AI (JSON), scores = ຄະແນນລາຍເກນ JSON [{ criterion_id, score 1–5 | null, note }]
 * - AppraisalAiUsage: ຈຳນວນການວິເຄາະ AI ຕໍ່ບໍລິສັດຕໍ່ມື້ (ຈຳກັດ + ນັບ token)
 */
exports.APPRAISAL_WAITING = 1;
exports.APPRAISAL_SUBMITTED = 2;
exports.APPRAISAL_CONFIRMED = 3;
exports.ROUND_OPEN = 1;
exports.ROUND_CLOSED = 2;
exports.ROUND_DELETED = 0;
/** ແຫຼ່ງຂໍ້ມູນຂອງເກນ — manual = ຫົວໜ້າໃຫ້ຄະແນນເອງ (ບໍ່ມີຕົວເລກຈາກລະບົບ) */
exports.CRITERION_KINDS = ["attendance", "tasks", "plans", "meetings", "manual"];
const id = () => ({ type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const stamps = () => ({
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
});
class AppraisalCriterion extends sequelize_1.Model {
}
exports.AppraisalCriterion = AppraisalCriterion;
AppraisalCriterion.init({
    _uuid: id(),
    name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    description: sequelize_1.DataTypes.STRING(500),
    kind: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "manual" },
    /** ນ້ຳໜັກ % (ເກນທີ່ໃຊ້ງານລວມກັນ = 100) */
    weight: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    /** 1 ໃຊ້ງານ, 0 ປິດ */
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "AppraisalCriterion", tableName: "tbl_appraisal_criterion", timestamps: true });
class AppraisalRound extends sequelize_1.Model {
}
exports.AppraisalRound = AppraisalRound;
AppraisalRound.init({
    _uuid: id(),
    name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    /** ຊ່ວງວຽກທີ່ປະເມີນ */
    start_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    end_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    /** ກຳນົດໃຫ້ຫົວໜ້າປະເມີນໃຫ້ແລ້ວ (ບໍ່ບັງຄັບ) */
    due_date: sequelize_1.DataTypes.DATEONLY,
    /** ສຳເນົາເກນຕອນເປີດຮອບ — JSON [{ id, name, description, kind, weight }] */
    criteria: { type: sequelize_1.DataTypes.TEXT, allowNull: false },
    note: sequelize_1.DataTypes.STRING(500),
    /** 1 ເປີດຢູ່, 2 ປິດແລ້ວ, 0 ລຶບ */
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.ROUND_OPEN },
    createdbyid: sequelize_1.DataTypes.INTEGER,
    closedAt: sequelize_1.DataTypes.DATE,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "AppraisalRound", tableName: "tbl_appraisal_round", timestamps: true });
class Appraisal extends sequelize_1.Model {
}
exports.Appraisal = Appraisal;
Appraisal.init({
    _uuid: id(),
    round_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    /** ຫົວໜ້າສາຍງານທີ່ປະເມີນ — null = HR ປະເມີນເອງ */
    reviewer_employee_id: sequelize_1.DataTypes.INTEGER,
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.APPRAISAL_WAITING },
    /** ຕົວເລກຈາກລະບົບ (JSON) — ສຳເນົາຕອນ AI ວິເຄາະ ແລະ ຕອນຢືນຢັນ */
    metrics: sequelize_1.DataTypes.TEXT("medium"),
    /** ບົດວິເຄາະຂອງ AI (JSON { summary, strengths, weaknesses, advice, criteria, data_notes }) */
    ai: sequelize_1.DataTypes.TEXT,
    ai_at: sequelize_1.DataTypes.DATE,
    /** ຄະແນນລາຍເກນ JSON [{ criterion_id, score, note }] */
    scores: sequelize_1.DataTypes.TEXT,
    /** ຄະແນນລວມ (ເຕັມ 100) ແລະ ເກຣດ A–E */
    total: sequelize_1.DataTypes.DECIMAL(5, 1),
    grade: sequelize_1.DataTypes.STRING(2),
    reviewer_comment: sequelize_1.DataTypes.TEXT,
    hr_comment: sequelize_1.DataTypes.TEXT,
    /** HR ສົ່ງຄືນໃຫ້ຫົວໜ້າ — ເຫດຜົນ */
    return_note: sequelize_1.DataTypes.STRING(500),
    submitted_at: sequelize_1.DataTypes.DATE,
    /** ຊື່ຜູ້ສົ່ງ (ຫົວໜ້າ ຫຼື HR ແທນ) */
    submitted_by: sequelize_1.DataTypes.STRING(150),
    confirmed_at: sequelize_1.DataTypes.DATE,
    confirmedbyid: sequelize_1.DataTypes.INTEGER,
    /** ພະນັກງານກົດ "ຮັບຊາບ" ໃນ app */
    acknowledged_at: sequelize_1.DataTypes.DATE,
    /** HR ໝາຍ "ບໍ່ປະເມີນ" (ເຫດຜົນ + ໃຜ) — ຄະແນນທີ່ມີຢູ່ເກັບໄວ້ຄືເດີມ, ເອົາກັບຄືນໄດ້ຕອນຮອບຍັງເປີດ */
    excluded_at: sequelize_1.DataTypes.DATE,
    exclude_reason: sequelize_1.DataTypes.STRING(255),
    excludedbyid: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, {
    sequelize: database_1.default, modelName: "Appraisal", tableName: "tbl_appraisal", timestamps: true,
    indexes: [{ unique: true, fields: ["round_id", "employee_id"], name: "uq_appraisal_round_employee" }],
});
Appraisal.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
Appraisal.belongsTo(employee_1.default, { foreignKey: "reviewer_employee_id", as: "reviewer", constraints: false });
Appraisal.belongsTo(AppraisalRound, { foreignKey: "round_id", as: "round", constraints: false });
class AppraisalAiUsage extends sequelize_1.Model {
}
exports.AppraisalAiUsage = AppraisalAiUsage;
AppraisalAiUsage.init({
    _uuid: id(),
    usage_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    requests: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    input_tokens: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    output_tokens: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "AppraisalAiUsage", tableName: "tbl_appraisal_ai_usage", timestamps: true });
for (const model of [AppraisalCriterion, AppraisalRound, Appraisal, AppraisalAiUsage]) {
    (0, tenant_1.companyScoped)(model);
    (0, autoSync_1.autoSync)(model);
}
(0, branchScope_1.branchScoped)(Appraisal);
