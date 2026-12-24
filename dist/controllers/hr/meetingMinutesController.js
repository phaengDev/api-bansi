"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteMyMeetingFile = exports.deleteMeetingFile = exports.downloadMyMeetingFile = exports.downloadMeetingFile = exports.uploadMyMeetingFiles = exports.uploadMeetingFiles = exports.reopenMyMeeting = exports.reopenMeeting = exports.returnMyMeeting = exports.returnMeeting = exports.approveMyMeeting = exports.approveMeeting = exports.submitMyMeeting = exports.submitMeeting = exports.deleteMyMeetingAction = exports.deleteMeetingAction = exports.addMyMeetingAction = exports.addMeetingAction = exports.deleteMyMeetingNote = exports.deleteMeetingNote = exports.updateMyMeetingNote = exports.updateMeetingNote = exports.addMyMeetingNote = exports.addMeetingNote = exports.saveMyMeetingMinutes = exports.saveMeetingMinutes = exports.setMyMeetingAttendance = exports.setMeetingAttendance = exports.endMyMeeting = exports.endMeeting = exports.startMyMeeting = exports.startMeeting = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const sequelize_1 = require("sequelize");
const meeting_1 = require("../../models/meeting");
const hrHelpers_1 = require("./hrHelpers");
const meetingKit_1 = require("./meetingKit");
const workCalendar_1 = require("./workCalendar");
const taskController_1 = require("./taskController");
/**
 * ໃນ ແລະ ຫຼັງ ການປະຊຸມ (/meeting/me… ແລະ /meeting… ຄືກັນ — meetingKit):
 * - PUT …/:id/start { force }                                  ເປີດປະຊຸມ (ກ່ອນ / ຊ້າກວ່າເວລານັດ ກໍ່ໄດ້) ຫຼື ປະຊຸມຕໍ່ ຫຼັງກົດປິດ
 * - PUT …/:id/end { start_time, end_time }                     ປິດປະຊຸມ ຫຼື ແກ້ເວລາຈິງ
 * - PUT …/:id/attendance { people: [{ employee_id, attendance }], guests: [{ _uuid, attended }] }
 * - PUT …/:id/minutes { summary, agenda: [{ _uuid, notes }] }   ບັນທຶກເປັນໄລຍະ
 * - POST …/:id/note, PUT / DELETE …/:id/note/:noteId            ຄວາມຄິດເຫັນ / ມະຕິ (+ ຜົນລົງຄະແນນ)
 * - POST …/:id/action, DELETE …/:id/action/:actionId            ວຽກ → ກະດານ ມອບໝາຍວຽກ ທັນທີ
 * - PUT …/:id/submit → approve | return { note } → reopen { note }   ອະນຸມັດແລ້ວ = ລັອກ, ຜູ້ເຂົ້າຮ່ວມເຫັນ ແລະ ກົດຮັບຊາບ
 * - POST …/:id/file, GET …/file/:id, DELETE …/file/:id          ເອກະສານ (ບໍ່ມີ URL ສາທາລະນະ)
 */
const MAX_FILES = 20;
const MAX_NOTES = 200;
const MAX_ACTIONS = 50;
const MAX_VOTES = 1000;
/** ກວດສິດ + ຍັງແກ້ໄດ້ ແລ້ວຄືນປະຊຸມ (ລັອກແຖວ ເມື່ອຢູ່ໃນ transaction) */
const editable = async (id, viewer, t) => {
    const found = await (0, meetingKit_1.findMeeting)(id, viewer, "manage", t);
    (0, meetingKit_1.requireEditable)(found.meeting, found.rights);
    return found;
};
const done = async (res, id, viewer, message) => {
    res.status(200).json({ message, data: await (0, meetingKit_1.detailOf)(id, viewer) });
};
// ================= ເປີດ / ປິດ ປະຊຸມ
/**
 * ເປີດປະຊຸມ: ສະເພາະມື້ຂອງນັດ, ບໍ່ຈຳກັດວ່າກ່ອນ ຫຼື ຫຼັງເວລານັດ. ປິດໄປແລ້ວ (ມື້ດຽວກັນ) = ປະຊຸມຕໍ່, ເວລາເປີດເກົ່າຄືເກົ່າ.
 * ຜູ້ກົດເປີດ (ຖ້າຢູ່ໃນລາຍຊື່) = ມາແລ້ວ ຕົງເວລາ. ຫ້ອງຍັງມີປະຊຸມອື່ນເປີດຢູ່ = 409 → ໜ້າເວັບຖາມ ແລ້ວສົ່ງ force (ບໍ່ບອກຊື່ປະຊຸມນັ້ນ — ອາດເປັນປະຊຸມລັບ)
 */
