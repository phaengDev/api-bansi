import { Request, Response } from "express";
import { Op, QueryTypes, Transaction, WhereOptions } from "sequelize";
import moment from "moment";
import sequelize from "../../config/database";
import CrmQuote, { CrmActivity, CrmDocType, CrmFollower, CrmProject, CrmQuoteFile, CrmStage, CrmStageLog, CrmTeam } from "../../models/crm";
import Partner from "../../models/partner";
import Employee from "../../models/employee";
import Notification from "../../models/notification";
import { currentUser, hasPermission } from "../../middleware/permission";
import { hasMenu } from "../../middleware/menuAccess";
import { docTypeInclude, docTypes, legacyCodeOf } from "./crmDocTypes";
import { defaultProject, firstStageOf, PROJECT_ACTIVE, projectInclude, stageInclude, stageInProject, stagesOf } from "./crmProjects";
import { averageStageSeconds, moveStage, presentStages, stagesInclude, undoAutoMove } from "./crmStages";
import { addCrmFiles, crmFileCounts, filesInclude, removeCrmFiles } from "./crmFiles";
import { defaultTeamOf, TEAM_ACTIVE, teamInclude } from "./crmTeams";
import { decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { docNumberOf } from "../bansi/docNumberingController";
import { baseCurrencyId, currencyDecimals, currencyMap } from "../../queries/currencies";
import { profileUrl } from "../hr/hrHelpers";
import { notify } from "../hr/notificationController";
import { nowLao, todayLao } from "../hr/workCalendar";
import { forEachCompany } from "../../utils/tenantSchema";
import { companySql, currentCompanyId } from "../../utils/tenant";
import { planOf } from "../../utils/plans";

/**
 * CRM — ໃບສະເໜີລາຄາ ແລະ ການຕິດຕາມ (models/crm.ts):
 * - GET  /crm/quote/fetch?scope=mine|all&status=&partner_id=&team_id=<id|none>   ລາຍການທີ່ຜູ້ໃຊ້ເຫັນໄດ້
 * - GET  /crm/quote/:id                                         ລາຍລະອຽດ + ຜູ້ຕິດຕາມ + ໄຟລ໌ + ປະຫວັດ + ເສັ້ນທາງ (stages: ຢູ່ແຕ່ລະຂັ້ນດົນປານໃດ)
 * - POST /crm/quote/create, PUT /crm/quote/:id                  ສ້າງ / ແກ້ (ແກ້ໄດ້ສະເພາະ ຮ່າງ / ກຳລັງຕິດຕາມ / ພັກ)
 *   team_id: ບໍ່ສົ່ງຕອນສ້າງ = ທີມຂອງຜູ້ຮັບຜິດຊອບ (crmTeams.defaultTeamOf); null = ບໍ່ມີທີມ
 *   project_id / stage_id: ໂປຣເຈັກ ແລະ ຂັ້ນຕອນ (crmProjectController) — ບໍ່ສົ່ງຕອນສ້າງ = ໂປຣເຈັກທົ່ວໄປ, ຂັ້ນຮ່າງທຳອິດ; ປ່ຽນໂປຣເຈັກ = ໄປຂັ້ນປະເພດດຽວກັນ
 *   doc_type_id: ປະເພດເອກະສານຂອງບໍລິສັດ (crmDocTypeController)
 *   ສ້າງ: JSON ຫຼື multipart: field "data" = JSON ຂອງໃບ + field "files" = ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ. ໃບທີ່ມີແລ້ວ ອັບ / ລຶບໄຟລ໌ = crmFileController
 * - PUT  /crm/quote/:id/status { stage_id, reason?, next_follow_up? }   ຍ້າຍໄປຂັ້ນຕອນໃດກໍ່ໄດ້ຂອງໂປຣເຈັກ
 *   ຫຼື { action: send|won|lost|hold|reopen, … } = ຂັ້ນທຳອິດຂອງປະເພດນັ້ນ (app ພະນັກງານ)
 * - POST /crm/quote/:id/activity { kind, note?, outcome?, happened_at?, next_follow_up? }  ບັນທຶກການຕິດຕາມ (ໂທ, ພົບ…)
 * - PUT  /crm/activity/:id { kind, note, outcome, happened_at, next_follow_up }  ແກ້ການຕິດຕາມທີ່ຕົນເອງບັນທຶກ
 * - DELETE /crm/activity/:id                                    ລຶບການຕິດຕາມທີ່ຕົນເອງບັນທຶກ (ຫຼື ຜູ້ມີສິດລຶບ)
 * - PUT  /crm/quote/:id/followers { employee_ids }              ຜູ້ຕິດຕາມນຳ — ຄົນທີ່ເພີ່ມໃໝ່ໄດ້ຮັບແຈ້ງເຕືອນ
 * - DELETE /crm/quote/:id                                       ລຶບໄດ້ສະເພາະຮ່າງທີ່ບໍ່ເຄີຍສົ່ງ (ອັນທີ່ສົ່ງແລ້ວ = ຍົກເລີກ)
 * - GET  /crm/summary?scope=&team_id=&project_id=               ພາບລວມ: ຍອດຕາມສະຖານະ, ຕ້ອງຕິດຕາມມື້ນີ້ / ກາຍກຳນົດ, ອັດຕາປິດໄດ້,
 *                                                               ຕາມທີມ, ເວລາສະເລ່ຍໃນແຕ່ລະຂັ້ນ
 * ເຫັນໄດ້ (ເວັບ): ຜູ້ມີເມນູ CRM (CRM_MENUS) ຫຼື ລະດັບ "ສູງສຸດ" ເຫັນທຸກໃບຂອງບໍລິສັດ (scope=mine = ກັ່ນສະເພາະຂອງຕົນ);
 * ຄົນອື່ນ (ເຊັ່ນ ຜູ້ຕິດຕາມທີ່ບໍ່ມີເມນູ ເປີດຈາກແຈ້ງເຕືອນ) ເຫັນສະເພາະໃບທີ່ຕົນສ້າງ / ຮັບຜິດຊອບ / ຕິດຕາມ.
 * ທຸກການປ່ຽນສະຖານະ ບັນທຶກເສັ້ນທາງ (crmStages.moveStage). ທີມ = crmTeamController.
 * ມື້ນັດຕິດຕາມ (next_follow_up) ຮອດ → ແຈ້ງເຕືອນເຈົ້າຂອງ + ຜູ້ຕິດຕາມ (scheduleCrmReminders)
 */

export const QUOTE_DRAFT = 1;
export const QUOTE_FOLLOWING = 2;
export const QUOTE_WON = 3;
export const QUOTE_LOST = 4;
export const QUOTE_ON_HOLD = 5;
/** ຍັງເປີດຢູ່ (ແກ້ໄຂ / ບັນທຶກການຕິດຕາມໄດ້) */
export const OPEN_STATUSES = [QUOTE_DRAFT, QUOTE_FOLLOWING, QUOTE_ON_HOLD];
export const STATUS_TEXT: Record<number, string> = { 1: "ຮ່າງ", 2: "ກຳລັງຕິດຕາມ", 3: "ປິດໄດ້", 4: "ຍົກເລີກ", 5: "ພັກຕິດຕາມ" };
/** ລະດັບຜູ້ໃຊ້ "ສູງສຸດ" — ເຫັນໃບສະເໜີລາຄາຂອງທຸກຄົນ */
const TOP_USER_TYPE = 1;
/** ມີເມນູໃດໜຶ່ງນີ້ = ເຫັນທຸກໃບຂອງບໍລິສັດ ແລະ ຈັດການທີມໄດ້ */
export const CRM_MENUS = ["/crm/quotations", "/crm/overview"];
/** ການຕິດຕາມທີ່ຜູ້ໃຊ້ບັນທຶກເອງ (ອັນອື່ນ — create, send, status — ລະບົບບັນທຶກ ລຶບບໍ່ໄດ້) */
export const USER_KINDS = ["call", "meeting", "email", "message", "visit", "note"];
const OUTCOMES = [1, 2, 3, 4];
const CUSTOMER_TYPES = [1, 3];
const MAX_FOLLOWERS = 30;
/** ພະນັກງານທີ່ຍັງເຮັດວຽກ (2 = ລາອອກ) */
export const WORKING = 1;
/** ເຕືອນມື້ນັດຕິດຕາມ ຕັ້ງແຕ່ 08:00 ເວລາລາວ (ກວດທຸກຊົ່ວໂມງ) */
const REMINDER_HOUR = 8;

export const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
const round = (value: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
};
export const idList = (value: unknown) => [...new Set((Array.isArray(value) ? value : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
const fullName = (e: { first_name?: string | null; last_name?: string | null } | null | undefined) =>
  e ? [e.first_name, e.last_name].filter(Boolean).join(" ") : "";
const dayText = (date: string) => moment(date).format("DD/MM/YYYY");

export class CrmError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof CrmError) {
    res.status(error.status).json({ message: error.message });
    return;
  }
  sendError(res, error, fallback);
};

/** ຫຼັງ commit ແລ້ວ — ແຈ້ງເຕືອນບໍ່ສຳເລັດ ບໍ່ໃຫ້ກາຍເປັນ error (ໃບບັນທຶກແລ້ວ) */
export const quietly = async (job: () => Promise<unknown>) => {
  try {
    await job();
  } catch (error) {
    console.error("❌ crm notify:", error);
  }
};
/** rollback ສະເພາະ transaction ທີ່ຍັງບໍ່ commit */
export const rollback = async (t: Transaction) => {
  if (!(t as any).finished) await t.rollback();
};

// ── ໄຟລ໌ທີ່ອັບມາພ້ອມໃບໃໝ່ (crmFiles.crmFilesUpload) ──────────────────────────────────────

const uploadedOf = (req: Request) => ((req as any).files ?? []) as Express.Multer.File[];
/** multipart → field "data" (JSON); JSON ທຳມະດາ → body */
const bodyOf = (req: Request) => {
  const raw = req.body?.data;
  if (typeof raw !== "string") return req.body ?? {};
  try {
    return JSON.parse(raw) ?? {};
  } catch {
    throw new CrmError("ຂໍ້ມູນຂອງໃບບໍ່ຖືກຕ້ອງ");
  }
};

// ── ຜູ້ໃຊ້ ແລະ ສິດເຫັນ ────────────────────────────────────────────────────────────────

/** shared = ເຫັນທຸກໃບຂອງບໍລິສັດ (ມີເມນູ CRM ຫຼື ລະດັບສູງສຸດ) ແລະ ຈັດການທີມໄດ້ */
export type Viewer = { userId: number; employeeId: number | null; top: boolean; shared: boolean; canDelete: boolean };

export const viewerOf = async (req: Request): Promise<Viewer> => {
  const user = await currentUser(req);
  if (!user) throw new CrmError("ສະເພາະຜູ້ໃຊ້ລະບົບ", 403);
  const top = Number(user.type_user) === TOP_USER_TYPE;
  let shared = top;
  for (const menu of CRM_MENUS) {
    if (shared) break;
    shared = await hasMenu(req, menu);
  }
  return {
    userId: Number(user.user_uuid),
    employeeId: Number(user.employee_id) > 0 ? Number(user.employee_id) : null,
    top,
    shared,
    canDelete: hasPermission(user, "deletes"),
  };
};

/** ຈັດການທີມ / ໂປຣເຈັກ / ປະເພດເອກະສານ ໄດ້ສະເພາະຜູ້ທີ່ເຫັນທຸກໃບ (ມີເມນູ CRM) */
export const managerOf = async (req: Request) => {
  const viewer = await viewerOf(req);
  if (!viewer.shared) throw new CrmError("ສະເພາະຜູ້ທີ່ມີເມນູ CRM", 403);
  return viewer;
};

/** ໃບທີ່ພະນັກງານຄົນນີ້ເປັນຜູ້ຕິດຕາມ */
const followedIds = async (employeeId: number | null) =>
  employeeId ? ((await CrmFollower.findAll({ where: { employee_id: employeeId }, attributes: ["quote_id"], raw: true })) as any[]).map((f) => Number(f.quote_id)) : [];

/** ?team_id= → ເງື່ອນໄຂ (none = ບໍ່ມີທີມ); ບໍ່ສົ່ງ / ບໍ່ຖືກ = ບໍ່ກັ່ນ */
const teamWhere = (value: unknown): WhereOptions | null => {
  if (value === "none") return { team_id: null };
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? { team_id: id } : null;
};

/** ເງື່ອນໄຂໃບທີ່ເຫັນໄດ້ — scope "mine" = ສະເພາະທີ່ກ່ຽວກັບຕົນເອງ ເຖິງຈະເຫັນທັງໝົດໄດ້ */
const visibleWhere = async (viewer: Viewer, scope: unknown): Promise<WhereOptions> => {
  if (viewer.shared && scope !== "mine") return {};
  const ors: WhereOptions[] = [{ createdbyid: viewer.userId }];
  if (viewer.employeeId) {
    ors.push({ owner_id: viewer.employeeId });
    const followed = await followedIds(viewer.employeeId);
    if (followed.length) ors.push({ _uuid: { [Op.in]: followed } });
  }
  return { [Op.or]: ors };
};

/** ໃບທີ່ຜູ້ໃຊ້ເຫັນໄດ້ — ບໍ່ພົບ / ບໍ່ມີສິດເຫັນ = 404 (ບໍ່ບອກວ່າມີຢູ່) */
export const loadVisibleById = async (id: number, viewer: Viewer, t?: Transaction) => {
  const row = Number.isInteger(id) && id > 0
    ? await CrmQuote.findOne({ where: { [Op.and]: [{ _uuid: id }, await visibleWhere(viewer, "all")] }, transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}) })
    : null;
  if (!row) throw new CrmError("ບໍ່ພົບໃບສະເໜີລາຄາ", 404);
  return row;
};
export const loadVisible = (req: Request<{ id: string }>, viewer: Viewer, t?: Transaction) => loadVisibleById(Number(decodeId(req)), viewer, t);

