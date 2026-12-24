"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.acknowledgeMyMeeting = exports.answerMyMeeting = exports.cancelMyMeeting = exports.cancelMeeting = exports.updateMyMeeting = exports.updateMeeting = exports.createMyMeeting = exports.createMeeting = exports.checkMyMeeting = exports.checkMeeting = exports.getMyMeetingOptions = exports.getMeetingOptions = exports.getMyMeeting = exports.getMeeting = exports.getMyPendingMeetings = exports.getMyMeetings = exports.getMeetings = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const meeting_1 = require("../../models/meeting");
const branch_1 = __importDefault(require("../../models/branch"));
const department_1 = __importDefault(require("../../models/department"));
const employee_1 = __importDefault(require("../../models/employee"));
const leaveRequest_1 = __importDefault(require("../../models/leaveRequest"));
const position_1 = __importDefault(require("../../models/position"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const hrHelpers_1 = require("./hrHelpers");
const branchScope_1 = require("../../utils/branchScope");
const branchView_1 = require("./branchView");
const meetingKit_1 = require("./meetingKit");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
/**
 * ນັດປະຊຸມ (ສ້າງ, ແກ້, ຍົກເລີກ, ຕອບຮັບ, ກວດເວລາຊ້ອນ) — ບົດບັນທຶກ / ການເຂົ້າ / ໄຟລ໌ ຢູ່ meetingMinutesController.ts
 * ທຸກ route ມີ 2 ທາງ (meetingKit): /meeting/me… ພະນັກງານ, /meeting… HR
 * - GET …/fetch | /meeting/me?from&to            ລາຍການ
 * - GET …/options                                ຫ້ອງ, ພະນັກງານ, ພະແນກ, ສາຂາ ສຳລັບຟອມ + can_create
 * - POST …/check                                 ກວດຫ້ອງຫວ່າງ ແລະ ຄົນທີ່ຕິດ (ປະຊຸມອື່ນ, ລາ, ວັນພັກ, ນອກເວລາວຽກ)
 * - POST …/create, PUT …/:id { scope }, PUT …/:id/cancel { reason, scope }   scope: one | following (ນັດຊ້ຳ)
 * - PUT /meeting/me/:id/rsvp { answer, note, substitute_id }, PUT /meeting/me/:id/ack
 */
const MAX_PEOPLE = 200;
const MAX_GUESTS = 30;
const MAX_AGENDA = 40;
/** ນັດຊ້ຳສູງສຸດຕໍ່ຊຸດ ແລະ ລ່ວງໜ້າໄດ້ດົນສຸດ (ມື້) */
const MAX_REPEATS = 60;
const MAX_AHEAD_DAYS = 366;
const MAX_RANGE_DAYS = 400;
const readRange = (req) => {
    const today = (0, workCalendar_1.todayLao)();
    const from = (0, bansiHelpers_1.toDateOnly)(req.query.from) ?? (0, moment_1.default)(today).subtract(30, "days").format("YYYY-MM-DD");
    const to = (0, bansiHelpers_1.toDateOnly)(req.query.to) ?? (0, moment_1.default)(today).add(60, "days").format("YYYY-MM-DD");
    if (to < from)
        throw new meetingKit_1.MeetingError("ຊ່ວງວັນທີບໍ່ຖືກຕ້ອງ");
    if ((0, moment_1.default)(to).diff((0, moment_1.default)(from), "days") > MAX_RANGE_DAYS)
        throw new meetingKit_1.MeetingError("ຊ່ວງວັນທີຍາວເກີນໄປ (ບໍ່ເກີນ 1 ປີ)");
    return { from, to };
};
const listInclude = [
    { model: meeting_1.MeetingRoom, as: "room", attributes: ["_uuid", "name"] },
    { model: meeting_1.MeetingPerson, as: "people", separate: true, attributes: ["meeting_id", "employee_id", "required", "rsvp", "attendance", "acknowledged_at"], order: [["_uuid", "ASC"]] },
    { model: meeting_1.MeetingGuest, as: "guests", separate: true, attributes: ["_uuid", "meeting_id"] },
];
const listOrder = [["meeting_date", "ASC"], ["start_time", "ASC"], ["_uuid", "ASC"]];
/** ປະຊຸມທີ່ກ່ຽວກັບພະນັກງານຄົນນີ້ (ຖືກເຊີນ, ປະທານ, ເລຂາ, ຜູ້ນັດ) */
const myMeetings = async (me, range, extra = {}) => {
    const dates = { meeting_date: { [sequelize_1.Op.between]: [range.from, range.to] }, ...extra };
    const rows = await meeting_1.MeetingPerson.findAll({
        where: { employee_id: me },
        attributes: ["meeting_id"],
        include: [{ model: meeting_1.Meeting, as: "meeting", attributes: [], required: true, where: dates }],
        raw: true,
    });
    return meeting_1.Meeting.findAll({
        where: {
            ...dates,
            [sequelize_1.Op.or]: [{ _uuid: { [sequelize_1.Op.in]: rows.map((r) => Number(r.meeting_id)) } }, { chair_id: me }, { secretary_id: me }, { created_by_employee_id: me }],
        },
        include: listInclude,
        order: listOrder,
    });
};
/** GET /meeting/fetch — HR: ທຸກປະຊຸມຂອງບໍລິສັດໃນຊ່ວງ (ບັນຊີຂອງສາຂາ: ທີ່ມີຄົນຂອງສາຂາ) */
exports.getMeetings = (0, meetingKit_1.asHr)(async (req, res, viewer) => {
    const { from, to } = readRange(req);
    const all = await meeting_1.Meeting.findAll({ where: { meeting_date: { [sequelize_1.Op.between]: [from, to] } }, include: listInclude, order: listOrder });
    const rows = all.filter((m) => (0, meetingKit_1.concerns)(m, (m.people ?? []).map((p) => Number(p.employee_id)), viewer));
    res.status(200).json({ data: await (0, meetingKit_1.presentList)(rows, viewer), from, to, today: (0, workCalendar_1.todayLao)(), can_create: await (0, meetingKit_1.canCreate)(req, viewer) });
});
/** GET /meeting/me — ປະຊຸມຂອງຂ້ອຍໃນຊ່ວງ */
exports.getMyMeetings = (0, meetingKit_1.asMe)(async (req, res, viewer) => {
    const { from, to } = readRange(req);
    const rows = await myMeetings(viewer.employeeId, { from, to });
    res.status(200).json({ data: await (0, meetingKit_1.presentList)(rows, viewer), from, to, today: (0, workCalendar_1.todayLao)(), can_create: await (0, meetingKit_1.canCreate)(req, viewer) });
});
/** GET /meeting/me/pending — ປະຊຸມທີ່ລໍຂ້ອຍ: ຕອບຮັບ, ຂຽນບົດບັນທຶກ, ອະນຸມັດ, ຮັບຊາບ (ປ້າຍຈຳນວນໃນ "ຂອງຂ້ອຍ") */
exports.getMyPendingMeetings = (0, meetingKit_1.asMe)(async (_req, res, viewer) => {
    const today = (0, workCalendar_1.todayLao)();
    const rows = await myMeetings(viewer.employeeId, {
        from: (0, moment_1.default)(today).subtract(90, "days").format("YYYY-MM-DD"), to: (0, moment_1.default)(today).add(90, "days").format("YYYY-MM-DD"),
    }, { status: meeting_1.MEETING_ACTIVE });
    const data = (await (0, meetingKit_1.presentList)(rows, viewer)).filter((m) => m.needs.length);
    res.status(200).json({ data, total: data.length });
});
/** GET …/:id */
const getDetail = async (req, res, viewer) => {
    res.status(200).json({ data: await (0, meetingKit_1.detailOf)((0, meetingKit_1.paramId)(req), viewer) });
};
exports.getMeeting = (0, meetingKit_1.asHr)(getDetail);
exports.getMyMeeting = (0, meetingKit_1.asMe)(getDetail);
/** GET …/options — ຂໍ້ມູນຂອງຟອມນັດປະຊຸມ. ພະນັກງານທີ່ເລືອກໄດ້ (canPick): ຊື່, ຮູບ, ຕຳແໜ່ງ ເທົ່ານັ້ນ (ບໍ່ມີເບີໂທ / ເງິນເດືອນ) */
const getOptions = async (req, res, viewer) => {
    const allowed = await (0, meetingKit_1.canCreate)(req, viewer);
    const { useBranches } = await (0, workSchedule_1.hrFeatures)();
    const [rooms, employees, departments, branches, late, branchOf] = await Promise.all([
        meeting_1.MeetingRoom.findAll({ where: { status: 1 }, attributes: ["_uuid", "name", "branch_id", "seats", "note"], order: [["sort", "ASC"], ["name", "ASC"]] }),
        employee_1.default.findAll({
            where: { work_status: workCalendar_1.WORKING },
            attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "department_id", "branch_id"],
            include: [{ model: department_1.default, as: "department", attributes: ["depart_name"] }, { model: position_1.default, as: "position", attributes: ["position_name"] }],
            order: [["first_name", "ASC"], ["_uuid", "ASC"]],
        }),
        department_1.default.findAll({ attributes: ["_uuid", "depart_name"], order: [["sort", "ASC"], ["depart_code", "ASC"]] }),
        useBranches ? branch_1.default.findAll({ where: { status: 1 }, attributes: ["_uuid", "name"], order: [["sort", "ASC"], ["_uuid", "ASC"]] }) : [],
        (0, meetingKit_1.lateMinutes)(),
        (0, branchView_1.branchNamer)(),
    ]);
    const people = employees.filter((e) => (0, meetingKit_1.canPick)(viewer, e._uuid));
    // ທຸກຄົນຢູ່ແຫ່ງດຽວ (ບັນຊີຂອງສາຂາ) = ບໍ່ຕ້ອງບອກສາຂາ
    const severalBranches = new Set(people.map((e) => Number(e.branch_id) || branchScope_1.HEAD_OFFICE)).size > 1;
    res.status(200).json({
        data: {
            can_create: allowed,
            me: viewer.employeeId,
            rooms,
            employees: people.map((row) => {
                const e = row.get({ plain: true });
                return {
                    _uuid: e._uuid, emp_code: e.emp_code, first_name: e.first_name, last_name: e.last_name, profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
                    department_id: e.department_id, branch_id: e.branch_id ?? null, branch: severalBranches ? branchOf(e.branch_id) : null, department: e.department?.depart_name ?? null, position: e.position?.position_name ?? null,
                };
            }),
            departments,
            branches,
            late_minutes: late,
        },
    });
};
exports.getMeetingOptions = (0, meetingKit_1.asHr)(getOptions);
exports.getMyMeetingOptions = (0, meetingKit_1.asMe)(getOptions);
/** ຊ່ວງຈິງຂອງປະຊຸມ ທີ່ຊ້ອນກັບ slot — null = ບໍ່ຊ້ອນ (ຫຼື ປິດແລ້ວ). ປະຊຸມທີ່ກຳລັງເກີນເວລາ ນັບຮອດດຽວນີ້ */
const overlapOf = (m, { start, end }) => {
    const busy = (0, meetingKit_1.busyOf)(m);
    return busy && busy.start < end && busy.end > start ? busy : null;
};
const BUSY_FIELDS = ["_uuid", "room_id", "meeting_date", "start_time", "end_time", "started_at", "ended_at", "status"];
/** ນັດອື່ນທີ່ໃຊ້ຫ້ອງໃນເວລາດຽວກັນ (roomId null = ທຸກຫ້ອງ) */
const roomClashes = async (roomId, dates, slot, exceptIds, t) => {
    const rows = await meeting_1.Meeting.findAll({
        where: {
            room_id: roomId ?? { [sequelize_1.Op.ne]: null }, format: meeting_1.FORMAT_ROOM, status: meeting_1.MEETING_ACTIVE, ended_at: null, meeting_date: { [sequelize_1.Op.in]: dates },
            ...(exceptIds.length ? { _uuid: { [sequelize_1.Op.notIn]: exceptIds } } : {}),
        },
        attributes: BUSY_FIELDS,
        order: [["meeting_date", "ASC"], ["start_time", "ASC"]],
        transaction: t,
    });
    return rows.flatMap((m) => {
        const busy = overlapOf(m, slot);
        return busy ? [{ room_id: Number(m.room_id), meeting_date: String(m.meeting_date), start_time: busy.start, end_time: busy.end }] : [];
    });
};
/** ຫ້ອງບໍ່ຫວ່າງ = ບັນທຶກບໍ່ໄດ້. ລັອກແຖວຂອງຫ້ອງກ່ອນ — 2 ຄົນຈອງພ້ອມກັນ ໄດ້ຄົນດຽວ */
const requireFreeRoom = async (roomId, dates, slot, exceptIds, t) => {
    if (!roomId)
        return;
    const room = await meeting_1.MeetingRoom.findByPk(roomId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!room)
        throw new meetingKit_1.MeetingError("ບໍ່ພົບຫ້ອງປະຊຸມ");
    const clashes = await roomClashes(roomId, dates, slot, exceptIds, t);
    if (!clashes.length)
        return;
    const days = clashes.slice(0, 4).map((c) => `${(0, meetingKit_1.dayText)(c.meeting_date)} ${c.start_time}–${c.end_time}`).join(", ");
    throw new meetingKit_1.MeetingError(`ຫ້ອງ "${room.name}" ບໍ່ຫວ່າງ: ${days}${clashes.length > 4 ? ` ແລະ ອີກ ${clashes.length - 4} ຄັ້ງ` : ""}`);
};
/** ຄົນທີ່ຕິດ ໃນມື້ ແລະ ເວລານັ້ນ — ເຕືອນເທົ່ານັ້ນ (ຍັງນັດໄດ້). ບໍ່ບອກຊື່ປະຊຸມອື່ນ (ອາດເປັນປະຊຸມລັບ) */
const peopleConflicts = async (ids, date, slot, exceptId) => {
    if (!ids.length)
        return [];
    const [busy, leaves, sched, employees] = await Promise.all([
        meeting_1.MeetingPerson.findAll({
            where: { employee_id: { [sequelize_1.Op.in]: ids }, rsvp: { [sequelize_1.Op.notIn]: [meeting_1.RSVP_NO, meeting_1.RSVP_SUBSTITUTE] } },
            attributes: ["employee_id"],
            include: [{
                    model: meeting_1.Meeting, as: "meeting", required: true, attributes: BUSY_FIELDS,
                    where: { meeting_date: date, status: meeting_1.MEETING_ACTIVE, ended_at: null, ...(exceptId ? { _uuid: { [sequelize_1.Op.ne]: exceptId } } : {}) },
                }],
        }),
        leaveRequest_1.default.findAll({
            where: { employee_id: { [sequelize_1.Op.in]: ids }, status: 2, start_date: { [sequelize_1.Op.lte]: date }, end_date: { [sequelize_1.Op.gte]: date } },
            attributes: ["employee_id", "half_day"],
            raw: true,
        }),
        (0, workSchedule_1.loadSchedule)(date, date, ids),
        employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids } }, attributes: ["_uuid", "first_name", "last_name", "start_date", "end_date", "work_status", "branch_id", "shift_id", "attendance_mode"] }),
    ]);
    const s = (0, workCalendar_1.minutesOf)(slot.start);
    const e = (0, workCalendar_1.minutesOf)(slot.end);
    return employees.flatMap((emp) => {
        const reasons = [];
        for (const b of busy.filter((x) => Number(x.employee_id) === emp._uuid)) {
            const other = overlapOf(b.meeting, slot);
            if (other)
                reasons.push({ type: "meeting", text: `ມີປະຊຸມອື່ນ ${other.start}–${other.end}` });
        }
        const plan = (0, workSchedule_1.planOf)(sched, emp, date);
        const leave = leaves.find((l) => Number(l.employee_id) === emp._uuid);
        if (leave) {
            const half = Number(leave.half_day) || 0;
            const duty = half ? (0, workCalendar_1.dutyWindowOf)(plan.rules, half) : null;
            if (!duty || s < duty.s || e > duty.e)
                reasons.push({ type: "leave", text: half === 1 ? "ລາເຄິ່ງເຊົ້າ" : half === 2 ? "ລາເຄິ່ງບ່າຍ" : "ລາພັກ" });
        }
        else if (!plan.workday) {
            // ວັນພັກທົ່ວບໍລິສັດ ບອກເທື່ອດຽວຢູ່ holiday — ບໍ່ຊ້ຳທຸກຄົນ
            if (!plan.holiday)
                reasons.push({ type: "off", text: "ມື້ພັກ" });
        }
        else {
            const blocks = (0, workSchedule_1.blocksOf)(plan);
            const inside = blocks.some((b) => s >= b.s && e <= b.e);
            if (blocks.length && !inside)
                reasons.push({ type: "hours", text: "ນອກເວລາເຮັດວຽກ" });
        }
        return reasons.length ? [{ employee_id: emp._uuid, name: (0, meetingKit_1.fullName)(emp), reasons }] : [];
    });
};
/** ເວລາຂອງຟອມ → { date, start, end } ທີ່ກວດແລ້ວ */
const readSlot = (body) => {
    const date = (0, bansiHelpers_1.toDateOnly)(body.meeting_date);
    const start = String(body.start_time ?? "").slice(0, 5);
    const end = String(body.end_time ?? "").slice(0, 5);
    if (!date)
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກວັນທີປະຊຸມ");
    if (!workCalendar_1.HHMM.test(start) || !workCalendar_1.HHMM.test(end))
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກເວລາເລີ່ມ ແລະ ເວລາສິ້ນສຸດ");
    if (end <= start)
        throw new meetingKit_1.MeetingError("ເວລາສິ້ນສຸດຕ້ອງຫຼັງເວລາເລີ່ມ");
    return { date, start, end };
};
const readRepeat = (body, date) => {
    if (!body.repeat_rule)
        return null;
    const rule = String(body.repeat_rule);
    if (!meeting_1.REPEAT_RULES.includes(rule))
        throw new meetingKit_1.MeetingError("ຮູບແບບນັດຊ້ຳບໍ່ຖືກຕ້ອງ");
    const until = (0, bansiHelpers_1.toDateOnly)(body.repeat_until);
    if (!until || until <= date)
        throw new meetingKit_1.MeetingError("ນັດຊ້ຳ: ກະລຸນາເລືອກວັນທີສິ້ນສຸດ ຫຼັງວັນປະຊຸມ");
    if ((0, moment_1.default)(until).diff((0, moment_1.default)(date), "days") > MAX_AHEAD_DAYS)
        throw new meetingKit_1.MeetingError("ນັດຊ້ຳລ່ວງໜ້າໄດ້ບໍ່ເກີນ 1 ປີ");
    return { rule, until };
};
/**
 * ວັນທີທັງໝົດຂອງນັດຊ້ຳ. ຂ້າມວັນພັກລັດຖະການ; "ທຸກມື້" ຂ້າມມື້ພັກປະຈຳອາທິດຂອງບໍລິສັດນຳ. ມື້ທຳອິດບໍ່ຂ້າມ (ຜູ້ນັດເລືອກເອງ)
 * ທຸກເດືອນ: ວັນທີ 31 → ມື້ສຸດທ້າຍຂອງເດືອນທີ່ສັ້ນກວ່າ
 */
