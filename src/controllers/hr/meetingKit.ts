import { Request, Response } from "express";
import moment from "moment";
import { Op, Transaction } from "sequelize";
import {
  ATTEND_ABSENT, ATTEND_LATE, ATTEND_LEAVE, ATTEND_NONE, ATTEND_ON_TIME, FORMAT_ONLINE, FORMAT_ROOM, MEETING_ACTIVE, MEETING_CANCELLED,
  MINUTES_APPROVED, MINUTES_DRAFT, MINUTES_SUBMITTED, Meeting, MeetingAction, MeetingAgenda, MeetingFile, MeetingGuest, MeetingLog, MeetingNote,
  MeetingPerson, MeetingRoom, MeetingSetting, RSVP_NO, RSVP_NONE, RSVP_SUBSTITUTE, RSVP_YES,
} from "../../models/meeting";
import Department from "../../models/department";
import Employee from "../../models/employee";
import Position from "../../models/position";
import Task from "../../models/task";
import Users from "../../models/userModel";
import { currentUser, hasPermission } from "../../middleware/permission";
import { ownPeople, type OwnPeople } from "../../utils/branchPeople";
import { HEAD_OFFICE } from "../../utils/branchScope";
import { acrossBranches } from "../../utils/tenant";
import { sendError } from "../bansi/bansiHelpers";
import { selfEmployee, selfEmployeeId } from "./attendanceController";
import { branchNamer, peopleFor } from "./branchView";
import { profileUrl } from "./hrHelpers";
import { notify } from "./notificationController";
import { TASK_DONE, teamOf } from "./taskController";
import { atLao, clockOf, nowLao, todayLao } from "./workCalendar";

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
export class MeetingError extends Error {
  constructor(message: string, public code = 400) {
    super(message);
  }
}

export type Viewer = {
  hr: boolean;
  employeeId: number | null;
  userId: number | null;
  /** ພະນັກງານຂອງສາຂາ — null = ທັງບໍລິສັດ. HR: ປະຊຸມທີ່ເຫັນ / ຈັດການໄດ້; ທັງ 2 ທາງ: ຄົນທີ່ເລືອກໄດ້ (canPick) */
  own: OwnPeople;
  /** ຊື່ທີ່ບັນທຶກໃນການສົ່ງ / ອະນຸມັດ ແລະ ແຈ້ງເຕືອນ */
  name: string;
};

export const fullName = (e: { first_name?: string | null; last_name?: string | null } | null | undefined) =>
  [e?.first_name, e?.last_name].filter(Boolean).join(" ");

const hrViewer = async (req: Request): Promise<Viewer> => {
  const user = await currentUser(req);
  if (!user) throw new MeetingError("ບັນຊີຜູ້ໃຊ້ຖືກປິດໃຊ້ງານ", 401);
  const employeeId = await selfEmployeeId(req);
  const [employee, own] = await Promise.all([
    employeeId ? acrossBranches(() => Employee.findByPk(employeeId, { attributes: ["first_name", "last_name"] })) : null,
    ownPeople(),
  ]);
  return { hr: true, employeeId, userId: user.user_uuid, own, name: fullName(employee) || user.user_name };
};

const meViewer = async (req: Request): Promise<Viewer> => {
  const self = await selfEmployee(req, []);
  if ("code" in self) throw new MeetingError(self.message, self.code);
  const employeeId = self.employee._uuid;
  const [user, people] = await Promise.all([currentUser(req), peopleFor(employeeId)]);
  return { hr: false, employeeId, userId: user?.user_uuid ?? null, own: people.pick, name: fullName(self.employee) };
};

/** ເລືອກຄົນນີ້ໄດ້ບໍ: ຄົນຂອງສາຂາ, ຕົນເອງ ແລະ ຄົນທີ່ຢູ່ໃນປະຊຸມແລ້ວ (already) */
export const canPick = ({ own, employeeId }: Viewer, id: number, already: number[] = []) => !own || own.has(id) || id === employeeId || already.includes(id);

export const requirePickable = (viewer: Viewer, ids: number[], already: number[], message: string) => {
  if (ids.some((id) => !canPick(viewer, id, already))) throw new MeetingError(message, 403);
};

type Handler = (req: Request<any>, res: Response, viewer: Viewer) => Promise<unknown>;
const run = (viewerOf: (req: Request) => Promise<Viewer>, handler: Handler) => async (req: Request<any>, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    // ຂອບເຂດສາຂາຢູ່ໃນ viewer.own ແລ້ວ — ຄົນ, ຫ້ອງ ແລະ ເວລາຊ້ອນ ຕ້ອງອ່ານທັງບໍລິສັດ
    await acrossBranches(() => handler(req, res, viewer));
  } catch (error) {
    if (error instanceof MeetingError) {
      res.status(error.code).json({ message: error.message });
      return;
    }
    sendError(res, error, "Error in meeting");
  }
};

