import { Request, Response } from "express";
import moment from "moment";
import { Op } from "sequelize";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import {
  Appraisal, AppraisalCriterion, AppraisalRound, APPRAISAL_CONFIRMED, APPRAISAL_SUBMITTED, APPRAISAL_WAITING,
  CRITERION_KINDS, ROUND_CLOSED, ROUND_DELETED, ROUND_OPEN, type CriterionKind,
} from "../../models/appraisal";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { acrossBranches } from "../../utils/tenant";
import { profileUrl } from "./hrHelpers";
import { notify } from "./notificationController";
import { fullName } from "./approvers";
import { selfEmployee } from "./attendanceController";
import { WORKING, employedOn } from "./workCalendar";
import { dataScoreOf, metricsFor, periodOf, type Metrics } from "./appraisalMetrics";
import { chatTranscript } from "./appraisalChat";
import { AppraisalAiError, analyzeAppraisal, appraisalAiEnabled, type RoundCriterion } from "./appraisalAi";

/**
 * ການປະເມີນຜົນງານ — HR ເປີດຮອບ (ຊື່, ຊ່ວງວັນທີ, ຄົນ) → ລະບົບຄິດຕົວເລກຈາກຂໍ້ມູນຈິງ, AI ວິເຄາະ (appraisalAi.ts) →
 * ຫົວໜ້າສາຍງານ (reports_to ຕອນເປີດຮອບ) ໃຫ້ຄະແນນ 1–5 ລາຍເກນ + ຄຳເຫັນ ແລ້ວສົ່ງ (ເວັບ "ຂອງຂ້ອຍ" / app) → HR ຢືນຢັນ →
 * ພະນັກງານເຫັນຜົນໃນ app ແລະ ກົດຮັບຊາບ. ຄົນທີ່ບໍ່ມີຫົວໜ້າ HR ປະເມີນເອງ. ເກນ + ນ້ຳໜັກ ຂອງແຕ່ລະບໍລິສັດ (ລວມ 100%);
 * ຄະແນນລວມ = Σ ນ້ຳໜັກ × ຄະແນນ/5 ຂອງເກນທີ່ມີຄະແນນ (ເກນທີ່ບໍ່ມີຂໍ້ມູນ ບໍ່ນັບ, ນ້ຳໜັກທີ່ເຫຼືອຂະຫຍາຍເປັນ 100) → ເກຣດ A–E
 */

const DEFAULT_CRITERIA: { name: string; description: string; kind: CriterionKind; weight: number }[] = [
  { name: "ການມາເຮັດວຽກ ແລະ ຄວາມຕົງເວລາ", description: "ມາວຽກ, ຂາດ, ມາຊ້າ / ອອກກ່ອນ ຕາມຂໍ້ມູນສະແກນ (ລາທີ່ອະນຸມັດ ບໍ່ນັບເປັນຂໍ້ເສຍ)", kind: "attendance", weight: 20 },
  { name: "ວຽກທີ່ໄດ້ຮັບມອບໝາຍ", description: "ສຳເລັດຕົງເວລາ, ເກີນກຳນົດ ແລະ ຄວາມຄືບໜ້າຂອງວຽກທີ່ມອບໝາຍ", kind: "tasks", weight: 30 },
  { name: "ແຜນວຽກຂອງຕົນເອງ", description: "ວາງແຜນວຽກ ແລະ ເຮັດແຜນໃຫ້ສຳເລັດຕາມກຳນົດ", kind: "plans", weight: 10 },
  { name: "ການເຂົ້າປະຊຸມ ແລະ ການສະເໜີຄຳຄິດເຫັນ", description: "ເຂົ້າປະຊຸມຕາມນັດ ແລະ ມີສ່ວນຮ່ວມໃນກອງປະຊຸມ (ໃຊ້ໄດ້ເມື່ອມີລະບົບປະຊຸມ)", kind: "meetings", weight: 10 },
  { name: "ຄຸນນະພາບຂອງວຽກ", description: "ຄວາມຖືກຕ້ອງ, ຄວາມລະອຽດ ແລະ ຜົນຂອງວຽກ", kind: "manual", weight: 20 },
  { name: "ທັດສະນະ, ການຮ່ວມມື ແລະ ຄວາມຮັບຜິດຊອບ", description: "ການເຮັດວຽກເປັນທີມ, ການສື່ສານ ແລະ ຄວາມຮັບຜິດຊອບຕໍ່ວຽກ", kind: "manual", weight: 10 },
];

export const GRADES = [
  { grade: "A", min: 90, name: "ດີເລີດ" },
  { grade: "B", min: 75, name: "ດີຫຼາຍ" },
  { grade: "C", min: 60, name: "ດີ" },
  { grade: "D", min: 45, name: "ພໍໃຊ້" },
  { grade: "E", min: 0, name: "ຕ້ອງປັບປຸງ" },
];
const gradeOf = (total: number) => GRADES.find((g) => total >= g.min)!.grade;
const MAX_ROUND_DAYS = 400;

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
const parseJson = <T,>(raw: unknown, fallback: T): T => {
  if (!raw) return fallback;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
};

type Score = { criterion_id: number; score: number | null; note: string | null };
const criteriaOf = (round: AppraisalRound) => parseJson<RoundCriterion[]>(round.criteria, []);
const scoresOf = (row: Appraisal) => parseJson<Score[]>(row.scores, []);

/** ຄະແນນລວມ (ເຕັມ 100) ຂອງເກນທີ່ມີຄະແນນ — ບໍ່ມີເລີຍ = null */
export const totalOf = (criteria: RoundCriterion[], scores: Score[]) => {
  const byId = new Map(scores.map((s) => [s.criterion_id, s.score]));
  let weight = 0;
  let points = 0;
  for (const c of criteria) {
    const score = byId.get(c.id);
    if (!score) continue;
    weight += c.weight;
    points += (c.weight * score) / 5;
  }
  if (!weight) return { total: null, grade: null };
  const total = Math.round((points / weight) * 1000) / 10;
  return { total, grade: gradeOf(total) };
};

/** ຄະແນນທີ່ສົ່ງມາ → ສະເພາະເກນຂອງຮອບ, ຄະແນນ 1–5 ຫຼື null */
const cleanScores = (input: unknown, criteria: RoundCriterion[]): Score[] => {
  const known = new Set(criteria.map((c) => c.id));
  const byId = new Map<number, Score>();
  for (const item of Array.isArray(input) ? input : []) {
    const id = Number(item?.criterion_id);
    if (!known.has(id)) continue;
    const score = Number(item?.score);
    byId.set(id, { criterion_id: id, score: Number.isInteger(score) && score >= 1 && score <= 5 ? score : null, note: text(item?.note, 300) });
  }
  return criteria.map((c) => byId.get(c.id) ?? { criterion_id: c.id, score: null, note: null });
};

/** ເກນທີ່ຍັງຕ້ອງໃຫ້ຄະແນນກ່ອນສົ່ງ / ຢືນຢັນ — ເກນທີ່ບໍ່ມີຂໍ້ມູນ (ການປະຊຸມ, ບໍ່ມີວຽກ…) ປ່ອຍວ່າງໄດ້ */
const missingScores = (criteria: RoundCriterion[], scores: Score[], metrics: Metrics) => {
  const byId = new Map(scores.map((s) => [s.criterion_id, s.score]));
  return criteria.filter((c) => {
    if (byId.get(c.id)) return false;
    if (c.kind === "manual") return true;
    return dataScoreOf(c.kind, metrics) !== null;
  });
};

