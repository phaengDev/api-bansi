import { Request, Response } from "express";
import { col, fn, literal, Op, Transaction, WhereOptions } from "sequelize";
import moment from "moment";
import sequelize from "../../config/database";
import CrmQuote, { CrmTeam, CrmTeamMember } from "../../models/crm";
import Department from "../../models/department";
import Employee from "../../models/employee";
import { decodeId } from "../bansi/bansiHelpers";
import { todayLao } from "../hr/workCalendar";
import { acrossBranches } from "../../utils/tenant";
import { branchNamer } from "../hr/branchView";
import { notify } from "../hr/notificationController";
import {
  CrmError, employeeAttrs, fail, idList, OPEN_STATUSES, personOf, picksAnyone, QUOTE_WON, quietly, rollback, seesAll, text, Viewer, viewerOf, visibleWhere, WORKING,
} from "./crmController";
import { pickFollowers, pickOwners } from "./crmPeople";
import { TEAM_ACTIVE, TEAM_CLOSED } from "./crmTeams";

/**
 * ທີມຂາຍ CRM (models/crm.ts: CrmTeam, CrmTeamMember) — ຜູ້ມີເມນູ CRM ສ້າງເອງໄດ້; ແກ້ / ປິດ / ລຶບ = ຫົວໜ້າຂອງທີມນັ້ນ (ຫຼື ຫົວໜ້າຂອງລາວ) ແລະ ຜູ້ດູແລລະບົບ:
 * - GET    /crm/people                                ຕົນເອງ, ລູກທີມ ແລະ ຫົວໜ້າ 1 ຂັ້ນ: { all, everyone, self, data: [{ …, role: self | team | head | other }] } (all = ທຸກຄົນ, data ວ່າງ;
 *                                                     everyone = ຜູ້ອຳນວຍການຝ່າຍຂາຍ — data = ທຸກຄົນໃນບໍລິສັດ, other = ຄົນນອກທີມຂອງຕົນ)
 * - GET    /crm/team/fetch?all=1                      ທີມຂອງຕົນ ແລະ ຂອງລູກທີມ (all=1 ລວມທີມທີ່ປິດ; ຜູ້ດູແລລະບົບ = ທຸກທີມ) + can_edit + ຕົວເລກຂອງໃບທີ່ເຫັນໄດ້
 * - POST   /crm/team/create { name, note?, color?, leader_id?, member_ids? }
 * - PUT    /crm/team/:id    { name, note?, color?, leader_id?, member_ids?, status? (1 ໃຊ້ຢູ່ | 2 ປິດ) }
 * - DELETE /crm/team/:id                              ລຶບໄດ້ສະເພາະທີມທີ່ຍັງບໍ່ມີໃບ — ມີແລ້ວ = ປິດທີມແທນ (ໃບເກົ່າຢູ່ໃນທີມຄືເດີມ)
 * ໃຜເລືອກໃຜໄດ້ (crmPeople.ts — ທຸກບັນຊີ ລວມຜູ້ດູແລລະບົບ; ຍົກເວັ້ນຜູ້ດູແລທີ່ບໍ່ໄດ້ຜູກກັບພະນັກງານ): ຫົວໜ້າທີມ = ຕົນເອງ + ລູກທີມ, ສະມາຊິກ = ລູກທີມ.
 * ຜູ້ອຳນວຍການຝ່າຍຂາຍ ເລືອກໄດ້ທຸກຄົນ, ເຫັນ ແລະ ແກ້ໄດ້ທຸກທີມ (crmPeople.ts).
 * ຫົວໜ້າທີມເຫັນໃບຂອງສະມາຊິກ — ກົດນີ້ຈຶ່ງກັນບໍ່ໃຫ້ຕັ້ງທີມເພື່ອເບິ່ງໃບຂອງຫົວໜ້າ ຫຼື ຂອງເພື່ອນຮ່ວມທີມ
 * ຫົວໜ້າ / ສະມາຊິກໃໝ່ຕ້ອງຍັງເຮັດວຽກ; ຄົນເດີມຢູ່ຕໍ່ໄດ້ (ປະຫວັດ). ຫົວໜ້າບໍ່ຢູ່ໃນລາຍຊື່ສະມາຊິກຊ້ຳ
 * ຄົນທີ່ຖືກເພີ່ມເຂົ້າທີມ / ເປັນຫົວໜ້າໃໝ່ ໄດ້ແຈ້ງເຕືອນ + push (ref crm-team:<id>)
 */

