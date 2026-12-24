import fs from "fs";
import path from "path";
import { Request, Response } from "express";
import { Op } from "sequelize";
import {
  ATTEND_LATE, ATTEND_LEAVE, ATTEND_NONE, ATTEND_ON_TIME, ATTEND_STATUSES, FORMAT_ROOM, MEETING_ACTIVE, MINUTES_APPROVED, MINUTES_DRAFT, MINUTES_SUBMITTED, Meeting,
  MeetingAction, MeetingAgenda, MeetingFile, MeetingGuest, MeetingNote, MeetingPerson, MeetingRoom, NOTE_OPINION, NOTE_RESOLUTION, RSVP_NO, RSVP_NONE, RSVP_SUBSTITUTE, RSVP_YES,
} from "../../models/meeting";
import { MEETING_FILE_DIR, originalNameOf, removeQuietly } from "./hrHelpers";
import {
  MeetingError, asHr, asMe, canStartNow, checkInOpen, dayText, detailOf, findMeeting, idList, inTransaction, isOver, logMeeting, notifyPeople, numberId, paramId,
  placeOf, requireEditable, requirePickable, startOf, stateOf, stillOn, text, type Viewer,
} from "./meetingKit";
import { HHMM, atLao, clockOf, todayLao } from "./workCalendar";
import { archiveLinkedTask, createLinkedTask, notifyAssigned } from "./taskController";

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
const editable = async (id: number, viewer: Viewer, t?: Parameters<typeof findMeeting>[3]) => {
  const found = await findMeeting(id, viewer, "manage", t);
  requireEditable(found.meeting, found.rights);
  return found;
};

const done = async (res: Response, id: number, viewer: Viewer, message: string) => {
  res.status(200).json({ message, data: await detailOf(id, viewer) });
};

// ================= ເປີດ / ປິດ ປະຊຸມ

/**
 * ເປີດປະຊຸມ: ສະເພາະມື້ຂອງນັດ, ບໍ່ຈຳກັດວ່າກ່ອນ ຫຼື ຫຼັງເວລານັດ. ປິດໄປແລ້ວ (ມື້ດຽວກັນ) = ປະຊຸມຕໍ່, ເວລາເປີດເກົ່າຄືເກົ່າ.
 * ຜູ້ກົດເປີດ (ຖ້າຢູ່ໃນລາຍຊື່) = ມາແລ້ວ ຕົງເວລາ. ຫ້ອງຍັງມີປະຊຸມອື່ນເປີດຢູ່ = 409 → ໜ້າເວັບຖາມ ແລ້ວສົ່ງ force (ບໍ່ບອກຊື່ປະຊຸມນັ້ນ — ອາດເປັນປະຊຸມລັບ)
 */