const repeatDates = async (date, repeat) => {
    if (!repeat)
        return { dates: [date], skipped: [] };
    const [holidays, company] = await Promise.all([(0, workCalendar_1.holidaysBetween)(date, repeat.until), (0, workCalendar_1.findCompany)()]);
    const daysOff = repeat.rule === "daily" ? (0, workCalendar_1.workRulesOf)(company).daysOff : [];
    const unit = repeat.rule === "daily" ? "days" : repeat.rule === "weekly" ? "weeks" : "months";
    const dates = [date];
    const skipped = [];
    for (let i = 1;; i++) {
        const next = (0, moment_1.default)(date).add(i, unit);
        const day = next.format("YYYY-MM-DD");
        if (day > repeat.until)
            break;
        if (holidays.has(day))
            skipped.push(day);
        else if (!daysOff.includes(next.day()))
            dates.push(day);
        if (dates.length > MAX_REPEATS)
            throw new meetingKit_1.MeetingError(`ນັດຊ້ຳໄດ້ບໍ່ເກີນ ${MAX_REPEATS} ຄັ້ງ — ເລືອກວັນທີສິ້ນສຸດໃຫ້ໃກ້ກວ່ານີ້`);
    }
    return { dates, skipped };
};
/**
 * POST …/check { id?, meeting_date, start_time, end_time, room_id, employee_ids, repeat_rule?, repeat_until? } —
 * holiday ຊື່ວັນພັກ, busy_rooms ຫ້ອງທີ່ບໍ່ຫວ່າງໃນເວລານັ້ນ, room_dates ມື້ທີ່ຫ້ອງທີ່ເລືອກບໍ່ຫວ່າງ, people ຄົນທີ່ຕິດ, dates ມື້ຂອງນັດຊ້ຳ
 */