const MAX_MEMBERS = 100;
const COLOR = /^#[0-9a-f]{6}$/i;

export const leaderInclude = { model: Employee, as: "leader", attributes: employeeAttrs };
export const membersInclude: any = {
  model: CrmTeamMember, as: "members", separate: true, attributes: ["team_id", "employee_id"],
  include: [{ model: Employee, as: "employee", attributes: employeeAttrs }],
};

type TeamStats = { quotes: number; open: number; won_12m: number; open_totals: Record<string, number> };

/** ຕົວເລກຂອງແຕ່ລະທີມ (ສະເພາະໃບທີ່ຜູ້ໃຊ້ເຫັນໄດ້): ໃບທີ່ເປີດຢູ່ (+ ຍອດແຍກສະກຸນ), ປິດໄດ້ 12 ເດືອນ, ໃບທັງໝົດ */
const teamStats = async (viewer: Viewer) => {
  const since = sequelize.escape(moment(todayLao()).subtract(12, "months").toDate() as any);
  const open = `status IN (${OPEN_STATUSES.join(",")})`;
  const rows = (await CrmQuote.findAll({
    where: { [Op.and]: [{ team_id: { [Op.not]: null } }, await visibleWhere(viewer, "all")] },
    attributes: [
      "team_id", "currency_id",
      [fn("COUNT", col("_uuid")), "n"],
      [literal(`SUM(${open})`), "open_n"],
      [literal(`SUM(CASE WHEN ${open} THEN total ELSE 0 END)`), "open_total"],
      [literal(`SUM(status = ${QUOTE_WON} AND status_at >= ${since})`), "won_n"],
    ],
    group: ["team_id", "currency_id"],
    raw: true,
  })) as any[];
  const stats = new Map<number, TeamStats>();
  for (const r of rows) {
    const key = Number(r.team_id);
    const s = stats.get(key) ?? { quotes: 0, open: 0, won_12m: 0, open_totals: {} };
    s.quotes += Number(r.n) || 0;
    s.open += Number(r.open_n) || 0;
    s.won_12m += Number(r.won_n) || 0;
    if (Number(r.open_total)) s.open_totals[String(r.currency_id ?? "")] = Number(r.open_total);
    stats.set(key, s);
  }
  return stats;
};

/** ແກ້ / ປິດ / ລຶບທີມໄດ້: ຜູ້ດູແລລະບົບ, ຜູ້ອຳນວຍການຝ່າຍຂາຍ, ຫົວໜ້າຂອງທີມ ຫຼື ຫົວໜ້າຂອງລາວ (ທີມທີ່ບໍ່ມີຫົວໜ້າ = ສອງຢ່າງທຳອິດ) */
const canEditTeam = (team: Pick<CrmTeam, "leader_id">, viewer: Viewer) =>
  seesAll(viewer) || (viewer.shared && !!team.leader_id && [viewer.employeeId, ...viewer.people.below].includes(Number(team.leader_id)));
/** ສ້າງທີມໄດ້: ມີເມນູ CRM ແລະ ຮູ້ວ່າຕົນແມ່ນພະນັກງານຄົນໃດ (ຈຶ່ງຮູ້ວ່າໃຜເປັນລູກທີມ) */
const canMakeTeam = (viewer: Viewer) => viewer.top || (viewer.shared && !!viewer.employeeId);

const presentTeam = (row: CrmTeam, viewer: Viewer, stats?: TeamStats) => {
  const { leader, members = [], ...team }: any = row.get({ plain: true });
  return {
    ...team,
    leader: personOf(leader),
    members: members.map((m: any) => personOf(m.employee) ?? { employee_id: Number(m.employee_id) }),
    can_edit: canEditTeam(team, viewer),
    stats: stats ?? { quotes: 0, open: 0, won_12m: 0, open_totals: {} },
  };
};

/**
 * ແຈ້ງຄົນທີ່ເຂົ້າທີມໃໝ່ (ບໍ່ແຈ້ງຕົນເອງ, ສະເພາະທີມທີ່ໃຊ້ຢູ່): ຫົວໜ້າຄົນໃໝ່ = "ເປັນຫົວໜ້າທີມ", ສະມາຊິກໃໝ່ = "ຖືກເພີ່ມເຂົ້າທີມ".
 * ຄົນທີ່ຢູ່ໃນທີມແລ້ວ (ຍ້າຍລະຫວ່າງຫົວໜ້າ ↔ ສະມາຊິກ) ແຈ້ງສະເພາະຕອນກາຍເປັນຫົວໜ້າ. ref crm-team:<id> → app ເປີດໃບຂອງທີມນັ້ນ
 */