// ── ສະແດງຜົນ ─────────────────────────────────────────────────────────────────────────

export const employeeAttrs = ["_uuid", "emp_code", "first_name", "last_name", "profile", "work_status"];
export const personOf = (e: any) => (e ? {
  employee_id: Number(e._uuid),
  emp_code: e.emp_code ?? "",
  first_name: e.first_name ?? "",
  last_name: e.last_name ?? null,
  profile_url: profileUrl(e.profile),
  work_status: e.work_status ?? null,
} : null);

export const partnerInclude = { model: Partner, as: "partner", attributes: ["_uuid", "partner_code", "name", "phone", "email", "address", "contact_person", "tax_number", "logo_url"] };
export const ownerInclude = { model: Employee, as: "owner", attributes: employeeAttrs };
/** ສິ່ງທີ່ບັດ / ແຖວຂອງໃບສະແດງ */
export const quoteIncludes = () => [partnerInclude, ownerInclude, followerInclude, teamInclude, projectInclude, stageInclude, docTypeInclude];
export const followerInclude: any = { model: CrmFollower, as: "followers", separate: true, attributes: ["quote_id", "employee_id"], include: [{ model: Employee, as: "employee", attributes: employeeAttrs }] };

export const presentQuote = (row: CrmQuote, viewer: Pick<Viewer, "userId" | "employeeId">, last?: any) => {
  // file_* ຂອງໃບ = ລຸ້ນເກົ່າ (ຍ້າຍໄປ files ແລ້ວ) — ບໍ່ສົ່ງອອກ
  const { followers = [], owner, activities, stages, team, file_name: _n, file_size: _s, file_at: _a, file_by: _b, ...r }: any = row.get({ plain: true });
  const today = todayLao();
  const open = [QUOTE_FOLLOWING, QUOTE_ON_HOLD].includes(Number(r.status));
  return {
    ...r,
    owner: personOf(owner),
    team: team ?? null,
    followers: followers.map((f: any) => personOf(f.employee) ?? { employee_id: Number(f.employee_id) }),
    ...(activities ? { activities } : {}),
    ...(stages ? { stages: presentStages(stages) } : {}),
    last_activity: last ?? null,
    due: open && !!r.next_follow_up && String(r.next_follow_up) <= today,
    overdue: open && !!r.next_follow_up && String(r.next_follow_up) < today,
    mine: Number(r.createdbyid) === viewer.userId || (!!viewer.employeeId && Number(r.owner_id) === viewer.employeeId),
    following: !!viewer.employeeId && followers.some((f: any) => Number(f.employee_id) === viewer.employeeId),
  };
};

/** ການຕິດຕາມລ່າສຸດ (ທີ່ຜູ້ໃຊ້ບັນທຶກ) ຂອງແຕ່ລະໃບ — ຕາມເວລາທີ່ຕິດຕາມ (ບັນທຶກຍ້ອນຫຼັງໄດ້) */
export const lastActivities = async (ids: number[]) => {
  if (!ids.length) return new Map<number, any>();
  const rows = await sequelize.query<any>(
    `SELECT a._uuid, a.quote_id, a.kind, a.note, a.outcome, a.happened_at
       FROM tbl_crm_activity a
      WHERE a.quote_id IN (:ids) AND ${companySql()}
        AND a._uuid = (SELECT b._uuid FROM tbl_crm_activity b
                        WHERE b.quote_id = a.quote_id AND b.kind IN (:kinds)
                        ORDER BY b.happened_at DESC, b._uuid DESC LIMIT 1)`,
    { type: QueryTypes.SELECT, replacements: { ids, kinds: USER_KINDS } },
  );
  return new Map(rows.map((a) => [Number(a.quote_id), a]));
};

