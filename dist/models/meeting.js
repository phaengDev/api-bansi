"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MeetingLog = exports.MeetingFile = exports.MeetingAction = exports.MeetingNote = exports.MeetingAgenda = exports.MeetingGuest = exports.MeetingPerson = exports.Meeting = exports.MeetingSetting = exports.MeetingRoom = exports.NOTE_RESOLUTION = exports.NOTE_OPINION = exports.ATTEND_STATUSES = exports.ATTEND_LEAVE = exports.ATTEND_ABSENT = exports.ATTEND_LATE = exports.ATTEND_ON_TIME = exports.ATTEND_NONE = exports.RSVP_SUBSTITUTE = exports.RSVP_NO = exports.RSVP_YES = exports.RSVP_NONE = exports.REPEAT_RULES = exports.MINUTES_APPROVED = exports.MINUTES_SUBMITTED = exports.MINUTES_DRAFT = exports.MEETING_CANCELLED = exports.MEETING_ACTIVE = exports.FORMAT_OUTSIDE = exports.FORMAT_ONLINE = exports.FORMAT_ROOM = exports.MEETING_KINDS = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branch_1 = __importDefault(require("./branch"));
const employee_1 = __importDefault(require("./employee"));
const task_1 = __importDefault(require("./task"));
const userModel_1 = __importDefault(require("./userModel"));
/**
 * ການປະຊຸມ (controllers/hr/meeting*.ts) — ທຸກຕາຕະລາງເປັນຂອງບໍລິສັດ (companyScoped): ບໍລິສັດອື່ນ ເບິ່ງ / ແກ້ / ໂຫຼດໄຟລ໌ ບໍ່ໄດ້
 * - Meeting: 1 ແຖວ ຕໍ່ ການປະຊຸມ 1 ຄັ້ງ. ນັດຊ້ຳ = ຫຼາຍແຖວທີ່ມີ series_id ດຽວກັນ (= _uuid ຂອງຄັ້ງທຳອິດ).
 *   status 1 ນັດຢູ່, 0 ຍົກເລີກ. minutes_status 1 ກຳລັງຂຽນ → 2 ລໍປະທານອະນຸມັດ → 3 ອະນຸມັດແລ້ວ (ລັອກ, ຜູ້ເຂົ້າຮ່ວມເຫັນ).
 *   start_time / end_time = ເວລານັດ; started_at / ended_at = ເວລາຈິງທີ່ກົດ ເປີດປະຊຸມ / ປິດປະຊຸມ (ກ່ອນ ຫຼື ເກີນເວລານັດ ກໍ່ໄດ້)
 *   is_private = ປະຊຸມລັບ: HR ເຫັນແຕ່ເວລາ ແລະ ການເຂົ້າປະຊຸມ (ບໍ່ເຫັນຫົວຂໍ້, ວາລະ, ບົດບັນທຶກ, ໄຟລ໌)
 * - MeetingPerson: ຜູ້ເຂົ້າຮ່ວມ — ຄຳຕອບ (rsvp), ຄົນແທນ, ການເຂົ້າປະຊຸມ, ຮັບຊາບບົດບັນທຶກ
 * - MeetingGuest: ແຂກພາຍນອກ. MeetingAgenda: ວາລະ + ບົດບັນທຶກຂອງວາລະ. MeetingNote: ຄວາມຄິດເຫັນ / ມະຕິ (ພ້ອມຜົນລົງຄະແນນ)
 * - MeetingAction: ວຽກທີ່ມອບໝາຍໃນປະຊຸມ → task_id ໃນກະດານ ມອບໝາຍວຽກ (tbl_task); ເກັບຊື່ວຽກ / ຄົນ / ກຳນົດ ໄວ້ໃນບົດບັນທຶກນຳ
 * - MeetingFile: ເອກະສານຄັດຕິດ (private/meeting-files). MeetingLog: ໃຜເຮັດຫຍັງ ຕອນໃດ. MeetingRoom: ຫ້ອງປະຊຸມ
 * - MeetingSetting: 1 ແຖວຕໍ່ບໍລິສັດ (ມາຫຼັງເວລາເລີ່ມເກີນຈັກນາທີ = ຊ້າ)
 */