const start = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const { meeting, people, resumed } = await (0, meetingKit_1.inTransaction)(async (t) => {
        const { meeting, people } = await editable(id, viewer, t);
        if (Number(meeting.minutes_status) !== meeting_1.MINUTES_DRAFT)
            throw new meetingKit_1.MeetingError("ບົດບັນທຶກສົ່ງແລ້ວ — ເປີດປະຊຸມຄືນບໍ່ໄດ້");
        const day = String(meeting.meeting_date);
        const resumed = !!meeting.ended_at;
        if (meeting.started_at && !resumed)
            throw new meetingKit_1.MeetingError("ປະຊຸມນີ້ເປີດຢູ່ແລ້ວ");
        if (day > (0, workCalendar_1.todayLao)())
            throw new meetingKit_1.MeetingError(`ນັດນີ້ແມ່ນວັນທີ ${(0, meetingKit_1.dayText)(day)} — ຖ້າຈະປະຊຸມມື້ນີ້ ໃຫ້ແກ້ວັນທີຂອງນັດກ່ອນ`);
        if (day < (0, workCalendar_1.todayLao)() || (!resumed && !(0, meetingKit_1.canStartNow)(meeting)))
            throw new meetingKit_1.MeetingError(`ນັດນີ້ແມ່ນວັນທີ ${(0, meetingKit_1.dayText)(day)} — ຜ່ານໄປແລ້ວ, ໃຫ້ໃສ່ເວລາຈິງແທນ`);
        if (meeting.room_id && Number(meeting.format) === meeting_1.FORMAT_ROOM && req.body?.force !== true) {
            const others = await meeting_1.Meeting.findAll({
                where: { room_id: meeting.room_id, format: meeting_1.FORMAT_ROOM, status: meeting_1.MEETING_ACTIVE, _uuid: { [sequelize_1.Op.ne]: id }, started_at: { [sequelize_1.Op.ne]: null }, ended_at: null }, transaction: t,
            });
            const busy = others.find((m) => (0, meetingKit_1.stateOf)(m) === "live");
            if (busy)
                throw new meetingKit_1.MeetingError(`ຫ້ອງນີ້ຍັງມີປະຊຸມອື່ນເປີດຢູ່ (ເປີດແຕ່ ${(0, workCalendar_1.clockOf)(busy.started_at)})`, 409);
        }
        const now = new Date();
        await meeting.update(resumed ? { ended_at: null, updatedAt: now } : { started_at: now, updatedAt: now }, { transaction: t });
        const mine = viewer.employeeId ? people.find((p) => Number(p.employee_id) === viewer.employeeId) : null;
        if (!resumed && mine && [meeting_1.ATTEND_NONE, meeting_1.ATTEND_LEAVE].includes(Number(mine.attendance))) {
            await mine.update({
                attendance: meeting_1.ATTEND_ON_TIME, check_in_at: now, ...(Number(mine.rsvp) === meeting_1.RSVP_NONE ? { rsvp: meeting_1.RSVP_YES, rsvp_at: now } : {}),
            }, { transaction: t });
        }
        await (0, meetingKit_1.logMeeting)(id, resumed ? "resume" : "start", viewer, resumed ? null : `ເວລານັດ ${meeting.start_time}`, t);
        return { meeting, people, resumed };
    });
    if (!resumed) {
        const room = meeting.room_id ? await meeting_1.MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
        const coming = people.filter((p) => ![meeting_1.RSVP_NO, meeting_1.RSVP_SUBSTITUTE].includes(Number(p.rsvp))).map((p) => p.employee_id);
        await (0, meetingKit_1.notifyPeople)(meeting, coming, viewer, "ເປີດປະຊຸມແລ້ວ 🔔", [meeting.title, `${(0, workCalendar_1.clockOf)(meeting.started_at)} · ${(0, meetingKit_1.placeOf)(meeting, room?.name)}`, meeting.link]);
    }
    await done(res, id, viewer, resumed ? "ປະຊຸມຕໍ່ແລ້ວ" : "ເປີດປະຊຸມແລ້ວ");
};
exports.startMeeting = (0, meetingKit_1.asHr)(start);
exports.startMyMeeting = (0, meetingKit_1.asMe)(start);
/** "HH:mm" ຂອງມື້ປະຊຸມ — ເວລາປິດທີ່ບໍ່ຫຼັງເວລາເປີດ = ຂ້າມທ່ຽງຄືນ (ບໍ່ເກີນ 12 ຊົ່ວໂມງ) */
const OVERNIGHT_MS = 12 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const readClock = (value, day, label) => {
    if (value === undefined || value === null || value === "")
        return null;
    const clock = String(value).slice(0, 5);
    if (!workCalendar_1.HHMM.test(clock))
        throw new meetingKit_1.MeetingError(`${label}ບໍ່ຖືກຕ້ອງ`);
    return (0, workCalendar_1.atLao)(day, clock);
};
/**
 * ປິດປະຊຸມ { start_time?, end_time? } ("HH:mm" ຈິງ — ບໍ່ສົ່ງ = ເວລາທີ່ກົດເປີດ ແລະ ດຽວນີ້). ໃຊ້ແກ້ເວລາຈິງຫຼັງປິດ
 * ແລະ ບັນທຶກຍ້ອນຫຼັງເມື່ອລືມກົດເປີດ / ປິດ (ຕ້ອງໃສ່ເວລາເອງ) ໄດ້ນຳ ຈົນກວ່າຈະສົ່ງບົດບັນທຶກ
 */