type TeamPeople = { leader: number | null; members: number[] };

/** ຄົນທີ່ຕ້ອງແຈ້ງ ເມື່ອທີມປ່ຽນຈາກ before → after (self = ຄົນທີ່ແກ້ທີມ ບໍ່ແຈ້ງ) */
export const joinedPeople = (before: TeamPeople, after: TeamPeople, self: number | null) => {
  const was = new Set([before.leader, ...before.members].map(Number).filter((id) => id > 0));
  const leader = Number(after.leader) > 0 && Number(after.leader) !== Number(before.leader) ? Number(after.leader) : null;
  return [
    ...(leader ? [{ employee_id: leader, lead: true }] : []),
    ...after.members.filter((id) => !was.has(id)).map((employee_id) => ({ employee_id, lead: false })),
  ].filter((p) => p.employee_id !== self);
};

const notifyJoined = async (team: CrmTeam, before: TeamPeople, after: TeamPeople, viewer: Viewer) => {
  if (Number(team.status) !== TEAM_ACTIVE) return;
  const people = joinedPeople(before, after, viewer.employeeId);
  if (!people.length) return;
  const open = await CrmQuote.count({ where: { team_id: team._uuid, status: { [Op.in]: OPEN_STATUSES } } });
  // ຫົວໜ້າເຫັນໃບຂອງທີມ; ສະມາຊິກເຫັນສະເພາະໃບຂອງຕົນ — ບໍ່ບອກຈຳນວນໃບຂອງທີມ
  const bodyOf = (lead: boolean) => [
    `ທີມ ${team.name}`,
    lead && open ? `ທີມມີໃບທີ່ກຳລັງຕິດຕາມ ${open} ໃບ` : null,
    lead ? "ເບິ່ງ ແລະ ບັນທຶກການຕິດຕາມໃບຂອງລູກທີມໄດ້ໃນແອັບ" : "ໃບໃໝ່ຂອງທ່ານຈະເຂົ້າທີມນີ້ ແລະ ຫົວໜ້າທີມຈະຊ່ວຍຕິດຕາມນຳ",
  ].filter(Boolean).join("\n");
  await notify(people.map(({ employee_id, lead }) => ({
    employee_id,
    type: "crm",
    ref: `crm-team:${team._uuid}`,
    title: lead ? "ທ່ານເປັນຫົວໜ້າທີມຂາຍ 👑" : "ທ່ານຖືກເພີ່ມເຂົ້າທີມຂາຍ 👥",
    body: bodyOf(lead),
    push: true,
  })));
};

/** ທີມທີ່ເຫັນໄດ້: ທີມທີ່ຕົນ ຫຼື ລູກທີມເປັນຫົວໜ້າ + ທີມທີ່ຕົນເປັນສະມາຊິກ (ຜູ້ດູແລລະບົບ, ຜູ້ອຳນວຍການຝ່າຍຂາຍ = ທຸກທີມ) */
const visibleTeams = (viewer: Viewer): WhereOptions => {
  if (seesAll(viewer)) return {};
  const { self, below, joined } = viewer.people;
  return { [Op.or]: [{ leader_id: { [Op.in]: [...(self ? [self] : []), ...below] } }, { _uuid: { [Op.in]: joined } }] };
};

/** GET /crm/people — ຕົນເອງ, ລູກທີມ ແລະ ຫົວໜ້າ 1 ຂັ້ນ (ຍັງເຮັດວຽກ); ແຕ່ລະຊ່ອງໃນເວັບເລືອກຕາມ role */
export const getCrmPeople = async (req: Request, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const pick = picksAnyone(viewer) ? null : pickFollowers(viewer.people);
    // ຫົວໜ້າສາຍງານອາດຢູ່ສາຂາອື່ນ
    const [rows, branchOf] = await Promise.all([
      pick?.size ? acrossBranches(() => Employee.findAll({
        where: { _uuid: { [Op.in]: [...pick] }, work_status: WORKING },
        attributes: employeeAttrs,
        include: [{ model: Department, as: "department", attributes: ["_uuid", "depart_name"] }],
        order: [["emp_code", "ASC"]],
      })) : [],
      branchNamer(),
    ]);
    const { heads, team } = viewer.people;
    const roleOf = (id: number) => (id === viewer.employeeId ? "self" : heads.includes(id) ? "head" : team.includes(id) ? "team" : "other");
    res.status(200).json({
      all: !pick,
      everyone: viewer.people.everyone,
      self: viewer.employeeId,
      data: rows.map((row) => ({ ...personOf(row)!, department: (row as any).department ?? null, branch: branchOf(row.branch_id), role: roleOf(Number(row._uuid)) })),
    });
  } catch (error) {
    fail(res, error, "Error getting CRM people");
  }
};