const check = async (req, res, viewer) => {
    const body = req.body || {};
    const { date, start, end } = readSlot(body);
    const id = (0, meetingKit_1.numberId)(body.id);
    const already = id ? (await (0, meetingKit_1.findMeeting)(id, viewer, "manage")).people.map((p) => Number(p.employee_id)) : [];
    if (!id && !(await (0, meetingKit_1.canCreate)(req, viewer)))
        throw new meetingKit_1.MeetingError("ທ່ານບໍ່ມີສິດນັດປະຊຸມ", 403);
    const roomId = (0, meetingKit_1.numberId)(body.room_id);
    const ids = (0, meetingKit_1.idList)(body.employee_ids).filter((x) => (0, meetingKit_1.canPick)(viewer, x, already)).slice(0, MAX_PEOPLE);
    const { dates, skipped } = await repeatDates(date, readRepeat(body, date));
    const [holidays, taken, clashes, people] = await Promise.all([
        (0, workCalendar_1.holidaysBetween)(date, date),
        roomClashes(null, [date], { start, end }, id ? [id] : []),
        roomId ? roomClashes(roomId, dates, { start, end }, id ? [id] : []) : [],
        peopleConflicts(ids, date, { start, end }, id),
    ]);
    res.status(200).json({
        data: {
            holiday: holidays.get(date) ?? null,
            busy_rooms: taken.map(({ room_id, start_time, end_time }) => ({ room_id, start_time, end_time })),
            room_dates: clashes.map(({ room_id: _room, ...slot }) => slot),
            people,
            dates,
            skipped,
        },
    });
};
exports.checkMeeting = (0, meetingKit_1.asHr)(check);
exports.checkMyMeeting = (0, meetingKit_1.asMe)(check);
/** body → ຄ່າທີ່ກວດແລ້ວ; keepIds = ຄົນທີ່ຢູ່ໃນນັດຢູ່ແລ້ວ (ລາອອກແລ້ວກໍ່ຍັງຢູ່ໄດ້), keepRoom = ຫ້ອງເດີມ (ປິດໄປແລ້ວກໍ່ໃຊ້ຕໍ່ໄດ້) */
const readMeeting = async (body, viewer, keepIds = [], keepRoom = null) => {
    const title = (0, meetingKit_1.text)(body.title, 200);
    if (!title)
        throw new meetingKit_1.MeetingError("ກະລຸນາປ້ອນຫົວຂໍ້ປະຊຸມ");
    const { date, start, end } = readSlot(body);
    const kind = String(body.kind ?? "general");
    if (!meeting_1.MEETING_KINDS.includes(kind))
        throw new meetingKit_1.MeetingError("ປະເພດການປະຊຸມບໍ່ຖືກຕ້ອງ");
    const format = Number(body.format ?? meeting_1.FORMAT_ROOM);
    if (![meeting_1.FORMAT_ROOM, meeting_1.FORMAT_ONLINE, meeting_1.FORMAT_OUTSIDE].includes(format))
        throw new meetingKit_1.MeetingError("ຮູບແບບການປະຊຸມບໍ່ຖືກຕ້ອງ");
    const roomId = format === meeting_1.FORMAT_ROOM ? (0, meetingKit_1.numberId)(body.room_id) : null;
    if (roomId) {
        const room = await meeting_1.MeetingRoom.findByPk(roomId, { attributes: ["status"] });
        if (!room || (Number(room.status) !== 1 && roomId !== keepRoom))
            throw new meetingKit_1.MeetingError("ບໍ່ພົບຫ້ອງປະຊຸມທີ່ເລືອກ");
    }
    const place = format === meeting_1.FORMAT_ONLINE ? null : (0, meetingKit_1.text)(body.place, 255);
    if (format === meeting_1.FORMAT_OUTSIDE && !place)
        throw new meetingKit_1.MeetingError("ກະລຸນາປ້ອນສະຖານທີ່ປະຊຸມ");
    if (format === meeting_1.FORMAT_ROOM && !roomId && !place)
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກຫ້ອງປະຊຸມ");
    const link = format === meeting_1.FORMAT_ONLINE ? (0, meetingKit_1.text)(body.link, 500) : null;
    if (link && !/^https?:\/\/\S+$/i.test(link))
        throw new meetingKit_1.MeetingError("ລິ້ງປະຊຸມຕ້ອງເລີ່ມດ້ວຍ https://");
    const chairId = (0, meetingKit_1.numberId)(body.chair_id);
    if (!chairId)
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກປະທານ");
    const secretaryId = (0, meetingKit_1.numberId)(body.secretary_id);
    if (secretaryId === chairId)
        throw new meetingKit_1.MeetingError("ປະທານ ແລະ ເລຂາ ຕ້ອງເປັນຄົນລະຄົນ");
    // ປະທານ ແລະ ເລຂາ ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມສະເໝີ
    const people = new Map([[chairId, { employee_id: chairId, required: true }]]);
    if (secretaryId)
        people.set(secretaryId, { employee_id: secretaryId, required: true });
    for (const p of Array.isArray(body.people) ? body.people : []) {
        const employeeId = (0, meetingKit_1.numberId)(p?.employee_id);
        if (employeeId && !people.has(employeeId))
            people.set(employeeId, { employee_id: employeeId, required: p.required !== false && Number(p.required ?? 1) !== 0 });
    }
    const guests = [];
    for (const g of Array.isArray(body.guests) ? body.guests : []) {
        const name = (0, meetingKit_1.text)(g?.name, 150);
        if (name)
            guests.push({ _uuid: (0, meetingKit_1.numberId)(g._uuid), name, organization: (0, meetingKit_1.text)(g.organization, 150), phone: (0, meetingKit_1.text)(g.phone, 30) });
    }
    if (people.size + guests.length < 2)
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກຜູ້ເຂົ້າຮ່ວມຢ່າງໜ້ອຍ 1 ຄົນ ນອກຈາກປະທານ");
    if (people.size > MAX_PEOPLE)
        throw new meetingKit_1.MeetingError(`ຜູ້ເຂົ້າຮ່ວມໄດ້ບໍ່ເກີນ ${MAX_PEOPLE} ຄົນ`);
    if (guests.length > MAX_GUESTS)
        throw new meetingKit_1.MeetingError(`ແຂກພາຍນອກໄດ້ບໍ່ເກີນ ${MAX_GUESTS} ຄົນ`);
    const agenda = [];
    for (const a of Array.isArray(body.agenda) ? body.agenda : []) {
        const name = (0, meetingKit_1.text)(a?.title, 255);
        if (!name)
            continue;
        const minutes = (0, meetingKit_1.numberId)(a.minutes);
        if (minutes && minutes > 600)
            throw new meetingKit_1.MeetingError("ເວລາຂອງວາລະບໍ່ເກີນ 600 ນາທີ");
        agenda.push({ _uuid: (0, meetingKit_1.numberId)(a._uuid), title: name, presenter_id: (0, meetingKit_1.numberId)(a.presenter_id), minutes });
    }
    if (agenda.length > MAX_AGENDA)
        throw new meetingKit_1.MeetingError(`ວາລະໄດ້ບໍ່ເກີນ ${MAX_AGENDA} ຂໍ້`);
    const ids = [...new Set([...people.keys(), ...agenda.flatMap((a) => a.presenter_id ?? [])])];
    (0, meetingKit_1.requirePickable)(viewer, ids, keepIds, "ທ່ານເຊີນໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ");
    const employees = await employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids } }, attributes: ["_uuid", "first_name", "work_status"] });
    if (employees.length !== ids.length)
        throw new meetingKit_1.MeetingError("ບໍ່ພົບພະນັກງານບາງຄົນ");
    const resigned = employees.find((e) => Number(e.work_status) !== workCalendar_1.WORKING && !keepIds.includes(e._uuid));
    if (resigned)
        throw new meetingKit_1.MeetingError(`${resigned.first_name} ລາອອກແລ້ວ — ເຊີນບໍ່ໄດ້`);
    return {
        values: {
            title, detail: (0, meetingKit_1.text)(body.detail, 5000), kind, format, room_id: roomId, place, link, start_time: start, end_time: end,
            is_private: body.is_private === true || Number(body.is_private) === 1 ? 1 : 0, chair_id: chairId, secretary_id: secretaryId,
        },
        date,
        people: [...people.values()],
        guests,
        agenda,
    };
};
const agendaRow = (meetingId, a, sort) => ({ meeting_id: meetingId, title: a.title, presenter_id: a.presenter_id, minutes: a.minutes, sort });
/** POST /meeting/create, POST /meeting/me — + repeat_rule, repeat_until ສຳລັບນັດຊ້ຳ */
const create = async (req, res, viewer) => {
    if (!(await (0, meetingKit_1.canCreate)(req, viewer)))
        throw new meetingKit_1.MeetingError("ນັດປະຊຸມໄດ້ສະເພາະ HR ແລະ ຜູ້ທີ່ມີລູກທີມ", 403);
    const body = req.body || {};
    const input = await readMeeting(body, viewer);
    const repeat = readRepeat(body, input.date);
    const { dates, skipped } = await repeatDates(input.date, repeat);
    const now = new Date();
    const rows = await (0, meetingKit_1.inTransaction)(async (t) => {
        await requireFreeRoom(input.values.room_id, dates, { start: input.values.start_time, end: input.values.end_time }, [], t);
        const meetings = await meeting_1.Meeting.bulkCreate(dates.map((meeting_date) => ({
            ...input.values, meeting_date, repeat_rule: repeat && dates.length > 1 ? repeat.rule : null,
            createdbyid: viewer.userId, created_by_employee_id: viewer.employeeId,
        })), { transaction: t });
        if (meetings.length > 1) {
            await meeting_1.Meeting.update({ series_id: meetings[0]._uuid }, { where: { _uuid: { [sequelize_1.Op.in]: meetings.map((m) => m._uuid) } }, transaction: t });
        }
        await meeting_1.MeetingPerson.bulkCreate(meetings.flatMap((m) => input.people.map((p) => {
            // ປະທານ ແລະ ຜູ້ນັດ ບໍ່ຕ້ອງຕອບຮັບນັດຂອງຕົນເອງ
            const sure = p.employee_id === input.values.chair_id || p.employee_id === viewer.employeeId;
            return { meeting_id: m._uuid, employee_id: p.employee_id, required: p.required ? 1 : 0, rsvp: sure ? meeting_1.RSVP_YES : meeting_1.RSVP_NONE, rsvp_at: sure ? now : null };
        })), { transaction: t });
        if (input.guests.length)
            await meeting_1.MeetingGuest.bulkCreate(meetings.flatMap((m) => input.guests.map(({ _uuid: _id, ...g }) => ({ meeting_id: m._uuid, ...g }))), { transaction: t });
        if (input.agenda.length)
            await meeting_1.MeetingAgenda.bulkCreate(meetings.flatMap((m) => input.agenda.map((a, i) => agendaRow(m._uuid, a, i))), { transaction: t });
        for (const m of meetings)
            await (0, meetingKit_1.logMeeting)(m._uuid, "create", viewer, null, t);
        return meetings;
    });
    const first = rows[0];
    // ບັນທຶກປະຊຸມທີ່ຜ່ານມາແລ້ວ = ບໍ່ຕ້ອງເຊີນ
    const next = rows.find((m) => (0, meetingKit_1.stillOn)(m, now));
    if (next) {
        const room = input.values.room_id ? await meeting_1.MeetingRoom.findByPk(input.values.room_id, { attributes: ["name"] }) : null;
        await (0, meetingKit_1.notifyPeople)(next, input.people.map((p) => p.employee_id), viewer, "ທ່ານຖືກເຊີນເຂົ້າປະຊຸມ 📅", [
            first.title, (0, meetingKit_1.whenText)(next, room?.name), rows.length > 1 ? `${REPEAT_TEXT[repeat.rule]} — ທັງໝົດ ${rows.length} ຄັ້ງ` : null, `ນັດໂດຍ ${viewer.name}`,
        ]);
    }
    res.status(200).json({
        message: rows.length > 1 ? `ນັດປະຊຸມແລ້ວ ${rows.length} ຄັ້ງ${skipped.length ? ` (ຂ້າມວັນພັກ ${skipped.length} ມື້)` : ""}` : "ນັດປະຊຸມແລ້ວ",
        data: await (0, meetingKit_1.detailOf)(first._uuid, viewer),
    });
};
const REPEAT_TEXT = { daily: "ທຸກມື້", weekly: "ທຸກອາທິດ", monthly: "ທຸກເດືອນ" };
exports.createMeeting = (0, meetingKit_1.asHr)(create);
exports.createMyMeeting = (0, meetingKit_1.asMe)(create);
/** ນັດຊ້ຳຕັ້ງແຕ່ຄັ້ງນີ້ໄປ ທີ່ຍັງແກ້ໄດ້ (ບໍ່ຍົກເລີກ, ຍັງບໍ່ໄດ້ເປີດປະຊຸມ) */
const targetsOf = async (meeting, scope, t) => {
    if (scope !== "following" || !meeting.series_id)
        return [meeting];
    const later = await meeting_1.Meeting.findAll({
        where: { series_id: meeting.series_id, _uuid: { [sequelize_1.Op.ne]: meeting._uuid }, meeting_date: { [sequelize_1.Op.gt]: meeting.meeting_date }, status: meeting_1.MEETING_ACTIVE, minutes_status: meeting_1.MINUTES_DRAFT, started_at: null },
        order: [["meeting_date", "ASC"]],
        transaction: t,
    });
    return [meeting, ...later];
};
const hasRecords = async (meetingId, t) => (await meeting_1.MeetingNote.count({ where: { meeting_id: meetingId }, transaction: t })) > 0
    || (await meeting_1.MeetingAction.count({ where: { meeting_id: meetingId }, transaction: t })) > 0
    || (await meeting_1.MeetingAgenda.count({ where: { meeting_id: meetingId, notes: { [sequelize_1.Op.ne]: null } }, transaction: t })) > 0;
