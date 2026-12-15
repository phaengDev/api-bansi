"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicZone = exports.scanZonesOf = exports.branchZone = exports.headOfficeZone = exports.monthStatsOf = exports.workdaysFor = exports.usualScheduleOf = exports.planOf = exports.baseRulesOf = exports.branchOn = exports.loadSchedule = exports.shiftRulesOf = exports.branchRulesOf = exports.shiftRefOf = exports.hrFeatures = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const branch_1 = __importDefault(require("../../models/branch"));
const shift_1 = __importDefault(require("../../models/shift"));
const shiftRoster_1 = __importDefault(require("../../models/shiftRoster"));
const accountSettingController_1 = require("../bansi/accountSettingController");
const movementTimeline_1 = require("./movementTimeline");
const workCalendar_1 = require("./workCalendar");
/** ບໍລິສັດເປີດໃຊ້ສາຂາ / ກະ ບໍ່ */
const hrFeatures = async (t) => {
    const setting = await (0, accountSettingController_1.accountSetting)(t);
    return { useBranches: Number(setting.use_branches) === 1, useShifts: Number(setting.use_shifts) === 1 };
};
exports.hrFeatures = hrFeatures;
const shiftRefOf = (row) => ({
    _uuid: row._uuid,
    code: row.code,
    name: row.name,
    color: row.color,
    work_start: row.work_start,
    work_end: row.work_end,
    overnight: row.work_end <= row.work_start,
    allowance: Math.round(Number(row.allowance) || 0),
});
exports.shiftRefOf = shiftRefOf;
/** ເວລາຂອງສາຂາ — ຕັ້ງເວລາເອງ (ເຂົ້າ+ອອກ) = ໃຊ້ຂອງສາຂາທັງໝົດ (ພັກທ່ຽງຂອງສາຂາ); ວັນພັກ null = ຂອງບໍລິສັດ */
const branchRulesOf = (branch, base) => {
    const daysOff = branch.days_off === null || branch.days_off === undefined ? base.daysOff : (0, workCalendar_1.parseDaysOff)(branch.days_off);
    if (branch.work_start && branch.work_end)
        return (0, workCalendar_1.buildRules)(branch.work_start, branch.work_end, branch.break_start, branch.break_end, daysOff);
    return { ...base, daysOff };
};
exports.branchRulesOf = branchRulesOf;
/** ເວລາຂອງກະ — ວັນພັກ null = ຕາມສາຂາ / ບໍລິສັດຂອງຄົນນັ້ນ */
const shiftRulesOf = (shift, fallbackDaysOff) => (0, workCalendar_1.buildRules)(shift.work_start, shift.work_end, shift.break_start, shift.break_end, shift.days_off === null || shift.days_off === undefined ? fallbackDaysOff : (0, workCalendar_1.parseDaysOff)(shift.days_off));
exports.shiftRulesOf = shiftRulesOf;
/**
 * ໂຫຼດທຸກຢ່າງທີ່ຕ້ອງໃຊ້ຄິດເວລາເຮັດວຽກໃນຊ່ວງ start–end — employeeIds = ຕາຕະລາງກະສະເພາະຄົນເຫຼົ່ານີ້ (null = ທຸກຄົນ)
 */
