import { Request, Response } from "express";
import { Op, Transaction, WhereOptions } from "sequelize";
import { createHmac } from "crypto";
import jwt from "jsonwebtoken";
import path from "path";
import fs from "fs";
import sequelize from "../../config/database";
import { adminJwtConfig } from "../../config/jwtConfig";
import CrmQuote, { CrmFollower } from "../../models/crm";
import Users from "../../models/userModel";
import { accountOfEmployee } from "../../queries/session";
import { decodeId, sendError } from "../bansi/bansiHelpers";
import { selfEmployee } from "../hr/attendanceController";
import { todayLao } from "../hr/workCalendar";
import {
  activitiesInclude, applyStatus, Author, CRM_FILE_DIR, CrmError, fail, followerInclude, lastActivities, OPEN_STATUSES,
  ownerInclude, partnerInclude, presentQuote, recordActivity, rollback, Viewer,
} from "./crmController";
import { stagesInclude } from "./crmStages";
import { teamInclude } from "./crmTeams";

/**
 * CRM ໃນ app ພະນັກງານ — ເບິ່ງ, ບັນທຶກການຕິດຕາມ / ຄອມເມັນ ແລະ ປິດໃບ (ບໍ່ສ້າງ ແລະ ບໍ່ແກ້ໄຂໃບ — ເຮັດໃນເວັບ):
 * - GET  /crm/me/quotes                     ໃບທີ່ກ່ຽວກັບຕົນເອງທັງໝົດ (ຮັບຜິດຊອບ, ຕິດຕາມ, ສ້າງຈາກບັນຊີເວັບທີ່ຜູກໄວ້)
 * - GET  /crm/me/quote/:id                  ລາຍລະອຽດ + ຜູ້ຕິດຕາມ + ປະຫວັດ + ເສັ້ນທາງ (ຢູ່ແຕ່ລະຂັ້ນດົນປານໃດ)
 * - POST /crm/me/quote/:id/activity         ບັນທຶກການຕິດຕາມ { kind, note?, outcome?, next_follow_up? } — kind "note" = ຄອມເມັນ
 * - PUT  /crm/me/quote/:id/status           ປິດໃບ { action: won | lost, reason? } — ສະເພາະຜູ້ຮັບຜິດຊອບ / ຜູ້ສ້າງ
 * - GET  /crm/me/quote/:id/file             ລິ້ງເປີດໄຟລ໌ Excel ຂອງໃບ (ອາຍຸ 10 ນາທີ) → GET /crm/file/open/:token (ບໍ່ຕ້ອງ login)
 * ກົດເກນດຽວກັບເວັບ (recordActivity / applyStatus ຂອງ crmController). ການຕິດຕາມຈາກ app ເກັບ employee_id ຂອງຜູ້ບັນທຶກ
 * (+ user_id ຂອງບັນຊີເວັບທີ່ຜູກໄວ້ ຖ້າມີ — ເວັບຈຶ່ງເຫັນເປັນຂອງຄົນດຽວກັນ)
 */

/** app ປິດໄດ້ສະເພາະ ປິດໄດ້ / ຍົກເລີກ (ສົ່ງ, ພັກ, ເປີດຄືນ = ເວັບ) */
const APP_ACTIONS = ["won", "lost"];
const FILE_LINK_TTL = "10m";
const fileLinkSecret = () => createHmac("sha256", adminJwtConfig.secret).update("crm-file-link").digest("hex");

type AppViewer = Viewer & { employeeId: number; userIds: number[] };