/** ປະຫວັດການຕິດຕາມ ໃໝ່ → ເກົ່າ + ຜູ້ບັນທຶກ (ຜູ້ໃຊ້ເວັບ / ພະນັກງານທີ່ບັນທຶກຈາກ app) */
export const activitiesInclude: any = {
  model: CrmActivity, as: "activities", separate: true, order: [["happened_at", "DESC"], ["_uuid", "DESC"]],
  include: [
    { association: "user", attributes: ["user_uuid", "user_name", "employee_id"] },
    { association: "employee", attributes: ["_uuid", "first_name", "last_name"] },
  ],
};

// ── ລາຍການ / ລາຍລະອຽດ ───────────────────────────────────────────────────────────────

/** GET /crm/quote/fetch?scope=mine|all&status=&partner_id=&team_id=<id|none> */
export const getQuotes = async (req: Request, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const ands: WhereOptions[] = [await visibleWhere(viewer, req.query.scope)];
    const status = Number(req.query.status);
    if (status > 0) ands.push({ status });
    const partnerId = Number(req.query.partner_id);
    if (partnerId > 0) ands.push({ partner_id: partnerId });
    const team = teamWhere(req.query.team_id);
    if (team) ands.push(team);
    const rows = await CrmQuote.findAll({
      where: { [Op.and]: ands },
      include: quoteIncludes(),
      order: [["quote_date", "DESC"], ["_uuid", "DESC"]],
    });
    const ids = rows.map((r) => r._uuid);
    const [last, files] = await Promise.all([lastActivities(ids), crmFileCounts(ids)]);
    res.status(200).json({ data: rows.map((r) => ({ ...presentQuote(r, viewer, last.get(r._uuid)), file_count: files.get(r._uuid) ?? 0 })), top: viewer.top, shared: viewer.shared });
  } catch (error) {
    fail(res, error, "Error getting quotations");
  }
};

/** GET /crm/quote/:id */
export const getQuote = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const found = await loadVisible(req, viewer);
    const row = await CrmQuote.findByPk(found._uuid, {
      include: [
        ...quoteIncludes(),
        activitiesInclude, stagesInclude, filesInclude,
        { association: "creator", attributes: ["user_uuid", "user_name"] },
        { association: "currency" },
      ],
    });
    const data = presentQuote(row!, viewer);
    res.status(200).json({ data: { ...data, file_count: data.files.length } });
  } catch (error) {
    fail(res, error, "Error getting quotation");
  }
};

// ── ສ້າງ / ແກ້ໄຂ ────────────────────────────────────────────────────────────────────

/** ປະເພດເອກະສານ: ບໍ່ສົ່ງ = ຄືເດີມ (ໃບໃໝ່ = ອັນທຳອິດ); ປະເພດທີ່ລຶບແລ້ວ ຮັກສາຂອງເດີມໄວ້ໄດ້ */
const readDocType = async (body: any, t: Transaction, current?: CrmQuote): Promise<CrmDocType> => {
  const id = Number(body.doc_type_id ?? current?.doc_type_id) || 0;
  const types = await docTypes(t);
  const found = id
    ? types.find((d) => Number(d._uuid) === id) ?? (id === Number(current?.doc_type_id) ? await CrmDocType.findByPk(id, { transaction: t }) : null)
    : types[0];
  if (!found) throw new CrmError("ປະເພດເອກະສານບໍ່ຖືກຕ້ອງ");
  return found;
};

/** ໂປຣເຈັກທີ່ໃສ່ໃບໄດ້: ຍັງໃຊ້ຢູ່ (ຂອງເດີມທີ່ປິດແລ້ວ ຢູ່ຕໍ່ໄດ້) */
const readProject = async (value: unknown, t: Transaction, currentId?: number | null) => {
  const id = Number(value);
  const project = id > 0 ? await CrmProject.findByPk(id, { transaction: t }) : null;
  if (!project) throw new CrmError("ບໍ່ພົບໂປຣເຈັກທີ່ເລືອກ");
  if (Number(project.status) !== PROJECT_ACTIVE && id !== Number(currentId)) throw new CrmError("ໂປຣເຈັກນີ້ປິດແລ້ວ — ເລືອກໂປຣເຈັກອື່ນ");
  return project;
};

/** body → ຖັນຂອງໃບ (ກວດຄ່າ). ຂອງເດີມທີ່ບໍ່ປ່ຽນ (ລູກຄ້າທີ່ປິດແລ້ວ, ພະນັກງານທີ່ລາອອກ) ຮັກສາໄວ້ໄດ້ */
const readQuote = async (body: any, t: Transaction, current?: CrmQuote) => {
  const partnerId = Number(body.partner_id ?? current?.partner_id);
  const partner = partnerId > 0 ? await Partner.findOne({ where: { _uuid: partnerId }, transaction: t }) : null;
  if (!partner) throw new CrmError("ກະລຸນາເລືອກລູກຄ້າ");
  const samePartner = current && Number(current.partner_id) === partnerId;
  if (!samePartner && (Number(partner.status) !== 1 || !CUSTOMER_TYPES.includes(Number(partner.partner_type)))) {
    throw new CrmError("ລູກຄ້ານີ້ຖືກປິດ ຫຼື ບໍ່ແມ່ນລູກຄ້າ");
  }
  const title = text(body.title, 255);
  if (!title) throw new CrmError("ກະລຸນາໃສ່ຫົວຂໍ້ຂອງເອກະສານ");
  const quoteDate = toDateOnly(body.quote_date) ?? todayLao();
  const validUntil = toDateOnly(body.valid_until);
  if (validUntil && validUntil < quoteDate) throw new CrmError("ວັນໝົດອາຍຸຕ້ອງບໍ່ກ່ອນວັນທີຂອງໃບ");
  const docType = await readDocType(body, t, current);

  const currencyId = Number(body.currency_id) > 0 ? Number(body.currency_id) : await baseCurrencyId();
  if (currencyId && !(await currencyMap()).has(currencyId)) throw new CrmError("ບໍ່ພົບສະກຸນເງິນທີ່ເລືອກ");
  const total = Number(body.total ?? 0);
  if (!Number.isFinite(total) || total < 0) throw new CrmError("ມູນຄ່າບໍ່ຖືກຕ້ອງ");

  const ownerId = Number(body.owner_id) > 0 ? Number(body.owner_id) : null;
  if (ownerId && ownerId !== Number(current?.owner_id)) {
    const owner = await Employee.findByPk(ownerId, { attributes: ["work_status"], transaction: t, raw: true }) as any;
    if (!owner) throw new CrmError("ບໍ່ພົບພະນັກງານທີ່ຮັບຜິດຊອບ");
    if (Number(owner.work_status) !== WORKING) throw new CrmError("ພະນັກງານທີ່ຮັບຜິດຊອບລາອອກແລ້ວ");
  }

  // ທີມ: ບໍ່ສົ່ງ = ຄືເດີມ (ໃບໃໝ່ = undefined → ທີມຂອງຜູ້ຮັບຜິດຊອບ); ທີມທີ່ປິດແລ້ວ ເລືອກໃໝ່ບໍ່ໄດ້ ແຕ່ຮັກສາຂອງເດີມໄວ້ໄດ້
  let teamId: number | null | undefined = current ? current.team_id ?? null : undefined;
  if (body.team_id !== undefined) {
    teamId = Number(body.team_id) > 0 ? Number(body.team_id) : null;
    if (teamId && teamId !== Number(current?.team_id)) {
      const team = await CrmTeam.findByPk(teamId, { attributes: ["status"], transaction: t, raw: true }) as any;
      if (!team) throw new CrmError("ບໍ່ພົບທີມທີ່ເລືອກ");
      if (Number(team.status) !== TEAM_ACTIVE) throw new CrmError("ທີມນີ້ປິດແລ້ວ — ເລືອກທີມອື່ນ");
    }
  }

  return {
    partner_id: partnerId,
    contact_name: text(body.contact_name, 150),
    contact_phone: text(body.contact_phone, 50),
    contact_email: text(body.contact_email, 150),
    title,
    quote_date: quoteDate,
    valid_until: validUntil,
    doc_type: legacyCodeOf(docType),
    doc_type_id: docType._uuid,
    currency_id: currencyId,
    total: round(total, await currencyDecimals(currencyId)),
    note: text(body.note, 5000),
    owner_id: ownerId,
    team_id: teamId,
  };
};

