"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleMeetingReminders = exports.recipientsOf = exports.dueSteps = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const meeting_1 = require("../../models/meeting");
const notification_1 = __importDefault(require("../../models/notification"));
const plans_1 = require("../../utils/plans");
const tenant_1 = require("../../utils/tenant");
const tenantSchema_1 = require("../../utils/tenantSchema");
const meetingKit_1 = require("./meetingKit");
const workCalendar_1 = require("./workCalendar");
/**
 * after = ນາທີ ນັບຈາກ ເວລາເລີ່ມ (ຫຼື ເວລາຈົບ) ຂອງນັດ. late = server ປິດຢູ່ດົນກວ່ານີ້ (ນາທີ) ກໍ່ບໍ່ເຕືອນຍ້ອນຫຼັງ.
 * who: all = ທຸກຄົນ, hosts = ປະທານ + ເລຂາ, unmarked = ຜູ້ທີ່ຕ້ອງເຂົ້າ ແຕ່ HR / ເລຂາ ຍັງບໍ່ໄດ້ໝາຍການເຂົ້າປະຊຸມ.
 * also = ຂັ້ນທີ່ໄດ້ຮັບແລ້ວ ນັບວ່າໄດ້ເຕືອນແລ້ວ (ປະທານ / ເລຂາ ທີ່ໄດ້ "now" ບໍ່ໄດ້ "in" ຊ້ຳ)
 * - ທຸກຄົນ: 1 ມື້ ແລະ 30 ນາທີ ກ່ອນເລີ່ມ (ຍັງບໍ່ໄດ້ເປີດ)
 * - ປະທານ + ເລຂາ: ຮອດເວລາແລ້ວຍັງບໍ່ໄດ້ເປີດ; ເກີນເວລານັດ 15 ນາທີ ແລ້ວຍັງບໍ່ໄດ້ປິດ
 * - ຮອດເວລາເລີ່ມ (ເປີດແລ້ວ ຫຼື ຍັງ): ຄົນທີ່ຍັງບໍ່ຖືກໝາຍວ່າເຂົ້າປະຊຸມ ໄດ້ແຈ້ງອີກຄັ້ງ (ຜູ້ໃຊ້ຂໍ 19/12/2026)
 */
