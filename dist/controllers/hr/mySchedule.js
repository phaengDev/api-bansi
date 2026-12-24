"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.notifyRosterChange = exports.rosterPlans = exports.getMySchedule = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const employee_1 = __importDefault(require("../../models/employee"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const attendanceController_1 = require("./attendanceController");
const dayParts_1 = require("./dayParts");
const notificationController_1 = require("./notificationController");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
/**
 * ຕາຕະລາງວຽກຂອງພະນັກງານ (app → ໜ້າ "ຕາຕະລາງວຽກ"):
 * - GET /attendance/me/schedule?month=YYYY-MM — ແຜນຂອງແຕ່ລະມື້ (ເດືອນໜ້າກໍ່ໄດ້): ມື້ເຮັດວຽກ + ກະ + ເວລາ, ມື້ພັກ, ວັນພັກບໍລິສັດ, ລາພັກ
 * - rosterPlans / notifyRosterChange — HR ບັນທຶກຕາຕະລາງກະ → ແຈ້ງສະເພາະຄົນທີ່ແຜນ (ມື້ນີ້ເປັນຕົ້ນໄປ) ປ່ຽນແທ້
 * ແຜນຂອງມື້ມາຈາກ workSchedule.planOf ບ່ອນດຽວ (ຕາຕະລາງກະ → ກະປະຈຳ → ສາຂາ → ບໍລິສັດ)
 */
