"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleMeetingReminders = void 0;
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
 * ທຸກຄົນ: 1 ມື້ ແລະ 30 ນາທີ ກ່ອນເລີ່ມ (ຍັງບໍ່ໄດ້ເປີດ). ປະທານ + ເລຂາ (hosts): ຮອດເວລາແລ້ວຍັງບໍ່ໄດ້ເປີດ; ເກີນເວລານັດ 15 ນາທີ ແລ້ວຍັງບໍ່ໄດ້ປິດ
 */
const STEPS = [
    { key: "d1", from: "start", after: -24 * 60, late: 60, hosts: false, states: ["upcoming"], title: "ມື້ອື່ນມີປະຊຸມ 📅", hint: null },
    { key: "m30", from: "start", after: -30, late: 25, hosts: false, states: ["upcoming"], title: "ອີກ 30 ນາທີ ມີປະຊຸມ ⏰", hint: null },
    { key: "now", from: "start", after: 0, late: 25, hosts: true, states: ["due"], title: "ຮອດເວລາປະຊຸມແລ້ວ ▶️", hint: "ກົດ ເປີດປະຊຸມ ເມື່ອພ້ອມເລີ່ມ" },
    { key: "over", from: "end", after: 15, late: 60, hosts: true, states: ["live"], title: "ປະຊຸມເກີນເວລານັດແລ້ວ ⏳", hint: "ຖ້າຈົບແລ້ວ ຢ່າລືມກົດ ປິດປະຊຸມ" },
];
/** ຄົນທີ່ແຈ້ງວ່າບໍ່ມາ / ສົ່ງຄົນແທນ ບໍ່ເຕືອນ. ref ມີວັນທີ + ເວລາ — ປ່ຽນເວລານັດ = ເຕືອນໃໝ່ໄດ້, ກັນເຕືອນຊ້ຳ */
const remind = async () => {
    const now = (0, workCalendar_1.nowLao)();
    const meetings = await meeting_1.Meeting.findAll({
        where: { status: meeting_1.MEETING_ACTIVE, minutes_status: meeting_1.MINUTES_DRAFT, ended_at: null, meeting_date: { [sequelize_1.Op.between]: [now.format("YYYY-MM-DD"), now.clone().add(1, "day").format("YYYY-MM-DD")] } },
        include: [{ model: meeting_1.MeetingRoom, as: "room", attributes: ["name"] }],
    });
    for (const meeting of meetings) {
        const state = (0, meetingKit_1.stateOf)(meeting);
        const step = STEPS.find((s) => {
            const due = (0, moment_1.default)(s.from === "start" ? (0, meetingKit_1.startOf)(meeting) : (0, meetingKit_1.endOf)(meeting)).add(s.after, "minutes");
            // ນັດທີ່ຫາກໍ່ສ້າງຫຼັງເວລາເຕືອນ ໄດ້ຄຳເຊີນແລ້ວ — ບໍ່ເຕືອນຊ້ຳ
            return s.states.includes(state) && now.isSameOrAfter(due) && now.diff(due, "minutes") < s.late && (0, moment_1.default)(meeting.createdAt).isBefore(due);
        });
        if (!step)
            continue;
        const suffix = `:${step.key}:${meeting.meeting_date}T${meeting.start_time}`;
        const people = await meeting_1.MeetingPerson.findAll({ where: { meeting_id: meeting._uuid, rsvp: { [sequelize_1.Op.notIn]: [meeting_1.RSVP_NO, meeting_1.RSVP_SUBSTITUTE] } }, attributes: ["employee_id", "rsvp"], raw: true });
        const sent = new Set((await notification_1.default.findAll({ where: { ref: `meeting:${meeting._uuid}${suffix}` }, attributes: ["employee_id"], raw: true })).map((n) => Number(n.employee_id)));
        const hosts = [Number(meeting.chair_id), Number(meeting.secretary_id)];
        const due = people.filter((p) => !sent.has(Number(p.employee_id)) && (!step.hosts || hosts.includes(Number(p.employee_id))));
        const lines = [meeting.title, (0, meetingKit_1.whenText)(meeting, meeting.room?.name), step.hint ?? meeting.link ?? null];
        const waiting = (p) => Number(p.rsvp) === meeting_1.RSVP_NONE;
        await (0, meetingKit_1.notifyPeople)(meeting, due.filter((p) => !waiting(p)).map((p) => p.employee_id), null, step.title, lines, suffix);
        await (0, meetingKit_1.notifyPeople)(meeting, due.filter(waiting).map((p) => p.employee_id), null, step.title, [...lines, "ທ່ານຍັງບໍ່ໄດ້ຕອບຮັບ"], suffix);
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