/** GET /crm/team/fetch?all=1 */
export const getTeams = async (req: Request, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const rows = await CrmTeam.findAll({
      where: { [Op.and]: [req.query.all === "1" ? {} : { status: TEAM_ACTIVE }, visibleTeams(viewer)] },
      include: [leaderInclude, membersInclude],
      order: [["status", "ASC"], ["name", "ASC"]],
    });
    const stats = viewer.shared ? await teamStats(viewer) : new Map<number, TeamStats>();
    res.status(200).json({ data: rows.map((r) => presentTeam(r, viewer, stats.get(r._uuid))), can_manage: canMakeTeam(viewer) });
  } catch (error) {
    fail(res, error, "Error getting CRM teams");
  }
};

/** ພະນັກງານທີ່ເລືອກໄດ້: ມີຢູ່ແທ້ + ຍັງເຮັດວຽກ (ຄົນເດີມ `keep` ທີ່ລາອອກແລ້ວ ຢູ່ຕໍ່ໄດ້) */
const workingIds = async (ids: number[], keep: number[], t: Transaction) => {
  if (!ids.length) return [];
  const found = await acrossBranches(() => Employee.findAll({ where: { _uuid: { [Op.in]: ids } }, attributes: ["_uuid", "work_status"], transaction: t, raw: true }));
  return (found as any[]).filter((e) => Number(e.work_status) === WORKING || keep.includes(Number(e._uuid))).map((e) => Number(e._uuid));
};

/** body → ຖັນຂອງທີມ + ສະມາຊິກ (ກວດຄ່າ + ໃຜເລືອກໃຜໄດ້) */
const readTeam = async (body: any, viewer: Viewer, t: Transaction, current?: CrmTeam, currentMembers: number[] = []) => {
  const name = text(body?.name ?? current?.name, 100);
  if (!name) throw new CrmError("ກະລຸນາໃສ່ຊື່ທີມ");
  const duplicate = await CrmTeam.findOne({
    where: { name, ...(current ? { _uuid: { [Op.ne]: current._uuid } } : {}) }, attributes: ["_uuid"], transaction: t,
  });
  if (duplicate) throw new CrmError("ມີທີມຊື່ນີ້ແລ້ວ");

  const color = body?.color === undefined ? current?.color ?? null : text(body.color, 20);
  if (color && !COLOR.test(color)) throw new CrmError("ສີຂອງທີມບໍ່ຖືກຕ້ອງ");

  let leaderId = body?.leader_id === undefined ? current?.leader_id ?? null : Number(body.leader_id) > 0 ? Number(body.leader_id) : null;
  const limited = !picksAnyone(viewer);
  if (limited && !leaderId) throw new CrmError("ກະລຸນາເລືອກຫົວໜ້າທີມ");
  if (leaderId && leaderId !== Number(current?.leader_id)) {
    if (limited && !pickOwners(viewer.people).has(leaderId)) throw new CrmError("ຫົວໜ້າທີມເລືອກໄດ້ສະເພາະ ຕົນເອງ ຫຼື ລູກທີມ", 403);
    const [ok] = await workingIds([leaderId], [], t);
    if (!ok) throw new CrmError("ບໍ່ພົບຫົວໜ້າທີມ ຫຼື ລາອອກແລ້ວ");
    leaderId = ok;
  }

  const status = body?.status === undefined ? current?.status ?? TEAM_ACTIVE : Number(body.status);
  if (![TEAM_ACTIVE, TEAM_CLOSED].includes(status)) throw new CrmError("ສະຖານະທີມບໍ່ຖືກຕ້ອງ");

  let members = currentMembers;
  if (body?.member_ids !== undefined) {
    const ids = idList(body.member_ids).filter((id) => id !== leaderId);
    if (ids.length > MAX_MEMBERS) throw new CrmError(`ສະມາຊິກໄດ້ບໍ່ເກີນ ${MAX_MEMBERS} ຄົນ`);
    if (limited && ids.some((id) => !viewer.people.below.includes(id) && !currentMembers.includes(id))) throw new CrmError("ສະມາຊິກເພີ່ມໄດ້ສະເພາະລູກທີມຂອງຕົນເອງ", 403);
    members = await workingIds(ids, currentMembers, t);
  }
  return {
    fields: { name, note: body?.note === undefined ? current?.note ?? null : text(body.note, 500), color, leader_id: leaderId, status },
    members: members.filter((id) => id !== leaderId),
  };
};