const followerIdsOf = async (quoteId: number, t: Transaction) =>
  ((await CrmFollower.findAll({ where: { quote_id: quoteId }, attributes: ["employee_id"], transaction: t, raw: true })) as any[]).map((f) => Number(f.employee_id));

/** ຜູ້ຕິດຕາມ = ພະນັກງານທີ່ມີຢູ່ແທ້ (ບໍ່ລວມເຈົ້າຂອງ); ຄົນທີ່ເພີ່ມໃໝ່ຕ້ອງຍັງເຮັດວຽກ — ຄົນເດີມທີ່ລາອອກແລ້ວ ຢູ່ຕໍ່ໄດ້ */
const readFollowers = async (value: unknown, ownerId: number | null, t: Transaction, existing: number[] = []) => {
  const ids = idList(value).filter((id) => id !== ownerId);
  if (ids.length > MAX_FOLLOWERS) throw new CrmError(`ຜູ້ຕິດຕາມໄດ້ບໍ່ເກີນ ${MAX_FOLLOWERS} ຄົນ`);
  if (!ids.length) return [];
  const found = await Employee.findAll({ where: { _uuid: { [Op.in]: ids } }, attributes: ["_uuid", "work_status"], transaction: t, raw: true });
  return (found as any[])
    .filter((e) => Number(e.work_status) === WORKING || existing.includes(Number(e._uuid)))
    .map((e) => Number(e._uuid));
};

/** ປ່ຽນຜູ້ຕິດຕາມ — ຄືນຄົນທີ່ເພີ່ມໃໝ່ (ໄວ້ແຈ້ງເຕືອນ) */
const setFollowers = async (quoteId: number, ids: number[], t: Transaction) => {
  const existing = ((await CrmFollower.findAll({ where: { quote_id: quoteId }, attributes: ["employee_id"], transaction: t, raw: true })) as any[])
    .map((f) => Number(f.employee_id));
  const added = ids.filter((id) => !existing.includes(id));
  const removed = existing.filter((id) => !ids.includes(id));
  if (removed.length) await CrmFollower.destroy({ where: { quote_id: quoteId, employee_id: { [Op.in]: removed } }, transaction: t });
  if (added.length) await CrmFollower.bulkCreate(added.map((employee_id) => ({ quote_id: quoteId, employee_id })) as any, { transaction: t });
  return added;
};

/** ຜູ້ບັນທຶກ: ຜູ້ໃຊ້ເວັບ (userId) ແລະ/ຫຼື ພະນັກງານຈາກ app (employeeId) */
export type Author = { userId: number | null; employeeId?: number | null };

const logActivity = (quoteId: number, author: Author, fields: Partial<Pick<CrmActivity, "kind" | "note" | "outcome" | "status" | "next_follow_up">> & { kind: string }, t: Transaction, at = new Date()) =>
  CrmActivity.create({ quote_id: quoteId, user_id: author.userId, employee_id: author.employeeId ?? null, happened_at: at, ...fields } as any, { transaction: t });

export const quoteName = async (row: CrmQuote) => {
  const partner = await Partner.findByPk(row.partner_id, { attributes: ["name"], raw: true }) as any;
  return `${row.quote_no} · ${partner?.name ?? ""}`.trim();
};

/** ແຈ້ງພະນັກງານທີ່ຖືກເພີ່ມເປັນເຈົ້າຂອງ / ຜູ້ຕິດຕາມ (ບໍ່ແຈ້ງຕົນເອງ) */
const notifyAdded = async (row: CrmQuote, employeeIds: number[], viewer: Viewer, role: "owner" | "follower") => {
  const ids = employeeIds.filter((id) => id !== viewer.employeeId);
  if (!ids.length) return;
  const name = await quoteName(row);
  await notify(ids.map((employee_id) => ({
    employee_id,
    type: "crm",
    ref: `crm:${row._uuid}`,
    title: role === "owner" ? "ທ່ານໄດ້ຮັບຜິດຊອບໃບສະເໜີລາຄາ 📄" : "ທ່ານຖືກເພີ່ມເປັນຜູ້ຕິດຕາມໃບສະເໜີລາຄາ 👀",
    body: `${name}\n${row.title}${row.next_follow_up ? `\nນັດຕິດຕາມ: ${dayText(row.next_follow_up)}` : ""}`,
    push: true,
  })));
};

/** POST /crm/quote/create { partner_id, title, doc_type?, quote_date?, valid_until?, currency_id?, total?, contact_*, note?, owner_id?, follower_ids? } (+ files) */
export const createQuote = async (req: Request, res: Response) => {
  const files = uploadedOf(req);
  let viewer: Viewer;
  let body: any;
  try {
    viewer = await viewerOf(req);
    body = bodyOf(req);
  } catch (error) {
    removeCrmFiles(files.map((f) => f.filename));
    fail(res, error, "Error creating quotation");
    return;
  }
  const t = await sequelize.transaction();
  try {
    const fields = await readQuote(body, t);
    // ບໍ່ເລືອກເຈົ້າຂອງ = ຜູ້ສ້າງ (ຖ້າຜູກກັບພະນັກງານ); ບໍ່ເລືອກທີມ = ທີມຂອງເຈົ້າຂອງ
    const ownerId = fields.owner_id ?? viewer.employeeId;
    const teamId = fields.team_id === undefined ? await defaultTeamOf(ownerId, t) : fields.team_id;
    const project = body.project_id ? await readProject(body.project_id, t) : await defaultProject(t);
    // ສ້າງໃນຂັ້ນຮ່າງທີ່ເລືອກ (ໂປຣເຈັກມີຫຼາຍຂັ້ນຮ່າງໄດ້) ຫຼື ຂັ້ນຮ່າງທຳອິດ
    const picked = await stageInProject(project._uuid, Number(body.stage_id) || 0, t);
    const stage = picked && Number(picked.status) === QUOTE_DRAFT ? picked : await firstStageOf(project._uuid, QUOTE_DRAFT, t);
    if (!stage) throw new CrmError("ໂປຣເຈັກນີ້ຍັງບໍ່ມີຂັ້ນຕອນ");
    const now = new Date();
    const row = await CrmQuote.create({
      ...fields,
      project_id: project._uuid,
      stage_id: stage._uuid,
      stage_at: now,
      owner_id: ownerId,
      team_id: teamId,
      quote_no: await docNumberOf("QUOTE", "QT", CrmQuote, "quote_no", fields.quote_date, t),
      status: QUOTE_DRAFT,
      status_at: now,
      createdbyid: viewer.userId,
      updatedbyid: viewer.userId,
    } as any, { transaction: t });
    const followers = await readFollowers(body.follower_ids, ownerId, t);
    await setFollowers(row._uuid, followers, t);
    await logActivity(row._uuid, { userId: viewer.userId }, { kind: "create", status: QUOTE_DRAFT }, t, now);
    await moveStage(row._uuid, null, { status: QUOTE_DRAFT, stageId: stage._uuid }, { userId: viewer.userId }, t, { at: now });
    if (files.length) await addCrmFiles(row._uuid, files, viewer.userId, t);
    await t.commit();
    await quietly(async () => {
      if (ownerId) await notifyAdded(row, [ownerId], viewer, "owner");
      await notifyAdded(row, followers, viewer, "follower");
    });
    res.status(201).json({ data: { _uuid: row._uuid, quote_no: row.quote_no } });
  } catch (error) {
    await rollback(t);
    removeCrmFiles(files.map((f) => f.filename));
    fail(res, error, "Error creating quotation");
  }
};

/** ຍ້າຍໃບໄປໂປຣເຈັກອື່ນ: ໄປຂັ້ນທຳອິດທີ່ປະເພດດຽວກັນ (ໂປຣເຈັກໃໝ່ບໍ່ມີຂັ້ນພັກ = ກຳລັງຕິດຕາມ) + ບັນທຶກໃສ່ເສັ້ນທາງ */
const changeProject = async (row: CrmQuote, projectId: unknown, viewer: Viewer, t: Transaction) => {
  const [project, before] = await Promise.all([readProject(projectId, t), row.project_id ? CrmProject.findByPk(row.project_id, { transaction: t }) : null]);
  const stage = (await firstStageOf(project._uuid, Number(row.status), t)) ?? (await firstStageOf(project._uuid, QUOTE_FOLLOWING, t));
  if (!stage) throw new CrmError("ໂປຣເຈັກນີ້ຍັງບໍ່ມີຂັ້ນຕອນ");
  const now = new Date();
  const from = { status: Number(row.status), stageId: row.stage_id };
  const status = Number(stage.status);
  await row.update({ project_id: project._uuid, stage_id: stage._uuid, stage_at: now, ...(status === from.status ? {} : { status, status_at: now }) }, { transaction: t });
  await moveStage(row._uuid, from, { status, stageId: stage._uuid }, { userId: viewer.userId }, t, { at: now, note: `${before?.name ?? "—"} → ${project.name}` });
};

