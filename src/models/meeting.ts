import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import Branch from "./branch";
import Employee from "./employee";
import Task from "./task";
import Users from "./userModel";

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
export const MEETING_KINDS = ["general", "team", "urgent", "board", "training", "client", "other"] as const;

export const FORMAT_ROOM = 1;
export const FORMAT_ONLINE = 2;
export const FORMAT_OUTSIDE = 3;

export const MEETING_ACTIVE = 1;
export const MEETING_CANCELLED = 0;

export const MINUTES_DRAFT = 1;
export const MINUTES_SUBMITTED = 2;
export const MINUTES_APPROVED = 3;

export const REPEAT_RULES = ["daily", "weekly", "monthly"] as const;
export type RepeatRule = (typeof REPEAT_RULES)[number];

/** ຄຳຕອບຂອງຜູ້ຖືກເຊີນ */
export const RSVP_NONE = 0;
export const RSVP_YES = 1;
export const RSVP_NO = 2;
export const RSVP_SUBSTITUTE = 3;

/** ການເຂົ້າປະຊຸມ: ຍັງບໍ່ໝາຍ, ຕົງເວລາ, ຊ້າ, ຂາດ (ບໍ່ແຈ້ງ), ລາ (ແຈ້ງແລ້ວ / ສົ່ງຄົນແທນ) */
export const ATTEND_NONE = 0;
export const ATTEND_ON_TIME = 1;
export const ATTEND_LATE = 2;
export const ATTEND_ABSENT = 3;
export const ATTEND_LEAVE = 4;
export const ATTEND_STATUSES = [ATTEND_NONE, ATTEND_ON_TIME, ATTEND_LATE, ATTEND_ABSENT, ATTEND_LEAVE];

export const NOTE_OPINION = 1;
export const NOTE_RESOLUTION = 2;

const id = () => ({ type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const stamps = () => ({
  createdAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  updatedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
});

export class MeetingRoom extends Model {
  public _uuid!: number;
  public name!: string;
  public branch_id!: number | null;
  public seats!: number | null;
  public note!: string | null;
  public sort!: number;
  public status!: number;
}

MeetingRoom.init(
  {
    _uuid: id(),
    name: { type: DataTypes.STRING(120), allowNull: false },
    /** ສາຂາ — null = ສຳນັກງານໃຫຍ່ */
    branch_id: DataTypes.INTEGER,
    seats: DataTypes.INTEGER,
    /** ຊັ້ນ, ອຸປະກອນ (ຈໍ, ໄມ …) */
    note: DataTypes.STRING(255),
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    /** 1 ໃຊ້ງານ, 0 ປິດ (ນັດເກົ່າຍັງສະແດງຊື່ຫ້ອງ) */
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    ...stamps(),
  },
  { sequelize, modelName: "MeetingRoom", tableName: "tbl_meeting_room", timestamps: true }
);

export class MeetingSetting extends Model {
  public _uuid!: number;
  public late_minutes!: number;
}

MeetingSetting.init(
  {
    _uuid: id(),
    /** ມາຫຼັງເວລາເລີ່ມເກີນຈັກນາທີ = ຊ້າ */
    late_minutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
    ...stamps(),
  },
  { sequelize, modelName: "MeetingSetting", tableName: "tbl_meeting_setting", timestamps: true }
);

export class Meeting extends Model {
  public _uuid!: number;
  public title!: string;
  public detail!: string | null;
  public kind!: string;
  public format!: number;
  public room_id!: number | null;
  public place!: string | null;
  public link!: string | null;
  public meeting_date!: string;
  public start_time!: string;
  public end_time!: string;
  public is_private!: number;
  public chair_id!: number;
  public secretary_id!: number | null;
  public series_id!: number | null;
  public repeat_rule!: RepeatRule | null;
  public status!: number;
  public cancel_note!: string | null;
  public started_at!: Date | null;
  public ended_at!: Date | null;
  public minutes_status!: number;
  public summary!: string | null;
  public return_note!: string | null;
  public submitted_at!: Date | null;
  public submitted_by!: string | null;
  public approved_at!: Date | null;
  public approved_by!: string | null;
  public createdbyid!: number | null;
  public created_by_employee_id!: number | null;
  public createdAt!: Date;
  public updatedAt!: Date;
  public people?: MeetingPerson[];
  public guests?: MeetingGuest[];
  public agenda?: MeetingAgenda[];
  public room?: MeetingRoom | null;
}

Meeting.init(
  {
    _uuid: id(),
    title: { type: DataTypes.STRING(200), allowNull: false },
    /** ຈຸດປະສົງ / ລາຍລະອຽດ */
    detail: DataTypes.TEXT,
    kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "general" },
    /** 1 ໃນຫ້ອງປະຊຸມ, 2 ອອນລາຍ (link), 3 ນອກສະຖານທີ່ (place) */
    format: { type: DataTypes.TINYINT, allowNull: false, defaultValue: FORMAT_ROOM },
    room_id: DataTypes.INTEGER,
    place: DataTypes.STRING(255),
    link: DataTypes.STRING(500),
    meeting_date: { type: DataTypes.DATEONLY, allowNull: false },
    start_time: { type: DataTypes.STRING(5), allowNull: false },
    end_time: { type: DataTypes.STRING(5), allowNull: false },
    is_private: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
    chair_id: { type: DataTypes.INTEGER, allowNull: false },
    /** ເລຂາ — null = ປະທານຂຽນບົດບັນທຶກເອງ */
    secretary_id: DataTypes.INTEGER,
    series_id: DataTypes.INTEGER,
    repeat_rule: DataTypes.STRING(10),
    status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: MEETING_ACTIVE },
    cancel_note: DataTypes.STRING(500),
    /** ເວລາຈິງ: ກົດ ເປີດປະຊຸມ / ປິດປະຊຸມ — null = ຍັງບໍ່ໄດ້ກົດ */
    started_at: DataTypes.DATE,
    ended_at: DataTypes.DATE,
    minutes_status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: MINUTES_DRAFT },
    /** ສະຫຼຸບລວມຂອງການປະຊຸມ */
    summary: DataTypes.TEXT,
    /** ປະທານສົ່ງຄືນ / ເປີດຄືນ — ເຫດຜົນ */
    return_note: DataTypes.STRING(500),
    submitted_at: DataTypes.DATE,
    submitted_by: DataTypes.STRING(150),
    approved_at: DataTypes.DATE,
    approved_by: DataTypes.STRING(150),
    /** ຜູ້ນັດ: ຜູ້ໃຊ້ເວັບ ແລະ / ຫຼື ພະນັກງານ */
    createdbyid: DataTypes.INTEGER,
    created_by_employee_id: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "Meeting", tableName: "tbl_meeting", timestamps: true }
);

