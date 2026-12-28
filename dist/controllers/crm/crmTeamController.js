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
exports.deleteTeam = exports.updateTeam = exports.createTeam = exports.getTeams = exports.getCrmPeople = exports.joinedPeople = exports.membersInclude = exports.leaderInclude = void 0;
const sequelize_1 = require("sequelize");
const moment_1 = __importDefault(require("moment"));
const database_1 = __importDefault(require("../../config/database"));
const crm_1 = __importStar(require("../../models/crm"));
const department_1 = __importDefault(require("../../models/department"));
const employee_1 = __importDefault(require("../../models/employee"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const workCalendar_1 = require("../hr/workCalendar");
const tenant_1 = require("../../utils/tenant");
const branchView_1 = require("../hr/branchView");
const notificationController_1 = require("../hr/notificationController");
const crmController_1 = require("./crmController");
const crmPeople_1 = require("./crmPeople");
const crmTeams_1 = require("./crmTeams");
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
exports.leaderInclude = { model: employee_1.default, as: "leader", attributes: crmController_1.employeeAttrs };
exports.membersInclude = {
    model: crm_1.CrmTeamMember, as: "members", separate: true, attributes: ["team_id", "employee_id"],
    include: [{ model: employee_1.default, as: "employee", attributes: crmController_1.employeeAttrs }],
};
/** ຕົວເລກຂອງແຕ່ລະທີມ (ສະເພາະໃບທີ່ຜູ້ໃຊ້ເຫັນໄດ້): ໃບທີ່ເປີດຢູ່ (+ ຍອດແຍກສະກຸນ), ປິດໄດ້ 12 ເດືອນ, ໃບທັງໝົດ */
const teamStats = async (viewer) => {
    const since = database_1.default.escape((0, moment_1.default)((0, workCalendar_1.todayLao)()).subtract(12, "months").toDate());
    const open = `status IN (${crmController_1.OPEN_STATUSES.join(",")})`;
    const rows = (await crm_1.default.findAll({
        where: { [sequelize_1.Op.and]: [{ team_id: { [sequelize_1.Op.not]: null } }, await (0, crmController_1.visibleWhere)(viewer, "all")] },
        attributes: [
            "team_id", "currency_id",
            [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("_uuid")), "n"],
            [(0, sequelize_1.literal)(`SUM(${open})`), "open_n"],
            [(0, sequelize_1.literal)(`SUM(CASE WHEN ${open} THEN total ELSE 0 END)`), "open_total"],
            [(0, sequelize_1.literal)(`SUM(status = ${crmController_1.QUOTE_WON} AND status_at >= ${since})`), "won_n"],
        ],
        group: ["team_id", "currency_id"],
        raw: true,
    }));
    const stats = new Map();
    for (const r of rows) {
        const key = Number(r.team_id);
        const s = stats.get(key) ?? { quotes: 0, open: 0, won_12m: 0, open_totals: {} };
        s.quotes += Number(r.n) || 0;
        s.open += Number(r.open_n) || 0;
        s.won_12m += Number(r.won_n) || 0;
        if (Number(r.open_total))
            s.open_totals[String(r.currency_id ?? "")] = Number(r.open_total);
        stats.set(key, s);
    }
    return stats;
};
/** ແກ້ / ປິດ / ລຶບທີມໄດ້: ຜູ້ດູແລລະບົບ, ຜູ້ອຳນວຍການຝ່າຍຂາຍ, ຫົວໜ້າຂອງທີມ ຫຼື ຫົວໜ້າຂອງລາວ (ທີມທີ່ບໍ່ມີຫົວໜ້າ = ສອງຢ່າງທຳອິດ) */
const canEditTeam = (team, viewer) => (0, crmController_1.seesAll)(viewer) || (viewer.shared && !!team.leader_id && [viewer.employeeId, ...viewer.people.below].includes(Number(team.leader_id)));
/** ສ້າງທີມໄດ້: ມີເມນູ CRM ແລະ ຮູ້ວ່າຕົນແມ່ນພະນັກງານຄົນໃດ (ຈຶ່ງຮູ້ວ່າໃຜເປັນລູກທີມ) */
const canMakeTeam = (viewer) => viewer.top || (viewer.shared && !!viewer.employeeId);
const presentTeam = (row, viewer, stats) => {
    const { leader, members = [], ...team } = row.get({ plain: true });
    return {
        ...team,
        leader: (0, crmController_1.personOf)(leader),
        members: members.map((m) => (0, crmController_1.personOf)(m.employee) ?? { employee_id: Number(m.employee_id) }),
        can_edit: canEditTeam(team, viewer),
        stats: stats ?? { quotes: 0, open: 0, won_12m: 0, open_totals: {} },
    };
};
/** ຄົນທີ່ຕ້ອງແຈ້ງ ເມື່ອທີມປ່ຽນຈາກ before → after (self = ຄົນທີ່ແກ້ທີມ ບໍ່ແຈ້ງ) */
const joinedPeople = (before, after, self) => {
    const was = new Set([before.leader, ...before.members].map(Number).filter((id) => id > 0));
    const leader = Number(after.leader) > 0 && Number(after.leader) !== Number(before.leader) ? Number(after.leader) : null;
    return [
        ...(leader ? [{ employee_id: leader, lead: true }] : []),
        ...after.members.filter((id) => !was.has(id)).map((employee_id) => ({ employee_id, lead: false })),
    ].filter((p) => p.employee_id !== self);
};
exports.joinedPeople = joinedPeople;
const notifyJoined = async (team, before, after, viewer) => {
    if (Number(team.status) !== crmTeams_1.TEAM_ACTIVE)
        return;
    const people = (0, exports.joinedPeople)(before, after, viewer.employeeId);
    if (!people.length)
        return;
    const open = await crm_1.default.count({ where: { team_id: team._uuid, status: { [sequelize_1.Op.in]: crmController_1.OPEN_STATUSES } } });
    // ຫົວໜ້າເຫັນໃບຂອງທີມ; ສະມາຊິກເຫັນສະເພາະໃບຂອງຕົນ — ບໍ່ບອກຈຳນວນໃບຂອງທີມ
    const bodyOf = (lead) => [
        `ທີມ ${team.name}`,
        lead && open ? `ທີມມີໃບທີ່ກຳລັງຕິດຕາມ ${open} ໃບ` : null,
        lead ? "ເບິ່ງ ແລະ ບັນທຶກການຕິດຕາມໃບຂອງລູກທີມໄດ້ໃນແອັບ" : "ໃບໃໝ່ຂອງທ່ານຈະເຂົ້າທີມນີ້ ແລະ ຫົວໜ້າທີມຈະຊ່ວຍຕິດຕາມນຳ",
    ].filter(Boolean).join("\n");
    await (0, notificationController_1.notify)(people.map(({ employee_id, lead }) => ({
        employee_id,
        type: "crm",
        ref: `crm-team:${team._uuid}`,
        title: lead ? "ທ່ານເປັນຫົວໜ້າທີມຂາຍ 👑" : "ທ່ານຖືກເພີ່ມເຂົ້າທີມຂາຍ 👥",
        body: bodyOf(lead),
        push: true,
    })));
};
/** ທີມທີ່ເຫັນໄດ້: ທີມທີ່ຕົນ ຫຼື ລູກທີມເປັນຫົວໜ້າ + ທີມທີ່ຕົນເປັນສະມາຊິກ (ຜູ້ດູແລລະບົບ, ຜູ້ອຳນວຍການຝ່າຍຂາຍ = ທຸກທີມ) */
const visibleTeams = (viewer) => {
    if ((0, crmController_1.seesAll)(viewer))
        return {};
    const { self, below, joined } = viewer.people;
    return { [sequelize_1.Op.or]: [{ leader_id: { [sequelize_1.Op.in]: [...(self ? [self] : []), ...below] } }, { _uuid: { [sequelize_1.Op.in]: joined } }] };
};
/** GET /crm/people — ຕົນເອງ, ລູກທີມ ແລະ ຫົວໜ້າ 1 ຂັ້ນ (ຍັງເຮັດວຽກ); ແຕ່ລະຊ່ອງໃນເວັບເລືອກຕາມ role */
const getCrmPeople = async (req, res) => {
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        const pick = (0, crmController_1.picksAnyone)(viewer) ? null : (0, crmPeople_1.pickFollowers)(viewer.people);
        // ຫົວໜ້າສາຍງານອາດຢູ່ສາຂາອື່ນ
        const [rows, branchOf] = await Promise.all([
            pick?.size ? (0, tenant_1.acrossBranches)(() => employee_1.default.findAll({
                where: { _uuid: { [sequelize_1.Op.in]: [...pick] }, work_status: crmController_1.WORKING },
                attributes: crmController_1.employeeAttrs,
                include: [{ model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] }],
                order: [["emp_code", "ASC"]],
            })) : [],
            (0, branchView_1.branchNamer)(),
        ]);
        const { heads, team } = viewer.people;
        const roleOf = (id) => (id === viewer.employeeId ? "self" : heads.includes(id) ? "head" : team.includes(id) ? "team" : "other");
        res.status(200).json({
            all: !pick,
            everyone: viewer.people.everyone,
            self: viewer.employeeId,
            data: rows.map((row) => ({ ...(0, crmController_1.personOf)(row), department: row.department ?? null, branch: branchOf(row.branch_id), role: roleOf(Number(row._uuid)) })),
        });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error getting CRM people");
    }
};
exports.getCrmPeople = getCrmPeople;
/** GET /crm/team/fetch?all=1 */
const getTeams = async (req, res) => {
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        const rows = await crm_1.CrmTeam.findAll({
            where: { [sequelize_1.Op.and]: [req.query.all === "1" ? {} : { status: crmTeams_1.TEAM_ACTIVE }, visibleTeams(viewer)] },
            include: [exports.leaderInclude, exports.membersInclude],
            order: [["status", "ASC"], ["name", "ASC"]],
        });
        const stats = viewer.shared ? await teamStats(viewer) : new Map();
        res.status(200).json({ data: rows.map((r) => presentTeam(r, viewer, stats.get(r._uuid))), can_manage: canMakeTeam(viewer) });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error getting CRM teams");
    }
};
exports.getTeams = getTeams;
/** ພະນັກງານທີ່ເລືອກໄດ້: ມີຢູ່ແທ້ + ຍັງເຮັດວຽກ (ຄົນເດີມ `keep` ທີ່ລາອອກແລ້ວ ຢູ່ຕໍ່ໄດ້) */
const workingIds = async (ids, keep, t) => {
    if (!ids.length)
        return [];
    const found = await (0, tenant_1.acrossBranches)(() => employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids } }, attributes: ["_uuid", "work_status"], transaction: t, raw: true }));
    return found.filter((e) => Number(e.work_status) === crmController_1.WORKING || keep.includes(Number(e._uuid))).map((e) => Number(e._uuid));
};
/** body → ຖັນຂອງທີມ + ສະມາຊິກ (ກວດຄ່າ + ໃຜເລືອກໃຜໄດ້) */
const readTeam = async (body, viewer, t, current, currentMembers = []) => {
    const name = (0, crmController_1.text)(body?.name ?? current?.name, 100);
    if (!name)
        throw new crmController_1.CrmError("ກະລຸນາໃສ່ຊື່ທີມ");
    const duplicate = await crm_1.CrmTeam.findOne({
        where: { name, ...(current ? { _uuid: { [sequelize_1.Op.ne]: current._uuid } } : {}) }, attributes: ["_uuid"], transaction: t,
    });
    if (duplicate)
        throw new crmController_1.CrmError("ມີທີມຊື່ນີ້ແລ້ວ");
    const color = body?.color === undefined ? current?.color ?? null : (0, crmController_1.text)(body.color, 20);
    if (color && !COLOR.test(color))
        throw new crmController_1.CrmError("ສີຂອງທີມບໍ່ຖືກຕ້ອງ");
    let leaderId = body?.leader_id === undefined ? current?.leader_id ?? null : Number(body.leader_id) > 0 ? Number(body.leader_id) : null;
    const limited = !(0, crmController_1.picksAnyone)(viewer);
    if (limited && !leaderId)
        throw new crmController_1.CrmError("ກະລຸນາເລືອກຫົວໜ້າທີມ");
    if (leaderId && leaderId !== Number(current?.leader_id)) {
        if (limited && !(0, crmPeople_1.pickOwners)(viewer.people).has(leaderId))
            throw new crmController_1.CrmError("ຫົວໜ້າທີມເລືອກໄດ້ສະເພາະ ຕົນເອງ ຫຼື ລູກທີມ", 403);
        const [ok] = await workingIds([leaderId], [], t);
        if (!ok)
            throw new crmController_1.CrmError("ບໍ່ພົບຫົວໜ້າທີມ ຫຼື ລາອອກແລ້ວ");
        leaderId = ok;
    }
    const status = body?.status === undefined ? current?.status ?? crmTeams_1.TEAM_ACTIVE : Number(body.status);
    if (![crmTeams_1.TEAM_ACTIVE, crmTeams_1.TEAM_CLOSED].includes(status))
        throw new crmController_1.CrmError("ສະຖານະທີມບໍ່ຖືກຕ້ອງ");
    let members = currentMembers;
    if (body?.member_ids !== undefined) {
        const ids = (0, crmController_1.idList)(body.member_ids).filter((id) => id !== leaderId);
        if (ids.length > MAX_MEMBERS)
            throw new crmController_1.CrmError(`ສະມາຊິກໄດ້ບໍ່ເກີນ ${MAX_MEMBERS} ຄົນ`);
        if (limited && ids.some((id) => !viewer.people.below.includes(id) && !currentMembers.includes(id)))
            throw new crmController_1.CrmError("ສະມາຊິກເພີ່ມໄດ້ສະເພາະລູກທີມຂອງຕົນເອງ", 403);
        members = await workingIds(ids, currentMembers, t);
    }
    return {
        fields: { name, note: body?.note === undefined ? current?.note ?? null : (0, crmController_1.text)(body.note, 500), color, leader_id: leaderId, status },
        members: members.filter((id) => id !== leaderId),
    };
};
const memberIdsOf = async (teamId, t) => (await crm_1.CrmTeamMember.findAll({ where: { team_id: teamId }, attributes: ["employee_id"], transaction: t, raw: true })).map((m) => Number(m.employee_id));
const setMembers = async (teamId, ids, t) => {
    const existing = await memberIdsOf(teamId, t);
    const removed = existing.filter((id) => !ids.includes(id));
    const added = ids.filter((id) => !existing.includes(id));
    if (removed.length)
        await crm_1.CrmTeamMember.destroy({ where: { team_id: teamId, employee_id: { [sequelize_1.Op.in]: removed } }, transaction: t });
    if (added.length)
        await crm_1.CrmTeamMember.bulkCreate(added.map((employee_id) => ({ team_id: teamId, employee_id })), { transaction: t });
};
/** POST /crm/team/create */
const createTeam = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        if (!canMakeTeam(viewer)) {
            throw new crmController_1.CrmError(viewer.shared ? "ບັນຊີນີ້ຍັງບໍ່ໄດ້ຜູກກັບພະນັກງານ — ໃຫ້ຜູ້ດູແລລະບົບຜູກໃຫ້ກ່ອນ" : "ສະເພາະຜູ້ທີ່ມີເມນູ CRM", 403);
        }
        const { fields, members } = await readTeam(req.body, viewer, t);
        const row = await crm_1.CrmTeam.create({ ...fields, status: crmTeams_1.TEAM_ACTIVE, createdbyid: viewer.userId, updatedbyid: viewer.userId }, { transaction: t });
        await setMembers(row._uuid, members, t);
        await t.commit();
        await (0, crmController_1.quietly)(() => notifyJoined(row, { leader: null, members: [] }, { leader: fields.leader_id, members }, viewer));
        res.status(201).json({ data: { _uuid: row._uuid } });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error creating CRM team");
    }
};
exports.createTeam = createTeam;
/** ທີມທີ່ຈະແກ້ / ລຶບ (ກວດສິດແລ້ວ) */
const loadTeam = async (req, viewer, t) => {
    const id = Number((0, bansiHelpers_1.decodeId)(req));
    const row = Number.isInteger(id) && id > 0 ? await crm_1.CrmTeam.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
    if (!row)
        throw new crmController_1.CrmError("ບໍ່ພົບທີມ", 404);
    if (!canEditTeam(row, viewer))
        throw new crmController_1.CrmError("ແກ້ໄຂໄດ້ສະເພາະຫົວໜ້າຂອງທີມນີ້ ຫຼື ຜູ້ດູແລລະບົບ", 403);
    return row;
};
/** PUT /crm/team/:id */
const updateTeam = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        const row = await loadTeam(req, viewer, t);
        const before = { leader: row.leader_id ? Number(row.leader_id) : null, members: await memberIdsOf(row._uuid, t) };
        const { fields, members } = await readTeam(req.body, viewer, t, row, before.members);
        await row.update({ ...fields, updatedbyid: viewer.userId, updatedAt: new Date() }, { transaction: t });
        await setMembers(row._uuid, members, t);
        await t.commit();
        await (0, crmController_1.quietly)(() => notifyJoined(row, before, { leader: fields.leader_id, members }, viewer));
        res.status(200).json({ data: { _uuid: row._uuid } });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error updating CRM team");
    }
};
exports.updateTeam = updateTeam;
/** DELETE /crm/team/:id — ທີມທີ່ມີໃບແລ້ວ ລຶບບໍ່ໄດ້ (ປິດແທນ) */
const deleteTeam = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const row = await loadTeam(req, await (0, crmController_1.viewerOf)(req), t);
        const used = await crm_1.default.count({ where: { team_id: row._uuid }, transaction: t });
        if (used)
            throw new crmController_1.CrmError(`ທີມນີ້ມີໃບສະເໜີລາຄາ ${used} ໃບແລ້ວ — ລຶບບໍ່ໄດ້, ໃຫ້ປິດທີມແທນ`);
        await crm_1.CrmTeamMember.destroy({ where: { team_id: row._uuid }, transaction: t });
        await row.destroy({ transaction: t });
        await t.commit();
        res.status(200).json({ message: "ok" });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error deleting CRM team");
    }
};
exports.deleteTeam = deleteTeam;
