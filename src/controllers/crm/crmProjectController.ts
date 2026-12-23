import { Request, Response } from "express";
import { Op, Transaction } from "sequelize";
import sequelize from "../../config/database";
import CrmQuote, { CrmProject, CrmStage } from "../../models/crm";
import { decodeId } from "../bansi/bansiHelpers";
import { CrmError, fail, idList, managerOf, OPEN_STATUSES, rollback, STATUS_TEXT, text, viewerOf, visibleWhere } from "./crmController";
import {
  createStages, DEFAULT_STAGES, inStageOrder, KIND_COLORS, PROJECT_ACTIVE, PROJECT_CLOSED, quotesPerStage, REQUIRED_KINDS, STAGE_KINDS, stagesOf,
} from "./crmProjects";

/**
 * ໂປຣເຈັກ CRM + ຂັ້ນຕອນຂອງແຕ່ລະໂປຣເຈັກ (crmProjects.ts) — ຜູ້ມີເມນູ CRM ສ້າງ / ແກ້ / ປິດ / ລຶບ ເອງໄດ້ (+ ສິດ ເພີ່ມ / ແກ້ / ລຶບ):
 * - GET    /crm/project/fetch?all=1          ໂປຣເຈັກ (all=1 ລວມທີ່ປິດ) + ຂັ້ນຕອນຕາມລຳດັບ + ຈຳນວນໃບ (ຜູ້ມີເມນູ)
 * - POST   /crm/project/create { name, note?, color?, stages?: [{ name, status, color? }] }   ບໍ່ສົ່ງ stages = 5 ຂັ້ນມາດຕະຖານ
 * - PUT    /crm/project/:id { name, note?, color?, status? (1 ໃຊ້ຢູ່ | 2 ປິດ), stages?: [{ _uuid?, name, status, color? }], removed_stage_ids? }
 *          stages ຕາມລຳດັບທີ່ຢາກໄດ້: ມີ _uuid = ແກ້, ບໍ່ມີ = ເພີ່ມ; ຂັ້ນທີ່ບໍ່ໄດ້ສົ່ງມາ (ຄົນອື່ນຫາກໍ່ເພີ່ມ) ຢູ່ຕໍ່
 * - POST   /crm/project/:id/stage { name, status?, color? }   ເພີ່ມ 1 ຂັ້ນ (ບໍ່ບອກປະເພດ = ກຳລັງຕິດຕາມ), ຕໍ່ທ້າຍຂັ້ນປະເພດດຽວກັນ
 * - DELETE /crm/project/:id                  ສະເພາະໂປຣເຈັກທີ່ບໍ່ມີໃບ (ມີແລ້ວ = ປິດແທນ); ໂປຣເຈັກທົ່ວໄປ ລຶບ / ປິດບໍ່ໄດ້
 * ຂັ້ນທີ່ຍັງມີໃບຢູ່: ລຶບ ຫຼື ປ່ຽນປະເພດບໍ່ໄດ້ (ຍ້າຍໃບອອກກ່ອນ). ຂັ້ນທີ່ລຶບແລ້ວ ເກັບແຖວໄວ້ (removed = 1) ໃຫ້ປະຫວັດຂອງໃບເກົ່າຍັງມີຊື່
 */

const MAX_STAGES = 20;
const COLOR = /^#[0-9a-f]{6}$/i;

type StageInput = { _uuid: number | null; name: string; status: number; color: string };

const readStage = (s: any): StageInput => {
  const name = text(s?.name, 60);
  if (!name) throw new CrmError("ກະລຸນາໃສ່ຊື່ຂັ້ນຕອນ");
  const status = Number(s?.status);
  if (!STAGE_KINDS.includes(status)) throw new CrmError(`ກະລຸນາເລືອກປະເພດຂອງຂັ້ນ "${name}"`);
  const color = text(s?.color, 20);
  if (color && !COLOR.test(color)) throw new CrmError("ສີຂອງຂັ້ນຕອນບໍ່ຖືກຕ້ອງ");
  return { _uuid: Number(s?._uuid) > 0 ? Number(s._uuid) : null, name, status, color: color ?? KIND_COLORS[status] };
};

/** ຈຳນວນ, ຊື່ຊ້ຳ ແລະ ປະເພດທີ່ຕ້ອງມີ */
const checkStages = (stages: { name: string; status: number }[]) => {
  if (stages.length > MAX_STAGES) throw new CrmError(`ໂປຣເຈັກໜຶ່ງມີໄດ້ບໍ່ເກີນ ${MAX_STAGES} ຂັ້ນ`);
  const names = stages.map((s) => s.name.toLowerCase());
  const twice = stages.find((s, i) => names.indexOf(s.name.toLowerCase()) !== i);
  if (twice) throw new CrmError(`ມີຂັ້ນຊື່ "${twice.name}" ຊ້ຳກັນ`);
  const missing = REQUIRED_KINDS.find((kind) => !stages.some((s) => Number(s.status) === kind));
  if (missing) throw new CrmError(`ຕ້ອງມີຢ່າງໜ້ອຍ 1 ຂັ້ນ ປະເພດ "${STATUS_TEXT[missing]}"`);
};

