import { Request } from "express";
import moment from "moment";
import { Op, Transaction } from "sequelize";
import {
  ATTEND_LEAVE, ATTEND_NONE, FORMAT_ONLINE, FORMAT_OUTSIDE, FORMAT_ROOM, MEETING_ACTIVE, MEETING_CANCELLED, MEETING_KINDS, MINUTES_APPROVED,
  MINUTES_DRAFT, Meeting, MeetingAction, MeetingAgenda, MeetingGuest, MeetingNote, MeetingPerson, MeetingRoom, REPEAT_RULES, RSVP_NO, RSVP_NONE,
  RSVP_SUBSTITUTE, RSVP_YES, type RepeatRule,
} from "../../models/meeting";
import Branch from "../../models/branch";
import Department from "../../models/department";
import Employee from "../../models/employee";
import LeaveRequest from "../../models/leaveRequest";
import Position from "../../models/position";
import { toDateOnly } from "../bansi/bansiHelpers";
import { profileUrl } from "./hrHelpers";
import { HEAD_OFFICE } from "../../utils/branchScope";
import { branchNamer } from "./branchView";
import {
  MeetingError, asHr, asMe, busyOf, canCreate, canPick, concerns, dayText, detailOf, findMeeting, fullName, idList, inTransaction, lateMinutes, logMeeting, notifyPeople,
  numberId, paramId, presentList, requireEditable, requirePickable, startOf, stateOf, stillOn, text, whenText, type Viewer,
} from "./meetingKit";
import { HHMM, WORKING, dutyWindowOf, holidaysBetween, minutesOf, nowLao, todayLao, workRulesOf, findCompany } from "./workCalendar";
import { blocksOf, hrFeatures, loadSchedule, planOf } from "./workSchedule";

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

const readRange = (req: Request<any>) => {
  const today = todayLao();
  const from = toDateOnly(req.query.from) ?? moment(today).subtract(30, "days").format("YYYY-MM-DD");
  const to = toDateOnly(req.query.to) ?? moment(today).add(60, "days").format("YYYY-MM-DD");
  if (to < from) throw new MeetingError("ຊ່ວງວັນທີບໍ່ຖືກຕ້ອງ");
  if (moment(to).diff(moment(from), "days") > MAX_RANGE_DAYS) throw new MeetingError("ຊ່ວງວັນທີຍາວເກີນໄປ (ບໍ່ເກີນ 1 ປີ)");
  return { from, to };
};

const listInclude: any = [
  { model: MeetingRoom, as: "room", attributes: ["_uuid", "name"] },
  { model: MeetingPerson, as: "people", separate: true, attributes: ["meeting_id", "employee_id", "required", "rsvp", "attendance", "acknowledged_at"], order: [["_uuid", "ASC"]] },
  { model: MeetingGuest, as: "guests", separate: true, attributes: ["_uuid", "meeting_id"] },
];
const listOrder: any = [["meeting_date", "ASC"], ["start_time", "ASC"], ["_uuid", "ASC"]];

/** ປະຊຸມທີ່ກ່ຽວກັບພະນັກງານຄົນນີ້ (ຖືກເຊີນ, ປະທານ, ເລຂາ, ຜູ້ນັດ) */
const myMeetings = async (me: number, range: { from: string; to: string }, extra: Record<string, unknown> = {}) => {
  const dates = { meeting_date: { [Op.between]: [range.from, range.to] }, ...extra };
  const rows: any[] = await MeetingPerson.findAll({
    where: { employee_id: me },
    attributes: ["meeting_id"],
    include: [{ model: Meeting, as: "meeting", attributes: [], required: true, where: dates }],
    raw: true,
  });
  return Meeting.findAll({
    where: {
      ...dates,
      [Op.or]: [{ _uuid: { [Op.in]: rows.map((r) => Number(r.meeting_id)) } }, { chair_id: me }, { secretary_id: me }, { created_by_employee_id: me }],
    },
    include: listInclude,
    order: listOrder,
  });
};

/** GET /meeting/fetch — HR: ທຸກປະຊຸມຂອງບໍລິສັດໃນຊ່ວງ (ບັນຊີຂອງສາຂາ: ທີ່ມີຄົນຂອງສາຂາ) */
export const getMeetings = asHr(async (req, res, viewer) => {
  const { from, to } = readRange(req);
  const all = await Meeting.findAll({ where: { meeting_date: { [Op.between]: [from, to] } }, include: listInclude, order: listOrder });
  const rows = all.filter((m) => concerns(m, (m.people ?? []).map((p) => Number(p.employee_id)), viewer));
  res.status(200).json({ data: await presentList(rows, viewer), from, to, today: todayLao(), can_create: await canCreate(req, viewer) });
});

/** GET /meeting/me — ປະຊຸມຂອງຂ້ອຍໃນຊ່ວງ */
export const getMyMeetings = asMe(async (req, res, viewer) => {
  const { from, to } = readRange(req);
  const rows = await myMeetings(viewer.employeeId!, { from, to });
  res.status(200).json({ data: await presentList(rows, viewer), from, to, today: todayLao(), can_create: await canCreate(req, viewer) });
});

/** GET /meeting/me/pending — ປະຊຸມທີ່ລໍຂ້ອຍ: ຕອບຮັບ, ຂຽນບົດບັນທຶກ, ອະນຸມັດ, ຮັບຊາບ (ປ້າຍຈຳນວນໃນ "ຂອງຂ້ອຍ") */
export const getMyPendingMeetings = asMe(async (_req, res, viewer) => {
  const today = todayLao();
  const rows = await myMeetings(viewer.employeeId!, {
    from: moment(today).subtract(90, "days").format("YYYY-MM-DD"), to: moment(today).add(90, "days").format("YYYY-MM-DD"),
  }, { status: MEETING_ACTIVE });
  const data = (await presentList(rows, viewer)).filter((m) => m.needs.length);
  res.status(200).json({ data, total: data.length });
});

/** GET …/:id */
const getDetail = async (req: Request<any>, res: any, viewer: Viewer) => {
  res.status(200).json({ data: await detailOf(paramId(req), viewer) });
};
export const getMeeting = asHr(getDetail);
export const getMyMeeting = asMe(getDetail);

