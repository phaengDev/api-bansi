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
exports.getCrmSummary = exports.periodOf = void 0;
const sequelize_1 = require("sequelize");
const moment_1 = __importDefault(require("moment"));
const crm_1 = __importStar(require("../../models/crm"));
const employee_1 = __importDefault(require("../../models/employee"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const tenant_1 = require("../../utils/tenant");
const journalHelpers_1 = require("../bansi/journalHelpers");
const workCalendar_1 = require("../hr/workCalendar");
const crmController_1 = require("./crmController");
const crmProjects_1 = require("./crmProjects");
const crmStages_1 = require("./crmStages");
const crmTeams_1 = require("./crmTeams");
/**
 * GET /crm/summary?scope=mine|all&team_id=&project_id=&start=&end=&prev_start=&prev_end= — ລາຍງານການຂາຍ (ແທັບ ລາຍງານການຂາຍ ຂອງໜ້າຕ່າງ ໃບສະເໜີລາຄາ).
 * ໄລຍະ (start–end, YYYY-MM-DD) ບໍ່ສົ່ງ = 12 ເດືອນຮອດມື້ນີ້ (ຄືລຸ້ນເກົ່າ — ຜູ້ຊ່ວຍ AI ເອີ້ນແບບນີ້); ໄລຍະທຽບບໍ່ສົ່ງ = ຍາວເທົ່າກັນ ຕິດກັນກ່ອນໜ້າ.
 * - ພາບປັດຈຸບັນ (ບໍ່ຂຶ້ນກັບໄລຍະ): by_status / stages, due (ນັດ 7 ມື້), silent (ກຳລັງຕິດຕາມ ແຕ່ງຽບ ≥ 14 ມື້), expiring (ໃບໝົດອາຍຸພາຍໃນ 7 ມື້)
 * - ໃນໄລຍະ: kpi.now / kpi.prev (ໃບໃໝ່ ຕາມ quote_date, ປິດໄດ້ / ຍົກເລີກ ຕາມ status_at, ການຕິດຕາມ), funnel (ໃບທີ່ສ້າງໃນໄລຍະ ໄປຮອດຂັ້ນໃດ),
 *   leaders (ຕາມຜູ້ຮັບຜິດຊອບ + ຜູ້ບັນທຶກການຕິດຕາມ), teams, owners
 * - trend = 12 ເດືອນ ຮອດເດືອນທ້າຍໄລຍະ; heat = ການຕິດຕາມຕໍ່ອາທິດ 12 ອາທິດ ຮອດອາທິດທ້າຍໄລຍະ
 * ທຸກກຸ່ມມີ ids (_uuid ຂອງໃບ) — ເວັບກົດຕົວເລກ / ແທ່ງ ແລ້ວສະແດງລາຍຊື່ໃບຈາກລາຍການທີ່ໂຫຼດໄວ້ແລ້ວ (ຕົວເລກ ແລະ ລາຍຊື່ ກົງກັນສະເໝີ).
 * won_12m / lost_12m / win_rate / won_totals_12m / avg_won_seconds = 12 ເດືອນສະເໝີ (ຜູ້ຊ່ວຍ AI ອ່ານ)
 */
const DAY = "YYYY-MM-DD";
/** ກຳລັງຕິດຕາມ ແຕ່ບໍ່ມີການເຄື່ອນໄຫວ ຈັກມື້ = ໃບງຽບ */
const SILENT_DAYS = 14;
/** ໃບທີ່ຈະໝົດອາຍຸພາຍໃນຈັກມື້ */
const EXPIRY_DAYS = 7;
const TREND_MONTHS = 12;
const HEAT_WEEKS = 12;
/** ລາຍຊື່ຍາວສຸດຂອງ silent / expiring */
const LIST_MAX = 40;
const bucket = () => ({ count: 0, totals: {}, ids: [] });
const put = (b, r) => {
    b.count += 1;
    const currency = String(r.currency_id ?? "");
    b.totals[currency] = (b.totals[currency] ?? 0) + (Number(r.total) || 0);
    b.ids.push(Number(r._uuid));
};
/** ເວລາ → ມື້ຕາມເວລາລາວ */
const laoDay = (value) => (value ? (0, moment_1.default)(value).utcOffset(journalHelpers_1.BUSINESS_OFFSET).format(DAY) : null);
const asDay = (value) => {
    const text = String(value ?? "");
    return /^\d{4}-\d{2}-\d{2}$/.test(text) && (0, moment_1.default)(text, DAY, true).isValid() ? text : null;
};
const within = (day, from, to) => !!day && day >= from && day <= to;
/** ໄລຍະ + ໄລຍະທຽບ ຈາກ query */
const periodOf = (query) => {
    const today = (0, workCalendar_1.todayLao)();
    let start = asDay(query.start) ?? (0, moment_1.default)(today).subtract(12, "months").format(DAY);
    let end = asDay(query.end) ?? today;
    if (end < start)
        [start, end] = [end, start];
    const prevStart = asDay(query.prev_start);
    const prevEnd = asDay(query.prev_end);
    if (prevStart && prevEnd && prevStart <= prevEnd)
        return { start, end, prev_start: prevStart, prev_end: prevEnd };
    const days = (0, moment_1.default)(end).diff((0, moment_1.default)(start), "days") + 1;
    return {
        start, end,
        prev_start: (0, moment_1.default)(start).subtract(days, "days").format(DAY),
        prev_end: (0, moment_1.default)(start).subtract(1, "day").format(DAY),
    };
};
exports.periodOf = periodOf;
/** ມື້ສ້າງໃບ (ມື້ຂອງເອກະສານ; ບໍ່ມີ = ມື້ບັນທຶກ) */
const createdDay = (r) => asDay(r.quote_date) ?? laoDay(r.createdAt);
/** ໃບໃໝ່ / ປິດໄດ້ / ຍົກເລີກ / ອັດຕາປິດໄດ້ / ເວລາຮອດປິດໄດ້ / ຈຳນວນການຕິດຕາມ ໃນໄລຍະ from–to */
const statsOf = (rows, acts, from, to) => {
    const created = bucket();
    const won = bucket();
    const lost = bucket();
    let wonSeconds = 0;
    for (const r of rows) {
        if (within(createdDay(r), from, to))
            put(created, r);
        if (!within(laoDay(r.status_at), from, to))
            continue;
        const status = Number(r.status);
        if (status === crmController_1.QUOTE_WON) {
            put(won, r);
            wonSeconds += Math.max(0, (0, moment_1.default)(r.status_at).diff((0, moment_1.default)(r.createdAt), "seconds"));
        }
        else if (status === crmController_1.QUOTE_LOST)
            put(lost, r);
    }
    const decided = won.count + lost.count;
    return {
        created, won, lost,
        win_rate: decided ? Math.round((won.count * 100) / decided) : null,
        avg_won_seconds: won.count ? Math.round(wonSeconds / won.count) : null,
        activities: acts.filter((a) => within(a.day, from, to)).length,
    };
};
/** 12 ເດືອນ ຮອດເດືອນຂອງ end: ໃບໃໝ່ / ປິດໄດ້ / ຍົກເລີກ ຕໍ່ເດືອນ */
const trendOf = (rows, end) => {
    const last = (0, moment_1.default)(end).startOf("month");
    const slots = new Map(Array.from({ length: TREND_MONTHS }, (_, i) => {
        const month = last.clone().subtract(TREND_MONTHS - 1 - i, "months").format("YYYY-MM");
        return [month, { month, created: bucket(), won: bucket(), lost: bucket() }];
    }));
    for (const r of rows) {
        const made = slots.get(String(createdDay(r)).slice(0, 7));
        if (made)
            put(made.created, r);
        const status = Number(r.status);
        if (status !== crmController_1.QUOTE_WON && status !== crmController_1.QUOTE_LOST)
            continue;
        const closed = slots.get(String(laoDay(r.status_at)).slice(0, 7));
        if (closed)
            put(status === crmController_1.QUOTE_WON ? closed.won : closed.lost, r);
    }
    return [...slots.values()];
};
/**
 * ກວຍການຂາຍຂອງໃບທີ່ສ້າງໃນໄລຍະ (cohort) — ນັບໃບທີ່ໄປຮອດແຕ່ລະຂັ້ນ ຫຼື ໄກກວ່າ.
 * ທຸກໂປຣເຈັກ: ສ້າງ → ສົ່ງແລ້ວ → ມີການຕິດຕາມ → ປິດໄດ້. ເລືອກໂປຣເຈັກ: ຂັ້ນຕອນຂອງໂປຣເຈັກ (ບໍ່ນັບຂັ້ນພັກ / ຍົກເລີກ) ຕາມເສັ້ນທາງຂອງໃບ
 */
const funnelOf = async (cohort, stages) => {
    const ids = cohort.map((r) => Number(r._uuid));
    if (!stages.length) {
        const contacted = new Set(ids.length
            ? (await crm_1.CrmActivity.findAll({ where: { quote_id: { [sequelize_1.Op.in]: ids }, kind: { [sequelize_1.Op.in]: crmController_1.USER_KINDS } }, attributes: ["quote_id"], raw: true })).map((a) => Number(a.quote_id))
            : []);
        const levelOf = (r) => {
            const status = Number(r.status);
            if (status === crmController_1.QUOTE_WON)
                return 3;
            const sent = !!r.sent_at || status === crmController_1.QUOTE_FOLLOWING || status === crmController_1.QUOTE_ON_HOLD;
            if (contacted.has(Number(r._uuid)))
                return sent ? 2 : 1;
            return sent ? 1 : 0;
        };
        const levels = cohort.map((r) => ({ id: Number(r._uuid), level: levelOf(r) }));
        return ["created", "sent", "contacted", "won"].map((key, k) => {
            const reached = levels.filter((x) => x.level >= k).map((x) => x.id);
            return { key, status: [crmController_1.QUOTE_DRAFT, crmController_1.QUOTE_FOLLOWING, crmController_1.QUOTE_FOLLOWING, crmController_1.QUOTE_WON][k], stage: null, count: reached.length, ids: reached };
        });
    }
    const steps = stages.filter((s) => ![crmController_1.QUOTE_LOST, crmController_1.QUOTE_ON_HOLD].includes(Number(s.status)));
    const index = new Map(steps.map((s, i) => [Number(s._uuid), i]));
    const level = new Map(cohort.map((r) => [Number(r._uuid), index.get(Number(r.stage_id)) ?? 0]));
    if (ids.length) {
        const logs = (await crm_1.CrmStageLog.findAll({ where: { quote_id: { [sequelize_1.Op.in]: ids }, stage_id: { [sequelize_1.Op.not]: null } }, attributes: ["quote_id", "stage_id"], raw: true }));
        for (const log of logs) {
            const i = index.get(Number(log.stage_id));
            if (i !== undefined && i > (level.get(Number(log.quote_id)) ?? 0))
                level.set(Number(log.quote_id), i);
        }
    }
    return steps.map((stage, k) => {
        const reached = ids.filter((id) => (level.get(id) ?? 0) >= k);
        return { key: `stage-${stage._uuid}`, status: Number(stage.status), stage, count: reached.length, ids: reached };
    });
};
/** ການຕິດຕາມ (ທີ່ຜູ້ໃຊ້ບັນທຶກ) ຂອງໃບເຫຼົ່ານີ້ ໃນຊ່ວງ from–to + ຜູ້ບັນທຶກເປັນພະນັກງານ (ບັນຊີເວັບ → ພະນັກງານທີ່ຜູກໄວ້) */
const activitiesOf = async (ids, from, to) => {
    if (!ids.length)
        return [];
    const rows = (await crm_1.CrmActivity.findAll({
        where: {
            quote_id: { [sequelize_1.Op.in]: ids },
            kind: { [sequelize_1.Op.in]: crmController_1.USER_KINDS },
            happened_at: { [sequelize_1.Op.between]: [moment_1.default.utc(from).utcOffset(journalHelpers_1.BUSINESS_OFFSET, true).startOf("day").toDate(), moment_1.default.utc(to).utcOffset(journalHelpers_1.BUSINESS_OFFSET, true).endOf("day").toDate()] },
        },
        attributes: ["quote_id", "kind", "happened_at", "user_id", "employee_id"],
        raw: true,
    }));
    const userIds = [...new Set(rows.filter((a) => !a.employee_id && a.user_id).map((a) => Number(a.user_id)))];
    const users = userIds.length
        ? (await userModel_1.default.findAll({ where: { user_uuid: { [sequelize_1.Op.in]: userIds } }, attributes: ["user_uuid", "employee_id"], raw: true }))
        : [];
    const employeeOf = new Map(users.map((u) => [Number(u.user_uuid), Number(u.employee_id) || 0]));
    return rows.map((a) => ({
        quote_id: Number(a.quote_id),
        kind: String(a.kind),
        day: laoDay(a.happened_at) ?? "",
        author: Number(a.employee_id) || employeeOf.get(Number(a.user_id)) || 0,
    }));
};
/** ການຕິດຕາມຕໍ່ອາທິດ (ຈັນ–ອາທິດ) ຂອງແຕ່ລະຄົນ — 12 ອາທິດ ຮອດອາທິດຂອງ end */
const heatOf = (acts, end) => {
    const last = (0, moment_1.default)(end).isoWeekday(1);
    const weeks = Array.from({ length: HEAT_WEEKS }, (_, i) => last.clone().subtract(HEAT_WEEKS - 1 - i, "weeks").format(DAY));
    const slot = new Map(weeks.map((w, i) => [w, i]));
    const people = new Map();
    for (const a of acts) {
        if (!a.author)
            continue;
        const i = slot.get((0, moment_1.default)(a.day).isoWeekday(1).format(DAY));
        if (i === undefined)
            continue;
        const row = people.get(a.author) ?? { counts: weeks.map(() => 0), total: 0, kinds: {} };
        row.counts[i] += 1;
        row.total += 1;
        row.kinds[a.kind] = (row.kinds[a.kind] ?? 0) + 1;
        people.set(a.author, row);
    }
    return { weeks, people };
};
const getCrmSummary = async (req, res) => {
    var _a;
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        const ands = [await (0, crmController_1.visibleWhere)(viewer, req.query.scope)];
        const teamFilter = (0, crmController_1.teamWhere)(req.query.team_id);
        if (teamFilter)
            ands.push(teamFilter);
        const branchFilter = (0, crmController_1.branchWhere)(req.query.branch_id);
        if (branchFilter)
            ands.push(branchFilter);
        const projectId = Number(req.query.project_id) || 0;
        if (projectId)
            ands.push({ project_id: projectId });
        const period = (0, exports.periodOf)(req.query);
        const rows = await crm_1.default.findAll({
            where: { [sequelize_1.Op.and]: ands },
            attributes: [
                "_uuid", "quote_no", "title", "partner_id", "status", "total", "currency_id", "next_follow_up", "owner_id", "team_id", "project_id", "stage_id", "status_at",
                "quote_date", "valid_until", "sent_at", "last_activity_at", "createdbyid", "createdAt",
            ],
            include: [crmController_1.partnerInclude, crmController_1.ownerInclude, crmController_1.followerInclude, crmTeams_1.teamInclude, crmProjects_1.projectInclude, crmProjects_1.stageInclude, { association: "currency" }],
            order: [["next_follow_up", "ASC"], ["_uuid", "DESC"]],
        });
        const today = (0, workCalendar_1.todayLao)();
        const yearAgo = (0, moment_1.default)(today).subtract(12, "months").format(DAY);
        const ids = rows.map((r) => Number(r._uuid));
        const heatEnd = period.end < today ? period.end : today;
        const heatStart = (0, moment_1.default)(heatEnd).isoWeekday(1).subtract(HEAT_WEEKS - 1, "weeks").format(DAY);
        const actFrom = [period.prev_start, heatStart].sort()[0];
        const actTo = [period.end, heatEnd].sort()[1];
        const cohort = rows.filter((r) => within(createdDay(r), period.start, period.end));
        const projectStages = projectId ? await (0, crmProjects_1.stagesOf)(projectId) : [];
        const [acts, funnel, stageSeconds, secondsByStage] = await Promise.all([
            activitiesOf(ids, actFrom, actTo),
            funnelOf(cohort, projectStages),
            (0, crmStages_1.averageStageSeconds)(ids, (0, moment_1.default)(yearAgo).toDate()),
            projectId ? (0, crmStages_1.averageStageSeconds)(ids, (0, moment_1.default)(yearAgo).toDate(), "stage_id") : {},
        ]);
        // ພາບປັດຈຸບັນ: ຕາມສະຖານະ (+ ids)
        const byStatus = {};
        for (const r of rows)
            put((byStatus[_a = Number(r.status)] ?? (byStatus[_a] = bucket())), r);
        const stages = projectStages.map((stage) => {
            const own = bucket();
            for (const r of rows)
                if (Number(r.stage_id) === Number(stage._uuid))
                    put(own, r);
            return { stage, count: own.count, totals: own.totals, ids: own.ids, avg_seconds: secondsByStage[String(stage._uuid)]?.avg_seconds ?? null };
        });
        // 12 ເດືອນ (ຄືລຸ້ນເກົ່າ — ຜູ້ຊ່ວຍ AI)
        const year = statsOf(rows, acts, yearAgo, today);
        const now = statsOf(rows, acts, period.start, period.end);
        const prev = statsOf(rows, acts, period.prev_start, period.prev_end);
        const leaders = new Map();
        const leaderOf = (key, person) => {
            let row = leaders.get(key);
            if (!row) {
                row = { owner: person, open: bucket(), won: bucket(), lost: bucket(), activities: {}, activity_total: 0 };
                leaders.set(key, row);
            }
            return row;
        };
        const teams = new Map();
        for (const r of rows) {
            const status = Number(r.status);
            const isOpen = crmController_1.OPEN_STATUSES.includes(status);
            const closedNow = within(laoDay(r.status_at), period.start, period.end);
            const leader = leaderOf(Number(r.owner_id) || 0, (0, crmController_1.personOf)(r.owner));
            const teamKey = Number(r.team_id) || 0;
            const team = teams.get(teamKey) ?? { team: r.team ?? null, open: bucket(), won: bucket(), lost: bucket() };
            teams.set(teamKey, team);
            for (const row of [leader, team]) {
                if (isOpen)
                    put(row.open, r);
                if (closedNow && status === crmController_1.QUOTE_WON)
                    put(row.won, r);
                if (closedNow && status === crmController_1.QUOTE_LOST)
                    put(row.lost, r);
            }
        }
        // ຄົນທີ່ບັນທຶກການຕິດຕາມໃນໄລຍະ — ຮູບ / ຊື່ ຂອງຄົນທີ່ບໍ່ໄດ້ເປັນຜູ້ຮັບຜິດຊອບໃບໃດ ໂຫຼດຕື່ມ
        const heat = heatOf(acts.filter((a) => within(a.day, heatStart, heatEnd)), heatEnd);
        const authors = [...new Set([...acts.map((a) => a.author), ...heat.people.keys()].filter((id) => id && !leaders.has(id)))];
        const people = authors.length ? await (0, tenant_1.acrossBranches)(() => employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: authors } }, attributes: crmController_1.employeeAttrs })) : [];
        const personById = new Map(people.map((e) => [Number(e._uuid), (0, crmController_1.personOf)(e)]));
        const findPerson = (id) => leaders.get(id)?.owner ?? personById.get(id) ?? null;
        for (const a of acts) {
            if (!a.author || !within(a.day, period.start, period.end))
                continue;
            const leader = leaderOf(a.author, findPerson(a.author));
            leader.activities[a.kind] = (leader.activities[a.kind] ?? 0) + 1;
            leader.activity_total += 1;
        }
        const presented = (r, extra) => ({ ...(0, crmController_1.presentQuote)(r, viewer), ...extra });
        const daysFrom = (day) => (day ? (0, moment_1.default)(today).diff((0, moment_1.default)(day), "days") : 0);
        const silent = rows
            .filter((r) => Number(r.status) === crmController_1.QUOTE_FOLLOWING)
            .map((r) => ({ r, touched: laoDay(r.last_activity_at ?? r.sent_at ?? r.status_at ?? r.createdAt) }))
            .map((x) => ({ ...x, days: daysFrom(x.touched) }))
            .filter((x) => x.days >= SILENT_DAYS)
            .sort((a, b) => b.days - a.days)
            .slice(0, LIST_MAX)
            .map((x) => presented(x.r, { silent_days: x.days, last_touch: x.touched }));
        const expiryLimit = (0, moment_1.default)(today).add(EXPIRY_DAYS, "days").format(DAY);
        const expiring = rows
            .filter((r) => crmController_1.OPEN_STATUSES.includes(Number(r.status)) && r.valid_until && String(r.valid_until) <= expiryLimit)
            .sort((a, b) => String(a.valid_until).localeCompare(String(b.valid_until)))
            .slice(0, LIST_MAX)
            .map((r) => presented(r, { days_left: (0, moment_1.default)(String(r.valid_until)).diff((0, moment_1.default)(today), "days") }));
        const due = rows
            .filter((r) => [crmController_1.QUOTE_FOLLOWING, crmController_1.QUOTE_ON_HOLD].includes(Number(r.status)) && r.next_follow_up && String(r.next_follow_up) <= (0, moment_1.default)(today).add(7, "days").format(DAY))
            .map((r) => (0, crmController_1.presentQuote)(r, viewer));
        const leaderRows = [...leaders.values()];
        res.status(200).json({
            data: {
                period,
                by_status: byStatus,
                ...(projectId ? { stages } : {}),
                kpi: { now, prev },
                trend: trendOf(rows, period.end),
                funnel,
                leaders: leaderRows.sort((a, b) => b.won.count - a.won.count || b.activity_total - a.activity_total || b.open.count - a.open.count),
                teams: [...teams.values()]
                    .sort((a, b) => (a.team ? 0 : 1) - (b.team ? 0 : 1) || b.open.count + b.won.count - (a.open.count + a.won.count))
                    .map((x) => ({ team: x.team, open: x.open.count, open_totals: x.open.totals, open_ids: x.open.ids, won: x.won.count, won_ids: x.won.ids, lost: x.lost.count, lost_ids: x.lost.ids })),
                owners: leaderRows
                    .filter((x) => x.open.count + x.won.count + x.lost.count > 0)
                    .map((x) => ({ owner: x.owner, open: x.open.count, won: x.won.count, lost: x.lost.count })),
                heat: { weeks: heat.weeks, rows: [...heat.people].map(([id, row]) => ({ person: findPerson(id), ...row })).sort((a, b) => b.total - a.total) },
                due,
                silent,
                expiring,
                stage_seconds: stageSeconds,
                // 12 ເດືອນ — ຜູ້ຊ່ວຍ AI ແລະ ເວັບລຸ້ນເກົ່າ
                win_rate: year.win_rate,
                won_12m: year.won.count,
                won_totals_12m: year.won.totals,
                lost_12m: year.lost.count,
                avg_won_seconds: year.avg_won_seconds,
                top: (0, crmController_1.seesAll)(viewer),
                shared: viewer.shared,
                leads: viewer.leads,
            },
        });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error getting CRM summary");
    }
};
exports.getCrmSummary = getCrmSummary;