const start = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const { meeting, people, resumed } = await inTransaction(async (t) => {
    const { meeting, people } = await editable(id, viewer, t);
    if (Number(meeting.minutes_status) !== MINUTES_DRAFT) throw new MeetingError("ບົດບັນທຶກສົ່ງແລ້ວ — ເປີດປະຊຸມຄືນບໍ່ໄດ້");
    const day = String(meeting.meeting_date);
    const resumed = !!meeting.ended_at;
    if (meeting.started_at && !resumed) throw new MeetingError("ປະຊຸມນີ້ເປີດຢູ່ແລ້ວ");
    if (day > todayLao()) throw new MeetingError(`ນັດນີ້ແມ່ນວັນທີ ${dayText(day)} — ຖ້າຈະປະຊຸມມື້ນີ້ ໃຫ້ແກ້ວັນທີຂອງນັດກ່ອນ`);
    if (day < todayLao() || (!resumed && !canStartNow(meeting))) throw new MeetingError(`ນັດນີ້ແມ່ນວັນທີ ${dayText(day)} — ຜ່ານໄປແລ້ວ, ໃຫ້ໃສ່ເວລາຈິງແທນ`);
    if (meeting.room_id && Number(meeting.format) === FORMAT_ROOM && req.body?.force !== true) {
      const others = await Meeting.findAll({
        where: { room_id: meeting.room_id, format: FORMAT_ROOM, status: MEETING_ACTIVE, _uuid: { [Op.ne]: id }, started_at: { [Op.ne]: null }, ended_at: null } as any, transaction: t,
      });
      const busy = others.find((m) => stateOf(m) === "live");
      if (busy) throw new MeetingError(`ຫ້ອງນີ້ຍັງມີປະຊຸມອື່ນເປີດຢູ່ (ເປີດແຕ່ ${clockOf(busy.started_at)})`, 409);
    }
    const now = new Date();
    await meeting.update(resumed ? { ended_at: null, updatedAt: now } : { started_at: now, updatedAt: now }, { transaction: t });
    const mine = viewer.employeeId ? people.find((p) => Number(p.employee_id) === viewer.employeeId) : null;
    if (!resumed && mine && [ATTEND_NONE, ATTEND_LEAVE].includes(Number(mine.attendance))) {
      await mine.update({
        attendance: ATTEND_ON_TIME, check_in_at: now, ...(Number(mine.rsvp) === RSVP_NONE ? { rsvp: RSVP_YES, rsvp_at: now } : {}),
      }, { transaction: t });
    }
    await logMeeting(id, resumed ? "resume" : "start", viewer, resumed ? null : `ເວລານັດ ${meeting.start_time}`, t);
    return { meeting, people, resumed };
  });
  if (!resumed) {
    const room = meeting.room_id ? await MeetingRoom.findByPk(meeting.room_id, { attributes: ["name"] }) : null;
    const coming = people.filter((p) => ![RSVP_NO, RSVP_SUBSTITUTE].includes(Number(p.rsvp))).map((p) => p.employee_id);
    await notifyPeople(meeting, coming, viewer, "ເປີດປະຊຸມແລ້ວ 🔔", [meeting.title, `${clockOf(meeting.started_at)} · ${placeOf(meeting, room?.name)}`, meeting.link]);
  }
  await done(res, id, viewer, resumed ? "ປະຊຸມຕໍ່ແລ້ວ" : "ເປີດປະຊຸມແລ້ວ");
};
export const startMeeting = asHr(start);
export const startMyMeeting = asMe(start);

/** "HH:mm" ຂອງມື້ປະຊຸມ — ເວລາປິດທີ່ບໍ່ຫຼັງເວລາເປີດ = ຂ້າມທ່ຽງຄືນ (ບໍ່ເກີນ 12 ຊົ່ວໂມງ) */
const OVERNIGHT_MS = 12 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const readClock = (value: unknown, day: string, label: string) => {
  if (value === undefined || value === null || value === "") return null;
  const clock = String(value).slice(0, 5);
  if (!HHMM.test(clock)) throw new MeetingError(`${label}ບໍ່ຖືກຕ້ອງ`);
  return atLao(day, clock);
};

/**
 * ປິດປະຊຸມ { start_time?, end_time? } ("HH:mm" ຈິງ — ບໍ່ສົ່ງ = ເວລາທີ່ກົດເປີດ ແລະ ດຽວນີ້). ໃຊ້ແກ້ເວລາຈິງຫຼັງປິດ
 * ແລະ ບັນທຶກຍ້ອນຫຼັງເມື່ອລືມກົດເປີດ / ປິດ (ຕ້ອງໃສ່ເວລາເອງ) ໄດ້ນຳ ຈົນກວ່າຈະສົ່ງບົດບັນທຶກ
 */
