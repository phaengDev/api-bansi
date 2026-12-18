"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.attendanceByEmployee = exports.dayStateOf = exports.noScanOf = exports.ATT_MODES = exports.ATT_NO_DEDUCT = exports.ATT_NO_SCAN = exports.ATT_NORMAL = exports.employedOn = exports.isWorkday = exports.holidaysBetween = exports.monthOf = exports.distanceMeters = exports.outIsNextDay = exports.atWorkDay = exports.lateEarlyOf = exports.minutesSince = exports.atLao = exports.clockOf = exports.currentPeriod = exports.todayLao = exports.nowLao = exports.workRulesOf = exports.buildRules = exports.workMinutesBetween = exports.halfRefOf = exports.clockText = exports.dutyWindowOf = exports.windowOf = exports.parseDaysOff = exports.findCompany = exports.minutesOf = exports.HHMM = exports.PERIOD = exports.RESIGNED = exports.WORKING = exports.halfText = exports.halfOf = exports.HALF_LEAVES = exports.AFTERNOON_OFF = exports.MORNING_OFF = exports.BY_HR = exports.BY_SCAN = exports.ATTENDANCE_STATUSES = exports.UNPAID_LEAVE = exports.PAID_LEAVE = exports.PRESENT = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const company_1 = __importDefault(require("../../models/company"));
const holiday_1 = __importDefault(require("../../models/holiday"));
const attendance_1 = __importDefault(require("../../models/attendance"));
const journalHelpers_1 = require("../bansi/journalHelpers");
const tenant_1 = require("../../utils/tenant");
const settings_1 = require("../../queries/settings");
/**
 * ກົດຂອງວັນເຮັດວຽກ ທີ່ການເຂົ້າ-ອອກວຽກ (attendanceController) ແລະ ເງິນເດືອນ (payrollController) ໃຊ້ຮ່ວມກັນ:
 * ເວລາເຂົ້າ-ອອກ + ວັນພັກປະຈຳອາທິດ ຈາກຂໍ້ມູນບໍລິສັດ, ວັນພັກລັດຖະການ (tbl_holiday), ໄລຍະການເຮັດວຽກຂອງພະນັກງານ
 * ແລະ ສະຖານະຂອງແຕ່ລະມື້. ເວລາທັງໝົດຄິດເປັນເວລາລາວ (+07:00).
 * ເວລາຂອງແຕ່ລະຄົນແຕ່ລະມື້ (ສາຂາ / ກະ / ຕາຕະລາງກະ) ແລະ ສະຖິຕິຂອງເດືອນ ຢູ່ workSchedule.ts
 */
/** status ຂອງ tbl_attendance */
exports.PRESENT = 1;
exports.PAID_LEAVE = 2;
exports.UNPAID_LEAVE = 3;
exports.ATTENDANCE_STATUSES = [exports.PRESENT, exports.PAID_LEAVE, exports.UNPAID_LEAVE];
/** source ຂອງ tbl_attendance */
exports.BY_SCAN = 1;
exports.BY_HR = 2;
/**
 * ລາເຄິ່ງມື້ (tbl_attendance.half_leave / tbl_leave_request.half_day): 1 ລາເຄິ່ງເຊົ້າ (ມາວຽກຕອນບ່າຍ), 2 ລາເຄິ່ງບ່າຍ (ມາວຽກຕອນເຊົ້າ);
 * null / 0 = ທັງມື້. ອີກເຄິ່ງຕ້ອງມາວຽກ ແລະ ສະແກນ — ບໍ່ສະແກນ = ຂາດວຽກເຄິ່ງມື້
 */