const memberIdsOf = async (teamId: number, t: Transaction) =>
  ((await CrmTeamMember.findAll({ where: { team_id: teamId }, attributes: ["employee_id"], transaction: t, raw: true })) as any[]).map((m) => Number(m.employee_id));

const setMembers = async (teamId: number, ids: number[], t: Transaction) => {
  const existing = await memberIdsOf(teamId, t);
  const removed = existing.filter((id) => !ids.includes(id));
  const added = ids.filter((id) => !existing.includes(id));
  if (removed.length) await CrmTeamMember.destroy({ where: { team_id: teamId, employee_id: { [Op.in]: removed } }, transaction: t });
  if (added.length) await CrmTeamMember.bulkCreate(added.map((employee_id) => ({ team_id: teamId, employee_id })) as any, { transaction: t });
};

/** POST /crm/team/create */
export const createTeam = async (req: Request, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await viewerOf(req);
    if (!canMakeTeam(viewer)) {
      throw new CrmError(viewer.shared ? "ບັນຊີນີ້ຍັງບໍ່ໄດ້ຜູກກັບພະນັກງານ — ໃຫ້ຜູ້ດູແລລະບົບຜູກໃຫ້ກ່ອນ" : "ສະເພາະຜູ້ທີ່ມີເມນູ CRM", 403);
    }
    const { fields, members } = await readTeam(req.body, viewer, t);
    const row = await CrmTeam.create({ ...fields, status: TEAM_ACTIVE, createdbyid: viewer.userId, updatedbyid: viewer.userId } as any, { transaction: t });
    await setMembers(row._uuid, members, t);
    await t.commit();
    await quietly(() => notifyJoined(row, { leader: null, members: [] }, { leader: fields.leader_id, members }, viewer));
    res.status(201).json({ data: { _uuid: row._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error creating CRM team");
  }
};

/** ທີມທີ່ຈະແກ້ / ລຶບ (ກວດສິດແລ້ວ) */
const loadTeam = async (req: Request<{ id: string }>, viewer: Viewer, t: Transaction) => {
  const id = Number(decodeId(req));
  const row = Number.isInteger(id) && id > 0 ? await CrmTeam.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
  if (!row) throw new CrmError("ບໍ່ພົບທີມ", 404);
  if (!canEditTeam(row, viewer)) throw new CrmError("ແກ້ໄຂໄດ້ສະເພາະຫົວໜ້າຂອງທີມນີ້ ຫຼື ຜູ້ດູແລລະບົບ", 403);
  return row;
};

/** PUT /crm/team/:id */
export const updateTeam = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const viewer = await viewerOf(req);
    const row = await loadTeam(req, viewer, t);
    const before = { leader: row.leader_id ? Number(row.leader_id) : null, members: await memberIdsOf(row._uuid, t) };
    const { fields, members } = await readTeam(req.body, viewer, t, row, before.members);
    await row.update({ ...fields, updatedbyid: viewer.userId, updatedAt: new Date() }, { transaction: t });
    await setMembers(row._uuid, members, t);
    await t.commit();
    await quietly(() => notifyJoined(row, before, { leader: fields.leader_id, members }, viewer));
    res.status(200).json({ data: { _uuid: row._uuid } });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error updating CRM team");
  }
};

/** DELETE /crm/team/:id — ທີມທີ່ມີໃບແລ້ວ ລຶບບໍ່ໄດ້ (ປິດແທນ) */
export const deleteTeam = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const row = await loadTeam(req, await viewerOf(req), t);
    const used = await CrmQuote.count({ where: { team_id: row._uuid }, transaction: t });
    if (used) throw new CrmError(`ທີມນີ້ມີໃບສະເໜີລາຄາ ${used} ໃບແລ້ວ — ລຶບບໍ່ໄດ້, ໃຫ້ປິດທີມແທນ`);
    await CrmTeamMember.destroy({ where: { team_id: row._uuid }, transaction: t });
    await row.destroy({ transaction: t });
    await t.commit();
    res.status(200).json({ message: "ok" });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error deleting CRM team");
  }
};