// ================= ເກນ

const ensureCriteria = async () => {
  if (await AppraisalCriterion.count()) return;
  await AppraisalCriterion.bulkCreate(DEFAULT_CRITERIA.map((c, i) => ({ ...c, sort: i + 1, status: 1 })));
};

const activeCriteria = async (): Promise<RoundCriterion[]> => {
  await ensureCriteria();
  const rows = await AppraisalCriterion.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]] });
  return rows.map((c) => ({ id: c._uuid, name: c.name, description: c.description, kind: c.kind, weight: Number(c.weight) }));
};

/**
 * ເກນຂອງຮອບໃໝ່: ບໍ່ສົ່ງ criteria = ທຸກເກນທີ່ໃຊ້ງານ ຕາມ % ຂອງບໍລິສັດ; ສົ່ງ [{ id, weight }] = ເລືອກບາງເກນ ແລະ / ຫຼື ປ່ຽນ %
 * ສະເພາະຮອບນີ້ (ເກນຂອງບໍລິສັດບໍ່ປ່ຽນ). ລຳດັບຕາມເກນຂອງບໍລິສັດ, ລວມຕ້ອງ 100 %. ຄືນ string = ຂໍ້ຄວາມຜິດພາດ
 */
const roundCriteria = (company: RoundCriterion[], input: unknown): RoundCriterion[] | string => {
  if (input === undefined || input === null) {
    return company.reduce((s, c) => s + c.weight, 0) === 100 ? company : "ນ້ຳໜັກຂອງເກນລວມບໍ່ເທົ່າ 100 % — ແກ້ເກນກ່ອນ";
  }
  if (!Array.isArray(input) || !input.length) return "ກະລຸນາເລືອກເກນຢ່າງໜ້ອຍ 1 ອັນ";
  const weights = new Map<number, number>();
  for (const item of input) {
    const id = Number(item?.id);
    const weight = Number(item?.weight);
    // ເກນຂອງບໍລິສັດອື່ນ / ທີ່ປິດໄປແລ້ວ ບໍ່ຢູ່ໃນ company
    if (!company.some((c) => c.id === id) || weights.has(id)) return "ບໍ່ພົບເກນບາງອັນ — ກະລຸນາໂຫຼດໜ້າໃໝ່";
    if (!Number.isInteger(weight) || weight < 1 || weight > 100) return "ນ້ຳໜັກຂອງແຕ່ລະເກນຕ້ອງເປັນ 1–100 %";
    weights.set(id, weight);
  }
  const picked = company.filter((c) => weights.has(c.id)).map((c) => ({ ...c, weight: weights.get(c.id)! }));
  return picked.reduce((s, c) => s + c.weight, 0) === 100 ? picked : "ນ້ຳໜັກຂອງເກນທີ່ເລືອກ ຕ້ອງລວມ 100 %";
};

/** GET /appraisal/criteria — ເກນຂອງບໍລິສັດ (ສ້າງຊຸດເລີ່ມຕົ້ນເອງຄັ້ງທຳອິດ) */
export const getCriteria = async (_req: Request, res: Response) => {
  try {
    await ensureCriteria();
    const rows = await AppraisalCriterion.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] });
    res.status(200).json({ data: rows, kinds: CRITERION_KINDS, grades: GRADES, ai: appraisalAiEnabled() });
  } catch (error) {
    sendError(res, error, "Error getting appraisal criteria");
  }
};

/** PUT /appraisal/criteria { criteria: [{ _uuid?, name, description, kind, weight, status }] } — ບັນທຶກທັງຊຸດ (ຮອບທີ່ເປີດແລ້ວບໍ່ປ່ຽນ) */
export const saveCriteria = async (req: Request, res: Response) => {
  try {
    const input = Array.isArray(req.body?.criteria) ? req.body.criteria : [];
    if (!input.length || input.length > 20) {
      res.status(400).json({ message: "ຕ້ອງມີເກນ 1–20 ຂໍ້" });
      return;
    }
    const rows = input.map((c: any, i: number) => ({
      _uuid: Number(c?._uuid) || null,
      name: text(c?.name, 120),
      description: text(c?.description, 500),
      kind: CRITERION_KINDS.includes(c?.kind) ? c.kind : "manual",
      weight: Math.round(Number(c?.weight)),
      status: Number(c?.status) === 0 ? 0 : 1,
      sort: i + 1,
    }));
    if (rows.some((r: any) => !r.name)) {
      res.status(400).json({ message: "ກະລຸນາປ້ອນຊື່ເກນໃຫ້ຄົບ" });
      return;
    }
    if (rows.some((r: any) => !Number.isInteger(r.weight) || r.weight < 0 || r.weight > 100)) {
      res.status(400).json({ message: "ນ້ຳໜັກຕ້ອງເປັນ 0–100 %" });
      return;
    }
    const active = rows.filter((r: any) => r.status === 1);
    const sum = active.reduce((s: number, r: any) => s + r.weight, 0);
    if (!active.length || sum !== 100) {
      res.status(400).json({ message: `ນ້ຳໜັກຂອງເກນທີ່ໃຊ້ງານຕ້ອງລວມ 100 % (ຕອນນີ້ ${sum} %)` });
      return;
    }
    const t = await AppraisalCriterion.sequelize!.transaction();
    try {
      const existing = await AppraisalCriterion.findAll({ transaction: t });
      const keep = new Set<number>();
      for (const r of rows) {
        const { _uuid, ...values } = r;
        const row = _uuid ? existing.find((e) => e._uuid === _uuid) : undefined;
        if (row) {
          await row.update(values, { transaction: t });
          keep.add(row._uuid);
        } else {
          const created = await AppraisalCriterion.create(values, { transaction: t });
          keep.add(created._uuid);
        }
      }
      const removed = existing.filter((e) => !keep.has(e._uuid)).map((e) => e._uuid);
      if (removed.length) await AppraisalCriterion.destroy({ where: { _uuid: { [Op.in]: removed } }, transaction: t });
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    const data = await AppraisalCriterion.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] });
    res.status(200).json({ message: "ບັນທຶກເກນແລ້ວ", data });
  } catch (error) {
    sendError(res, error, "Error saving appraisal criteria");
  }
};

// ================= ຮອບ

