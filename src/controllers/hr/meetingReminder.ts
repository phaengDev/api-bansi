import moment from "moment";
import { Op } from "sequelize";
import { ATTEND_NONE, MEETING_ACTIVE, MINUTES_DRAFT, Meeting, MeetingPerson, MeetingRoom, RSVP_NONE, RSVP_NO, RSVP_SUBSTITUTE } from "../../models/meeting";
import Notification from "../../models/notification";
import { companyUsesModule } from "../../utils/plans";
import { currentCompanyId } from "../../utils/tenant";
import { forEachCompany } from "../../utils/tenantSchema";
import { endOf, notifyPeople, startOf, stateOf, whenText } from "./meetingKit";
import { nowLao } from "./workCalendar";

type Person = { employee_id: number; rsvp: number; attendance: number; required: number };
type Step = {
  key: string; from: "start" | "end"; after: number; late: number; who: "all" | "hosts" | "unmarked"; also: string[]; states: string[]; title: string; hint: string | null;
};

/**
 * after = ນາທີ ນັບຈາກ ເວລາເລີ່ມ (ຫຼື ເວລາຈົບ) ຂອງນັດ. late = server ປິດຢູ່ດົນກວ່ານີ້ (ນາທີ) ກໍ່ບໍ່ເຕືອນຍ້ອນຫຼັງ.
 * who: all = ທຸກຄົນ, hosts = ປະທານ + ເລຂາ, unmarked = ຜູ້ທີ່ຕ້ອງເຂົ້າ ແຕ່ HR / ເລຂາ ຍັງບໍ່ໄດ້ໝາຍການເຂົ້າປະຊຸມ.
 * also = ຂັ້ນທີ່ໄດ້ຮັບແລ້ວ ນັບວ່າໄດ້ເຕືອນແລ້ວ (ປະທານ / ເລຂາ ທີ່ໄດ້ "now" ບໍ່ໄດ້ "in" ຊ້ຳ)
 * - ທຸກຄົນ: 1 ມື້ ແລະ 30 ນາທີ ກ່ອນເລີ່ມ (ຍັງບໍ່ໄດ້ເປີດ)
 * - ປະທານ + ເລຂາ: ຮອດເວລາແລ້ວຍັງບໍ່ໄດ້ເປີດ; ເກີນເວລານັດ 15 ນາທີ ແລ້ວຍັງບໍ່ໄດ້ປິດ
 * - ຮອດເວລາເລີ່ມ (ເປີດແລ້ວ ຫຼື ຍັງ): ຄົນທີ່ຍັງບໍ່ຖືກໝາຍວ່າເຂົ້າປະຊຸມ ໄດ້ແຈ້ງອີກຄັ້ງ (ຜູ້ໃຊ້ຂໍ 19/12/2026)
 */
const STEPS: Step[] = [
  { key: "d1", from: "start", after: -24 * 60, late: 60, who: "all", also: [], states: ["upcoming"], title: "ມື້ອື່ນມີປະຊຸມ 📅", hint: null },
  { key: "m30", from: "start", after: -30, late: 25, who: "all", also: [], states: ["upcoming"], title: "ອີກ 30 ນາທີ ມີປະຊຸມ ⏰", hint: null },
  { key: "now", from: "start", after: 0, late: 25, who: "hosts", also: [], states: ["due"], title: "ຮອດເວລາປະຊຸມແລ້ວ ▶️", hint: "ກົດ ເປີດປະຊຸມ ເມື່ອພ້ອມເລີ່ມ" },
  {
    key: "in", from: "start", after: 0, late: 25, who: "unmarked", also: ["now"], states: ["due", "live"],
    title: "ຮອດເວລາປະຊຸມແລ້ວ ⏰", hint: "HR ຍັງບໍ່ໄດ້ໝາຍວ່າທ່ານເຂົ້າປະຊຸມ — ເຂົ້າແລ້ວ ແຈ້ງເລຂາ / HR ໃຫ້ໝາຍ",
  },
  { key: "over", from: "end", after: 15, late: 60, who: "hosts", also: [], states: ["live"], title: "ປະຊຸມເກີນເວລານັດແລ້ວ ⏳", hint: "ຖ້າຈົບແລ້ວ ຢ່າລືມກົດ ປິດປະຊຸມ" },
];

/** ຫາກໍ່ກົດເປີດປະຊຸມ (ທຸກຄົນໄດ້ "ເປີດປະຊຸມແລ້ວ" ແລ້ວ) — ລໍໃຫ້ HR ໝາຍຄົນທີ່ມາຮອດກ່ອນ ຈຶ່ງແຈ້ງຄົນທີ່ຍັງບໍ່ໄດ້ໝາຍ */
const JUST_OPENED_MS = 5 * 60 * 1000;