/** ພະນັກງານທີ່ເອີ້ນ + ບັນຊີເວັບທີ່ຜູກໄວ້ (ໃບທີ່ສ້າງຈາກບັນຊີນັ້ນ ກໍ່ເປັນຂອງຕົນ) */
const appViewerOf = async (req: Request): Promise<AppViewer> => {
  const self = await selfEmployee(req, []);
  if ("code" in self) throw new CrmError(self.message, self.code);
  const employeeId = Number(self.employee._uuid);
  const [users, account] = await Promise.all([
    Users.findAll({ where: { employee_id: employeeId }, attributes: ["user_uuid"], raw: true }),
    accountOfEmployee(employeeId),
  ]);
  return {
    userId: Number(account?.user_uuid) || 0,
    userIds: (users as any[]).map((u) => Number(u.user_uuid)),
    employeeId,
    top: false,
    shared: false,
    canDelete: false,
  };
};

const authorOf = (viewer: AppViewer): Author => ({ userId: viewer.userId || null, employeeId: viewer.employeeId });

/** ໃບທີ່ພະນັກງານເຫັນໄດ້: ຮັບຜິດຊອບ, ເປັນຜູ້ຕິດຕາມ ຫຼື ສ້າງຈາກບັນຊີເວັບຂອງຕົນ (ລະດັບສູງສຸດໃນເວັບ ບໍ່ເຫັນທັງໝົດໃນ app) */
const visibleWhere = async (viewer: AppViewer): Promise<WhereOptions> => {
  const followed = ((await CrmFollower.findAll({ where: { employee_id: viewer.employeeId }, attributes: ["quote_id"], raw: true })) as any[])
    .map((f) => Number(f.quote_id));
  const ors: WhereOptions[] = [{ owner_id: viewer.employeeId }];
  if (followed.length) ors.push({ _uuid: { [Op.in]: followed } });
  if (viewer.userIds.length) ors.push({ createdbyid: { [Op.in]: viewer.userIds } });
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

const present = (row: CrmQuote, viewer: AppViewer, last?: any) => ({
  ...presentQuote(row, viewer, last),
  can_close: canClose(row, viewer),
  has_file: !!row.file_name,
});

/** GET /crm/me/quotes — ທຸກສະຖານະ (app ແຍກແຖບເອງ); ກາຍມື້ນັດ / ມື້ນັດໃກ້ສຸດ ຢູ່ເທິງ */
export const getMyQuotes = async (req: Request, res: Response) => {
  try {
    const viewer = await appViewerOf(req);
    const rows = await CrmQuote.findAll({
      where: await visibleWhere(viewer),
      include: [partnerInclude, ownerInclude, followerInclude, teamInclude, { association: "currency" }],
      order: [["quote_date", "DESC"], ["_uuid", "DESC"]],
    });
    const last = await lastActivities(rows.map((r) => r._uuid));
    res.status(200).json({ today: todayLao(), data: rows.map((r) => present(r, viewer, last.get(r._uuid))) });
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
        partnerInclude, ownerInclude, followerInclude, teamInclude, activitiesInclude, stagesInclude,
        { association: "creator", attributes: ["user_uuid", "user_name"] },
        { association: "currency" },
      ],
    });
    res.status(200).json({ today: todayLao(), data: present(row!, viewer) });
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

/** GET /crm/me/quote/:id/file — ລິ້ງເຊັນຊົ່ວຄາວ (ແອັບເປີດໃນ browser / ແອັບ Excel ຂອງເຄື່ອງ) */
export const getMyQuoteFileLink = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await loadMine(req, await appViewerOf(req));
    if (!row.file_name) throw new CrmError("ໃບນີ້ຍັງບໍ່ມີໄຟລ໌ Excel", 404);
    const name = `${row.quote_no} ${row.title}`.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 120);
    const token = jwt.sign({ f: path.basename(row.file_name), n: name }, fileLinkSecret(), { algorithm: "HS256", expiresIn: FILE_LINK_TTL });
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
    const filePath = path.join(CRM_FILE_DIR, path.basename(String(claims.f ?? "")));
    if (!claims.f || !fs.existsSync(filePath)) {
      res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
      return;
    }
    res.download(filePath, `${String(claims.n ?? "quotation")}.xlsx`);
  } catch (error) {
    sendError(res, error, "Error opening quotation file");
  }
};