/** include ສ້າງໃໝ່ທຸກຄັ້ງ — Sequelize ແກ້ object ຂອງ include (ໃຊ້ຮ່ວມກັນ 2 ບ່ອນ = alias ຊ້ຳ) */
const personInclude = () => [
  { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
  { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
];
const PERSON_ATTRS = ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status"];
const personRef = (e: any) => (e ? {
  _uuid: e._uuid,
  emp_code: e.emp_code,
  first_name: e.first_name,
  last_name: e.last_name,
  profile_url: profileUrl(e.profile),
  department: e.department?.depart_name ?? null,
  position: e.position?.position_name ?? null,
  branch_id: e.branch_id ?? null,
} : null);

type CountRow = { status: number; ai_at: unknown; excluded_at?: unknown; total?: unknown };
const COUNT_ATTRS = ["status", "ai_at", "excluded_at", "total"];

/** ເລີ່ມໃຫ້ຄະແນນແລ້ວ (ລວມຮ່າງຂອງຫົວໜ້າ) — ຮອບທີ່ມີຄົນແບບນີ້ ປ່ຽນຊ່ວງວັນທີ / ເກນ ບໍ່ໄດ້ອີກ */
const isStarted = (r: CountRow) => Number(r.status) !== APPRAISAL_WAITING || (r.total !== null && r.total !== undefined);

/** ຈຳນວນຕາມສະຖານະ — ຄົນທີ່ໝາຍ "ບໍ່ປະເມີນ" ບໍ່ນັບ (ນັບແຍກໃນ excluded) */
const countsOf = (all: CountRow[]) => {
  const rows = all.filter((r) => !r.excluded_at);
  return {
    total: rows.length,
    waiting: rows.filter((r) => Number(r.status) === APPRAISAL_WAITING).length,
    submitted: rows.filter((r) => Number(r.status) === APPRAISAL_SUBMITTED).length,
    confirmed: rows.filter((r) => Number(r.status) === APPRAISAL_CONFIRMED).length,
    analyzed: rows.filter((r) => !!r.ai_at).length,
    excluded: all.length - rows.length,
    /** ຄົນທີ່ໃຫ້ຄະແນນແລ້ວ — ນັບຄົນທີ່ໝາຍບໍ່ປະເມີນນຳ (ຄະແນນເກົ່າຍັງເກັບໄວ້) */
    started: all.filter(isStarted).length,
  };
};

const roundOut = (round: AppraisalRound, rows: CountRow[]) => ({
  _uuid: round._uuid,
  name: round.name,
  start_date: round.start_date,
  end_date: round.end_date,
  due_date: round.due_date,
  note: round.note,
  status: round.status,
  criteria: criteriaOf(round),
  counts: countsOf(rows),
  createdAt: round.createdAt,
});

/** GET /appraisal/round — ທຸກຮອບ (ໃໝ່ກ່ອນ) + ຈຳນວນຕາມສະຖານະ */
export const getRounds = async (_req: Request, res: Response) => {
  try {
    const rounds = await AppraisalRound.findAll({ where: { status: { [Op.ne]: ROUND_DELETED } }, order: [["start_date", "DESC"], ["_uuid", "DESC"]] });
    const rows: any[] = rounds.length
      ? await Appraisal.findAll({ where: { round_id: { [Op.in]: rounds.map((r) => r._uuid) } }, attributes: ["round_id", ...COUNT_ATTRS], raw: true })
      : [];
    res.status(200).json({ data: rounds.map((r) => roundOut(r, rows.filter((a) => Number(a.round_id) === r._uuid))), ai: appraisalAiEnabled(), grades: GRADES });
  } catch (error) {
    sendError(res, error, "Error getting appraisal rounds");
  }
};

/** ຫົວໜ້າທີ່ຍັງເຮັດວຽກ (reports_to) — ບໍ່ມີ / ລາອອກແລ້ວ = null (HR ປະເມີນ) */
const reviewersOf = async (employees: { _uuid: number; reports_to_id: number | null }[]) => {
  const bossIds = [...new Set(employees.map((e) => Number(e.reports_to_id)).filter(Boolean))];
  const working = bossIds.length
    // ຫົວໜ້າສາຍງານອາດຢູ່ສາຂາອື່ນ
    ? new Set((await acrossBranches(() => Employee.findAll({ where: { _uuid: { [Op.in]: bossIds }, work_status: WORKING }, attributes: ["_uuid"], raw: true }))).map((e: any) => Number(e._uuid)))
    : new Set<number>();
  return new Map(employees.map((e) => [e._uuid, e.reports_to_id && working.has(Number(e.reports_to_id)) ? Number(e.reports_to_id) : null]));
};

/** ແຈ້ງຫົວໜ້າ: ມີລູກທີມລໍປະເມີນ */
const notifyReviewers = async (round: AppraisalRound, reviewers: (number | null)[]) => {
  const counts = new Map<number, number>();
  for (const id of reviewers) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  await notify([...counts].map(([employee_id, n]) => ({
    employee_id,
    type: "appraisal",
    title: `ປະເມີນຜົນງານ: ${round.name}`,
    body: `ມີລູກທີມ ${n} ຄົນ ລໍທ່ານປະເມີນ${round.due_date ? ` ພາຍໃນ ${moment(String(round.due_date)).format("DD/MM/YYYY")}` : ""}`,
    ref: `appraisal-team:${round._uuid}`,
    push: true,
  })));
};

/** ຄົນທີ່ເຂົ້າຮອບ: ຍັງເຮັດວຽກ ແລະ ເຂົ້າວຽກກ່ອນສິ້ນຊ່ວງ — ເລືອກພະແນກ / ຄົນ ໄດ້ (ວ່າງ = ທຸກຄົນ) */
const staffFor = async (end: string, departmentIds: number[], employeeIds: number[]) => {
  const where: any = { work_status: WORKING };
  if (employeeIds.length) where._uuid = { [Op.in]: employeeIds };
  else if (departmentIds.length) where.department_id = { [Op.in]: departmentIds };
  const rows = await Employee.findAll({ where, attributes: ["_uuid", "reports_to_id", "start_date", "end_date", "work_status"] });
  return rows.filter((e) => employedOn(e as any, end));
};

const idList = (value: unknown) => (Array.isArray(value) ? [...new Set(value.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);

/** ກວດຊ່ວງວັນທີ + ກຳນົດສົ່ງ ຂອງຮອບ — null = ຖືກຕ້ອງ */
const periodError = (start: string, end: string, due: string | null) => {
  if (start > end || moment(end).diff(moment(start), "days") > MAX_ROUND_DAYS) return `ຊ່ວງວັນທີບໍ່ຖືກ (ສູງສຸດ ${MAX_ROUND_DAYS} ມື້)`;
  return due && due < start ? "ກຳນົດສົ່ງຕ້ອງບໍ່ກ່ອນວັນເລີ່ມ" : null;
};

/** POST /appraisal/round { name, start_date, end_date, due_date?, note?, department_ids?, employee_ids?, criteria?: [{ id, weight }] } */
export const createRound = async (req: Request, res: Response) => {
  try {
    const name = text(req.body?.name, 120);
    const start = toDateOnly(req.body?.start_date);
    const end = toDateOnly(req.body?.end_date);
    const due = toDateOnly(req.body?.due_date);
    if (!name || !start || !end) {
      res.status(400).json({ message: "ກະລຸນາປ້ອນຊື່ຮອບ ແລະ ຊ່ວງວັນທີ" });
      return;
    }
    const badPeriod = periodError(start, end, due);
    if (badPeriod) {
      res.status(400).json({ message: badPeriod });
      return;
    }
    const criteria = roundCriteria(await activeCriteria(), req.body?.criteria);
    if (typeof criteria === "string") {
      res.status(400).json({ message: criteria });
      return;
    }
    const staff = await staffFor(end, idList(req.body?.department_ids), idList(req.body?.employee_ids));
    if (!staff.length) {
      res.status(400).json({ message: "ບໍ່ມີພະນັກງານທີ່ເຂົ້າເງື່ອນໄຂ" });
      return;
    }
    const reviewers = await reviewersOf(staff as any);
    const t = await AppraisalRound.sequelize!.transaction();
    let round: AppraisalRound;
    try {
      round = await AppraisalRound.create({
        name, start_date: start, end_date: end, due_date: due, note: text(req.body?.note, 500),
        criteria: JSON.stringify(criteria), status: ROUND_OPEN, createdbyid: Number(actorOf(req)) || null,
      }, { transaction: t });
      for (let i = 0; i < staff.length; i += 500) {
        await Appraisal.bulkCreate(staff.slice(i, i + 500).map((e) => ({
          round_id: round._uuid, employee_id: e._uuid, reviewer_employee_id: reviewers.get(e._uuid) ?? null, status: APPRAISAL_WAITING,
        })), { transaction: t });
      }
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    void notifyReviewers(round, [...reviewers.values()]);
    const rows = staff.map(() => ({ status: APPRAISAL_WAITING, ai_at: null }));
    res.status(200).json({ message: `ເປີດຮອບແລ້ວ — ${staff.length} ຄົນ`, data: roundOut(round, rows) });
  } catch (error) {
    sendError(res, error, "Error creating appraisal round");
  }
};

const findRound = async (req: Request<{ id: string }>) => {
  const id = Number(decodeId(req));
  const round = Number.isInteger(id) ? await AppraisalRound.findByPk(id) : null;
  return round && Number(round.status) !== ROUND_DELETED ? round : null;
};

const ROUND_FIELDS = ["name", "start_date", "end_date", "due_date", "note", "criteria"];

/**
 * PUT /appraisal/round/:id { name?, start_date?, end_date?, due_date?, note?, criteria?: [{ id, weight }], status? (1 ເປີດ / 2 ປິດ) }
 * ຊ່ວງວັນທີ ແລະ ເກນ ແກ້ໄດ້ສະເພາະຕອນຍັງບໍ່ມີໃຜໃຫ້ຄະແນນ (isStarted); ແກ້ແລ້ວ ບົດວິເຄາະ AI ເກົ່າຖືກລຶບ (ຄິດຈາກຂໍ້ມູນເກົ່າ) ແລະ
 * ຄົນທີ່ເຂົ້າວຽກຫຼັງວັນສິ້ນສຸດໃໝ່ ອອກຈາກຮອບ. ຊື່, ກຳນົດສົ່ງ, ໝາຍເຫດ ແກ້ໄດ້ຕະຫຼອດທີ່ຮອບຍັງເປີດ
 */
export const updateRound = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const round = await findRound(req);
    if (!round) {
      res.status(404).json({ message: "ບໍ່ພົບຮອບປະເມີນ" });
      return;
    }
    const reject = (message: string) => {
      res.status(400).json({ message });
    };
    const body = req.body ?? {};
    const sent = (key: string) => body[key] !== undefined;
    const status = Number(body.status);
    if (ROUND_FIELDS.some(sent) && Number(round.status) !== ROUND_OPEN) return reject("ຮອບນີ້ປິດແລ້ວ — ເປີດຄືນກ່ອນຈຶ່ງແກ້ໄດ້");

    const patch: any = {};
    if (sent("name")) {
      patch.name = text(body.name, 120);
      if (!patch.name) return reject("ກະລຸນາປ້ອນຊື່ຮອບ");
    }
    if (sent("note")) patch.note = text(body.note, 500);
    const start = sent("start_date") ? toDateOnly(body.start_date) : String(round.start_date);
    const end = sent("end_date") ? toDateOnly(body.end_date) : String(round.end_date);
    const due = sent("due_date") ? toDateOnly(body.due_date) : round.due_date;
    if (!start || !end) return reject("ກະລຸນາປ້ອນຊ່ວງວັນທີ");
    if (sent("start_date") || sent("end_date") || sent("due_date")) {
      const badPeriod = periodError(start, end, due);
      if (badPeriod) return reject(badPeriod);
      Object.assign(patch, { start_date: start, end_date: end, due_date: due });
    }
    const moved = start !== String(round.start_date) || end !== String(round.end_date);
    if (sent("criteria")) {
      // ເກນທີ່ຮອບນີ້ໃຊ້ຢູ່ ແຕ່ບໍລິສັດປິດ / ລຶບໄປແລ້ວ ຍັງເລືອກໄດ້ (ສຳເນົາຂອງຮອບ)
      const company = await activeCriteria();
      const picked = roundCriteria([...company, ...criteriaOf(round).filter((c) => !company.some((x) => x.id === c.id))], body.criteria);
      if (typeof picked === "string") return reject(picked);
      const next = JSON.stringify(picked);
      if (next !== round.criteria) patch.criteria = next;
    }
    if (status === ROUND_CLOSED || status === ROUND_OPEN) {
      patch.status = status;
      patch.closedAt = status === ROUND_CLOSED ? new Date() : null;
    }

    const recalculated = moved || !!patch.criteria;
    const notes: string[] = [];
    const t = await AppraisalRound.sequelize!.transaction();
    try {
      if (recalculated) {
        const rows: any[] = await Appraisal.findAll({ where: { round_id: round._uuid }, attributes: ["_uuid", "employee_id", ...COUNT_ATTRS], raw: true, transaction: t, lock: t.LOCK.UPDATE });
        const started = rows.filter(isStarted).length;
        if (started) {
          await t.rollback();
          return reject(`ໃຫ້ຄະແນນແລ້ວ ${started} ຄົນ — ປ່ຽນຊ່ວງວັນທີ ຫຼື ເກນບໍ່ໄດ້`);
        }
        let kept = rows;
        if (end < String(round.end_date)) {
          const late = new Set(((await Employee.findAll({
            where: { _uuid: { [Op.in]: rows.map((r) => Number(r.employee_id)) }, start_date: { [Op.gt]: end } }, attributes: ["_uuid"], raw: true, transaction: t,
          })) as any[]).map((e) => Number(e._uuid)));
          const out = rows.filter((r) => late.has(Number(r.employee_id)));
          if (rows.length && out.length === rows.length) {
            await t.rollback();
            return reject("ບໍ່ມີພະນັກງານທີ່ເຂົ້າວຽກກ່ອນວັນສິ້ນສຸດນີ້");
          }
          if (out.length) {
            await Appraisal.destroy({ where: { _uuid: { [Op.in]: out.map((r) => Number(r._uuid)) } }, transaction: t });
            notes.push(`ເອົາອອກ ${out.length} ຄົນ ທີ່ເຂົ້າວຽກຫຼັງວັນສິ້ນສຸດ`);
            kept = rows.filter((r) => !late.has(Number(r.employee_id)));
          }
        }
        const analyzed = kept.filter((r) => r.ai_at).length;
        if (analyzed) {
          await Appraisal.update({ ai: null, ai_at: null, metrics: null }, { where: { round_id: round._uuid }, transaction: t });
          notes.push(`AI ຕ້ອງວິເຄາະໃໝ່ ${analyzed} ຄົນ`);
        }
      }
      await round.update(patch, { transaction: t });
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    const rows: any[] = await Appraisal.findAll({ where: { round_id: round._uuid }, attributes: COUNT_ATTRS, raw: true });
    res.status(200).json({ message: ["ບັນທຶກແລ້ວ", ...notes].join(" · "), data: roundOut(round, rows) });
  } catch (error) {
    sendError(res, error, "Error updating appraisal round");
  }
};

/** DELETE /appraisal/round/:id — ສະເພາະຮອບທີ່ຍັງບໍ່ມີຜົນຢືນຢັນ (ມີແລ້ວ = ປິດຮອບແທນ) */
export const deleteRound = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const round = await findRound(req);
    if (!round) {
      res.status(404).json({ message: "ບໍ່ພົບຮອບປະເມີນ" });
      return;
    }
    if (await Appraisal.count({ where: { round_id: round._uuid, status: APPRAISAL_CONFIRMED } })) {
      res.status(400).json({ message: "ຮອບນີ້ມີຜົນທີ່ຢືນຢັນແລ້ວ — ລຶບບໍ່ໄດ້, ປິດຮອບແທນ" });
      return;
    }
    await Appraisal.destroy({ where: { round_id: round._uuid } });
    await round.update({ status: ROUND_DELETED });
    res.status(200).json({ message: "ລຶບຮອບແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error deleting appraisal round");
  }
};

/** POST /appraisal/round/:id/people { employee_ids } — ເພີ່ມຄົນເຂົ້າຮອບທີ່ເປີດຢູ່ (ຄົນທີ່ມີແລ້ວຂ້າມ) */
export const addRoundPeople = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const round = await findRound(req);
    if (!round || Number(round.status) !== ROUND_OPEN) {
      res.status(400).json({ message: "ຮອບນີ້ປິດແລ້ວ ຫຼື ບໍ່ພົບ" });
      return;
    }
    const ids = idList(req.body?.employee_ids);
    const inRound: any[] = await Appraisal.findAll({ where: { round_id: round._uuid }, attributes: ["_uuid", "employee_id", "reviewer_employee_id", "excluded_at"], raw: true });
    const existing = new Set(inRound.map((r) => Number(r.employee_id)));
    // ຄົນທີ່ໝາຍ "ບໍ່ປະເມີນ" ໄວ້ ແລະ ຖືກເລືອກອີກ = ເອົາກັບຄືນ (ຄະແນນເກົ່າຍັງຢູ່)
    const restore = inRound.filter((r) => r.excluded_at && ids.includes(Number(r.employee_id)));
    const staff = (await staffFor(String(round.end_date), [], ids.length ? ids : [0])).filter((e) => !existing.has(e._uuid));
    if (!staff.length && !restore.length) {
      res.status(400).json({ message: "ບໍ່ມີຄົນໃໝ່ທີ່ເພີ່ມໄດ້" });
      return;
    }
    const reviewers = await reviewersOf(staff as any);
    if (restore.length) {
      await Appraisal.update({ excluded_at: null, exclude_reason: null, excludedbyid: null }, { where: { _uuid: { [Op.in]: restore.map((r) => Number(r._uuid)) } } });
    }
    if (staff.length) {
      await Appraisal.bulkCreate(staff.map((e) => ({ round_id: round._uuid, employee_id: e._uuid, reviewer_employee_id: reviewers.get(e._uuid) ?? null, status: APPRAISAL_WAITING })));
    }
    void notifyReviewers(round, [...reviewers.values(), ...restore.map((r) => (r.reviewer_employee_id ? Number(r.reviewer_employee_id) : null))]);
    const message = [staff.length ? `ເພີ່ມແລ້ວ ${staff.length} ຄົນ` : "", restore.length ? `ເອົາກັບຄືນ ${restore.length} ຄົນ` : ""].filter(Boolean).join(" · ");
    res.status(200).json({ message, added: staff.length, restored: restore.length });
  } catch (error) {
    sendError(res, error, "Error adding appraisal people");
  }
};

const listRow = (a: any) => ({
  _uuid: a._uuid,
  status: Number(a.status),
  employee: personRef(a.employee),
  reviewer: personRef(a.reviewer),
  total: a.total === null ? null : Number(a.total),
  grade: a.grade,
  analyzed: !!a.ai_at,
  submitted_at: a.submitted_at,
  confirmed_at: a.confirmed_at,
  acknowledged_at: a.acknowledged_at,
  return_note: a.return_note,
  excluded_at: a.excluded_at ?? null,
  exclude_reason: a.exclude_reason ?? null,
});

const listInclude = () => [
  { model: Employee, as: "employee", attributes: PERSON_ATTRS, include: personInclude() },
  { model: Employee, as: "reviewer", attributes: PERSON_ATTRS, include: personInclude() },
];

/** GET /appraisal/round/:id — ຮອບ + ລາຍຊື່ຄົນ */
export const getRound = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const round = await findRound(req);
    if (!round) {
      res.status(404).json({ message: "ບໍ່ພົບຮອບປະເມີນ" });
      return;
    }
    const rows = await Appraisal.findAll({ where: { round_id: round._uuid }, include: listInclude(), order: [[{ model: Employee, as: "employee" }, "emp_code", "ASC"]] });
    res.status(200).json({ data: { ...roundOut(round, rows as any), people: rows.map(listRow) }, ai: appraisalAiEnabled(), grades: GRADES });
  } catch (error) {
    sendError(res, error, "Error getting appraisal round");
  }
};