/** ບັນທຶກລາຍຊື່ຄົນໃໝ່ — ຄືນ { added, removed, stay }. ເອົາຄົນອອກ = ເອົາຄົນແທນຂອງລາວອອກນຳ */
const syncPeople = async (meetingId, wanted, viewer, t) => {
    const rows = await meeting_1.MeetingPerson.findAll({ where: { meeting_id: meetingId }, transaction: t });
    const want = new Map(wanted.map((p) => [p.employee_id, p]));
    const removed = [];
    const stay = [];
    for (const row of rows) {
        const p = want.get(Number(row.employee_id));
        const replaces = Number(row.substitute_for) || null;
        if (p) {
            stay.push(p.employee_id);
            // ຄົນແທນທີ່ຖືກເຊີນໂດຍກົງ = ຜູ້ເຂົ້າຮ່ວມທຳມະດາ
            await row.update({ required: p.required ? 1 : 0, ...(replaces ? { substitute_for: null } : {}) }, { transaction: t });
        }
        else if (replaces && want.has(replaces)) {
            stay.push(Number(row.employee_id));
        }
        else {
            removed.push(Number(row.employee_id));
            await row.destroy({ transaction: t });
        }
    }
    const have = new Set(rows.map((r) => Number(r.employee_id)));
    const added = wanted.filter((p) => !have.has(p.employee_id));
    if (added.length) {
        await meeting_1.MeetingPerson.bulkCreate(added.map((p) => ({
            meeting_id: meetingId, employee_id: p.employee_id, required: p.required ? 1 : 0, ...(p.employee_id === viewer.employeeId ? { rsvp: meeting_1.RSVP_YES, rsvp_at: new Date() } : {}),
        })), { transaction: t });
    }
    return { added: added.map((p) => p.employee_id), removed, stay };
};
/** ແກ້ / ເພີ່ມ / ລຶບ ຕາມລາຍການໃໝ່; ແຖວທີ່ມີບົດບັນທຶກແລ້ວ ລຶບບໍ່ໄດ້ */
const syncAgenda = async (meetingId, agenda, t) => {
    const rows = await meeting_1.MeetingAgenda.findAll({ where: { meeting_id: meetingId }, transaction: t });
    const byId = new Map(rows.map((r) => [r._uuid, r]));
    const keep = new Set();
    for (const [sort, a] of agenda.entries()) {
        const row = a._uuid ? byId.get(a._uuid) : undefined;
        if (row) {
            keep.add(row._uuid);
            await row.update({ title: a.title, presenter_id: a.presenter_id, minutes: a.minutes, sort }, { transaction: t });
        }
        else {
            await meeting_1.MeetingAgenda.create(agendaRow(meetingId, a, sort), { transaction: t });
        }
    }
    for (const row of rows) {
        if (keep.has(row._uuid))
            continue;
        const where = { meeting_id: meetingId, agenda_id: row._uuid };
        if (row.notes || (await meeting_1.MeetingNote.count({ where, transaction: t })) || (await meeting_1.MeetingAction.count({ where, transaction: t }))) {
            throw new meetingKit_1.MeetingError(`ລຶບວາລະ "${row.title}" ບໍ່ໄດ້ — ມີບົດບັນທຶກແລ້ວ`);
        }
        await row.destroy({ transaction: t });
    }
};
const syncGuests = async (meetingId, guests, t) => {
    const rows = await meeting_1.MeetingGuest.findAll({ where: { meeting_id: meetingId }, transaction: t });
    const byId = new Map(rows.map((r) => [r._uuid, r]));
    const keep = new Set();
    for (const { _uuid, ...g } of guests) {
        const row = _uuid ? byId.get(_uuid) : undefined;
        if (row) {
            keep.add(row._uuid);
            await row.update(g, { transaction: t });
        }
        else
            await meeting_1.MeetingGuest.create({ meeting_id: meetingId, ...g }, { transaction: t });
    }
    for (const row of rows) {
        if (keep.has(row._uuid))
            continue;
        if (await meeting_1.MeetingNote.count({ where: { meeting_id: meetingId, guest_id: row._uuid }, transaction: t })) {
            throw new meetingKit_1.MeetingError(`ລຶບແຂກ "${row.name}" ບໍ່ໄດ້ — ມີຄວາມຄິດເຫັນໃນບົດບັນທຶກແລ້ວ`);
        }
        await row.destroy({ transaction: t });
    }
};
/** ປ່ຽນເວລາ = ຄຳຕອບເກົ່າໃຊ້ບໍ່ໄດ້: ຖາມໃໝ່ ແລະ ເອົາຄົນແທນອອກ */
const askAgain = async (meeting, viewer, t) => {
    const substitutes = await meeting_1.MeetingPerson.findAll({ where: { meeting_id: meeting._uuid, substitute_for: { [sequelize_1.Op.ne]: null } }, transaction: t });
    for (const row of substitutes)
        await row.destroy({ transaction: t });
    const sure = [Number(meeting.chair_id), ...(viewer.employeeId ? [viewer.employeeId] : [])];
    await meeting_1.MeetingPerson.update({ rsvp: meeting_1.RSVP_NONE, rsvp_note: null, rsvp_at: null, substitute_id: null, attendance: meeting_1.ATTEND_NONE }, { where: { meeting_id: meeting._uuid, employee_id: { [sequelize_1.Op.notIn]: sure } }, transaction: t });
    return substitutes.map((s) => Number(s.employee_id));
};
/** PUT …/:id { …ຟອມ, scope: "one" | "following" } — ແຈ້ງຄົນເກົ່າ ເມື່ອເວລາ / ບ່ອນ ປ່ຽນ, ເຊີນຄົນໃໝ່, ແຈ້ງຄົນທີ່ເອົາອອກ */
const update = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const body = req.body || {};
    const before = await (0, meetingKit_1.findMeeting)(id, viewer, "manage");
    const input = await readMeeting(body, viewer, before.people.map((p) => Number(p.employee_id)), before.meeting.room_id);
    const now = new Date();
    const result = await (0, meetingKit_1.inTransaction)(async (t) => {
        const { meeting, rights } = await (0, meetingKit_1.findMeeting)(id, viewer, "manage", t);
        (0, meetingKit_1.requireEditable)(meeting, rights);
        const targets = await targetsOf(meeting, body.scope, t);
        const shift = (0, moment_1.default)(input.date).diff((0, moment_1.default)(String(meeting.meeting_date)), "days");
        const dateOf = (m) => (0, moment_1.default)(String(m.meeting_date)).add(shift, "days").format("YYYY-MM-DD");
        const movedOf = (m) => shift !== 0 || m.start_time !== input.values.start_time || m.end_time !== input.values.end_time;
        if (targets.some((m) => m.started_at && movedOf(m)))
            throw new meetingKit_1.MeetingError("ເປີດປະຊຸມແລ້ວ — ປ່ຽນວັນ ຫຼື ເວລານັດບໍ່ໄດ້ (ເວລາຈິງ ແກ້ຕອນປິດປະຊຸມ)");
        // ກວດຫ້ອງສະເພາະນັດທີ່ ເວລາ / ຫ້ອງ ປ່ຽນ — ປະຊຸມກ່ອນໜ້າທີ່ເກີນເວລາ ບໍ່ກີດການແກ້ຫົວຂໍ້ ຫຼື ລາຍຊື່
        const rebooked = targets.filter((m) => movedOf(m) || Number(m.room_id ?? 0) !== Number(input.values.room_id ?? 0));
        if (rebooked.length)
            await requireFreeRoom(input.values.room_id, rebooked.map(dateOf), { start: input.values.start_time, end: input.values.end_time }, targets.map((m) => m._uuid), t);
        const timeChanged = shift !== 0 || meeting.start_time !== input.values.start_time || meeting.end_time !== input.values.end_time;
        const placeChanged = ["format", "room_id", "place", "link"].some((key) => (meeting[key] ?? null) !== (input.values[key] ?? null));
        let first = { added: [], removed: [], stay: [] };
        for (const m of targets) {
            const own = m._uuid === meeting._uuid;
            // ນັດຄັ້ງອື່ນທີ່ມີບົດບັນທຶກແລ້ວ: ປ່ຽນສະເພາະຂໍ້ມູນນັດ, ບໍ່ແຕະວາລະ
            const recorded = !own && (await hasRecords(m._uuid, t));
            const moved = movedOf(m);
            await m.update({ ...input.values, meeting_date: dateOf(m), updatedAt: now }, { transaction: t });
            const asked = moved && (0, meetingKit_1.stillOn)(m, now) ? await askAgain(m, viewer, t) : [];
            const people = await syncPeople(m._uuid, input.people, viewer, t);
            if (own) {
                first = { ...people, removed: [...people.removed, ...asked.filter((x) => !people.added.includes(x))] };
                await syncGuests(m._uuid, input.guests, t);
                await syncAgenda(m._uuid, input.agenda, t);
            }
            else if (!recorded) {
                await meeting_1.MeetingGuest.destroy({ where: { meeting_id: m._uuid }, transaction: t });
                await meeting_1.MeetingAgenda.destroy({ where: { meeting_id: m._uuid }, transaction: t });
                if (input.guests.length)
                    await meeting_1.MeetingGuest.bulkCreate(input.guests.map(({ _uuid: _id, ...g }) => ({ meeting_id: m._uuid, ...g })), { transaction: t });
                if (input.agenda.length)
                    await meeting_1.MeetingAgenda.bulkCreate(input.agenda.map((a, i) => agendaRow(m._uuid, a, i)), { transaction: t });
            }
            await (0, meetingKit_1.logMeeting)(m._uuid, "update", viewer, timeChanged || placeChanged ? (0, meetingKit_1.whenText)(m, null) : null, t);
        }
        return { meeting, timeChanged, placeChanged, count: targets.length, ...first };
    });
    const { meeting, timeChanged, placeChanged, count, added, removed, stay } = result;
    if ((0, meetingKit_1.stillOn)(meeting, now)) {
        const room = meeting.room_id ? await meeting_1.MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
        const when = (0, meetingKit_1.whenText)(meeting, room?.name);
        const more = count > 1 ? `ລວມທັງນັດຄັ້ງຕໍ່ໄປ (${count} ຄັ້ງ)` : null;
        await (0, meetingKit_1.notifyPeople)(meeting, added, viewer, "ທ່ານຖືກເຊີນເຂົ້າປະຊຸມ 📅", [meeting.title, when, more, `ນັດໂດຍ ${viewer.name}`]);
        await (0, meetingKit_1.notifyPeople)(meeting, removed, viewer, "ທ່ານບໍ່ຕ້ອງເຂົ້າປະຊຸມນີ້ແລ້ວ", [meeting.title, when, more]);
        if (timeChanged || placeChanged) {
            await (0, meetingKit_1.notifyPeople)(meeting, stay, viewer, timeChanged ? "ນັດປະຊຸມປ່ຽນເວລາ ⏰" : "ນັດປະຊຸມປ່ຽນບ່ອນ 📍", [
                meeting.title, when, more, timeChanged ? "ກະລຸນາຕອບຮັບໃໝ່" : null,
            ]);
        }
    }
    res.status(200).json({ message: count > 1 ? `ແກ້ໄຂນັດແລ້ວ ${count} ຄັ້ງ` : "ແກ້ໄຂນັດແລ້ວ", data: await (0, meetingKit_1.detailOf)(id, viewer) });
};
exports.updateMeeting = (0, meetingKit_1.asHr)(update);
exports.updateMyMeeting = (0, meetingKit_1.asMe)(update);
/** PUT …/:id/cancel { reason, scope } — ບໍ່ລຶບ: ຍັງເຫັນໃນປະຫວັດ; ຫ້ອງຫວ່າງຄືນ */
const cancel = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const reason = (0, meetingKit_1.text)(req.body?.reason, 500);
    if (!reason)
        throw new meetingKit_1.MeetingError("ກະລຸນາບອກເຫດຜົນທີ່ຍົກເລີກ");
    const { meeting, count, people, tell } = await (0, meetingKit_1.inTransaction)(async (t) => {
        const found = await (0, meetingKit_1.findMeeting)(id, viewer, "manage", t);
        (0, meetingKit_1.requireEditable)(found.meeting, found.rights);
        const tell = (0, meetingKit_1.stillOn)(found.meeting);
        const targets = await targetsOf(found.meeting, req.body?.scope, t);
        for (const m of targets) {
            await m.update({ status: meeting_1.MEETING_CANCELLED, cancel_note: reason, updatedAt: new Date() }, { transaction: t });
            await (0, meetingKit_1.logMeeting)(m._uuid, "cancel", viewer, reason, t);
        }
        return { meeting: found.meeting, count: targets.length, people: found.people.map((p) => Number(p.employee_id)), tell };
    });
    if (tell) {
        const room = meeting.room_id ? await meeting_1.MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
        await (0, meetingKit_1.notifyPeople)(meeting, people, viewer, "ຍົກເລີກການປະຊຸມ ❌", [
            meeting.title, (0, meetingKit_1.whenText)(meeting, room?.name), count > 1 ? `ລວມທັງນັດຄັ້ງຕໍ່ໄປ (${count} ຄັ້ງ)` : null, `ເຫດຜົນ: ${reason}`,
        ]);
    }
    res.status(200).json({ message: count > 1 ? `ຍົກເລີກແລ້ວ ${count} ຄັ້ງ` : "ຍົກເລີກການປະຊຸມແລ້ວ", data: await (0, meetingKit_1.detailOf)(id, viewer) });
};
exports.cancelMeeting = (0, meetingKit_1.asHr)(cancel);
exports.cancelMyMeeting = (0, meetingKit_1.asMe)(cancel);
// ================= ຄຳຕອບຂອງຜູ້ຖືກເຊີນ
const RSVP_TEXT = { [meeting_1.RSVP_YES]: "ຈະເຂົ້າຮ່ວມ ✅", [meeting_1.RSVP_NO]: "ເຂົ້າຮ່ວມບໍ່ໄດ້ ❌", [meeting_1.RSVP_SUBSTITUTE]: "ສົ່ງຄົນແທນ 🔁" };
/**
 * PUT /meeting/me/:id/rsvp { answer: 1 ເຂົ້າ | 2 ບໍ່ໄດ້ | 3 ສົ່ງຄົນແທນ, note, substitute_id } — ກ່ອນປະຊຸມຈົບ.
 * ນັດຊ້ຳ: "ເຂົ້າ" = ຮັບທຸກຄັ້ງທີ່ຍັງບໍ່ໄດ້ຕອບ; "ບໍ່ໄດ້" ແລະ "ສົ່ງຄົນແທນ" = ສະເພາະຄັ້ງນີ້
 */
