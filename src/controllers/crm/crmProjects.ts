import { Op, QueryTypes, Transaction, type WhereOptions } from "sequelize";
import sequelize from "../../config/database";
import CrmQuote, { CrmProject, CrmStage } from "../../models/crm";
import { companySql } from "../../utils/tenant";

/**
 * ໂປຣເຈັກ ແລະ ຂັ້ນຕອນຂອງມັນ (tbl_crm_project, tbl_crm_stage) — ສ່ວນທີ່ໃບສະເໜີລາຄາໃຊ້ (crmController). API ຈັດການຢູ່ crmProjectController.
 * ແຕ່ລະໂປຣເຈັກຕັ້ງຂັ້ນຕອນເອງ (ຊື່, ສີ, ລຳດັບ, ຈັກຂັ້ນກໍ່ໄດ້). ທຸກຂັ້ນມີ "ປະເພດ" (status) = ສະຖານະຫຼັກຂອງໃບ 1 ຮ່າງ, 2 ກຳລັງຕິດຕາມ,
 * 3 ປິດໄດ້, 4 ຍົກເລີກ, 5 ພັກ — ເຕືອນນັດ, ລາຍງານ, app ແລະ ກົດເກນຕ່າງໆ ອ່ານ quote.status ຈຶ່ງບໍ່ຂຶ້ນກັບຊື່ຂັ້ນ.
 * quote.status ຕ້ອງກົງກັບ status ຂອງ stage_id ສະເໝີ: ປ່ຽນຜ່ານ applyStatus / recordActivity (crmController) ເທົ່ານັ້ນ
 */

export const PROJECT_ACTIVE = 1;
export const PROJECT_CLOSED = 2;

const DRAFT = 1;
const FOLLOWING = 2;
const WON = 3;
const LOST = 4;
const HOLD = 5;
/** ທຸກໂປຣເຈັກຕ້ອງມີຢ່າງໜ້ອຍ 1 ຂັ້ນຂອງແຕ່ລະປະເພດນີ້ (ພັກ = ມີຫຼືບໍ່ມີກໍ່ໄດ້) */
export const REQUIRED_KINDS = [DRAFT, FOLLOWING, WON, LOST];
export const STAGE_KINDS = [DRAFT, FOLLOWING, HOLD, WON, LOST];
export const KIND_COLORS: Record<number, string> = { 1: "#64748b", 2: "#1d7fc4", 5: "#d08a12", 3: "#12a06c", 4: "#d93a41" };
/** ຮ່າງຢູ່ຕົ້ນ, ປິດໄດ້ ແລະ ຍົກເລີກຢູ່ທ້າຍ; ກຳລັງຕິດຕາມ / ພັກ ສະຫຼັບກັນໄດ້ຕາມໃຈ */
const KIND_RANK: Record<number, number> = { 1: 0, 2: 1, 5: 1, 3: 2, 4: 3 };
export const inStageOrder = <S extends { status: number }>(stages: S[]) =>
  stages.map((stage, index) => ({ stage, index }))
    .sort((a, b) => KIND_RANK[Number(a.stage.status)] - KIND_RANK[Number(b.stage.status)] || a.index - b.index)
    .map(({ stage }) => stage);

/** ຂັ້ນເລີ່ມຕົ້ນ (ໂປຣເຈັກທົ່ວໄປ ແລະ ໂປຣເຈັກໃໝ່ທີ່ບໍ່ໄດ້ສົ່ງຂັ້ນມາ) — ໜ້າເວັບແປຊື່ມາດຕະຖານນີ້ຕາມພາສາ */
export const DEFAULT_STAGES = [
  { name: "ຮ່າງ", status: DRAFT },
  { name: "ກຳລັງຕິດຕາມ", status: FOLLOWING },
  { name: "ພັກຕິດຕາມ", status: HOLD },
  { name: "ປິດໄດ້", status: WON },
  { name: "ຍົກເລີກ", status: LOST },
].map((s) => ({ ...s, color: KIND_COLORS[s.status] }));
const DEFAULT_PROJECT = "ການຂາຍທົ່ວໄປ";

const stageAttrs = ["_uuid", "project_id", "name", "status", "color", "sort_order", "removed"];
/** ໂປຣເຈັກ ແລະ ຂັ້ນປັດຈຸບັນຂອງໃບ (ລາຍການ / ລາຍລະອຽດ) */
export const projectInclude = { model: CrmProject, as: "project", attributes: ["_uuid", "name", "color", "status"] };
export const stageInclude = { model: CrmStage, as: "stage", attributes: stageAttrs };

