import { Op } from "sequelize";
import {
  ATTEND_ABSENT, ATTEND_LATE, ATTEND_LEAVE, ATTEND_NONE, ATTEND_ON_TIME, MEETING_ACTIVE, MINUTES_APPROVED, Meeting, MeetingAction, MeetingAgenda,
  MeetingNote, MeetingPerson, MeetingRoom,
} from "../../models/meeting";
import moment from "moment";
import { MeetingError, asMe, fullName, idsOf, needsOf, peopleById, rightsOf, stateOf } from "./meetingKit";
import { clockOf, todayLao } from "./workCalendar";

const NOTE_RESOLUTION = 2;

/** MeetingPerson + include "meeting" (model ບໍ່ໄດ້ປະກາດ field ນີ້) */
type Row = MeetingPerson & { meeting?: Meeting | null };

/** ປີນີ້: ລວມນັດທີ່ຈະມາເຖິງ ລ່ວງໜ້າເທົ່ານີ້ (ຂ້າມປີໄດ້) */
const AHEAD_DAYS = 90;

/**
 * GET /meeting/me/history?year=YYYY — ປະຫວັດການປະຊຸມຂອງຂ້ອຍ (ໂປຣໄຟລ໌ໃນແອັບ): ທຸກນັດທີ່ຖືກເຊີນໃນປີ (ບໍ່ລວມທີ່ຍົກເລີກ) ໃໝ່ສຸດກ່ອນ;
 * ປີນີ້ລວມນັດທີ່ກຳລັງປະຊຸມ ແລະ ຈະມາເຖິງ (ລ່ວງໜ້າ 90 ມື້) — state ບອກວ່າຈົບແລ້ວບໍ. ຈົບແລ້ວ: ເຂົ້າຮ່ວມບໍ (ການເຂົ້າທີ່ເລຂາໝາຍ, ເວລາມາ, ຄຳຕອບ + ເຫດຜົນ) ແລະ ໄດ້ເຮັດຫຍັງ (ນຳສະເໜີວາລະ, ຄວາມຄິດເຫັນ / ມະຕິ, ວຽກທີ່ໄດ້ຮັບມອບ).
 * ຄວາມຄິດເຫັນ ແລະ ວຽກ ນັບສະເພາະນັດທີ່ບົດບັນທຶກອອກແລ້ວ (ຄືກັບສິດເບິ່ງບົດບັນທຶກ) — ລາຍລະອຽດເຕັມ = GET /meeting/me/:id
 */