/** handler ດຽວ ໃຊ້ໄດ້ 2 ທາງ: asMe = ພະນັກງານ, asHr = HR (route ຕ້ອງມີ requireMenu) */
export const asMe = (handler: Handler) => run(meViewer, handler);
export const asHr = (handler: Handler) => run(hrViewer, handler);

/** ເຮັດໃນ transaction — throw (ລວມ MeetingError) = rollback */
export const inTransaction = <T>(fn: (t: Transaction) => Promise<T>) => Meeting.sequelize!.transaction(fn);

/** ນັດປະຊຸມໄດ້ບໍ: HR ທີ່ມີສິດ "ເພີ່ມ" ແລະ ທຸກຄົນທີ່ມີລູກທີມ (ຕາມໂຄງຮ່າງ) */
export const canCreate = async (req: Request, viewer: Viewer) => {
  if (viewer.hr) return hasPermission(await currentUser(req), "creates");
  return !!viewer.employeeId && (await teamOf(viewer.employeeId)).length > 0;
};

export const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
export const numberId = (value: unknown) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};
/** id ໃນ URL (base64) ຂອງ param ໃດກໍ່ໄດ້ */
export const paramId = (req: Request<any>, name = "id") => {
  try {
    return numberId(atob(String(req.params[name]))) ?? 0;
  } catch {
    return 0;
  }
};
export const idList = (value: unknown) => [...new Set((Array.isArray(value) ? value : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
/** "12,15" → [12, 15] */
export const idsOf = (value: string | null | undefined) => String(value ?? "").split(",").map(Number).filter((n) => n > 0);

export const dayText = (date: string) => moment(date).format("DD/MM/YYYY");
export const startOf = (m: Pick<Meeting, "meeting_date" | "start_time">) => atLao(String(m.meeting_date), m.start_time);
export const endOf = (m: Pick<Meeting, "meeting_date" | "end_time">) => atLao(String(m.meeting_date), m.end_time);

type Times = Pick<Meeting, "meeting_date" | "start_time" | "end_time" | "started_at" | "ended_at">;
/** ເປີດແລ້ວລືມກົດປິດ: ເກີນເວລາທີ່ຄວນຈົບດົນກວ່ານີ້ = ຖືວ່າຈົບແລ້ວ (ຍັງຕ້ອງໃສ່ເວລາປິດຈິງກ່ອນສົ່ງບົດບັນທຶກ) */
export const FORGOTTEN_MS = 12 * 60 * 60 * 1000;

/**
 * upcoming ຍັງບໍ່ຮອດເວລານັດ → due ຮອດເວລາແລ້ວ ແຕ່ຍັງບໍ່ໄດ້ກົດ "ເປີດປະຊຸມ" (ຈົນໝົດມື້) → live ເປີດແລ້ວ (ເກີນເວລານັດ ກໍ່ຍັງ live ຈົນກົດປິດ) → ended.
 * ບໍ່ໄດ້ເປີດຈົນໝົດມື້ = ended: ຍັງຂຽນບົດບັນທຶກຍ້ອນຫຼັງໄດ້
 */
export type MeetingState = "cancelled" | "upcoming" | "due" | "live" | "ended";
export const stateOf = (m: Times & Pick<Meeting, "status">, now = new Date()): MeetingState => {
  if (Number(m.status) === MEETING_CANCELLED) return "cancelled";
  if (m.ended_at) return "ended";
  if (m.started_at) return now.getTime() - Math.max(endOf(m).getTime(), new Date(m.started_at).getTime()) < FORGOTTEN_MS ? "live" : "ended";
  if (now < startOf(m)) return "upcoming";
  return now <= atLao(String(m.meeting_date), "23:59") ? "due" : "ended";
};
/** ຍັງຕ້ອງແຈ້ງ / ຖາມຄົນຢູ່ບໍ: ກຳລັງປະຊຸມ ຫຼື ຍັງບໍ່ເຖິງເວລາຈົບຂອງນັດ (ບັນທຶກຍ້ອນຫຼັງ = ບໍ່ຕ້ອງເຊີນ) */
export const stillOn = (m: Times & Pick<Meeting, "status">, now = new Date()) => {
  const state = stateOf(m, now);
  return state === "live" || ((state === "upcoming" || state === "due") && endOf(m) > now);
};

/**
 * ຊ່ວງທີ່ປະຊຸມໃຊ້ ຫ້ອງ / ຄົນ ຕົວຈິງ. ປິດແລ້ວ = ຫວ່າງ (null); ກຳລັງປະຊຸມ = ແຕ່ເວລາເປີດຈິງ ຫາ ເວລາທີ່ຄວນຈົບ
 * (ເປີດກ່ອນ = ຈົບກ່ອນເທົ່າກັນ, ເກີນເວລາ = ຢ່າງໜ້ອຍຫາດຽວນີ້); ຍັງບໍ່ເປີດ = ເວລານັດ
 */
export const busyOf = (m: Times & Pick<Meeting, "status">, now = new Date()) => {
  if (m.ended_at) return null;
  if (!m.started_at || stateOf(m, now) !== "live") return { start: m.start_time, end: m.end_time };
  const opened = new Date(m.started_at).getTime();
  const early = Math.max(0, startOf(m).getTime() - opened);
  const end = new Date(Math.max(endOf(m).getTime() - early, now.getTime()));
  return { start: clockOf(m.started_at)!, end: end <= atLao(String(m.meeting_date), "23:59") ? clockOf(end)! : "23:59" };
};

/** ກົດ "ເປີດປະຊຸມ" ໄດ້ບໍ: ໃນມື້ຂອງນັດ (ກ່ອນ ຫຼື ຫຼັງເວລານັດ ກໍ່ໄດ້), ຍັງບໍ່ໄດ້ເປີດ, ຍັງບໍ່ສົ່ງບົດບັນທຶກ */
export const canStartNow = (m: Meeting, now = new Date()) =>
  !m.started_at && Number(m.minutes_status) === MINUTES_DRAFT && String(m.meeting_date) === todayLao() && ["upcoming", "due"].includes(stateOf(m, now));

// ================= ສິດ

export type Rights = {
  chair: boolean;
  secretary: boolean;
  creator: boolean;
  /** ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມ (ລວມຄົນແທນ) */
  invited: boolean;
  /** ແກ້ນັດ, ໝາຍການເຂົ້າ, ຂຽນບົດບັນທຶກ, ແນບເອກະສານ */
  manage: boolean;
  /** ອະນຸມັດ / ສົ່ງຄືນ / ເປີດບົດບັນທຶກຄືນ — ປະທານ; HR ເຮັດແທນໄດ້ (ບໍ່ແມ່ນປະຊຸມລັບ) */
  approve: boolean;
  /** ເຫັນເນື້ອໃນ (ຫົວຂໍ້, ວາລະ, ໄຟລ໌) */
  content: boolean;
  /** ເຫັນບົດບັນທຶກ: ຜູ້ຈັດການ ເຫັນຕະຫຼອດ, ຜູ້ເຂົ້າຮ່ວມ ເຫັນຫຼັງອະນຸມັດ */
  minutes: boolean;
};

/** ມີຄົນຂອງສາຂາຢູ່ໃນປະຊຸມນີ້ບໍ (ປະທານ, ເລຂາ, ຜູ້ນັດ ຫຼື ຜູ້ເຂົ້າຮ່ວມ); ບໍ່ຈຳກັດສາຂາ = true */
const hasOwnPeople = (m: Meeting, invitedIds: Iterable<number>, { own }: Viewer) =>
  !own || [m.chair_id, m.secretary_id, m.created_by_employee_id, ...invitedIds].some((id) => own.has(Number(id)));

export const rightsOf = (m: Meeting, people: Iterable<number>, viewer: Viewer): Rights => {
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
    minutes: manage || ((invited || guestOf) && Number(m.minutes_status) === MINUTES_APPROVED),
  };
};

/** ຢູ່ໃນລາຍການຂອງຄົນນີ້ບໍ: HR ທັງບໍລິສັດ = ທຸກອັນ; ບັນຊີຂອງສາຂາ = ມີຄົນຂອງສາຂາ ຫຼື ກ່ຽວກັບຕົນເອງ */
export const concerns = (m: Meeting, invitedIds: number[], viewer: Viewer) =>
  rightsOf(m, invitedIds, viewer).content || (viewer.hr && hasOwnPeople(m, invitedIds, viewer));

/**
 * ປະຊຸມ + ສິດຂອງຄົນເບິ່ງ. ບໍ່ພົບ / ບໍລິສັດອື່ນ / ບໍ່ໄດ້ຖືກເຊີນ = 404 ຄືກັນ (ບໍ່ບອກວ່າມີປະຊຸມນັ້ນຢູ່).
 * need: content = ຕ້ອງເຫັນເນື້ອໃນໄດ້, manage / approve = ຕ້ອງມີສິດນັ້ນ
 */
export const findMeeting = async (id: number, viewer: Viewer, need: "view" | "content" | "manage" | "approve" = "view", t?: Transaction) => {
  const meeting = id ? await Meeting.findByPk(id, { transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}) }) : null;
  if (!meeting) throw new MeetingError("ບໍ່ພົບການປະຊຸມ", 404);
  const people = await MeetingPerson.findAll({ where: { meeting_id: id }, order: [["_uuid", "ASC"]], transaction: t });
  const rights = rightsOf(meeting, people.map((p) => p.employee_id), viewer);
  if (!concerns(meeting, people.map((p) => Number(p.employee_id)), viewer)) throw new MeetingError("ບໍ່ພົບການປະຊຸມ", 404);
  if (need === "content" && !rights.content) throw new MeetingError("ປະຊຸມລັບ — ເບິ່ງໄດ້ສະເພາະຜູ້ຖືກເຊີນ", 403);
  if (need === "manage" && !rights.manage) throw new MeetingError("ສະເພາະ ປະທານ, ເລຂາ ຫຼື ຜູ້ນັດປະຊຸມ", 403);
  if (need === "approve" && !rights.approve) throw new MeetingError("ສະເພາະປະທານຂອງການປະຊຸມ", 403);
  return { meeting, people, rights };
};

