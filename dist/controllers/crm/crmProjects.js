"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.quotesPerStage = exports.backfillProjects = exports.defaultProject = exports.createStages = exports.stageInProject = exports.firstStageOf = exports.stagesOf = exports.stageInclude = exports.projectInclude = exports.DEFAULT_STAGES = exports.inStageOrder = exports.KIND_COLORS = exports.STAGE_KINDS = exports.REQUIRED_KINDS = exports.PROJECT_CLOSED = exports.PROJECT_ACTIVE = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const crm_1 = __importStar(require("../../models/crm"));
const tenant_1 = require("../../utils/tenant");
/**
 * ໂປຣເຈັກ ແລະ ຂັ້ນຕອນຂອງມັນ (tbl_crm_project, tbl_crm_stage) — ສ່ວນທີ່ໃບສະເໜີລາຄາໃຊ້ (crmController). API ຈັດການຢູ່ crmProjectController.
 * ແຕ່ລະໂປຣເຈັກຕັ້ງຂັ້ນຕອນເອງ (ຊື່, ສີ, ລຳດັບ, ຈັກຂັ້ນກໍ່ໄດ້). ທຸກຂັ້ນມີ "ປະເພດ" (status) = ສະຖານະຫຼັກຂອງໃບ 1 ຮ່າງ, 2 ກຳລັງຕິດຕາມ,
 * 3 ປິດໄດ້, 4 ຍົກເລີກ, 5 ພັກ — ເຕືອນນັດ, ລາຍງານ, app ແລະ ກົດເກນຕ່າງໆ ອ່ານ quote.status ຈຶ່ງບໍ່ຂຶ້ນກັບຊື່ຂັ້ນ.
 * quote.status ຕ້ອງກົງກັບ status ຂອງ stage_id ສະເໝີ: ປ່ຽນຜ່ານ applyStatus / recordActivity (crmController) ເທົ່ານັ້ນ
 */
exports.PROJECT_ACTIVE = 1;
exports.PROJECT_CLOSED = 2;
const DRAFT = 1;
const FOLLOWING = 2;
const WON = 3;
const LOST = 4;
const HOLD = 5;
/** ທຸກໂປຣເຈັກຕ້ອງມີຢ່າງໜ້ອຍ 1 ຂັ້ນຂອງແຕ່ລະປະເພດນີ້ (ພັກ = ມີຫຼືບໍ່ມີກໍ່ໄດ້) */
exports.REQUIRED_KINDS = [DRAFT, FOLLOWING, WON, LOST];
exports.STAGE_KINDS = [DRAFT, FOLLOWING, HOLD, WON, LOST];
exports.KIND_COLORS = { 1: "#64748b", 2: "#1d7fc4", 5: "#d08a12", 3: "#12a06c", 4: "#d93a41" };
/** ຮ່າງຢູ່ຕົ້ນ, ປິດໄດ້ ແລະ ຍົກເລີກຢູ່ທ້າຍ; ກຳລັງຕິດຕາມ / ພັກ ສະຫຼັບກັນໄດ້ຕາມໃຈ */
const KIND_RANK = { 1: 0, 2: 1, 5: 1, 3: 2, 4: 3 };
const inStageOrder = (stages) => stages.map((stage, index) => ({ stage, index }))
    .sort((a, b) => KIND_RANK[Number(a.stage.status)] - KIND_RANK[Number(b.stage.status)] || a.index - b.index)
    .map(({ stage }) => stage);
