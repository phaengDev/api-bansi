"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.otApproval = exports.rejectOvertimeRequest = exports.approveOvertimeRequest = exports.getOvertimeRequests = exports.cancelMyOvertimeRequest = exports.createMyOvertimeRequest = exports.checkMyOvertimeRequest = exports.getMyOvertimeRequests = exports.skipOffdayWork = exports.getOffdayWork = exports.offdayWorkCount = exports.offdayWorkWithoutOt = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const attendance_1 = __importDefault(require("../../models/attendance"));
const employee_1 = __importDefault(require("../../models/employee"));
const overtime_1 = __importDefault(require("../../models/overtime"));
const overtimeRequest_1 = require("../../models/overtimeRequest");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const attendanceController_1 = require("./attendanceController");
const notificationController_1 = require("./notificationController");
const approvers_1 = require("./approvers");
const payrollRules_1 = require("./payrollRules");
const overtimeController_1 = require("./overtimeController");
const payrollController_1 = require("./payrollController");
const payCycle_1 = require("./payCycle");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
const requestChain_1 = require("./requestChain");
const otOffer_1 = require("./otOffer");
/**
 * ຄຳຂໍ OT ຈາກ app ພະນັກງານ (ຜູ້ໃຊ້ເລືອກ 22/12/2026): ຂໍລ່ວງໜ້າ ຫຼື ແຈ້ງຫຼັງເຮັດ → ຫົວໜ້າທີມ → ຜູ້ມີສິດ approve_overtime (app) ຫຼື HR (ເວັບ).
 * ອະນຸມັດສຸດທ້າຍ = ສ້າງ OT 1 ລາຍການ (ຈ່າຍຕາມອັດຕາ, ປະເພດຈາກມື້ + ເວລາ) → ເງິນເດືອນຮ່າງຄິດໃໝ່. ບໍລິສັດປິດ ot_request_enabled = ຂໍບໍ່ໄດ້.
 * ມາວຽກວັນພັກ (ມີສະແກນ) ແຕ່ບໍ່ມີ OT / ຄຳຂໍ = offdayWorkWithoutOt — HR ເຫັນຢູ່ໜ້າ OT + ຕ້ອງຕິດຕາມ, ພະນັກງານເຫັນໃນ app
 */
const BACK_DAYS = 45;
const AHEAD_DAYS = 31;
const MAX_HOURS = 16;
const MIN_MINUTES = 15;
const MY_HISTORY_DAYS = 120;
const employeeAttributes = ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "shift_id", "start_date", "end_date", "work_status", "attendance_mode", "reports_to_id"];
const personInclude = (0, requestChain_1.chainPersonInclude)("employee");
const hoursText = (hours) => `${Math.round(hours * 100) / 100} ຊົ່ວໂມງ`;
const timingName = (timing) => (Number(timing) === otOffer_1.OT_TIMING_AFTER ? "ແຈ້ງຫຼັງເຮັດ" : "ຂໍລ່ວງໜ້າ");
/**
 * ກວດຄຳຂໍ (ພະນັກງານສົ່ງ / HR ປັບເວລາຕອນອະນຸມັດ): ວັນທີ (ພະນັກງານ: ຍ້ອນຫຼັງ 45 ມື້, ລ່ວງໜ້າ 31 ມື້), ເວລາ (15 ນາທີ – 16 ຊົ່ວໂມງ),
 * ຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ, ເວລາກະ (OT ຕ້ອງນອກເວລາເຮັດວຽກຂອງມື້), ລາພັກທັງມື້, OT ທີ່ມີແລ້ວ ແລະ ຄຳຂໍອື່ນທີ່ເວລາຊ້ອນກັນ
 */