/** GET …/options — ຂໍ້ມູນຂອງຟອມນັດປະຊຸມ. ພະນັກງານທີ່ເລືອກໄດ້ (canPick): ຊື່, ຮູບ, ຕຳແໜ່ງ ເທົ່ານັ້ນ (ບໍ່ມີເບີໂທ / ເງິນເດືອນ) */
const getOptions = async (req: Request<any>, res: any, viewer: Viewer) => {
  const allowed = await canCreate(req, viewer);
  const { useBranches } = await hrFeatures();
  const [rooms, employees, departments, branches, late, branchOf] = await Promise.all([
    MeetingRoom.findAll({ where: { status: 1 }, attributes: ["_uuid", "name", "branch_id", "seats", "note"], order: [["sort", "ASC"], ["name", "ASC"]] }),
    Employee.findAll({
      where: { work_status: WORKING },
      attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "department_id", "branch_id"],
      include: [{ model: Department, as: "department", attributes: ["depart_name"] }, { model: Position, as: "position", attributes: ["position_name"] }],
      order: [["first_name", "ASC"], ["_uuid", "ASC"]],
    }),
    Department.findAll({ attributes: ["_uuid", "depart_name"], order: [["sort", "ASC"], ["depart_code", "ASC"]] }),
    useBranches ? Branch.findAll({ where: { status: 1 }, attributes: ["_uuid", "name"], order: [["sort", "ASC"], ["_uuid", "ASC"]] }) : [],
    lateMinutes(),
    branchNamer(),
  ]);
  const people = employees.filter((e) => canPick(viewer, e._uuid));
  // ທຸກຄົນຢູ່ແຫ່ງດຽວ (ບັນຊີຂອງສາຂາ) = ບໍ່ຕ້ອງບອກສາຂາ
  const severalBranches = new Set(people.map((e) => Number(e.branch_id) || HEAD_OFFICE)).size > 1;
  res.status(200).json({
    data: {
      can_create: allowed,
      me: viewer.employeeId,
      rooms,
      employees: people.map((row) => {
        const e: any = row.get({ plain: true });
        return {
          _uuid: e._uuid, emp_code: e.emp_code, first_name: e.first_name, last_name: e.last_name, profile_url: profileUrl(e.profile),
          department_id: e.department_id, branch_id: e.branch_id ?? null, branch: severalBranches ? branchOf(e.branch_id) : null, department: e.department?.depart_name ?? null, position: e.position?.position_name ?? null,
        };
      }),
      departments,
      branches,
      late_minutes: late,
    },
  });
};
export const getMeetingOptions = asHr(getOptions);
export const getMyMeetingOptions = asMe(getOptions);

// ================= ກວດເວລາຊ້ອນ

type Slot = { start: string; end: string };
/** ຊ່ວງຈິງຂອງປະຊຸມ ທີ່ຊ້ອນກັບ slot — null = ບໍ່ຊ້ອນ (ຫຼື ປິດແລ້ວ). ປະຊຸມທີ່ກຳລັງເກີນເວລາ ນັບຮອດດຽວນີ້ */
const overlapOf = (m: Meeting, { start, end }: Slot) => {
  const busy = busyOf(m);
  return busy && busy.start < end && busy.end > start ? busy : null;
};
const BUSY_FIELDS = ["_uuid", "room_id", "meeting_date", "start_time", "end_time", "started_at", "ended_at", "status"];

