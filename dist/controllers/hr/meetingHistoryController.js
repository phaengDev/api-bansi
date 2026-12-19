"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMyMeetingHistory = void 0;
const sequelize_1 = require("sequelize");
const meeting_1 = require("../../models/meeting");
const moment_1 = __importDefault(require("moment"));
const meetingKit_1 = require("./meetingKit");
const workCalendar_1 = require("./workCalendar");
const NOTE_RESOLUTION = 2;
/** ປີນີ້: ລວມນັດທີ່ຈະມາເຖິງ ລ່ວງໜ້າເທົ່ານີ້ (ຂ້າມປີໄດ້) */
const AHEAD_DAYS = 90;
/**
 * GET /meeting/me/history?year=YYYY — ປະຫວັດການປະຊຸມຂອງຂ້ອຍ (ໂປຣໄຟລ໌ໃນແອັບ): ທຸກນັດທີ່ຖືກເຊີນໃນປີ (ບໍ່ລວມທີ່ຍົກເລີກ) ໃໝ່ສຸດກ່ອນ;
 * ປີນີ້ລວມນັດທີ່ກຳລັງປະຊຸມ ແລະ ຈະມາເຖິງ (ລ່ວງໜ້າ 90 ມື້) — state ບອກວ່າຈົບແລ້ວບໍ. ຈົບແລ້ວ: ເຂົ້າຮ່ວມບໍ (ການເຂົ້າທີ່ເລຂາໝາຍ, ເວລາມາ, ຄຳຕອບ + ເຫດຜົນ) ແລະ ໄດ້ເຮັດຫຍັງ (ນຳສະເໜີວາລະ, ຄວາມຄິດເຫັນ / ມະຕິ, ວຽກທີ່ໄດ້ຮັບມອບ).
 * ຄວາມຄິດເຫັນ ແລະ ວຽກ ນັບສະເພາະນັດທີ່ບົດບັນທຶກອອກແລ້ວ (ຄືກັບສິດເບິ່ງບົດບັນທຶກ) — ລາຍລະອຽດເຕັມ = GET /meeting/me/:id
 */