// ================= ການປະເມີນລາຍຄົນ

type Actor = { kind: "hr"; userId: number } | { kind: "reviewer"; employeeId: number; name: string };

const loadAppraisal = async (id: number) => {
  if (!Number.isInteger(id)) return null;
  const row = await Appraisal.findByPk(id, {
    include: [...listInclude(), { model: AppraisalRound, as: "round" }],
  });
  const round = (row as any)?.round as AppraisalRound | undefined;
  return row && round && Number(round.status) !== ROUND_DELETED ? { row, round } : null;
};

/** ຕົວເລກ: ຢືນຢັນແລ້ວ = ສຳເນົາທີ່ເກັບ, ບໍ່ດັ່ງນັ້ນ ຄິດໃໝ່ (ຂໍ້ມູນລ່າສຸດ) */
const metricsOf = async (row: Appraisal, round: AppraisalRound): Promise<Metrics | null> => {
  if (Number(row.status) === APPRAISAL_CONFIRMED && row.metrics) return parseJson<Metrics | null>(row.metrics, null);
  return (await metricsFor(round, [row.employee_id])).get(row.employee_id) ?? null;
};

const canEdit = (row: Appraisal, round: AppraisalRound, actor: Actor) => {
  if (Number(round.status) !== ROUND_OPEN || row.excluded_at) return false;
  if (actor.kind === "hr") return Number(row.status) !== APPRAISAL_CONFIRMED;
  return Number(row.status) === APPRAISAL_WAITING && Number(row.reviewer_employee_id) === actor.employeeId;
};