const loadSchedule = async (start, end, employeeIds = null, t) => {
    // ຕັ້ງຄ່າ (ຈຳໄວ້ ເມື່ອບໍ່ມີ transaction) ກ່ອນ — ແລ້ວວັນພັກ / ສາຂາ / ກະ / ຕາຕະລາງກະ ອ່ານພ້ອມກັນ
    const [company, features] = await Promise.all([(0, workCalendar_1.findCompany)(t), (0, exports.hrFeatures)(t)]);
    const base = (0, workCalendar_1.workRulesOf)(company);
    const [holidays, branches, shifts, roster, branchMoves] = await Promise.all([
        (0, workCalendar_1.holidaysBetween)(start, end, t),
        features.useBranches
            ? branch_1.default.findAll({ attributes: ["_uuid", "work_start", "work_end", "break_start", "break_end", "days_off"], transaction: t })
            : Promise.resolve([]),
        features.useShifts ? shift_1.default.findAll({ transaction: t }) : Promise.resolve([]),
        features.useShifts && (employeeIds === null || employeeIds.length)
            ? shiftRoster_1.default.findAll({
                where: { work_date: { [sequelize_1.Op.between]: [start, end] }, ...(employeeIds ? { employee_id: { [sequelize_1.Op.in]: employeeIds } } : {}) },
                attributes: ["employee_id", "work_date", "shift_id"],
                raw: true,
                transaction: t,
            })
            : Promise.resolve([]),
        features.useBranches ? (0, movementTimeline_1.loadTimeline)(employeeIds, "branch", t) : Promise.resolve(new Map()),
    ]);
    const rosterMap = new Map();
    for (const r of roster) {
        const id = Number(r.employee_id);
        if (!rosterMap.has(id))
            rosterMap.set(id, new Map());
        rosterMap.get(id).set(String(r.work_date), r.shift_id === null ? null : Number(r.shift_id));
    }
    return {
        ...features,
        company,
        base,
        branchRules: new Map(branches.map((b) => [b._uuid, (0, exports.branchRulesOf)(b, base)])),
        shifts: new Map(shifts.map((s) => [s._uuid, s])),
        roster: rosterMap,
        holidays,
        branchMoves,
    };
};
exports.loadSchedule = loadSchedule;
/** ສາຂາຂອງຄົນໃນວັນທີ date (ການຍ້າຍທີ່ອະນຸມັດແລ້ວ) — ບໍ່ສົ່ງວັນທີ = ສາຂາປັດຈຸບັນ */
const branchOn = (sched, emp, date) => {
    if (!sched.useBranches)
        return null;
    const id = date ? (0, movementTimeline_1.valueAt)(emp, sched.branchMoves.get(Number(emp._uuid)), "branch", date) : emp.branch_id;
    return id ? Number(id) : null;
};
exports.branchOn = branchOn;
/** ເວລາປົກກະຕິຂອງຄົນ (ສາຂາ ຫຼື ບໍລິສັດ) — ບໍ່ນັບກະ */
const baseRulesOf = (sched, emp, date) => {
    const branchId = (0, exports.branchOn)(sched, emp, date);
    return (branchId && sched.branchRules.get(branchId)) || sched.base;
};
exports.baseRulesOf = baseRulesOf;
const planOf = (sched, emp, date) => {
    const holiday = sched.holidays.get(date) ?? null;
    const base = (0, exports.baseRulesOf)(sched, emp, date);
    const branch_id = (0, exports.branchOn)(sched, emp, date);
    const weekday = (0, moment_1.default)(date, "YYYY-MM-DD").day();
    if (sched.useShifts) {
        const day = sched.roster.get(Number(emp._uuid));
        if (day?.has(date)) {
            const shift = sched.shifts.get(day.get(date));
            if (!shift)
                return { date, workday: false, holiday, rules: base, shift: null, branch_id, rostered: true };
            return { date, workday: !holiday, holiday, rules: (0, exports.shiftRulesOf)(shift, base.daysOff), shift: (0, exports.shiftRefOf)(shift), branch_id, rostered: true };
        }
        const fixed = emp.shift_id ? sched.shifts.get(Number(emp.shift_id)) : undefined;
        if (fixed) {
            const rules = (0, exports.shiftRulesOf)(fixed, base.daysOff);
            return { date, workday: !holiday && !rules.daysOff.includes(weekday), holiday, rules, shift: (0, exports.shiftRefOf)(fixed), branch_id, rostered: false };
        }
    }
    return { date, workday: !holiday && !base.daysOff.includes(weekday), holiday, rules: base, shift: null, branch_id, rostered: false };
};
exports.planOf = planOf;
/**
 * ເວລາ ແລະ ວັນພັກປະຈຳອາທິດຕາມປົກກະຕິຂອງຄົນ (ບໍ່ນັບຕາຕະລາງກະ ແລະ ວັນພັກລັດຖະການ): ກະປະຈຳ (ບໍລິສັດເປີດກະ) ຫຼື ສາຂາ / ບໍລິສັດ.
 * weeklyOff = ກະພັກໝູນ — ພັກ N ມື້/ອາທິດ ຕາມຕາຕະລາງກະ (rules.daysOff ວ່າງ)
 */