const end = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const { meeting, closed } = await inTransaction(async (t) => {
    const { meeting } = await editable(id, viewer, t);
    if (Number(meeting.minutes_status) !== MINUTES_DRAFT) throw new MeetingError("ບົດບັນທຶກສົ່ງແລ້ວ — ແກ້ເວລາປະຊຸມບໍ່ໄດ້");
    const now = new Date();
    if (!meeting.started_at && now < startOf(meeting)) throw new MeetingError("ຍັງບໍ່ໄດ້ເປີດປະຊຸມ");
    const day = String(meeting.meeting_date);
    const from = readClock(req.body?.start_time, day, "ເວລາເປີດ") ?? (meeting.started_at ? new Date(meeting.started_at) : null);
    if (!from) throw new MeetingError("ກະລຸນາໃສ່ເວລາທີ່ເປີດປະຊຸມຈິງ");
    const typed = readClock(req.body?.end_time, day, "ເວລາປິດ");
    const to = typed ?? (meeting.ended_at ? new Date(meeting.ended_at) : stateOf(meeting, now) === "live" ? now : null);
    if (!to) throw new MeetingError("ກະລຸນາໃສ່ເວລາທີ່ປິດປະຊຸມຈິງ");
    if (typed && typed <= from) {
      to.setTime(to.getTime() + DAY_MS);
      if (to.getTime() - from.getTime() > OVERNIGHT_MS) throw new MeetingError("ເວລາປິດຕ້ອງຫຼັງເວລາເປີດ");
    }
    if (to < from) throw new MeetingError("ເວລາປິດຕ້ອງຫຼັງເວລາເປີດ");
    if (to > now) throw new MeetingError("ເວລາປິດຕ້ອງບໍ່ເກີນເວລານີ້");
    const closed = !meeting.ended_at;
    await meeting.update({ started_at: from, ended_at: to, updatedAt: now }, { transaction: t });
    await logMeeting(id, closed ? "end" : "time", viewer, `${clockOf(from)}–${clockOf(to)}`, t);
    return { meeting, closed };
  });
  if (closed) {
    await notifyPeople(meeting, [meeting.secretary_id ?? meeting.chair_id], viewer, "ປິດປະຊຸມແລ້ວ 📝", [
      `${meeting.title} · ${clockOf(meeting.started_at)}–${clockOf(meeting.ended_at)}`, "ກວດບົດບັນທຶກ ແລ້ວສົ່ງໃຫ້ປະທານອະນຸມັດ",
    ]);
  }
  await done(res, id, viewer, closed ? "ປິດປະຊຸມແລ້ວ" : "ແກ້ເວລາປະຊຸມແລ້ວ");
};
export const endMeeting = asHr(end);
export const endMyMeeting = asMe(end);

// ================= ການເຂົ້າປະຊຸມ

const setAttendance = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const now = new Date();
  await inTransaction(async (t) => {
    const { meeting, people } = await editable(id, viewer, t);
    if (!checkInOpen(meeting, now)) throw new MeetingError("ໝາຍການເຂົ້າປະຊຸມໄດ້ ຕັ້ງແຕ່ 1 ຊົ່ວໂມງກ່ອນເວລານັດ ຫຼື ຫຼັງເປີດປະຊຸມ");
    // ເກັບເວລາມາຮອດ ສະເພາະຕອນທີ່ໝາຍກ່ອນປິດປະຊຸມ (ໝາຍຍ້ອນຫຼັງ = ບໍ່ຮູ້ເວລາແທ້)
    const live = stillOn(meeting, now);
    const byId = new Map(people.map((p) => [Number(p.employee_id), p]));
    for (const item of Array.isArray(req.body?.people) ? req.body.people : []) {
      const row = byId.get(Number(item?.employee_id));
      const attendance = Number(item?.attendance);
      if (!row) throw new MeetingError("ບໍ່ພົບຜູ້ເຂົ້າຮ່ວມບາງຄົນ");
      if (!ATTEND_STATUSES.includes(attendance)) throw new MeetingError("ສະຖານະການເຂົ້າບໍ່ຖືກຕ້ອງ");
      if (Number(row.attendance) === attendance) continue;
      const here = attendance === ATTEND_ON_TIME || attendance === ATTEND_LATE;
      await row.update({ attendance, check_in_at: here ? row.check_in_at ?? (live ? now : null) : null }, { transaction: t });
    }
    for (const item of Array.isArray(req.body?.guests) ? req.body.guests : []) {
      const attended = item?.attended === null || item?.attended === undefined ? null : item.attended === true || Number(item.attended) === 1 ? 1 : 0;
      await MeetingGuest.update({ attended }, { where: { _uuid: numberId(item?._uuid) ?? 0, meeting_id: id }, transaction: t });
    }
  });
  await done(res, id, viewer, "ບັນທຶກການເຂົ້າປະຊຸມແລ້ວ");
};
export const setMeetingAttendance = asHr(setAttendance);
export const setMyMeetingAttendance = asMe(setAttendance);

