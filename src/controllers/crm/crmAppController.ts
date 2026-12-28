import { Request, Response } from "express";
import { Op, Transaction, WhereOptions } from "sequelize";
import { createHmac } from "crypto";
import jwt from "jsonwebtoken";
import path from "path";
import sequelize from "../../config/database";
import { adminJwtConfig } from "../../config/jwtConfig";
import CrmQuote, { CrmFollower, CrmQuoteFile, CrmTeam } from "../../models/crm";
import PartnerContact from "../../models/partnerContact";
import Users from "../../models/userModel";
import { accountOfEmployee } from "../../queries/session";
import { decodeId, sendError } from "../bansi/bansiHelpers";
import { CONTACT_ACTIVE, contactAttrs } from "../bansi/partnerContacts";
import { selfEmployee } from "../hr/attendanceController";
import { todayLao } from "../hr/workCalendar";
import {
  activitiesInclude, applyStatus, Author, CrmError, fail, lastActivities, OPEN_STATUSES,
  personOf, presentQuote, quoteIncludes, recordActivity, rollback, Viewer,
} from "./crmController";
import { crmFileCounts, crmFilePath, filesInclude, latestCrmFile } from "./crmFiles";
import { crmPeopleOf, isCrmDirector, leadsPeople, teamQuotesWhere } from "./crmPeople";
import { inStageOrder, stagesOf } from "./crmProjects";
import { stagesInclude } from "./crmStages";
import { leaderInclude, membersInclude } from "./crmTeamController";
import { teamIdsOfEmployee } from "./crmTeams";

/**
 * CRM ໃນ app ພະນັກງານ — ເບິ່ງ, ບັນທຶກການຕິດຕາມ / ຄອມເມັນ ແລະ ປິດໃບ (ບໍ່ສ້າງ ແລະ ບໍ່ແກ້ໄຂໃບ — ເຮັດໃນເວັບ):
 * - GET  /crm/me/quotes                     ໃບທີ່ກ່ຽວກັບຕົນເອງທັງໝົດ (ຮັບຜິດຊອບ, ຕິດຕາມ, ສ້າງຈາກບັນຊີເວັບທີ່ຜູກໄວ້) + ໃບຂອງລູກທີມ ຖ້າເປັນຫົວໜ້າ (crmPeople.ts)
 *                                            + teams = ທີມທີ່ຕົນເປັນຫົວໜ້າ / ສະມາຊິກ (ທີມທີ່ໃຊ້ຢູ່) ພ້ອມຫົວໜ້າ ແລະ ສະມາຊິກ
 * - GET  /crm/me/quote/:id                  ລາຍລະອຽດ + ຜູ້ຕິດຕາມ + ປະຫວັດ + ເສັ້ນທາງ (ຢູ່ແຕ່ລະຂັ້ນດົນປານໃດ) + ໄຟລ໌ທັງໝົດ
 *                                            + contacts = ຜູ້ຕິດຕໍ່ທຸກຄົນຂອງລູກຄ້າ (ໂທຈາກ app ໄດ້; contact_id = ຄົນຂອງໃບນີ້)
 *                                            + project_stages = ຂັ້ນຕອນຂອງໂປຣເຈັກ ຕາມລຳດັບ (app ແຕ້ມເສັ້ນຄວາມຄືບໜ້າ)
 * - POST /crm/me/quote/:id/activity         ບັນທຶກການຕິດຕາມ { kind, note?, outcome?, next_follow_up? } — kind "note" = ຄອມເມັນ
 * - PUT  /crm/me/quote/:id/status           ປິດໃບ { action: won | lost, reason? } — ສະເພາະຜູ້ຮັບຜິດຊອບ / ຜູ້ສ້າງ
 * - GET  /crm/me/quote/:id/file?file=<id>   ລິ້ງເປີດໄຟລ໌ຂອງໃບ (ບໍ່ສົ່ງ file = ຫຼ້າສຸດ; ອາຍຸ 10 ນາທີ) → GET /crm/file/open/:token (ບໍ່ຕ້ອງ login)
 * ລູກທີມ / ຫົວໜ້າທີມ ເຫັນທຸກໃບຂອງທີມ ແລະ ບັນທຶກການຕິດຕາມ / ຄອມເມັນໄດ້ (ປິດໃບ = ຜູ້ຮັບຜິດຊອບ / ຜູ້ສ້າງ ຄືເກົ່າ).
 * ກົດເກນດຽວກັບເວັບ (recordActivity / applyStatus ຂອງ crmController). ການຕິດຕາມຈາກ app ເກັບ employee_id ຂອງຜູ້ບັນທຶກ
 * (+ user_id ຂອງບັນຊີເວັບທີ່ຜູກໄວ້ ຖ້າມີ — ເວັບຈຶ່ງເຫັນເປັນຂອງຄົນດຽວກັນ)
 */