exports.MORNING_OFF = 1;
exports.AFTERNOON_OFF = 2;
exports.HALF_LEAVES = [exports.MORNING_OFF, exports.AFTERNOON_OFF];
/** ເຄິ່ງມື້ຂອງແຖວ (1 | 2) ຫຼື 0 = ບໍ່ແມ່ນລາເຄິ່ງມື້ */
const halfOf = (row) => {
    const half = Number(row?.half_leave) || 0;
    return exports.HALF_LEAVES.includes(half) ? half : 0;
};
exports.halfOf = halfOf;
/** ຊື່ເຄິ່ງມື້ (ແຈ້ງເຕືອນ / ຂໍ້ຄວາມ) */
const halfText = (half) => (half === exports.MORNING_OFF ? "ລາເຄິ່ງເຊົ້າ" : half === exports.AFTERNOON_OFF ? "ລາເຄິ່ງບ່າຍ" : "");
exports.halfText = halfText;
/** work_status ຂອງພະນັກງານ */
exports.WORKING = 1;
exports.RESIGNED = 2;
/** ເດືອນ "YYYY-MM" */
exports.PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
exports.HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (hhmm) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
};
exports.minutesOf = minutesOf;
/** ຂໍ້ມູນບໍລິສັດ (ອ່ານຢ່າງດຽວ) — ໃນ transaction ອ່ານສົດ, ນອກນັ້ນ queries/settings */
const findCompany = (t) => (t ? company_1.default.findOne({ where: (0, tenant_1.ownCompanyWhere)(), order: [["_uuid", "ASC"]], transaction: t }) : (0, settings_1.companyRow)());
exports.findCompany = findCompany;
/** ວັນພັກປະຈຳອາທິດ "6,0" → [6, 0] (0 ອາທິດ … 6 ເສົາ) */
const parseDaysOff = (value) => String(value ?? "").split(",").filter((d) => d !== "").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
exports.parseDaysOff = parseDaysOff;
/**
 * ຊ່ວງເວລາເປັນນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ: s ເລີ່ມ, e ເລີກ (ຂ້າມທ່ຽງຄືນ = +1440), bs / be ພັກ (null = ບໍ່ມີ) —
 * ເວລາພັກກ່ອນເວລາເລີ່ມ = ຫຼັງທ່ຽງຄືນ (ກະກາງຄືນ)
 */
const windowOf = (rules) => {
    const s = (0, exports.minutesOf)(rules.start);
    let e = (0, exports.minutesOf)(rules.end);
    if (e <= s)
        e += 1440;
    let bs = null;
    let be = null;
    if (rules.breakStart && rules.breakEnd) {
        bs = (0, exports.minutesOf)(rules.breakStart);
        if (bs < s)
            bs += 1440;
        be = (0, exports.minutesOf)(rules.breakEnd);
        if (be < bs)
            be += 1440;
    }
    return { s, e, bs, be };
};
exports.windowOf = windowOf;
/**
 * ຊ່ວງທີ່ຕ້ອງເຮັດວຽກ (ນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ) — ທັງມື້ = ເລີ່ມ–ເລີກ. ລາເຄິ່ງມື້ແບ່ງທີ່ເວລາພັກ (ບໍລິສັດ / ສາຂາ / ກະ):
 * ລາເຄິ່ງເຊົ້າ = ເລີກພັກ–ເລີກວຽກ, ລາເຄິ່ງບ່າຍ = ເລີ່ມວຽກ–ເລີ່ມພັກ; ບໍ່ມີເວລາພັກ = ແບ່ງເຄິ່ງກາງ
 */