// ================= ບົດບັນທຶກ

const saveMinutes = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  await inTransaction(async (t) => {
    const { meeting } = await editable(id, viewer, t);
    if ("summary" in (req.body ?? {})) await meeting.update({ summary: text(req.body.summary, 20000), updatedAt: new Date() }, { transaction: t });
    for (const item of Array.isArray(req.body?.agenda) ? req.body.agenda : []) {
      await MeetingAgenda.update({ notes: text(item?.notes, 20000) }, { where: { _uuid: numberId(item?._uuid) ?? 0, meeting_id: id }, transaction: t });
    }
  });
  res.status(200).json({ message: "ບັນທຶກແລ້ວ" });
};
export const saveMeetingMinutes = asHr(saveMinutes);
export const saveMyMeetingMinutes = asMe(saveMinutes);

const vote = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > MAX_VOTES) throw new MeetingError("ຈຳນວນຄະແນນສຽງບໍ່ຖືກຕ້ອງ");
  return n;
};

const agendaOf = async (meetingId: number, value: unknown) => {
  const agendaId = numberId(value);
  if (agendaId && !(await MeetingAgenda.count({ where: { _uuid: agendaId, meeting_id: meetingId } }))) throw new MeetingError("ບໍ່ພົບວາລະ");
  return agendaId;
};

/** ຄວາມຄິດເຫັນ (ຜູ້ສະເໜີ ຕ້ອງຢູ່ໃນປະຊຸມ) ຫຼື ມະຕິ (+ ຜົນລົງຄະແນນ) */
const readNote = async (body: any, meetingId: number, people: MeetingPerson[]) => {
  const kind = Number(body?.kind);
  if (![NOTE_OPINION, NOTE_RESOLUTION].includes(kind)) throw new MeetingError("ປະເພດບັນທຶກບໍ່ຖືກຕ້ອງ");
  const content = text(body.body, 5000);
  if (!content) throw new MeetingError(kind === NOTE_OPINION ? "ກະລຸນາປ້ອນຄວາມຄິດເຫັນ" : "ກະລຸນາປ້ອນມະຕິ");
  const employeeId = numberId(body.employee_id);
  const guestId = employeeId ? null : numberId(body.guest_id);
  if (employeeId && !people.some((p) => Number(p.employee_id) === employeeId)) throw new MeetingError("ຜູ້ສະເໜີບໍ່ໄດ້ຢູ່ໃນປະຊຸມນີ້");
  if (guestId && !(await MeetingGuest.count({ where: { _uuid: guestId, meeting_id: meetingId } }))) throw new MeetingError("ບໍ່ພົບແຂກ");
  if (kind === NOTE_OPINION && !employeeId && !guestId) throw new MeetingError("ກະລຸນາເລືອກຜູ້ສະເໜີ");
  const votes = kind === NOTE_RESOLUTION
    ? { vote_yes: vote(body.vote_yes), vote_no: vote(body.vote_no), vote_abstain: vote(body.vote_abstain) }
    : { vote_yes: null, vote_no: null, vote_abstain: null };
  return { agenda_id: await agendaOf(meetingId, body.agenda_id), kind, body: content, employee_id: employeeId, guest_id: guestId, ...votes };
};