/** PUT /crm/quote/:id — ແກ້ໄຂໄດ້ສະເພາະໃບທີ່ຍັງເປີດ (ຮ່າງ / ກຳລັງຕິດຕາມ / ພັກ) */
export const updateQuote = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await viewerOf(req);
    const body = req.body ?? {};
    const row = await loadVisible(req, viewer, t);
    if (!OPEN_STATUSES.includes(Number(row.status))) throw new CrmError("ໃບທີ່ປິດແລ້ວແກ້ໄຂບໍ່ໄດ້ — ເປີດຕິດຕາມຄືນກ່ອນ");
    const fields = await readQuote(body, t, row);
    const previousOwner = row.owner_id;
    await row.update({ ...fields, updatedbyid: viewer.userId, updatedAt: new Date() }, { transaction: t });
    if (body.project_id && Number(body.project_id) !== Number(row.project_id)) await changeProject(row, body.project_id, viewer, t);
    let added: number[] = [];
    if (body.follower_ids !== undefined) {
      const existing = await followerIdsOf(row._uuid, t);
      added = await setFollowers(row._uuid, await readFollowers(body.follower_ids, row.owner_id, t, existing), t);
    }
    // ເຈົ້າຂອງໃໝ່ທີ່ເຄີຍເປັນຜູ້ຕິດຕາມ — ອອກຈາກລາຍຊື່ຜູ້ຕິດຕາມ
    if (row.owner_id) await CrmFollower.destroy({ where: { quote_id: row._uuid, employee_id: row.owner_id }, transaction: t });
    await t.commit();
    await quietly(async () => {
      if (row.owner_id && Number(row.owner_id) !== Number(previousOwner)) await notifyAdded(row, [row.owner_id], viewer, "owner");
      await notifyAdded(row, added, viewer, "follower");
    });
    res.status(200).json({ data: { _uuid: row._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error updating quotation");
  }
};

/** DELETE /crm/quote/:id — ສະເພາະຮ່າງທີ່ບໍ່ເຄີຍສົ່ງໃຫ້ລູກຄ້າ */
export const deleteQuote = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await viewerOf(req);
    const row = await loadVisible(req, viewer, t);
    const files = (await CrmQuoteFile.findAll({ where: { quote_id: row._uuid }, attributes: ["file_name"], transaction: t, raw: true })) as any[];
    if (Number(row.status) !== QUOTE_DRAFT || row.sent_at) throw new CrmError("ລຶບໄດ້ສະເພາະຮ່າງ — ໃບທີ່ສົ່ງແລ້ວໃຫ້ກົດ ຍົກເລີກ");
    await Promise.all([
      CrmFollower.destroy({ where: { quote_id: row._uuid }, transaction: t }),
      CrmActivity.destroy({ where: { quote_id: row._uuid }, transaction: t }),
      CrmStageLog.destroy({ where: { quote_id: row._uuid }, transaction: t }),
      CrmQuoteFile.destroy({ where: { quote_id: row._uuid }, transaction: t }),
    ]);
    await row.destroy({ transaction: t });
    await t.commit();
    removeCrmFiles([row.file_name, ...files.map((f) => f.file_name)]);
    res.status(200).json({ message: "ok" });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error deleting quotation");
  }
};

// ── ສະຖານະ ───────────────────────────────────────────────────────────────────────────

/** action → ສະຖານະທີ່ອະນຸຍາດກ່ອນໜ້າ ແລະ ສະຖານະໃໝ່ */
export const ACTIONS: Record<string, { from: number[]; to: number }> = {
  send: { from: [QUOTE_DRAFT], to: QUOTE_FOLLOWING },
  won: { from: [QUOTE_DRAFT, QUOTE_FOLLOWING, QUOTE_ON_HOLD], to: QUOTE_WON },
  lost: { from: [QUOTE_DRAFT, QUOTE_FOLLOWING, QUOTE_ON_HOLD], to: QUOTE_LOST },
  hold: { from: [QUOTE_FOLLOWING], to: QUOTE_ON_HOLD },
  reopen: { from: [QUOTE_WON, QUOTE_LOST, QUOTE_ON_HOLD], to: QUOTE_FOLLOWING },
};

/** ຂັ້ນປາຍທາງ: stage_id (ເວັບ) ຫຼື action = ຂັ້ນທຳອິດຂອງປະເພດນັ້ນ (app) */
const targetStage = async (row: CrmQuote, body: any, t: Transaction) => {
  if (body?.stage_id) {
    const stage = await stageInProject(row.project_id, Number(body.stage_id) || 0, t);
    if (!stage) throw new CrmError("ບໍ່ພົບຂັ້ນຕອນນີ້ໃນໂປຣເຈັກ — ໂຫຼດໜ້າໃໝ່");
    if (Number(stage._uuid) === Number(row.stage_id)) throw new CrmError(`ໃບນີ້ຢູ່ຂັ້ນ "${stage.name}" ແລ້ວ`);
    return stage;
  }
  const action = ACTIONS[String(body?.action ?? "")];
  if (!action) throw new CrmError("ຄຳສັ່ງບໍ່ຖືກຕ້ອງ");
  if (!action.from.includes(Number(row.status))) {
    throw new CrmError(`ໃບນີ້ຢູ່ສະຖານະ "${STATUS_TEXT[Number(row.status)] ?? row.status}" ແລ້ວ — ເຮັດແບບນີ້ບໍ່ໄດ້`);
  }
  const stage = await firstStageOf(row.project_id, action.to, t);
  if (!stage) throw new CrmError(`ໂປຣເຈັກນີ້ບໍ່ມີຂັ້ນ "${STATUS_TEXT[action.to]}"`);
  return stage;
};

/**
 * ຍ້າຍຂັ້ນ { stage_id | action, reason?, next_follow_up? } + ບັນທຶກໃນປະຫວັດ — ໃຊ້ຮ່ວມກັບ app (crmAppController).
 * ຂັ້ນທີ່ເປີດຢູ່ ຍ້າຍໄປມາໄດ້ໝົດ. ເຂົ້າ "ກຳລັງຕິດຕາມ" ຈາກປະເພດອື່ນ = ຕ້ອງນັດມື້; ເຂົ້າ "ຍົກເລີກ" = ຕ້ອງບອກເຫດຜົນ;
 * ປິດໄດ້ ↔ ຍົກເລີກ ໂດຍກົງບໍ່ໄດ້ (ເປີດຄືນກ່ອນ). ຍ້າຍລະຫວ່າງຂັ້ນປະເພດດຽວກັນ = ມື້ນັດ ແລະ ມື້ປິດ ຄືເດີມ.
 * [author].userId = updatedbyid ຂອງໃບ (app ທີ່ບໍ່ມີບັນຊີເວັບ = ບໍ່ປ່ຽນ updatedbyid)
 */
export const applyStatus = async (row: CrmQuote, body: any, author: Author, t: Transaction) => {
  const stage = await targetStage(row, body, t);
  const from = { status: Number(row.status), stageId: row.stage_id };
  const to = Number(stage.status);
  const sameKind = from.status === to;
  const closed = [QUOTE_WON, QUOTE_LOST];
  if (!sameKind && closed.includes(from.status) && closed.includes(to)) throw new CrmError("ໃບນີ້ປິດແລ້ວ — ເປີດຕິດຕາມຄືນກ່ອນ");
  const reason = text(body?.reason, 500);
  const followUp = toDateOnly(body?.next_follow_up);
  if (followUp && followUp < todayLao()) throw new CrmError("ມື້ນັດຕິດຕາມຕ້ອງບໍ່ກ່ອນມື້ນີ້");
  if (to === QUOTE_LOST && !sameKind && !reason) throw new CrmError("ກະລຸນາບອກເຫດຜົນທີ່ຍົກເລີກ");
  if (to === QUOTE_FOLLOWING && !sameKind && !followUp) throw new CrmError("ກະລຸນາເລືອກມື້ນັດຕິດຕາມ");

  const now = new Date();
  const dated = to === QUOTE_FOLLOWING || to === QUOTE_ON_HOLD;
  const next = dated ? followUp ?? (sameKind ? row.next_follow_up : null) : null;
  await row.update({
    stage_id: stage._uuid,
    stage_at: now,
    ...(sameKind ? {} : { status: to, status_at: now }),
    status_reason: reason ?? (sameKind ? row.status_reason : null),
    next_follow_up: next,
    ...(to === QUOTE_FOLLOWING && !row.sent_at ? { sent_at: now } : {}),
    ...(author.userId ? { updatedbyid: author.userId } : {}),
    updatedAt: now,
  }, { transaction: t });
  await logActivity(row._uuid, author, { kind: from.status === QUOTE_DRAFT && to === QUOTE_FOLLOWING ? "send" : "status", status: to, note: reason, next_follow_up: next }, t, now);
  await moveStage(row._uuid, from, { status: to, stageId: stage._uuid }, author, t, { at: now, note: reason });
  return to;
};