/** app ປິດໄດ້ສະເພາະ ປິດໄດ້ / ຍົກເລີກ (ສົ່ງ, ພັກ, ເປີດຄືນ = ເວັບ) */
const APP_ACTIONS = ["won", "lost"];
const FILE_LINK_TTL = "10m";
const fileLinkSecret = () => createHmac("sha256", adminJwtConfig.secret).update("crm-file-link").digest("hex");

type AppViewer = Viewer & { employeeId: number; userIds: number[]; teamIds: number[] };

/** ພະນັກງານທີ່ເອີ້ນ + ບັນຊີເວັບທີ່ຜູກໄວ້ (ໃບທີ່ສ້າງຈາກບັນຊີນັ້ນ ກໍ່ເປັນຂອງຕົນ) + ທີມຂາຍທີ່ໃຊ້ຢູ່ ທີ່ຕົນເປັນຫົວໜ້າ / ສະມາຊິກ + ລູກທີມຂອງຕົນ */
const appViewerOf = async (req: Request): Promise<AppViewer> => {
  const self = await selfEmployee(req, []);
  if ("code" in self) throw new CrmError(self.message, self.code);
  const employeeId = Number(self.employee._uuid);
  const [users, [account, people], teamIds] = await Promise.all([
    Users.findAll({ where: { employee_id: employeeId }, attributes: ["user_uuid"], raw: true }),
    accountOfEmployee(employeeId).then(async (row) => [row, await crmPeopleOf(employeeId, { director: isCrmDirector(row) })] as const),
    teamIdsOfEmployee(employeeId),
  ]);
  return {
    userId: Number(account?.user_uuid) || 0,
    userIds: (users as any[]).map((u) => Number(u.user_uuid)),
    teamIds,
    employeeId,
    top: false,
    shared: false,
    manage: false,
    branches: null,
    canDelete: false,
    people,
    leads: leadsPeople(people),
  };
};

const authorOf = (viewer: AppViewer): Author => ({ userId: viewer.userId || null, employeeId: viewer.employeeId });

/** ໃບທີ່ພະນັກງານເຫັນໄດ້: ຮັບຜິດຊອບ, ເປັນຜູ້ຕິດຕາມ, ສ້າງຈາກບັນຊີເວັບຂອງຕົນ ຫຼື ຂອງລູກທີມ (ຫົວໜ້າ) — ຄືກັບເວັບ
 *  (ຜູ້ດູແລລະບົບໃນເວັບ ບໍ່ເຫັນທັງໝົດໃນ app; ຜູ້ອຳນວຍການຝ່າຍຂາຍ ເຫັນທຸກໃບ) */
const visibleWhere = async (viewer: AppViewer): Promise<WhereOptions> => {
  if (viewer.people.everyone) return {};
  const followed = ((await CrmFollower.findAll({ where: { employee_id: viewer.employeeId }, attributes: ["quote_id"], raw: true })) as any[])
    .map((f) => Number(f.quote_id));
  const ors: WhereOptions[] = [{ owner_id: viewer.employeeId }];
  if (followed.length) ors.push({ _uuid: { [Op.in]: followed } });
  if (viewer.userIds.length) ors.push({ createdbyid: { [Op.in]: viewer.userIds } });
  ors.push(...(await teamQuotesWhere(viewer.people)));
  return { [Op.or]: ors };
};

const loadMine = async (req: Request<{ id: string }>, viewer: AppViewer, t?: Transaction) => {
  const id = Number(decodeId(req));
  const row = Number.isInteger(id) && id > 0
    ? await CrmQuote.findOne({ where: { [Op.and]: [{ _uuid: id }, await visibleWhere(viewer)] }, transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}) })
    : null;
  if (!row) throw new CrmError("ບໍ່ພົບໃບສະເໜີລາຄາ", 404);
  return row;
};