const end = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const { meeting, closed } = await (0, meetingKit_1.inTransaction)(async (t) => {
        const { meeting } = await editable(id, viewer, t);
        if (Number(meeting.minutes_status) !== meeting_1.MINUTES_DRAFT)
            throw new meetingKit_1.MeetingError("ບົດບັນທຶກສົ່ງແລ້ວ — ແກ້ເວລາປະຊຸມບໍ່ໄດ້");
        const now = new Date();
        if (!meeting.started_at && now < (0, meetingKit_1.startOf)(meeting))
            throw new meetingKit_1.MeetingError("ຍັງບໍ່ໄດ້ເປີດປະຊຸມ");
        const day = String(meeting.meeting_date);
        const from = readClock(req.body?.start_time, day, "ເວລາເປີດ") ?? (meeting.started_at ? new Date(meeting.started_at) : null);
        if (!from)
            throw new meetingKit_1.MeetingError("ກະລຸນາໃສ່ເວລາທີ່ເປີດປະຊຸມຈິງ");
        const typed = readClock(req.body?.end_time, day, "ເວລາປິດ");
        const to = typed ?? (meeting.ended_at ? new Date(meeting.ended_at) : (0, meetingKit_1.stateOf)(meeting, now) === "live" ? now : null);
        if (!to)
            throw new meetingKit_1.MeetingError("ກະລຸນາໃສ່ເວລາທີ່ປິດປະຊຸມຈິງ");
        if (typed && typed <= from) {
            to.setTime(to.getTime() + DAY_MS);
            if (to.getTime() - from.getTime() > OVERNIGHT_MS)
                throw new meetingKit_1.MeetingError("ເວລາປິດຕ້ອງຫຼັງເວລາເປີດ");
        }
        if (to < from)
            throw new meetingKit_1.MeetingError("ເວລາປິດຕ້ອງຫຼັງເວລາເປີດ");
        if (to > now)
            throw new meetingKit_1.MeetingError("ເວລາປິດຕ້ອງບໍ່ເກີນເວລານີ້");
        const closed = !meeting.ended_at;
        await meeting.update({ started_at: from, ended_at: to, updatedAt: now }, { transaction: t });
        await (0, meetingKit_1.logMeeting)(id, closed ? "end" : "time", viewer, `${(0, workCalendar_1.clockOf)(from)}–${(0, workCalendar_1.clockOf)(to)}`, t);
        return { meeting, closed };
    });
    if (closed) {
        await (0, meetingKit_1.notifyPeople)(meeting, [meeting.secretary_id ?? meeting.chair_id], viewer, "ປິດປະຊຸມແລ້ວ 📝", [
            `${meeting.title} · ${(0, workCalendar_1.clockOf)(meeting.started_at)}–${(0, workCalendar_1.clockOf)(meeting.ended_at)}`, "ກວດບົດບັນທຶກ ແລ້ວສົ່ງໃຫ້ປະທານອະນຸມັດ",
        ]);
    }
    await done(res, id, viewer, closed ? "ປິດປະຊຸມແລ້ວ" : "ແກ້ເວລາປະຊຸມແລ້ວ");
};
exports.endMeeting = (0, meetingKit_1.asHr)(end);
exports.endMyMeeting = (0, meetingKit_1.asMe)(end);
// ================= ການເຂົ້າປະຊຸມ
const setAttendance = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const now = new Date();
    await (0, meetingKit_1.inTransaction)(async (t) => {
        const { meeting, people } = await editable(id, viewer, t);
        if (!(0, meetingKit_1.checkInOpen)(meeting, now))
            throw new meetingKit_1.MeetingError("ໝາຍການເຂົ້າປະຊຸມໄດ້ ຕັ້ງແຕ່ 1 ຊົ່ວໂມງກ່ອນເວລານັດ ຫຼື ຫຼັງເປີດປະຊຸມ");
        // ເກັບເວລາມາຮອດ ສະເພາະຕອນທີ່ໝາຍກ່ອນປິດປະຊຸມ (ໝາຍຍ້ອນຫຼັງ = ບໍ່ຮູ້ເວລາແທ້)
        const live = (0, meetingKit_1.stillOn)(meeting, now);
        const byId = new Map(people.map((p) => [Number(p.employee_id), p]));
        for (const item of Array.isArray(req.body?.people) ? req.body.people : []) {
            const row = byId.get(Number(item?.employee_id));
            const attendance = Number(item?.attendance);
            if (!row)
                throw new meetingKit_1.MeetingError("ບໍ່ພົບຜູ້ເຂົ້າຮ່ວມບາງຄົນ");
            if (!meeting_1.ATTEND_STATUSES.includes(attendance))
                throw new meetingKit_1.MeetingError("ສະຖານະການເຂົ້າບໍ່ຖືກຕ້ອງ");
            if (Number(row.attendance) === attendance)
                continue;
            const here = attendance === meeting_1.ATTEND_ON_TIME || attendance === meeting_1.ATTEND_LATE;
            await row.update({ attendance, check_in_at: here ? row.check_in_at ?? (live ? now : null) : null }, { transaction: t });
        }
        for (const item of Array.isArray(req.body?.guests) ? req.body.guests : []) {
            const attended = item?.attended === null || item?.attended === undefined ? null : item.attended === true || Number(item.attended) === 1 ? 1 : 0;
            await meeting_1.MeetingGuest.update({ attended }, { where: { _uuid: (0, meetingKit_1.numberId)(item?._uuid) ?? 0, meeting_id: id }, transaction: t });
        }
    });
    await done(res, id, viewer, "ບັນທຶກການເຂົ້າປະຊຸມແລ້ວ");
};
exports.setMeetingAttendance = (0, meetingKit_1.asHr)(setAttendance);
exports.setMyMeetingAttendance = (0, meetingKit_1.asMe)(setAttendance);
// ================= ບົດບັນທຶກ
const saveMinutes = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    await (0, meetingKit_1.inTransaction)(async (t) => {
        const { meeting } = await editable(id, viewer, t);
        if ("summary" in (req.body ?? {}))
            await meeting.update({ summary: (0, meetingKit_1.text)(req.body.summary, 20000), updatedAt: new Date() }, { transaction: t });
        for (const item of Array.isArray(req.body?.agenda) ? req.body.agenda : []) {
            await meeting_1.MeetingAgenda.update({ notes: (0, meetingKit_1.text)(item?.notes, 20000) }, { where: { _uuid: (0, meetingKit_1.numberId)(item?._uuid) ?? 0, meeting_id: id }, transaction: t });
        }
    });
    res.status(200).json({ message: "ບັນທຶກແລ້ວ" });
};
exports.saveMeetingMinutes = (0, meetingKit_1.asHr)(saveMinutes);
exports.saveMyMeetingMinutes = (0, meetingKit_1.asMe)(saveMinutes);
const vote = (value) => {
    if (value === null || value === undefined || value === "")
        return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > MAX_VOTES)
        throw new meetingKit_1.MeetingError("ຈຳນວນຄະແນນສຽງບໍ່ຖືກຕ້ອງ");
    return n;
};
const agendaOf = async (meetingId, value) => {
    const agendaId = (0, meetingKit_1.numberId)(value);
    if (agendaId && !(await meeting_1.MeetingAgenda.count({ where: { _uuid: agendaId, meeting_id: meetingId } })))
        throw new meetingKit_1.MeetingError("ບໍ່ພົບວາລະ");
    return agendaId;
};
/** ຄວາມຄິດເຫັນ (ຜູ້ສະເໜີ ຕ້ອງຢູ່ໃນປະຊຸມ) ຫຼື ມະຕິ (+ ຜົນລົງຄະແນນ) */
const readNote = async (body, meetingId, people) => {
    const kind = Number(body?.kind);
    if (![meeting_1.NOTE_OPINION, meeting_1.NOTE_RESOLUTION].includes(kind))
        throw new meetingKit_1.MeetingError("ປະເພດບັນທຶກບໍ່ຖືກຕ້ອງ");
    const content = (0, meetingKit_1.text)(body.body, 5000);
    if (!content)
        throw new meetingKit_1.MeetingError(kind === meeting_1.NOTE_OPINION ? "ກະລຸນາປ້ອນຄວາມຄິດເຫັນ" : "ກະລຸນາປ້ອນມະຕິ");
    const employeeId = (0, meetingKit_1.numberId)(body.employee_id);
    const guestId = employeeId ? null : (0, meetingKit_1.numberId)(body.guest_id);
    if (employeeId && !people.some((p) => Number(p.employee_id) === employeeId))
        throw new meetingKit_1.MeetingError("ຜູ້ສະເໜີບໍ່ໄດ້ຢູ່ໃນປະຊຸມນີ້");
    if (guestId && !(await meeting_1.MeetingGuest.count({ where: { _uuid: guestId, meeting_id: meetingId } })))
        throw new meetingKit_1.MeetingError("ບໍ່ພົບແຂກ");
    if (kind === meeting_1.NOTE_OPINION && !employeeId && !guestId)
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກຜູ້ສະເໜີ");
    const votes = kind === meeting_1.NOTE_RESOLUTION
        ? { vote_yes: vote(body.vote_yes), vote_no: vote(body.vote_no), vote_abstain: vote(body.vote_abstain) }
        : { vote_yes: null, vote_no: null, vote_abstain: null };
    return { agenda_id: await agendaOf(meetingId, body.agenda_id), kind, body: content, employee_id: employeeId, guest_id: guestId, ...votes };
};
const addNote = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const { people } = await editable(id, viewer);
    const values = await readNote(req.body, id, people);
    if ((await meeting_1.MeetingNote.count({ where: { meeting_id: id } })) >= MAX_NOTES)
        throw new meetingKit_1.MeetingError(`ບັນທຶກໄດ້ບໍ່ເກີນ ${MAX_NOTES} ຂໍ້`);
    await meeting_1.MeetingNote.create({ meeting_id: id, ...values });
    await done(res, id, viewer, "ບັນທຶກແລ້ວ");
};
exports.addMeetingNote = (0, meetingKit_1.asHr)(addNote);
exports.addMyMeetingNote = (0, meetingKit_1.asMe)(addNote);
const findNote = async (req, meetingId) => {
    const row = await meeting_1.MeetingNote.findOne({ where: { _uuid: (0, meetingKit_1.paramId)(req, "noteId"), meeting_id: meetingId } });
    if (!row)
        throw new meetingKit_1.MeetingError("ບໍ່ພົບບັນທຶກ", 404);
    return row;
};
const editNote = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const { people } = await editable(id, viewer);
    const row = await findNote(req, id);
    await row.update({ ...(await readNote(req.body, id, people)), updatedAt: new Date() });
    await done(res, id, viewer, "ແກ້ໄຂແລ້ວ");
};
exports.updateMeetingNote = (0, meetingKit_1.asHr)(editNote);
exports.updateMyMeetingNote = (0, meetingKit_1.asMe)(editNote);
const removeNote = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    await editable(id, viewer);
    await (await findNote(req, id)).destroy();
    await done(res, id, viewer, "ລຶບແລ້ວ");
};
exports.deleteMeetingNote = (0, meetingKit_1.asHr)(removeNote);
exports.deleteMyMeetingNote = (0, meetingKit_1.asMe)(removeNote);
// ================= ວຽກທີ່ມອບໝາຍ → ກະດານວຽກ
/** { title, assignee_ids (ຄົນທຳອິດ = ຫົວໜ້າວຽກ), due_date, agenda_id, detail } */
const addAction = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const body = req.body || {};
    if (!body.due_date)
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກກຳນົດສົ່ງ");
    const agendaId = await agendaOf(id, body.agenda_id);
    const by = { user_id: viewer.userId, employee_id: viewer.employeeId };
    const { task, added } = await (0, meetingKit_1.inTransaction)(async (t) => {
        const { meeting, people } = await editable(id, viewer, t);
        (0, meetingKit_1.requirePickable)(viewer, (0, meetingKit_1.idList)(body.assignee_ids), people.map((p) => Number(p.employee_id)), "ມອບໝາຍວຽກໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ ແລະ ຄົນໃນປະຊຸມ");
        if ((await meeting_1.MeetingAction.count({ where: { meeting_id: id }, transaction: t })) >= MAX_ACTIONS)
            throw new meetingKit_1.MeetingError(`ມອບໝາຍວຽກໄດ້ບໍ່ເກີນ ${MAX_ACTIONS} ວຽກຕໍ່ປະຊຸມ`);
        // ກະດານວຽກເຫັນໄດ້ໂດຍ HR — ບໍ່ໃສ່ຫົວຂໍ້ຂອງປະຊຸມລັບ
        const source = Number(meeting.is_private) === 1 ? `ຈາກປະຊຸມ ${(0, meetingKit_1.dayText)(String(meeting.meeting_date))}` : `ຈາກປະຊຸມ: ${meeting.title} (${(0, meetingKit_1.dayText)(String(meeting.meeting_date))})`;
        const input = await (0, taskController_1.createLinkedTask)({
            title: body.title, detail: [(0, meetingKit_1.text)(body.detail, 4000), source].filter(Boolean).join("\n\n"), due_date: body.due_date,
            assignee_ids: body.assignee_ids, lead_id: Array.isArray(body.assignee_ids) ? body.assignee_ids[0] : null, priority: 2,
        }, by, t);
        if ("error" in input)
            throw new meetingKit_1.MeetingError(input.error);
        const ids = [input.leadId, ...input.assigneeIds.filter((x) => x !== input.leadId)];
        await meeting_1.MeetingAction.create({ meeting_id: id, agenda_id: agendaId, task_id: input.task._uuid, title: input.task.title, assignee_ids: ids.join(","), due_date: input.task.due_date }, { transaction: t });
        return input;
    });
    await (0, taskController_1.notifyAssigned)(task, added, viewer.userId, viewer.name);
    await done(res, id, viewer, `ມອບໝາຍວຽກແລ້ວ — ແຈ້ງເຕືອນ ${added.length} ຄົນ`);
};
exports.addMeetingAction = (0, meetingKit_1.asHr)(addAction);
exports.addMyMeetingAction = (0, meetingKit_1.asMe)(addAction);
const removeAction = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    await (0, meetingKit_1.inTransaction)(async (t) => {
        await editable(id, viewer, t);
        const row = await meeting_1.MeetingAction.findOne({ where: { _uuid: (0, meetingKit_1.paramId)(req, "actionId"), meeting_id: id }, transaction: t });
        if (!row)
            throw new meetingKit_1.MeetingError("ບໍ່ພົບວຽກ", 404);
        if (row.task_id)
            await (0, taskController_1.archiveLinkedTask)(Number(row.task_id), { user_id: viewer.userId, employee_id: viewer.employeeId }, t);
        await row.destroy({ transaction: t });
    });
    await done(res, id, viewer, "ເອົາວຽກອອກແລ້ວ (ວຽກໃນກະດານຖືກເກັບເຂົ້າຄັງ)");
};
exports.deleteMeetingAction = (0, meetingKit_1.asHr)(removeAction);
exports.deleteMyMeetingAction = (0, meetingKit_1.asMe)(removeAction);
// ================= ສົ່ງ → ອະນຸມັດ → ເປີດຄືນ
/** ກ່ອນສົ່ງ / ອະນຸມັດ: ປິດປະຊຸມແລ້ວ, ໝາຍການເຂົ້າຄົບ (ຄົນທີ່ຕ້ອງເຂົ້າ), ມີເນື້ອໃນ */
const requireComplete = async (meeting, people) => {
    if (!(0, meetingKit_1.isOver)(meeting))
        throw new meetingKit_1.MeetingError(meeting.started_at ? "ຍັງບໍ່ໄດ້ປິດປະຊຸມ — ກົດ ປິດປະຊຸມ ກ່ອນ" : "ຍັງບໍ່ໄດ້ເປີດປະຊຸມ");
    const unmarked = people.filter((p) => Number(p.required) === 1 && Number(p.attendance) === meeting_1.ATTEND_NONE).length;
    if (unmarked)
        throw new meetingKit_1.MeetingError(`ຍັງບໍ່ໄດ້ໝາຍການເຂົ້າປະຊຸມ ${unmarked} ຄົນ`);
    const where = { meeting_id: meeting._uuid };
    const written = !!meeting.summary
        || (await meeting_1.MeetingAgenda.count({ where: { ...where, notes: { [sequelize_1.Op.ne]: null } } })) > 0
        || (await meeting_1.MeetingNote.count({ where })) > 0 || (await meeting_1.MeetingAction.count({ where })) > 0;
    if (!written)
        throw new meetingKit_1.MeetingError("ຍັງບໍ່ມີເນື້ອໃນບົດບັນທຶກ");
};
const approveNow = async (meeting, people, viewer, res) => {
    await requireComplete(meeting, people);
    const id = meeting._uuid;
    const now = new Date();
    await (0, meetingKit_1.inTransaction)(async (t) => {
        await meeting.update({
            minutes_status: meeting_1.MINUTES_APPROVED, approved_at: now, approved_by: viewer.name, return_note: null,
            ...(meeting.submitted_at ? {} : { submitted_at: now, submitted_by: viewer.name }), updatedAt: now,
        }, { transaction: t });
        // ປະທານ, ເລຂາ ແລະ ຜູ້ອະນຸມັດ ຮູ້ເນື້ອໃນແລ້ວ — ບໍ່ຕ້ອງກົດຮັບຊາບ
        const know = [meeting.chair_id, meeting.secretary_id, viewer.employeeId].filter((x) => !!x);
        await meeting_1.MeetingPerson.update({ acknowledged_at: now }, { where: { meeting_id: id, employee_id: { [sequelize_1.Op.in]: know } }, transaction: t });
        await (0, meetingKit_1.logMeeting)(id, "approve", viewer, null, t);
    });
    const readers = people.map((p) => Number(p.employee_id)).filter((x) => x !== Number(meeting.chair_id) && x !== Number(meeting.secretary_id));
    await (0, meetingKit_1.notifyPeople)(meeting, readers, viewer, "ບົດບັນທຶກປະຊຸມອອກແລ້ວ 📄", [`${meeting.title} · ${(0, meetingKit_1.dayText)(String(meeting.meeting_date))}`, "ກະລຸນາອ່ານ ແລະ ກົດຮັບຊາບ"]);
    if (meeting.secretary_id)
        await (0, meetingKit_1.notifyPeople)(meeting, [meeting.secretary_id], viewer, "ບົດບັນທຶກປະຊຸມໄດ້ຮັບອະນຸມັດ ✅", [meeting.title, `ອະນຸມັດໂດຍ ${viewer.name}`]);
    await done(res, id, viewer, "ອະນຸມັດບົດບັນທຶກແລ້ວ");
};
/** ເລຂາສົ່ງໃຫ້ປະທານ. ປະທານກົດເອງ = ອະນຸມັດເລີຍ */
const submit = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const { meeting, people, rights } = await (0, meetingKit_1.findMeeting)(id, viewer, "manage");
    if (Number(meeting.status) !== meeting_1.MEETING_ACTIVE)
        throw new meetingKit_1.MeetingError("ປະຊຸມນີ້ຖືກຍົກເລີກແລ້ວ");
    if (Number(meeting.minutes_status) !== meeting_1.MINUTES_DRAFT)
        throw new meetingKit_1.MeetingError("ບົດບັນທຶກສົ່ງແລ້ວ");
    if (rights.chair)
        return approveNow(meeting, people, viewer, res);
    await requireComplete(meeting, people);
    await meeting.update({ minutes_status: meeting_1.MINUTES_SUBMITTED, submitted_at: new Date(), submitted_by: viewer.name, return_note: null, updatedAt: new Date() });
    await (0, meetingKit_1.logMeeting)(id, "submit", viewer);
    await (0, meetingKit_1.notifyPeople)(meeting, [meeting.chair_id], viewer, "ບົດບັນທຶກປະຊຸມ ລໍທ່ານອະນຸມັດ ✍️", [`${meeting.title} · ${(0, meetingKit_1.dayText)(String(meeting.meeting_date))}`, `ສົ່ງໂດຍ ${viewer.name}`]);
    await done(res, id, viewer, "ສົ່ງໃຫ້ປະທານອະນຸມັດແລ້ວ");
};
exports.submitMeeting = (0, meetingKit_1.asHr)(submit);
exports.submitMyMeeting = (0, meetingKit_1.asMe)(submit);
const approve = async (req, res, viewer) => {
    const { meeting, people } = await (0, meetingKit_1.findMeeting)((0, meetingKit_1.paramId)(req), viewer, "approve");
    if (Number(meeting.status) !== meeting_1.MEETING_ACTIVE || Number(meeting.minutes_status) !== meeting_1.MINUTES_SUBMITTED)
        throw new meetingKit_1.MeetingError("ບົດບັນທຶກນີ້ບໍ່ໄດ້ລໍອະນຸມັດ");
    return approveNow(meeting, people, viewer, res);
};
exports.approveMeeting = (0, meetingKit_1.asHr)(approve);
exports.approveMyMeeting = (0, meetingKit_1.asMe)(approve);
/** ສົ່ງຄືນໃຫ້ເລຂາ (ຍັງບໍ່ອະນຸມັດ) ຫຼື ເປີດຄືນ (ອະນຸມັດແລ້ວ — ຜູ້ເຂົ້າຮ່ວມຕ້ອງຮັບຊາບໃໝ່) — ຕ້ອງມີເຫດຜົນ */
const sendBack = (from, action, message, title) => async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const note = (0, meetingKit_1.text)(req.body?.note, 500);
    if (!note)
        throw new meetingKit_1.MeetingError("ກະລຸນາບອກເຫດຜົນ");
    const { meeting } = await (0, meetingKit_1.findMeeting)(id, viewer, "approve");
    if (Number(meeting.status) !== meeting_1.MEETING_ACTIVE || Number(meeting.minutes_status) !== from)
        throw new meetingKit_1.MeetingError("ສະຖານະຂອງບົດບັນທຶກປ່ຽນໄປແລ້ວ — ກະລຸນາໂຫຼດໃໝ່");
    await (0, meetingKit_1.inTransaction)(async (t) => {
        await meeting.update({ minutes_status: meeting_1.MINUTES_DRAFT, return_note: note, submitted_at: null, submitted_by: null, approved_at: null, approved_by: null, updatedAt: new Date() }, { transaction: t });
        if (action === "reopen")
            await meeting_1.MeetingPerson.update({ acknowledged_at: null }, { where: { meeting_id: id }, transaction: t });
        await (0, meetingKit_1.logMeeting)(id, action, viewer, note, t);
    });
    await (0, meetingKit_1.notifyPeople)(meeting, [meeting.secretary_id ?? meeting.created_by_employee_id ?? meeting.chair_id], viewer, title, [meeting.title, `ເຫດຜົນ: ${note}`, `ໂດຍ ${viewer.name}`]);
    await done(res, id, viewer, message);
};
const returnBack = sendBack(meeting_1.MINUTES_SUBMITTED, "return", "ສົ່ງຄືນໃຫ້ເລຂາແລ້ວ", "ບົດບັນທຶກປະຊຸມຖືກສົ່ງຄືນ ↩️");
const reopen = sendBack(meeting_1.MINUTES_APPROVED, "reopen", "ເປີດບົດບັນທຶກຄືນແລ້ວ", "ບົດບັນທຶກປະຊຸມຖືກເປີດຄືນ 🔓");
exports.returnMeeting = (0, meetingKit_1.asHr)(returnBack);
exports.returnMyMeeting = (0, meetingKit_1.asMe)(returnBack);
exports.reopenMeeting = (0, meetingKit_1.asHr)(reopen);
exports.reopenMyMeeting = (0, meetingKit_1.asMe)(reopen);
// ================= ເອກະສານ
/** POST …/:id/file — field "files" (≤ 5 ໄຟລ໌ຕໍ່ເທື່ອ, ≤ 5MB) */
const upload = async (req, res, viewer) => {
    const id = (0, meetingKit_1.paramId)(req);
    const files = (req.files ?? []);
    const { meeting, rights } = await (0, meetingKit_1.findMeeting)(id, viewer, "manage");
    (0, meetingKit_1.requireEditable)(meeting, rights);
    if (!files.length)
        throw new meetingKit_1.MeetingError("ກະລຸນາເລືອກໄຟລ໌");
    if ((await meeting_1.MeetingFile.count({ where: { meeting_id: id } })) + files.length > MAX_FILES)
        throw new meetingKit_1.MeetingError(`ແນບເອກະສານໄດ້ບໍ່ເກີນ ${MAX_FILES} ໄຟລ໌ຕໍ່ປະຊຸມ`);
    await meeting_1.MeetingFile.bulkCreate(files.map((f) => ({
        meeting_id: id, file_name: f.filename, original_name: (0, hrHelpers_1.originalNameOf)(f).slice(0, 255), mime_type: f.mimetype?.slice(0, 100) ?? null, file_size: f.size,
        user_id: viewer.userId, employee_id: viewer.employeeId,
    })));
    await (0, meetingKit_1.logMeeting)(id, "file_add", viewer, files.map(hrHelpers_1.originalNameOf).join(", "));
    await done(res, id, viewer, "ແນບເອກະສານແລ້ວ");
};
/** ບັນທຶກບໍ່ສຳເລັດ (ບໍ່ມີສິດ, ເກີນຈຳນວນ …) = ລຶບໄຟລ໌ທີ່ multer ວາງໄວ້ */
const keepOrDiscard = (handler) => async (req, res, viewer) => {
    try {
        await handler(req, res, viewer);
    }
    catch (error) {
        (req.files ?? []).forEach((f) => (0, hrHelpers_1.removeQuietly)(f.path));
        throw error;
    }
};
exports.uploadMeetingFiles = (0, meetingKit_1.asHr)(keepOrDiscard(upload));
exports.uploadMyMeetingFiles = (0, meetingKit_1.asMe)(keepOrDiscard(upload));
const findFile = async (req) => {
    const row = await meeting_1.MeetingFile.findByPk((0, meetingKit_1.paramId)(req));
    if (!row)
        throw new meetingKit_1.MeetingError("ບໍ່ພົບໄຟລ໌", 404);
    return row;
};
const download = async (req, res, viewer) => {
    const file = await findFile(req);
    await (0, meetingKit_1.findMeeting)(Number(file.meeting_id), viewer, "content");
    const filePath = path_1.default.join(hrHelpers_1.MEETING_FILE_DIR, path_1.default.basename(file.file_name));
    if (!fs_1.default.existsSync(filePath))
        throw new meetingKit_1.MeetingError("ບໍ່ພົບໄຟລ໌", 404);
    res.download(filePath, file.original_name);
};
exports.downloadMeetingFile = (0, meetingKit_1.asHr)(download);
exports.downloadMyMeetingFile = (0, meetingKit_1.asMe)(download);
const removeFile = async (req, res, viewer) => {
    const file = await findFile(req);
    const id = Number(file.meeting_id);
    await editable(id, viewer);
    await file.destroy();
    (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.MEETING_FILE_DIR, path_1.default.basename(file.file_name)));
    await (0, meetingKit_1.logMeeting)(id, "file_del", viewer, file.original_name);
    await done(res, id, viewer, "ລຶບເອກະສານແລ້ວ");
};
exports.deleteMeetingFile = (0, meetingKit_1.asHr)(removeFile);
exports.deleteMyMeetingFile = (0, meetingKit_1.asMe)(removeFile);