const STEPS = [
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
const dueSteps = (meeting, now = (0, workCalendar_1.nowLao)()) => {
    const state = (0, meetingKit_1.stateOf)(meeting, now.toDate());
    return STEPS.filter((s) => {
        const due = (0, moment_1.default)(s.from === "start" ? (0, meetingKit_1.startOf)(meeting) : (0, meetingKit_1.endOf)(meeting)).add(s.after, "minutes");
        // ນັດທີ່ຫາກໍ່ສ້າງຫຼັງເວລາເຕືອນ ໄດ້ຄຳເຊີນແລ້ວ — ບໍ່ເຕືອນຊ້ຳ
        if (!s.states.includes(state) || now.isBefore(due) || now.diff(due, "minutes") >= s.late || !(0, moment_1.default)(meeting.createdAt).isBefore(due))
            return false;
        return s.who !== "unmarked" || !meeting.started_at || now.valueOf() - new Date(meeting.started_at).getTime() >= JUST_OPENED_MS;
    });
};
exports.dueSteps = dueSteps;
/** ຜູ້ທີ່ຂັ້ນນີ້ຕ້ອງແຈ້ງ: ບໍ່ລວມຄົນທີ່ໄດ້ແລ້ວ (sent) ຫຼື ໄດ້ຂັ້ນອື່ນໃນນາທີດຽວກັນ (notified) */
const recipientsOf = (step, people, hosts, sent, notified) => people.filter((p) => {
    const id = Number(p.employee_id);
    if (sent.has(id) || notified.has(id))
        return false;
    if (step.who === "hosts")
        return hosts.includes(id);
    if (step.who === "unmarked")
        return Number(p.required) === 1 && Number(p.attendance) === meeting_1.ATTEND_NONE;
    return true;
});
exports.recipientsOf = recipientsOf;
/** ຄົນທີ່ແຈ້ງວ່າບໍ່ມາ / ສົ່ງຄົນແທນ ບໍ່ເຕືອນ. ref ມີວັນທີ + ເວລາ — ປ່ຽນເວລານັດ = ເຕືອນໃໝ່ໄດ້, ກັນເຕືອນຊ້ຳ */
const remind = async () => {
    const now = (0, workCalendar_1.nowLao)();
    const meetings = await meeting_1.Meeting.findAll({
        where: { status: meeting_1.MEETING_ACTIVE, minutes_status: meeting_1.MINUTES_DRAFT, ended_at: null, meeting_date: { [sequelize_1.Op.between]: [now.format("YYYY-MM-DD"), now.clone().add(1, "day").format("YYYY-MM-DD")] } },
        include: [{ model: meeting_1.MeetingRoom, as: "room", attributes: ["name"] }],
    });
    for (const meeting of meetings) {
        const steps = (0, exports.dueSteps)(meeting, now);
        if (!steps.length)
            continue;
        const people = (await meeting_1.MeetingPerson.findAll({
            where: { meeting_id: meeting._uuid, rsvp: { [sequelize_1.Op.notIn]: [meeting_1.RSVP_NO, meeting_1.RSVP_SUBSTITUTE] } }, attributes: ["employee_id", "rsvp", "attendance", "required"], raw: true,
        }));
        const hosts = [Number(meeting.chair_id), Number(meeting.secretary_id)];
        const suffixOf = (key) => `:${key}:${meeting.meeting_date}T${meeting.start_time}`;
        const sentFor = async (key) => (await notification_1.default.findAll({ where: { ref: `meeting:${meeting._uuid}${suffixOf(key)}` }, attributes: ["employee_id"], raw: true })).map((n) => Number(n.employee_id));
        // ຫຼາຍຂັ້ນໃນນາທີດຽວກັນ (ຮອດເວລາເລີ່ມ: now + in) — ຄົນລະອັນດຽວ
        const notified = new Set();
        for (const step of steps) {
            const sent = new Set((await Promise.all([step.key, ...step.also].map(sentFor))).flat());
            const due = (0, exports.recipientsOf)(step, people, hosts, sent, notified);
            due.forEach((p) => notified.add(Number(p.employee_id)));
            const lines = [meeting.title, (0, meetingKit_1.whenText)(meeting, meeting.room?.name), step.hint, step.who === "hosts" ? null : meeting.link];
            const waiting = (p) => Number(p.rsvp) === meeting_1.RSVP_NONE;
            const suffix = suffixOf(step.key);
            await (0, meetingKit_1.notifyPeople)(meeting, due.filter((p) => !waiting(p)).map((p) => p.employee_id), null, step.title, lines, suffix);
            await (0, meetingKit_1.notifyPeople)(meeting, due.filter(waiting).map((p) => p.employee_id), null, step.title, [...lines, "ທ່ານຍັງບໍ່ໄດ້ຕອບຮັບ"], suffix);
        }
    }
};
/** ກວດທຸກນາທີ ທຸກບໍລິສັດທີ່ມີໂມດູນ HR — ເອີ້ນເທື່ອດຽວຕອນເປີດ server (App.ts) */
const scheduleMeetingReminders = () => {
    const tick = () => (0, tenantSchema_1.forEachCompany)(async () => {
        if (!(await (0, plans_1.companyUsesModule)((0, tenant_1.currentCompanyId)(), "hr")))
            return;
        await remind();
    }, "meeting reminders");
    const run = () => tick().catch((error) => console.error("❌ meeting reminders:", error));
    run();
    setInterval(run, 60 * 1000);
};
exports.scheduleMeetingReminders = scheduleMeetingReminders;