const detailOut = async (row: Appraisal, round: AppraisalRound, actor: Actor) => {
  const metrics = await metricsOf(row, round);
  const criteria = criteriaOf(round).map((c) => ({ ...c, data_score: metrics ? dataScoreOf(c.kind, metrics) : null }));
  const editable = canEdit(row, round, actor);
  const hrOpen = actor.kind === "hr" && Number(round.status) === ROUND_OPEN;
  const excluded = !!row.excluded_at;
  return {
    ...listRow(row),
    round: { _uuid: round._uuid, name: round.name, start_date: round.start_date, end_date: round.end_date, due_date: round.due_date, status: round.status },
    period: periodOf(round),
    criteria,
    scores: scoresOf(row),
    metrics,
    ai: parseJson(row.ai, null),
    ai_at: row.ai_at,
    reviewer_comment: row.reviewer_comment,
    hr_comment: actor.kind === "hr" || Number(row.status) === APPRAISAL_CONFIRMED ? row.hr_comment : null,
    submitted_by: row.submitted_by,
    can: {
      edit: editable,
      analyze: editable && appraisalAiEnabled(),
      submit: editable && Number(row.status) === APPRAISAL_WAITING,
      confirm: hrOpen && !excluded && Number(row.status) !== APPRAISAL_CONFIRMED,
      return: hrOpen && !excluded && Number(row.status) === APPRAISAL_SUBMITTED && !!row.reviewer_employee_id,
      unconfirm: hrOpen && !excluded && Number(row.status) === APPRAISAL_CONFIRMED,
      /** ໝາຍ "ບໍ່ປະເມີນ" — ຍັງບໍ່ຢືນຢັນ (ຢືນຢັນແລ້ວ ຍົກເລີກການຢືນຢັນກ່ອນ) */
      exclude: hrOpen && !excluded && Number(row.status) !== APPRAISAL_CONFIRMED,
      include: hrOpen && excluded,
    },
    grades: GRADES,
  };
};