/** ຍັງແກ້ໄດ້ບໍ: ບໍ່ຍົກເລີກ ແລະ ບົດບັນທຶກຍັງບໍ່ອະນຸມັດ; ສົ່ງໃຫ້ປະທານແລ້ວ = ສະເພາະປະທານ (ຫຼື HR) ແກ້ */
export const canEditNow = (m: Meeting, rights: Rights) =>
  rights.manage && Number(m.status) === MEETING_ACTIVE
  && (Number(m.minutes_status) === MINUTES_DRAFT || (Number(m.minutes_status) === MINUTES_SUBMITTED && rights.approve));

export const requireEditable = (m: Meeting, rights: Rights) => {
  if (Number(m.status) !== MEETING_ACTIVE) throw new MeetingError("ປະຊຸມນີ້ຖືກຍົກເລີກແລ້ວ");
  if (Number(m.minutes_status) === MINUTES_APPROVED) throw new MeetingError("ບົດບັນທຶກອະນຸມັດແລ້ວ — ຕ້ອງເປີດຄືນກ່ອນຈຶ່ງແກ້ໄດ້");
  if (!canEditNow(m, rights)) throw new MeetingError("ບົດບັນທຶກສົ່ງໃຫ້ປະທານແລ້ວ — ລໍປະທານອະນຸມັດ ຫຼື ສົ່ງຄືນ");
};