const readProject = async (body: any, t: Transaction, current?: CrmProject) => {
  const name = text(body?.name ?? current?.name, 100);
  if (!name) throw new CrmError("ກະລຸນາໃສ່ຊື່ໂປຣເຈັກ");
  const duplicate = await CrmProject.findOne({
    where: { name, ...(current ? { _uuid: { [Op.ne]: current._uuid } } : {}) }, attributes: ["_uuid"], transaction: t,
  });
  if (duplicate) throw new CrmError("ມີໂປຣເຈັກຊື່ນີ້ແລ້ວ");
  const color = body?.color === undefined ? current?.color ?? null : text(body.color, 20);
  if (color && !COLOR.test(color)) throw new CrmError("ສີຂອງໂປຣເຈັກບໍ່ຖືກຕ້ອງ");
  const status = body?.status === undefined ? Number(current?.status ?? PROJECT_ACTIVE) : Number(body.status);
  if (![PROJECT_ACTIVE, PROJECT_CLOSED].includes(status)) throw new CrmError("ສະຖານະໂປຣເຈັກບໍ່ຖືກຕ້ອງ");
  if (status === PROJECT_CLOSED && Number(current?.is_default)) throw new CrmError("ໂປຣເຈັກທົ່ວໄປປິດບໍ່ໄດ້");
  return { name, note: body?.note === undefined ? current?.note ?? null : text(body.note, 500), color, status };
};

/** GET /crm/project/fetch?all=1 */
export const getProjects = async (req: Request, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const rows = await CrmProject.findAll({
      where: req.query.all === "1" ? {} : { status: PROJECT_ACTIVE },
      order: [["status", "ASC"], ["is_default", "DESC"], ["name", "ASC"]],
      raw: true,
    }) as any[];
    const ids = rows.map((r) => Number(r._uuid));
    const stages = ids.length
      ? await CrmStage.findAll({ where: { project_id: { [Op.in]: ids }, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], raw: true }) as any[]
      : [];
    // ຈຳນວນໃບ = ຂອງທັງບໍລິສັດ — ສະເພາະຜູ້ທີ່ເຫັນທຸກໃບ
    const counts = viewer.shared ? await quotesPerStage(ids, undefined, await visibleWhere(viewer, "all")) : new Map<number, number>();
    res.status(200).json({
      data: rows.map((r) => {
        const own = stages.filter((s) => Number(s.project_id) === Number(r._uuid)).map((s) => ({ ...s, quotes: counts.get(Number(s._uuid)) ?? 0 }));
        const total = (list: any[]) => list.reduce((sum, s) => sum + s.quotes, 0);
        return { ...r, stages: own, quotes: total(own), open: total(own.filter((s) => OPEN_STATUSES.includes(Number(s.status)))) };
      }),
      can_manage: viewer.manage,
    });
  } catch (error) {
    fail(res, error, "Error getting CRM projects");
  }
};

