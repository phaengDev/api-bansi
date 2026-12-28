"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.dataScoreOf = exports.metricsFor = exports.periodOf = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const overtime_1 = __importDefault(require("../../models/overtime"));
const attendanceRequest_1 = __importDefault(require("../../models/attendanceRequest"));
const task_1 = __importDefault(require("../../models/task"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const workPlanModel_1 = require("../../models/workPlanModel");
const taskParts_1 = require("../../models/taskParts");
const appraisal_1 = require("../../models/appraisal");
const tenant_1 = require("../../utils/tenant");
const payCycle_1 = require("./payCycle");
const payrollRules_1 = require("./payrollRules");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
const appraisalChat_1 = require("./appraisalChat");
const MAX_TASK_ROWS = 25;
const MAX_PLAN_ROWS = 15;
const MAX_COMMENTS = 12;
const round1 = (n) => Math.round(n * 10) / 10;
const dateOf = (value) => (value ? (0, moment_1.default)(value).utcOffset(7 * 60).format("YYYY-MM-DD") : null);
const clip = (text, max) => {
    const s = String(text ?? "").replace(/\s+/g, " ").trim();
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
/** ຊ່ວງທີ່ຄິດ: ວັນເລີ່ມຂອງຮອບ → ວັນສິ້ນສຸດ ຫຼື ມື້ນີ້ (ອັນໃດກ່ອນ) */
const periodOf = (round) => {
    const start = String(round.start_date);
    const end = String(round.end_date);
    const today = (0, workCalendar_1.todayLao)();
    const until = end < today ? end : today < start ? start : today;
    return { start, end, until, days: (0, moment_1.default)(until).diff((0, moment_1.default)(start), "days") + 1 };
};
exports.periodOf = periodOf;
const emptyTasks = () => ({
    assigned: 0, done: 0, done_on_time: 0, done_late: 0, overdue_open: 0, open_not_due: 0, as_lead: 0, important_or_urgent: 0,
    avg_open_progress: null, comments: 0, items_done: 0, list: [], recent_comments: [],
});
const emptyPlans = () => ({
    planned: 0, due: 0, done: 0, done_on_time: 0, overdue_open: 0, avg_progress: null, progress_updates: 0, list: [],
});
/** ການເຂົ້າວຽກ (ຄືໜ້າການເຂົ້າວຽກປະຈຳເດືອນ ແຕ່ຊ່ວງຂອງຮອບ) + OT + ຄຳຂໍແກ້ການສະແກນ */
const attendanceOf = async (employees, start, until) => {
    const ids = employees.map((e) => e._uuid);
    const result = new Map();
    if (!ids.length)
        return result;
    const dates = (0, payCycle_1.datesBetween)(start, until);
    const [sched, settings, rows, overtime, corrections] = await Promise.all([
        (0, workSchedule_1.loadSchedule)(start, until, ids),
        (0, payrollRules_1.loadPayrollSettings)(),
        (0, workCalendar_1.attendanceByEmployee)(ids, start, until),
        overtime_1.default.findAll({ where: { employee_id: { [sequelize_1.Op.in]: ids }, work_date: { [sequelize_1.Op.between]: [start, until] } }, attributes: ["employee_id", "hours"], raw: true }),
        attendanceRequest_1.default.findAll({ where: { employee_id: { [sequelize_1.Op.in]: ids }, work_date: { [sequelize_1.Op.between]: [start, until] } }, attributes: ["employee_id"], raw: true }),
    ]);
    const today = (0, workCalendar_1.todayLao)();
    const otHours = new Map();
    for (const o of overtime)
        otHours.set(Number(o.employee_id), (otHours.get(Number(o.employee_id)) ?? 0) + (Number(o.hours) || 0));
    const requests = new Map();
    for (const r of corrections)
        requests.set(Number(r.employee_id), (requests.get(Number(r.employee_id)) ?? 0) + 1);
    for (const e of employees) {
        const { stats } = (0, workSchedule_1.monthStatsOf)(e, rows.get(e._uuid) ?? new Map(), dates, sched, today, settings.late_grace_minutes);
        if (!stats.employed_days) {
            result.set(e._uuid, null);
            continue;
        }
        result.set(e._uuid, {
            exempt: (0, workCalendar_1.noScanOf)(e),
            workdays: stats.employed_days,
            present_days: stats.present_days,
            late_days: stats.late_days,
            late_minutes: stats.late_minutes,
            early_minutes: stats.early_minutes,
            absent_days: stats.absent_days,
            leave_days: stats.leave_days,
            unpaid_days: stats.unpaid_days,
            offday_work_days: stats.offday_work_days,
            ot_hours: round1(otHours.get(e._uuid) ?? 0),
            missed_scan_requests: requests.get(e._uuid) ?? 0,
        });
    }
    return result;
};
/** ວຽກທີ່ມອບໝາຍໃນຊ່ວງ: ກຳນົດສົ່ງ / ສຳເລັດ ຢູ່ໃນຊ່ວງ, ຫຼື ຍັງເປີດຢູ່ (ບໍ່ມີກຳນົດ) ແລະ ມອບໝາຍກ່ອນສິ້ນຊ່ວງ */
const tasksOf = async (ids, start, until) => {
    const result = new Map(ids.map((id) => [id, emptyTasks()]));
    if (!ids.length)
        return result;
    const endOfUntil = (0, moment_1.default)(until).endOf("day").toDate();
    const startOfStart = (0, moment_1.default)(start).startOf("day").toDate();
    const [tasks, users] = await Promise.all([
        task_1.default.findAll({
            where: {
                createdAt: { [sequelize_1.Op.lte]: endOfUntil },
                [sequelize_1.Op.or]: [
                    { due_date: { [sequelize_1.Op.between]: [start, until] } },
                    { done_at: { [sequelize_1.Op.between]: [startOfStart, endOfUntil] } },
                    { due_date: null, done_at: null, archived: 0 },
                    { due_date: { [sequelize_1.Op.lt]: start }, done_at: null, archived: 0 },
                ],
            },
            attributes: ["_uuid", "title", "status", "priority", "due_date", "done_at", "archived", "important", "urgent"],
            include: [{ model: taskParts_1.TaskAssignee, as: "assignees", where: { employee_id: { [sequelize_1.Op.in]: ids } }, required: true, attributes: ["employee_id", "status", "progress", "is_lead", "updatedAt"] }],
        }),
        userModel_1.default.findAll({ where: { employee_id: { [sequelize_1.Op.in]: ids } }, attributes: ["user_uuid", "employee_id"], raw: true }),
    ]);
    const ownerOfUser = new Map(users.map((u) => [Number(u.user_uuid), Number(u.employee_id)]));
    const progressSum = new Map();
    for (const task of tasks) {
        for (const a of task.assignees ?? []) {
            const m = result.get(Number(a.employee_id));
            if (!m)
                continue;
            const done = Number(a.status) === 3 || Number(task.status) === 3;
            if (!done && Number(task.archived) === 1)
                continue;
            const doneOn = done ? dateOf(task.done_at ?? a.updatedAt) : null;
            const due = task.due_date ? String(task.due_date) : null;
            let outcome;
            if (done)
                outcome = due && doneOn && doneOn > due ? "done_late" : "done_on_time";
            else
                outcome = due && due < until ? "overdue" : "open";
            m.assigned++;
            if (done)
                m.done++;
            if (outcome === "done_on_time")
                m.done_on_time++;
            if (outcome === "done_late")
                m.done_late++;
            if (outcome === "overdue")
                m.overdue_open++;
            if (outcome === "open")
                m.open_not_due++;
            if (Number(a.is_lead) === 1)
                m.as_lead++;
            if (Number(task.important) === 1 || Number(task.urgent) === 1 || Number(task.priority) > 1)
                m.important_or_urgent++;
            if (!done) {
                const p = progressSum.get(Number(a.employee_id)) ?? { sum: 0, n: 0 };
                p.sum += Number(a.progress) || 0;
                p.n++;
                progressSum.set(Number(a.employee_id), p);
            }
            m.list.push({
                title: clip(task.title, 120), priority: Number(task.priority) || 1, due_date: due, done_on: doneOn,
                result: outcome, progress: done ? 100 : Number(a.progress) || 0, lead: Number(a.is_lead) === 1,
            });
        }
    }
    for (const [id, p] of progressSum)
        result.get(id).avg_open_progress = p.n ? Math.round(p.sum / p.n) : null;
    // ວຽກທີ່ມີບັນຫາກ່ອນ (ເກີນກຳນົດ / ສົ່ງຊ້າ), ແລ້ວກຳນົດສົ່ງໃໝ່ສຸດ
    const rank = { overdue: 0, done_late: 1, open: 2, done_on_time: 3 };
    for (const m of result.values()) {
        m.list.sort((a, b) => rank[a.result] - rank[b.result] || String(b.due_date ?? "").localeCompare(String(a.due_date ?? "")));
        m.list = m.list.slice(0, MAX_TASK_ROWS);
    }
    // ຄອມເມັນທີ່ຂຽນເອງ (app = employee_id, ເວັບ = ບັນຊີທີ່ຜູກ) ແລະ ລາຍການຍ່ອຍທີ່ໝາຍສຳເລັດ
    const userIds = [...ownerOfUser.keys()];
    const [comments, items] = await Promise.all([
        taskParts_1.TaskComment.findAll({
            where: {
                createdAt: { [sequelize_1.Op.between]: [startOfStart, endOfUntil] },
                [sequelize_1.Op.or]: [{ employee_id: { [sequelize_1.Op.in]: ids } }, ...(userIds.length ? [{ user_id: { [sequelize_1.Op.in]: userIds } }] : [])],
            },
            attributes: ["employee_id", "user_id", "body", "createdAt"],
            order: [["createdAt", "DESC"]],
            raw: true,
        }),
        taskParts_1.TaskItem.findAll({
            where: { done: 1, done_by: { [sequelize_1.Op.in]: ids }, done_at: { [sequelize_1.Op.between]: [startOfStart, endOfUntil] } },
            attributes: ["done_by"],
            raw: true,
        }),
    ]);
    for (const c of comments) {
        const owner = Number(c.employee_id) || ownerOfUser.get(Number(c.user_id));
        const m = owner ? result.get(owner) : undefined;
        if (!m)
            continue;
        m.comments++;
        if (m.recent_comments.length < MAX_COMMENTS)
            m.recent_comments.push(clip(c.body, 240));
    }
    for (const item of items) {
        const m = result.get(Number(item.done_by));
        if (m)
            m.items_done++;
    }
    return result;
};
/** ແຜນວຽກຂອງຕົນເອງ (app) ທີ່ຊ້ອນກັບຊ່ວງ */
const plansOf = async (ids, start, until) => {
    const result = new Map(ids.map((id) => [id, emptyPlans()]));
    if (!ids.length)
        return result;
    const rows = await workPlanModel_1.WorkPlan.findAll({
        where: { employee_id: { [sequelize_1.Op.in]: ids }, status: 1, start_date: { [sequelize_1.Op.lte]: until }, end_date: { [sequelize_1.Op.gte]: start } },
        attributes: ["employee_id", "title", "end_date", "done", "done_at", "progress", "progress_log"],
        order: [["end_date", "DESC"]],
        raw: true,
    });
    const progress = new Map();
    for (const plan of rows) {
        const m = result.get(Number(plan.employee_id));
        if (!m)
            continue;
        const done = Number(plan.done) === 1;
        const end = String(plan.end_date);
        m.planned++;
        if (end <= until)
            m.due++;
        if (done) {
            m.done++;
            const doneOn = dateOf(plan.done_at);
            if (!doneOn || doneOn <= end)
                m.done_on_time++;
        }
        else if (end < until)
            m.overdue_open++;
        const p = progress.get(Number(plan.employee_id)) ?? { sum: 0, n: 0 };
        p.sum += done ? 100 : Number(plan.progress) || 0;
        p.n++;
        progress.set(Number(plan.employee_id), p);
        try {
            const log = plan.progress_log ? JSON.parse(plan.progress_log) : [];
            if (Array.isArray(log))
                m.progress_updates += log.length;
        }
        catch {
            // ປະຫວັດເສຍ — ບໍ່ນັບ
        }
        if (m.list.length < MAX_PLAN_ROWS)
            m.list.push({ title: clip(plan.title, 100), end_date: end, done, progress: done ? 100 : Number(plan.progress) || 0 });
    }
    for (const [id, p] of progress)
        result.get(id).avg_progress = p.n ? Math.round(p.sum / p.n) : null;
    return result;
};
/** ຜົນທີ່ຢືນຢັນແລ້ວຂອງຮອບກ່ອນ (ຮອບທີ່ສິ້ນສຸດກ່ອນຮອບນີ້ເລີ່ມ) — ໃຫ້ເຫັນທ່າອ່ຽງ */
const previousOf = async (ids, round) => {
    const result = new Map();
    if (!ids.length)
        return result;
    const rows = await appraisal_1.Appraisal.findAll({
        where: { employee_id: { [sequelize_1.Op.in]: ids }, status: appraisal_1.APPRAISAL_CONFIRMED, round_id: { [sequelize_1.Op.ne]: round._uuid } },
        attributes: ["employee_id", "total", "grade"],
        include: [{ model: appraisal_1.AppraisalRound, as: "round", attributes: ["name", "end_date"], where: { end_date: { [sequelize_1.Op.lt]: round.start_date } }, required: true }],
        order: [[{ model: appraisal_1.AppraisalRound, as: "round" }, "end_date", "DESC"]],
    });
    for (const r of rows) {
        if (result.has(Number(r.employee_id)))
            continue;
        result.set(Number(r.employee_id), { round: r.round?.name ?? "", total: r.total === null ? null : Number(r.total), grade: r.grade ?? null });
    }
    return result;
};
const EMPLOYEE_ATTRS = ["_uuid", "first_name", "last_name", "emp_code", "start_date", "end_date", "work_status", "branch_id", "shift_id", "attendance_mode"];
/** ຕົວເລກຂອງຫຼາຍຄົນໃນຮອບດຽວ (ອ່ານເທື່ອດຽວຕໍ່ຕາຕະລາງ) */
const metricsFor = (round, employeeIds) => 
// ຜູ້ເອີ້ນກວດແລ້ວວ່າເຫັນຄົນເຫຼົ່ານີ້ໄດ້ — ຕົວເລກຕ້ອງຄືກັນ ບໍ່ວ່າ admin ຫຼັກ ຫຼື ບັນຊີຂອງສາຂາເປັນຜູ້ເປີດ
(0, tenant_1.acrossBranches)(() => computeMetrics(round, employeeIds));
exports.metricsFor = metricsFor;
const computeMetrics = async (round, employeeIds) => {
    const { start, end, until, days } = (0, exports.periodOf)(round);
    const employees = await employee_1.default.findAll({
        where: { _uuid: { [sequelize_1.Op.in]: employeeIds } },
        attributes: EMPLOYEE_ATTRS,
        include: [
            { model: department_1.default, as: "department", attributes: ["depart_name"] },
            { model: position_1.default, as: "position", attributes: ["position_name"] },
        ],
    });
    const ids = employees.map((e) => e._uuid);
    const [attendance, tasks, plans, chat, previous] = await Promise.all([
        attendanceOf(employees, start, until),
        tasksOf(ids, start, until),
        plansOf(ids, start, until),
        (0, appraisalChat_1.chatStats)(round._uuid, ids, start, until),
        previousOf(ids, round),
    ]);
    const computedAt = new Date().toISOString();
    return new Map(employees.map((e) => [e._uuid, {
            period: { start, end, until, days },
            profile: {
                position: e.position?.position_name ?? null,
                department: e.department?.depart_name ?? null,
                start_date: e.start_date ? String(e.start_date) : null,
                months_worked: e.start_date ? Math.max(0, (0, moment_1.default)(until).diff((0, moment_1.default)(String(e.start_date)), "months")) : null,
            },
            attendance: attendance.get(e._uuid) ?? null,
            tasks: tasks.get(e._uuid) ?? emptyTasks(),
            plans: plans.get(e._uuid) ?? emptyPlans(),
            meetings: null,
            chat: chat.get(e._uuid) ?? null,
            previous: previous.get(e._uuid) ?? null,
            computed_at: computedAt,
        }]));
};
/** ອັດຕາ → ຄະແນນ 1–5 */
const rateScore = (rate) => (rate >= 0.9 ? 5 : rate >= 0.75 ? 4 : rate >= 0.6 ? 3 : rate >= 0.4 ? 2 : 1);
/**
 * ຄະແນນຈາກຂໍ້ມູນ (1–5) ຂອງເກນທີ່ມີແຫຼ່ງຂໍ້ມູນ — null = ບໍ່ມີຂໍ້ມູນພໍ (ບໍ່ນັບໃນຄະແນນລວມ ຖ້າຫົວໜ້າບໍ່ໃຫ້ເອງ)
 * - ການເຂົ້າວຽກ: ເລີ່ມ 5, ຫັກຕາມອັດຕາຂາດ ແລະ ມາຊ້າ ຂອງມື້ທີ່ຕ້ອງມາ (ລາທີ່ອະນຸມັດ ບໍ່ຫັກ)
 * - ວຽກມອບໝາຍ / ແຜນວຽກ: (ສຳເລັດຕົງເວລາ + ½ ສຳເລັດຊ້າ) ÷ (ສຳເລັດ + ເກີນກຳນົດທີ່ຍັງບໍ່ແລ້ວ)
 */
const dataScoreOf = (kind, m) => {
    if (kind === "attendance") {
        const a = m.attendance;
        if (!a || a.exempt)
            return null;
        const expected = a.workdays - a.leave_days - a.unpaid_days;
        if (expected <= 0)
            return null;
        const absent = a.absent_days / expected;
        const late = a.late_days / expected;
        // ຂາດ ≥ 30 % ຂອງມື້ທີ່ຕ້ອງມາ = ຕ່ຳສຸດ (1) ສະເໝີ
        const penalty = (absent >= 0.3 ? 4 : absent >= 0.1 ? 3 : absent >= 0.05 ? 2 : absent > 0.01 ? 1 : absent > 0 ? 0.5 : 0)
            + (late >= 0.3 ? 2 : late >= 0.15 ? 1.5 : late >= 0.05 ? 1 : late > 0 ? 0.5 : 0);
        return Math.min(5, Math.max(1, Math.round(5 - penalty)));
    }
    if (kind === "tasks") {
        const t = m.tasks;
        const judged = t.done + t.overdue_open;
        return judged ? rateScore((t.done_on_time + 0.5 * t.done_late) / judged) : null;
    }
    if (kind === "plans") {
        const p = m.plans;
        const judged = p.done + p.overdue_open;
        return judged ? rateScore((p.done_on_time + 0.5 * (p.done - p.done_on_time)) / judged) : null;
    }
    return null;
};
exports.dataScoreOf = dataScoreOf;
