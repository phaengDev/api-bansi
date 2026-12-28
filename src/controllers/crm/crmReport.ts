import { Request, Response } from "express";
import { Op, WhereOptions } from "sequelize";
import moment from "moment";
import CrmQuote, { CrmActivity, CrmStage, CrmStageLog } from "../../models/crm";
import Employee from "../../models/employee";
import Users from "../../models/userModel";
import { acrossBranches } from "../../utils/tenant";
import { BUSINESS_OFFSET } from "../bansi/journalHelpers";
import { todayLao } from "../hr/workCalendar";
import {
  OPEN_STATUSES, QUOTE_DRAFT, QUOTE_FOLLOWING, QUOTE_LOST, QUOTE_ON_HOLD, QUOTE_WON, USER_KINDS,
  branchWhere, employeeAttrs, fail, followerInclude, ownerInclude, partnerInclude, personOf, presentQuote, seesAll, teamWhere, viewerOf, visibleWhere,
} from "./crmController";
import { projectInclude, stageInclude, stagesOf } from "./crmProjects";
import { averageStageSeconds } from "./crmStages";
import { teamInclude } from "./crmTeams";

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

type Totals = Record<string, number>;
type Bucket = { count: number; totals: Totals; ids: number[] };
const bucket = (): Bucket => ({ count: 0, totals: {}, ids: [] });
const put = (b: Bucket, r: CrmQuote) => {
  b.count += 1;
  const currency = String(r.currency_id ?? "");
  b.totals[currency] = (b.totals[currency] ?? 0) + (Number(r.total) || 0);
  b.ids.push(Number(r._uuid));
};