exports.inStageOrder = inStageOrder;
/** ຂັ້ນເລີ່ມຕົ້ນ (ໂປຣເຈັກທົ່ວໄປ ແລະ ໂປຣເຈັກໃໝ່ທີ່ບໍ່ໄດ້ສົ່ງຂັ້ນມາ) — ໜ້າເວັບແປຊື່ມາດຕະຖານນີ້ຕາມພາສາ */
exports.DEFAULT_STAGES = [
    { name: "ຮ່າງ", status: DRAFT },
    { name: "ກຳລັງຕິດຕາມ", status: FOLLOWING },
    { name: "ພັກຕິດຕາມ", status: HOLD },
    { name: "ປິດໄດ້", status: WON },
    { name: "ຍົກເລີກ", status: LOST },
].map((s) => ({ ...s, color: exports.KIND_COLORS[s.status] }));
const DEFAULT_PROJECT = "ການຂາຍທົ່ວໄປ";
const stageAttrs = ["_uuid", "project_id", "name", "status", "color", "sort_order", "removed"];
/** ໂປຣເຈັກ ແລະ ຂັ້ນປັດຈຸບັນຂອງໃບ (ລາຍການ / ລາຍລະອຽດ) */
exports.projectInclude = { model: crm_1.CrmProject, as: "project", attributes: ["_uuid", "name", "color", "status"] };
exports.stageInclude = { model: crm_1.CrmStage, as: "stage", attributes: stageAttrs };
/** ຂັ້ນທີ່ໃຊ້ຢູ່ຂອງໂປຣເຈັກ ຕາມລຳດັບ */
const stagesOf = (projectId, t) => crm_1.CrmStage.findAll({ where: { project_id: projectId, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t });
exports.stagesOf = stagesOf;
/** ຂັ້ນທຳອິດຂອງປະເພດ status; ໂປຣເຈັກບໍ່ມີຂັ້ນພັກ = null */
const firstStageOf = (projectId, status, t) => projectId
    ? crm_1.CrmStage.findOne({ where: { project_id: projectId, status, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t })
    : Promise.resolve(null);
exports.firstStageOf = firstStageOf;
/** ຂັ້ນ id ຂອງໂປຣເຈັກນີ້ (ທີ່ໃຊ້ຢູ່) — lock ກັນບໍ່ໃຫ້ຖືກລຶບລະຫວ່າງຍ້າຍໃບເຂົ້າ */
const stageInProject = (projectId, stageId, t) => projectId && stageId > 0
    ? crm_1.CrmStage.findOne({ where: { _uuid: stageId, project_id: projectId, removed: 0 }, transaction: t, lock: t.LOCK.UPDATE })
    : Promise.resolve(null);
exports.stageInProject = stageInProject;
const createStages = (projectId, stages, t) => crm_1.CrmStage.bulkCreate((0, exports.inStageOrder)(stages).map((s, i) => ({ ...s, project_id: projectId, sort_order: i + 1 })), { transaction: t });
exports.createStages = createStages;
/** ໂປຣເຈັກທົ່ວໄປຂອງບໍລິສັດ (is_default) — ຍັງບໍ່ມີ = ສ້າງພ້ອມ 5 ຂັ້ນມາດຕະຖານ */
const defaultProject = async (t) => {
    const found = await crm_1.CrmProject.findOne({ where: { is_default: 1 }, order: [["_uuid", "ASC"]], transaction: t });
    if (found)
        return found;
    const row = await crm_1.CrmProject.create({ name: DEFAULT_PROJECT, color: "#0c8a62", is_default: 1, status: exports.PROJECT_ACTIVE }, { transaction: t });
    await (0, exports.createStages)(row._uuid, exports.DEFAULT_STAGES, t);
    return row;
};
exports.defaultProject = defaultProject;
/**
 * ໃບ ແລະ ເສັ້ນທາງທີ່ມີກ່ອນມີໂປຣເຈັກ → ໂປຣເຈັກທົ່ວໄປ, ຂັ້ນຕາມສະຖານະ. ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany (ຫຼັງ backfillStageLogs);
 * ເຮັດສະເພາະແຖວທີ່ຍັງວ່າງ
 */
const backfillProjects = async () => {
    const project = await (0, exports.defaultProject)();
    const stages = [];
    for (const status of exports.STAGE_KINDS) {
        const stage = (await (0, exports.firstStageOf)(project._uuid, status)) ?? (await (0, exports.firstStageOf)(project._uuid, FOLLOWING));
        if (stage)
            stages.push({ status, stageId: stage._uuid });
    }
    // ທຸກໃບກ່ອນ ແລ້ວຈຶ່ງເສັ້ນທາງ — ເສັ້ນທາງຂອງໃບໜຶ່ງມີຫຼາຍສະຖານະ ແລະ ເບິ່ງ project_id ຂອງໃບ
    let moved = 0;
    for (const { status, stageId } of stages) {
        const [count] = await crm_1.default.update({ project_id: project._uuid, stage_id: stageId, stage_at: database_1.default.col("status_at") }, { where: { project_id: null, status }, silent: true });
        moved += count;
    }
    for (const { status, stageId } of stages) {
        for (const [column, by] of [["stage_id", "status"], ["from_stage_id", "from_status"]]) {
            await database_1.default.query(`UPDATE tbl_crm_stage_log l JOIN tbl_crm_quote q ON q._uuid = l.quote_id
            SET l.${column} = :stage
          WHERE ${(0, tenant_1.companySql)("l")} AND q.project_id = :project AND l.${column} IS NULL AND l.${by} = :status`, { type: sequelize_1.QueryTypes.UPDATE, replacements: { stage: stageId, project: project._uuid, status } });
        }
    }
    return moved;
};
exports.backfillProjects = backfillProjects;
/** ຈຳນວນໃບໃນແຕ່ລະຂັ້ນ (id ຂັ້ນ → ຈຳນວນ) */
const quotesPerStage = async (projectIds, t, visible = {}) => {
    if (!projectIds.length)
        return new Map();
    const rows = (await crm_1.default.findAll({
        where: { [sequelize_1.Op.and]: [{ project_id: { [sequelize_1.Op.in]: projectIds } }, visible] },
        attributes: ["stage_id", [database_1.default.fn("COUNT", database_1.default.col("_uuid")), "n"]],
        group: ["stage_id"],
        transaction: t,
        raw: true,
    }));
    return new Map(rows.map((r) => [Number(r.stage_id), Number(r.n)]));
};
exports.quotesPerStage = quotesPerStage;