const addNote = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const { people } = await editable(id, viewer);
  const values = await readNote(req.body, id, people);
  if ((await MeetingNote.count({ where: { meeting_id: id } })) >= MAX_NOTES) throw new MeetingError(`ບັນທຶກໄດ້ບໍ່ເກີນ ${MAX_NOTES} ຂໍ້`);
  await MeetingNote.create({ meeting_id: id, ...values });
  await done(res, id, viewer, "ບັນທຶກແລ້ວ");
};
export const addMeetingNote = asHr(addNote);
export const addMyMeetingNote = asMe(addNote);

const findNote = async (req: Request<any>, meetingId: number) => {
  const row = await MeetingNote.findOne({ where: { _uuid: paramId(req, "noteId"), meeting_id: meetingId } });
  if (!row) throw new MeetingError("ບໍ່ພົບບັນທຶກ", 404);
  return row;
};

const editNote = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const { people } = await editable(id, viewer);
  const row = await findNote(req, id);
  await row.update({ ...(await readNote(req.body, id, people)), updatedAt: new Date() });
  await done(res, id, viewer, "ແກ້ໄຂແລ້ວ");
};
export const updateMeetingNote = asHr(editNote);
export const updateMyMeetingNote = asMe(editNote);

const removeNote = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  await editable(id, viewer);
  await (await findNote(req, id)).destroy();
  await done(res, id, viewer, "ລຶບແລ້ວ");
};
export const deleteMeetingNote = asHr(removeNote);
export const deleteMyMeetingNote = asMe(removeNote);

// ================= ວຽກທີ່ມອບໝາຍ → ກະດານວຽກ

/** { title, assignee_ids (ຄົນທຳອິດ = ຫົວໜ້າວຽກ), due_date, agenda_id, detail } */
const addAction = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const body = req.body || {};
  if (!body.due_date) throw new MeetingError("ກະລຸນາເລືອກກຳນົດສົ່ງ");
  const agendaId = await agendaOf(id, body.agenda_id);
  const by = { user_id: viewer.userId, employee_id: viewer.employeeId };
  const { task, added } = await inTransaction(async (t) => {
    const { meeting, people } = await editable(id, viewer, t);
    requirePickable(viewer, idList(body.assignee_ids), people.map((p) => Number(p.employee_id)), "ມອບໝາຍວຽກໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ ແລະ ຄົນໃນປະຊຸມ");
    if ((await MeetingAction.count({ where: { meeting_id: id }, transaction: t })) >= MAX_ACTIONS) throw new MeetingError(`ມອບໝາຍວຽກໄດ້ບໍ່ເກີນ ${MAX_ACTIONS} ວຽກຕໍ່ປະຊຸມ`);
    // ກະດານວຽກເຫັນໄດ້ໂດຍ HR — ບໍ່ໃສ່ຫົວຂໍ້ຂອງປະຊຸມລັບ
    const source = Number(meeting.is_private) === 1 ? `ຈາກປະຊຸມ ${dayText(String(meeting.meeting_date))}` : `ຈາກປະຊຸມ: ${meeting.title} (${dayText(String(meeting.meeting_date))})`;
    const input = await createLinkedTask({
      title: body.title, detail: [text(body.detail, 4000), source].filter(Boolean).join("\n\n"), due_date: body.due_date,
      assignee_ids: body.assignee_ids, lead_id: Array.isArray(body.assignee_ids) ? body.assignee_ids[0] : null, priority: 2,
    }, by, t);
    if ("error" in input) throw new MeetingError(input.error);
    const ids = [input.leadId, ...input.assigneeIds.filter((x) => x !== input.leadId)];
    await MeetingAction.create({ meeting_id: id, agenda_id: agendaId, task_id: input.task._uuid, title: input.task.title, assignee_ids: ids.join(","), due_date: input.task.due_date }, { transaction: t });
    return input;
  });
  await notifyAssigned(task, added, viewer.userId, viewer.name);
  await done(res, id, viewer, `ມອບໝາຍວຽກແລ້ວ — ແຈ້ງເຕືອນ ${added.length} ຄົນ`);
};
export const addMeetingAction = asHr(addAction);
export const addMyMeetingAction = asMe(addAction);