exports.answerMyMeeting = (0, meetingKit_1.asMe)(async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const answer = Number(req.body?.answer);
    const note = (0, meetingKit_1.text)(req.body?.note, 255);
    if (![meeting_1.RSVP_YES, meeting_1.RSVP_NO, meeting_1.RSVP_SUBSTITUTE].includes(answer))
        throw new meetingKit_1.MeetingError("ຄຳຕອບບໍ່ຖືກຕ້ອງ");
    if (answer !== meeting_1.RSVP_YES && !note)
        throw new meetingKit_1.MeetingError("ກະລຸນາບອກເຫດຜົນ");
    const { meeting, dropped, substitute, others } = await (0, meetingKit_1.inTransaction)(async (t) => {
        const { meeting, people } = await (0, meetingKit_1.findMeeting)(id, viewer, "view", t);
        const mine = people.find((p) => Number(p.employee_id) === viewer.employeeId);
        if (!mine)
            throw new meetingKit_1.MeetingError("ທ່ານບໍ່ໄດ້ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມ", 403);
        if (Number(meeting.status) !== meeting_1.MEETING_ACTIVE)
            throw new meetingKit_1.MeetingError("ປະຊຸມນີ້ຖືກຍົກເລີກແລ້ວ");
        if (!(0, meetingKit_1.stillOn)(meeting))
            throw new meetingKit_1.MeetingError("ປະຊຸມຈົບແລ້ວ — ປ່ຽນຄຳຕອບບໍ່ໄດ້");
        // ເລຂາໝາຍ ມາ / ຊ້າ / ຂາດ ແລ້ວ — ຄຳຕອບໃໝ່ບໍ່ໃຫ້ໄປລ້າງ (ລາ = ໝາຍເອງຈາກຄຳຕອບ "ໄປບໍ່ໄດ້", ປ່ຽນໄດ້)
        if (![meeting_1.ATTEND_NONE, meeting_1.ATTEND_LEAVE].includes(Number(mine.attendance)))
            throw new meetingKit_1.MeetingError("ໝາຍການເຂົ້າປະຊຸມແລ້ວ — ປ່ຽນຄຳຕອບບໍ່ໄດ້");
        if (Number(meeting.chair_id) === viewer.employeeId && answer === meeting_1.RSVP_SUBSTITUTE)
            throw new meetingKit_1.MeetingError("ປະທານສົ່ງຄົນແທນບໍ່ໄດ້ — ໃຫ້ແກ້ນັດ ແລະ ປ່ຽນປະທານ");
        // ຄົນແທນທີ່ເຄີຍສົ່ງ ອອກກ່ອນ
        const old = people.find((p) => Number(p.substitute_for) === viewer.employeeId);
        let substitute = null;
        if (answer === meeting_1.RSVP_SUBSTITUTE) {
            if (mine.substitute_for)
                throw new meetingKit_1.MeetingError("ທ່ານມາແທນຄົນອື່ນ — ສົ່ງຕໍ່ໃຫ້ຄົນອື່ນບໍ່ໄດ້");
            const substituteId = (0, meetingKit_1.numberId)(req.body?.substitute_id);
            if (substituteId)
                (0, meetingKit_1.requirePickable)(viewer, [substituteId], [], "ສົ່ງຄົນແທນໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ");
            substitute = substituteId ? await employee_1.default.findOne({ where: { _uuid: substituteId, work_status: workCalendar_1.WORKING }, transaction: t }) : null;
            if (!substitute)
                throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກຄົນແທນ");
            if (people.some((p) => Number(p.employee_id) === substitute._uuid && p !== old))
                throw new meetingKit_1.MeetingError(`${(0, meetingKit_1.fullName)(substitute)} ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມຢູ່ແລ້ວ`);
        }
        const dropped = old && Number(old.employee_id) !== substitute?._uuid ? Number(old.employee_id) : null;
        if (dropped)
            await old.destroy({ transaction: t });
        if (substitute && Number(old?.employee_id) !== substitute._uuid) {
            await meeting_1.MeetingPerson.create({ meeting_id: id, employee_id: substitute._uuid, required: mine.required, substitute_for: viewer.employeeId }, { transaction: t });
        }
        await mine.update({
            rsvp: answer, rsvp_note: answer === meeting_1.RSVP_YES ? null : note, rsvp_at: new Date(), substitute_id: substitute?._uuid ?? null,
            // ແຈ້ງແລ້ວວ່າບໍ່ມາ = ລາ (ບໍ່ແມ່ນຂາດ); ເລຂາປ່ຽນໄດ້ ຖ້າມາແທ້
            attendance: answer === meeting_1.RSVP_YES ? meeting_1.ATTEND_NONE : meeting_1.ATTEND_LEAVE, check_in_at: null,
        }, { transaction: t });
        let others = 0;
        if (answer === meeting_1.RSVP_YES && meeting.series_id) {
            const rest = await meeting_1.Meeting.findAll({
                where: { series_id: meeting.series_id, status: meeting_1.MEETING_ACTIVE, _uuid: { [sequelize_1.Op.ne]: id }, meeting_date: { [sequelize_1.Op.gte]: (0, workCalendar_1.todayLao)() } }, attributes: ["_uuid"], raw: true, transaction: t,
            });
            [others] = await meeting_1.MeetingPerson.update({ rsvp: meeting_1.RSVP_YES, rsvp_at: new Date() }, {
                where: { meeting_id: { [sequelize_1.Op.in]: rest.map((m) => m._uuid) }, employee_id: viewer.employeeId, rsvp: meeting_1.RSVP_NONE }, transaction: t,
            });
        }
        return { meeting, dropped, substitute, others };
    });
    const room = meeting.room_id ? await meeting_1.MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
    const when = (0, meetingKit_1.whenText)(meeting, room?.name);
    await (0, meetingKit_1.notifyPeople)(meeting, [meeting.secretary_id ?? meeting.chair_id], viewer, `${viewer.name} ${RSVP_TEXT[answer]}`, [
        meeting.title, others ? `${when} + ອີກ ${others} ຄັ້ງຂອງນັດຊ້ຳ` : when, substitute ? `ຄົນແທນ: ${(0, meetingKit_1.fullName)(substitute)}` : null, answer === meeting_1.RSVP_YES ? null : `ເຫດຜົນ: ${note}`,
    ]);
    if (substitute)
        await (0, meetingKit_1.notifyPeople)(meeting, [substitute._uuid], viewer, `ທ່ານເຂົ້າປະຊຸມແທນ ${viewer.name} 📅`, [meeting.title, when, `ເຫດຜົນ: ${note}`]);
    if (dropped)
        await (0, meetingKit_1.notifyPeople)(meeting, [dropped], viewer, "ທ່ານບໍ່ຕ້ອງເຂົ້າປະຊຸມນີ້ແລ້ວ", [meeting.title, when]);
    res.status(200).json({ message: others ? `ຕອບຮັບແລ້ວ ${others + 1} ຄັ້ງ` : "ບັນທຶກຄຳຕອບແລ້ວ", data: await (0, meetingKit_1.detailOf)(id, viewer) });
});
/** PUT /meeting/me/:id/ack — ຮັບຊາບບົດບັນທຶກທີ່ອະນຸມັດແລ້ວ */
exports.acknowledgeMyMeeting = (0, meetingKit_1.asMe)(async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const { meeting, people } = await (0, meetingKit_1.findMeeting)(id, viewer);
    const mine = people.find((p) => Number(p.employee_id) === viewer.employeeId);
    if (!mine)
        throw new meetingKit_1.MeetingError("ທ່ານບໍ່ໄດ້ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມ", 403);
    if (Number(meeting.minutes_status) !== meeting_1.MINUTES_APPROVED)
        throw new meetingKit_1.MeetingError("ບົດບັນທຶກຍັງບໍ່ທັນອະນຸມັດ");
    if (!mine.acknowledged_at)
        await mine.update({ acknowledged_at: new Date() });
    res.status(200).json({ message: "ຮັບຊາບແລ້ວ", data: await (0, meetingKit_1.detailOf)(id, viewer) });
});