/** ປະເພດການປະຊຸມ (ຊື່ຢູ່ໃນ lao-dict ຂອງເວັບ: mtgKind_<code>) */
exports.MEETING_KINDS = ["general", "team", "urgent", "board", "training", "client", "other"];
exports.FORMAT_ROOM = 1;
exports.FORMAT_ONLINE = 2;
exports.FORMAT_OUTSIDE = 3;
exports.MEETING_ACTIVE = 1;
exports.MEETING_CANCELLED = 0;
exports.MINUTES_DRAFT = 1;
exports.MINUTES_SUBMITTED = 2;
exports.MINUTES_APPROVED = 3;
exports.REPEAT_RULES = ["daily", "weekly", "monthly"];
/** ຄຳຕອບຂອງຜູ້ຖືກເຊີນ */
exports.RSVP_NONE = 0;
exports.RSVP_YES = 1;
exports.RSVP_NO = 2;
exports.RSVP_SUBSTITUTE = 3;
/** ການເຂົ້າປະຊຸມ: ຍັງບໍ່ໝາຍ, ຕົງເວລາ, ຊ້າ, ຂາດ (ບໍ່ແຈ້ງ), ລາ (ແຈ້ງແລ້ວ / ສົ່ງຄົນແທນ) */
exports.ATTEND_NONE = 0;
exports.ATTEND_ON_TIME = 1;
exports.ATTEND_LATE = 2;
exports.ATTEND_ABSENT = 3;
exports.ATTEND_LEAVE = 4;
exports.ATTEND_STATUSES = [exports.ATTEND_NONE, exports.ATTEND_ON_TIME, exports.ATTEND_LATE, exports.ATTEND_ABSENT, exports.ATTEND_LEAVE];
exports.NOTE_OPINION = 1;
exports.NOTE_RESOLUTION = 2;
const id = () => ({ type: sequelize_1.DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const stamps = () => ({
    createdAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updatedAt: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
});
class MeetingRoom extends sequelize_1.Model {
}
exports.MeetingRoom = MeetingRoom;
MeetingRoom.init({
    _uuid: id(),
    name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    /** ສາຂາ — null = ສຳນັກງານໃຫຍ່ */
    branch_id: sequelize_1.DataTypes.INTEGER,
    seats: sequelize_1.DataTypes.INTEGER,
    /** ຊັ້ນ, ອຸປະກອນ (ຈໍ, ໄມ …) */
    note: sequelize_1.DataTypes.STRING(255),
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    /** 1 ໃຊ້ງານ, 0 ປິດ (ນັດເກົ່າຍັງສະແດງຊື່ຫ້ອງ) */
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingRoom", tableName: "tbl_meeting_room", timestamps: true });
class MeetingSetting extends sequelize_1.Model {
}
exports.MeetingSetting = MeetingSetting;
MeetingSetting.init({
    _uuid: id(),
    /** ມາຫຼັງເວລາເລີ່ມເກີນຈັກນາທີ = ຊ້າ */
    late_minutes: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingSetting", tableName: "tbl_meeting_setting", timestamps: true });
class Meeting extends sequelize_1.Model {
}
exports.Meeting = Meeting;
Meeting.init({
    _uuid: id(),
    title: { type: sequelize_1.DataTypes.STRING(200), allowNull: false },
    /** ຈຸດປະສົງ / ລາຍລະອຽດ */
    detail: sequelize_1.DataTypes.TEXT,
    kind: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "general" },
    /** 1 ໃນຫ້ອງປະຊຸມ, 2 ອອນລາຍ (link), 3 ນອກສະຖານທີ່ (place) */
    format: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.FORMAT_ROOM },
    room_id: sequelize_1.DataTypes.INTEGER,
    place: sequelize_1.DataTypes.STRING(255),
    link: sequelize_1.DataTypes.STRING(500),
    meeting_date: { type: sequelize_1.DataTypes.DATEONLY, allowNull: false },
    start_time: { type: sequelize_1.DataTypes.STRING(5), allowNull: false },
    end_time: { type: sequelize_1.DataTypes.STRING(5), allowNull: false },
    is_private: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    chair_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    /** ເລຂາ — null = ປະທານຂຽນບົດບັນທຶກເອງ */
    secretary_id: sequelize_1.DataTypes.INTEGER,
    series_id: sequelize_1.DataTypes.INTEGER,
    repeat_rule: sequelize_1.DataTypes.STRING(10),
    status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.MEETING_ACTIVE },
    cancel_note: sequelize_1.DataTypes.STRING(500),
    /** ເວລາຈິງ: ກົດ ເປີດປະຊຸມ / ປິດປະຊຸມ — null = ຍັງບໍ່ໄດ້ກົດ */
    started_at: sequelize_1.DataTypes.DATE,
    ended_at: sequelize_1.DataTypes.DATE,
    minutes_status: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.MINUTES_DRAFT },
    /** ສະຫຼຸບລວມຂອງການປະຊຸມ */
    summary: sequelize_1.DataTypes.TEXT,
    /** ປະທານສົ່ງຄືນ / ເປີດຄືນ — ເຫດຜົນ */
    return_note: sequelize_1.DataTypes.STRING(500),
    submitted_at: sequelize_1.DataTypes.DATE,
    submitted_by: sequelize_1.DataTypes.STRING(150),
    approved_at: sequelize_1.DataTypes.DATE,
    approved_by: sequelize_1.DataTypes.STRING(150),
    /** ຜູ້ນັດ: ຜູ້ໃຊ້ເວັບ ແລະ / ຫຼື ພະນັກງານ */
    createdbyid: sequelize_1.DataTypes.INTEGER,
    created_by_employee_id: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "Meeting", tableName: "tbl_meeting", timestamps: true });
class MeetingPerson extends sequelize_1.Model {
}
exports.MeetingPerson = MeetingPerson;
MeetingPerson.init({
    _uuid: id(),
    meeting_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    employee_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    /** 1 ຕ້ອງເຂົ້າ, 0 ເຂົ້າກໍ່ໄດ້ (ບໍ່ນັບຂາດ) */
    required: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    rsvp: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.RSVP_NONE },
    rsvp_note: sequelize_1.DataTypes.STRING(255),
    rsvp_at: sequelize_1.DataTypes.DATE,
    /** ສົ່ງໃຜແທນ (rsvp 3) / ເຂົ້າແທນໃຜ (ແຖວຂອງຄົນແທນ) */
    substitute_id: sequelize_1.DataTypes.INTEGER,
    substitute_for: sequelize_1.DataTypes.INTEGER,
    attendance: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: exports.ATTEND_NONE },
    check_in_at: sequelize_1.DataTypes.DATE,
    attendance_note: sequelize_1.DataTypes.STRING(255),
    /** ຮັບຊາບບົດບັນທຶກແລ້ວ */
    acknowledged_at: sequelize_1.DataTypes.DATE,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingPerson", tableName: "tbl_meeting_person", timestamps: true });
class MeetingGuest extends sequelize_1.Model {
}
exports.MeetingGuest = MeetingGuest;
MeetingGuest.init({
    _uuid: id(),
    meeting_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    name: { type: sequelize_1.DataTypes.STRING(150), allowNull: false },
    organization: sequelize_1.DataTypes.STRING(150),
    phone: sequelize_1.DataTypes.STRING(30),
    /** 1 ມາ, 0 ບໍ່ມາ, null ຍັງບໍ່ໝາຍ */
    attended: sequelize_1.DataTypes.TINYINT,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingGuest", tableName: "tbl_meeting_guest", timestamps: true });
class MeetingAgenda extends sequelize_1.Model {
}
exports.MeetingAgenda = MeetingAgenda;
MeetingAgenda.init({
    _uuid: id(),
    meeting_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    title: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    presenter_id: sequelize_1.DataTypes.INTEGER,
    /** ເວລາທີ່ກຳນົດໃຫ້ວາລະນີ້ (ນາທີ) */
    minutes: sequelize_1.DataTypes.INTEGER,
    sort: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    /** ບົດບັນທຶກຂອງວາລະນີ້ */
    notes: sequelize_1.DataTypes.TEXT,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingAgenda", tableName: "tbl_meeting_agenda", timestamps: true });
class MeetingNote extends sequelize_1.Model {
}
exports.MeetingNote = MeetingNote;
MeetingNote.init({
    _uuid: id(),
    meeting_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    agenda_id: sequelize_1.DataTypes.INTEGER,
    /** 1 ຄວາມຄິດເຫັນ, 2 ມະຕິ */
    kind: { type: sequelize_1.DataTypes.TINYINT, allowNull: false },
    body: { type: sequelize_1.DataTypes.TEXT, allowNull: false },
    /** ຜູ້ສະເໜີ (ພະນັກງານ ຫຼື ແຂກ) */
    employee_id: sequelize_1.DataTypes.INTEGER,
    guest_id: sequelize_1.DataTypes.INTEGER,
    /** ຜົນລົງຄະແນນຂອງມະຕິ — null = ບໍ່ໄດ້ລົງຄະແນນ */
    vote_yes: sequelize_1.DataTypes.INTEGER,
    vote_no: sequelize_1.DataTypes.INTEGER,
    vote_abstain: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingNote", tableName: "tbl_meeting_note", timestamps: true });
class MeetingAction extends sequelize_1.Model {
}
exports.MeetingAction = MeetingAction;
MeetingAction.init({
    _uuid: id(),
    meeting_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    agenda_id: sequelize_1.DataTypes.INTEGER,
    /** ວຽກໃນກະດານ ມອບໝາຍວຽກ */
    task_id: sequelize_1.DataTypes.INTEGER,
    title: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    /** "12,15" — ຄົນທຳອິດ = ຫົວໜ້າວຽກ */
    assignee_ids: { type: sequelize_1.DataTypes.STRING(500), allowNull: false },
    due_date: sequelize_1.DataTypes.DATEONLY,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingAction", tableName: "tbl_meeting_action", timestamps: true });
class MeetingFile extends sequelize_1.Model {
}
exports.MeetingFile = MeetingFile;
MeetingFile.init({
    _uuid: id(),
    meeting_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    file_name: { type: sequelize_1.DataTypes.STRING, allowNull: false },
    original_name: { type: sequelize_1.DataTypes.STRING, allowNull: false },
    mime_type: sequelize_1.DataTypes.STRING(100),
    file_size: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    user_id: sequelize_1.DataTypes.INTEGER,
    employee_id: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingFile", tableName: "tbl_meeting_file", timestamps: true });
class MeetingLog extends sequelize_1.Model {
}
exports.MeetingLog = MeetingLog;
MeetingLog.init({
    _uuid: id(),
    meeting_id: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    /** create | update | cancel | start | resume | end | time | submit | approve | return | reopen | file_add | file_del */
    action: { type: sequelize_1.DataTypes.STRING(20), allowNull: false },
    note: sequelize_1.DataTypes.STRING(500),
    user_id: sequelize_1.DataTypes.INTEGER,
    employee_id: sequelize_1.DataTypes.INTEGER,
    ...stamps(),
}, { sequelize: database_1.default, modelName: "MeetingLog", tableName: "tbl_meeting_log", timestamps: true });
Meeting.belongsTo(MeetingRoom, { foreignKey: "room_id", as: "room", constraints: false });
Meeting.hasMany(MeetingPerson, { foreignKey: "meeting_id", as: "people", constraints: false });
Meeting.hasMany(MeetingGuest, { foreignKey: "meeting_id", as: "guests", constraints: false });
Meeting.hasMany(MeetingAgenda, { foreignKey: "meeting_id", as: "agenda", constraints: false });
MeetingRoom.belongsTo(branch_1.default, { foreignKey: "branch_id", as: "branch", constraints: false });
MeetingPerson.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
MeetingPerson.belongsTo(Meeting, { foreignKey: "meeting_id", as: "meeting", constraints: false });
MeetingAction.belongsTo(task_1.default, { foreignKey: "task_id", as: "task", constraints: false });
MeetingAction.belongsTo(Meeting, { foreignKey: "meeting_id", as: "meeting", constraints: false });
MeetingLog.belongsTo(employee_1.default, { foreignKey: "employee_id", as: "employee", constraints: false });
MeetingLog.belongsTo(userModel_1.default, { foreignKey: "user_id", as: "user", constraints: false });
for (const model of [
    MeetingRoom, MeetingSetting, Meeting, MeetingPerson, MeetingGuest, MeetingAgenda, MeetingNote, MeetingAction, MeetingFile, MeetingLog,
]) {
    (0, tenant_1.companyScoped)(model);
    (0, autoSync_1.autoSync)(model);
}
exports.default = Meeting;