// ================= ໄທມ໌ໄລນ໌, ຕັ້ງຄ່າ, ແຈ້ງເຕືອນ

export const logMeeting = (meetingId: number, action: string, viewer: Viewer, note: string | null = null, t?: Transaction) =>
  MeetingLog.create({
    meeting_id: meetingId, action, note: note?.slice(0, 500) ?? null,
    employee_id: viewer.employeeId, user_id: viewer.employeeId ? null : viewer.userId,
  }, { transaction: t });

export const DEFAULT_LATE_MINUTES = 5;
export const lateMinutes = async () => {
  const row = await MeetingSetting.findOne({ order: [["_uuid", "ASC"]] });
  return row ? Number(row.late_minutes) : DEFAULT_LATE_MINUTES;
};

export const placeOf = (m: Pick<Meeting, "format" | "place">, roomName: string | null | undefined) =>
  Number(m.format) === FORMAT_ROOM ? roomName || "ຫ້ອງປະຊຸມ" : Number(m.format) === FORMAT_ONLINE ? "ອອນລາຍ" : m.place || "ນອກສະຖານທີ່";

/** "20/12/2026 · 09:00–10:00 · ຫ້ອງໃຫຍ່" */
export const whenText = (m: Pick<Meeting, "meeting_date" | "start_time" | "end_time" | "format" | "place">, roomName?: string | null) =>
  `${dayText(String(m.meeting_date))} · ${m.start_time}–${m.end_time} · ${placeOf(m, roomName)}`;

/** ແຈ້ງຄົນໃນປະຊຸມ (ບໍ່ແຈ້ງຕົນເອງ) — ref "meeting:<id>" ໃຫ້ກົດເປີດໄດ້; suffix ໃຊ້ກັນເຕືອນຊ້ຳ */
export const notifyPeople = (meeting: Meeting, employeeIds: Iterable<number>, viewer: Viewer | null, title: string, lines: (string | null | undefined)[], suffix = "") =>
  notify([...new Set([...employeeIds].map(Number))].filter((id) => id > 0 && id !== viewer?.employeeId).map((employee_id) => ({
    employee_id,
    type: "meeting",
    title,
    body: lines.filter(Boolean).join("\n"),
    ref: `meeting:${meeting._uuid}${suffix}`,
    createdbyid: viewer?.userId ?? null,
    push: true,
  })));