/** ນັດອື່ນທີ່ໃຊ້ຫ້ອງໃນເວລາດຽວກັນ (roomId null = ທຸກຫ້ອງ) */
const roomClashes = async (roomId: number | null, dates: string[], slot: Slot, exceptIds: number[], t?: Transaction) => {
  const rows = await Meeting.findAll({
    where: {
      room_id: roomId ?? { [Op.ne]: null }, format: FORMAT_ROOM, status: MEETING_ACTIVE, ended_at: null, meeting_date: { [Op.in]: dates },
      ...(exceptIds.length ? { _uuid: { [Op.notIn]: exceptIds } } : {}),
    } as any,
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
const requireFreeRoom = async (roomId: number | null, dates: string[], slot: Slot, exceptIds: number[], t: Transaction) => {
  if (!roomId) return;
  const room = await MeetingRoom.findByPk(roomId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!room) throw new MeetingError("ບໍ່ພົບຫ້ອງປະຊຸມ");
  const clashes = await roomClashes(roomId, dates, slot, exceptIds, t);
  if (!clashes.length) return;
  const days = clashes.slice(0, 4).map((c) => `${dayText(c.meeting_date)} ${c.start_time}–${c.end_time}`).join(", ");
  throw new MeetingError(`ຫ້ອງ "${room.name}" ບໍ່ຫວ່າງ: ${days}${clashes.length > 4 ? ` ແລະ ອີກ ${clashes.length - 4} ຄັ້ງ` : ""}`);
};

type Reason = { type: "meeting" | "leave" | "off" | "hours"; text: string };

/** ຄົນທີ່ຕິດ ໃນມື້ ແລະ ເວລານັ້ນ — ເຕືອນເທົ່ານັ້ນ (ຍັງນັດໄດ້). ບໍ່ບອກຊື່ປະຊຸມອື່ນ (ອາດເປັນປະຊຸມລັບ) */
const peopleConflicts = async (ids: number[], date: string, slot: Slot, exceptId: number | null) => {
  if (!ids.length) return [];
  const [busy, leaves, sched, employees] = await Promise.all([
    MeetingPerson.findAll({
      where: { employee_id: { [Op.in]: ids }, rsvp: { [Op.notIn]: [RSVP_NO, RSVP_SUBSTITUTE] } },
      attributes: ["employee_id"],
      include: [{
        model: Meeting, as: "meeting", required: true, attributes: BUSY_FIELDS,
        where: { meeting_date: date, status: MEETING_ACTIVE, ended_at: null, ...(exceptId ? { _uuid: { [Op.ne]: exceptId } } : {}) },
      }],
    }),
    LeaveRequest.findAll({
      where: { employee_id: { [Op.in]: ids }, status: 2, start_date: { [Op.lte]: date }, end_date: { [Op.gte]: date } },
      attributes: ["employee_id", "half_day"],
      raw: true,
    }),
    loadSchedule(date, date, ids),
    Employee.findAll({ where: { _uuid: { [Op.in]: ids } }, attributes: ["_uuid", "first_name", "last_name", "start_date", "end_date", "work_status", "branch_id", "shift_id", "attendance_mode"] }),
  ]);
  const s = minutesOf(slot.start);
  const e = minutesOf(slot.end);
  return employees.flatMap((emp) => {
    const reasons: Reason[] = [];
    for (const b of busy.filter((x) => Number(x.employee_id) === emp._uuid)) {
      const other = overlapOf((b as any).meeting as Meeting, slot);
      if (other) reasons.push({ type: "meeting", text: `ມີປະຊຸມອື່ນ ${other.start}–${other.end}` });
    }
    const plan = planOf(sched, emp, date);
    const leave: any = leaves.find((l: any) => Number(l.employee_id) === emp._uuid);
    if (leave) {
      const half = Number(leave.half_day) || 0;
      const duty = half ? dutyWindowOf(plan.rules, half) : null;
      if (!duty || s < duty.s || e > duty.e) reasons.push({ type: "leave", text: half === 1 ? "ລາເຄິ່ງເຊົ້າ" : half === 2 ? "ລາເຄິ່ງບ່າຍ" : "ລາພັກ" });
    } else if (!plan.workday) {
      // ວັນພັກທົ່ວບໍລິສັດ ບອກເທື່ອດຽວຢູ່ holiday — ບໍ່ຊ້ຳທຸກຄົນ
      if (!plan.holiday) reasons.push({ type: "off", text: "ມື້ພັກ" });
    } else {
      const blocks = blocksOf(plan);
      const inside = blocks.some((b) => s >= b.s && e <= b.e);
      if (blocks.length && !inside) reasons.push({ type: "hours", text: "ນອກເວລາເຮັດວຽກ" });
    }
    return reasons.length ? [{ employee_id: emp._uuid, name: fullName(emp), reasons }] : [];
  });
};

/** ເວລາຂອງຟອມ → { date, start, end } ທີ່ກວດແລ້ວ */
const readSlot = (body: any) => {
  const date = toDateOnly(body.meeting_date);
  const start = String(body.start_time ?? "").slice(0, 5);
  const end = String(body.end_time ?? "").slice(0, 5);
  if (!date) throw new MeetingError("ກະລຸນາເລືອກວັນທີປະຊຸມ");
  if (!HHMM.test(start) || !HHMM.test(end)) throw new MeetingError("ກະລຸນາເລືອກເວລາເລີ່ມ ແລະ ເວລາສິ້ນສຸດ");
  if (end <= start) throw new MeetingError("ເວລາສິ້ນສຸດຕ້ອງຫຼັງເວລາເລີ່ມ");
  return { date, start, end };
};

type Repeat = { rule: RepeatRule; until: string };
const readRepeat = (body: any, date: string): Repeat | null => {
  if (!body.repeat_rule) return null;
  const rule = String(body.repeat_rule) as RepeatRule;
  if (!REPEAT_RULES.includes(rule)) throw new MeetingError("ຮູບແບບນັດຊ້ຳບໍ່ຖືກຕ້ອງ");
  const until = toDateOnly(body.repeat_until);
  if (!until || until <= date) throw new MeetingError("ນັດຊ້ຳ: ກະລຸນາເລືອກວັນທີສິ້ນສຸດ ຫຼັງວັນປະຊຸມ");
  if (moment(until).diff(moment(date), "days") > MAX_AHEAD_DAYS) throw new MeetingError("ນັດຊ້ຳລ່ວງໜ້າໄດ້ບໍ່ເກີນ 1 ປີ");
  return { rule, until };
};

/**
 * ວັນທີທັງໝົດຂອງນັດຊ້ຳ. ຂ້າມວັນພັກລັດຖະການ; "ທຸກມື້" ຂ້າມມື້ພັກປະຈຳອາທິດຂອງບໍລິສັດນຳ. ມື້ທຳອິດບໍ່ຂ້າມ (ຜູ້ນັດເລືອກເອງ)
 * ທຸກເດືອນ: ວັນທີ 31 → ມື້ສຸດທ້າຍຂອງເດືອນທີ່ສັ້ນກວ່າ
 */
const repeatDates = async (date: string, repeat: Repeat | null) => {
  if (!repeat) return { dates: [date], skipped: [] as string[] };
  const [holidays, company] = await Promise.all([holidaysBetween(date, repeat.until), findCompany()]);
  const daysOff = repeat.rule === "daily" ? workRulesOf(company).daysOff : [];
  const unit = repeat.rule === "daily" ? "days" : repeat.rule === "weekly" ? "weeks" : "months";
  const dates = [date];
  const skipped: string[] = [];
  for (let i = 1; ; i++) {
    const next = moment(date).add(i, unit);
    const day = next.format("YYYY-MM-DD");
    if (day > repeat.until) break;
    if (holidays.has(day)) skipped.push(day);
    else if (!daysOff.includes(next.day())) dates.push(day);
    if (dates.length > MAX_REPEATS) throw new MeetingError(`ນັດຊ້ຳໄດ້ບໍ່ເກີນ ${MAX_REPEATS} ຄັ້ງ — ເລືອກວັນທີສິ້ນສຸດໃຫ້ໃກ້ກວ່ານີ້`);
  }
  return { dates, skipped };
};

/**
 * POST …/check { id?, meeting_date, start_time, end_time, room_id, employee_ids, repeat_rule?, repeat_until? } —
 * holiday ຊື່ວັນພັກ, busy_rooms ຫ້ອງທີ່ບໍ່ຫວ່າງໃນເວລານັ້ນ, room_dates ມື້ທີ່ຫ້ອງທີ່ເລືອກບໍ່ຫວ່າງ, people ຄົນທີ່ຕິດ, dates ມື້ຂອງນັດຊ້ຳ
 */
const check = async (req: Request<any>, res: any, viewer: Viewer) => {
  const body = req.body || {};
  const { date, start, end } = readSlot(body);
  const id = numberId(body.id);
  const already = id ? (await findMeeting(id, viewer, "manage")).people.map((p) => Number(p.employee_id)) : [];
  if (!id && !(await canCreate(req, viewer))) throw new MeetingError("ທ່ານບໍ່ມີສິດນັດປະຊຸມ", 403);
  const roomId = numberId(body.room_id);
  const ids = idList(body.employee_ids).filter((x) => canPick(viewer, x, already)).slice(0, MAX_PEOPLE);
  const { dates, skipped } = await repeatDates(date, readRepeat(body, date));
  const [holidays, taken, clashes, people] = await Promise.all([
    holidaysBetween(date, date),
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
export const checkMeeting = asHr(check);
export const checkMyMeeting = asMe(check);

// ================= ຟອມ

type PersonInput = { employee_id: number; required: boolean };
type GuestInput = { _uuid: number | null; name: string; organization: string | null; phone: string | null };
type AgendaInput = { _uuid: number | null; title: string; presenter_id: number | null; minutes: number | null };
type MeetingInput = {
  values: Pick<Meeting, "title" | "detail" | "kind" | "format" | "room_id" | "place" | "link" | "start_time" | "end_time" | "is_private" | "chair_id" | "secretary_id">;
  date: string;
  people: PersonInput[];
  guests: GuestInput[];
  agenda: AgendaInput[];
};

/** body → ຄ່າທີ່ກວດແລ້ວ; keepIds = ຄົນທີ່ຢູ່ໃນນັດຢູ່ແລ້ວ (ລາອອກແລ້ວກໍ່ຍັງຢູ່ໄດ້), keepRoom = ຫ້ອງເດີມ (ປິດໄປແລ້ວກໍ່ໃຊ້ຕໍ່ໄດ້) */
const readMeeting = async (body: any, viewer: Viewer, keepIds: number[] = [], keepRoom: number | null = null): Promise<MeetingInput> => {
  const title = text(body.title, 200);
  if (!title) throw new MeetingError("ກະລຸນາປ້ອນຫົວຂໍ້ປະຊຸມ");
  const { date, start, end } = readSlot(body);
  const kind = String(body.kind ?? "general");
  if (!(MEETING_KINDS as readonly string[]).includes(kind)) throw new MeetingError("ປະເພດການປະຊຸມບໍ່ຖືກຕ້ອງ");
  const format = Number(body.format ?? FORMAT_ROOM);
  if (![FORMAT_ROOM, FORMAT_ONLINE, FORMAT_OUTSIDE].includes(format)) throw new MeetingError("ຮູບແບບການປະຊຸມບໍ່ຖືກຕ້ອງ");
  const roomId = format === FORMAT_ROOM ? numberId(body.room_id) : null;
  if (roomId) {
    const room = await MeetingRoom.findByPk(roomId, { attributes: ["status"] });
    if (!room || (Number(room.status) !== 1 && roomId !== keepRoom)) throw new MeetingError("ບໍ່ພົບຫ້ອງປະຊຸມທີ່ເລືອກ");
  }
  const place = format === FORMAT_ONLINE ? null : text(body.place, 255);
  if (format === FORMAT_OUTSIDE && !place) throw new MeetingError("ກະລຸນາປ້ອນສະຖານທີ່ປະຊຸມ");
  if (format === FORMAT_ROOM && !roomId && !place) throw new MeetingError("ກະລຸນາເລືອກຫ້ອງປະຊຸມ");
  const link = format === FORMAT_ONLINE ? text(body.link, 500) : null;
  if (link && !/^https?:\/\/\S+$/i.test(link)) throw new MeetingError("ລິ້ງປະຊຸມຕ້ອງເລີ່ມດ້ວຍ https://");

  const chairId = numberId(body.chair_id);
  if (!chairId) throw new MeetingError("ກະລຸນາເລືອກປະທານ");
  const secretaryId = numberId(body.secretary_id);
  if (secretaryId === chairId) throw new MeetingError("ປະທານ ແລະ ເລຂາ ຕ້ອງເປັນຄົນລະຄົນ");
  // ປະທານ ແລະ ເລຂາ ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມສະເໝີ
  const people = new Map<number, PersonInput>([[chairId, { employee_id: chairId, required: true }]]);
  if (secretaryId) people.set(secretaryId, { employee_id: secretaryId, required: true });
  for (const p of Array.isArray(body.people) ? body.people : []) {
    const employeeId = numberId(p?.employee_id);
    if (employeeId && !people.has(employeeId)) people.set(employeeId, { employee_id: employeeId, required: p.required !== false && Number(p.required ?? 1) !== 0 });
  }
  const guests: GuestInput[] = [];
  for (const g of Array.isArray(body.guests) ? body.guests : []) {
    const name = text(g?.name, 150);
    if (name) guests.push({ _uuid: numberId(g._uuid), name, organization: text(g.organization, 150), phone: text(g.phone, 30) });
  }
  if (people.size + guests.length < 2) throw new MeetingError("ກະລຸນາເລືອກຜູ້ເຂົ້າຮ່ວມຢ່າງໜ້ອຍ 1 ຄົນ ນອກຈາກປະທານ");
  if (people.size > MAX_PEOPLE) throw new MeetingError(`ຜູ້ເຂົ້າຮ່ວມໄດ້ບໍ່ເກີນ ${MAX_PEOPLE} ຄົນ`);
  if (guests.length > MAX_GUESTS) throw new MeetingError(`ແຂກພາຍນອກໄດ້ບໍ່ເກີນ ${MAX_GUESTS} ຄົນ`);

  const agenda: AgendaInput[] = [];
  for (const a of Array.isArray(body.agenda) ? body.agenda : []) {
    const name = text(a?.title, 255);
    if (!name) continue;
    const minutes = numberId(a.minutes);
    if (minutes && minutes > 600) throw new MeetingError("ເວລາຂອງວາລະບໍ່ເກີນ 600 ນາທີ");
    agenda.push({ _uuid: numberId(a._uuid), title: name, presenter_id: numberId(a.presenter_id), minutes });
  }
  if (agenda.length > MAX_AGENDA) throw new MeetingError(`ວາລະໄດ້ບໍ່ເກີນ ${MAX_AGENDA} ຂໍ້`);

  const ids = [...new Set([...people.keys(), ...agenda.flatMap((a) => a.presenter_id ?? [])])];
  requirePickable(viewer, ids, keepIds, "ທ່ານເຊີນໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ");
  const employees = await Employee.findAll({ where: { _uuid: { [Op.in]: ids } }, attributes: ["_uuid", "first_name", "work_status"] });
  if (employees.length !== ids.length) throw new MeetingError("ບໍ່ພົບພະນັກງານບາງຄົນ");
  const resigned = employees.find((e) => Number(e.work_status) !== WORKING && !keepIds.includes(e._uuid));
  if (resigned) throw new MeetingError(`${resigned.first_name} ລາອອກແລ້ວ — ເຊີນບໍ່ໄດ້`);

  return {
    values: {
      title, detail: text(body.detail, 5000), kind, format, room_id: roomId, place, link, start_time: start, end_time: end,
      is_private: body.is_private === true || Number(body.is_private) === 1 ? 1 : 0, chair_id: chairId, secretary_id: secretaryId,
    },
    date,
    people: [...people.values()],
    guests,
    agenda,
  };
};

const agendaRow = (meetingId: number, a: AgendaInput, sort: number) => ({ meeting_id: meetingId, title: a.title, presenter_id: a.presenter_id, minutes: a.minutes, sort });

/** POST /meeting/create, POST /meeting/me — + repeat_rule, repeat_until ສຳລັບນັດຊ້ຳ */
const create = async (req: Request<any>, res: any, viewer: Viewer) => {
  if (!(await canCreate(req, viewer))) throw new MeetingError("ນັດປະຊຸມໄດ້ສະເພາະ HR ແລະ ຜູ້ທີ່ມີລູກທີມ", 403);
  const body = req.body || {};
  const input = await readMeeting(body, viewer);
  const repeat = readRepeat(body, input.date);
  const { dates, skipped } = await repeatDates(input.date, repeat);
  const now = new Date();
  const rows = await inTransaction(async (t) => {
    await requireFreeRoom(input.values.room_id, dates, { start: input.values.start_time, end: input.values.end_time }, [], t);
    const meetings = await Meeting.bulkCreate(dates.map((meeting_date) => ({
      ...input.values, meeting_date, repeat_rule: repeat && dates.length > 1 ? repeat.rule : null,
      createdbyid: viewer.userId, created_by_employee_id: viewer.employeeId,
    })), { transaction: t });
    if (meetings.length > 1) {
      await Meeting.update({ series_id: meetings[0]._uuid }, { where: { _uuid: { [Op.in]: meetings.map((m) => m._uuid) } }, transaction: t });
    }
    await MeetingPerson.bulkCreate(meetings.flatMap((m) => input.people.map((p) => {
      // ປະທານ ແລະ ຜູ້ນັດ ບໍ່ຕ້ອງຕອບຮັບນັດຂອງຕົນເອງ
      const sure = p.employee_id === input.values.chair_id || p.employee_id === viewer.employeeId;
      return { meeting_id: m._uuid, employee_id: p.employee_id, required: p.required ? 1 : 0, rsvp: sure ? RSVP_YES : RSVP_NONE, rsvp_at: sure ? now : null };
    })), { transaction: t });
    if (input.guests.length) await MeetingGuest.bulkCreate(meetings.flatMap((m) => input.guests.map(({ _uuid: _id, ...g }) => ({ meeting_id: m._uuid, ...g }))), { transaction: t });
    if (input.agenda.length) await MeetingAgenda.bulkCreate(meetings.flatMap((m) => input.agenda.map((a, i) => agendaRow(m._uuid, a, i))), { transaction: t });
    for (const m of meetings) await logMeeting(m._uuid, "create", viewer, null, t);
    return meetings;
  });
  const first = rows[0];
  // ບັນທຶກປະຊຸມທີ່ຜ່ານມາແລ້ວ = ບໍ່ຕ້ອງເຊີນ
  const next = rows.find((m) => stillOn(m, now));
  if (next) {
    const room = input.values.room_id ? await MeetingRoom.findByPk(input.values.room_id, { attributes: ["name"] }) : null;
    await notifyPeople(next, input.people.map((p) => p.employee_id), viewer, "ທ່ານຖືກເຊີນເຂົ້າປະຊຸມ 📅", [
      first.title, whenText(next, room?.name), rows.length > 1 ? `${REPEAT_TEXT[repeat!.rule]} — ທັງໝົດ ${rows.length} ຄັ້ງ` : null, `ນັດໂດຍ ${viewer.name}`,
    ]);
  }
  res.status(200).json({
    message: rows.length > 1 ? `ນັດປະຊຸມແລ້ວ ${rows.length} ຄັ້ງ${skipped.length ? ` (ຂ້າມວັນພັກ ${skipped.length} ມື້)` : ""}` : "ນັດປະຊຸມແລ້ວ",
    data: await detailOf(first._uuid, viewer),
  });
};
const REPEAT_TEXT: Record<RepeatRule, string> = { daily: "ທຸກມື້", weekly: "ທຸກອາທິດ", monthly: "ທຸກເດືອນ" };
export const createMeeting = asHr(create);
export const createMyMeeting = asMe(create);

/** ນັດຊ້ຳຕັ້ງແຕ່ຄັ້ງນີ້ໄປ ທີ່ຍັງແກ້ໄດ້ (ບໍ່ຍົກເລີກ, ຍັງບໍ່ໄດ້ເປີດປະຊຸມ) */
const targetsOf = async (meeting: Meeting, scope: unknown, t: Transaction) => {
  if (scope !== "following" || !meeting.series_id) return [meeting];
  const later = await Meeting.findAll({
    where: { series_id: meeting.series_id, _uuid: { [Op.ne]: meeting._uuid }, meeting_date: { [Op.gt]: meeting.meeting_date }, status: MEETING_ACTIVE, minutes_status: MINUTES_DRAFT, started_at: null } as any,
    order: [["meeting_date", "ASC"]],
    transaction: t,
  });
  return [meeting, ...later];
};

const hasRecords = async (meetingId: number, t: Transaction) =>
  (await MeetingNote.count({ where: { meeting_id: meetingId }, transaction: t })) > 0
  || (await MeetingAction.count({ where: { meeting_id: meetingId }, transaction: t })) > 0
  || (await MeetingAgenda.count({ where: { meeting_id: meetingId, notes: { [Op.ne]: null } } as any, transaction: t })) > 0;

/** ບັນທຶກລາຍຊື່ຄົນໃໝ່ — ຄືນ { added, removed, stay }. ເອົາຄົນອອກ = ເອົາຄົນແທນຂອງລາວອອກນຳ */
const syncPeople = async (meetingId: number, wanted: PersonInput[], viewer: Viewer, t: Transaction) => {
  const rows = await MeetingPerson.findAll({ where: { meeting_id: meetingId }, transaction: t });
  const want = new Map(wanted.map((p) => [p.employee_id, p]));
  const removed: number[] = [];
  const stay: number[] = [];
  for (const row of rows) {
    const p = want.get(Number(row.employee_id));
    const replaces = Number(row.substitute_for) || null;
    if (p) {
      stay.push(p.employee_id);
      // ຄົນແທນທີ່ຖືກເຊີນໂດຍກົງ = ຜູ້ເຂົ້າຮ່ວມທຳມະດາ
      await row.update({ required: p.required ? 1 : 0, ...(replaces ? { substitute_for: null } : {}) }, { transaction: t });
    } else if (replaces && want.has(replaces)) {
      stay.push(Number(row.employee_id));
    } else {
      removed.push(Number(row.employee_id));
      await row.destroy({ transaction: t });
    }
  }
  const have = new Set(rows.map((r) => Number(r.employee_id)));
  const added = wanted.filter((p) => !have.has(p.employee_id));
  if (added.length) {
    await MeetingPerson.bulkCreate(added.map((p) => ({
      meeting_id: meetingId, employee_id: p.employee_id, required: p.required ? 1 : 0, ...(p.employee_id === viewer.employeeId ? { rsvp: RSVP_YES, rsvp_at: new Date() } : {}),
    })), { transaction: t });
  }
  return { added: added.map((p) => p.employee_id), removed, stay };
};

/** ແກ້ / ເພີ່ມ / ລຶບ ຕາມລາຍການໃໝ່; ແຖວທີ່ມີບົດບັນທຶກແລ້ວ ລຶບບໍ່ໄດ້ */
const syncAgenda = async (meetingId: number, agenda: AgendaInput[], t: Transaction) => {
  const rows = await MeetingAgenda.findAll({ where: { meeting_id: meetingId }, transaction: t });
  const byId = new Map(rows.map((r) => [r._uuid, r]));
  const keep = new Set<number>();
  for (const [sort, a] of agenda.entries()) {
    const row = a._uuid ? byId.get(a._uuid) : undefined;
    if (row) {
      keep.add(row._uuid);
      await row.update({ title: a.title, presenter_id: a.presenter_id, minutes: a.minutes, sort }, { transaction: t });
    } else {
      await MeetingAgenda.create(agendaRow(meetingId, a, sort), { transaction: t });
    }
  }
  for (const row of rows) {
    if (keep.has(row._uuid)) continue;
    const where = { meeting_id: meetingId, agenda_id: row._uuid };
    if (row.notes || (await MeetingNote.count({ where, transaction: t })) || (await MeetingAction.count({ where, transaction: t }))) {
      throw new MeetingError(`ລຶບວາລະ "${row.title}" ບໍ່ໄດ້ — ມີບົດບັນທຶກແລ້ວ`);
    }
    await row.destroy({ transaction: t });
  }
};

const syncGuests = async (meetingId: number, guests: GuestInput[], t: Transaction) => {
  const rows = await MeetingGuest.findAll({ where: { meeting_id: meetingId }, transaction: t });
  const byId = new Map(rows.map((r) => [r._uuid, r]));
  const keep = new Set<number>();
  for (const { _uuid, ...g } of guests) {
    const row = _uuid ? byId.get(_uuid) : undefined;
    if (row) {
      keep.add(row._uuid);
      await row.update(g, { transaction: t });
    } else await MeetingGuest.create({ meeting_id: meetingId, ...g }, { transaction: t });
  }
  for (const row of rows) {
    if (keep.has(row._uuid)) continue;
    if (await MeetingNote.count({ where: { meeting_id: meetingId, guest_id: row._uuid }, transaction: t })) {
      throw new MeetingError(`ລຶບແຂກ "${row.name}" ບໍ່ໄດ້ — ມີຄວາມຄິດເຫັນໃນບົດບັນທຶກແລ້ວ`);
    }
    await row.destroy({ transaction: t });
  }
};

/** ປ່ຽນເວລາ = ຄຳຕອບເກົ່າໃຊ້ບໍ່ໄດ້: ຖາມໃໝ່ ແລະ ເອົາຄົນແທນອອກ */
const askAgain = async (meeting: Meeting, viewer: Viewer, t: Transaction) => {
  const substitutes = await MeetingPerson.findAll({ where: { meeting_id: meeting._uuid, substitute_for: { [Op.ne]: null } } as any, transaction: t });
  for (const row of substitutes) await row.destroy({ transaction: t });
  const sure = [Number(meeting.chair_id), ...(viewer.employeeId ? [viewer.employeeId] : [])];
  await MeetingPerson.update(
    { rsvp: RSVP_NONE, rsvp_note: null, rsvp_at: null, substitute_id: null, attendance: ATTEND_NONE },
    { where: { meeting_id: meeting._uuid, employee_id: { [Op.notIn]: sure } }, transaction: t },
  );
  return substitutes.map((s) => Number(s.employee_id));
};

/** PUT …/:id { …ຟອມ, scope: "one" | "following" } — ແຈ້ງຄົນເກົ່າ ເມື່ອເວລາ / ບ່ອນ ປ່ຽນ, ເຊີນຄົນໃໝ່, ແຈ້ງຄົນທີ່ເອົາອອກ */
const update = async (req: Request<any>, res: any, viewer: Viewer) => {
  const id = paramId(req);
  const body = req.body || {};
  const before = await findMeeting(id, viewer, "manage");
  const input = await readMeeting(body, viewer, before.people.map((p) => Number(p.employee_id)), before.meeting.room_id);
  const now = new Date();

  const result = await inTransaction(async (t) => {
    const { meeting, rights } = await findMeeting(id, viewer, "manage", t);
    requireEditable(meeting, rights);
    const targets = await targetsOf(meeting, body.scope, t);
    const shift = moment(input.date).diff(moment(String(meeting.meeting_date)), "days");
    const dateOf = (m: Meeting) => moment(String(m.meeting_date)).add(shift, "days").format("YYYY-MM-DD");
    const movedOf = (m: Meeting) => shift !== 0 || m.start_time !== input.values.start_time || m.end_time !== input.values.end_time;
    if (targets.some((m) => m.started_at && movedOf(m))) throw new MeetingError("ເປີດປະຊຸມແລ້ວ — ປ່ຽນວັນ ຫຼື ເວລານັດບໍ່ໄດ້ (ເວລາຈິງ ແກ້ຕອນປິດປະຊຸມ)");
    // ກວດຫ້ອງສະເພາະນັດທີ່ ເວລາ / ຫ້ອງ ປ່ຽນ — ປະຊຸມກ່ອນໜ້າທີ່ເກີນເວລາ ບໍ່ກີດການແກ້ຫົວຂໍ້ ຫຼື ລາຍຊື່
    const rebooked = targets.filter((m) => movedOf(m) || Number(m.room_id ?? 0) !== Number(input.values.room_id ?? 0));
    if (rebooked.length) await requireFreeRoom(input.values.room_id, rebooked.map(dateOf), { start: input.values.start_time, end: input.values.end_time }, targets.map((m) => m._uuid), t);

    const timeChanged = shift !== 0 || meeting.start_time !== input.values.start_time || meeting.end_time !== input.values.end_time;
    const placeChanged = (["format", "room_id", "place", "link"] as const).some((key) => (meeting[key] ?? null) !== (input.values[key] ?? null));
    let first = { added: [] as number[], removed: [] as number[], stay: [] as number[] };
    for (const m of targets) {
      const own = m._uuid === meeting._uuid;
      // ນັດຄັ້ງອື່ນທີ່ມີບົດບັນທຶກແລ້ວ: ປ່ຽນສະເພາະຂໍ້ມູນນັດ, ບໍ່ແຕະວາລະ
      const recorded = !own && (await hasRecords(m._uuid, t));
      const moved = movedOf(m);
      await m.update({ ...input.values, meeting_date: dateOf(m), updatedAt: now }, { transaction: t });
      const asked = moved && stillOn(m, now) ? await askAgain(m, viewer, t) : [];
      const people = await syncPeople(m._uuid, input.people, viewer, t);
      if (own) {
        first = { ...people, removed: [...people.removed, ...asked.filter((x) => !people.added.includes(x))] };
        await syncGuests(m._uuid, input.guests, t);
        await syncAgenda(m._uuid, input.agenda, t);
      } else if (!recorded) {
        await MeetingGuest.destroy({ where: { meeting_id: m._uuid }, transaction: t });
        await MeetingAgenda.destroy({ where: { meeting_id: m._uuid }, transaction: t });
        if (input.guests.length) await MeetingGuest.bulkCreate(input.guests.map(({ _uuid: _id, ...g }) => ({ meeting_id: m._uuid, ...g })), { transaction: t });
        if (input.agenda.length) await MeetingAgenda.bulkCreate(input.agenda.map((a, i) => agendaRow(m._uuid, a, i)), { transaction: t });
      }
      await logMeeting(m._uuid, "update", viewer, timeChanged || placeChanged ? whenText(m, null) : null, t);
    }
    return { meeting, timeChanged, placeChanged, count: targets.length, ...first };
  });

  const { meeting, timeChanged, placeChanged, count, added, removed, stay } = result;
  if (stillOn(meeting, now)) {
    const room = meeting.room_id ? await MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
    const when = whenText(meeting, room?.name);
    const more = count > 1 ? `ລວມທັງນັດຄັ້ງຕໍ່ໄປ (${count} ຄັ້ງ)` : null;
    await notifyPeople(meeting, added, viewer, "ທ່ານຖືກເຊີນເຂົ້າປະຊຸມ 📅", [meeting.title, when, more, `ນັດໂດຍ ${viewer.name}`]);
    await notifyPeople(meeting, removed, viewer, "ທ່ານບໍ່ຕ້ອງເຂົ້າປະຊຸມນີ້ແລ້ວ", [meeting.title, when, more]);
    if (timeChanged || placeChanged) {
      await notifyPeople(meeting, stay, viewer, timeChanged ? "ນັດປະຊຸມປ່ຽນເວລາ ⏰" : "ນັດປະຊຸມປ່ຽນບ່ອນ 📍", [
        meeting.title, when, more, timeChanged ? "ກະລຸນາຕອບຮັບໃໝ່" : null,
      ]);
    }
  }
  res.status(200).json({ message: count > 1 ? `ແກ້ໄຂນັດແລ້ວ ${count} ຄັ້ງ` : "ແກ້ໄຂນັດແລ້ວ", data: await detailOf(id, viewer) });
};
export const updateMeeting = asHr(update);
export const updateMyMeeting = asMe(update);

/** PUT …/:id/cancel { reason, scope } — ບໍ່ລຶບ: ຍັງເຫັນໃນປະຫວັດ; ຫ້ອງຫວ່າງຄືນ */
const cancel = async (req: Request<any>, res: any, viewer: Viewer) => {
  const id = paramId(req);
  const reason = text(req.body?.reason, 500);
  if (!reason) throw new MeetingError("ກະລຸນາບອກເຫດຜົນທີ່ຍົກເລີກ");
  const { meeting, count, people, tell } = await inTransaction(async (t) => {
    const found = await findMeeting(id, viewer, "manage", t);
    requireEditable(found.meeting, found.rights);
    const tell = stillOn(found.meeting);
    const targets = await targetsOf(found.meeting, req.body?.scope, t);
    for (const m of targets) {
      await m.update({ status: MEETING_CANCELLED, cancel_note: reason, updatedAt: new Date() }, { transaction: t });
      await logMeeting(m._uuid, "cancel", viewer, reason, t);
    }
    return { meeting: found.meeting, count: targets.length, people: found.people.map((p) => Number(p.employee_id)), tell };
  });
  if (tell) {
    const room = meeting.room_id ? await MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
    await notifyPeople(meeting, people, viewer, "ຍົກເລີກການປະຊຸມ ❌", [
      meeting.title, whenText(meeting, room?.name), count > 1 ? `ລວມທັງນັດຄັ້ງຕໍ່ໄປ (${count} ຄັ້ງ)` : null, `ເຫດຜົນ: ${reason}`,
    ]);
  }
  res.status(200).json({ message: count > 1 ? `ຍົກເລີກແລ້ວ ${count} ຄັ້ງ` : "ຍົກເລີກການປະຊຸມແລ້ວ", data: await detailOf(id, viewer) });
};
export const cancelMeeting = asHr(cancel);
export const cancelMyMeeting = asMe(cancel);

// ================= ຄຳຕອບຂອງຜູ້ຖືກເຊີນ

const RSVP_TEXT: Record<number, string> = { [RSVP_YES]: "ຈະເຂົ້າຮ່ວມ ✅", [RSVP_NO]: "ເຂົ້າຮ່ວມບໍ່ໄດ້ ❌", [RSVP_SUBSTITUTE]: "ສົ່ງຄົນແທນ 🔁" };

/**
 * PUT /meeting/me/:id/rsvp { answer: 1 ເຂົ້າ | 2 ບໍ່ໄດ້ | 3 ສົ່ງຄົນແທນ, note, substitute_id } — ກ່ອນປະຊຸມຈົບ.
 * ນັດຊ້ຳ: "ເຂົ້າ" = ຮັບທຸກຄັ້ງທີ່ຍັງບໍ່ໄດ້ຕອບ; "ບໍ່ໄດ້" ແລະ "ສົ່ງຄົນແທນ" = ສະເພາະຄັ້ງນີ້
 */
export const answerMyMeeting = asMe(async (req, res, viewer) => {
  const id = paramId(req);
  const answer = Number(req.body?.answer);
  const note = text(req.body?.note, 255);
  if (![RSVP_YES, RSVP_NO, RSVP_SUBSTITUTE].includes(answer)) throw new MeetingError("ຄຳຕອບບໍ່ຖືກຕ້ອງ");
  if (answer !== RSVP_YES && !note) throw new MeetingError("ກະລຸນາບອກເຫດຜົນ");

  const { meeting, dropped, substitute, others } = await inTransaction(async (t) => {
    const { meeting, people } = await findMeeting(id, viewer, "view", t);
    const mine = people.find((p) => Number(p.employee_id) === viewer.employeeId);
    if (!mine) throw new MeetingError("ທ່ານບໍ່ໄດ້ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມ", 403);
    if (Number(meeting.status) !== MEETING_ACTIVE) throw new MeetingError("ປະຊຸມນີ້ຖືກຍົກເລີກແລ້ວ");
    if (!stillOn(meeting)) throw new MeetingError("ປະຊຸມຈົບແລ້ວ — ປ່ຽນຄຳຕອບບໍ່ໄດ້");
    // ເລຂາໝາຍ ມາ / ຊ້າ / ຂາດ ແລ້ວ — ຄຳຕອບໃໝ່ບໍ່ໃຫ້ໄປລ້າງ (ລາ = ໝາຍເອງຈາກຄຳຕອບ "ໄປບໍ່ໄດ້", ປ່ຽນໄດ້)
    if (![ATTEND_NONE, ATTEND_LEAVE].includes(Number(mine.attendance))) throw new MeetingError("ໝາຍການເຂົ້າປະຊຸມແລ້ວ — ປ່ຽນຄຳຕອບບໍ່ໄດ້");
    if (Number(meeting.chair_id) === viewer.employeeId && answer === RSVP_SUBSTITUTE) throw new MeetingError("ປະທານສົ່ງຄົນແທນບໍ່ໄດ້ — ໃຫ້ແກ້ນັດ ແລະ ປ່ຽນປະທານ");

    // ຄົນແທນທີ່ເຄີຍສົ່ງ ອອກກ່ອນ
    const old = people.find((p) => Number(p.substitute_for) === viewer.employeeId);
    let substitute: Employee | null = null;
    if (answer === RSVP_SUBSTITUTE) {
      if (mine.substitute_for) throw new MeetingError("ທ່ານມາແທນຄົນອື່ນ — ສົ່ງຕໍ່ໃຫ້ຄົນອື່ນບໍ່ໄດ້");
      const substituteId = numberId(req.body?.substitute_id);
      if (substituteId) requirePickable(viewer, [substituteId], [], "ສົ່ງຄົນແທນໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ");
      substitute = substituteId ? await Employee.findOne({ where: { _uuid: substituteId, work_status: WORKING }, transaction: t }) : null;
      if (!substitute) throw new MeetingError("ກະລຸນາເລືອກຄົນແທນ");
      if (people.some((p) => Number(p.employee_id) === substitute!._uuid && p !== old)) throw new MeetingError(`${fullName(substitute)} ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມຢູ່ແລ້ວ`);
    }
    const dropped = old && Number(old.employee_id) !== substitute?._uuid ? Number(old.employee_id) : null;
    if (dropped) await old!.destroy({ transaction: t });
    if (substitute && Number(old?.employee_id) !== substitute._uuid) {
      await MeetingPerson.create({ meeting_id: id, employee_id: substitute._uuid, required: mine.required, substitute_for: viewer.employeeId }, { transaction: t });
    }
    await mine.update({
      rsvp: answer, rsvp_note: answer === RSVP_YES ? null : note, rsvp_at: new Date(), substitute_id: substitute?._uuid ?? null,
      // ແຈ້ງແລ້ວວ່າບໍ່ມາ = ລາ (ບໍ່ແມ່ນຂາດ); ເລຂາປ່ຽນໄດ້ ຖ້າມາແທ້
      attendance: answer === RSVP_YES ? ATTEND_NONE : ATTEND_LEAVE, check_in_at: null,
    }, { transaction: t });
    let others = 0;
    if (answer === RSVP_YES && meeting.series_id) {
      const rest = await Meeting.findAll({
        where: { series_id: meeting.series_id, status: MEETING_ACTIVE, _uuid: { [Op.ne]: id }, meeting_date: { [Op.gte]: todayLao() } }, attributes: ["_uuid"], raw: true, transaction: t,
      });
      [others] = await MeetingPerson.update({ rsvp: RSVP_YES, rsvp_at: new Date() }, {
        where: { meeting_id: { [Op.in]: rest.map((m) => m._uuid) }, employee_id: viewer.employeeId, rsvp: RSVP_NONE }, transaction: t,
      });
    }
    return { meeting, dropped, substitute, others };
  });

  const room = meeting.room_id ? await MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
  const when = whenText(meeting, room?.name);
  await notifyPeople(meeting, [meeting.secretary_id ?? meeting.chair_id], viewer, `${viewer.name} ${RSVP_TEXT[answer]}`, [
    meeting.title, others ? `${when} + ອີກ ${others} ຄັ້ງຂອງນັດຊ້ຳ` : when, substitute ? `ຄົນແທນ: ${fullName(substitute)}` : null, answer === RSVP_YES ? null : `ເຫດຜົນ: ${note}`,
  ]);
  if (substitute) await notifyPeople(meeting, [substitute._uuid], viewer, `ທ່ານເຂົ້າປະຊຸມແທນ ${viewer.name} 📅`, [meeting.title, when, `ເຫດຜົນ: ${note}`]);
  if (dropped) await notifyPeople(meeting, [dropped], viewer, "ທ່ານບໍ່ຕ້ອງເຂົ້າປະຊຸມນີ້ແລ້ວ", [meeting.title, when]);
  res.status(200).json({ message: others ? `ຕອບຮັບແລ້ວ ${others + 1} ຄັ້ງ` : "ບັນທຶກຄຳຕອບແລ້ວ", data: await detailOf(id, viewer) });
});

/** PUT /meeting/me/:id/ack — ຮັບຊາບບົດບັນທຶກທີ່ອະນຸມັດແລ້ວ */
export const acknowledgeMyMeeting = asMe(async (req, res, viewer) => {
  const id = paramId(req);
  const { meeting, people } = await findMeeting(id, viewer);
  const mine = people.find((p) => Number(p.employee_id) === viewer.employeeId);
  if (!mine) throw new MeetingError("ທ່ານບໍ່ໄດ້ຢູ່ໃນລາຍຊື່ຜູ້ເຂົ້າຮ່ວມ", 403);
  if (Number(meeting.minutes_status) !== MINUTES_APPROVED) throw new MeetingError("ບົດບັນທຶກຍັງບໍ່ທັນອະນຸມັດ");
  if (!mine.acknowledged_at) await mine.update({ acknowledged_at: new Date() });
  res.status(200).json({ message: "ຮັບຊາບແລ້ວ", data: await detailOf(id, viewer) });
});