/** PUT /crm/quote/:id/status { stage_id | action, reason?, next_follow_up? } */
export const changeQuoteStatus = async (req: Request<{ id: string }>, res: Response) => {
  let viewer: Viewer;
  try {
    viewer = await viewerOf(req);
  } catch (error) {
    fail(res, error, "Error changing quotation status");
    return;
  }
  const t = await sequelize.transaction();
  try {
    const row = await loadVisible(req, viewer, t);
    const status = await applyStatus(row, req.body, { userId: viewer.userId }, t);
    await t.commit();
    res.status(200).json({ data: { _uuid: row._uuid, status } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error changing quotation status");
  }
};

// ── ການຕິດຕາມ ───────────────────────────────────────────────────────────────────────

/** ຮ່າງ → ຂັ້ນ "ກຳລັງຕິດຕາມ" stage ເພາະນັດມື້ຕິດຕາມ */
const sentPatch = (row: CrmQuote, stage: CrmStage, at: Date) => ({ status: QUOTE_FOLLOWING, status_at: at, stage_id: stage._uuid, stage_at: at, sent_at: row.sent_at ?? at });
/** ຖອນ sentPatch: ກັບຂັ້ນເກົ່າ; ມື້ສົ່ງ (sent_at) ທີ່ມີກ່ອນການຍ້າຍນັ້ນ ຮັກສາໄວ້ */
const unsentPatch = (row: CrmQuote, back: NonNullable<Awaited<ReturnType<typeof undoAutoMove>>>) => ({
  status: back.status,
  status_at: back.enteredAt ?? row.createdAt,
  stage_id: back.stageId ?? row.stage_id,
  stage_at: back.enteredAt ?? row.createdAt,
  sent_at: row.sent_at && moment(row.sent_at).isBefore(moment(back.movedAt).subtract(2, "seconds")) ? row.sent_at : null,
});

/**
 * ບັນທຶກການຕິດຕາມ { kind, note?, outcome?, happened_at?, next_follow_up? } ແລ້ວປັບມື້ນັດ / ຕິດຕາມລ່າສຸດ / ຮ່າງ → ກຳລັງຕິດຕາມ
 * — ໃຊ້ຮ່ວມກັບ app (crmAppController)
 */
export const recordActivity = async (row: CrmQuote, body: any, author: Author, t: Transaction) => {
  const kind = String(body?.kind ?? "");
  if (!USER_KINDS.includes(kind)) throw new CrmError("ກະລຸນາເລືອກປະເພດການຕິດຕາມ");
  if (!OPEN_STATUSES.includes(Number(row.status))) throw new CrmError("ໃບທີ່ປິດແລ້ວ — ເປີດຕິດຕາມຄືນກ່ອນ");
  const note = text(body?.note, 2000);
  const outcome = OUTCOMES.includes(Number(body?.outcome)) ? Number(body.outcome) : null;
  if (!note && !outcome) throw new CrmError("ກະລຸນາບັນທຶກຜົນການຕິດຕາມ");
  const happened = body?.happened_at ? moment(body.happened_at) : moment();
  if (!happened.isValid() || happened.isAfter(moment().add(1, "hour"))) throw new CrmError("ເວລາທີ່ຕິດຕາມບໍ່ຖືກຕ້ອງ");
  const followUp = toDateOnly(body?.next_follow_up);
  if (followUp && followUp < todayLao()) throw new CrmError("ມື້ນັດຕິດຕາມເທື່ອໜ້າຕ້ອງບໍ່ກ່ອນມື້ນີ້");

  const activity = await logActivity(row._uuid, author, { kind, note, outcome, next_follow_up: followUp }, t, happened.toDate());
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  // ບັນທຶກຍ້ອນຫຼັງ (ເກົ່າກວ່າອັນລ່າສຸດ) ບໍ່ດຶງ "ຕິດຕາມລ່າສຸດ" ຖອຍຫຼັງ
  if (!row.last_activity_at || happened.isAfter(row.last_activity_at)) patch.last_activity_at = happened.toDate();
  // ຮ່າງ + ຕິດຕາມແລ້ວ = ສົ່ງໃຫ້ລູກຄ້າແລ້ວ (ກຳລັງຕິດຕາມ) — ເສັ້ນທາງຈື່ວ່າການຕິດຕາມອັນນີ້ພາຍ້າຍ (ລຶບມັນ = ຖອນ)
  const sendTo = followUp && Number(row.status) === QUOTE_DRAFT ? await firstStageOf(row.project_id, QUOTE_FOLLOWING, t) : null;
  const from = { status: Number(row.status), stageId: row.stage_id };
  const now = new Date();
  if (sendTo) Object.assign(patch, sentPatch(row, sendTo, now));
  // ມື້ນັດໃໝ່ ແທນມື້ນັດເກົ່າ; ບໍ່ໃສ່ = ມື້ນັດທີ່ຜ່ານມາແລ້ວໝົດໄປ (ຕິດຕາມແລ້ວ) — ໝາຍເຫດ (note) ບໍ່ແມ່ນການຕິດຕາມ ຈຶ່ງບໍ່ລົບມື້ນັດ
  if (followUp) patch.next_follow_up = followUp;
  else if (kind !== "note" && row.next_follow_up && String(row.next_follow_up) <= todayLao() && Number(row.status) !== QUOTE_ON_HOLD) patch.next_follow_up = null;
  await row.update(patch, { transaction: t });
  if (sendTo) await moveStage(row._uuid, from, { status: QUOTE_FOLLOWING, stageId: sendTo._uuid }, author, t, { at: now, activityId: activity._uuid });
  return activity;
};

/** POST /crm/quote/:id/activity { kind, note?, outcome?, happened_at?, next_follow_up? } */
export const addActivity = async (req: Request<{ id: string }>, res: Response) => {
  let viewer: Viewer;
  try {
    viewer = await viewerOf(req);
  } catch (error) {
    fail(res, error, "Error saving follow-up");
    return;
  }
  const t = await sequelize.transaction();
  try {
    const row = await loadVisible(req, viewer, t);
    const activity = await recordActivity(row, req.body, { userId: viewer.userId }, t);
    await t.commit();
    res.status(201).json({ data: { _uuid: activity._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error saving follow-up");
  }
};

/**
 * PUT /crm/activity/:id { kind, note, outcome, happened_at, next_follow_up } — ແກ້ການຕິດຕາມທີ່ຕົນເອງບັນທຶກ
 * (ຊື່ຜູ້ບັນທຶກຕິດຢູ່ລາຍການ ຈຶ່ງແກ້ໄດ້ສະເພາະເຈົ້າຂອງ; ໃບທີ່ປິດແລ້ວ ກໍ່ແກ້ລາຍລະອຽດໄດ້).
 * ມື້ນັດເທື່ອໜ້າ ແກ້ໄດ້ສະເພາະອັນລ່າສຸດຂອງໃບທີ່ຍັງເປີດ — ອັນເກົ່າ ມີອັນໃໝ່ກວ່າມາແທນແລ້ວ.
 * ມື້ນັດຂອງໃບ ຄິດໃໝ່ຄືກັບບັນທຶກອັນນີ້ດ້ວຍມື້ໃໝ່ (ລຶບມື້ອອກ = ຄືກັບລຶບລາຍການ: ກັບໄປມື້ກ່ອນໜ້າ); "ຕິດຕາມລ່າສຸດ" ຄິດໃໝ່
 */
export const updateActivity = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await viewerOf(req);
    const activity = await CrmActivity.findByPk(Number(decodeId(req)), { transaction: t });
    if (!activity || !USER_KINDS.includes(activity.kind)) throw new CrmError("ບໍ່ພົບການຕິດຕາມ", 404);
    const quote = await CrmQuote.findOne({
      where: { [Op.and]: [{ _uuid: activity.quote_id }, await visibleWhere(viewer, "all")] }, transaction: t, lock: t.LOCK.UPDATE,
    });
    if (!quote) throw new CrmError("ບໍ່ພົບການຕິດຕາມ", 404);
    if (Number(activity.user_id) !== viewer.userId) throw new CrmError("ແກ້ໄດ້ສະເພາະການຕິດຕາມທີ່ທ່ານບັນທຶກເອງ", 403);

    const kind = String(req.body?.kind ?? activity.kind);
    if (!USER_KINDS.includes(kind)) throw new CrmError("ກະລຸນາເລືອກປະເພດການຕິດຕາມ");
    const note = text(req.body?.note, 2000);
    const outcome = OUTCOMES.includes(Number(req.body?.outcome)) ? Number(req.body.outcome) : null;
    if (!note && !outcome) throw new CrmError("ກະລຸນາບັນທຶກຜົນການຕິດຕາມ");
    const happened = moment(req.body?.happened_at || activity.happened_at);
    if (!happened.isValid() || happened.isAfter(moment().add(1, "hour"))) throw new CrmError("ເວລາທີ່ຕິດຕາມບໍ່ຖືກຕ້ອງ");

    const oldNext = activity.next_follow_up ? String(activity.next_follow_up) : null;
    const latest = !(await CrmActivity.count({ where: { quote_id: quote._uuid, _uuid: { [Op.gt]: activity._uuid } }, transaction: t }));
    const nextEditable = latest && OPEN_STATUSES.includes(Number(quote.status));
    const followUp = nextEditable && req.body && "next_follow_up" in req.body ? toDateOnly(req.body.next_follow_up) : oldNext;
    // ມື້ເກົ່າທີ່ຜ່ານໄປແລ້ວ ຮັກສາໄວ້ໄດ້ (ແກ້ແຕ່ລາຍລະອຽດ); ມື້ໃໝ່ຕ້ອງບໍ່ກ່ອນມື້ນີ້
    if (followUp && followUp !== oldNext && followUp < todayLao()) throw new CrmError("ມື້ນັດຕິດຕາມເທື່ອໜ້າຕ້ອງບໍ່ກ່ອນມື້ນີ້");

    await activity.update({ kind, note, outcome, happened_at: happened.toDate(), next_follow_up: followUp }, { transaction: t });

    const newest = await CrmActivity.findOne({
      where: { quote_id: quote._uuid, kind: { [Op.in]: USER_KINDS } }, order: [["happened_at", "DESC"], ["_uuid", "DESC"]], transaction: t,
    });
    const patch: Record<string, unknown> = { last_activity_at: newest?.happened_at ?? null };
    const from = { status: Number(quote.status), stageId: quote.stage_id };
    const now = new Date();
    let sendTo: CrmStage | null = null;
    if (followUp !== oldNext) {
      if (followUp) {
        patch.next_follow_up = followUp;
        sendTo = from.status === QUOTE_DRAFT ? await firstStageOf(quote.project_id, QUOTE_FOLLOWING, t) : null;
        if (sendTo) Object.assign(patch, sentPatch(quote, sendTo, now));
      } else {
        const before = await CrmActivity.findOne({ where: { quote_id: quote._uuid, _uuid: { [Op.lt]: activity._uuid } }, order: [["_uuid", "DESC"]], transaction: t });
        const base = before?.next_follow_up ? String(before.next_follow_up) : null;
        patch.next_follow_up = base && (base > todayLao() || Number(quote.status) === QUOTE_ON_HOLD) ? base : null;
        // ຮ່າງ → ກຳລັງຕິດຕາມ ເພາະມື້ນັດຂອງອັນນີ້ → ກັບເປັນຮ່າງ
        const back = await undoAutoMove(quote._uuid, activity._uuid, before?.kind === "create", t);
        if (back) Object.assign(patch, unsentPatch(quote, back));
      }
    }
    await quote.update(patch, { transaction: t });
    if (sendTo) await moveStage(quote._uuid, from, { status: QUOTE_FOLLOWING, stageId: sendTo._uuid }, { userId: viewer.userId }, t, { at: now, activityId: activity._uuid });
    await t.commit();
    res.status(200).json({ data: { _uuid: activity._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error saving follow-up");
  }
};

/**
 * DELETE /crm/activity/:id — ການຕິດຕາມທີ່ຕົນເອງບັນທຶກ (ຫຼື ຜູ້ມີສິດລຶບ); ອັນທີ່ລະບົບບັນທຶກ ລຶບບໍ່ໄດ້.
 * ລຶບອັນລ່າສຸດ = ມື້ນັດ (ແລະ ຮ່າງ → ກຳລັງຕິດຕາມ) ກັບຄືນຄືກ່ອນບັນທຶກ; "ຕິດຕາມລ່າສຸດ" ຄິດໃໝ່
 */
export const deleteActivity = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await viewerOf(req);
    const activity = await CrmActivity.findByPk(Number(decodeId(req)), { transaction: t });
    if (!activity || !USER_KINDS.includes(activity.kind)) throw new CrmError("ບໍ່ພົບການຕິດຕາມ", 404);
    const quote = await CrmQuote.findOne({
      where: { [Op.and]: [{ _uuid: activity.quote_id }, await visibleWhere(viewer, "all")] }, transaction: t, lock: t.LOCK.UPDATE,
    });
    if (!quote) throw new CrmError("ບໍ່ພົບການຕິດຕາມ", 404);
    if (Number(activity.user_id) !== viewer.userId && !viewer.canDelete) throw new CrmError("ລຶບໄດ້ສະເພາະການຕິດຕາມທີ່ທ່ານບັນທຶກເອງ", 403);
    await activity.destroy({ transaction: t });

    const latest = await CrmActivity.findOne({
      where: { quote_id: quote._uuid, kind: { [Op.in]: USER_KINDS } }, order: [["happened_at", "DESC"], ["_uuid", "DESC"]], transaction: t,
    });
    const patch: Record<string, unknown> = { last_activity_at: latest?.happened_at ?? null };
    const later = await CrmActivity.count({ where: { quote_id: quote._uuid, _uuid: { [Op.gt]: activity._uuid } }, transaction: t });
    if (!later && OPEN_STATUSES.includes(Number(quote.status))) {
      const before = await CrmActivity.findOne({ where: { quote_id: quote._uuid, _uuid: { [Op.lt]: activity._uuid } }, order: [["_uuid", "DESC"]], transaction: t });
      patch.next_follow_up = before?.next_follow_up ?? null;
      // ຮ່າງ → ກຳລັງຕິດຕາມ ເພາະການຕິດຕາມອັນນີ້ → ກັບເປັນຮ່າງ (ເສັ້ນທາງຖອນຊ່ວງ "ກຳລັງຕິດຕາມ" ນັ້ນອອກ)
      const back = await undoAutoMove(quote._uuid, activity._uuid, before?.kind === "create", t);
      if (back) Object.assign(patch, unsentPatch(quote, back));
    }
    await quote.update(patch, { transaction: t });
    await t.commit();
    res.status(200).json({ message: "ok" });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error deleting follow-up");
  }
};

/** PUT /crm/quote/:id/followers { employee_ids } */
export const updateFollowers = async (req: Request<{ id: string }>, res: Response) => {
  let viewer: Viewer;
  try {
    viewer = await viewerOf(req);
  } catch (error) {
    fail(res, error, "Error updating followers");
    return;
  }
  const t = await sequelize.transaction();
  try {
    const row = await loadVisible(req, viewer, t);
    const existing = await followerIdsOf(row._uuid, t);
    const added = await setFollowers(row._uuid, await readFollowers(req.body?.employee_ids, row.owner_id, t, existing), t);
    await t.commit();
    await quietly(() => notifyAdded(row, added, viewer, "follower"));
    res.status(200).json({ data: { added: added.length } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error updating followers");
  }
};

// ── ພາບລວມ ───────────────────────────────────────────────────────────────────────────

/**
 * GET /crm/summary?scope=mine|all&team_id=&project_id= — ຍອດຕາມສະຖານະ (ແຍກສະກຸນ), ຕ້ອງຕິດຕາມ, ອັດຕາປິດໄດ້ 12 ເດືອນ, ຕາມພະນັກງານ, ຕາມທີມ,
 * ເວລາສະເລ່ຍທີ່ໃບຢູ່ແຕ່ລະຂັ້ນ (ຊ່ວງທີ່ອອກແລ້ວ 12 ເດືອນ) ແລະ ສະເລ່ຍຈາກສ້າງ → ປິດໄດ້.
 * ເລືອກໂປຣເຈັກ = ມີ stages: ຈຳນວນ + ຍອດ + ເວລາສະເລ່ຍ ຂອງແຕ່ລະຂັ້ນຕອນຂອງໂປຣເຈັກນັ້ນ
 */
export const getCrmSummary = async (req: Request, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const ands: WhereOptions[] = [await visibleWhere(viewer, req.query.scope)];
    const teamFilter = teamWhere(req.query.team_id);
    if (teamFilter) ands.push(teamFilter);
    const projectId = Number(req.query.project_id) || 0;
    if (projectId) ands.push({ project_id: projectId });
    const rows = await CrmQuote.findAll({
      where: { [Op.and]: ands },
      attributes: ["_uuid", "quote_no", "title", "partner_id", "status", "total", "currency_id", "next_follow_up", "owner_id", "team_id", "project_id", "stage_id", "status_at", "quote_date", "createdbyid", "createdAt"],
      include: [partnerInclude, ownerInclude, followerInclude, teamInclude, projectInclude, stageInclude],
      order: [["next_follow_up", "ASC"], ["_uuid", "DESC"]],
    });
    const today = todayLao();
    const yearAgo = moment(today).subtract(12, "months").format("YYYY-MM-DD");
    const byStatus: Record<number, { count: number; totals: Record<string, number> }> = {};
    const owners = new Map<number, { owner: any; open: number; won: number; lost: number }>();
    const teams = new Map<number, { team: any; open: number; won: number; lost: number; open_totals: Record<string, number> }>();
    let won = 0;
    let lost = 0;
    let wonSeconds = 0;
    const wonTotals: Record<string, number> = {};
    for (const r of rows) {
      const status = Number(r.status);
      const slot = (byStatus[status] ??= { count: 0, totals: {} });
      slot.count += 1;
      const currency = String(r.currency_id ?? "");
      slot.totals[currency] = (slot.totals[currency] ?? 0) + Number(r.total);
      const closedRecently = r.status_at && moment(r.status_at).format("YYYY-MM-DD") >= yearAgo;
      const isOpen = OPEN_STATUSES.includes(status);
      if (status === QUOTE_WON && closedRecently) {
        won += 1;
        wonTotals[currency] = (wonTotals[currency] ?? 0) + Number(r.total);
        wonSeconds += Math.max(0, moment(r.status_at).diff(moment(r.createdAt), "seconds"));
      }
      if (status === QUOTE_LOST && closedRecently) lost += 1;
      const key = Number(r.owner_id) || 0;
      const owner = owners.get(key) ?? { owner: personOf((r as any).owner), open: 0, won: 0, lost: 0 };
      if (isOpen) owner.open += 1;
      if (status === QUOTE_WON && closedRecently) owner.won += 1;
      if (status === QUOTE_LOST && closedRecently) owner.lost += 1;
      owners.set(key, owner);
      const teamKey = Number(r.team_id) || 0;
      const team = teams.get(teamKey) ?? { team: (r as any).team ?? null, open: 0, won: 0, lost: 0, open_totals: {} };
      if (isOpen) {
        team.open += 1;
        team.open_totals[currency] = (team.open_totals[currency] ?? 0) + Number(r.total);
      }
      if (status === QUOTE_WON && closedRecently) team.won += 1;
      if (status === QUOTE_LOST && closedRecently) team.lost += 1;
      teams.set(teamKey, team);
    }
    const ids = rows.map((r) => r._uuid);
    const since = moment(yearAgo).toDate();
    const [stageSeconds, projectStages, secondsByStage] = await Promise.all([
      averageStageSeconds(ids, since),
      projectId ? stagesOf(projectId) : [],
      projectId ? averageStageSeconds(ids, since, "stage_id") : {} as Awaited<ReturnType<typeof averageStageSeconds>>,
    ]);
    const stages = projectStages.map((stage) => {
      const own = rows.filter((r) => Number(r.stage_id) === Number(stage._uuid));
      const totals: Record<string, number> = {};
      for (const r of own) totals[String(r.currency_id ?? "")] = (totals[String(r.currency_id ?? "")] ?? 0) + Number(r.total);
      return { stage, count: own.length, totals, avg_seconds: secondsByStage[String(stage._uuid)]?.avg_seconds ?? null };
    });
    const due = rows
      .filter((r) => [QUOTE_FOLLOWING, QUOTE_ON_HOLD].includes(Number(r.status)) && r.next_follow_up && String(r.next_follow_up) <= moment(today).add(7, "days").format("YYYY-MM-DD"))
      .map((r) => presentQuote(r, viewer));
    res.status(200).json({
      data: {
        by_status: byStatus,
        win_rate: won + lost ? Math.round((won * 100) / (won + lost)) : null,
        won_12m: won,
        won_totals_12m: wonTotals,
        lost_12m: lost,
        due,
        owners: [...owners.values()].sort((a, b) => b.open + b.won - (a.open + a.won)),
        teams: [...teams.values()].sort((a, b) => (a.team ? 0 : 1) - (b.team ? 0 : 1) || b.open + b.won - (a.open + a.won)),
        stage_seconds: stageSeconds,
        ...(projectId ? { stages } : {}),
        avg_won_seconds: won ? Math.round(wonSeconds / won) : null,
        top: viewer.top,
        shared: viewer.shared,
      },
    });
  } catch (error) {
    fail(res, error, "Error getting CRM summary");
  }
};

// ── ແຈ້ງເຕືອນມື້ນັດຕິດຕາມ ───────────────────────────────────────────────────────────

/**
 * ໃບທີ່ຮອດມື້ນັດຕິດຕາມ (ກຳລັງຕິດຕາມ / ພັກທີ່ຮອດມື້ກັບມາຕິດຕາມ) → ແຈ້ງເຈົ້າຂອງ + ຜູ້ຕິດຕາມ + ຜູ້ສ້າງ (ຖ້າຜູກພະນັກງານ)
 * ເທື່ອດຽວຕໍ່ມື້ນັດ (ref crm:<id>:<ມື້ນັດ>) — server ປິດໃນມື້ນັດ ກໍ່ແຈ້ງຕອນເປີດຄືນ
 */
export const remindDueFollowUps = async () => {
  const today = todayLao();
  const rows = await CrmQuote.findAll({
    where: { status: { [Op.in]: [QUOTE_FOLLOWING, QUOTE_ON_HOLD] }, next_follow_up: { [Op.lte]: today } },
    include: [{ model: Partner, as: "partner", attributes: ["name"] }, followerInclude, { association: "creator", attributes: ["employee_id"] }],
  });
  if (!rows.length) return 0;
  const refs = rows.map((r) => `crm:${r._uuid}:${r.next_follow_up}`);
  const everyone = [...new Set(rows.flatMap((r: any) => [r.owner_id, r.creator?.employee_id, ...(r.followers ?? []).map((f: any) => f.employee_id)]).map(Number).filter((n) => n > 0))];
  const working = new Set(((await Employee.findAll({ where: { _uuid: { [Op.in]: everyone }, work_status: WORKING }, attributes: ["_uuid"], raw: true })) as any[]).map((e) => Number(e._uuid)));
  const sent = (await Notification.findAll({ where: { ref: { [Op.in]: refs } }, attributes: ["ref", "employee_id"], raw: true })) as any[];
  const already = new Set(sent.map((n) => `${n.ref}|${n.employee_id}`));
  const items = rows.flatMap((r: any) => {
    const ref = `crm:${r._uuid}:${r.next_follow_up}`;
    const people = new Set<number>([r.owner_id, r.creator?.employee_id, ...(r.followers ?? []).map((f: any) => f.employee_id)].map(Number).filter((n) => working.has(n)));
    const late = String(r.next_follow_up) < today;
    const hold = Number(r.status) === QUOTE_ON_HOLD;
    const title = hold ? "ຮອດມື້ກັບມາຕິດຕາມໃບສະເໜີລາຄາ 📞" : late ? "ກາຍມື້ນັດຕິດຕາມໃບສະເໜີລາຄາແລ້ວ ⏰" : "ມື້ນີ້ນັດຕິດຕາມໃບສະເໜີລາຄາ 📞";
    const body = `${r.quote_no} · ${r.partner?.name ?? ""}\n${r.title}\nນັດ: ${dayText(r.next_follow_up)}`;
    return [...people].filter((id) => !already.has(`${ref}|${id}`)).map((employee_id) => ({ employee_id, type: "crm", ref, title, body, push: true }));
  });
  await notify(items);
  return items.length;
};

/** ກວດທຸກຊົ່ວໂມງ (ແລະ ຕອນເປີດ server) ຕັ້ງແຕ່ 08:00 ເວລາລາວ */
export const scheduleCrmReminders = () => {
  const run = () => {
    if (nowLao().hour() < REMINDER_HOUR) return;
    forEachCompany(async () => {
      // ແພັກເກດທີ່ບໍ່ມີ CRM — ເປີດ /crm ບໍ່ໄດ້ ຈຶ່ງບໍ່ເຕືອນ
      const companyId = currentCompanyId();
      if (companyId && !(await planOf(companyId)).modules.has("crm")) return;
      const sent = await remindDueFollowUps();
      if (sent) console.log(`📞 CRM: ເຕືອນນັດຕິດຕາມ ${sent} ແຈ້ງເຕືອນ`);
    }, "crm reminders").catch((error) => console.error("❌ crm reminders:", error));
  };
  run();
  setInterval(run, 60 * 60 * 1000);
};