// ================= ຂໍ້ມູນທີ່ສົ່ງໃຫ້ໜ້າເວັບ

export type PersonRef = {
  _uuid: number; emp_code: string; first_name: string; last_name: string | null; profile_url: string | null; position: string | null; department: string | null;
  /** null = ສຳນັກງານໃຫຍ່ */
  branch_id: number | null;
  /** ຊື່ສາຂາ — null = ບໍລິສັດບໍ່ໃຊ້ສາຂາ */
  branch: { _uuid: number; name: string } | null;
};

/** ພະນັກງານ (ລວມຄົນທີ່ລາອອກແລ້ວ) ຕາມລະຫັດ */
export const peopleById = async (ids: Iterable<number | null | undefined>) => {
  const list = [...new Set([...ids].map(Number).filter((n) => n > 0))];
  if (!list.length) return new Map<number, PersonRef>();
  const [branchOf, rows] = await Promise.all([branchNamer(), Employee.findAll({
    where: { _uuid: { [Op.in]: list } },
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id"],
    include: [{ model: Department, as: "department", attributes: ["depart_name"] }, { model: Position, as: "position", attributes: ["position_name"] }],
  })]);
  return new Map(rows.map((row) => {
    const e: any = row.get({ plain: true });
    return [Number(e._uuid), {
      _uuid: e._uuid, emp_code: e.emp_code, first_name: e.first_name, last_name: e.last_name, profile_url: profileUrl(e.profile),
      position: e.position?.position_name ?? null, department: e.department?.depart_name ?? null,
      branch_id: e.branch_id ?? null, branch: branchOf(e.branch_id),
    }] as const;
  }));
};

/** ສິ່ງທີ່ລໍຄົນນີ້ເຮັດ: rsvp ຕອບຮັບ, start ເປີດປະຊຸມ (ຮອດເວລາແລ້ວ), minutes ຂຽນບົດບັນທຶກ, approve ອະນຸມັດ, ack ຮັບຊາບ */
export type Need = "rsvp" | "start" | "minutes" | "approve" | "ack";

export const needsOf = (m: Meeting, people: MeetingPerson[], viewer: Viewer, now = new Date()): Need[] => {
  const me = viewer.employeeId;
  if (!me || Number(m.status) !== MEETING_ACTIVE) return [];
  const mine = people.find((p) => Number(p.employee_id) === me);
  const state = stateOf(m, now);
  const status = Number(m.minutes_status);
  const needs: Need[] = [];
  const writer = Number(m.secretary_id ?? m.chair_id) === me;
  if (mine && (state === "upcoming" || (state === "due" && endOf(m) > now)) && Number(mine.rsvp) === RSVP_NONE) needs.push("rsvp");
  if (state === "due" && writer) needs.push("start");
  if (state === "ended" && status === MINUTES_DRAFT && writer) needs.push("minutes");
  if (status === MINUTES_SUBMITTED && Number(m.chair_id) === me) needs.push("approve");
  if (mine && status === MINUTES_APPROVED && !mine.acknowledged_at) needs.push("ack");
  return needs;
};

const HIDDEN_TITLE = "ປະຊຸມລັບ";

/** ຫົວຂໍ້ / ບ່ອນ ຂອງປະຊຸມລັບ ບໍ່ອອກໄປຫາ HR ທີ່ບໍ່ກ່ຽວຂ້ອງ */
const headOf = (m: Meeting, content: boolean) => ({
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
  actual_start: clockOf(m.started_at),
  actual_end: clockOf(m.ended_at),
  is_private: Number(m.is_private) === 1,
  chair_id: m.chair_id,
  secretary_id: m.secretary_id,
  series_id: m.series_id,
  repeat_rule: m.repeat_rule,
  status: Number(m.status),
  state: stateOf(m),
  minutes_status: Number(m.minutes_status),
  restricted: !content,
});

const countOf = (people: MeetingPerson[], key: "rsvp" | "attendance", ...values: number[]) => people.filter((p) => values.includes(Number(p[key]))).length;

