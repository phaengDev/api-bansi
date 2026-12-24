"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isOver = exports.checkInOpen = exports.detailOf = exports.presentList = exports.needsOf = exports.peopleById = exports.notifyPeople = exports.whenText = exports.placeOf = exports.lateMinutes = exports.DEFAULT_LATE_MINUTES = exports.logMeeting = exports.requireEditable = exports.canEditNow = exports.findMeeting = exports.concerns = exports.rightsOf = exports.canStartNow = exports.busyOf = exports.stillOn = exports.stateOf = exports.FORGOTTEN_MS = exports.endOf = exports.startOf = exports.dayText = exports.idsOf = exports.idList = exports.paramId = exports.numberId = exports.text = exports.canCreate = exports.inTransaction = exports.asHr = exports.asMe = exports.requirePickable = exports.canPick = exports.fullName = exports.MeetingError = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const meeting_1 = require("../../models/meeting");
const department_1 = __importDefault(require("../../models/department"));
const employee_1 = __importDefault(require("../../models/employee"));
const position_1 = __importDefault(require("../../models/position"));
const task_1 = __importDefault(require("../../models/task"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const permission_1 = require("../../middleware/permission");
const branchPeople_1 = require("../../utils/branchPeople");
const branchScope_1 = require("../../utils/branchScope");
const tenant_1 = require("../../utils/tenant");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const attendanceController_1 = require("./attendanceController");
const branchView_1 = require("./branchView");
const hrHelpers_1 = require("./hrHelpers");
const notificationController_1 = require("./notificationController");
const taskController_1 = require("./taskController");
const workCalendar_1 = require("./workCalendar");
/**
 * ສ່ວນກາງຂອງການປະຊຸມ — ໃຜເຮັດຫຍັງໄດ້, ຂໍ້ມູນທີ່ສົ່ງໃຫ້ໜ້າເວັບ, ໄທມ໌ໄລນ໌, ແຈ້ງເຕືອນ. ໃຊ້ຮ່ວມກັນ 2 ທາງ:
 * - /meeting/me…  ພະນັກງານ (ຂອງຂ້ອຍ / app): ສະເພາະປະຊຸມທີ່ຕົນເອງເປັນ ປະທານ, ເລຂາ, ຜູ້ນັດ ຫຼື ຜູ້ເຂົ້າຮ່ວມ
 * - /meeting…     HR ທີ່ມີເມນູ "ການປະຊຸມ": ທຸກປະຊຸມຂອງບໍລິສັດ; ປະຊຸມລັບທີ່ບໍ່ກ່ຽວກັບຕົນ = ເຫັນແຕ່ເວລາ ແລະ ການເຂົ້າ.
 *   ບັນຊີຂອງສາຂາ: ເຫັນສະເພາະປະຊຸມທີ່ມີຄົນຂອງສາຂາ; ຈັດການໄດ້ສະເພາະທີ່ຄົນຂອງສາຂາເປັນປະທານ ຫຼື ຜູ້ນັດ (rightsOf).
 * ເຫັນລາຍຊື່, ເຊີນ, ສົ່ງແທນ ແລະ ມອບໝາຍວຽກໄດ້ ສະເພາະພະນັກງານຂອງສາຂາຕົນ (canPick — /meeting/me: branchView.peopleFor);
 *   ຄົນສາຂາອື່ນທີ່ admin ເຊີນໄວ້ໃນປະຊຸມແລ້ວ ຢູ່ຕໍ່ໄດ້. ບັນຊີທີ່ເຫັນທຸກສາຂາ = ເຊີນໄດ້ທຸກຄົນ
 * ຂໍ້ມູນຂອງບໍລິສັດອື່ນບໍ່ມາຮອດບ່ອນນີ້ (companyScoped ກັ່ນທຸກ query) — ລະຫັດຂອງບໍລິສັດອື່ນ = "ບໍ່ພົບ"
 */
/** ຢຸດວຽກພ້ອມຂໍ້ຄວາມໃຫ້ຜູ້ໃຊ້ — ໃນ transaction = rollback ເອງ */
class MeetingError extends Error {
    constructor(message, code = 400) {
        super(message);
        this.code = code;
    }
}
exports.MeetingError = MeetingError;
const fullName = (e) => [e?.first_name, e?.last_name].filter(Boolean).join(" ");
exports.fullName = fullName;
const hrViewer = async (req) => {
    const user = await (0, permission_1.currentUser)(req);
    if (!user)
        throw new MeetingError("ບັນຊີຜູ້ໃຊ້ຖືກປິດໃຊ້ງານ", 401);
    const employeeId = await (0, attendanceController_1.selfEmployeeId)(req);
    const [employee, own] = await Promise.all([
        employeeId ? (0, tenant_1.acrossBranches)(() => employee_1.default.findByPk(employeeId, { attributes: ["first_name", "last_name"] })) : null,
        (0, branchPeople_1.ownPeople)(),
    ]);
    return { hr: true, employeeId, userId: user.user_uuid, own, name: (0, exports.fullName)(employee) || user.user_name };
};
const meViewer = async (req) => {
    const self = await (0, attendanceController_1.selfEmployee)(req, []);
    if ("code" in self)
        throw new MeetingError(self.message, self.code);
    const employeeId = self.employee._uuid;
    const [user, people] = await Promise.all([(0, permission_1.currentUser)(req), (0, branchView_1.peopleFor)(employeeId)]);
    return { hr: false, employeeId, userId: user?.user_uuid ?? null, own: people.pick, name: (0, exports.fullName)(self.employee) };
};
/** ເລືອກຄົນນີ້ໄດ້ບໍ: ຄົນຂອງສາຂາ, ຕົນເອງ ແລະ ຄົນທີ່ຢູ່ໃນປະຊຸມແລ້ວ (already) */
const canPick = ({ own, employeeId }, id, already = []) => !own || own.has(id) || id === employeeId || already.includes(id);
exports.canPick = canPick;
const requirePickable = (viewer, ids, already, message) => {
    if (ids.some((id) => !(0, exports.canPick)(viewer, id, already)))
        throw new MeetingError(message, 403);
};
exports.requirePickable = requirePickable;
const run = (viewerOf, handler) => async (req, res) => {
    try {
        const viewer = await viewerOf(req);
        // ຂອບເຂດສາຂາຢູ່ໃນ viewer.own ແລ້ວ — ຄົນ, ຫ້ອງ ແລະ ເວລາຊ້ອນ ຕ້ອງອ່ານທັງບໍລິສັດ
        await (0, tenant_1.acrossBranches)(() => handler(req, res, viewer));
    }
    catch (error) {
        if (error instanceof MeetingError) {
            res.status(error.code).json({ message: error.message });
            return;
        }
        (0, bansiHelpers_1.sendError)(res, error, "Error in meeting");
    }
};
/** handler ດຽວ ໃຊ້ໄດ້ 2 ທາງ: asMe = ພະນັກງານ, asHr = HR (route ຕ້ອງມີ requireMenu) */
const asMe = (handler) => run(meViewer, handler);
exports.asMe = asMe;
const asHr = (handler) => run(hrViewer, handler);
exports.asHr = asHr;
/** ເຮັດໃນ transaction — throw (ລວມ MeetingError) = rollback */
const inTransaction = (fn) => meeting_1.Meeting.sequelize.transaction(fn);
exports.inTransaction = inTransaction;
/** ນັດປະຊຸມໄດ້ບໍ: HR ທີ່ມີສິດ "ເພີ່ມ" ແລະ ທຸກຄົນທີ່ມີລູກທີມ (ຕາມໂຄງຮ່າງ) */
const canCreate = async (req, viewer) => {
    if (viewer.hr)
        return (0, permission_1.hasPermission)(await (0, permission_1.currentUser)(req), "creates");
    return !!viewer.employeeId && (await (0, taskController_1.teamOf)(viewer.employeeId)).length > 0;
};
exports.canCreate = canCreate;
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
exports.text = text;
const numberId = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? n : null;
};
exports.numberId = numberId;
/** id ໃນ URL (base64) ຂອງ param ໃດກໍ່ໄດ້ */
const paramId = (req, name = "id") => {
    try {
        return (0, exports.numberId)(atob(String(req.params[name]))) ?? 0;
    }
    catch {
        return 0;
    }
};
exports.paramId = paramId;
const idList = (value) => [...new Set((Array.isArray(value) ? value : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
exports.idList = idList;
/** "12,15" → [12, 15] */
const idsOf = (value) => String(value ?? "").split(",").map(Number).filter((n) => n > 0);
exports.idsOf = idsOf;
const dayText = (date) => (0, moment_1.default)(date).format("DD/MM/YYYY");
exports.dayText = dayText;
const startOf = (m) => (0, workCalendar_1.atLao)(String(m.meeting_date), m.start_time);
exports.startOf = startOf;
const endOf = (m) => (0, workCalendar_1.atLao)(String(m.meeting_date), m.end_time);
exports.endOf = endOf;
/** ເປີດແລ້ວລືມກົດປິດ: ເກີນເວລາທີ່ຄວນຈົບດົນກວ່ານີ້ = ຖືວ່າຈົບແລ້ວ (ຍັງຕ້ອງໃສ່ເວລາປິດຈິງກ່ອນສົ່ງບົດບັນທຶກ) */
exports.FORGOTTEN_MS = 12 * 60 * 60 * 1000;
const stateOf = (m, now = new Date()) => {
    if (Number(m.status) === meeting_1.MEETING_CANCELLED)
        return "cancelled";
    if (m.ended_at)
        return "ended";
    if (m.started_at)
        return now.getTime() - Math.max((0, exports.endOf)(m).getTime(), new Date(m.started_at).getTime()) < exports.FORGOTTEN_MS ? "live" : "ended";
    if (now < (0, exports.startOf)(m))
        return "upcoming";
    return now <= (0, workCalendar_1.atLao)(String(m.meeting_date), "23:59") ? "due" : "ended";
};
exports.stateOf = stateOf;
/** ຍັງຕ້ອງແຈ້ງ / ຖາມຄົນຢູ່ບໍ: ກຳລັງປະຊຸມ ຫຼື ຍັງບໍ່ເຖິງເວລາຈົບຂອງນັດ (ບັນທຶກຍ້ອນຫຼັງ = ບໍ່ຕ້ອງເຊີນ) */
const stillOn = (m, now = new Date()) => {
    const state = (0, exports.stateOf)(m, now);
    return state === "live" || ((state === "upcoming" || state === "due") && (0, exports.endOf)(m) > now);
};
exports.stillOn = stillOn;
/**
 * ຊ່ວງທີ່ປະຊຸມໃຊ້ ຫ້ອງ / ຄົນ ຕົວຈິງ. ປິດແລ້ວ = ຫວ່າງ (null); ກຳລັງປະຊຸມ = ແຕ່ເວລາເປີດຈິງ ຫາ ເວລາທີ່ຄວນຈົບ
 * (ເປີດກ່ອນ = ຈົບກ່ອນເທົ່າກັນ, ເກີນເວລາ = ຢ່າງໜ້ອຍຫາດຽວນີ້); ຍັງບໍ່ເປີດ = ເວລານັດ
 */
const busyOf = (m, now = new Date()) => {
    if (m.ended_at)
        return null;
    if (!m.started_at || (0, exports.stateOf)(m, now) !== "live")
        return { start: m.start_time, end: m.end_time };
    const opened = new Date(m.started_at).getTime();
    const early = Math.max(0, (0, exports.startOf)(m).getTime() - opened);
    const end = new Date(Math.max((0, exports.endOf)(m).getTime() - early, now.getTime()));
    return { start: (0, workCalendar_1.clockOf)(m.started_at), end: end <= (0, workCalendar_1.atLao)(String(m.meeting_date), "23:59") ? (0, workCalendar_1.clockOf)(end) : "23:59" };
};
exports.busyOf = busyOf;
/** ກົດ "ເປີດປະຊຸມ" ໄດ້ບໍ: ໃນມື້ຂອງນັດ (ກ່ອນ ຫຼື ຫຼັງເວລານັດ ກໍ່ໄດ້), ຍັງບໍ່ໄດ້ເປີດ, ຍັງບໍ່ສົ່ງບົດບັນທຶກ */
const canStartNow = (m, now = new Date()) => !m.started_at && Number(m.minutes_status) === meeting_1.MINUTES_DRAFT && String(m.meeting_date) === (0, workCalendar_1.todayLao)() && ["upcoming", "due"].includes((0, exports.stateOf)(m, now));
exports.canStartNow = canStartNow;
/** ມີຄົນຂອງສາຂາຢູ່ໃນປະຊຸມນີ້ບໍ (ປະທານ, ເລຂາ, ຜູ້ນັດ ຫຼື ຜູ້ເຂົ້າຮ່ວມ); ບໍ່ຈຳກັດສາຂາ = true */
const hasOwnPeople = (m, invitedIds, { own }) => !own || [m.chair_id, m.secretary_id, m.created_by_employee_id, ...invitedIds].some((id) => own.has(Number(id)));
const rightsOf = (m, people, viewer) => {
    const me = viewer.employeeId;
    const invitedIds = [...people];
    const chair = !!me && Number(m.chair_id) === me;
    const secretary = !!me && Number(m.secretary_id) === me;
    const creator = (!!me && Number(m.created_by_employee_id) === me) || (!!viewer.userId && Number(m.createdbyid) === viewer.userId);
    const invited = !!me && new Set(invitedIds.map(Number)).has(me);
    const open = viewer.hr && Number(m.is_private) !== 1;
    // ບັນຊີຂອງສາຂາ ຈັດການແທນໄດ້ສະເພາະປະຊຸມຂອງສາຂາ; ປະຊຸມຂອງສາຂາອື່ນທີ່ເຊີນຄົນຂອງຕົນ = ເຫັນຄືຜູ້ເຂົ້າຮ່ວມ
    const hrOpen = open && (!viewer.own || viewer.own.has(Number(m.chair_id)) || viewer.own.has(Number(m.created_by_employee_id)));
    const guestOf = open && !hrOpen && hasOwnPeople(m, invitedIds, viewer);
    const manage = chair || secretary || creator || hrOpen;
    const content = manage || invited || guestOf;
    return {
        chair, secretary, creator, invited, manage, content,
        approve: chair || hrOpen,
        minutes: manage || ((invited || guestOf) && Number(m.minutes_status) === meeting_1.MINUTES_APPROVED),
    };
};
exports.rightsOf = rightsOf;
/** ຢູ່ໃນລາຍການຂອງຄົນນີ້ບໍ: HR ທັງບໍລິສັດ = ທຸກອັນ; ບັນຊີຂອງສາຂາ = ມີຄົນຂອງສາຂາ ຫຼື ກ່ຽວກັບຕົນເອງ */
const concerns = (m, invitedIds, viewer) => (0, exports.rightsOf)(m, invitedIds, viewer).content || (viewer.hr && hasOwnPeople(m, invitedIds, viewer));
exports.concerns = concerns;
/**
 * ປະຊຸມ + ສິດຂອງຄົນເບິ່ງ. ບໍ່ພົບ / ບໍລິສັດອື່ນ / ບໍ່ໄດ້ຖືກເຊີນ = 404 ຄືກັນ (ບໍ່ບອກວ່າມີປະຊຸມນັ້ນຢູ່).
 * need: content = ຕ້ອງເຫັນເນື້ອໃນໄດ້, manage / approve = ຕ້ອງມີສິດນັ້ນ
 */
const findMeeting = async (id, viewer, need = "view", t) => {
    const meeting = id ? await meeting_1.Meeting.findByPk(id, { transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}) }) : null;
    if (!meeting)
        throw new MeetingError("ບໍ່ພົບການປະຊຸມ", 404);
    const people = await meeting_1.MeetingPerson.findAll({ where: { meeting_id: id }, order: [["_uuid", "ASC"]], transaction: t });
    const rights = (0, exports.rightsOf)(meeting, people.map((p) => p.employee_id), viewer);
    if (!(0, exports.concerns)(meeting, people.map((p) => Number(p.employee_id)), viewer))
        throw new MeetingError("ບໍ່ພົບການປະຊຸມ", 404);
    if (need === "content" && !rights.content)
        throw new MeetingError("ປະຊຸມລັບ — ເບິ່ງໄດ້ສະເພາະຜູ້ຖືກເຊີນ", 403);
    if (need === "manage" && !rights.manage)
        throw new MeetingError("ສະເພາະ ປະທານ, ເລຂາ ຫຼື ຜູ້ນັດປະຊຸມ", 403);
    if (need === "approve" && !rights.approve)
        throw new MeetingError("ສະເພາະປະທານຂອງການປະຊຸມ", 403);
    return { meeting, people, rights };
};
exports.findMeeting = findMeeting;
/** ຍັງແກ້ໄດ້ບໍ: ບໍ່ຍົກເລີກ ແລະ ບົດບັນທຶກຍັງບໍ່ອະນຸມັດ; ສົ່ງໃຫ້ປະທານແລ້ວ = ສະເພາະປະທານ (ຫຼື HR) ແກ້ */
const canEditNow = (m, rights) => rights.manage && Number(m.status) === meeting_1.MEETING_ACTIVE
    && (Number(m.minutes_status) === meeting_1.MINUTES_DRAFT || (Number(m.minutes_status) === meeting_1.MINUTES_SUBMITTED && rights.approve));
exports.canEditNow = canEditNow;
const requireEditable = (m, rights) => {
    if (Number(m.status) !== meeting_1.MEETING_ACTIVE)
        throw new MeetingError("ປະຊຸມນີ້ຖືກຍົກເລີກແລ້ວ");
    if (Number(m.minutes_status) === meeting_1.MINUTES_APPROVED)
        throw new MeetingError("ບົດບັນທຶກອະນຸມັດແລ້ວ — ຕ້ອງເປີດຄືນກ່ອນຈຶ່ງແກ້ໄດ້");
    if (!(0, exports.canEditNow)(m, rights))
        throw new MeetingError("ບົດບັນທຶກສົ່ງໃຫ້ປະທານແລ້ວ — ລໍປະທານອະນຸມັດ ຫຼື ສົ່ງຄືນ");
};
exports.requireEditable = requireEditable;
// ================= ໄທມ໌ໄລນ໌, ຕັ້ງຄ່າ, ແຈ້ງເຕືອນ
const logMeeting = (meetingId, action, viewer, note = null, t) => meeting_1.MeetingLog.create({
    meeting_id: meetingId, action, note: note?.slice(0, 500) ?? null,
    employee_id: viewer.employeeId, user_id: viewer.employeeId ? null : viewer.userId,
}, { transaction: t });
exports.logMeeting = logMeeting;
exports.DEFAULT_LATE_MINUTES = 5;
const lateMinutes = async () => {
    const row = await meeting_1.MeetingSetting.findOne({ order: [["_uuid", "ASC"]] });
    return row ? Number(row.late_minutes) : exports.DEFAULT_LATE_MINUTES;
};
exports.lateMinutes = lateMinutes;
const placeOf = (m, roomName) => Number(m.format) === meeting_1.FORMAT_ROOM ? roomName || "ຫ້ອງປະຊຸມ" : Number(m.format) === meeting_1.FORMAT_ONLINE ? "ອອນລາຍ" : m.place || "ນອກສະຖານທີ່";
exports.placeOf = placeOf;
/** "20/12/2026 · 09:00–10:00 · ຫ້ອງໃຫຍ່" */
const whenText = (m, roomName) => `${(0, exports.dayText)(String(m.meeting_date))} · ${m.start_time}–${m.end_time} · ${(0, exports.placeOf)(m, roomName)}`;
exports.whenText = whenText;
/** ແຈ້ງຄົນໃນປະຊຸມ (ບໍ່ແຈ້ງຕົນເອງ) — ref "meeting:<id>" ໃຫ້ກົດເປີດໄດ້; suffix ໃຊ້ກັນເຕືອນຊ້ຳ */
const notifyPeople = (meeting, employeeIds, viewer, title, lines, suffix = "") => (0, notificationController_1.notify)([...new Set([...employeeIds].map(Number))].filter((id) => id > 0 && id !== viewer?.employeeId).map((employee_id) => ({
    employee_id,
    type: "meeting",
    title,
    body: lines.filter(Boolean).join("\n"),
    ref: `meeting:${meeting._uuid}${suffix}`,
    createdbyid: viewer?.userId ?? null,
    push: true,
})));
exports.notifyPeople = notifyPeople;
/** ພະນັກງານ (ລວມຄົນທີ່ລາອອກແລ້ວ) ຕາມລະຫັດ */
const peopleById = async (ids) => {
    const list = [...new Set([...ids].map(Number).filter((n) => n > 0))];
    if (!list.length)
        return new Map();
    const [branchOf, rows] = await Promise.all([(0, branchView_1.branchNamer)(), employee_1.default.findAll({
            where: { _uuid: { [sequelize_1.Op.in]: list } },
            attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id"],
            include: [{ model: department_1.default, as: "department", attributes: ["depart_name"] }, { model: position_1.default, as: "position", attributes: ["position_name"] }],
        })]);
    return new Map(rows.map((row) => {
        const e = row.get({ plain: true });
        return [Number(e._uuid), {
                _uuid: e._uuid, emp_code: e.emp_code, first_name: e.first_name, last_name: e.last_name, profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
                position: e.position?.position_name ?? null, department: e.department?.depart_name ?? null,
                branch_id: e.branch_id ?? null, branch: branchOf(e.branch_id),
            }];
    }));
};
exports.peopleById = peopleById;
const needsOf = (m, people, viewer, now = new Date()) => {
    const me = viewer.employeeId;
    if (!me || Number(m.status) !== meeting_1.MEETING_ACTIVE)
        return [];
    const mine = people.find((p) => Number(p.employee_id) === me);
    const state = (0, exports.stateOf)(m, now);
    const status = Number(m.minutes_status);
    const needs = [];
    const writer = Number(m.secretary_id ?? m.chair_id) === me;
    if (mine && (state === "upcoming" || (state === "due" && (0, exports.endOf)(m) > now)) && Number(mine.rsvp) === meeting_1.RSVP_NONE)
        needs.push("rsvp");
    if (state === "due" && writer)
        needs.push("start");
    if (state === "ended" && status === meeting_1.MINUTES_DRAFT && writer)
        needs.push("minutes");
    if (status === meeting_1.MINUTES_SUBMITTED && Number(m.chair_id) === me)
        needs.push("approve");
    if (mine && status === meeting_1.MINUTES_APPROVED && !mine.acknowledged_at)
        needs.push("ack");
    return needs;
};
exports.needsOf = needsOf;
const HIDDEN_TITLE = "ປະຊຸມລັບ";
/** ຫົວຂໍ້ / ບ່ອນ ຂອງປະຊຸມລັບ ບໍ່ອອກໄປຫາ HR ທີ່ບໍ່ກ່ຽວຂ້ອງ */
const headOf = (m, content) => ({
    _uuid: m._uuid,
    title: content ? m.title : HIDDEN_TITLE,
    kind: content ? m.kind : "other",
    format: m.format,
    room_id: m.room_id,
    room_name: m.room?.name ?? null,
    place: content ? m.place : null,
    link: content ? m.link : null,
    meeting_date: String(m.meeting_date),
    start_time: m.start_time,
    end_time: m.end_time,
    /** ເວລາຈິງທີ່ກົດ ເປີດ / ປິດ ປະຊຸມ "HH:mm" */
    actual_start: (0, workCalendar_1.clockOf)(m.started_at),
    actual_end: (0, workCalendar_1.clockOf)(m.ended_at),
    is_private: Number(m.is_private) === 1,
    chair_id: m.chair_id,
    secretary_id: m.secretary_id,
    series_id: m.series_id,
    repeat_rule: m.repeat_rule,
    status: Number(m.status),
    state: (0, exports.stateOf)(m),
    minutes_status: Number(m.minutes_status),
    restricted: !content,
});
const countOf = (people, key, ...values) => people.filter((p) => values.includes(Number(p[key]))).length;
/** ລາຍການປະຊຸມ (ໃຊ້ກັບ list ທັງສອງທາງ) */
const presentList = async (rows, viewer) => {
    const people = await (0, exports.peopleById)(rows.flatMap((m) => [m.chair_id, ...(m.people ?? []).map((p) => p.employee_id)]));
    // ນັດຊ້ຳ: ຖາມຄຳຕອບຢູ່ຄັ້ງທີ່ໃກ້ທີ່ສຸດຄັ້ງດຽວ (ຕອບ "ເຂົ້າຮ່ວມ" = ທຸກຄັ້ງ) — ບໍ່ໃຫ້ປ້າຍນັບທຸກອາທິດ
    const asked = new Map();
    const needs = new Map(rows.map((m) => [m._uuid, (0, exports.needsOf)(m, m.people ?? [], viewer)]));
    for (const m of rows) {
        const series = Number(m.series_id);
        if (!series || !needs.get(m._uuid).includes("rsvp"))
            continue;
        const first = asked.get(series);
        if (!first || String(m.meeting_date) < String(first.meeting_date))
            asked.set(series, m);
    }
    return rows.map((m) => {
        const list = m.people ?? [];
        const rights = (0, exports.rightsOf)(m, list.map((p) => p.employee_id), viewer);
        const mine = list.find((p) => Number(p.employee_id) === viewer.employeeId);
        const faces = [m.chair_id, ...list.map((p) => Number(p.employee_id)).filter((id) => id !== Number(m.chair_id))].slice(0, 6);
        return {
            ...headOf(m, rights.content),
            chair: people.get(Number(m.chair_id)) ?? null,
            faces: faces.flatMap((id) => {
                const p = people.get(Number(id));
                return p ? [{ _uuid: p._uuid, first_name: p.first_name, last_name: p.last_name, profile_url: p.profile_url }] : [];
            }),
            // ສາຂາທີ່ກ່ຽວຂ້ອງ (0 = ສຳນັກງານໃຫຍ່) — ຕົວກັ່ນສາຂາຂອງ admin ຫຼັກ
            branch_ids: [...new Set([m.chair_id, ...list.map((p) => p.employee_id)].map((id) => people.get(Number(id))).filter((p) => !!p).map((p) => Number(p.branch_id) || branchScope_1.HEAD_OFFICE))],
            people_total: list.length,
            guests_total: m.guests?.length ?? 0,
            rsvp_yes: countOf(list, "rsvp", meeting_1.RSVP_YES),
            rsvp_no: countOf(list, "rsvp", meeting_1.RSVP_NO, meeting_1.RSVP_SUBSTITUTE),
            rsvp_waiting: countOf(list, "rsvp", meeting_1.RSVP_NONE),
            attended: countOf(list, "attendance", meeting_1.ATTEND_ON_TIME, meeting_1.ATTEND_LATE),
            late: countOf(list, "attendance", meeting_1.ATTEND_LATE),
            absent: countOf(list, "attendance", meeting_1.ATTEND_ABSENT),
            on_leave: countOf(list, "attendance", meeting_1.ATTEND_LEAVE),
            unmarked: countOf(list, "attendance", meeting_1.ATTEND_NONE),
            my_role: rights.chair ? "chair" : rights.secretary ? "secretary" : rights.invited ? "member" : rights.creator ? "creator" : null,
            my_rsvp: mine ? Number(mine.rsvp) : null,
            can_manage: rights.manage,
            can_start: (0, exports.canEditNow)(m, rights) && (0, exports.canStartNow)(m),
            needs: needs.get(m._uuid).filter((need) => need !== "rsvp" || !m.series_id || asked.get(Number(m.series_id)) === m),
        };
    });
};
exports.presentList = presentList;
/** ວຽກທີ່ມອບໝາຍໃນປະຊຸມ + ສະຖານະປັດຈຸບັນໃນກະດານວຽກ */
const presentActions = (rows, people, today) => rows.map((a) => {
    const task = a.task ?? null;
    return {
        _uuid: a._uuid,
        meeting_id: a.meeting_id,
        agenda_id: a.agenda_id,
        task_id: a.task_id,
        title: a.title,
        due_date: a.due_date,
        assignees: (0, exports.idsOf)(a.assignee_ids).flatMap((id) => people.get(id) ?? []),
        /** 1 ລໍຖ້າ, 2 ກຳລັງເຮັດ, 3 ສຳເລັດ; null = ວຽກຖືກລຶບອອກຈາກກະດານແລ້ວ */
        task_status: task ? Number(task.status) : null,
        overdue: !!task && Number(task.status) !== taskController_1.TASK_DONE && !!task.due_date && String(task.due_date) < today,
        meeting_title: a.meeting?.title ?? null,
        meeting_date: a.meeting ? String(a.meeting.meeting_date) : null,
    };
});
const taskInclude = { model: task_1.default, as: "task", attributes: ["_uuid", "status", "due_date", "archived"] };
/** ວຽກທີ່ຍັງຄ້າງຈາກຄັ້ງກ່ອນໆ ຂອງນັດຊ້ຳຊຸດດຽວກັນ — ທວນຕອນເລີ່ມປະຊຸມ */
const openActionsBefore = async (m, rights) => {
    if (!m.series_id)
        return [];
    const earlier = await meeting_1.Meeting.findAll({
        where: {
            series_id: m.series_id, status: meeting_1.MEETING_ACTIVE, meeting_date: { [sequelize_1.Op.lte]: m.meeting_date }, _uuid: { [sequelize_1.Op.ne]: m._uuid },
            // ຜູ້ເຂົ້າຮ່ວມ ເຫັນສະເພາະຈາກບົດບັນທຶກທີ່ອະນຸມັດແລ້ວ
            ...(rights.manage ? {} : { minutes_status: meeting_1.MINUTES_APPROVED }),
        },
        attributes: ["_uuid", "meeting_date", "start_time"],
    });
    const ids = earlier.filter((e) => (0, exports.startOf)(e) < (0, exports.startOf)(m)).map((e) => e._uuid);
    if (!ids.length)
        return [];
    const rows = await meeting_1.MeetingAction.findAll({
        where: { meeting_id: { [sequelize_1.Op.in]: ids } },
        include: [taskInclude, { model: meeting_1.Meeting, as: "meeting", attributes: ["title", "meeting_date"] }],
        order: [["_uuid", "ASC"]],
    });
    return rows.filter((a) => a.task && Number(a.task.status) !== taskController_1.TASK_DONE && Number(a.task.archived) !== 1);
};
/** ລາຍລະອຽດເຕັມຂອງປະຊຸມ — ສ່ວນທີ່ຄົນເບິ່ງບໍ່ມີສິດ ສົ່ງເປັນຄ່າວ່າງ */
const detailOf = async (id, viewer) => {
    const { meeting, people, rights } = await (0, exports.findMeeting)(id, viewer);
    const none = Promise.resolve([]);
    const [room, guests, agenda, notes, actions, previous, files, series, logs, late] = await Promise.all([
        meeting.room_id ? meeting_1.MeetingRoom.findByPk(meeting.room_id, { attributes: ["_uuid", "name"] }) : null,
        meeting_1.MeetingGuest.findAll({ where: { meeting_id: id }, order: [["_uuid", "ASC"]] }),
        rights.content ? meeting_1.MeetingAgenda.findAll({ where: { meeting_id: id }, order: [["sort", "ASC"], ["_uuid", "ASC"]] }) : none,
        rights.minutes ? meeting_1.MeetingNote.findAll({ where: { meeting_id: id }, order: [["_uuid", "ASC"]] }) : none,
        rights.minutes ? meeting_1.MeetingAction.findAll({ where: { meeting_id: id }, include: [taskInclude], order: [["_uuid", "ASC"]] }) : none,
        rights.content ? openActionsBefore(meeting, rights) : none,
        rights.content ? meeting_1.MeetingFile.findAll({ where: { meeting_id: id }, attributes: ["_uuid", "original_name", "mime_type", "file_size", "createdAt"], order: [["_uuid", "ASC"]] }) : none,
        meeting.series_id
            ? meeting_1.Meeting.findAll({ where: { series_id: meeting.series_id, status: meeting_1.MEETING_ACTIVE }, attributes: ["_uuid"], order: [["meeting_date", "ASC"], ["start_time", "ASC"]], raw: true })
            : none,
        rights.manage
            ? meeting_1.MeetingLog.findAll({
                where: { meeting_id: id }, order: [["_uuid", "DESC"]],
                include: [{ model: employee_1.default, as: "employee", attributes: ["first_name", "last_name"] }, { model: userModel_1.default, as: "user", attributes: ["user_name"] }],
            })
            : none,
        (0, exports.lateMinutes)(),
    ]);
    meeting.room = room;
    const known = await (0, exports.peopleById)([
        meeting.chair_id, meeting.secretary_id, ...people.flatMap((p) => [p.employee_id, p.substitute_id, p.substitute_for]),
        ...agenda.map((a) => a.presenter_id), ...notes.map((n) => n.employee_id),
        ...[...actions, ...previous].flatMap((a) => (0, exports.idsOf)(a.assignee_ids)),
    ]);
    const guestName = new Map(guests.map((g) => [g._uuid, g.name]));
    const today = (0, workCalendar_1.todayLao)();
    const now = new Date();
    const mine = people.find((p) => Number(p.employee_id) === viewer.employeeId);
    const weight = (p) => Number(p.employee_id) === Number(meeting.chair_id) ? 0 : Number(p.employee_id) === Number(meeting.secretary_id) ? 1 : Number(p.required) === 1 ? 2 : 3;
    const state = (0, exports.stateOf)(meeting, now);
    const editable = (0, exports.canEditNow)(meeting, rights);
    const draft = rights.manage && Number(meeting.status) === meeting_1.MEETING_ACTIVE && Number(meeting.minutes_status) === meeting_1.MINUTES_DRAFT;
    // ຊ້າ = ຫຼັງເວລານັດ ຫຼື ຫຼັງເວລາເປີດຈິງ (ອັນທີ່ຊ້າກວ່າ) + ນາທີທີ່ຜ່ອນ; ຍັງບໍ່ເປີດ = ຍັງບໍ່ມີໃຜຊ້າ
    const lateAfter = meeting.started_at ? new Date(Math.max((0, exports.startOf)(meeting).getTime(), new Date(meeting.started_at).getTime()) + late * 60 * 1000) : null;
    const position = series.findIndex((s) => Number(s._uuid) === id);
    return {
        ...headOf(meeting, rights.content),
        detail: rights.content ? meeting.detail : null,
        cancel_note: rights.content ? meeting.cancel_note : null,
        summary: rights.minutes ? meeting.summary : null,
        return_note: rights.manage ? meeting.return_note : null,
        submitted_at: meeting.submitted_at,
        submitted_by: meeting.submitted_by,
        approved_at: meeting.approved_at,
        approved_by: meeting.approved_by,
        chair: known.get(Number(meeting.chair_id)) ?? null,
        secretary: meeting.secretary_id ? known.get(Number(meeting.secretary_id)) ?? null : null,
        series: position >= 0 ? { position: position + 1, total: series.length } : null,
        late_minutes: late,
        late_after: (0, workCalendar_1.clockOf)(lateAfter),
        people: [...people].sort((a, b) => weight(a) - weight(b) || a._uuid - b._uuid).map((p) => ({
            employee_id: Number(p.employee_id),
            ...(known.get(Number(p.employee_id)) ?? { emp_code: "", first_name: "—", last_name: null, profile_url: null, position: null, department: null }),
            required: Number(p.required) === 1,
            rsvp: Number(p.rsvp),
            rsvp_note: rights.manage || p === mine ? p.rsvp_note : null,
            rsvp_at: p.rsvp_at,
            substitute: p.substitute_id ? (0, exports.fullName)(known.get(Number(p.substitute_id))) : null,
            substitute_for: p.substitute_for ? (0, exports.fullName)(known.get(Number(p.substitute_for))) : null,
            substitute_for_id: p.substitute_for,
            attendance: Number(p.attendance),
            check_in: (0, workCalendar_1.clockOf)(p.check_in_at),
            acknowledged_at: p.acknowledged_at,
        })),
        guests: guests.map((g) => ({
            _uuid: g._uuid, name: rights.content ? g.name : "—", organization: rights.content ? g.organization : null,
            phone: rights.manage ? g.phone : null, attended: g.attended === null ? null : Number(g.attended) === 1,
        })),
        agenda: agenda.map((a) => ({
            _uuid: a._uuid, title: a.title, presenter_id: a.presenter_id, presenter_name: a.presenter_id ? (0, exports.fullName)(known.get(Number(a.presenter_id))) : null,
            minutes: a.minutes, notes: rights.minutes ? a.notes : null,
        })),
        notes: notes.map((n) => ({
            _uuid: n._uuid, agenda_id: n.agenda_id, kind: Number(n.kind), body: n.body, employee_id: n.employee_id, guest_id: n.guest_id,
            by_name: n.employee_id ? (0, exports.fullName)(known.get(Number(n.employee_id))) : n.guest_id ? guestName.get(Number(n.guest_id)) ?? null : null,
            vote_yes: n.vote_yes, vote_no: n.vote_no, vote_abstain: n.vote_abstain,
        })),
        actions: presentActions(actions, known, today),
        previous_actions: presentActions(previous, known, today),
        files,
        timeline: logs.map((row) => {
            const l = row.get({ plain: true });
            return { _uuid: l._uuid, action: l.action, note: l.note, createdAt: l.createdAt, by: (0, exports.fullName)(l.employee) || l.user?.user_name || "—" };
        }),
        my: {
            role: rights.chair ? "chair" : rights.secretary ? "secretary" : rights.invited ? "member" : rights.creator ? "creator" : null,
            employee_id: viewer.employeeId,
            rsvp: mine ? Number(mine.rsvp) : null,
            rsvp_note: mine?.rsvp_note ?? null,
            /** ຍັງຕອບ / ປ່ຽນຄຳຕອບໄດ້ */
            can_answer: !!mine && (0, exports.stillOn)(meeting, now),
            acknowledged: !!mine?.acknowledged_at,
            /** ຄົນແທນ ຕອບຮັບ / ບໍ່ໄດ້ ໄດ້ ແຕ່ສົ່ງຕໍ່ໃຫ້ຄົນອື່ນບໍ່ໄດ້ */
            is_substitute: !!mine?.substitute_for,
            needs: (0, exports.needsOf)(meeting, people, viewer, now),
        },
        can: {
            manage: rights.manage,
            edit: editable,
            attendance: editable && (0, exports.checkInOpen)(meeting, now),
            start: editable && (0, exports.canStartNow)(meeting, now),
            /** ປິດປະຊຸມ; ປິດແລ້ວ = ແກ້ເວລາຈິງ; ບໍ່ໄດ້ກົດເປີດ ແຕ່ປະຊຸມແລ້ວ = ໃສ່ເວລາຈິງຍ້ອນຫຼັງ */
            end: draft && (!!meeting.started_at || now >= (0, exports.startOf)(meeting)),
            /** ປິດຜິດ / ປະຊຸມຕໍ່ ໃນມື້ດຽວກັນ */
            resume: draft && !!meeting.ended_at && String(meeting.meeting_date) === today,
            submit: draft && (0, exports.isOver)(meeting, now),
            approve: rights.approve && Number(meeting.status) === meeting_1.MEETING_ACTIVE && Number(meeting.minutes_status) === meeting_1.MINUTES_SUBMITTED,
            reopen: rights.approve && Number(meeting.status) === meeting_1.MEETING_ACTIVE && Number(meeting.minutes_status) === meeting_1.MINUTES_APPROVED,
            minutes: rights.minutes,
        },
        server_time: (0, workCalendar_1.nowLao)().format("YYYY-MM-DD HH:mm"),
    };
};
exports.detailOf = detailOf;
/** ໝາຍການເຂົ້າປະຊຸມໄດ້ ຕັ້ງແຕ່ 1 ຊົ່ວໂມງກ່ອນເວລານັດ ຫຼື ຕັ້ງແຕ່ເປີດປະຊຸມ */
const CHECK_IN_OPENS_MS = 60 * 60 * 1000;
const checkInOpen = (m, now = new Date()) => !!m.started_at || now.getTime() >= (0, exports.startOf)(m).getTime() - CHECK_IN_OPENS_MS;
exports.checkInOpen = checkInOpen;
/** ປະຊຸມຈົບແທ້ແລ້ວ (ສົ່ງບົດບັນທຶກໄດ້): ກົດປິດແລ້ວ ຫຼື ຂຽນຍ້ອນຫຼັງຂອງນັດທີ່ຜ່ານມື້ໄປແລ້ວ ໂດຍບໍ່ໄດ້ກົດເປີດ */
const isOver = (m, now = new Date()) => !!m.ended_at || (!m.started_at && (0, exports.stateOf)(m, now) === "ended");
exports.isOver = isOver;