const dutyWindowOf = (rules, half) => {
    const { s, e, bs, be } = (0, exports.windowOf)(rules);
    if (half !== exports.MORNING_OFF && half !== exports.AFTERNOON_OFF)
        return { s, e };
    const mid = Math.round((s + e) / 2);
    const hasBreak = bs !== null && be !== null && s < bs && be < e;
    return half === exports.MORNING_OFF ? { s: hasBreak ? be : mid, e } : { s, e: hasBreak ? bs : mid };
};
exports.dutyWindowOf = dutyWindowOf;
/** ນາທີນັບແຕ່ 00:00 → "HH:mm" (ຫຼັງທ່ຽງຄືນ = ເວລາຂອງມື້ຖັດໄປ) */
const clockText = (minutes) => {
    const m = ((minutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
exports.clockText = clockText;
/**
 * ລາເຄິ່ງມື້ຂອງແຖວສຳລັບໜ້າເວັບ / app: half 1 ເຊົ້າ | 2 ບ່າຍ, paid, start–end = ເວລາທີ່ຕ້ອງມາວຽກ ("HH:mm") — ບໍ່ແມ່ນ = null
 */
const halfRefOf = (rules, row) => {
    const half = (0, exports.halfOf)(row);
    if (!half)
        return null;
    const { s, e } = (0, exports.dutyWindowOf)(rules, half);
    return { half, paid: Number(row.half_leave_status) !== exports.UNPAID_LEAVE, start: (0, exports.clockText)(s), end: (0, exports.clockText)(e) };
};
exports.halfRefOf = halfRefOf;
/** ນາທີທີ່ຊ່ວງ from–to (ນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ) ທັບກັບເວລາພັກ */
const breakOverlap = (rules, from, to) => {
    const { bs, be } = (0, exports.windowOf)(rules);
    return bs !== null && be !== null ? Math.max(0, Math.min(to, be) - Math.max(from, bs)) : 0;
};
/** ນາທີເຮັດວຽກໃນຊ່ວງ from–to (ນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ) ໂດຍບໍ່ນັບເວລາພັກ */
const workMinutesBetween = (rules, from, to) => Math.max(0, to - from - breakOverlap(rules, from, to));
exports.workMinutesBetween = workMinutesBetween;
/**
 * ສ້າງເວລາເຮັດວຽກ — ເວລາພັກນັບສະເພາະເມື່ອຕັ້ງຄົບ ແລະ ຢູ່ພາຍໃນເວລາເຮັດວຽກ (ກະກາງຄືນ: ພັກຫຼັງທ່ຽງຄືນໄດ້)
 */
const buildRules = (start, end, breakStart, breakEnd, daysOff) => {
    const plain = { start, end, breakStart: breakStart || null, breakEnd: breakEnd || null };
    const { s, e, bs, be } = (0, exports.windowOf)(plain);
    const hasBreak = bs !== null && be !== null && s < bs && bs < be && be < e;
    const rules = { start, end, breakStart: hasBreak ? plain.breakStart : null, breakEnd: hasBreak ? plain.breakEnd : null };
    const minutesPerDay = Math.max(1, (0, exports.workMinutesBetween)(rules, s, e));
    return { ...rules, daysOff, minutesPerDay, overnight: (0, exports.minutesOf)(end) <= s };
};
exports.buildRules = buildRules;
/**
 * ເວລາເຮັດວຽກຂອງບໍລິສັດ — ຍັງບໍ່ໄດ້ຕັ້ງ = 08:00–17:00, ພັກ ເສົາ-ອາທິດ (ຄືຄ່າເລີ່ມຕົ້ນຂອງ tbl_company);
 * ພັກທ່ຽງນັບສະເພາະເມື່ອຕັ້ງຄົບ ແລະ ຢູ່ພາຍໃນເວລາເຮັດວຽກ
 */
const workRulesOf = (company) => (0, exports.buildRules)(company?.work_start || "08:00", company?.work_end || "17:00", company?.break_start, company?.break_end, company ? (0, exports.parseDaysOff)(company.days_off) : [6, 0]);
exports.workRulesOf = workRulesOf;
const nowLao = () => (0, moment_1.default)().utcOffset(journalHelpers_1.BUSINESS_OFFSET);
exports.nowLao = nowLao;
const todayLao = () => (0, exports.nowLao)().format("YYYY-MM-DD");
exports.todayLao = todayLao;
const currentPeriod = () => (0, exports.nowLao)().format("YYYY-MM");
exports.currentPeriod = currentPeriod;
/** ເວລາ "HH:mm" (ລາວ) ຂອງ DATETIME */
const clockOf = (value) => value ? (0, moment_1.default)(value).utcOffset(journalHelpers_1.BUSINESS_OFFSET).format("HH:mm") : null;
exports.clockOf = clockOf;
/** ວັນທີ + "HH:mm" ເວລາລາວ → Date */
const atLao = (date, hhmm) => (0, moment_1.default)(`${date}T${hhmm}:00${journalHelpers_1.BUSINESS_OFFSET}`).toDate();
exports.atLao = atLao;
/** ນາທີນັບແຕ່ 00:00 (ເວລາລາວ) ຂອງວັນທີ date ຫາເວລາ at (ຕັດວິນາທີ) — ຫຼັງທ່ຽງຄືນມື້ຖັດໄປ = 1440 ຂຶ້ນໄປ */
const minutesSince = (date, at) => at ? Math.floor((0, moment_1.default)(at).diff((0, moment_1.default)(`${date}T00:00:00${journalHelpers_1.BUSINESS_OFFSET}`), "seconds") / 60) : null;
exports.minutesSince = minutesSince;
/**
 * ມາຊ້າ / ອອກກ່ອນເວລາ (ນາທີ) ຂອງມື້ເຮັດວຽກ date — ຄິດສະເພາະມື້ເຮັດວຽກ; ນາທີທີ່ຢູ່ໃນເວລາພັກບໍ່ນັບ
 * (ເຊັ່ນ ພັກ 12:00–13:00: ເຂົ້າ 12:30 = ຊ້າເທົ່າກັບ 08:00–12:00, ອອກ 12:30 = ອອກກ່ອນເທົ່າກັບ 13:00–17:00).
 * ກະຂ້າມທ່ຽງຄືນ: ເວລາອອກມື້ຖັດໄປ ທຽບກັບເວລາເລີກ + 24 ຊົ່ວໂມງ.
 * half = ລາເຄິ່ງມື້ (halfOf ຂອງແຖວ): ທຽບກັບເຄິ່ງທີ່ຕ້ອງມາວຽກເທົ່ານັ້ນ (dutyWindowOf) — ເຊັ່ນ ລາເຄິ່ງເຊົ້າ ເຂົ້າ 13:00 ບໍ່ຊ້າ
 */
const lateEarlyOf = (rules, date, checkIn, checkOut, workday, half) => {
    if (!workday)
        return { late_minutes: 0, early_minutes: 0 };
    const inAt = (0, exports.minutesSince)(date, checkIn);
    const outAt = (0, exports.minutesSince)(date, checkOut);
    const { s, e } = (0, exports.dutyWindowOf)(rules, half);
    return {
        late_minutes: inAt !== null ? (0, exports.workMinutesBetween)(rules, s, Math.min(inAt, e)) : 0,
        early_minutes: outAt !== null ? (0, exports.workMinutesBetween)(rules, Math.max(outAt, s), e) : 0,
    };
};
exports.lateEarlyOf = lateEarlyOf;
/** ເວລາ "HH:mm" ຂອງມື້ເຮັດວຽກ date → Date; nextDay = ມື້ຖັດໄປ (ອອກວຽກຂອງກະຂ້າມທ່ຽງຄືນ) */
const atWorkDay = (date, hhmm, nextDay = false) => (0, exports.atLao)(nextDay ? (0, moment_1.default)(date, "YYYY-MM-DD").add(1, "day").format("YYYY-MM-DD") : date, hhmm);
exports.atWorkDay = atWorkDay;
/**
 * ເວລາອອກທີ່ HR / ຄຳຮ້ອງປ້ອນ ("HH:mm") ຢູ່ມື້ຖັດໄປບໍ່: ກະຂ້າມທ່ຽງຄືນ ແລະ ເວລາອອກບໍ່ຫຼັງເວລາເຂົ້າ (ເຊັ່ນ ເຂົ້າ 22:00 ອອກ 06:00)
 */
const outIsNextDay = (rules, inText, outText) => rules.overnight && outText <= inText;
exports.outIsNextDay = outIsNextDay;
/** ໄລຍະຫ່າງ (ແມັດ) ລະຫວ່າງ 2 ພິກັດ — haversine */
const distanceMeters = (lat1, lng1, lat2, lng2) => {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2
        + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
    return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
};
exports.distanceMeters = distanceMeters;
/** ວັນທຳອິດ / ສຸດທ້າຍ ແລະ ທຸກວັນທີຂອງເດືອນ */
const monthOf = (period) => {
    const first = (0, moment_1.default)(`${period}-01`, "YYYY-MM-DD", true);
    const dates = Array.from({ length: first.daysInMonth() }, (_, i) => first.clone().add(i, "day").format("YYYY-MM-DD"));
    return { start: dates[0], end: dates[dates.length - 1], dates };
};
exports.monthOf = monthOf;
/** ວັນພັກລັດຖະການໃນຊ່ວງ → Map(ວັນທີ, ຊື່) */
const holidaysBetween = async (start, end, t) => {
    const rows = await holiday_1.default.findAll({
        where: { holiday_date: { [sequelize_1.Op.between]: [start, end] } },
        attributes: ["holiday_date", "name"],
        raw: true,
        transaction: t,
    });
    return new Map(rows.map((r) => [String(r.holiday_date), String(r.name)]));
};
exports.holidaysBetween = holidaysBetween;
const isWorkday = (date, rules, holidays) => !rules.daysOff.includes((0, moment_1.default)(date, "YYYY-MM-DD").day()) && !holidays.has(date);
exports.isWorkday = isWorkday;
/** ເປັນພະນັກງານໃນວັນນັ້ນບໍ່ — ກ່ອນວັນເຂົ້າວຽກ ຫຼື ຫຼັງວັນລາອອກ ບໍ່ນັບ (ລາອອກແຕ່ບໍ່ມີວັນທີ = ບໍ່ນັບເລີຍ) */
const employedOn = (emp, date) => (!emp.start_date || String(emp.start_date) <= date)
    && (Number(emp.work_status) !== exports.RESIGNED || (!!emp.end_date && String(emp.end_date) >= date));
exports.employedOn = employedOn;
/**
 * ຮູບແບບການເຂົ້າວຽກຂອງແຕ່ລະຄົນ (tbl_employee.attendance_mode — HR ຕັ້ງ):
 * ATT_NORMAL ຕ້ອງສະແກນ, ຂາດ/ຊ້າ ຫັກຕາມນະໂຍບາຍ; ATT_NO_SCAN ບໍ່ຕ້ອງສະແກນ (ຫົວໜ້າ/ຜູ້ບໍລິຫານ) — ບໍ່ມີຂາດ/ຊ້າ, ບໍ່ເຕືອນສະແກນອອກ;
 * ATT_NO_DEDUCT ສະແກນຄືເກົ່າ (ເຫັນຂາດ/ຊ້າ) ແຕ່ເງິນເດືອນບໍ່ຫັກຂາດ/ຊ້າ. ລາບໍ່ໄດ້ເງິນ ຍັງຫັກທຸກແບບ
 */
exports.ATT_NORMAL = 0;
exports.ATT_NO_SCAN = 1;
exports.ATT_NO_DEDUCT = 2;
exports.ATT_MODES = [exports.ATT_NORMAL, exports.ATT_NO_SCAN, exports.ATT_NO_DEDUCT];
const noScanOf = (emp) => Number(emp?.attendance_mode) === exports.ATT_NO_SCAN;
exports.noScanOf = noScanOf;
/** noScan = ບໍ່ຕ້ອງສະແກນ: ບໍ່ສະແກນ = exempt (ບໍ່ແມ່ນຂາດ / ລໍຖ້າ), ສະແກນຊ້າ = ມາວຽກ (ບໍ່ນັບຊ້າ) */
const dayStateOf = (date, workday, employed, row, today, grace, noScan = false) => {
    if (!employed)
        return "none";
    if (row) {
        const status = Number(row.status);
        if ((0, exports.halfOf)(row) && status !== exports.PRESENT) {
            if (date > today || !workday)
                return Number(row.half_leave_status) === exports.UNPAID_LEAVE ? "unpaid" : "leave";
            if (noScan)
                return "exempt";
            return date === today ? "pending" : "absent";
        }
        if (status === exports.PAID_LEAVE)
            return "leave";
        if (status === exports.UNPAID_LEAVE)
            return "unpaid";
        if (!workday)
            return "offwork";
        return !noScan && Number(row.late_minutes) > grace ? "late" : "present";
    }
    if (!workday)
        return "off";
    if (date > today)
        return "future";
    if (noScan)
        return "exempt";
    return date === today ? "pending" : "absent";
};
exports.dayStateOf = dayStateOf;
/** ແຖວການເຂົ້າວຽກຂອງຫຼາຍຄົນໃນຊ່ວງ → Map(employee_id, Map(ວັນທີ, ແຖວ)) */
const attendanceByEmployee = async (employeeIds, start, end, t) => {
    const result = new Map();
    if (!employeeIds.length)
        return result;
    const rows = await attendance_1.default.findAll({
        where: { employee_id: { [sequelize_1.Op.in]: employeeIds }, work_date: { [sequelize_1.Op.between]: [start, end] } },
        transaction: t,
    });
    for (const row of rows) {
        const id = Number(row.employee_id);
        if (!result.has(id))
            result.set(id, new Map());
        result.get(id).set(String(row.work_date), row);
    }
    return result;
};
exports.attendanceByEmployee = attendanceByEmployee;