/** ລາຍການປະຊຸມ (ໃຊ້ກັບ list ທັງສອງທາງ) */
export const presentList = async (rows: Meeting[], viewer: Viewer) => {
  const people = await peopleById(rows.flatMap((m) => [m.chair_id, ...(m.people ?? []).map((p) => p.employee_id)]));
  // ນັດຊ້ຳ: ຖາມຄຳຕອບຢູ່ຄັ້ງທີ່ໃກ້ທີ່ສຸດຄັ້ງດຽວ (ຕອບ "ເຂົ້າຮ່ວມ" = ທຸກຄັ້ງ) — ບໍ່ໃຫ້ປ້າຍນັບທຸກອາທິດ
  const asked = new Map<number, Meeting>();
  const needs = new Map(rows.map((m) => [m._uuid, needsOf(m, m.people ?? [], viewer)]));
  for (const m of rows) {
    const series = Number(m.series_id);
    if (!series || !needs.get(m._uuid)!.includes("rsvp")) continue;
    const first = asked.get(series);
    if (!first || String(m.meeting_date) < String(first.meeting_date)) asked.set(series, m);
  }
  return rows.map((m) => {
    const list = m.people ?? [];
    const rights = rightsOf(m, list.map((p) => p.employee_id), viewer);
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
      branch_ids: [...new Set([m.chair_id, ...list.map((p) => p.employee_id)].map((id) => people.get(Number(id))).filter((p) => !!p).map((p) => Number(p!.branch_id) || HEAD_OFFICE))],
      people_total: list.length,
      guests_total: m.guests?.length ?? 0,
      rsvp_yes: countOf(list, "rsvp", RSVP_YES),
      rsvp_no: countOf(list, "rsvp", RSVP_NO, RSVP_SUBSTITUTE),
      rsvp_waiting: countOf(list, "rsvp", RSVP_NONE),
      attended: countOf(list, "attendance", ATTEND_ON_TIME, ATTEND_LATE),
      late: countOf(list, "attendance", ATTEND_LATE),
      absent: countOf(list, "attendance", ATTEND_ABSENT),
      on_leave: countOf(list, "attendance", ATTEND_LEAVE),
      unmarked: countOf(list, "attendance", ATTEND_NONE),
      my_role: rights.chair ? "chair" : rights.secretary ? "secretary" : rights.invited ? "member" : rights.creator ? "creator" : null,
      my_rsvp: mine ? Number(mine.rsvp) : null,
      can_manage: rights.manage,
      can_start: canEditNow(m, rights) && canStartNow(m),
      needs: needs.get(m._uuid)!.filter((need) => need !== "rsvp" || !m.series_id || asked.get(Number(m.series_id)) === m),
    };
  });
};

/** ວຽກທີ່ມອບໝາຍໃນປະຊຸມ + ສະຖານະປັດຈຸບັນໃນກະດານວຽກ */
const presentActions = (rows: MeetingAction[], people: Map<number, PersonRef>, today: string) => rows.map((a) => {
  const task = a.task ?? null;
  return {
    _uuid: a._uuid,
    meeting_id: a.meeting_id,
    agenda_id: a.agenda_id,
    task_id: a.task_id,
    title: a.title,
    due_date: a.due_date,
    assignees: idsOf(a.assignee_ids).flatMap((id) => people.get(id) ?? []),
    /** 1 ລໍຖ້າ, 2 ກຳລັງເຮັດ, 3 ສຳເລັດ; null = ວຽກຖືກລຶບອອກຈາກກະດານແລ້ວ */
    task_status: task ? Number(task.status) : null,
    overdue: !!task && Number(task.status) !== TASK_DONE && !!task.due_date && String(task.due_date) < today,
    meeting_title: a.meeting?.title ?? null,
    meeting_date: a.meeting ? String(a.meeting.meeting_date) : null,
  };
});

const taskInclude = { model: Task, as: "task", attributes: ["_uuid", "status", "due_date", "archived"] };

/** ວຽກທີ່ຍັງຄ້າງຈາກຄັ້ງກ່ອນໆ ຂອງນັດຊ້ຳຊຸດດຽວກັນ — ທວນຕອນເລີ່ມປະຊຸມ */
const openActionsBefore = async (m: Meeting, rights: Rights) => {
  if (!m.series_id) return [];
  const earlier = await Meeting.findAll({
    where: {
      series_id: m.series_id, status: MEETING_ACTIVE, meeting_date: { [Op.lte]: m.meeting_date }, _uuid: { [Op.ne]: m._uuid },
      // ຜູ້ເຂົ້າຮ່ວມ ເຫັນສະເພາະຈາກບົດບັນທຶກທີ່ອະນຸມັດແລ້ວ
      ...(rights.manage ? {} : { minutes_status: MINUTES_APPROVED }),
    },
    attributes: ["_uuid", "meeting_date", "start_time"],
  });
  const ids = earlier.filter((e) => startOf(e) < startOf(m)).map((e) => e._uuid);
  if (!ids.length) return [];
  const rows = await MeetingAction.findAll({
    where: { meeting_id: { [Op.in]: ids } },
    include: [taskInclude, { model: Meeting, as: "meeting", attributes: ["title", "meeting_date"] }],
    order: [["_uuid", "ASC"]],
  });
  return rows.filter((a) => a.task && Number(a.task.status) !== TASK_DONE && Number(a.task.archived) !== 1);
};