const DAY = "YYYY-MM-DD";
/** ຊອກວັນພັກຕໍ່ໄປ ລ່ວງໜ້າບໍ່ເກີນ */
const LOOK_AHEAD_DAYS = 45;
const daysFrom = (start, count) => Array.from({ length: count }, (_, i) => (0, moment_1.default)(start, DAY).add(i, "days").format(DAY));
const getMySchedule = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const emp = self.employee;
        const id = Number(emp._uuid);
        const month = String(req.query.month ?? "");
        const period = workCalendar_1.PERIOD.test(month) ? month : (0, workCalendar_1.currentPeriod)();
        const { start, end, dates } = (0, workCalendar_1.monthOf)(period);
        const today = (0, workCalendar_1.todayLao)();
        const ahead = daysFrom(today, LOOK_AHEAD_DAYS + 1);
        const [sched, soon, rowsById, todayRows] = await Promise.all([
            (0, workSchedule_1.loadSchedule)(start, end, [id]),
            (0, workSchedule_1.loadSchedule)(today, ahead[LOOK_AHEAD_DAYS], [id]),
            (0, workCalendar_1.attendanceByEmployee)([id], start, end),
            (0, workCalendar_1.attendanceByEmployee)([id], today, today),
        ]);
        const usual = (0, workSchedule_1.usualScheduleOf)(soon, emp, today);
        const dayOf = (from, date, row) => {
            const plan = (0, workSchedule_1.planOf)(from, emp, date);
            const half = plan.workday ? (0, workCalendar_1.halfOf)(row) : null;
            const onLeave = plan.workday && !half && [workCalendar_1.PAID_LEAVE, workCalendar_1.UNPAID_LEAVE].includes(Number(row?.status));
            const kind = !(0, workCalendar_1.employedOn)(emp, date) ? "none" : onLeave ? "leave" : plan.holiday ? "holiday" : plan.workday ? "work" : "off";
            const blocks = (0, workSchedule_1.blocksOf)(plan);
            return {
                date,
                kind,
                holiday: plan.holiday,
                shift: plan.workday ? plan.shift : null,
                work_start: plan.rules.start,
                work_end: plan.rules.end,
                break_start: plan.rules.breakStart,
                break_end: plan.rules.breakEnd,
                overnight: plan.rules.overnight,
                /** ມາຈາກຕາຕະລາງກະທີ່ HR ຈັດ (ບໍ່ແມ່ນກະປະຈຳ / ເວລາປົກກະຕິ) */
                rostered: plan.rostered,
                extra: plan.extra,
                blocks: kind === "work" && !half && blocks.length > 1 ? blocks.map(dayParts_1.blockRef) : null,
                half: half ? (0, workCalendar_1.halfRefOf)(plan.rules, row) : null,
            };
        };
        const days = dates.map((date) => dayOf(sched, date, rowsById.get(id)?.get(date)));
        const count = (kind) => days.filter((d) => d.kind === kind).length;
        const next = ahead.slice(1).filter((date) => (0, workCalendar_1.employedOn)(emp, date)).map((date) => (0, workSchedule_1.planOf)(soon, emp, date)).find((plan) => !plan.workday) ?? null;
        // ພັກໝູນ: ມື້ພັກມາຈາກຕາຕະລາງຢ່າງດຽວ — ຍັງບໍ່ມີໃນຊ່ວງທີ່ເຫຼືອ (ແຕ່ວັນຈັນຂອງອາທິດນີ້) = HR ຍັງບໍ່ທັນຈັດ
        const monday = (0, moment_1.default)(today, DAY).isoWeekday(1).format(DAY);
        const planned = days.some((d) => d.date >= monday && d.rostered);
        res.status(200).json({
            period,
            today,
            /** ແຜນຂອງມື້ນີ້ — ມີສະເໝີ ເຖິງກຳລັງເບິ່ງເດືອນອື່ນ */
            today_plan: dayOf(soon, today, todayRows.get(id)?.get(today)),
            schedule: {
                work_start: usual.rules.start,
                work_end: usual.rules.end,
                break_start: usual.rules.breakStart,
                break_end: usual.rules.breakEnd,
                days_off: usual.rules.daysOff,
                weekly_off: usual.weeklyOff,
                shift: usual.shift,
                uses_shifts: soon.useShifts,
            },
            days,
            summary: { work: count("work"), off: count("off"), holiday: count("holiday"), leave: count("leave") },
            next_off: next && { date: next.date, holiday: next.holiday },
            roster_pending: !!usual.weeklyOff && end >= today && !planned,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my schedule");
    }
};
exports.getMySchedule = getMySchedule;
// ================= ແຈ້ງເຕືອນເມື່ອຕາຕະລາງກະປ່ຽນ
/** ລາຍລະອຽດແຕ່ລະມື້ໃນແຈ້ງເຕືອນ ບໍ່ເກີນນີ້ — ຫຼາຍກວ່ານີ້ = ຊ່ວງວັນທີ + ລາຍການມື້ພັກ */
const MAX_LINES = 5;
const MAX_OFF_DATES = 14;
const WEEKDAYS = ["ອາທິດ", "ຈັນ", "ອັງຄານ", "ພຸດ", "ພະຫັດ", "ສຸກ", "ເສົາ"];
/** ແຜນປັດຈຸບັນຂອງຄົນເຫຼົ່ານີ້ ແຕ່ມື້ທຳອິດຫາມື້ສຸດທ້າຍຂອງລາຍການ (ມື້ນີ້ເປັນຕົ້ນໄປ) — null = ບໍ່ມີມື້ຂ້າງໜ້າ. ເອີ້ນກ່ອນ ແລະ ຫຼັງບັນທຶກ */
const rosterPlans = async (list) => {
    const today = (0, workCalendar_1.todayLao)();
    const dates = list.map((x) => x.work_date).filter((date) => date >= today).sort();
    if (!dates.length)
        return null;
    const from = dates[0];
    const to = dates[dates.length - 1];
    const ids = [...new Set(list.filter((x) => x.work_date >= today).map((x) => x.employee_id))];
    const [staff, sched] = await Promise.all([
        employee_1.default.findAll({
            where: { _uuid: { [sequelize_1.Op.in]: ids }, work_status: workCalendar_1.WORKING },
            attributes: ["_uuid", "branch_id", "shift_id", "start_date", "end_date", "work_status"],
        }),
        (0, workSchedule_1.loadSchedule)(from, to, ids),
    ]);
    const range = daysFrom(from, (0, moment_1.default)(to, DAY).diff((0, moment_1.default)(from, DAY), "days") + 1);
    return {
        from,
        to,
        people: new Map(staff.map((row) => {
            const emp = row;
            return [Number(row._uuid), { emp, plans: new Map(range.filter((date) => (0, workCalendar_1.employedOn)(emp, date)).map((date) => [date, (0, workSchedule_1.planOf)(sched, emp, date)])) }];
        })),
    };
};
exports.rosterPlans = rosterPlans;
/** ສິ່ງທີ່ພະນັກງານເຫັນຂອງມື້ — ຄືເກົ່າ = ບໍ່ຕ້ອງແຈ້ງ (ເຊັ່ນ HR ໃສ່ກະດຽວກັບກະປະຈຳ) */
const planKey = (plan) => !plan ? "" : !plan.workday ? "off" : [plan.shift?._uuid ?? "", plan.rules.start, plan.rules.end, plan.extra?._uuid ?? ""].join("|");
const planText = (plan) => {
    if (!plan.workday)
        return plan.holiday ? `ວັນພັກ (${plan.holiday})` : "ມື້ພັກ";
    const main = [plan.shift?.name, `${plan.rules.start}–${plan.rules.end}`].filter(Boolean).join(" ");
    return plan.extra ? `${main} + ກະເພີ່ມ ${plan.extra.name} ${plan.extra.work_start}–${plan.extra.work_end}` : main;
};
const shortDay = (date) => (0, moment_1.default)(date, DAY).format("DD/MM");
/** ແຈ້ງຄົນທີ່ຕາຕະລາງປ່ຽນ (ປຽບແຜນກ່ອນ / ຫຼັງບັນທຶກ) — ຄືນຈຳນວນຄົນທີ່ແຈ້ງ. ref "roster:<ມື້ທຳອິດທີ່ປ່ຽນ>" */
const notifyRosterChange = async (before, after, actor) => {
    if (!before || !after)
        return 0;
    const items = [...after.people].flatMap(([id, { plans }]) => {
        const old = before.people.get(id)?.plans;
        const changed = [...plans.values()].filter((plan) => planKey(plan) !== planKey(old?.get(plan.date)));
        if (!changed.length)
            return [];
        const first = changed[0].date;
        const last = changed[changed.length - 1].date;
        let body;
        if (changed.length <= MAX_LINES) {
            body = changed.map((plan) => `ວັນ${WEEKDAYS[(0, moment_1.default)(plan.date, DAY).day()]} ${shortDay(plan.date)}: ${planText(plan)}`).join("\n");
        }
        else {
            const off = [...plans.values()].filter((plan) => plan.date >= first && plan.date <= last && !plan.workday).map((plan) => shortDay(plan.date));
            const more = off.length - MAX_OFF_DATES;
            body = [
                `${shortDay(first)} – ${shortDay(last)}: ປ່ຽນ ${changed.length} ມື້`,
                off.length ? `ມື້ພັກ: ${off.slice(0, MAX_OFF_DATES).join(", ")}${more > 0 ? ` ແລະ ອີກ ${more} ມື້` : ""}` : "ບໍ່ມີມື້ພັກໃນຊ່ວງນີ້",
            ].join("\n");
        }
        return [{
                employee_id: id, type: "roster", title: "ຕາຕະລາງວຽກຂອງທ່ານປ່ຽນແລ້ວ 🗓️", body, ref: `roster:${first}`, createdbyid: actor, push: true,
            }];
    });
    await (0, notificationController_1.notify)(items);
    return items.length;
};
exports.notifyRosterChange = notifyRosterChange;