const hrActor = (req: Request): Actor => ({ kind: "hr", userId: Number(actorOf(req)) || 0 });

/** ຫົວໜ້າ (ຂອງຂ້ອຍ / app) — ສະເພາະການປະເມີນທີ່ຂ້ອຍເປັນຜູ້ປະເມີນ */
const reviewerAccess = async (req: Request<{ id: string }>, res: Response) => {
  const self = await selfEmployee(req, []);
  if ("code" in self) {
    res.status(self.code).json({ message: self.message });
    return null;
  }
  const found = await loadAppraisal(Number(decodeId(req)));
  if (!found || Number(found.row.reviewer_employee_id) !== self.employee._uuid || found.row.excluded_at) {
    res.status(404).json({ message: "ບໍ່ພົບການປະເມີນນີ້" });
    return null;
  }
  return { ...found, actor: { kind: "reviewer", employeeId: self.employee._uuid, name: fullName(self.employee) } as Actor };
};

const hrAccess = async (req: Request<{ id: string }>, res: Response) => {
  const found = await loadAppraisal(Number(decodeId(req)));
  if (!found) {
    res.status(404).json({ message: "ບໍ່ພົບການປະເມີນນີ້" });
    return null;
  }
  return { ...found, actor: hrActor(req) };
};

const runAnalyze = async (row: Appraisal, round: AppraisalRound, res: Response, actor: Actor) => {
  if (!canEdit(row, round, actor)) {
    res.status(400).json({ message: "ການປະເມີນນີ້ແກ້ບໍ່ໄດ້ແລ້ວ" });
    return;
  }
  const metrics = (await metricsFor(round, [row.employee_id])).get(row.employee_id);
  if (!metrics) {
    res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
    return;
  }
  try {
    const ai = await analyzeAppraisal({
      firstName: String((row as any).employee?.first_name ?? ""),
      roundName: round.name,
      criteria: criteriaOf(round),
      metrics,
      messages: metrics.chat
        ? await chatTranscript(Number(row.employee_id), row.reviewer_employee_id, metrics.period.start, metrics.period.until)
        : null,
    });
    await row.update({ ai: JSON.stringify(ai), ai_at: new Date(), metrics: JSON.stringify(metrics) });
  } catch (error) {
    if (error instanceof AppraisalAiError) {
      res.status(error.status).json({ message: error.message });
      return;
    }
    throw error;
  }
  res.status(200).json({ message: "AI ວິເຄາະແລ້ວ", data: await detailOut(row, round, actor) });
};

/** ບັນທຶກຄະແນນ + ຄຳເຫັນ (ຮ່າງ); submit = ສົ່ງໃຫ້ HR (ຕ້ອງໃຫ້ຄະແນນຄົບ) */
const runSave = async (req: Request, res: Response, row: Appraisal, round: AppraisalRound, actor: Actor, submit: boolean) => {
  if (!canEdit(row, round, actor)) {
    res.status(400).json({ message: "ການປະເມີນນີ້ແກ້ບໍ່ໄດ້ແລ້ວ" });
    return;
  }
  const criteria = criteriaOf(round);
  const scores = req.body?.scores !== undefined ? cleanScores(req.body.scores, criteria) : scoresOf(row);
  const patch: any = { scores: JSON.stringify(scores), ...totalOf(criteria, scores) };
  if (req.body?.reviewer_comment !== undefined) patch.reviewer_comment = text(req.body.reviewer_comment, 3000);
  if (actor.kind === "hr" && req.body?.hr_comment !== undefined) patch.hr_comment = text(req.body.hr_comment, 3000);
  if (submit) {
    if (Number(row.status) !== APPRAISAL_WAITING) {
      res.status(400).json({ message: "ສົ່ງແລ້ວ" });
      return;
    }
    const metrics = (await metricsFor(round, [row.employee_id])).get(row.employee_id);
    const missing = metrics ? missingScores(criteria, scores, metrics) : [];
    if (missing.length) {
      res.status(400).json({ message: `ກະລຸນາໃຫ້ຄະແນນ: ${missing.map((c) => c.name).join(", ")}` });
      return;
    }
    patch.status = APPRAISAL_SUBMITTED;
    patch.submitted_at = new Date();
    patch.submitted_by = actor.kind === "reviewer" ? actor.name : "HR";
    patch.return_note = null;
    if (metrics) patch.metrics = JSON.stringify(metrics);
  }
  await row.update(patch);
  res.status(200).json({ message: submit ? "ສົ່ງໃຫ້ HR ແລ້ວ" : "ບັນທຶກແລ້ວ", data: await detailOut(row, round, actor) });
};

/** GET /appraisal/:id */
export const getAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (found) res.status(200).json({ data: await detailOut(found.row, found.round, found.actor) });
  } catch (error) {
    sendError(res, error, "Error getting appraisal");
  }
};

/** POST /appraisal/:id/analyze */
export const analyzeAppraisalHr = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (found) await runAnalyze(found.row, found.round, res, found.actor);
  } catch (error) {
    sendError(res, error, "Error analyzing appraisal");
  }
};

/** PUT /appraisal/:id { scores?, reviewer_comment?, hr_comment?, submit? } — HR ແກ້ / ສົ່ງແທນຫົວໜ້າ */
export const saveAppraisalHr = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (found) await runSave(req, res, found.row, found.round, found.actor, req.body?.submit === true);
  } catch (error) {
    sendError(res, error, "Error saving appraisal");
  }
};