const checkInput = async (emp, body, opts) => {
    const date = (0, bansiHelpers_1.toDateOnly)(body.work_date);
    if (!date)
        return { error: "ກະລຸນາເລືອກວັນທີ" };
    const today = (0, workCalendar_1.todayLao)();
    if (opts.staff) {
        if (date < (0, moment_1.default)(today).subtract(BACK_DAYS, "days").format("YYYY-MM-DD"))
            return { error: `ແຈ້ງ OT ຍ້ອນຫຼັງໄດ້ບໍ່ເກີນ ${BACK_DAYS} ມື້ — ຕິດຕໍ່ HR` };
        if (date > (0, moment_1.default)(today).add(AHEAD_DAYS, "days").format("YYYY-MM-DD"))
            return { error: `ຂໍ OT ລ່ວງໜ້າໄດ້ບໍ່ເກີນ ${AHEAD_DAYS} ມື້` };
    }
    if (!(0, workCalendar_1.employedOn)(emp, date))
        return { error: "ບໍ່ໄດ້ເປັນພະນັກງານໃນວັນທີນີ້" };
    const start = String(body.start_time ?? "");
    const end = String(body.end_time ?? "");
    if (!workCalendar_1.HHMM.test(start) || !workCalendar_1.HHMM.test(end))
        return { error: "ກະລຸນາເລືອກເວລາເລີ່ມ ແລະ ເວລາເລີກ" };
    if (start === end)
        return { error: "ເວລາເລີ່ມ ແລະ ເວລາເລີກຕ້ອງບໍ່ຄືກັນ" };
    const span = (0, overtimeController_1.spanOf)(start, end);
    const minutes = span.to - span.from;
    if (minutes < MIN_MINUTES)
        return { error: `OT ຢ່າງໜ້ອຍ ${MIN_MINUTES} ນາທີ` };
    if (minutes > MAX_HOURS * 60)
        return { error: `OT ຕໍ່ຄັ້ງບໍ່ເກີນ ${MAX_HOURS} ຊົ່ວໂມງ` };
    const lockedOn = await (0, payCycle_1.lockedDateChecker)();
    if (lockedOn(date))
        return { error: `ວັນທີ ${(0, requestChain_1.dayText)(date)} ຢູ່ໃນຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ — ຕິດຕໍ່ HR` };
    const [sched, scan] = await Promise.all([
        (0, workSchedule_1.loadSchedule)(date, date, [emp._uuid]),
        attendance_1.default.findOne({ where: { employee_id: emp._uuid, work_date: date }, attributes: ["check_in", "check_out", "status", "half_leave"] }),
    ]);
    const plan = (0, workSchedule_1.planOf)(sched, emp, date);
    if (plan.workday) {
        const hit = (0, workSchedule_1.blocksOf)(plan).find((b) => span.from < b.e && b.s < span.to);
        if (hit)
            return { error: `ເວລາ OT ທັບເວລາເຮັດວຽກ ${(0, workCalendar_1.clockText)(hit.s)}–${(0, workCalendar_1.clockText)(hit.e)} ຂອງມື້ນີ້ — OT ແມ່ນເວລານອກກະ` };
    }
    if (scan && [workCalendar_1.PAID_LEAVE, workCalendar_1.UNPAID_LEAVE].includes(Number(scan.status)) && !scan.half_leave)
        return { error: "ມື້ນີ້ລາພັກທັງມື້ — ຂໍ OT ບໍ່ໄດ້" };
    const clash = await (0, overtimeController_1.clashOf)(emp._uuid, { work_date: date, start_time: start, end_time: end }, null);
    if (clash)
        return { error: `ມີ OT ${clash.start_time}–${clash.end_time} ໃນມື້ນີ້ແລ້ວ (ເວລາຊ້ອນກັນ)` };
    const others = await overtimeRequest_1.OvertimeRequest.findAll({
        where: { employee_id: emp._uuid, work_date: date, status: requestChain_1.REQ_PENDING, ...(opts.exceptId ? { _uuid: { [sequelize_1.Op.ne]: opts.exceptId } } : {}) },
        attributes: ["start_time", "end_time"],
    });
    const same = others.find((o) => {
        const other = (0, overtimeController_1.spanOf)(o.start_time, o.end_time);
        return span.from < other.to && other.from < span.to;
    });
    if (same)
        return { error: `ມີຄຳຂໍ OT ${same.start_time}–${same.end_time} ຂອງມື້ນີ້ ທີ່ລໍອະນຸມັດຢູ່ແລ້ວ` };
    const endAt = (0, moment_1.default)((0, workCalendar_1.atLao)(date, end)).add(span.to > 1440 ? 1 : 0, "day");
    const reason = (0, requestChain_1.textOf)(body.reason, 500);
    return {
        input: {
            work_date: date, start_time: start, end_time: end, hours: Math.round((minutes / 60) * 100) / 100,
            kind: opts.keepKind && otOffer_1.OT_KIND_NAMES[opts.keepKind] ? opts.keepKind : (0, otOffer_1.kindOfSpan)(plan.workday, span.from, span.to),
            timing: endAt.isAfter((0, workCalendar_1.nowLao)()) ? otOffer_1.OT_TIMING_BEFORE : otOffer_1.OT_TIMING_AFTER,
            reason,
        },
        workday: plan.workday,
        holiday: plan.holiday,
        work_time: plan.workday ? `${plan.rules.start}–${plan.rules.end}` : null,
        shift: plan.shift?.name ?? null,
        scan: scan?.check_in ? { in: (0, workCalendar_1.clockOf)(scan.check_in), out: (0, workCalendar_1.clockOf)(scan.check_out) } : null,
    };
};
/** ສະແກນຂອງມື້ (ພະນັກງານ|ວັນທີ → ເວລາ) — query ດຽວສຳລັບທຸກແຖວ */
const scansFor = async (rows) => {
    if (!rows.length)
        return () => null;
    const scans = await attendance_1.default.findAll({
        where: { [sequelize_1.Op.or]: rows.map((r) => ({ employee_id: r.employee_id, work_date: r.work_date })) },
        attributes: ["employee_id", "work_date", "check_in", "check_out"],
        raw: true,
    });
    const byKey = new Map(scans.map((s) => [`${s.employee_id}|${s.work_date}`, s]));
    return (r) => {
        const s = byKey.get(`${r.employee_id}|${r.work_date}`);
        return s?.check_in ? { in: (0, workCalendar_1.clockOf)(s.check_in), out: (0, workCalendar_1.clockOf)(s.check_out) } : null;
    };
};
const present = async (rows, withScans = false) => {
    const [names, scanOf] = await Promise.all([
        (0, requestChain_1.reviewerNames)(rows.map((r) => r.reviewedbyid)),
        withScans ? scansFor(rows.map((r) => ({ employee_id: Number(r.employee_id), work_date: String(r.work_date) }))) : Promise.resolve(() => null),
    ]);
    return rows.map((row) => {
        const r = row.get({ plain: true });
        return {
            _uuid: r._uuid,
            employee_id: r.employee_id,
            employee: (0, requestChain_1.chainPerson)(r.employee),
            work_date: r.work_date,
            start_time: r.start_time,
            end_time: r.end_time,
            hours: Number(r.hours) || 0,
            kind: Number(r.kind),
            kind_name: otOffer_1.OT_KIND_NAMES[Number(r.kind)] ?? "",
            timing: Number(r.timing),
            timing_name: timingName(r.timing),
            reason: r.reason,
            status: Number(r.status),
            stage: (0, requestChain_1.stageOf)(r),
            stage_text: (0, requestChain_1.stageText)(r),
            lead_status: r.lead_status ?? null,
            lead_name: r.lead ? (0, approvers_1.fullName)(r.lead) : null,
            lead_note: r.lead_note ?? null,
            lead_at: r.lead_at ?? null,
            reviewer: names.get(Number(r.reviewedbyid)) ?? null,
            reviewedAt: r.reviewedAt ?? null,
            review_note: r.review_note ?? null,
            overtime_id: r.overtime_id ?? null,
            createdAt: r.createdAt,
            scan: scanOf({ employee_id: Number(r.employee_id), work_date: String(r.work_date) }),
        };
    });
};
const findFull = (id) => overtimeRequest_1.OvertimeRequest.findByPk(id, { include: [personInclude, requestChain_1.chainLeadInclude] });
const summaryLine = (r) => `${(0, requestChain_1.dayText)(r.work_date)} · ${r.start_time}–${r.end_time} (${hoursText(Number(r.hours) || 0)}) · ${otOffer_1.OT_KIND_NAMES[Number(r.kind)] ?? ""}`;
/** ແຈ້ງຜູ້ຂໍ (ກົດ = ໜ້າ OT ຂອງ app) */
const notifyRequester = (row, title, note, actor) => (0, notificationController_1.notify)([{
        employee_id: Number(row.employee_id),
        type: "overtime",
        title,
        body: [summaryLine(row), note].filter(Boolean).join("\n"),
        ref: `overtime:request:${row._uuid}`,
        createdbyid: actor,
        push: true,
    }]).catch((error) => console.error("notify ot request", error));