export class MeetingPerson extends Model {
  public _uuid!: number;
  public meeting_id!: number;
  public employee_id!: number;
  public required!: number;
  public rsvp!: number;
  public rsvp_note!: string | null;
  public rsvp_at!: Date | null;
  public substitute_id!: number | null;
  public substitute_for!: number | null;
  public attendance!: number;
  public check_in_at!: Date | null;
  public attendance_note!: string | null;
  public acknowledged_at!: Date | null;
  public employee?: Employee;
}

MeetingPerson.init(
  {
    _uuid: id(),
    meeting_id: { type: DataTypes.INTEGER, allowNull: false },
    employee_id: { type: DataTypes.INTEGER, allowNull: false },
    /** 1 ຕ້ອງເຂົ້າ, 0 ເຂົ້າກໍ່ໄດ້ (ບໍ່ນັບຂາດ) */
    required: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    rsvp: { type: DataTypes.TINYINT, allowNull: false, defaultValue: RSVP_NONE },
    rsvp_note: DataTypes.STRING(255),
    rsvp_at: DataTypes.DATE,
    /** ສົ່ງໃຜແທນ (rsvp 3) / ເຂົ້າແທນໃຜ (ແຖວຂອງຄົນແທນ) */
    substitute_id: DataTypes.INTEGER,
    substitute_for: DataTypes.INTEGER,
    attendance: { type: DataTypes.TINYINT, allowNull: false, defaultValue: ATTEND_NONE },
    check_in_at: DataTypes.DATE,
    attendance_note: DataTypes.STRING(255),
    /** ຮັບຊາບບົດບັນທຶກແລ້ວ */
    acknowledged_at: DataTypes.DATE,
    ...stamps(),
  },
  { sequelize, modelName: "MeetingPerson", tableName: "tbl_meeting_person", timestamps: true }
);

export class MeetingGuest extends Model {
  public _uuid!: number;
  public meeting_id!: number;
  public name!: string;
  public organization!: string | null;
  public phone!: string | null;
  public attended!: number | null;
}

MeetingGuest.init(
  {
    _uuid: id(),
    meeting_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(150), allowNull: false },
    organization: DataTypes.STRING(150),
    phone: DataTypes.STRING(30),
    /** 1 ມາ, 0 ບໍ່ມາ, null ຍັງບໍ່ໝາຍ */
    attended: DataTypes.TINYINT,
    ...stamps(),
  },
  { sequelize, modelName: "MeetingGuest", tableName: "tbl_meeting_guest", timestamps: true }
);

export class MeetingAgenda extends Model {
  public _uuid!: number;
  public meeting_id!: number;
  public title!: string;
  public presenter_id!: number | null;
  public minutes!: number | null;
  public sort!: number;
  public notes!: string | null;
}

MeetingAgenda.init(
  {
    _uuid: id(),
    meeting_id: { type: DataTypes.INTEGER, allowNull: false },
    title: { type: DataTypes.STRING(255), allowNull: false },
    presenter_id: DataTypes.INTEGER,
    /** ເວລາທີ່ກຳນົດໃຫ້ວາລະນີ້ (ນາທີ) */
    minutes: DataTypes.INTEGER,
    sort: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    /** ບົດບັນທຶກຂອງວາລະນີ້ */
    notes: DataTypes.TEXT,
    ...stamps(),
  },
  { sequelize, modelName: "MeetingAgenda", tableName: "tbl_meeting_agenda", timestamps: true }
);