exports.getMyMeetingHistory = (0, meetingKit_1.asMe)(async (req, res, viewer) => {
    const me = viewer.employeeId;
    const today = (0, workCalendar_1.todayLao)();
    const thisYear = Number(today.slice(0, 4));
    const year = Number(req.query.year ?? thisYear);
    if (!Number.isInteger(year) || year < 2000 || year > thisYear)
        throw new meetingKit_1.MeetingError("ປີບໍ່ຖືກຕ້ອງ");
    const from = `${year}-01-01`;
    const to = year === thisYear ? (0, moment_1.default)(today).add(AHEAD_DAYS, "days").format("YYYY-MM-DD") : `${year}-12-31`;
    const mine = await meeting_1.MeetingPerson.findAll({
        where: { employee_id: me },
        include: [{
                model: meeting_1.Meeting, as: "meeting", required: true,
                where: { meeting_date: { [sequelize_1.Op.between]: [from, to] }, status: meeting_1.MEETING_ACTIVE },
                include: [{ model: meeting_1.MeetingRoom, as: "room", attributes: ["_uuid", "name"] }],
            }],
    });
    const now = new Date();
    const rows = mine
        .filter((p) => p.meeting)
        .sort((a, b) => `${b.meeting.meeting_date} ${b.meeting.start_time}`.localeCompare(`${a.meeting.meeting_date} ${a.meeting.start_time}`));
    const ids = rows.map((p) => Number(p.meeting_id));
    const minutesIds = rows.filter((p) => (0, meetingKit_1.rightsOf)(p.meeting, [me], viewer).minutes).map((p) => Number(p.meeting_id));
    const none = Promise.resolve([]);
    const [presented, notes, actions, people] = await Promise.all([
        ids.length ? meeting_1.MeetingAgenda.findAll({ where: { meeting_id: { [sequelize_1.Op.in]: ids }, presenter_id: me }, attributes: ["meeting_id"], raw: true }) : none,
        minutesIds.length ? meeting_1.MeetingNote.findAll({ where: { meeting_id: { [sequelize_1.Op.in]: minutesIds }, employee_id: me }, attributes: ["meeting_id", "kind"], raw: true }) : none,
        minutesIds.length ? meeting_1.MeetingAction.findAll({ where: { meeting_id: { [sequelize_1.Op.in]: minutesIds } }, attributes: ["meeting_id", "assignee_ids"], raw: true }) : none,
        (0, meetingKit_1.peopleById)(rows.flatMap((p) => [p.meeting.chair_id, p.substitute_for])),
    ]);
    const countBy = (list, keep = () => true) => {
        const counts = new Map();
        for (const row of list)
            if (keep(row))
                counts.set(Number(row.meeting_id), (counts.get(Number(row.meeting_id)) ?? 0) + 1);
        return counts;
    };
    const presentedBy = countBy(presented);
    const opinionsBy = countBy(notes, (n) => Number(n.kind) !== NOTE_RESOLUTION);
    const resolutionsBy = countBy(notes, (n) => Number(n.kind) === NOTE_RESOLUTION);
    const tasksBy = countBy(actions, (a) => (0, meetingKit_1.idsOf)(a.assignee_ids).includes(me));
    const data = rows.map((p) => {
        const m = p.meeting;
        const id = Number(m._uuid);
        const rights = (0, meetingKit_1.rightsOf)(m, [me], viewer);
        const chair = people.get(Number(m.chair_id));
        const needs = (0, meetingKit_1.needsOf)(m, [p], viewer, now).filter((need) => need === "rsvp" || need === "ack");
        return {
            _uuid: id,
            title: m.title,
            format: m.format,
            room_name: m.room?.name ?? null,
            place: m.place,
            meeting_date: String(m.meeting_date),
            start_time: m.start_time,
            end_time: m.end_time,
            actual_start: (0, workCalendar_1.clockOf)(m.started_at),
            actual_end: (0, workCalendar_1.clockOf)(m.ended_at),
            is_private: Number(m.is_private) === 1,
            series_id: m.series_id,
            chair_id: m.chair_id,
            chair: chair ? { _uuid: chair._uuid, first_name: chair.first_name, last_name: chair.last_name } : null,
            state: (0, meetingKit_1.stateOf)(m, now),
            minutes_status: Number(m.minutes_status),
            my_role: rights.chair ? "chair" : rights.secretary ? "secretary" : "member",
            my_rsvp: Number(p.rsvp),
            my_rsvp_note: p.rsvp_note,
            my_attendance: Number(p.attendance),
            my_check_in: (0, workCalendar_1.clockOf)(p.check_in_at),
            substitute_for: p.substitute_for ? (0, meetingKit_1.fullName)(people.get(Number(p.substitute_for))) || null : null,
            acknowledged: !!p.acknowledged_at,
            minutes_out: rights.minutes && Number(m.minutes_status) === meeting_1.MINUTES_APPROVED,
            presented: presentedBy.get(id) ?? 0,
            opinions: opinionsBy.get(id) ?? 0,
            resolutions: resolutionsBy.get(id) ?? 0,
            tasks: tasksBy.get(id) ?? 0,
            needs,
        };
    });
    // ສະຫຼຸບການເຂົ້າ ນັບແຕ່ນັດທີ່ເລີ່ມແລ້ວ (ກຳລັງປະຊຸມ / ຈົບແລ້ວ)
    const started = rows.filter((p) => ["live", "ended"].includes((0, meetingKit_1.stateOf)(p.meeting, now)));
    const count = (...values) => started.filter((p) => values.includes(Number(p.attendance))).length;
    res.status(200).json({
        data,
        year,
        summary: {
            total: started.length,
            upcoming: rows.length - started.length,
            on_time: count(meeting_1.ATTEND_ON_TIME),
            late: count(meeting_1.ATTEND_LATE),
            absent: count(meeting_1.ATTEND_ABSENT),
            leave: count(meeting_1.ATTEND_LEAVE),
            unmarked: count(meeting_1.ATTEND_NONE),
        },
        from,
        to,
    });
});