const removeAction = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  await inTransaction(async (t) => {
    await editable(id, viewer, t);
    const row = await MeetingAction.findOne({ where: { _uuid: paramId(req, "actionId"), meeting_id: id }, transaction: t });
    if (!row) throw new MeetingError("ບໍ່ພົບວຽກ", 404);
    if (row.task_id) await archiveLinkedTask(Number(row.task_id), { user_id: viewer.userId, employee_id: viewer.employeeId }, t);
    await row.destroy({ transaction: t });
  });
  await done(res, id, viewer, "ເອົາວຽກອອກແລ້ວ (ວຽກໃນກະດານຖືກເກັບເຂົ້າຄັງ)");
};
export const deleteMeetingAction = asHr(removeAction);
export const deleteMyMeetingAction = asMe(removeAction);

// ================= ສົ່ງ → ອະນຸມັດ → ເປີດຄືນ

/** ກ່ອນສົ່ງ / ອະນຸມັດ: ປິດປະຊຸມແລ້ວ, ໝາຍການເຂົ້າຄົບ (ຄົນທີ່ຕ້ອງເຂົ້າ), ມີເນື້ອໃນ */
const requireComplete = async (meeting: Meeting, people: MeetingPerson[]) => {
  if (!isOver(meeting)) throw new MeetingError(meeting.started_at ? "ຍັງບໍ່ໄດ້ປິດປະຊຸມ — ກົດ ປິດປະຊຸມ ກ່ອນ" : "ຍັງບໍ່ໄດ້ເປີດປະຊຸມ");
  const unmarked = people.filter((p) => Number(p.required) === 1 && Number(p.attendance) === ATTEND_NONE).length;
  if (unmarked) throw new MeetingError(`ຍັງບໍ່ໄດ້ໝາຍການເຂົ້າປະຊຸມ ${unmarked} ຄົນ`);
  const where = { meeting_id: meeting._uuid };
  const written = !!meeting.summary
    || (await MeetingAgenda.count({ where: { ...where, notes: { [Op.ne]: null } } as any })) > 0
    || (await MeetingNote.count({ where })) > 0 || (await MeetingAction.count({ where })) > 0;
  if (!written) throw new MeetingError("ຍັງບໍ່ມີເນື້ອໃນບົດບັນທຶກ");
};

const approveNow = async (meeting: Meeting, people: MeetingPerson[], viewer: Viewer, res: Response) => {
  await requireComplete(meeting, people);
  const id = meeting._uuid;
  const now = new Date();
  await inTransaction(async (t) => {
    await meeting.update({
      minutes_status: MINUTES_APPROVED, approved_at: now, approved_by: viewer.name, return_note: null,
      ...(meeting.submitted_at ? {} : { submitted_at: now, submitted_by: viewer.name }), updatedAt: now,
    }, { transaction: t });
    // ປະທານ, ເລຂາ ແລະ ຜູ້ອະນຸມັດ ຮູ້ເນື້ອໃນແລ້ວ — ບໍ່ຕ້ອງກົດຮັບຊາບ
    const know = [meeting.chair_id, meeting.secretary_id, viewer.employeeId].filter((x): x is number => !!x);
    await MeetingPerson.update({ acknowledged_at: now }, { where: { meeting_id: id, employee_id: { [Op.in]: know } }, transaction: t });
    await logMeeting(id, "approve", viewer, null, t);
  });
  const readers = people.map((p) => Number(p.employee_id)).filter((x) => x !== Number(meeting.chair_id) && x !== Number(meeting.secretary_id));
  await notifyPeople(meeting, readers, viewer, "ບົດບັນທຶກປະຊຸມອອກແລ້ວ 📄", [`${meeting.title} · ${dayText(String(meeting.meeting_date))}`, "ກະລຸນາອ່ານ ແລະ ກົດຮັບຊາບ"]);
  if (meeting.secretary_id) await notifyPeople(meeting, [meeting.secretary_id], viewer, "ບົດບັນທຶກປະຊຸມໄດ້ຮັບອະນຸມັດ ✅", [meeting.title, `ອະນຸມັດໂດຍ ${viewer.name}`]);
  await done(res, id, viewer, "ອະນຸມັດບົດບັນທຶກແລ້ວ");
};