export class MeetingNote extends Model {
  public _uuid!: number;
  public meeting_id!: number;
  public agenda_id!: number | null;
  public kind!: number;
  public body!: string;
  public employee_id!: number | null;
  public guest_id!: number | null;
  public vote_yes!: number | null;
  public vote_no!: number | null;
  public vote_abstain!: number | null;
}

MeetingNote.init(
  {
    _uuid: id(),
    meeting_id: { type: DataTypes.INTEGER, allowNull: false },
    agenda_id: DataTypes.INTEGER,
    /** 1 ຄວາມຄິດເຫັນ, 2 ມະຕິ */
    kind: { type: DataTypes.TINYINT, allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false },
    /** ຜູ້ສະເໜີ (ພະນັກງານ ຫຼື ແຂກ) */
    employee_id: DataTypes.INTEGER,
    guest_id: DataTypes.INTEGER,
    /** ຜົນລົງຄະແນນຂອງມະຕິ — null = ບໍ່ໄດ້ລົງຄະແນນ */
    vote_yes: DataTypes.INTEGER,
    vote_no: DataTypes.INTEGER,
    vote_abstain: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "MeetingNote", tableName: "tbl_meeting_note", timestamps: true }
);

export class MeetingAction extends Model {
  public _uuid!: number;
  public meeting_id!: number;
  public agenda_id!: number | null;
  public task_id!: number | null;
  public title!: string;
  public assignee_ids!: string;
  public due_date!: string | null;
  public task?: Task | null;
  public meeting?: Meeting;
}

MeetingAction.init(
  {
    _uuid: id(),
    meeting_id: { type: DataTypes.INTEGER, allowNull: false },
    agenda_id: DataTypes.INTEGER,
    /** ວຽກໃນກະດານ ມອບໝາຍວຽກ */
    task_id: DataTypes.INTEGER,
    title: { type: DataTypes.STRING(255), allowNull: false },
    /** "12,15" — ຄົນທຳອິດ = ຫົວໜ້າວຽກ */
    assignee_ids: { type: DataTypes.STRING(500), allowNull: false },
    due_date: DataTypes.DATEONLY,
    ...stamps(),
  },
  { sequelize, modelName: "MeetingAction", tableName: "tbl_meeting_action", timestamps: true }
);

export class MeetingFile extends Model {
  public _uuid!: number;
  public meeting_id!: number;
  public file_name!: string;
  public original_name!: string;
  public mime_type!: string | null;
  public file_size!: number;
  public user_id!: number | null;
  public employee_id!: number | null;
}

MeetingFile.init(
  {
    _uuid: id(),
    meeting_id: { type: DataTypes.INTEGER, allowNull: false },
    file_name: { type: DataTypes.STRING, allowNull: false },
    original_name: { type: DataTypes.STRING, allowNull: false },
    mime_type: DataTypes.STRING(100),
    file_size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    user_id: DataTypes.INTEGER,
    employee_id: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "MeetingFile", tableName: "tbl_meeting_file", timestamps: true }
);

export class MeetingLog extends Model {
  public _uuid!: number;
  public meeting_id!: number;
  public action!: string;
  public note!: string | null;
  public user_id!: number | null;
  public employee_id!: number | null;
  public createdAt!: Date;
}

MeetingLog.init(
  {
    _uuid: id(),
    meeting_id: { type: DataTypes.INTEGER, allowNull: false },
    /** create | update | cancel | start | resume | end | time | submit | approve | return | reopen | file_add | file_del */
    action: { type: DataTypes.STRING(20), allowNull: false },
    note: DataTypes.STRING(500),
    user_id: DataTypes.INTEGER,
    employee_id: DataTypes.INTEGER,
    ...stamps(),
  },
  { sequelize, modelName: "MeetingLog", tableName: "tbl_meeting_log", timestamps: true }
);

Meeting.belongsTo(MeetingRoom, { foreignKey: "room_id", as: "room", constraints: false });
Meeting.hasMany(MeetingPerson, { foreignKey: "meeting_id", as: "people", constraints: false });
Meeting.hasMany(MeetingGuest, { foreignKey: "meeting_id", as: "guests", constraints: false });
Meeting.hasMany(MeetingAgenda, { foreignKey: "meeting_id", as: "agenda", constraints: false });
MeetingRoom.belongsTo(Branch, { foreignKey: "branch_id", as: "branch", constraints: false });
MeetingPerson.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
MeetingPerson.belongsTo(Meeting, { foreignKey: "meeting_id", as: "meeting", constraints: false });
MeetingAction.belongsTo(Task, { foreignKey: "task_id", as: "task", constraints: false });
MeetingAction.belongsTo(Meeting, { foreignKey: "meeting_id", as: "meeting", constraints: false });
MeetingLog.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
MeetingLog.belongsTo(Users, { foreignKey: "user_id", as: "user", constraints: false });

for (const model of [
  MeetingRoom, MeetingSetting, Meeting, MeetingPerson, MeetingGuest, MeetingAgenda, MeetingNote, MeetingAction, MeetingFile, MeetingLog,
]) {
  companyScoped(model);
  autoSync(model);
}

export default Meeting;