export const getMyMeetingHistory = asMe(async (req, res, viewer) => {
  const me = viewer.employeeId!;
  const today = todayLao();
  const thisYear = Number(today.slice(0, 4));
  const year = Number(req.query.year ?? thisYear);
  if (!Number.isInteger(year) || year < 2000 || year > thisYear) throw new MeetingError("ປີບໍ່ຖືກຕ້ອງ");
  const from = `${year}-01-01`;
  const to = year === thisYear ? moment(today).add(AHEAD_DAYS, "days").format("YYYY-MM-DD") : `${year}-12-31`;

  const mine: Row[] = await MeetingPerson.findAll({
    where: { employee_id: me },
    include: [{
      model: Meeting, as: "meeting", required: true,
      where: { meeting_date: { [Op.between]: [from, to] }, status: MEETING_ACTIVE },
      include: [{ model: MeetingRoom, as: "room", attributes: ["_uuid", "name"] }],
    }],
  });
  const now = new Date();
  const rows = mine
    .filter((p) => p.meeting)
    .sort((a, b) => `${b.meeting!.meeting_date} ${b.meeting!.start_time}`.localeCompare(`${a.meeting!.meeting_date} ${a.meeting!.start_time}`));

  const ids = rows.map((p) => Number(p.meeting_id));
  const minutesIds = rows.filter((p) => rightsOf(p.meeting!, [me], viewer).minutes).map((p) => Number(p.meeting_id));
  const none = Promise.resolve([] as any[]);
  const [presented, notes, actions, people] = await Promise.all([
    ids.length ? MeetingAgenda.findAll({ where: { meeting_id: { [Op.in]: ids }, presenter_id: me }, attributes: ["meeting_id"], raw: true }) : none,
    minutesIds.length ? MeetingNote.findAll({ where: { meeting_id: { [Op.in]: minutesIds }, employee_id: me }, attributes: ["meeting_id", "kind"], raw: true }) : none,
    minutesIds.length ? MeetingAction.findAll({ where: { meeting_id: { [Op.in]: minutesIds } }, attributes: ["meeting_id", "assignee_ids"], raw: true }) : none,
    peopleById(rows.flatMap((p) => [p.meeting!.chair_id, p.substitute_for])),
  ]);
  const countBy = (list: any[], keep: (row: any) => boolean = () => true) => {
    const counts = new Map<number, number>();
    for (const row of list) if (keep(row)) counts.set(Number(row.meeting_id), (counts.get(Number(row.meeting_id)) ?? 0) + 1);
    return counts;
  };
  const presentedBy = countBy(presented);
  const opinionsBy = countBy(notes, (n) => Number(n.kind) !== NOTE_RESOLUTION);
  const resolutionsBy = countBy(notes, (n) => Number(n.kind) === NOTE_RESOLUTION);
  const tasksBy = countBy(actions, (a) => idsOf(a.assignee_ids).includes(me));

  const data = rows.map((p) => {
    const m = p.meeting!;
    const id = Number(m._uuid);
    const rights = rightsOf(m, [me], viewer);
    const chair = people.get(Number(m.chair_id));
    const needs = needsOf(m, [p], viewer, now).filter((need) => need === "rsvp" || need === "ack");
    return {
      _uuid: id,
      title: m.title,
      format: m.format,
      room_name: m.room?.name ?? null,
      place: m.place,
      meeting_date: String(m.meeting_date),
      start_time: m.start_time,
      end_time: m.end_time,
      actual_start: clockOf(m.started_at),
      actual_end: clockOf(m.ended_at),
      is_private: Number(m.is_private) === 1,
      series_id: m.series_id,
      chair_id: m.chair_id,
      chair: chair ? { _uuid: chair._uuid, first_name: chair.first_name, last_name: chair.last_name } : null,
      state: stateOf(m, now),
      minutes_status: Number(m.minutes_status),
      my_role: rights.chair ? "chair" : rights.secretary ? "secretary" : "member",
      my_rsvp: Number(p.rsvp),
      my_rsvp_note: p.rsvp_note,
      my_attendance: Number(p.attendance),
      my_check_in: clockOf(p.check_in_at),
      substitute_for: p.substitute_for ? fullName(people.get(Number(p.substitute_for))) || null : null,
      acknowledged: !!p.acknowledged_at,
      minutes_out: rights.minutes && Number(m.minutes_status) === MINUTES_APPROVED,
      presented: presentedBy.get(id) ?? 0,
      opinions: opinionsBy.get(id) ?? 0,
      resolutions: resolutionsBy.get(id) ?? 0,
      tasks: tasksBy.get(id) ?? 0,
      needs,
    };
  });
  // ສະຫຼຸບການເຂົ້າ ນັບແຕ່ນັດທີ່ເລີ່ມແລ້ວ (ກຳລັງປະຊຸມ / ຈົບແລ້ວ)
  const started = rows.filter((p) => ["live", "ended"].includes(stateOf(p.meeting!, now)));
  const count = (...values: number[]) => started.filter((p) => values.includes(Number(p.attendance))).length;
  res.status(200).json({
    data,
    year,
    summary: {
      total: started.length,
      upcoming: rows.length - started.length,
      on_time: count(ATTEND_ON_TIME),
      late: count(ATTEND_LATE),
      absent: count(ATTEND_ABSENT),
      leave: count(ATTEND_LEAVE),
      unmarked: count(ATTEND_NONE),
    },
    from,
    to,
  });
});