/** ປິດໃບໄດ້: ຜູ້ຮັບຜິດຊອບ ຫຼື ຜູ້ສ້າງ (ຜູ້ຕິດຕາມ ບັນທຶກການຕິດຕາມ / ຄອມເມັນໄດ້ ແຕ່ປິດບໍ່ໄດ້) */
const canClose = (row: CrmQuote, viewer: AppViewer) =>
  OPEN_STATUSES.includes(Number(row.status))
  && (Number(row.owner_id) === viewer.employeeId || viewer.userIds.includes(Number(row.createdbyid)));

const present = (row: CrmQuote, viewer: AppViewer, files: Map<number, number>, last?: any) => ({
  ...presentQuote(row, viewer, last),
  can_close: canClose(row, viewer),
  has_file: !!files.get(row._uuid),
  file_count: files.get(row._uuid) ?? 0,
  /** ໃບຂອງລູກທີມ (ຂ້ອຍເປັນຫົວໜ້າ ຫຼື ຜູ້ອຳນວຍການຝ່າຍຂາຍ) */
  my_team: viewer.people.everyone || viewer.people.below.includes(Number(row.owner_id)) || viewer.people.led.includes(Number(row.team_id)),
});

/** ທີມຂາຍຂອງຂ້ອຍ (ທີມທີ່ໃຊ້ຢູ່): ຫົວໜ້າ + ສະມາຊິກ; lead = ຂ້ອຍເປັນຫົວໜ້າ */
const myTeams = async (viewer: AppViewer) => {
  if (!viewer.teamIds.length) return [];
  const rows = await CrmTeam.findAll({
    where: { _uuid: { [Op.in]: viewer.teamIds } },
    include: [leaderInclude, membersInclude],
    order: [["name", "ASC"]],
  });
  return rows.map((row) => {
    const { leader, members = [], _uuid, name, color, note, leader_id }: any = row.get({ plain: true });
    return {
      _uuid,
      name,
      color,
      note,
      leader: personOf(leader),
      members: members.map((m: any) => personOf(m.employee)).filter(Boolean),
      lead: Number(leader_id) === viewer.employeeId,
    };
  });
};

/** GET /crm/me/quotes — ທຸກສະຖານະ (app ແຍກແຖບເອງ); ກາຍມື້ນັດ / ມື້ນັດໃກ້ສຸດ ຢູ່ເທິງ */
export const getMyQuotes = async (req: Request, res: Response) => {
  try {
    const viewer = await appViewerOf(req);
    const rows = await CrmQuote.findAll({
      where: await visibleWhere(viewer),
      include: quoteIncludes(),
      order: [["quote_date", "DESC"], ["_uuid", "DESC"]],
    });
    const ids = rows.map((r) => r._uuid);
    const [last, files, teams] = await Promise.all([lastActivities(ids), crmFileCounts(ids), myTeams(viewer)]);
    res.status(200).json({ today: todayLao(), data: rows.map((r) => present(r, viewer, files, last.get(r._uuid))), teams });
  } catch (error) {
    fail(res, error, "Error getting my quotations");
  }
};

/** GET /crm/me/quote/:id */
export const getMyQuote = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const viewer = await appViewerOf(req);
    const found = await loadMine(req, viewer);
    const row = await CrmQuote.findByPk(found._uuid, {
      include: [
        ...quoteIncludes(), activitiesInclude, stagesInclude, filesInclude,
        { association: "creator", attributes: ["user_uuid", "user_name"] },
      ],
    });
    const [counts, stages, contacts] = await Promise.all([
      crmFileCounts([found._uuid]),
      row!.project_id ? stagesOf(Number(row!.project_id)) : Promise.resolve([]),
      PartnerContact.findAll({ where: { partner_id: found.partner_id, status: CONTACT_ACTIVE }, attributes: contactAttrs, order: [["sort_order", "ASC"], ["_uuid", "ASC"]] }),
    ]);
    const { files = [] }: any = row!.get({ plain: true });
    res.status(200).json({
      today: todayLao(),
      data: {
        ...present(row!, viewer, counts),
        files: files.map((f: any) => ({ _uuid: f._uuid, original_name: f.original_name, mime_type: f.mime_type, file_size: f.file_size, createdAt: f.createdAt })),
        contacts,
        project_stages: inStageOrder(stages.map((s) => s.get({ plain: true }) as any)).map((s: any) => ({ _uuid: s._uuid, name: s.name, status: s.status, color: s.color, sort_order: s.sort_order })),
      },
    });
  } catch (error) {
    fail(res, error, "Error getting my quotation");
  }
};