/** PUT /appraisal/:id/confirm { scores?, hr_comment? } — HR ຢືນຢັນ → ພະນັກງານເຫັນຜົນ (ແຈ້ງເຕືອນ) */
export const confirmAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (!found) return;
    const { row, round } = found;
    if (Number(round.status) !== ROUND_OPEN || Number(row.status) === APPRAISAL_CONFIRMED || row.excluded_at) {
      res.status(400).json({ message: "ຢືນຢັນບໍ່ໄດ້ (ຮອບປິດແລ້ວ, ຢືນຢັນແລ້ວ ຫຼື ໝາຍບໍ່ປະເມີນ)" });
      return;
    }
    const criteria = criteriaOf(round);
    const scores = req.body?.scores !== undefined ? cleanScores(req.body.scores, criteria) : scoresOf(row);
    const metrics = (await metricsFor(round, [row.employee_id])).get(row.employee_id);
    const missing = metrics ? missingScores(criteria, scores, metrics) : [];
    if (missing.length) {
      res.status(400).json({ message: `ກະລຸນາໃຫ້ຄະແນນ: ${missing.map((c) => c.name).join(", ")}` });
      return;
    }
    const { total, grade } = totalOf(criteria, scores);
    if (total === null) {
      res.status(400).json({ message: "ຍັງບໍ່ມີຄະແນນ" });
      return;
    }
    await row.update({
      scores: JSON.stringify(scores), total, grade,
      ...(req.body?.hr_comment !== undefined ? { hr_comment: text(req.body.hr_comment, 3000) } : {}),
      ...(req.body?.reviewer_comment !== undefined && !row.reviewer_employee_id ? { reviewer_comment: text(req.body.reviewer_comment, 3000) } : {}),
      ...(metrics ? { metrics: JSON.stringify(metrics) } : {}),
      status: APPRAISAL_CONFIRMED,
      submitted_at: row.submitted_at ?? new Date(),
      submitted_by: row.submitted_by ?? "HR",
      confirmed_at: new Date(),
      confirmedbyid: Number(actorOf(req)) || null,
      acknowledged_at: null,
      return_note: null,
    });
    await notify([{
      employee_id: row.employee_id,
      type: "appraisal",
      title: `ຜົນການປະເມີນ: ${round.name}`,
      body: `ເກຣດ ${grade} · ${total} / 100 — ເປີດເບິ່ງ ແລະ ກົດຮັບຊາບ`,
      ref: `appraisal:${row._uuid}`,
      push: true,
    }]);
    res.status(200).json({ message: "ຢືນຢັນແລ້ວ — ພະນັກງານເຫັນຜົນໃນ app", data: await detailOut(row, round, found.actor) });
  } catch (error) {
    sendError(res, error, "Error confirming appraisal");
  }
};

/** PUT /appraisal/:id/return { note } — ສົ່ງຄືນໃຫ້ຫົວໜ້າແກ້ */
export const returnAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (!found) return;
    const { row, round } = found;
    const note = text(req.body?.note, 500);
    if (!note) {
      res.status(400).json({ message: "ກະລຸນາບອກເຫດຜົນທີ່ສົ່ງຄືນ" });
      return;
    }
    if (Number(round.status) !== ROUND_OPEN || Number(row.status) !== APPRAISAL_SUBMITTED || !row.reviewer_employee_id || row.excluded_at) {
      res.status(400).json({ message: "ສົ່ງຄືນໄດ້ສະເພາະທີ່ຫົວໜ້າສົ່ງມາ ແລະ ຍັງບໍ່ຢືນຢັນ" });
      return;
    }
    await row.update({ status: APPRAISAL_WAITING, return_note: note, submitted_at: null, submitted_by: null });
    await notify([{
      employee_id: Number(row.reviewer_employee_id),
      type: "appraisal",
      title: `HR ສົ່ງການປະເມີນຄືນ: ${fullName((row as any).employee)}`,
      body: note,
      ref: `appraisal-team:${round._uuid}`,
      push: true,
    }]);
    res.status(200).json({ message: "ສົ່ງຄືນໃຫ້ຫົວໜ້າແລ້ວ", data: await detailOut(row, round, found.actor) });
  } catch (error) {
    sendError(res, error, "Error returning appraisal");
  }
};

/** PUT /appraisal/:id/unconfirm — ຍົກເລີກການຢືນຢັນ (ກັບໄປລໍ HR ຢືນຢັນ) ເພື່ອແກ້ */
export const unconfirmAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (!found) return;
    const { row, round } = found;
    if (Number(round.status) !== ROUND_OPEN || Number(row.status) !== APPRAISAL_CONFIRMED) {
      res.status(400).json({ message: "ຍົກເລີກໄດ້ສະເພາະທີ່ຢືນຢັນແລ້ວ ໃນຮອບທີ່ເປີດຢູ່" });
      return;
    }
    await row.update({ status: APPRAISAL_SUBMITTED, confirmed_at: null, confirmedbyid: null, acknowledged_at: null });
    res.status(200).json({ message: "ຍົກເລີກການຢືນຢັນແລ້ວ", data: await detailOut(row, round, found.actor) });
  } catch (error) {
    sendError(res, error, "Error unconfirming appraisal");
  }
};

/**
 * PUT /appraisal/:id/exclude { reason } — ໝາຍ "ບໍ່ປະເມີນ" (ເຊັ່ນ ລາເກີດລູກ, ຫາກໍເຂົ້າວຽກ): ຍັງຢູ່ໃນຮອບ ແຕ່ບໍ່ນັບ,
 * ຫົວໜ້າບໍ່ເຫັນອີກ (ແຈ້ງບອກໃນລາຍການແຈ້ງເຕືອນ). ຄະແນນທີ່ມີຢູ່ເກັບໄວ້. ຢືນຢັນແລ້ວ = ຍົກເລີກການຢືນຢັນກ່ອນ
 */
export const excludeAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (!found) return;
    const { row, round } = found;
    const reason = text(req.body?.reason, 255);
    if (!reason) {
      res.status(400).json({ message: "ກະລຸນາບອກເຫດຜົນທີ່ບໍ່ປະເມີນ" });
      return;
    }
    if (Number(round.status) !== ROUND_OPEN) {
      res.status(400).json({ message: "ຮອບນີ້ປິດແລ້ວ" });
      return;
    }
    if (row.excluded_at) {
      res.status(400).json({ message: "ຄົນນີ້ໝາຍບໍ່ປະເມີນແລ້ວ" });
      return;
    }
    if (Number(row.status) === APPRAISAL_CONFIRMED) {
      res.status(400).json({ message: "ຜົນຂອງຄົນນີ້ຢືນຢັນແລ້ວ — ຍົກເລີກການຢືນຢັນກ່ອນ" });
      return;
    }
    await row.update({ excluded_at: new Date(), exclude_reason: reason, excludedbyid: Number(actorOf(req)) || null });
    if (row.reviewer_employee_id) {
      await notify([{
        employee_id: Number(row.reviewer_employee_id),
        type: "appraisal",
        title: `ບໍ່ຕ້ອງປະເມີນ: ${fullName((row as any).employee)}`,
        body: `HR ເອົາອອກຈາກຮອບ ${round.name}`,
        ref: `appraisal-team:${round._uuid}`,
        push: false,
      }]);
    }
    res.status(200).json({ message: "ໝາຍບໍ່ປະເມີນແລ້ວ", data: await detailOut(row, round, found.actor) });
  } catch (error) {
    sendError(res, error, "Error excluding appraisal");
  }
};