/** ເລຂາສົ່ງໃຫ້ປະທານ. ປະທານກົດເອງ = ອະນຸມັດເລີຍ */
const submit = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const { meeting, people, rights } = await findMeeting(id, viewer, "manage");
  if (Number(meeting.status) !== MEETING_ACTIVE) throw new MeetingError("ປະຊຸມນີ້ຖືກຍົກເລີກແລ້ວ");
  if (Number(meeting.minutes_status) !== MINUTES_DRAFT) throw new MeetingError("ບົດບັນທຶກສົ່ງແລ້ວ");
  if (rights.chair) return approveNow(meeting, people, viewer, res);
  await requireComplete(meeting, people);
  await meeting.update({ minutes_status: MINUTES_SUBMITTED, submitted_at: new Date(), submitted_by: viewer.name, return_note: null, updatedAt: new Date() });
  await logMeeting(id, "submit", viewer);
  await notifyPeople(meeting, [meeting.chair_id], viewer, "ບົດບັນທຶກປະຊຸມ ລໍທ່ານອະນຸມັດ ✍️", [`${meeting.title} · ${dayText(String(meeting.meeting_date))}`, `ສົ່ງໂດຍ ${viewer.name}`]);
  await done(res, id, viewer, "ສົ່ງໃຫ້ປະທານອະນຸມັດແລ້ວ");
};
export const submitMeeting = asHr(submit);
export const submitMyMeeting = asMe(submit);

const approve = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const { meeting, people } = await findMeeting(paramId(req), viewer, "approve");
  if (Number(meeting.status) !== MEETING_ACTIVE || Number(meeting.minutes_status) !== MINUTES_SUBMITTED) throw new MeetingError("ບົດບັນທຶກນີ້ບໍ່ໄດ້ລໍອະນຸມັດ");
  return approveNow(meeting, people, viewer, res);
};
export const approveMeeting = asHr(approve);
export const approveMyMeeting = asMe(approve);

/** ສົ່ງຄືນໃຫ້ເລຂາ (ຍັງບໍ່ອະນຸມັດ) ຫຼື ເປີດຄືນ (ອະນຸມັດແລ້ວ — ຜູ້ເຂົ້າຮ່ວມຕ້ອງຮັບຊາບໃໝ່) — ຕ້ອງມີເຫດຜົນ */
const sendBack = (from: number, action: "return" | "reopen", message: string, title: string) => async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const note = text(req.body?.note, 500);
  if (!note) throw new MeetingError("ກະລຸນາບອກເຫດຜົນ");
  const { meeting } = await findMeeting(id, viewer, "approve");
  if (Number(meeting.status) !== MEETING_ACTIVE || Number(meeting.minutes_status) !== from) throw new MeetingError("ສະຖານະຂອງບົດບັນທຶກປ່ຽນໄປແລ້ວ — ກະລຸນາໂຫຼດໃໝ່");
  await inTransaction(async (t) => {
    await meeting.update({ minutes_status: MINUTES_DRAFT, return_note: note, submitted_at: null, submitted_by: null, approved_at: null, approved_by: null, updatedAt: new Date() }, { transaction: t });
    if (action === "reopen") await MeetingPerson.update({ acknowledged_at: null }, { where: { meeting_id: id }, transaction: t });
    await logMeeting(id, action, viewer, note, t);
  });
  await notifyPeople(meeting, [meeting.secretary_id ?? meeting.created_by_employee_id ?? meeting.chair_id], viewer, title, [meeting.title, `ເຫດຜົນ: ${note}`, `ໂດຍ ${viewer.name}`]);
  await done(res, id, viewer, message);
};
const returnBack = sendBack(MINUTES_SUBMITTED, "return", "ສົ່ງຄືນໃຫ້ເລຂາແລ້ວ", "ບົດບັນທຶກປະຊຸມຖືກສົ່ງຄືນ ↩️");
const reopen = sendBack(MINUTES_APPROVED, "reopen", "ເປີດບົດບັນທຶກຄືນແລ້ວ", "ບົດບັນທຶກປະຊຸມຖືກເປີດຄືນ 🔓");
export const returnMeeting = asHr(returnBack);
export const returnMyMeeting = asMe(returnBack);
export const reopenMeeting = asHr(reopen);
export const reopenMyMeeting = asMe(reopen);