// ================= ມາວຽກວັນພັກ ແຕ່ບໍ່ມີ OT
/**
 * ມື້ທີ່ສະແກນເຂົ້າວຽກໃນມື້ພັກ (ວັນພັກປະຈຳ / ຕາຕະລາງກະ / ວັນພັກທົ່ວບໍລິສັດ) ແຕ່ບໍ່ມີ OT ແລະ ບໍ່ມີຄຳຂໍ OT (ລໍຖ້າ / ອະນຸມັດ) ຂອງມື້ນັ້ນ —
 * ສະເພາະຄົນທີ່ຍັງເຮັດວຽກ ແລະ ມື້ທີ່ຮອບເງິນເດືອນຍັງບໍ່ຈ່າຍ. employeeIds null = ທຸກຄົນ
 */
const offdayWorkWithoutOt = async (employeeIds, from, to) => {
    const scans = await attendance_1.default.findAll({
        where: { work_date: { [sequelize_1.Op.between]: [from, to] }, check_in: { [sequelize_1.Op.ne]: null }, ...(employeeIds ? { employee_id: { [sequelize_1.Op.in]: employeeIds } } : {}) },
        attributes: ["employee_id", "work_date", "check_in", "check_out", "ot_skip"],
        order: [["work_date", "DESC"]],
        raw: true,
    }).then((rows) => rows.filter((s) => Number(s.ot_skip) !== 1));
    if (!scans.length)
        return [];
    const ids = [...new Set(scans.map((s) => Number(s.employee_id)))];
    const [people, sched, ots, asks, lockedOn] = await Promise.all([
        employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids }, work_status: workCalendar_1.WORKING }, attributes: employeeAttributes, include: personInclude.include }),
        (0, workSchedule_1.loadSchedule)(from, to, ids),
        overtime_1.default.findAll({ where: { employee_id: { [sequelize_1.Op.in]: ids }, work_date: { [sequelize_1.Op.between]: [from, to] } }, attributes: ["employee_id", "work_date"], raw: true }),
        overtimeRequest_1.OvertimeRequest.findAll({
            where: { employee_id: { [sequelize_1.Op.in]: ids }, work_date: { [sequelize_1.Op.between]: [from, to] }, status: { [sequelize_1.Op.in]: [requestChain_1.REQ_PENDING, requestChain_1.REQ_APPROVED] } },
            attributes: ["employee_id", "work_date"],
            raw: true,
        }),
        (0, payCycle_1.lockedDateChecker)(),
    ]);
    const byId = new Map(people.map((p) => [Number(p._uuid), p]));
    const covered = new Set([...ots, ...asks].map((r) => `${r.employee_id}|${r.work_date}`));
    const out = [];
    for (const s of scans) {
        const emp = byId.get(Number(s.employee_id));
        const date = String(s.work_date);
        if (!emp || covered.has(`${s.employee_id}|${date}`) || lockedOn(date))
            continue;
        const plan = (0, workSchedule_1.planOf)(sched, emp, date);
        if (plan.workday)
            continue;
        const start = (0, workCalendar_1.clockOf)(s.check_in);
        const end = (0, workCalendar_1.clockOf)(s.check_out);
        const span = start && end && start !== end ? (0, overtimeController_1.spanOf)(start, end) : null;
        const kind = span ? (0, otOffer_1.kindOfSpan)(false, span.from, span.to) : 3;
        out.push({
            employee_id: Number(s.employee_id),
            employee: (0, requestChain_1.chainPerson)(emp.get({ plain: true })),
            work_date: date,
            holiday: plan.holiday,
            check_in: start,
            check_out: end,
            hours: span ? Math.round(((span.to - span.from) / 60) * 100) / 100 : null,
            kind,
            kind_name: otOffer_1.OT_KIND_NAMES[kind],
        });
    }
    return out;
};
exports.offdayWorkWithoutOt = offdayWorkWithoutOt;
const offdayRange = () => {
    const today = (0, workCalendar_1.todayLao)();
    return { from: (0, moment_1.default)(today).subtract(BACK_DAYS, "days").format("YYYY-MM-DD"), to: today };
};
/** ຈຳນວນມື້ມາວຽກວັນພັກທີ່ຍັງບໍ່ມີ OT (GET /hr/pending — ຕ້ອງຕິດຕາມ) */
const offdayWorkCount = async () => {
    const { from, to } = offdayRange();
    return (await (0, exports.offdayWorkWithoutOt)(null, from, to)).length;
};
exports.offdayWorkCount = offdayWorkCount;
/** GET /overtime/offday — ມາວຽກວັນພັກ ແຕ່ບໍ່ມີ OT (45 ມື້ຫຼ້າສຸດ) — ໜ້າ OT ຂອງ HR ກົດບັນທຶກ OT ໄດ້ທັນທີ */
const getOffdayWork = async (_req, res) => {
    try {
        const { from, to } = offdayRange();
        // period = ເດືອນເງິນເດືອນຂອງມື້ນັ້ນ (ວັນຕັດຮອບ) — ໜ້າ OT ຍ້າຍໄປເດືອນນັ້ນກ່ອນເປີດຟອມ
        const [rows, periodOf] = await Promise.all([(0, exports.offdayWorkWithoutOt)(null, from, to), (0, payCycle_1.payrollPeriodResolver)()]);
        res.status(200).json({ from, to, data: rows.map((r) => ({ ...r, period: periodOf(r.work_date) })) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting day-off work");
    }
};
exports.getOffdayWork = getOffdayWork;
/** PUT /overtime/offday/skip { employee_id, work_date } — HR ໝາຍວ່າ "ບໍ່ແມ່ນ OT" (ຊົດເຊີຍດ້ວຍມື້ພັກ, ມາເອງ …) = ອອກຈາກລາຍການ */
const skipOffdayWork = async (req, res) => {
    try {
        const employeeId = Number(req.body?.employee_id) || 0;
        const date = (0, bansiHelpers_1.toDateOnly)(req.body?.work_date);
        if (!employeeId || !date) {
            res.status(400).json({ message: "ຂໍ້ມູນບໍ່ຄົບ" });
            return;
        }
        const [count] = await attendance_1.default.update({ ot_skip: 1, updatedbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null }, { where: { employee_id: employeeId, work_date: date } });
        if (!count) {
            res.status(404).json({ message: "ບໍ່ພົບການເຂົ້າວຽກຂອງມື້ນີ້" });
            return;
        }
        res.status(200).json({ message: "ໝາຍວ່າບໍ່ແມ່ນ OT ແລ້ວ" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error skipping day-off work");
    }
};
exports.skipOffdayWork = skipOffdayWork;
// ================= ພະນັກງານ (app)
const selfOf = async (req, res) => {
    const self = await (0, attendanceController_1.selfEmployee)(req);
    if ("code" in self) {
        res.status(self.code).json({ message: self.message });
        return null;
    }
    return self.employee;
};
/** GET /overtime/me/requests — ຄຳຂໍ OT ຂອງຂ້ອຍ (120 ມື້) + ມື້ມາວຽກວັນພັກທີ່ຍັງບໍ່ມີ OT; enabled = ບໍລິສັດເປີດໃຫ້ຂໍ */
const getMyOvertimeRequests = async (req, res) => {
    try {
        const me = await selfOf(req, res);
        if (!me)
            return;
        const since = (0, moment_1.default)((0, workCalendar_1.todayLao)()).subtract(MY_HISTORY_DAYS, "days").format("YYYY-MM-DD");
        const { from, to } = offdayRange();
        const [settings, rows] = await Promise.all([
            (0, payrollRules_1.loadPayrollSettings)(),
            overtimeRequest_1.OvertimeRequest.findAll({
                where: { employee_id: me._uuid, work_date: { [sequelize_1.Op.gte]: since } },
                include: [personInclude, requestChain_1.chainLeadInclude],
                order: [["work_date", "DESC"], ["start_time", "DESC"], ["_uuid", "DESC"]],
                limit: 200,
            }),
        ]);
        res.status(200).json({
            enabled: settings.ot_request_enabled,
            data: await present(rows),
            offday: settings.ot_request_enabled ? await (0, exports.offdayWorkWithoutOt)([me._uuid], from, to) : [],
            limits: { back_days: BACK_DAYS, ahead_days: AHEAD_DAYS, max_hours: MAX_HOURS },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my overtime requests");
    }
};
exports.getMyOvertimeRequests = getMyOvertimeRequests;
/** POST /overtime/me/request/check { work_date, start_time, end_time } — ກວດກ່ອນສົ່ງ: ຊົ່ວໂມງ, ປະເພດ OT, ຂໍລ່ວງໜ້າ / ແຈ້ງຫຼັງ, ເວລາກະ, ສະແກນ */
const checkMyOvertimeRequest = async (req, res) => {
    try {
        const me = await selfOf(req, res);
        if (!me)
            return;
        const checked = await checkInput(me, req.body || {}, { staff: true });
        if ("error" in checked) {
            res.status(400).json({ message: checked.error });
            return;
        }
        const { input, ...facts } = checked;
        res.status(200).json({ data: { ...input, kind_name: otOffer_1.OT_KIND_NAMES[input.kind], timing_name: timingName(input.timing), ...facts } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error checking overtime request");
    }
};
exports.checkMyOvertimeRequest = checkMyOvertimeRequest;
/** POST /overtime/me/request { work_date, start_time, end_time, reason } — ສົ່ງຄຳຂໍ → ຫົວໜ້າທີມ (ມີ) ຫຼື ຜູ້ມີສິດອະນຸມັດ */
const createMyOvertimeRequest = async (req, res) => {
    try {
        const me = await selfOf(req, res);
        if (!me)
            return;
        if (!(await (0, payrollRules_1.loadPayrollSettings)()).ot_request_enabled) {
            res.status(400).json({ message: "ບໍລິສັດປິດການຂໍ OT ຜ່ານແອັບ — ຕິດຕໍ່ HR" });
            return;
        }
        const checked = await checkInput(me, req.body || {}, { staff: true });
        if ("error" in checked) {
            res.status(400).json({ message: checked.error });
            return;
        }
        const { input } = checked;
        if (!input.reason) {
            res.status(400).json({ message: "ກະລຸນາບອກເຫດຜົນ / ວຽກທີ່ເຮັດ OT" });
            return;
        }
        const lead = await (0, approvers_1.teamLeadOf)(me);
        const now = new Date();
        const row = await overtimeRequest_1.OvertimeRequest.create({
            ...input, reason: input.reason, employee_id: me._uuid, status: requestChain_1.REQ_PENDING,
            lead_id: lead?._uuid ?? null, lead_status: lead ? requestChain_1.LEAD_WAITING : null, createdAt: now, updatedAt: now,
        });
        const body = [summaryLine(row), `${timingName(row.timing)}: ${row.reason}`].join("\n");
        if (lead) {
            await (0, notificationController_1.notify)([{
                    employee_id: lead._uuid, type: "approval", title: `⏱️ ${(0, approvers_1.fullName)(me)} (ລູກທີມ) ຂໍ OT`, body, ref: `approve:overtime:${row._uuid}`, createdbyid: null, push: true,
                }]).catch((error) => console.error("notify lead ot", error));
        }
        else {
            await (0, approvers_1.notifyApprovers)("overtime", me._uuid, row._uuid, `⏱️ ${(0, approvers_1.fullName)(me)} ຂໍ OT`, body);
        }
        const saved = await findFull(row._uuid);
        res.status(201).json({
            message: `ສົ່ງຄຳຂໍ OT ແລ້ວ — ${lead ? `ລໍຫົວໜ້າທີມ (${(0, approvers_1.fullName)(lead)}) ອະນຸມັດ ແລ້ວຈຶ່ງໄປ HR` : "ລໍຖ້າ HR ອະນຸມັດ"}`,
            data: (await present([saved ?? row]))[0],
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating overtime request");
    }
};
exports.createMyOvertimeRequest = createMyOvertimeRequest;
/** PUT /overtime/me/request/cancel/:id — ຍົກເລີກຄຳຂໍທີ່ຍັງລໍຖ້າ */
const cancelMyOvertimeRequest = async (req, res) => {
    try {
        const me = await selfOf(req, res);
        if (!me)
            return;
        const row = await findFull(Number((0, bansiHelpers_1.decodeId)(req)) || 0);
        if (!row || Number(row.employee_id) !== Number(me._uuid)) {
            res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
            return;
        }
        if (Number(row.status) !== requestChain_1.REQ_PENDING) {
            res.status(400).json({ message: "ຄຳຂໍນີ້ຕັດສິນແລ້ວ — ຍົກເລີກບໍ່ໄດ້" });
            return;
        }
        await row.update({ status: requestChain_1.REQ_CANCELLED, updatedAt: new Date() });
        res.status(200).json({ message: "ຍົກເລີກຄຳຂໍ OT ແລ້ວ", data: (await present([row]))[0] });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error cancelling overtime request");
    }
};
exports.cancelMyOvertimeRequest = cancelMyOvertimeRequest;
// ================= ອະນຸມັດ (HR ເວັບ / ຜູ້ມີສິດໃນ app)
/**
 * ອະນຸມັດຂັ້ນສຸດທ້າຍ: ກວດຄືນ (ເວລາທີ່ HR ປັບໄດ້) → ສ້າງ OT (ຈ່າຍຕາມອັດຕາ) + ປິດຄຳຂໍ ໃນ transaction ດຽວ → ເງິນເດືອນຮ່າງຄິດໃໝ່ + ແຈ້ງຜູ້ຂໍ.
 * ຄືນ null = ສຳເລັດ, ຂໍ້ຄວາມ = ບໍ່ໄດ້ເຮັດຫຍັງ
 */
const finalizeOt = async (id, actor, note, override, leadSelf) => {
    const row = await overtimeRequest_1.OvertimeRequest.findByPk(id);
    if (!row || Number(row.status) !== requestChain_1.REQ_PENDING)
        return row ? "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບຄຳຂໍ";
    const viaLead = Number(row.lead_status) === requestChain_1.LEAD_WAITING;
    if (viaLead && (!leadSelf || Number(row.lead_id) !== leadSelf))
        return "ລໍຫົວໜ້າທີມອະນຸມັດກ່ອນ — HR ຕັດສິນໄດ້ຫຼັງຫົວໜ້າທີມອະນຸມັດ";
    const emp = await employee_1.default.findByPk(row.employee_id, { attributes: employeeAttributes });
    if (!emp)
        return "ບໍ່ພົບພະນັກງານ";
    const wantedKind = Number(override?.kind) || null;
    if (wantedKind && !otOffer_1.OT_KIND_NAMES[wantedKind])
        return "ປະເພດ OT ບໍ່ຖືກຕ້ອງ";
    const checked = await checkInput(emp, {
        work_date: row.work_date,
        start_time: override?.start_time || row.start_time,
        end_time: override?.end_time || row.end_time,
        reason: row.reason,
    }, { staff: false, exceptId: row._uuid, keepKind: wantedKind ?? (override?.start_time || override?.end_time ? null : Number(row.kind)) });
    if ("error" in checked)
        return checked.error;
    const { input } = checked;
    const now = new Date();
    const t = await overtimeRequest_1.OvertimeRequest.sequelize.transaction();
    try {
        const locked = await overtimeRequest_1.OvertimeRequest.findByPk(row._uuid, { transaction: t, lock: t.LOCK.UPDATE });
        if (!locked || Number(locked.status) !== requestChain_1.REQ_PENDING) {
            await t.rollback();
            return "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ";
        }
        const ot = await overtime_1.default.create({
            employee_id: row.employee_id, work_date: input.work_date, start_time: input.start_time, end_time: input.end_time, hours: input.hours,
            kind: input.kind, pay_type: payrollRules_1.OT_PAY_RATE, amount: 0, note: `ຄຳຂໍຈາກແອັບ: ${row.reason}`.slice(0, 255), createdbyid: actor, updatedbyid: actor,
        }, { transaction: t });
        await locked.update({
            start_time: input.start_time, end_time: input.end_time, hours: input.hours, kind: input.kind,
            status: requestChain_1.REQ_APPROVED, reviewedbyid: actor, reviewedAt: now, review_note: note, overtime_id: ot._uuid, updatedAt: now,
            ...(viaLead ? { lead_status: requestChain_1.LEAD_APPROVED, lead_note: note, lead_at: now } : {}),
        }, { transaction: t });
        await t.commit();
    }
    catch (error) {
        await t.rollback();
        throw error;
    }
    await (0, payrollController_1.syncDraftPayrollForDates)([input.work_date], [Number(row.employee_id)]);
    const saved = (await overtimeRequest_1.OvertimeRequest.findByPk(row._uuid));
    await notifyRequester(saved, "ອະນຸມັດ OT ແລ້ວ ✅", [note, "ເຂົ້າເງິນເດືອນຂອງຮອບນີ້"].filter(Boolean).join(" · "), actor);
    return null;
};
/** ປະຕິເສດ (ຂັ້ນໃດກໍໄດ້ທີ່ຕົນມີສິດ) — byLead = ຫົວໜ້າທີມປະຕິເສດ */
const rejectOt = async (row, actor, note, byLead) => {
    const now = new Date();
    await row.update({
        status: requestChain_1.REQ_REJECTED, review_note: note, reviewedAt: now, updatedAt: now,
        ...(byLead ? { lead_status: requestChain_1.LEAD_REJECTED, lead_note: note, lead_at: now } : { reviewedbyid: actor }),
    });
    await notifyRequester(row, byLead ? "ຫົວໜ້າທີມບໍ່ອະນຸມັດຄຳຂໍ OT" : "ຄຳຂໍ OT ບໍ່ໄດ້ຮັບອະນຸມັດ", note, actor);
};
/** POST /overtime/request/fetch { year, status? } — ຄຳຂໍ OT ຂອງປີ (ວັນທີ OT) + ສະແກນຂອງມື້ນັ້ນ + ຈຳນວນຕາມສະຖານະ */
const getOvertimeRequests = async (req, res) => {
    try {
        const year = /^\d{4}$/.test(String(req.body?.year ?? "")) ? String(req.body.year) : (0, workCalendar_1.nowLao)().format("YYYY");
        const status = Number(req.body?.status) || 0;
        const where = { work_date: { [sequelize_1.Op.between]: [`${year}-01-01`, `${year}-12-31`] } };
        const [rows, counts] = await Promise.all([
            overtimeRequest_1.OvertimeRequest.findAll({
                where: { ...where, ...(requestChain_1.REQ_STATUSES.includes(status) ? { status } : {}) },
                include: [personInclude, requestChain_1.chainLeadInclude],
                order: [["status", "ASC"], ["work_date", "DESC"], ["_uuid", "DESC"]],
                limit: 2000,
            }),
            overtimeRequest_1.OvertimeRequest.findAll({ where, attributes: ["status"], raw: true }),
        ]);
        const countOf = (s) => counts.filter((c) => Number(c.status) === s).length;
        res.status(200).json({
            year,
            data: await present(rows, true),
            summary: { pending: countOf(requestChain_1.REQ_PENDING), approved: countOf(requestChain_1.REQ_APPROVED), rejected: countOf(requestChain_1.REQ_REJECTED), cancelled: countOf(requestChain_1.REQ_CANCELLED) },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting overtime requests");
    }
};
exports.getOvertimeRequests = getOvertimeRequests;
/** PUT /overtime/request/approve/:id { note?, start_time?, end_time?, kind? } — HR (ສິດແກ້ໄຂ) ອະນຸມັດ: ປັບເວລາ / ປະເພດ ໄດ້ */
const approveOvertimeRequest = async (req, res) => {
    try {
        const body = req.body || {};
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const problem = await finalizeOt(Number((0, bansiHelpers_1.decodeId)(req)) || 0, actor, (0, requestChain_1.textOf)(body.note, 255), body, Number(req.leadSelf) || null);
        if (problem) {
            res.status(400).json({ message: problem });
            return;
        }
        const saved = await findFull(Number((0, bansiHelpers_1.decodeId)(req)));
        res.status(200).json({ message: "ອະນຸມັດ OT ແລ້ວ — ບັນທຶກເຂົ້າລາຍການ OT ແລະ ເງິນເດືອນຮ່າງແລ້ວ", data: saved ? (await present([saved], true))[0] : null });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error approving overtime request");
    }
};
exports.approveOvertimeRequest = approveOvertimeRequest;
/** PUT /overtime/request/reject/:id { note? } — HR ປະຕິເສດ (ຫຼັງຫົວໜ້າທີມ) */
const rejectOvertimeRequest = async (req, res) => {
    try {
        const row = await findFull(Number((0, bansiHelpers_1.decodeId)(req)) || 0);
        if (!row || Number(row.status) !== requestChain_1.REQ_PENDING) {
            res.status(400).json({ message: row ? "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບຄຳຂໍ" });
            return;
        }
        if (Number(row.lead_status) === requestChain_1.LEAD_WAITING) {
            res.status(400).json({ message: "ລໍຫົວໜ້າທີມອະນຸມັດກ່ອນ — HR ຕັດສິນໄດ້ຫຼັງຫົວໜ້າທີມອະນຸມັດ" });
            return;
        }
        await rejectOt(row, Number((0, bansiHelpers_1.actorOf)(req)) || null, (0, requestChain_1.textOf)(req.body?.note, 255), false);
        res.status(200).json({ message: "ບໍ່ອະນຸມັດຄຳຂໍ OT ແລ້ວ", data: (await present([row], true))[0] });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error rejecting overtime request");
    }
};
exports.rejectOvertimeRequest = rejectOvertimeRequest;
// ================= ອະນຸມັດໃນ app (approvalController)
/** ລາຍການອະນຸມັດຂອງ app (ຮູບແບບດຽວກັບປະເພດອື່ນ) */
const approvalItems = async (rows, viewer) => {
    const [names, scanOf] = await Promise.all([
        (0, requestChain_1.reviewerNames)(rows.map((r) => r.reviewedbyid)),
        scansFor(rows.filter((r) => Number(r.status) === requestChain_1.REQ_PENDING).map((r) => ({ employee_id: Number(r.employee_id), work_date: String(r.work_date) }))),
    ]);
    return rows.map((row) => {
        const r = row.get({ plain: true });
        const who = (0, requestChain_1.whoFor)(viewer, r);
        const pending = Number(r.status) === requestChain_1.REQ_PENDING;
        const lines = [`${(0, requestChain_1.dayText)(r.work_date)} · ${r.start_time}–${r.end_time} (${hoursText(Number(r.hours) || 0)})`, `${otOffer_1.OT_KIND_NAMES[Number(r.kind)] ?? ""} · ${timingName(r.timing)}`];
        const warn = [];
        if (pending) {
            const scan = scanOf({ employee_id: Number(r.employee_id), work_date: String(r.work_date) });
            if (scan)
                lines.push(`ສະແກນມື້ນັ້ນ: ${scan.in ?? "—"} – ${scan.out ?? "—"}`);
            else if (Number(r.timing) === otOffer_1.OT_TIMING_AFTER)
                warn.push("ບໍ່ມີສະແກນເຂົ້າວຽກຂອງມື້ນີ້");
            if (Number(r.lead_status) === requestChain_1.LEAD_WAITING && Number(r.lead_id) === who.me && who.hr)
                lines.push("ທ່ານເປັນຫົວໜ້າທີມຂອງຄົນນີ້ — ອະນຸມັດເທື່ອດຽວ ໄດ້ທັງຂັ້ນຫົວໜ້າ ແລະ HR");
        }
        if (Number(r.lead_status) === requestChain_1.LEAD_APPROVED)
            lines.push(`✓ ຫົວໜ້າທີມ${r.lead ? ` (${(0, approvers_1.fullName)(r.lead)})` : ""} ອະນຸມັດແລ້ວ${r.lead_note ? `: ${r.lead_note}` : ""}`);
        if (!pending)
            lines.push((0, requestChain_1.stageText)(r));
        const e = r.employee ?? {};
        return {
            _uuid: r._uuid,
            kind: "overtime",
            state: (0, requestChain_1.chainState)(r, who),
            title: `OT ${hoursText(Number(r.hours) || 0)}`,
            lines,
            warn,
            locked: (0, requestChain_1.lockedFor)(r, who),
            reason: r.reason ?? null,
            files: [],
            created_at: r.createdAt,
            reviewed_at: r.reviewedAt ?? r.lead_at ?? null,
            review_note: r.review_note ?? r.lead_note ?? null,
            reviewer: names.get(Number(r.reviewedbyid)) ?? (r.lead ? (0, approvers_1.fullName)(r.lead) : null),
            person: {
                _uuid: e._uuid, emp_code: e.emp_code, name: (0, approvers_1.fullName)(e), profile_url: (0, requestChain_1.chainPerson)(e)?.profile_url ?? null,
                department: e.department?.depart_name ?? null, position: e.position?.position_name ?? null,
            },
        };
    });
};
exports.otApproval = {
    /** ເປັນຫົວໜ້າທີມຂອງຄຳຂໍ OT ໃດໜຶ່ງ (ເຄີຍ / ລໍຢູ່) */
    asked: async (me) => !!(await overtimeRequest_1.OvertimeRequest.findOne({ where: { lead_id: me }, attributes: ["_uuid"] })),
    count: async (who) => {
        const q = (0, requestChain_1.chainQueries)(who, false);
        return (await Promise.all(q.countWheres.map((where) => overtimeRequest_1.OvertimeRequest.count({ where })))).reduce((a, b) => a + b, 0);
    },
    list: async (who) => {
        const q = (0, requestChain_1.chainQueries)(who, false);
        const include = [personInclude, requestChain_1.chainLeadInclude];
        const [pending, recent] = await Promise.all([
            overtimeRequest_1.OvertimeRequest.findAll({ where: q.pendingWhere, include, order: [["createdAt", "ASC"], ["_uuid", "ASC"]] }),
            overtimeRequest_1.OvertimeRequest.findAll({ where: q.recentWhere, include, order: [["updatedAt", "DESC"], ["_uuid", "DESC"]], limit: q.limit }),
        ]);
        return { pending: await approvalItems(pending, who), recent: await approvalItems(recent, who) };
    },
    /** ອະນຸມັດ / ປະຕິເສດ ໃນ app: ຂັ້ນຫົວໜ້າທີມ (ລໍຂ້ອຍ) ຫຼື ຂັ້ນສຸດທ້າຍ (ມີສິດ) — ຫົວໜ້າທີມທີ່ມີສິດນຳ = ເທື່ອດຽວທັງສອງຂັ້ນ */
    decide: async (id, viewer, approve, note) => {
        const row = await findFull(id);
        if (!row)
            return { code: 404, message: "ບໍ່ພົບຄຳຂໍ" };
        const who = (0, requestChain_1.whoFor)(viewer, row);
        if (Number(row.employee_id) === who.me)
            return { code: 403, message: "ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້" };
        const stage = (0, requestChain_1.stageOf)(row);
        if (stage === "done")
            return { code: 400, message: "ຄຳຂໍນີ້ຕັດສິນແລ້ວ" };
        const asLead = stage === "lead" && Number(row.lead_id) === who.me;
        if (!asLead && !(stage === "hr" && who.hr && who.userId))
            return { code: 403, message: (0, requestChain_1.lockedFor)(row, who) ?? "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍນີ້" };
        if (!approve) {
            await rejectOt(row, who.userId, note, asLead);
            return { code: 200, message: "ບໍ່ອະນຸມັດຄຳຂໍ OT ແລ້ວ" };
        }
        if (asLead && !(who.hr && who.userId)) {
            const now = new Date();
            await row.update({ lead_status: requestChain_1.LEAD_APPROVED, lead_note: note, lead_at: now, updatedAt: now });
            const e = row.employee;
            await (0, approvers_1.notifyApprovers)("overtime", Number(row.employee_id), row._uuid, `⏱️ ${(0, approvers_1.fullName)(e)} ຂໍ OT — ຫົວໜ້າທີມອະນຸມັດແລ້ວ`, [summaryLine(row), row.reason, note ? `ຫົວໜ້າ: ${note}` : null].filter(Boolean).join("\n"));
            await notifyRequester(row, "ຫົວໜ້າທີມອະນຸມັດ OT ແລ້ວ — ລໍ HR ອະນຸມັດ", note, null);
            return { code: 200, message: "ອະນຸມັດແລ້ວ — ສົ່ງຕໍ່ໃຫ້ HR ອະນຸມັດສຸດທ້າຍ" };
        }
        const problem = await finalizeOt(row._uuid, who.userId, note, null, asLead ? who.me : null);
        return problem ? { code: 400, message: problem } : { code: 200, message: "ອະນຸມັດ OT ແລ້ວ" };
    },
};