/** PUT /appraisal/:id/include — ເອົາຄົນທີ່ໝາຍ "ບໍ່ປະເມີນ" ກັບມາປະເມີນ (ຮອບຍັງເປີດ) — ສະຖານະ ແລະ ຄະແນນເກົ່າຄືເດີມ */
export const includeAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await hrAccess(req, res);
    if (!found) return;
    const { row, round } = found;
    if (Number(round.status) !== ROUND_OPEN || !row.excluded_at) {
      res.status(400).json({ message: "ເອົາກັບຄືນໄດ້ສະເພາະຄົນທີ່ໝາຍບໍ່ປະເມີນ ໃນຮອບທີ່ເປີດຢູ່" });
      return;
    }
    await row.update({ excluded_at: null, exclude_reason: null, excludedbyid: null });
    if (row.reviewer_employee_id && Number(row.status) === APPRAISAL_WAITING) void notifyReviewers(round, [Number(row.reviewer_employee_id)]);
    res.status(200).json({ message: "ເອົາກັບມາປະເມີນແລ້ວ", data: await detailOut(row, round, found.actor) });
  } catch (error) {
    sendError(res, error, "Error including appraisal");
  }
};

// ================= ຫົວໜ້າ (ຂອງຂ້ອຍ / app): /appraisal/me/team

/** GET /appraisal/me/team — ລູກທີມທີ່ຂ້ອຍປະເມີນ ໃນຮອບທີ່ເປີດຢູ່ */
export const getMyTeamAppraisals = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const rows = await Appraisal.findAll({
      where: { reviewer_employee_id: self.employee._uuid, excluded_at: null },
      include: [...listInclude(), { model: AppraisalRound, as: "round", where: { status: ROUND_OPEN }, required: true }],
      order: [[{ model: AppraisalRound, as: "round" }, "start_date", "DESC"], [{ model: Employee, as: "employee" }, "emp_code", "ASC"]],
    });
    const rounds = new Map<number, any>();
    for (const r of rows as any[]) {
      const round = r.round as AppraisalRound;
      if (!rounds.has(round._uuid)) rounds.set(round._uuid, { _uuid: round._uuid, name: round.name, start_date: round.start_date, end_date: round.end_date, due_date: round.due_date, people: [] });
      rounds.get(round._uuid).people.push(listRow(r));
    }
    res.status(200).json({
      data: [...rounds.values()],
      waiting: rows.filter((r) => Number(r.status) === APPRAISAL_WAITING).length,
      ai: appraisalAiEnabled(),
      grades: GRADES,
    });
  } catch (error) {
    sendError(res, error, "Error getting team appraisals");
  }
};

/** GET /appraisal/me/team/:id */
export const getMyTeamAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await reviewerAccess(req, res);
    if (found) res.status(200).json({ data: await detailOut(found.row, found.round, found.actor) });
  } catch (error) {
    sendError(res, error, "Error getting team appraisal");
  }
};

/** POST /appraisal/me/team/:id/analyze */
export const analyzeMyTeamAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await reviewerAccess(req, res);
    if (found) await runAnalyze(found.row, found.round, res, found.actor);
  } catch (error) {
    sendError(res, error, "Error analyzing team appraisal");
  }
};

/** PUT /appraisal/me/team/:id { scores?, reviewer_comment?, submit? } */
export const saveMyTeamAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const found = await reviewerAccess(req, res);
    if (found) await runSave(req, res, found.row, found.round, found.actor, req.body?.submit === true);
  } catch (error) {
    sendError(res, error, "Error saving team appraisal");
  }
};

// ================= ພະນັກງານ: ຜົນຂອງຂ້ອຍ (app)

/** GET /appraisal/me — ຜົນທີ່ HR ຢືນຢັນແລ້ວ (ບໍ່ມີບົດວິເຄາະ AI — ເປັນຮ່າງໃຫ້ຫົວໜ້າ) */
export const getMyAppraisals = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const rows = await Appraisal.findAll({
      where: { employee_id: self.employee._uuid, status: APPRAISAL_CONFIRMED, excluded_at: null },
      include: [
        { model: AppraisalRound, as: "round", where: { status: { [Op.ne]: ROUND_DELETED } }, required: true },
        { model: Employee, as: "reviewer", attributes: PERSON_ATTRS, include: personInclude() },
      ],
      order: [["confirmed_at", "DESC"]],
    });
    const data = rows.map((r: any) => {
      const round = r.round as AppraisalRound;
      const metrics = parseJson<Metrics | null>(r.metrics, null);
      const scores = new Map(scoresOf(r).map((s) => [s.criterion_id, s]));
      return {
        _uuid: r._uuid,
        round: { name: round.name, start_date: round.start_date, end_date: round.end_date },
        total: r.total === null ? null : Number(r.total),
        grade: r.grade,
        grade_name: GRADES.find((g) => g.grade === r.grade)?.name ?? null,
        criteria: criteriaOf(round).map((c) => ({ name: c.name, weight: c.weight, score: scores.get(c.id)?.score ?? null, note: scores.get(c.id)?.note ?? null })),
        reviewer: personRef(r.reviewer),
        reviewer_comment: r.reviewer_comment,
        hr_comment: r.hr_comment,
        // ຕົວເລກຫຼັກ (ບໍ່ມີລາຍການວຽກ / ຄອມເມັນ)
        summary: metrics ? {
          workdays: metrics.attendance?.workdays ?? null,
          present_days: metrics.attendance?.present_days ?? null,
          late_days: metrics.attendance?.late_days ?? null,
          absent_days: metrics.attendance?.absent_days ?? null,
          tasks_assigned: metrics.tasks.assigned,
          tasks_done_on_time: metrics.tasks.done_on_time,
          tasks_done_late: metrics.tasks.done_late,
          tasks_overdue: metrics.tasks.overdue_open,
        } : null,
        confirmed_at: r.confirmed_at,
        acknowledged_at: r.acknowledged_at,
      };
    });
    res.status(200).json({ data, grades: GRADES });
  } catch (error) {
    sendError(res, error, "Error getting my appraisals");
  }
};

/** PUT /appraisal/me/ack/:id — ຮັບຊາບຜົນ */
export const acknowledgeMyAppraisal = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const id = Number(decodeId(req));
    const row = Number.isInteger(id) ? await Appraisal.findOne({ where: { _uuid: id, employee_id: self.employee._uuid, status: APPRAISAL_CONFIRMED } }) : null;
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຜົນການປະເມີນນີ້" });
      return;
    }
    if (!row.acknowledged_at) await row.update({ acknowledged_at: new Date() });
    res.status(200).json({ message: "ຮັບຊາບແລ້ວ", acknowledged_at: row.acknowledged_at });
  } catch (error) {
    sendError(res, error, "Error acknowledging appraisal");
  }
};

/** ຈຳນວນທີ່ລໍ HR ຢືນຢັນ (ໜ້າ desktop / ປ້າຍເມນູ) */
export const pendingAppraisals = async () => {
  try {
    return await Appraisal.count({
      where: { status: APPRAISAL_SUBMITTED, excluded_at: null },
      include: [{ model: AppraisalRound, as: "round", where: { status: ROUND_OPEN }, required: true, attributes: [] }],
    });
  } catch {
    return 0;
  }
};