// ================= ເອກະສານ

/** POST …/:id/file — field "files" (≤ 5 ໄຟລ໌ຕໍ່ເທື່ອ, ≤ 5MB) */
const upload = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const id = paramId(req);
  const files = ((req as any).files ?? []) as Express.Multer.File[];
  const { meeting, rights } = await findMeeting(id, viewer, "manage");
  requireEditable(meeting, rights);
  if (!files.length) throw new MeetingError("ກະລຸນາເລືອກໄຟລ໌");
  if ((await MeetingFile.count({ where: { meeting_id: id } })) + files.length > MAX_FILES) throw new MeetingError(`ແນບເອກະສານໄດ້ບໍ່ເກີນ ${MAX_FILES} ໄຟລ໌ຕໍ່ປະຊຸມ`);
  await MeetingFile.bulkCreate(files.map((f) => ({
    meeting_id: id, file_name: f.filename, original_name: originalNameOf(f).slice(0, 255), mime_type: f.mimetype?.slice(0, 100) ?? null, file_size: f.size,
    user_id: viewer.userId, employee_id: viewer.employeeId,
  })));
  await logMeeting(id, "file_add", viewer, files.map(originalNameOf).join(", "));
  await done(res, id, viewer, "ແນບເອກະສານແລ້ວ");
};
/** ບັນທຶກບໍ່ສຳເລັດ (ບໍ່ມີສິດ, ເກີນຈຳນວນ …) = ລຶບໄຟລ໌ທີ່ multer ວາງໄວ້ */
const keepOrDiscard = (handler: typeof upload): typeof upload => async (req, res, viewer) => {
  try {
    await handler(req, res, viewer);
  } catch (error) {
    (((req as any).files ?? []) as Express.Multer.File[]).forEach((f) => removeQuietly(f.path));
    throw error;
  }
};
export const uploadMeetingFiles = asHr(keepOrDiscard(upload));
export const uploadMyMeetingFiles = asMe(keepOrDiscard(upload));

const findFile = async (req: Request<any>) => {
  const row = await MeetingFile.findByPk(paramId(req));
  if (!row) throw new MeetingError("ບໍ່ພົບໄຟລ໌", 404);
  return row;
};

const download = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const file = await findFile(req);
  await findMeeting(Number(file.meeting_id), viewer, "content");
  const filePath = path.join(MEETING_FILE_DIR, path.basename(file.file_name));
  if (!fs.existsSync(filePath)) throw new MeetingError("ບໍ່ພົບໄຟລ໌", 404);
  res.download(filePath, file.original_name);
};
export const downloadMeetingFile = asHr(download);
export const downloadMyMeetingFile = asMe(download);

const removeFile = async (req: Request<any>, res: Response, viewer: Viewer) => {
  const file = await findFile(req);
  const id = Number(file.meeting_id);
  await editable(id, viewer);
  await file.destroy();
  removeQuietly(path.join(MEETING_FILE_DIR, path.basename(file.file_name)));
  await logMeeting(id, "file_del", viewer, file.original_name);
  await done(res, id, viewer, "ລຶບເອກະສານແລ້ວ");
};
export const deleteMeetingFile = asHr(removeFile);
export const deleteMyMeetingFile = asMe(removeFile);
