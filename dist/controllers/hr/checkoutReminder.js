"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleCheckoutReminders = void 0;
const sequelize_1 = require("sequelize");
const plans_1 = require("../../utils/plans");
const attendance_1 = __importDefault(require("../../models/attendance"));
const employee_1 = __importDefault(require("../../models/employee"));
const notification_1 = __importDefault(require("../../models/notification"));
const notificationController_1 = require("./notificationController");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
const dayParts_1 = require("./dayParts");
const tenantSchema_1 = require("../../utils/tenantSchema");
const tenant_1 = require("../../utils/tenant");
/** ເປີດ server ຊ້າກວ່າເວລາເລີກວຽກເກີນນີ້ (ນາທີ) = ບໍ່ເຕືອນຍ້ອນຫຼັງ */
const LATE_LIMIT = 60;
/**
 * ຮອດເວລາເລີກວຽກຂອງແຕ່ລະຄົນ (ກະ / ສາຂາ / ບໍລິສັດ — ກະກາງຄືນ = ເຊົ້າມື້ຖັດໄປ) — ເຕືອນຄົນທີ່ສະແກນເຂົ້າແລ້ວ ແຕ່ຍັງບໍ່ໄດ້ສະແກນອອກ
 * ໃຫ້ກົດອອກວຽກ (ສຽງເວົ້າພາສາລາວ "ຢ່າລືມກົດອອກວຽກ" ຍິງ / ຊາຍ ຕາມເພດ — ເຄື່ອງທີ່ປິດສຽງເວົ້າໄດ້ສຽງທຳມະດາ).
 * ref "checkout:<ວັນທີເຮັດວຽກ>" ກັນເຕືອນຊ້ຳ
 */
const remindCheckout = async () => {
    const now = (0, workCalendar_1.nowLao)();
    const today = now.format("YYYY-MM-DD");
    const yesterday = now.clone().subtract(1, "day").format("YYYY-MM-DD");
    const open = await attendance_1.default.findAll({
        where: { work_date: { [sequelize_1.Op.in]: [yesterday, today] }, status: workCalendar_1.PRESENT, check_in: { [sequelize_1.Op.ne]: null }, check_out: null },
        attributes: ["employee_id", "work_date", "parts"],
        raw: true,
    });
    if (!open.length)
        return;
    const ids = [...new Set(open.map((a) => Number(a.employee_id)))];
    const [people, sched] = await Promise.all([
        employee_1.default.findAll({
            attributes: ["_uuid", "gender", "start_date", "end_date", "work_status", "branch_id", "shift_id"],
            // ຄົນທີ່ບໍ່ຕ້ອງສະແກນ ສະແກນເຂົ້າເອງໄດ້ ແຕ່ບໍ່ຕ້ອງເຕືອນໃຫ້ສະແກນອອກ
            where: { _uuid: { [sequelize_1.Op.in]: ids }, work_status: workCalendar_1.WORKING, attendance_mode: { [sequelize_1.Op.ne]: workCalendar_1.ATT_NO_SCAN } },
        }),
        (0, workSchedule_1.loadSchedule)(yesterday, today, ids),
    ]);
    const byId = new Map(people.map((e) => [e._uuid, e]));
    // ຮອດເວລາເລີກແລ້ວ ແລະ ບໍ່ເກີນ LATE_LIMIT ນາທີ — ມື້ຫຼາຍຊ່ວງ (ກະແບ່ງ / ກະເພີ່ມ) = ເວລາເລີກຂອງຊ່ວງທີ່ກຳລັງເຮັດ
    // (ເຊັ່ນ ກະເພີ່ມ 18:00–22:00 ບໍ່ເຕືອນຕອນ 17:00), ref ແຍກແຕ່ລະຊ່ວງ — ເຕືອນໄດ້ທຸກຊ່ວງ
    const due = open.flatMap((a) => {
        const emp = byId.get(Number(a.employee_id));
        const date = String(a.work_date);
        if (!emp || !(0, workCalendar_1.employedOn)(emp, date))
            return [];
        const part = (0, dayParts_1.partsOfRow)(a)?.find((p) => p.in && !p.out);
        const end = part ? part.e : (0, workCalendar_1.windowOf)((0, workSchedule_1.planOf)(sched, emp, date).rules).e;
        const past = ((0, workCalendar_1.minutesSince)(date, now.toDate()) ?? 0) - end;
        return past >= 0 && past <= LATE_LIMIT ? [{ employee_id: Number(a.employee_id), ref: part ? `checkout:${date}:${part.s}` : `checkout:${date}` }] : [];
    });
    if (!due.length)
        return;
    const sent = await notification_1.default.findAll({
        where: { ref: { [sequelize_1.Op.in]: [...new Set(due.map((a) => a.ref))] }, employee_id: { [sequelize_1.Op.in]: due.map((a) => a.employee_id) } },
        attributes: ["employee_id", "ref"],
        raw: true,
    });
    const already = new Set(sent.map((n) => `${n.employee_id}|${n.ref}`));
    await (0, notificationController_1.notify)(due
        .filter((a) => !already.has(`${a.employee_id}|${a.ref}`))
        .map((a) => {
        const e = byId.get(a.employee_id);
        return {
            employee_id: e._uuid,
            type: "attendance",
            ref: a.ref,
            title: "ຮອດເວລາເລີກວຽກແລ້ວ ⏰",
            body: "ຢ່າລືມກົດອອກວຽກເດີ ເພື່ອບັນທຶກການເຂົ້າ-ອອກວຽກ",
            push: true,
            // ສຽງຍິງສະເພາະ gender 2 — ຄືກັບແອັບ (ໜ້າໂປຣໄຟລ໌)
            voice: Number(e.gender) === 2 ? "checkout" : "checkout_male",
        };
    }));
};
/**
 * ກວດທຸກນາທີ ທຽບກັບເວລາເລີກວຽກຂອງແຕ່ລະຄົນ (HR ປ່ຽນເວລາ / ກະ = ໃຊ້ເວລາໃໝ່ທັນທີ) — ເອີ້ນເທື່ອດຽວຕອນເປີດ server (App.ts)
 */
const scheduleCheckoutReminders = () => {
    const tick = () => (0, tenantSchema_1.forEachCompany)(async () => {
        const companyId = (0, tenant_1.currentCompanyId)();
        // ບໍລິສັດທີ່ບໍ່ໄດ້ຊື້ໂມດູນ HR (ເຂົ້າ-ອອກວຽກ) ຫຼື ໝົດອາຍຸ = ບໍ່ເຕືອນ
        if (!(await (0, plans_1.companyUsesModule)(companyId, "hr")))
            return;
        await remindCheckout();
    }, "checkout reminders");
    const run = () => tick().catch((error) => console.error("❌ checkout reminders:", error));
    run();
    setInterval(run, 60 * 1000);
};
exports.scheduleCheckoutReminders = scheduleCheckoutReminders;