const usualScheduleOf = (sched, emp, date) => {
    const base = (0, exports.baseRulesOf)(sched, emp, date);
    const fixed = sched.useShifts && emp.shift_id ? sched.shifts.get(Number(emp.shift_id)) : undefined;
    return {
        rules: fixed ? (0, exports.shiftRulesOf)(fixed, base.daysOff) : base,
        shift: fixed ? (0, exports.shiftRefOf)(fixed) : null,
        weeklyOff: fixed?.weekly_off ? Number(fixed.weekly_off) : null,
    };
};
exports.usualScheduleOf = usualScheduleOf;
/** ມື້ເຮັດວຽກຂອງຄົນໃນລາຍການວັນທີ */
const workdaysFor = (sched, emp, dates) => dates.filter((d) => (0, exports.planOf)(sched, emp, d).workday);
exports.workdaysFor = workdaysFor;
/** ສະຖິຕິການເຂົ້າວຽກຂອງເດືອນ + ສະຖານະ ແລະ ເວລາຂອງແຕ່ລະມື້ (ລຽງຕາມ dates) */
const monthStatsOf = (emp, rows, dates, sched, today, grace) => {
    const stats = {
        workdays: 0, employed_days: 0, present_days: 0, late_days: 0, late_minutes: 0, early_minutes: 0,
        leave_days: 0, unpaid_days: 0, absent_days: 0, exempt_days: 0, offday_work_days: 0, pending_days: 0,
        shift_days: 0, shift_allowance: 0, minutes_per_day: sched.base.minutesPerDay,
    };
    let workMinutes = 0;
    const noScan = (0, workCalendar_1.noScanOf)(emp);
    const plans = dates.map((date) => (0, exports.planOf)(sched, emp, date));
    const states = plans.map((plan) => {
        const { date, workday } = plan;
        const employed = (0, workCalendar_1.employedOn)(emp, date);
        if (workday) {
            stats.workdays++;
            workMinutes += plan.rules.minutesPerDay;
        }
        if (workday && employed)
            stats.employed_days++;
        const row = rows.get(date);
        const state = (0, workCalendar_1.dayStateOf)(date, workday, employed, row, today, grace, noScan);
        if (!employed)
            return state;
        if (workday && (0, workCalendar_1.halfOf)(row)) {
            // ລາເຄິ່ງມື້: ເຄິ່ງທີ່ລາ 0.5 (ໄດ້ / ບໍ່ໄດ້ເງິນ) + ອີກເຄິ່ງ 0.5 ຕາມສະຖານະ (ມາວຽກ / ຂາດ / ຍັງບໍ່ຮອດ)
            if (Number(row.half_leave_status) === workCalendar_1.UNPAID_LEAVE)
                stats.unpaid_days += 0.5;
            else
                stats.leave_days += 0.5;
            if (state === "present" || state === "late")
                stats.present_days += 0.5;
            else if (state === "absent")
                stats.absent_days += 0.5;
            else if (state === "exempt")
                stats.exempt_days += 0.5;
            else
                stats.pending_days += 0.5;
            if (state === "late")
                stats.late_days++;
        }
        else {
            if (state === "present" || state === "late")
                stats.present_days++;
            if (state === "late")
                stats.late_days++;
            if (state === "absent")
                stats.absent_days++;
            if (state === "exempt")
                stats.exempt_days++;
            if (state === "offwork")
                stats.offday_work_days++;
            if (state === "pending" || state === "future")
                stats.pending_days++;
            if (workday && state === "leave")
                stats.leave_days++;
            if (workday && state === "unpaid")
                stats.unpaid_days++;
        }
        if (workday && row && Number(row.status) === workCalendar_1.PRESENT) {
            // ບໍ່ຕ້ອງສະແກນ = ສະແກນຊ້າ / ອອກກ່ອນ ບໍ່ນັບ
            const late = noScan ? 0 : Number(row.late_minutes) || 0;
            const early = noScan ? 0 : Number(row.early_minutes) || 0;
            if (late > grace)
                stats.late_minutes += late;
            if (early > grace)
                stats.early_minutes += early;
            if (plan.shift && plan.shift.allowance > 0) {
                stats.shift_days++;
                stats.shift_allowance += plan.shift.allowance;
            }
        }
        return state;
    });
    if (stats.workdays > 0)
        stats.minutes_per_day = Math.max(1, Math.round(workMinutes / stats.workdays));
    return { stats, states, plans };
};
exports.monthStatsOf = monthStatsOf;
const decimal = (value) => (value === null || value === undefined ? null : Number(value));
const headOfficeZone = (company) => ({
    branch_id: null,
    name: company.name_la,
    latitude: decimal(company.latitude),
    longitude: decimal(company.longitude),
    scan_radius: Number(company.scan_radius) || 0,
    require_qr: Number(company.scan_require_qr) === 1,
    token: company.scan_token,
});
exports.headOfficeZone = headOfficeZone;
const branchZone = (branch) => ({
    branch_id: branch._uuid,
    name: branch.name,
    latitude: decimal(branch.latitude),
    longitude: decimal(branch.longitude),
    scan_radius: Number(branch.scan_radius) || 0,
    require_qr: Number(branch.scan_require_qr) === 1,
    token: branch.scan_token,
});
exports.branchZone = branchZone;
/**
 * ຈຸດສະແກນຂອງພະນັກງານ: own = ສາຂາຂອງຕົນ (null = ສາຂາຖືກປິດ), allowed = ບ່ອນທີ່ສະແກນໄດ້
 * (ສາຂາຂອງຕົນ, ຫຼື ທຸກແຫ່ງເມື່ອ scan_any_branch = 1), all = ທຸກແຫ່ງທີ່ເປີດຢູ່ (ໃຊ້ບອກວ່າ QR ເປັນຂອງສາຂາໃດ).
 * ບໍລິສັດບໍ່ໄດ້ເປີດສາຂາ = ສຳນັກງານໃຫຍ່ແຫ່ງດຽວ ຄືເກົ່າ
 */
const scanZonesOf = async (emp, company, useBranches) => {
    const head = (0, exports.headOfficeZone)(company);
    if (!useBranches)
        return { own: head, allowed: [head], all: [head] };
    const branches = await branch_1.default.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]] });
    const all = [head, ...branches.map(exports.branchZone)];
    const own = emp.branch_id ? all.find((z) => z.branch_id === Number(emp.branch_id)) ?? null : head;
    const allowed = Number(emp.scan_any_branch) === 1 ? all : own ? [own] : [];
    return { own, allowed, all };
};
exports.scanZonesOf = scanZonesOf;
/** ຈຸດສະແກນແບບບໍ່ມີລະຫັດ QR (ສົ່ງໃຫ້ app) */
const publicZone = ({ token: _token, ...zone }) => zone;
exports.publicZone = publicZone;