/** ຂັ້ນທີ່ຮອດເວລາເຕືອນຂອງນັດນີ້ (ນາທີນີ້) */
export const dueSteps = (meeting: Meeting, now = nowLao()) => {
  const state = stateOf(meeting, now.toDate());
  return STEPS.filter((s) => {
    const due = moment(s.from === "start" ? startOf(meeting) : endOf(meeting)).add(s.after, "minutes");
    // ນັດທີ່ຫາກໍ່ສ້າງຫຼັງເວລາເຕືອນ ໄດ້ຄຳເຊີນແລ້ວ — ບໍ່ເຕືອນຊ້ຳ
    if (!s.states.includes(state) || now.isBefore(due) || now.diff(due, "minutes") >= s.late || !moment(meeting.createdAt).isBefore(due)) return false;
    return s.who !== "unmarked" || !meeting.started_at || now.valueOf() - new Date(meeting.started_at).getTime() >= JUST_OPENED_MS;
  });
};

/** ຜູ້ທີ່ຂັ້ນນີ້ຕ້ອງແຈ້ງ: ບໍ່ລວມຄົນທີ່ໄດ້ແລ້ວ (sent) ຫຼື ໄດ້ຂັ້ນອື່ນໃນນາທີດຽວກັນ (notified) */
export const recipientsOf = (step: Step, people: Person[], hosts: number[], sent: Set<number>, notified: Set<number>) =>
  people.filter((p) => {
    const id = Number(p.employee_id);
    if (sent.has(id) || notified.has(id)) return false;
    if (step.who === "hosts") return hosts.includes(id);
    if (step.who === "unmarked") return Number(p.required) === 1 && Number(p.attendance) === ATTEND_NONE;
    return true;
  });

/** ຄົນທີ່ແຈ້ງວ່າບໍ່ມາ / ສົ່ງຄົນແທນ ບໍ່ເຕືອນ. ref ມີວັນທີ + ເວລາ — ປ່ຽນເວລານັດ = ເຕືອນໃໝ່ໄດ້, ກັນເຕືອນຊ້ຳ */
const remind = async () => {
  const now = nowLao();
  const meetings = await Meeting.findAll({
    where: { status: MEETING_ACTIVE, minutes_status: MINUTES_DRAFT, ended_at: null, meeting_date: { [Op.between]: [now.format("YYYY-MM-DD"), now.clone().add(1, "day").format("YYYY-MM-DD")] } } as any,
    include: [{ model: MeetingRoom, as: "room", attributes: ["name"] }],
  });
  for (const meeting of meetings) {
    const steps = dueSteps(meeting, now);
    if (!steps.length) continue;
    const people = (await MeetingPerson.findAll({
      where: { meeting_id: meeting._uuid, rsvp: { [Op.notIn]: [RSVP_NO, RSVP_SUBSTITUTE] } }, attributes: ["employee_id", "rsvp", "attendance", "required"], raw: true,
    })) as unknown as Person[];
    const hosts = [Number(meeting.chair_id), Number(meeting.secretary_id)];
    const suffixOf = (key: string) => `:${key}:${meeting.meeting_date}T${meeting.start_time}`;
    const sentFor = async (key: string) =>
      (await Notification.findAll({ where: { ref: `meeting:${meeting._uuid}${suffixOf(key)}` }, attributes: ["employee_id"], raw: true })).map((n: any) => Number(n.employee_id));
    // ຫຼາຍຂັ້ນໃນນາທີດຽວກັນ (ຮອດເວລາເລີ່ມ: now + in) — ຄົນລະອັນດຽວ
    const notified = new Set<number>();
    for (const step of steps) {
      const sent = new Set((await Promise.all([step.key, ...step.also].map(sentFor))).flat());
      const due = recipientsOf(step, people, hosts, sent, notified);
      due.forEach((p) => notified.add(Number(p.employee_id)));
      const lines = [meeting.title, whenText(meeting, meeting.room?.name), step.hint, step.who === "hosts" ? null : meeting.link];
      const waiting = (p: Person) => Number(p.rsvp) === RSVP_NONE;
      const suffix = suffixOf(step.key);
      await notifyPeople(meeting, due.filter((p) => !waiting(p)).map((p) => p.employee_id), null, step.title, lines, suffix);
      await notifyPeople(meeting, due.filter(waiting).map((p) => p.employee_id), null, step.title, [...lines, "ທ່ານຍັງບໍ່ໄດ້ຕອບຮັບ"], suffix);
    }
  }
};

/** ກວດທຸກນາທີ ທຸກບໍລິສັດທີ່ມີໂມດູນ HR — ເອີ້ນເທື່ອດຽວຕອນເປີດ server (App.ts) */
export const scheduleMeetingReminders = () => {
  const tick = () => forEachCompany(async () => {
    if (!(await companyUsesModule(currentCompanyId()!, "hr"))) return;
    await remind();
  }, "meeting reminders");
  const run = () => tick().catch((error) => console.error("❌ meeting reminders:", error));
  run();
  setInterval(run, 60 * 1000);
};