/** ລາຍລະອຽດເຕັມຂອງປະຊຸມ — ສ່ວນທີ່ຄົນເບິ່ງບໍ່ມີສິດ ສົ່ງເປັນຄ່າວ່າງ */
export const detailOf = async (id: number, viewer: Viewer) => {
  const { meeting, people, rights } = await findMeeting(id, viewer);
  const none = Promise.resolve([] as any[]);
  const [room, guests, agenda, notes, actions, previous, files, series, logs, late] = await Promise.all([
    meeting.room_id ? MeetingRoom.findByPk(meeting.room_id, { attributes: ["_uuid", "name"] }) : null,
    MeetingGuest.findAll({ where: { meeting_id: id }, order: [["_uuid", "ASC"]] }),
    rights.content ? MeetingAgenda.findAll({ where: { meeting_id: id }, order: [["sort", "ASC"], ["_uuid", "ASC"]] }) : none,
    rights.minutes ? MeetingNote.findAll({ where: { meeting_id: id }, order: [["_uuid", "ASC"]] }) : none,
    rights.minutes ? MeetingAction.findAll({ where: { meeting_id: id }, include: [taskInclude], order: [["_uuid", "ASC"]] }) : none,
    rights.content ? openActionsBefore(meeting, rights) : none,
    rights.content ? MeetingFile.findAll({ where: { meeting_id: id }, attributes: ["_uuid", "original_name", "mime_type", "file_size", "createdAt"], order: [["_uuid", "ASC"]] }) : none,
    meeting.series_id
      ? Meeting.findAll({ where: { series_id: meeting.series_id, status: MEETING_ACTIVE }, attributes: ["_uuid"], order: [["meeting_date", "ASC"], ["start_time", "ASC"]], raw: true })
      : none,
    rights.manage
      ? MeetingLog.findAll({
        where: { meeting_id: id }, order: [["_uuid", "DESC"]],
        include: [{ model: Employee, as: "employee", attributes: ["first_name", "last_name"] }, { model: Users, as: "user", attributes: ["user_name"] }],
      })
      : none,
    lateMinutes(),
  ]);
  meeting.room = room;
  const known = await peopleById([
    meeting.chair_id, meeting.secretary_id, ...people.flatMap((p) => [p.employee_id, p.substitute_id, p.substitute_for]),
    ...agenda.map((a: MeetingAgenda) => a.presenter_id), ...notes.map((n: MeetingNote) => n.employee_id),
    ...[...actions, ...previous].flatMap((a: MeetingAction) => idsOf(a.assignee_ids)),
  ]);
  const guestName = new Map(guests.map((g) => [g._uuid, g.name]));
  const today = todayLao();
  const now = new Date();
  const mine = people.find((p) => Number(p.employee_id) === viewer.employeeId);
  const weight = (p: MeetingPerson) =>
    Number(p.employee_id) === Number(meeting.chair_id) ? 0 : Number(p.employee_id) === Number(meeting.secretary_id) ? 1 : Number(p.required) === 1 ? 2 : 3;
  const state = stateOf(meeting, now);
  const editable = canEditNow(meeting, rights);
  const draft = rights.manage && Number(meeting.status) === MEETING_ACTIVE && Number(meeting.minutes_status) === MINUTES_DRAFT;
  // ຊ້າ = ຫຼັງເວລານັດ ຫຼື ຫຼັງເວລາເປີດຈິງ (ອັນທີ່ຊ້າກວ່າ) + ນາທີທີ່ຜ່ອນ; ຍັງບໍ່ເປີດ = ຍັງບໍ່ມີໃຜຊ້າ
  const lateAfter = meeting.started_at ? new Date(Math.max(startOf(meeting).getTime(), new Date(meeting.started_at).getTime()) + late * 60 * 1000) : null;
  const position = series.findIndex((s: any) => Number(s._uuid) === id);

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
    late_after: clockOf(lateAfter),
    people: [...people].sort((a, b) => weight(a) - weight(b) || a._uuid - b._uuid).map((p) => ({
      employee_id: Number(p.employee_id),
      ...(known.get(Number(p.employee_id)) ?? { emp_code: "", first_name: "—", last_name: null, profile_url: null, position: null, department: null }),
      required: Number(p.required) === 1,
      rsvp: Number(p.rsvp),
      rsvp_note: rights.manage || p === mine ? p.rsvp_note : null,
      rsvp_at: p.rsvp_at,
      substitute: p.substitute_id ? fullName(known.get(Number(p.substitute_id))) : null,
      substitute_for: p.substitute_for ? fullName(known.get(Number(p.substitute_for))) : null,
      substitute_for_id: p.substitute_for,
      attendance: Number(p.attendance),
      check_in: clockOf(p.check_in_at),
      acknowledged_at: p.acknowledged_at,
    })),
    guests: guests.map((g) => ({
      _uuid: g._uuid, name: rights.content ? g.name : "—", organization: rights.content ? g.organization : null,
      phone: rights.manage ? g.phone : null, attended: g.attended === null ? null : Number(g.attended) === 1,
    })),
    agenda: agenda.map((a: MeetingAgenda) => ({
      _uuid: a._uuid, title: a.title, presenter_id: a.presenter_id, presenter_name: a.presenter_id ? fullName(known.get(Number(a.presenter_id))) : null,
      minutes: a.minutes, notes: rights.minutes ? a.notes : null,
    })),
    notes: notes.map((n: MeetingNote) => ({
      _uuid: n._uuid, agenda_id: n.agenda_id, kind: Number(n.kind), body: n.body, employee_id: n.employee_id, guest_id: n.guest_id,
      by_name: n.employee_id ? fullName(known.get(Number(n.employee_id))) : n.guest_id ? guestName.get(Number(n.guest_id)) ?? null : null,
      vote_yes: n.vote_yes, vote_no: n.vote_no, vote_abstain: n.vote_abstain,
    })),
    actions: presentActions(actions, known, today),
    previous_actions: presentActions(previous, known, today),
    files,
    timeline: logs.map((row: MeetingLog) => {
      const l: any = row.get({ plain: true });
      return { _uuid: l._uuid, action: l.action, note: l.note, createdAt: l.createdAt, by: fullName(l.employee) || l.user?.user_name || "—" };
    }),
    my: {
      role: rights.chair ? "chair" : rights.secretary ? "secretary" : rights.invited ? "member" : rights.creator ? "creator" : null,
      employee_id: viewer.employeeId,
      rsvp: mine ? Number(mine.rsvp) : null,
      rsvp_note: mine?.rsvp_note ?? null,
      /** ຍັງຕອບ / ປ່ຽນຄຳຕອບໄດ້ */
      can_answer: !!mine && stillOn(meeting, now),
      acknowledged: !!mine?.acknowledged_at,
      /** ຄົນແທນ ຕອບຮັບ / ບໍ່ໄດ້ ໄດ້ ແຕ່ສົ່ງຕໍ່ໃຫ້ຄົນອື່ນບໍ່ໄດ້ */
      is_substitute: !!mine?.substitute_for,
      needs: needsOf(meeting, people, viewer, now),
    },
    can: {
      manage: rights.manage,
      edit: editable,
      attendance: editable && checkInOpen(meeting, now),
      start: editable && canStartNow(meeting, now),
      /** ປິດປະຊຸມ; ປິດແລ້ວ = ແກ້ເວລາຈິງ; ບໍ່ໄດ້ກົດເປີດ ແຕ່ປະຊຸມແລ້ວ = ໃສ່ເວລາຈິງຍ້ອນຫຼັງ */
      end: draft && (!!meeting.started_at || now >= startOf(meeting)),
      /** ປິດຜິດ / ປະຊຸມຕໍ່ ໃນມື້ດຽວກັນ */
      resume: draft && !!meeting.ended_at && String(meeting.meeting_date) === today,
      submit: draft && isOver(meeting, now),
      approve: rights.approve && Number(meeting.status) === MEETING_ACTIVE && Number(meeting.minutes_status) === MINUTES_SUBMITTED,
      reopen: rights.approve && Number(meeting.status) === MEETING_ACTIVE && Number(meeting.minutes_status) === MINUTES_APPROVED,
      minutes: rights.minutes,
    },
    server_time: nowLao().format("YYYY-MM-DD HH:mm"),
  };
};

/** ໝາຍການເຂົ້າປະຊຸມໄດ້ ຕັ້ງແຕ່ 1 ຊົ່ວໂມງກ່ອນເວລານັດ ຫຼື ຕັ້ງແຕ່ເປີດປະຊຸມ */
const CHECK_IN_OPENS_MS = 60 * 60 * 1000;
export const checkInOpen = (m: Meeting, now = new Date()) => !!m.started_at || now.getTime() >= startOf(m).getTime() - CHECK_IN_OPENS_MS;

/** ປະຊຸມຈົບແທ້ແລ້ວ (ສົ່ງບົດບັນທຶກໄດ້): ກົດປິດແລ້ວ ຫຼື ຂຽນຍ້ອນຫຼັງຂອງນັດທີ່ຜ່ານມື້ໄປແລ້ວ ໂດຍບໍ່ໄດ້ກົດເປີດ */
export const isOver = (m: Meeting, now = new Date()) => !!m.ended_at || (!m.started_at && stateOf(m, now) === "ended");