/** ຂັ້ນທີ່ໃຊ້ຢູ່ຂອງໂປຣເຈັກ ຕາມລຳດັບ */
export const stagesOf = (projectId: number, t?: Transaction) =>
  CrmStage.findAll({ where: { project_id: projectId, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t });

/** ຂັ້ນທຳອິດຂອງປະເພດ status; ໂປຣເຈັກບໍ່ມີຂັ້ນພັກ = null */
export const firstStageOf = (projectId: number | null, status: number, t?: Transaction) =>
  projectId
    ? CrmStage.findOne({ where: { project_id: projectId, status, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t })
    : Promise.resolve(null);

/** ຂັ້ນ id ຂອງໂປຣເຈັກນີ້ (ທີ່ໃຊ້ຢູ່) — lock ກັນບໍ່ໃຫ້ຖືກລຶບລະຫວ່າງຍ້າຍໃບເຂົ້າ */
export const stageInProject = (projectId: number | null, stageId: number, t: Transaction) =>
  projectId && stageId > 0
    ? CrmStage.findOne({ where: { _uuid: stageId, project_id: projectId, removed: 0 }, transaction: t, lock: t.LOCK.UPDATE })
    : Promise.resolve(null);

export const createStages = (projectId: number, stages: { name: string; status: number; color: string | null }[], t?: Transaction) =>
  CrmStage.bulkCreate(inStageOrder(stages).map((s, i) => ({ ...s, project_id: projectId, sort_order: i + 1 })) as any, { transaction: t });

/** ໂປຣເຈັກທົ່ວໄປຂອງບໍລິສັດ (is_default) — ຍັງບໍ່ມີ = ສ້າງພ້ອມ 5 ຂັ້ນມາດຕະຖານ */
export const defaultProject = async (t?: Transaction) => {
  const found = await CrmProject.findOne({ where: { is_default: 1 }, order: [["_uuid", "ASC"]], transaction: t });
  if (found) return found;
  const row = await CrmProject.create({ name: DEFAULT_PROJECT, color: "#0c8a62", is_default: 1, status: PROJECT_ACTIVE } as any, { transaction: t });
  await createStages(row._uuid, DEFAULT_STAGES, t);
  return row;
};

/**
 * ໃບ ແລະ ເສັ້ນທາງທີ່ມີກ່ອນມີໂປຣເຈັກ → ໂປຣເຈັກທົ່ວໄປ, ຂັ້ນຕາມສະຖານະ. ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany (ຫຼັງ backfillStageLogs);
 * ເຮັດສະເພາະແຖວທີ່ຍັງວ່າງ
 */
export const backfillProjects = async () => {
  const project = await defaultProject();
  const stages: { status: number; stageId: number }[] = [];
  for (const status of STAGE_KINDS) {
    const stage = (await firstStageOf(project._uuid, status)) ?? (await firstStageOf(project._uuid, FOLLOWING));
    if (stage) stages.push({ status, stageId: stage._uuid });
  }
  // ທຸກໃບກ່ອນ ແລ້ວຈຶ່ງເສັ້ນທາງ — ເສັ້ນທາງຂອງໃບໜຶ່ງມີຫຼາຍສະຖານະ ແລະ ເບິ່ງ project_id ຂອງໃບ
  let moved = 0;
  for (const { status, stageId } of stages) {
    const [count] = await CrmQuote.update(
      { project_id: project._uuid, stage_id: stageId, stage_at: sequelize.col("status_at") } as any,
      { where: { project_id: null, status } as any, silent: true },
    );
    moved += count;
  }
  for (const { status, stageId } of stages) {
    for (const [column, by] of [["stage_id", "status"], ["from_stage_id", "from_status"]]) {
      await sequelize.query(
        `UPDATE tbl_crm_stage_log l JOIN tbl_crm_quote q ON q._uuid = l.quote_id
            SET l.${column} = :stage
          WHERE ${companySql("l")} AND q.project_id = :project AND l.${column} IS NULL AND l.${by} = :status`,
        { type: QueryTypes.UPDATE, replacements: { stage: stageId, project: project._uuid, status } },
      );
    }
  }
  return moved;
};

/** ຈຳນວນໃບໃນແຕ່ລະຂັ້ນ (id ຂັ້ນ → ຈຳນວນ) */
export const quotesPerStage = async (projectIds: number[], t?: Transaction, visible: WhereOptions = {}) => {
  if (!projectIds.length) return new Map<number, number>();
  const rows = (await CrmQuote.findAll({
    where: { [Op.and]: [{ project_id: { [Op.in]: projectIds } }, visible] },
    attributes: ["stage_id", [sequelize.fn("COUNT", sequelize.col("_uuid")), "n"]],
    group: ["stage_id"],
    transaction: t,
    raw: true,
  })) as any[];
  return new Map(rows.map((r) => [Number(r.stage_id), Number(r.n)]));
};