/** ເວລາ → ມື້ຕາມເວລາລາວ */
const laoDay = (value: Date | string | null | undefined) => (value ? moment(value).utcOffset(BUSINESS_OFFSET).format(DAY) : null);
const asDay = (value: unknown) => {
  const text = String(value ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && moment(text, DAY, true).isValid() ? text : null;
};
const within = (day: string | null, from: string, to: string) => !!day && day >= from && day <= to;

/** ໄລຍະ + ໄລຍະທຽບ ຈາກ query */
export const periodOf = (query: Request["query"]) => {
  const today = todayLao();
  let start = asDay(query.start) ?? moment(today).subtract(12, "months").format(DAY);
  let end = asDay(query.end) ?? today;
  if (end < start) [start, end] = [end, start];
  const prevStart = asDay(query.prev_start);
  const prevEnd = asDay(query.prev_end);
  if (prevStart && prevEnd && prevStart <= prevEnd) return { start, end, prev_start: prevStart, prev_end: prevEnd };
  const days = moment(end).diff(moment(start), "days") + 1;
  return {
    start, end,
    prev_start: moment(start).subtract(days, "days").format(DAY),
    prev_end: moment(start).subtract(1, "day").format(DAY),
  };
};

/** ມື້ສ້າງໃບ (ມື້ຂອງເອກະສານ; ບໍ່ມີ = ມື້ບັນທຶກ) */
const createdDay = (r: CrmQuote) => asDay(r.quote_date) ?? laoDay(r.createdAt);

type Act = { quote_id: number; kind: string; day: string; author: number };

/** ໃບໃໝ່ / ປິດໄດ້ / ຍົກເລີກ / ອັດຕາປິດໄດ້ / ເວລາຮອດປິດໄດ້ / ຈຳນວນການຕິດຕາມ ໃນໄລຍະ from–to */
const statsOf = (rows: CrmQuote[], acts: Act[], from: string, to: string) => {
  const created = bucket();
  const won = bucket();
  const lost = bucket();
  let wonSeconds = 0;
  for (const r of rows) {
    if (within(createdDay(r), from, to)) put(created, r);
    if (!within(laoDay(r.status_at), from, to)) continue;
    const status = Number(r.status);
    if (status === QUOTE_WON) {
      put(won, r);
      wonSeconds += Math.max(0, moment(r.status_at).diff(moment(r.createdAt), "seconds"));
    } else if (status === QUOTE_LOST) put(lost, r);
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
const trendOf = (rows: CrmQuote[], end: string) => {
  const last = moment(end).startOf("month");
  const slots = new Map(Array.from({ length: TREND_MONTHS }, (_, i) => {
    const month = last.clone().subtract(TREND_MONTHS - 1 - i, "months").format("YYYY-MM");
    return [month, { month, created: bucket(), won: bucket(), lost: bucket() }] as const;
  }));
  for (const r of rows) {
    const made = slots.get(String(createdDay(r)).slice(0, 7));
    if (made) put(made.created, r);
    const status = Number(r.status);
    if (status !== QUOTE_WON && status !== QUOTE_LOST) continue;
    const closed = slots.get(String(laoDay(r.status_at)).slice(0, 7));
    if (closed) put(status === QUOTE_WON ? closed.won : closed.lost, r);
  }
  return [...slots.values()];
};

/**
 * ກວຍການຂາຍຂອງໃບທີ່ສ້າງໃນໄລຍະ (cohort) — ນັບໃບທີ່ໄປຮອດແຕ່ລະຂັ້ນ ຫຼື ໄກກວ່າ.
 * ທຸກໂປຣເຈັກ: ສ້າງ → ສົ່ງແລ້ວ → ມີການຕິດຕາມ → ປິດໄດ້. ເລືອກໂປຣເຈັກ: ຂັ້ນຕອນຂອງໂປຣເຈັກ (ບໍ່ນັບຂັ້ນພັກ / ຍົກເລີກ) ຕາມເສັ້ນທາງຂອງໃບ
 */
const funnelOf = async (cohort: CrmQuote[], stages: CrmStage[]) => {
  const ids = cohort.map((r) => Number(r._uuid));
  if (!stages.length) {
    const contacted = new Set(ids.length
      ? ((await CrmActivity.findAll({ where: { quote_id: { [Op.in]: ids }, kind: { [Op.in]: USER_KINDS } }, attributes: ["quote_id"], raw: true })) as any[]).map((a) => Number(a.quote_id))
      : []);
    const levelOf = (r: CrmQuote) => {
      const status = Number(r.status);
      if (status === QUOTE_WON) return 3;
      const sent = !!r.sent_at || status === QUOTE_FOLLOWING || status === QUOTE_ON_HOLD;
      if (contacted.has(Number(r._uuid))) return sent ? 2 : 1;
      return sent ? 1 : 0;
    };
    const levels = cohort.map((r) => ({ id: Number(r._uuid), level: levelOf(r) }));
    return ["created", "sent", "contacted", "won"].map((key, k) => {
      const reached = levels.filter((x) => x.level >= k).map((x) => x.id);
      return { key, status: [QUOTE_DRAFT, QUOTE_FOLLOWING, QUOTE_FOLLOWING, QUOTE_WON][k], stage: null, count: reached.length, ids: reached };
    });
  }
  const steps = stages.filter((s) => ![QUOTE_LOST, QUOTE_ON_HOLD].includes(Number(s.status)));
  const index = new Map(steps.map((s, i) => [Number(s._uuid), i]));
  const level = new Map(cohort.map((r) => [Number(r._uuid), index.get(Number(r.stage_id)) ?? 0]));
  if (ids.length) {
    const logs = (await CrmStageLog.findAll({ where: { quote_id: { [Op.in]: ids }, stage_id: { [Op.not]: null } }, attributes: ["quote_id", "stage_id"], raw: true })) as any[];
    for (const log of logs) {
      const i = index.get(Number(log.stage_id));
      if (i !== undefined && i > (level.get(Number(log.quote_id)) ?? 0)) level.set(Number(log.quote_id), i);
    }
  }
  return steps.map((stage, k) => {
    const reached = ids.filter((id) => (level.get(id) ?? 0) >= k);
    return { key: `stage-${stage._uuid}`, status: Number(stage.status), stage, count: reached.length, ids: reached };
  });
};

/** ການຕິດຕາມ (ທີ່ຜູ້ໃຊ້ບັນທຶກ) ຂອງໃບເຫຼົ່ານີ້ ໃນຊ່ວງ from–to + ຜູ້ບັນທຶກເປັນພະນັກງານ (ບັນຊີເວັບ → ພະນັກງານທີ່ຜູກໄວ້) */
const activitiesOf = async (ids: number[], from: string, to: string): Promise<Act[]> => {
  if (!ids.length) return [];
  const rows = (await CrmActivity.findAll({
    where: {
      quote_id: { [Op.in]: ids },
      kind: { [Op.in]: USER_KINDS },
      happened_at: { [Op.between]: [moment.utc(from).utcOffset(BUSINESS_OFFSET, true).startOf("day").toDate(), moment.utc(to).utcOffset(BUSINESS_OFFSET, true).endOf("day").toDate()] },
    },
    attributes: ["quote_id", "kind", "happened_at", "user_id", "employee_id"],
    raw: true,
  })) as any[];
  const userIds = [...new Set(rows.filter((a) => !a.employee_id && a.user_id).map((a) => Number(a.user_id)))];
  const users = userIds.length
    ? ((await Users.findAll({ where: { user_uuid: { [Op.in]: userIds } }, attributes: ["user_uuid", "employee_id"], raw: true })) as any[])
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
const heatOf = (acts: Act[], end: string) => {
  const last = moment(end).isoWeekday(1);
  const weeks = Array.from({ length: HEAT_WEEKS }, (_, i) => last.clone().subtract(HEAT_WEEKS - 1 - i, "weeks").format(DAY));
  const slot = new Map(weeks.map((w, i) => [w, i]));
  const people = new Map<number, { counts: number[]; total: number; kinds: Record<string, number> }>();
  for (const a of acts) {
    if (!a.author) continue;
    const i = slot.get(moment(a.day).isoWeekday(1).format(DAY));
    if (i === undefined) continue;
    const row = people.get(a.author) ?? { counts: weeks.map(() => 0), total: 0, kinds: {} };
    row.counts[i] += 1;
    row.total += 1;
    row.kinds[a.kind] = (row.kinds[a.kind] ?? 0) + 1;
    people.set(a.author, row);
  }
  return { weeks, people };
};

export const getCrmSummary = async (req: Request, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const ands: WhereOptions[] = [await visibleWhere(viewer, req.query.scope)];
    const teamFilter = teamWhere(req.query.team_id);
    if (teamFilter) ands.push(teamFilter);
    const branchFilter = branchWhere(req.query.branch_id);
    if (branchFilter) ands.push(branchFilter);
    const projectId = Number(req.query.project_id) || 0;
    if (projectId) ands.push({ project_id: projectId });
    const period = periodOf(req.query);
    const rows = await CrmQuote.findAll({
      where: { [Op.and]: ands },
      attributes: [
        "_uuid", "quote_no", "title", "partner_id", "status", "total", "currency_id", "next_follow_up", "owner_id", "team_id", "project_id", "stage_id", "status_at",
        "quote_date", "valid_until", "sent_at", "last_activity_at", "createdbyid", "createdAt",
      ],
      include: [partnerInclude, ownerInclude, followerInclude, teamInclude, projectInclude, stageInclude, { association: "currency" }],
      order: [["next_follow_up", "ASC"], ["_uuid", "DESC"]],
    });
    const today = todayLao();
    const yearAgo = moment(today).subtract(12, "months").format(DAY);
    const ids = rows.map((r) => Number(r._uuid));
    const heatEnd = period.end < today ? period.end : today;
    const heatStart = moment(heatEnd).isoWeekday(1).subtract(HEAT_WEEKS - 1, "weeks").format(DAY);
    const actFrom = [period.prev_start, heatStart].sort()[0];
    const actTo = [period.end, heatEnd].sort()[1];
    const cohort = rows.filter((r) => within(createdDay(r), period.start, period.end));
    const projectStages = projectId ? await stagesOf(projectId) : [];
    const [acts, funnel, stageSeconds, secondsByStage] = await Promise.all([
      activitiesOf(ids, actFrom, actTo),
      funnelOf(cohort, projectStages),
      averageStageSeconds(ids, moment(yearAgo).toDate()),
      projectId ? averageStageSeconds(ids, moment(yearAgo).toDate(), "stage_id") : ({} as Awaited<ReturnType<typeof averageStageSeconds>>),
    ]);

    // ພາບປັດຈຸບັນ: ຕາມສະຖານະ (+ ids)
    const byStatus: Record<number, Bucket> = {};
    for (const r of rows) put((byStatus[Number(r.status)] ??= bucket()), r);
    const stages = projectStages.map((stage) => {
      const own = bucket();
      for (const r of rows) if (Number(r.stage_id) === Number(stage._uuid)) put(own, r);
      return { stage, count: own.count, totals: own.totals, ids: own.ids, avg_seconds: secondsByStage[String(stage._uuid)]?.avg_seconds ?? null };
    });

    // 12 ເດືອນ (ຄືລຸ້ນເກົ່າ — ຜູ້ຊ່ວຍ AI)
    const year = statsOf(rows, acts, yearAgo, today);
    const now = statsOf(rows, acts, period.start, period.end);
    const prev = statsOf(rows, acts, period.prev_start, period.prev_end);

    // ຕາມຜູ້ຮັບຜິດຊອບ ແລະ ຕາມທີມ (ປິດໄດ້ / ຍົກເລີກ ໃນໄລຍະ, ເປີດຢູ່ = ປັດຈຸບັນ)
    type Leader = { owner: ReturnType<typeof personOf>; open: Bucket; won: Bucket; lost: Bucket; activities: Record<string, number>; activity_total: number };
    const leaders = new Map<number, Leader>();
    const leaderOf = (key: number, person: ReturnType<typeof personOf>) => {
      let row = leaders.get(key);
      if (!row) {
        row = { owner: person, open: bucket(), won: bucket(), lost: bucket(), activities: {}, activity_total: 0 };
        leaders.set(key, row);
      }
      return row;
    };
    const teams = new Map<number, { team: any; open: Bucket; won: Bucket; lost: Bucket }>();
    for (const r of rows) {
      const status = Number(r.status);
      const isOpen = OPEN_STATUSES.includes(status);
      const closedNow = within(laoDay(r.status_at), period.start, period.end);
      const leader = leaderOf(Number(r.owner_id) || 0, personOf((r as any).owner));
      const teamKey = Number(r.team_id) || 0;
      const team = teams.get(teamKey) ?? { team: (r as any).team ?? null, open: bucket(), won: bucket(), lost: bucket() };
      teams.set(teamKey, team);
      for (const row of [leader, team]) {
        if (isOpen) put(row.open, r);
        if (closedNow && status === QUOTE_WON) put(row.won, r);
        if (closedNow && status === QUOTE_LOST) put(row.lost, r);
      }
    }
    // ຄົນທີ່ບັນທຶກການຕິດຕາມໃນໄລຍະ — ຮູບ / ຊື່ ຂອງຄົນທີ່ບໍ່ໄດ້ເປັນຜູ້ຮັບຜິດຊອບໃບໃດ ໂຫຼດຕື່ມ
    const heat = heatOf(acts.filter((a) => within(a.day, heatStart, heatEnd)), heatEnd);
    const authors = [...new Set([...acts.map((a) => a.author), ...heat.people.keys()].filter((id) => id && !leaders.has(id)))];
    const people = authors.length ? await acrossBranches(() => Employee.findAll({ where: { _uuid: { [Op.in]: authors } }, attributes: employeeAttrs })) : [];
    const personById = new Map(people.map((e) => [Number(e._uuid), personOf(e)]));
    const findPerson = (id: number) => leaders.get(id)?.owner ?? personById.get(id) ?? null;
    for (const a of acts) {
      if (!a.author || !within(a.day, period.start, period.end)) continue;
      const leader = leaderOf(a.author, findPerson(a.author));
      leader.activities[a.kind] = (leader.activities[a.kind] ?? 0) + 1;
      leader.activity_total += 1;
    }

    const presented = (r: CrmQuote, extra: Record<string, unknown>) => ({ ...presentQuote(r, viewer), ...extra });
    const daysFrom = (day: string | null) => (day ? moment(today).diff(moment(day), "days") : 0);
    const silent = rows
      .filter((r) => Number(r.status) === QUOTE_FOLLOWING)
      .map((r) => ({ r, touched: laoDay(r.last_activity_at ?? r.sent_at ?? r.status_at ?? r.createdAt) }))
      .map((x) => ({ ...x, days: daysFrom(x.touched) }))
      .filter((x) => x.days >= SILENT_DAYS)
      .sort((a, b) => b.days - a.days)
      .slice(0, LIST_MAX)
      .map((x) => presented(x.r, { silent_days: x.days, last_touch: x.touched }));
    const expiryLimit = moment(today).add(EXPIRY_DAYS, "days").format(DAY);
    const expiring = rows
      .filter((r) => OPEN_STATUSES.includes(Number(r.status)) && r.valid_until && String(r.valid_until) <= expiryLimit)
      .sort((a, b) => String(a.valid_until).localeCompare(String(b.valid_until)))
      .slice(0, LIST_MAX)
      .map((r) => presented(r, { days_left: moment(String(r.valid_until)).diff(moment(today), "days") }));
    const due = rows
      .filter((r) => [QUOTE_FOLLOWING, QUOTE_ON_HOLD].includes(Number(r.status)) && r.next_follow_up && String(r.next_follow_up) <= moment(today).add(7, "days").format(DAY))
      .map((r) => presentQuote(r, viewer));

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
        top: seesAll(viewer),
        shared: viewer.shared,
        leads: viewer.leads,
      },
    });
  } catch (error) {
    fail(res, error, "Error getting CRM summary");
  }
};