/** POST /crm/me/quote/:id/activity { kind, note?, outcome?, next_follow_up? } */
export const addMyQuoteActivity = async (req: Request<{ id: string }>, res: Response) => {
  let viewer: AppViewer;
  try {
    viewer = await appViewerOf(req);
  } catch (error) {
    fail(res, error, "Error saving follow-up");
    return;
  }
  const t = await sequelize.transaction();
  try {
    const row = await loadMine(req, viewer, t);
    // ເວລາຕິດຕາມ = ຕອນບັນທຶກ (app ບໍ່ບັນທຶກຍ້ອນຫຼັງ)
    const activity = await recordActivity(row, { ...req.body, happened_at: undefined }, authorOf(viewer), t);
    await t.commit();
    res.status(201).json({ data: { _uuid: activity._uuid }, message: "ບັນທຶກແລ້ວ" });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error saving follow-up");
  }
};

/** PUT /crm/me/quote/:id/status { action: won | lost, reason? } */
export const changeMyQuoteStatus = async (req: Request<{ id: string }>, res: Response) => {
  let viewer: AppViewer;
  try {
    viewer = await appViewerOf(req);
  } catch (error) {
    fail(res, error, "Error closing quotation");
    return;
  }
  const t = await sequelize.transaction();
  try {
    const action = String(req.body?.action ?? "");
    if (!APP_ACTIONS.includes(action)) throw new CrmError("ຄຳສັ່ງບໍ່ຖືກຕ້ອງ");
    const row = await loadMine(req, viewer, t);
    if (!canClose(row, viewer)) throw new CrmError("ປິດໃບໄດ້ສະເພາະຜູ້ຮັບຜິດຊອບ ຫຼື ຜູ້ສ້າງ", 403);
    const status = await applyStatus(row, { action, reason: req.body?.reason }, authorOf(viewer), t);
    await t.commit();
    res.status(200).json({ data: { _uuid: row._uuid, status }, message: action === "won" ? "ປິດໄດ້ແລ້ວ 🎉" : "ຍົກເລີກແລ້ວ" });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error closing quotation");
  }
};

/** GET /crm/me/quote/:id/file — ລິ້ງເຊັນຊົ່ວຄາວ ຂອງໄຟລ໌ຫຼ້າສຸດ (ເປີດໃນ browser / ແອັບຂອງເຄື່ອງ) */
export const getMyQuoteFileLink = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await loadMine(req, await appViewerOf(req));
    const fileId = Number(req.query.file);
    const file = Number.isInteger(fileId) && fileId > 0
      ? await CrmQuoteFile.findOne({ where: { _uuid: fileId, quote_id: row._uuid } })
      : await latestCrmFile(row._uuid);
    if (!file) throw new CrmError("ໃບນີ້ຍັງບໍ່ມີໄຟລ໌", 404);
    const token = jwt.sign({ f: path.basename(file.file_name), n: file.original_name }, fileLinkSecret(), { algorithm: "HS256", expiresIn: FILE_LINK_TTL });
    res.status(200).json({ url: `/crm/file/open/${token}` });
  } catch (error) {
    fail(res, error, "Error creating quotation file link");
  }
};

/** GET /crm/file/open/:token — ບໍ່ຕ້ອງ login (ກວດລາຍເຊັນ + ອາຍຸ); ຊື່ໄຟລ໌ຢູ່ໃນ token ຈຶ່ງບໍ່ຕ້ອງຮູ້ບໍລິສັດ */
export const openCrmFile = async (req: Request<{ token: string }>, res: Response) => {
  try {
    let claims: jwt.JwtPayload;
    try {
      claims = jwt.verify(req.params.token, fileLinkSecret(), { algorithms: ["HS256"] }) as jwt.JwtPayload;
    } catch {
      res.status(401).json({ message: "ລິ້ງໝົດອາຍຸແລ້ວ — ກົດເປີດໄຟລ໌ໃນແອັບອີກຄັ້ງ" });
      return;
    }
    const filePath = crmFilePath(claims.f);
    if (!filePath) {
      res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
      return;
    }
    res.download(filePath, String(claims.n ?? path.basename(filePath)));
  } catch (error) {
    sendError(res, error, "Error opening quotation file");
  }
};