/** POST /crm/project/create */
export const createProject = async (req: Request, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await managerOf(req);
    const fields = await readProject(req.body, t);
    const stages = Array.isArray(req.body?.stages) && req.body.stages.length
      ? (req.body.stages as any[]).map(readStage).map(({ name, status, color }) => ({ name, status, color }))
      : DEFAULT_STAGES;
    checkStages(stages);
    const row = await CrmProject.create({ ...fields, status: PROJECT_ACTIVE, is_default: 0, createdbyid: viewer.userId, updatedbyid: viewer.userId } as any, { transaction: t });
    await createStages(row._uuid, stages, t);
    await t.commit();
    res.status(201).json({ data: { _uuid: row._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error creating CRM project");
  }
};

const loadProject = async (req: Request<{ id: string }>, t: Transaction) => {
  const id = Number(decodeId(req));
  const row = Number.isInteger(id) && id > 0 ? await CrmProject.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
  if (!row) throw new CrmError("ບໍ່ພົບໂປຣເຈັກ", 404);
  return row;
};

/** ແກ້ / ເພີ່ມ / ລຶບ / ລຽງ ຂັ້ນຕອນຂອງໂປຣເຈັກ ໃຫ້ເປັນຕາມ input */
const saveStages = async (projectId: number, input: StageInput[], removedIds: number[], t: Transaction) => {
  const existing = await CrmStage.findAll({
    where: { project_id: projectId, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t, lock: t.LOCK.UPDATE,
  });
  const counts = await quotesPerStage([projectId], t);
  const inUse = (s: CrmStage) => counts.get(Number(s._uuid)) ?? 0;
  const removed = existing.filter((s) => removedIds.includes(Number(s._uuid)));
  for (const s of removed) if (inUse(s)) throw new CrmError(`ຂັ້ນ "${s.name}" ຍັງມີ ${inUse(s)} ໃບ — ຍ້າຍໃບອອກກ່ອນຈຶ່ງລຶບໄດ້`);

  const kept = existing.filter((s) => !removed.includes(s));
  const listed = input.filter((s) => !s._uuid || kept.some((k) => Number(k._uuid) === s._uuid));
  const unlisted = kept.filter((k) => !listed.some((s) => s._uuid === Number(k._uuid)))
    .map((k): StageInput => ({ _uuid: Number(k._uuid), name: k.name, status: Number(k.status), color: k.color ?? KIND_COLORS[Number(k.status)] }));
  const final = inStageOrder([...listed, ...unlisted]);
  checkStages(final);

  for (const [i, s] of final.entries()) {
    const row = kept.find((k) => Number(k._uuid) === s._uuid);
    const fields = { name: s.name, status: s.status, color: s.color, sort_order: i + 1 };
    if (!row) {
      await CrmStage.create({ ...fields, project_id: projectId } as any, { transaction: t });
      continue;
    }
    if (Number(row.status) !== s.status && inUse(row)) throw new CrmError(`ຂັ້ນ "${row.name}" ຍັງມີ ${inUse(row)} ໃບ — ປ່ຽນປະເພດບໍ່ໄດ້`);
    await row.update({ ...fields, updatedAt: new Date() }, { transaction: t });
  }
  for (const s of removed) await s.update({ removed: 1, updatedAt: new Date() }, { transaction: t });
};

/** PUT /crm/project/:id */
export const updateProject = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await managerOf(req);
    const row = await loadProject(req, t);
    await row.update({ ...(await readProject(req.body, t, row)), updatedbyid: viewer.userId, updatedAt: new Date() }, { transaction: t });
    const removed = idList(req.body?.removed_stage_ids);
    if (Array.isArray(req.body?.stages) || removed.length) await saveStages(row._uuid, ((req.body?.stages ?? []) as any[]).map(readStage), removed, t);
    await t.commit();
    res.status(200).json({ data: { _uuid: row._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error updating CRM project");
  }
};

/** POST /crm/project/:id/stage */
export const addStage = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    await managerOf(req);
    const row = await loadProject(req, t);
    const stage = readStage({ ...req.body, _uuid: null, status: req.body?.status ?? 2 });
    const current = (await stagesOf(row._uuid, t)).map((s): StageInput => ({ _uuid: Number(s._uuid), name: s.name, status: Number(s.status), color: s.color ?? KIND_COLORS[Number(s.status)] }));
    // ຕໍ່ທ້າຍຂັ້ນປະເພດດຽວກັນ — ຂັ້ນ "ພັກ" ຍັງຢູ່ຫຼັງຂັ້ນຕິດຕາມ
    const at = current.map((s) => s.status).lastIndexOf(stage.status) + 1 || current.length;
    await saveStages(row._uuid, [...current.slice(0, at), stage, ...current.slice(at)], [], t);
    await t.commit();
    res.status(201).json({ data: { _uuid: row._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error adding CRM stage");
  }
};

/** DELETE /crm/project/:id */
export const deleteProject = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    await managerOf(req);
    const row = await loadProject(req, t);
    if (Number(row.is_default)) throw new CrmError("ໂປຣເຈັກທົ່ວໄປລຶບບໍ່ໄດ້");
    const used = await CrmQuote.count({ where: { project_id: row._uuid }, transaction: t });
    if (used) throw new CrmError(`ໂປຣເຈັກນີ້ມີ ${used} ໃບແລ້ວ — ລຶບບໍ່ໄດ້, ໃຫ້ປິດໂປຣເຈັກແທນ`);
    // ຂັ້ນຕອນເກັບແຖວໄວ້: ໃບທີ່ເຄີຍຢູ່ໂປຣເຈັກນີ້ແລ້ວຍ້າຍອອກ ຍັງອ້າງເຖິງໃນເສັ້ນທາງ
    await CrmStage.update({ removed: 1 }, { where: { project_id: row._uuid }, transaction: t });
    await row.destroy({ transaction: t });
    await t.commit();
    res.status(200).json({ message: "ok" });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error deleting CRM project");
  }
};
