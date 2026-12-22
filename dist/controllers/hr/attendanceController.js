"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteHoliday = exports.createHoliday = exports.getMyHolidays = exports.getHolidays = exports.deleteAttendance = exports.partsFromInput = exports.saveAttendance = exports.getEmployeeAttendance = exports.getMonthlyAttendance = exports.getDailyAttendance = exports.getMyAttendance = exports.scanAttendance = exports.selfEmployee = exports.selfEmployeeId = exports.replanValues = exports.multiPartDay = exports.presentAttendance = void 0;
const crypto_1 = require("crypto");
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const attendance_1 = __importDefault(require("../../models/attendance"));
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const holiday_1 = __importDefault(require("../../models/holiday"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const payrollController_1 = require("./payrollController");
const payCycle_1 = require("./payCycle");
const hrHelpers_1 = require("./hrHelpers");
const auth_1 = require("../../middleware/auth");
const companyController_1 = require("./companyController");
const payrollRules_1 = require("./payrollRules");
const notificationController_1 = require("./notificationController");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
const dayParts_1 = require("./dayParts");
const shift_1 = __importDefault(require("../../models/shift"));
const branch_1 = __importDefault(require("../../models/branch"));
const session_1 = require("../../queries/session");
const otOffer_1 = require("./otOffer");
/**
 * ການເຂົ້າ-ອອກວຽກ:
 * - ພະນັກງານ (app ມືຖື): POST /attendance/scan ດ້ວຍພິກັດ GPS — ຕ້ອງຢູ່ໃນໄລຍະສະແກນຂອງບໍລິສັດ, ບັນຊີຜູ້ໃຊ້ຕ້ອງຜູກກັບພະນັກງານ;
 *   GET /attendance/me = ປະຫວັດຂອງຕົນເອງ + ຂໍ້ມູນບໍລິສັດທີ່ app ຕ້ອງໃຊ້
 * - HR: ລາຍວັນ / ລາຍເດືອນ, ບັນທຶກ-ແກ້ໄຂແທນ (ລືມສະແກນ, ລາພັກ), ວັນພັກລັດຖະການ.
 * ເດືອນທີ່ຈ່າຍເງິນເດືອນແລ້ວ ແກ້ການເຂົ້າວຽກບໍ່ໄດ້ (ຍົກເລີກການຈ່າຍກ່ອນ)
 */
/** ກົດສະແກນຊ້ຳພາຍໃນນີ້ (ວິນາທີ) ຫຼັງເຂົ້າວຽກ = ບໍ່ນັບເປັນອອກວຽກ (ກັນກົດສອງເທື່ອ) */
const MIN_GAP_SECONDS = 60;
const employeeInclude = [
    { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
];
const employeeRef = (row) => {
    const e = row.get ? row.get({ plain: true }) : row;
    return {
        _uuid: e._uuid,
        emp_code: e.emp_code,
        first_name: e.first_name,
        last_name: e.last_name,
        phone: e.phone ?? null,
        profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
        department_id: e.department_id,
        department: e.department ?? null,
        position: e.position ?? null,
        start_date: e.start_date,
        end_date: e.end_date,
        work_status: e.work_status,
        branch_id: e.branch_id ?? null,
        shift_id: e.shift_id ?? null,
        /** ຮູບແບບການເຂົ້າວຽກ (ATT_*): 1 ບໍ່ຕ້ອງສະແກນ, 2 ສະແກນແຕ່ບໍ່ຫັກ */
        attendance_mode: Number(e.attendance_mode) || 0,
    };
};
const decimal = (value) => (value === null || value === undefined ? null : Number(value));
const presentAttendance = (row) => {
    if (!row)
        return null;
    const r = row.get({ plain: true });
    return {
        ...r,
        in_latitude: decimal(r.in_latitude),
        in_longitude: decimal(r.in_longitude),
        out_latitude: decimal(r.out_latitude),
        out_longitude: decimal(r.out_longitude),
        check_in_time: (0, workCalendar_1.clockOf)(r.check_in),
        check_out_time: (0, workCalendar_1.clockOf)(r.check_out),
        // ອອກວຽກມື້ຖັດໄປ (ກະຂ້າມທ່ຽງຄືນ) — ໜ້າເວັບ / app ສະແດງ "+1"
        check_out_next_day: !!r.check_out && ((0, workCalendar_1.minutesSince)(String(r.work_date), r.check_out) ?? 0) >= 1440,
        // ມື້ທີ່ສະແກນຫຼາຍຊ່ວງ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ) — null = 1 ຊ່ວງ
        parts: (0, dayParts_1.partsOfRow)(row)?.map((p, i) => (0, dayParts_1.partRef)(p, i, String(r.work_date))) ?? null,
    };
};
exports.presentAttendance = presentAttendance;
/**
 * ແຖວການເຂົ້າວຽກທີ່ສົ່ງໃຫ້ເຈົ້າຕົວ (app): ຄົນທີ່ HR ຕັ້ງໃຫ້ບໍ່ຕ້ອງສະແກນ ບໍ່ມີມາຊ້າ / ອອກກ່ອນ — app ບໍ່ສະແດງ ແລະ ບໍ່ເວົ້າ
 * "ມາຊ້າ" (ລຸ້ນເກົ່າກໍ່ຄືກັນ). ໃນ DB ຍັງເກັບນາທີຈິງໄວ້ (HR ເຫັນໃນໜ້າເວັບ ຖ້າປ່ຽນກັບມາສະແກນປົກກະຕິ)
 */
const selfAttendance = (row, noScan) => {
    const record = (0, exports.presentAttendance)(row);
    if (!record || !noScan)
        return record;
    return { ...record, late_minutes: 0, early_minutes: 0, parts: record.parts?.map((p) => ({ ...p, late_minutes: 0, early_minutes: 0 })) ?? null };
};
/** ມື້ນີ້ຕ້ອງສະແກນຫຼາຍຊ່ວງບໍ່ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ) — ມື້ລາເຄິ່ງມື້ ໃຊ້ແບບ 1 ຊ່ວງ (ເຄິ່ງທີ່ມາວຽກ) ຄືເກົ່າ */
const multiPartDay = (plan, row) => (0, workSchedule_1.blocksOf)(plan).length > 1 && !(0, workCalendar_1.halfOf)(row);
exports.multiPartDay = multiPartDay;
/**
 * ແຖວທີ່ມາວຽກແລ້ວ ເມື່ອແຜນຂອງມື້ປ່ຽນ (ຕາຕະລາງກະ, ກະເພີ່ມ, ຍົກເລີກລາເຄິ່ງມື້): ຄິດມາຊ້າ / ອອກກ່ອນ ໃໝ່.
 * ແຜນມີຫຼາຍຊ່ວງ = ຈັດເວລາທີ່ສະແກນເຂົ້າຊ່ວງ (mergeParts); ກັບມາເປັນ 1 ຊ່ວງ = ລວມເປັນເຂົ້າທຳອິດ – ອອກລ່າສຸດ (ລຶບຊ່ວງ)
 */
const replanValues = (row, plan, half = (0, workCalendar_1.halfOf)(row)) => {
    const date = String(row.work_date);
    if ((0, workSchedule_1.blocksOf)(plan).length > 1 && !half) {
        return { shift_id: plan.shift?._uuid ?? null, ...(0, dayParts_1.summaryOf)((0, dayParts_1.withLateEarly)((0, dayParts_1.mergeParts)((0, workSchedule_1.blocksOf)(plan), row), date, plan.workday)) };
    }
    const stored = (0, dayParts_1.partsOfRow)(row);
    const merged = stored ? { ...(0, dayParts_1.summaryOf)(stored), parts: null } : null;
    const checkIn = merged ? merged.check_in : row.check_in;
    const checkOut = merged ? merged.check_out : row.check_out;
    return {
        shift_id: plan.shift?._uuid ?? null,
        ...(merged ?? {}),
        ...(0, workCalendar_1.lateEarlyOf)(plan.rules, date, checkIn, checkOut, plan.workday, half),
    };
};
exports.replanValues = replanValues;
/** ກະກາງຄືນ: ສະແກນອອກໄດ້ຮອດ (ນາທີ) ຫຼັງເວລາເລີກກະ — ກາຍນີ້ = ການສະແກນຂອງມື້ໃໝ່ */
const OVERNIGHT_OUT_WINDOW = 6 * 60;
/**
 * ມື້ເຮັດວຽກທີ່ການສະແກນຕອນນີ້ເປັນຂອງ — ປົກກະຕິ = ມື້ນີ້. ມື້ວານເປັນກະຂ້າມທ່ຽງຄືນ: ເຂົ້າວຽກແລ້ວ ແລະ ບໍ່ເກີນ 6 ຊົ່ວໂມງຫຼັງເລີກກະ
 * (ອອກວຽກ) ຫຼື ຍັງຢູ່ໃນເວລາກະ ແຕ່ຍັງບໍ່ໄດ້ເຂົ້າ (ເຂົ້າຊ້າ) = ມື້ວານ
 */
const activeDayOf = async (employee, now) => {
    const today = now.format("YYYY-MM-DD");
    const yesterday = now.clone().subtract(1, "day").format("YYYY-MM-DD");
    const sched = await (0, workSchedule_1.loadSchedule)(yesterday, today, [employee._uuid]);
    const previous = (0, workSchedule_1.planOf)(sched, employee, yesterday);
    // ຊ່ວງສຸດທ້າຍຂອງມື້ວານເລີກຫຼັງທ່ຽງຄືນ (ກະກາງຄືນ ຫຼື ກະເພີ່ມກາງຄືນ)
    const e = Math.max(...(0, workSchedule_1.blocksOf)(previous).map((b) => b.e));
    if ((previous.shift || previous.extra) && e >= 1440) {
        const at = (0, workCalendar_1.minutesSince)(yesterday, now.toDate()) ?? 0;
        if (at <= e + OVERNIGHT_OUT_WINDOW) {
            const row = await attendance_1.default.findOne({ where: { employee_id: employee._uuid, work_date: yesterday } });
            if ((0, exports.multiPartDay)(previous, row)) {
                // ຫຼາຍຊ່ວງ: ເປັນຂອງມື້ວານ ສະເພາະເມື່ອຍັງຢູ່ໃນຊ່ວງ ຫຼື ມີຊ່ວງທີ່ຍັງບໍ່ໝົດເວລາ (ສະແກນຄົບແລ້ວ = ການສະແກນຂອງມື້ໃໝ່)
                const parts = (0, dayParts_1.mergeParts)((0, workSchedule_1.blocksOf)(previous), row);
                const next = (0, dayParts_1.nextScanOf)(parts, at);
                if (previous.workday && next && !next.again && (next.type === "out" || at < parts[next.index].e)) {
                    return { date: yesterday, plan: previous, sched, row };
                }
            }
            else {
                if (row?.check_in && Number(row.status) === workCalendar_1.PRESENT)
                    return { date: yesterday, plan: previous, sched, row };
                if (!row && previous.workday && at <= e)
                    return { date: yesterday, plan: previous, sched, row: null };
            }
        }
    }
    const row = await attendance_1.default.findOne({ where: { employee_id: employee._uuid, work_date: today } });
    return { date: today, plan: (0, workSchedule_1.planOf)(sched, employee, today), sched, row };
};
/** ກະຂອງມື້ (ຫຍໍ້) ສຳລັບ response */
const planRef = (plan) => {
    const blocks = (0, workSchedule_1.blocksOf)(plan);
    return {
        workday: plan.workday,
        shift: plan.shift,
        work_start: plan.rules.start,
        work_end: plan.rules.end,
        break_start: plan.rules.breakStart,
        break_end: plan.rules.breakEnd,
        overnight: plan.rules.overnight,
        // ກະເພີ່ມ ແລະ ຊ່ວງທີ່ຕ້ອງສະແກນ (ຫຼາຍກວ່າ 1 = ສະແກນແຍກແຕ່ລະຊ່ວງ; 1 ຊ່ວງ = null)
        extra: plan.extra,
        blocks: blocks.length > 1 ? blocks.map(dayParts_1.blockRef) : null,
    };
};
/** ຕົວກັ່ນສາຂາຂອງໜ້າ HR: "" / undefined = ທຸກແຫ່ງ, 0 = ສຳນັກງານໃຫຍ່, N = ສາຂາ N (ບໍລິສັດບໍ່ເປີດສາຂາ = ບໍ່ກັ່ນ) */
const branchFilterOf = (raw, sched) => {
    if (!sched.useBranches || raw === undefined || raw === null || String(raw).trim() === "")
        return null;
    const id = Number(raw);
    return Number.isInteger(id) && id >= 0 ? id : null;
};
const inBranch = (filter, emp) => filter === null || (filter === 0 ? !emp.branch_id : Number(emp.branch_id) === filter);
/** ລາຍການກະ ແລະ ສາຂາທັງໝົດ (ຫຍໍ້) ໃຫ້ໜ້າເວັບສະແດງຊື່/ສີ — ບໍລິສັດບໍ່ເປີດ = ລາຍການວ່າງ */
const lookupsOf = async (sched) => {
    const [shifts, branches] = await Promise.all([
        sched.useShifts ? shift_1.default.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] }) : Promise.resolve([]),
        sched.useBranches ? branch_1.default.findAll({ attributes: ["_uuid", "branch_code", "name", "status"], order: [["sort", "ASC"], ["_uuid", "ASC"]] }) : Promise.resolve([]),
    ]);
    return {
        use_branches: sched.useBranches,
        use_shifts: sched.useShifts,
        shifts: shifts.map(workSchedule_1.shiftRefOf),
        branches: branches.map((b) => ({ _uuid: b._uuid, branch_code: b.branch_code, name: b.name, status: b.status })),
    };
};
/** ວັນທີຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວ (ຕາມວັນຕັດຮອບ — payCycle) — ການເຂົ້າວຽກຂອງມື້ນັ້ນລັອກ */
const paidPeriod = async (date) => !!(await (0, payCycle_1.lockedPeriodOn)(date));
const lockedMessage = (date) => `ວັນທີ ${(0, moment_1.default)(date).format("DD/MM/YYYY")} ຢູ່ໃນຮອບເງິນເດືອນທີ່ຈ່າຍ ຫຼື ສົ່ງໃຫ້ບັນຊີແລ້ວ — ແກ້ການເຂົ້າວຽກບໍ່ໄດ້ (ດຶງໃບເງິນເດືອນຄືນ ຫຼື ຍົກເລີກການຈ່າຍກ່ອນ)`;
/**
 * ພະນັກງານເຈົ້າຂອງ token (route ຂໍ້ມູນຂອງຕົນເອງ /…/me ແລະ /attendance/scan): token ຂອງ app ພະນັກງານ (sub = ພະນັກງານ)
 * ຫຼື ຜູ້ໃຊ້ລະບົບທີ່ຜູກກັບພະນັກງານ — ບັນຊີປິດ / ບໍ່ຜູກ / ລາອອກ = error
 */
/** ລະຫັດພະນັກງານຂອງຄົນທີ່ເອີ້ນ ຈາກ token (app) ຫຼື ບັນຊີທີ່ຜູກ (ຈຳໄວ້) — ບໍ່ອ່ານແຖວພະນັກງານ; ບໍ່ຮູ້ = null */
const selfEmployeeId = async (req) => {
    const id = Number(req.user?.sub);
    if (!Number.isInteger(id) || id <= 0)
        return null;
    if (req.user?.typ === auth_1.EMPLOYEE_TOKEN)
        return id;
    return Number((await (0, session_1.activeAccount)(id))?.employee_id) || null;
};
exports.selfEmployeeId = selfEmployeeId;
/** ພະນັກງານຂອງຜູ້ເອີ້ນ (ຍັງເຮັດວຽກ) — include: ຕາຕະລາງທີ່ຕິດມາ (ຄ່າຕັ້ງຕົ້ນ ພະແນກ + ຕຳແໜ່ງ) */
const selfEmployee = async (req, include = employeeInclude) => {
    const id = Number(req.user?.sub);
    // token ຂອງ app ພະນັກງານ (POST /app/login) — sub = ລະຫັດພະນັກງານໂດຍກົງ
    if (req.user?.typ === auth_1.EMPLOYEE_TOKEN) {
        const employee = Number.isInteger(id) && id > 0 ? await employee_1.default.findByPk(id, { include }) : null;
        if (!employee || Number(employee.work_status) !== workCalendar_1.WORKING)
            return { code: 401, message: "ພະນັກງານນີ້ບໍ່ໄດ້ເຮັດວຽກຢູ່ແລ້ວ" };
        return { employee };
    }
    // token ຂອງຜູ້ໃຊ້ລະບົບ — ຕ້ອງຜູກກັບພະນັກງານ
    const user = await (0, session_1.activeAccount)(id);
    if (!user)
        return { code: 401, message: "ບັນຊີຜູ້ໃຊ້ຖືກປິດໃຊ້ງານ" };
    if (!user.employee_id)
        return { code: 400, message: "ບັນຊີນີ້ບໍ່ໄດ້ຜູກກັບພະນັກງານ — ຕິດຕໍ່ HR" };
    const employee = await employee_1.default.findByPk(user.employee_id, { include });
    if (!employee || Number(employee.work_status) !== workCalendar_1.WORKING)
        return { code: 400, message: "ພະນັກງານນີ້ບໍ່ໄດ້ເຮັດວຽກຢູ່ແລ້ວ" };
    return { employee };
};
exports.selfEmployee = selfEmployee;
/** ປຽບທຽບລະຫັດລັບແບບເວລາຄົງທີ່ (ບໍ່ໃຫ້ເດົາທີລະຕົວຈາກເວລາຕອບ) */
const sameSecret = (a, b) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && (0, crypto_1.timingSafeEqual)(x, y);
};
const coordinate = (value, limit) => {
    if (value === undefined || value === null || String(value).trim() === "")
        return null;
    const n = Number(value);
    return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e7) / 1e7 : null;
};
/**
 * POST /attendance/scan { latitude, longitude, accuracy?, type?: "in" | "out", qr? } — ສະແກນດ້ວຍ GPS ຂອງມືຖື
 * (+ ຂໍ້ຄວາມຈາກ QR ທີ່ຕິດໄວ້: ບັງຄັບເມື່ອຈຸດສະແກນຕັ້ງ scan_require_qr = 1, ສົ່ງມາແລ້ວຕ້ອງຖືກຕ້ອງສະເໝີ).
 * ຈຸດສະແກນ = ສຳນັກງານໃຫຍ່ ຫຼື ສາຂາຂອງພະນັກງານ (ສະແກນໄດ້ທຸກສາຂາ = ຈຸດທີ່ໃກ້ສຸດ / ສາຂາຂອງ QR) — ບັນທຶກສາຂາໄວ້ນຳ.
 * ບໍ່ສົ່ງ type: ຍັງບໍ່ເຂົ້າວຽກ = ເຂົ້າວຽກ, ເຂົ້າແລ້ວ = ອອກວຽກ (ສະແກນອອກຊ້ຳ = ເວລາອອກລ່າສຸດ).
 * ກະຂ້າມທ່ຽງຄືນ: ອອກວຽກຫຼັງທ່ຽງຄືນ ນັບເປັນມື້ທີ່ເລີ່ມກະ (activeDayOf). ນອກໄລຍະສະແກນ = 400 ພ້ອມ distance / radius
 */
const scanAttendance = async (req, res) => {
    try {
        const self = await (0, exports.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const { employee } = self;
        const company = await (0, workCalendar_1.findCompany)();
        if (!company) {
            res.status(400).json({ message: "ບໍລິສັດຍັງບໍ່ໄດ້ປັກໝຸດທີ່ຕັ້ງ — ສະແກນບໍ່ໄດ້ (ຕິດຕໍ່ HR)" });
            return;
        }
        const { useBranches } = await (0, workSchedule_1.hrFeatures)();
        const zones = await (0, workSchedule_1.scanZonesOf)(employee, company, useBranches);
        if (!zones.allowed.length) {
            res.status(400).json({ message: "ສາຂາຂອງທ່ານຖືກປິດໃຊ້ງານ — ສະແກນບໍ່ໄດ້ (ຕິດຕໍ່ HR)" });
            return;
        }
        const place = useBranches ? "ສາຂາ" : "ບໍລິສັດ";
        const body = req.body || {};
        // QR ທີ່ຕິດໄວ້ — ສົ່ງມາຕ້ອງເປັນຂອງຈຸດທີ່ສະແກນໄດ້
        const qr = String(body.qr ?? "").trim();
        let qrZone = null;
        if (qr) {
            const token = qr.startsWith(companyController_1.QR_PREFIX) ? qr.slice(companyController_1.QR_PREFIX.length) : qr;
            const match = zones.all.find((z) => !!z.token && sameSecret(token, z.token));
            if (!match) {
                res.status(400).json({ message: `QR ບໍ່ຖືກຕ້ອງ ຫຼື ຖືກປ່ຽນແລ້ວ — ສະແກນ QR ອັນໃໝ່ທີ່${place}` });
                return;
            }
            if (!zones.allowed.includes(match)) {
                res.status(400).json({ message: `QR ນີ້ເປັນຂອງ ${match.name} — ທ່ານສະແກນໄດ້ສະເພາະ ${zones.own?.name ?? "ສາຂາຂອງຕົນເອງ"}` });
                return;
            }
            qrZone = match;
        }
        else if (zones.allowed.every((z) => z.require_qr)) {
            res.status(400).json({ message: `ກະລຸນາສະແກນ QR ທີ່ຕິດໄວ້${place}` });
            return;
        }
        const located = (qrZone ? [qrZone] : zones.allowed).filter((z) => z.latitude !== null && z.longitude !== null);
        if (!located.length) {
            const name = qrZone?.name ?? (zones.allowed.length === 1 && useBranches ? zones.allowed[0].name : null);
            res.status(400).json({ message: `${name ?? "ບໍລິສັດ"}ຍັງບໍ່ໄດ້ປັກໝຸດທີ່ຕັ້ງ — ສະແກນບໍ່ໄດ້ (ຕິດຕໍ່ HR)` });
            return;
        }
        const lat = coordinate(body.latitude, 90);
        const lng = coordinate(body.longitude, 180);
        if (lat === null || lng === null) {
            res.status(400).json({ message: "ບໍ່ໄດ້ຮັບພິກັດ GPS — ເປີດ Location ແລ້ວລອງໃໝ່" });
            return;
        }
        const accuracy = Number.isFinite(Number(body.accuracy)) && Number(body.accuracy) >= 0 ? Math.round(Number(body.accuracy)) : null;
        const measured = located
            .map((zone) => ({ zone, distance: (0, workCalendar_1.distanceMeters)(zone.latitude, zone.longitude, lat, lng) }))
            .sort((a, b) => a.distance - b.distance);
        const inside = measured.find((m) => m.distance <= m.zone.scan_radius);
        if (!inside) {
            const nearest = measured[0];
            res.status(400).json({
                message: useBranches
                    ? `ທ່ານຢູ່ຫ່າງຈາກ ${nearest.zone.name} ${nearest.distance} ແມັດ (ສະແກນໄດ້ພາຍໃນ ${nearest.zone.scan_radius} ແມັດ)`
                    : `ທ່ານຢູ່ຫ່າງຈາກບໍລິສັດ ${nearest.distance} ແມັດ (ສະແກນໄດ້ພາຍໃນ ${nearest.zone.scan_radius} ແມັດ)`,
                distance: nearest.distance,
                radius: nearest.zone.scan_radius,
            });
            return;
        }
        const { zone, distance } = inside;
        if (zone.require_qr && !qrZone) {
            res.status(400).json({ message: `ກະລຸນາສະແກນ QR ທີ່ຕິດໄວ້${useBranches ? ` ${zone.name}` : "ບໍລິສັດ"}` });
            return;
        }
        const type = body.type === "in" || body.type === "out" ? body.type : null;
        const now = (0, workCalendar_1.nowLao)();
        const { date, plan } = await activeDayOf(employee, now);
        const { rules, workday } = plan;
        const shiftId = plan.shift?._uuid ?? null;
        const at = now.toDate();
        const t = await attendance_1.default.sequelize.transaction();
        try {
            const row = await attendance_1.default.findOne({ where: { employee_id: employee._uuid, work_date: date }, transaction: t, lock: t.LOCK.UPDATE });
            const reject = async (message) => {
                await t.rollback();
                res.status(400).json({ message });
            };
            const checkIn = { in_latitude: lat, in_longitude: lng, in_distance: distance, in_accuracy: accuracy, in_branch_id: zone.branch_id };
            let saved;
            let kind;
            /** ມື້ທີ່ມີຫຼາຍຊ່ວງ: ຊ່ວງທີ່ສະແກນ (ຂໍ້ຄວາມຕອບ ແລະ ນາທີຊ້າ / ກ່ອນ ຂອງຊ່ວງນັ້ນ) */
            let scannedPart = null;
            if ((0, exports.multiPartDay)(plan, row)) {
                // ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ: ລະບົບເລືອກຊ່ວງເອງ — type ຂອງ app ລຸ້ນເກົ່າ (ຮູ້ແຕ່ເຂົ້າ / ອອກ ຂອງມື້) ໃຊ້ກັນກົດເຂົ້າຊ້ຳເທົ່ານັ້ນ
                const parts = (0, dayParts_1.mergeParts)((0, workSchedule_1.blocksOf)(plan), row);
                const next = (0, dayParts_1.nextScanOf)(parts, (0, workCalendar_1.minutesSince)(date, at) ?? 0);
                if (!next)
                    return reject("ສະແກນຄົບທຸກຊ່ວງຂອງມື້ນີ້ແລ້ວ");
                const current = parts[next.index];
                if (type === "in" && next.type === "out") {
                    return reject(next.again ? "ສະແກນຄົບທຸກຊ່ວງຂອງມື້ນີ້ແລ້ວ" : `ສະແກນເຂົ້າ${(0, dayParts_1.partLabel)(parts, next.index)} ແລ້ວ ເວລາ ${(0, workCalendar_1.clockOf)(current.in)}`);
                }
                if (next.type === "out" && !next.again && current.in && now.diff((0, moment_1.default)(current.in), "seconds") < MIN_GAP_SECONDS) {
                    return reject(`ຫາກໍ່ສະແກນເຂົ້າ ເວລາ ${(0, workCalendar_1.clockOf)(current.in)} — ສະແກນອອກພາຍຫຼັງ`);
                }
                kind = next.type;
                const updated = (0, dayParts_1.applyScan)(parts, next, at, { latitude: lat, longitude: lng, distance, branch_id: zone.branch_id }, date, workday);
                scannedPart = { parts: updated, index: next.index };
                const values = { ...(0, dayParts_1.summaryOf)(updated), status: workCalendar_1.PRESENT, shift_id: shiftId };
                saved = row
                    ? await row.update({ ...values, updatedAt: new Date() }, { transaction: t })
                    : await attendance_1.default.create({ employee_id: employee._uuid, work_date: date, ...values, source: workCalendar_1.BY_SCAN }, { transaction: t });
            }
            else if (!row || !row.check_in) {
                if (type === "out")
                    return reject("ຍັງບໍ່ໄດ້ສະແກນເຂົ້າວຽກມື້ນີ້");
                kind = "in";
                // ມື້ລາເຄິ່ງມື້ (ອະນຸມັດແລ້ວ): ເຄິ່ງທີ່ລາຍັງຢູ່ (half_leave), ມາຊ້າທຽບສະເພາະເຄິ່ງທີ່ຕ້ອງມາວຽກ
                const half = (0, workCalendar_1.halfOf)(row);
                const values = {
                    check_in: at, ...checkIn, status: workCalendar_1.PRESENT, shift_id: shiftId,
                    ...(half ? { source: workCalendar_1.BY_SCAN } : {}),
                    ...(0, workCalendar_1.lateEarlyOf)(rules, date, at, row?.check_out ?? null, workday, half),
                };
                saved = row
                    ? await row.update({ ...values, updatedAt: new Date() }, { transaction: t })
                    : await attendance_1.default.create({ employee_id: employee._uuid, work_date: date, ...values, source: workCalendar_1.BY_SCAN }, { transaction: t });
            }
            else {
                if (type === "in")
                    return reject(`ສະແກນເຂົ້າວຽກແລ້ວ ເວລາ ${(0, workCalendar_1.clockOf)(row.check_in)}`);
                if (!type && !row.check_out && now.diff((0, moment_1.default)(row.check_in), "seconds") < MIN_GAP_SECONDS) {
                    return reject(`ຫາກໍ່ສະແກນເຂົ້າວຽກ ເວລາ ${(0, workCalendar_1.clockOf)(row.check_in)} — ສະແກນອອກວຽກພາຍຫຼັງ`);
                }
                kind = "out";
                saved = await row.update({
                    check_out: at, out_latitude: lat, out_longitude: lng, out_distance: distance, out_accuracy: accuracy, out_branch_id: zone.branch_id,
                    shift_id: shiftId,
                    ...(0, workCalendar_1.lateEarlyOf)(rules, date, row.check_in, at, workday, (0, workCalendar_1.halfOf)(row)),
                    updatedAt: new Date(),
                }, { transaction: t });
            }
            await t.commit();
            // ບໍ່ລໍຖ້າ — ການສະແກນຕ້ອງໄວ; ບໍ່ມີໃບຮ່າງຂອງເດືອນ = ບໍ່ເຮັດຫຍັງ
            void (0, payrollController_1.syncDraftPayrollForDates)([date], [employee._uuid]);
            const record = selfAttendance(saved, (0, workCalendar_1.noScanOf)(employee));
            const part = scannedPart ? record?.parts?.[scannedPart.index] ?? null : null;
            const label = scannedPart ? ` ${(0, dayParts_1.partLabel)(scannedPart.parts, scannedPart.index)} ` : "";
            res.status(200).json({
                message: kind === "in" ? `ສະແກນເຂົ້າວຽກ${label}ສຳເລັດ` : `ສະແກນອອກວຽກ${label}ສຳເລັດ`,
                data: {
                    type: kind,
                    date,
                    time: now.format("HH:mm"),
                    distance,
                    workday,
                    // ມື້ຫຼາຍຊ່ວງ: ຊ້າ / ກ່ອນ ຂອງຊ່ວງທີ່ຫາກໍ່ສະແກນ (app ເວົ້າ "ມາຊ້າ" ຕາມນີ້)
                    late_minutes: part ? part.late_minutes : record?.late_minutes ?? 0,
                    early_minutes: part ? part.early_minutes : record?.early_minutes ?? 0,
                    part,
                    branch: useBranches ? { _uuid: zone.branch_id, name: zone.name } : null,
                    shift: plan.shift,
                    record,
                    // ສະແກນອອກໃນມື້ພັກ ທີ່ຍັງບໍ່ມີ OT → app ຖາມ "ແຈ້ງ OT ບໍ່?" ພ້ອມເວລາເຂົ້າ-ອອກ (null = ບໍ່ຖາມ)
                    ot_offer: kind === "out" && !workday ? await (0, otOffer_1.offdayOtOffer)(Number(employee._uuid), date, saved.check_in, saved.check_out) : null,
                },
            });
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
    }
    catch (error) {
        // ກົດສອງເທື່ອພ້ອມກັນ (UNIQUE employee_id + work_date)
        if (error instanceof sequelize_1.UniqueConstraintError) {
            res.status(409).json({ message: "ກຳລັງບັນທຶກການສະແກນ — ລອງໃໝ່ອີກຄັ້ງ" });
            return;
        }
        (0, bansiHelpers_1.sendError)(res, error, "Error scanning attendance");
    }
};
exports.scanAttendance = scanAttendance;
/**
 * GET /attendance/me?month=YYYY-MM — ການເຂົ້າວຽກຂອງຕົນເອງ (app): ພະນັກງານ, ຈຸດສະແກນ (company = ສາຂາຂອງຕົນ ຫຼື ສຳນັກງານໃຫຍ່:
 * ພິກັດ, ໄລຍະ, ເວລາຂອງມື້ນີ້ຕາມກະ), ມື້ນີ້, ແຖວຂອງເດືອນ, ສະຖານະ ແລະ ກະຂອງແຕ່ລະມື້ ແລະ ສະຫຼຸບ.
 * today = ມື້ເຮັດວຽກທີ່ກຳລັງຢູ່ (ກະກາງຄືນທີ່ຍັງບໍ່ອອກ = ມື້ວານ) — app ໃຊ້ຕັດສິນປຸ່ມ ເຂົ້າ / ອອກ.
 * schedule = ເວລາ ແລະ ວັນພັກປະຈຳອາທິດຂອງຕົນ (ກະປະຈຳ / ພັກໝູນ N ມື້ຕາມຕາຕະລາງ), week = ຈັນ–ອາທິດ ຂອງອາທິດນີ້ຕາມຕາຕະລາງກະ
 * (app: ໂປຣໄຟລ໌ ແລະ ເຄື່ອງແບບປະຈຳວັນ — ມື້ພັກທີ່ປ່ຽນທຸກອາທິດ)
 */
const getMyAttendance = async (req, res) => {
    try {
        const self = await (0, exports.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const { employee } = self;
        const emp = employee;
        const month = String(req.query.month ?? "");
        const period = workCalendar_1.PERIOD.test(month) ? month : (0, workCalendar_1.currentPeriod)();
        const { start, end, dates } = (0, workCalendar_1.monthOf)(period);
        const today = (0, workCalendar_1.todayLao)();
        const monday = (0, moment_1.default)(today, "YYYY-MM-DD").isoWeekday(1);
        const week = Array.from({ length: 7 }, (_, i) => monday.clone().add(i, "day").format("YYYY-MM-DD"));
        // ຈຸດສະແກນອ່ານພ້ອມກັບສ່ວນອື່ນ (ບໍລິສັດ + ເປີດສາຂາບໍ່ — ຈຳໄວ້)
        const zonesOf = async () => {
            const [company, { useBranches }] = await Promise.all([(0, workCalendar_1.findCompany)(), (0, workSchedule_1.hrFeatures)()]);
            return company ? (0, workSchedule_1.scanZonesOf)(emp, company, useBranches) : null;
        };
        const [company, settings, rowsById, sched, active, zones] = await Promise.all([
            (0, workCalendar_1.findCompany)(),
            (0, payrollRules_1.loadPayrollSettings)(),
            (0, workCalendar_1.attendanceByEmployee)([employee._uuid], start, end),
            (0, workSchedule_1.loadSchedule)(week[0] < start ? week[0] : start, week[6] > end ? week[6] : end, [employee._uuid]),
            activeDayOf(employee, (0, workCalendar_1.nowLao)()),
            zonesOf(),
        ]);
        const rows = rowsById.get(employee._uuid) ?? new Map();
        const { stats, states, plans } = (0, workSchedule_1.monthStatsOf)(emp, rows, dates, sched, today, settings.late_grace_minutes);
        const zone = zones?.own ?? null;
        const { plan } = active;
        // ມື້ນີ້ສະແກນຫຼາຍຊ່ວງ: ຊ່ວງຂອງມື້ (ລວມທີ່ສະແກນແລ້ວ) ແລະ ການສະແກນຄັ້ງຕໍ່ໄປ — app ໃຊ້ຕັ້ງປຸ່ມ ເຂົ້າ / ອອກ
        const multi = (0, exports.multiPartDay)(plan, active.row);
        const todayParts = multi ? (0, dayParts_1.mergeParts)((0, workSchedule_1.blocksOf)(plan), active.row) : null;
        const nextScan = todayParts ? (0, dayParts_1.nextScanOf)(todayParts, (0, workCalendar_1.minutesSince)(active.date, (0, workCalendar_1.nowLao)().toDate()) ?? 0) : null;
        const usual = (0, workSchedule_1.usualScheduleOf)(sched, emp, today);
        const noScan = (0, workCalendar_1.noScanOf)(emp);
        res.status(200).json({
            employee: employeeRef(employee),
            company: company && {
                name_la: company.name_la,
                name_en: company.name_en,
                // ຈຸດສະແກນຂອງຕົນ (ສາຂາ ຫຼື ສຳນັກງານໃຫຍ່) — app ລຸ້ນເກົ່າອ່ານຈາກນີ້
                latitude: zone?.latitude ?? null,
                longitude: zone?.longitude ?? null,
                scan_radius: zone?.scan_radius ?? company.scan_radius,
                // ຕ້ອງສະແກນ QR ທີ່ຕິດໄວ້ນຳ (app ເປີດກ້ອງກ່ອນສົ່ງ /attendance/scan)
                require_qr: zone?.require_qr ?? false,
                work_start: plan.rules.start,
                work_end: plan.rules.end,
                break_start: plan.rules.breakStart,
                break_end: plan.rules.breakEnd,
                days_off: (0, workSchedule_1.baseRulesOf)(sched, emp).daysOff,
            },
            // ສາຂາ (ບໍລິສັດເປີດສາຂາ): ສາຂາຂອງຕົນ ແລະ ທຸກຈຸດທີ່ສະແກນໄດ້
            branch: sched.useBranches && zone ? (0, workSchedule_1.publicZone)(zone) : null,
            zones: sched.useBranches && zones ? zones.allowed.map(workSchedule_1.publicZone) : null,
            today: {
                date: active.date,
                workday: plan.workday,
                holiday: plan.holiday,
                shift: plan.shift,
                overnight: plan.rules.overnight,
                record: selfAttendance(active.row, noScan),
                // ລາເຄິ່ງມື້ມື້ນີ້: ເຄິ່ງທີ່ລາ + ເວລາທີ່ຕ້ອງມາວຽກ
                half: (0, workCalendar_1.halfRefOf)(plan.rules, active.row),
                extra: plan.extra,
                // ຄົນທີ່ບໍ່ຕ້ອງສະແກນ ບໍ່ມີມາຊ້າ / ອອກກ່ອນ (ຄື record)
                parts: todayParts?.map((p, i) => ({ ...(0, dayParts_1.partRef)(p, i, active.date), ...(noScan ? { late_minutes: 0, early_minutes: 0 } : {}) })) ?? null,
                next_scan: nextScan && todayParts
                    ? { type: nextScan.type, part: nextScan.index, again: nextScan.again, label: (0, dayParts_1.partLabel)(todayParts, nextScan.index) }
                    : null,
            },
            schedule: {
                work_start: usual.rules.start,
                work_end: usual.rules.end,
                break_start: usual.rules.breakStart,
                break_end: usual.rules.breakEnd,
                days_off: usual.rules.daysOff,
                weekly_off: usual.weeklyOff,
                shift: usual.shift,
                uses_shifts: sched.useShifts,
            },
            week: week.map((date) => {
                const p = (0, workSchedule_1.planOf)(sched, emp, date);
                return { date, workday: p.workday, holiday: p.holiday, shift: p.shift, extra: p.extra };
            }),
            period,
            days: dates.map((date, i) => ({
                date,
                workday: plans[i].workday,
                holiday: plans[i].holiday,
                shift: plans[i].shift,
                extra: plans[i].extra,
                // ຊ່ວງທີ່ຕ້ອງສະແກນ (ກະແບ່ງ / ກະເພີ່ມ) — app ໃຫ້ເລືອກຊ່ວງຕອນແຈ້ງລືມສະແກນ; 1 ຊ່ວງ = null
                blocks: (0, workSchedule_1.blocksOf)(plans[i]).length > 1 && !(0, workCalendar_1.halfOf)(rows.get(date)) ? (0, workSchedule_1.blocksOf)(plans[i]).map(dayParts_1.blockRef) : null,
                state: states[i],
                record: selfAttendance(rows.get(date), noScan),
                half: (0, workCalendar_1.halfRefOf)(plans[i].rules, rows.get(date)),
            })),
            summary: stats,
            // ນາທີຜ່ອນຜັນ — ມາຊ້າ/ອອກກ່ອນບໍ່ເກີນນີ້ບໍ່ນັບ (ໜ້າເວັບພື້ນທີ່ຂອງຂ້ອຍ)
            grace: settings.late_grace_minutes,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my attendance");
    }
};
exports.getMyAttendance = getMyAttendance;
const countStates = (states) => states.reduce((acc, state) => ({ ...acc, [state]: (acc[state] ?? 0) + 1 }), {});
/**
 * POST /attendance/daily { date?, branch_id? } — ທຸກຄົນທີ່ເປັນພະນັກງານໃນວັນນັ້ນ + ແຖວການເຂົ້າວຽກ + ສະຖານະ + ກະຂອງມື້; ບໍ່ສົ່ງ = ມື້ນີ້.
 * branch_id: ວ່າງ = ທຸກແຫ່ງ, 0 = ສຳນັກງານໃຫຍ່, N = ສາຂາ (ສະເພາະບໍລິສັດທີ່ເປີດສາຂາ)
 */
const getDailyAttendance = async (req, res) => {
    try {
        const date = (0, bansiHelpers_1.toDateOnly)(req.body?.date) ?? (0, workCalendar_1.todayLao)();
        const today = (0, workCalendar_1.todayLao)();
        const [settings, employees, sched, locked] = await Promise.all([
            (0, payrollRules_1.loadPayrollSettings)(),
            employee_1.default.findAll({ include: employeeInclude, order: [["emp_code", "ASC"]] }),
            (0, workSchedule_1.loadSchedule)(date, date),
            paidPeriod(date),
        ]);
        const branch = branchFilterOf(req.body?.branch_id, sched);
        const workday = (0, workCalendar_1.isWorkday)(date, sched.base, sched.holidays);
        const staff = employees.filter((e) => (0, workCalendar_1.employedOn)(e, date) && inBranch(branch, e));
        const [rows, lookups] = await Promise.all([(0, workCalendar_1.attendanceByEmployee)(staff.map((e) => e._uuid), date, date), lookupsOf(sched)]);
        const data = staff.map((e) => {
            const row = rows.get(e._uuid)?.get(date);
            const plan = (0, workSchedule_1.planOf)(sched, e, date);
            return {
                employee: employeeRef(e),
                record: (0, exports.presentAttendance)(row),
                half: (0, workCalendar_1.halfRefOf)(plan.rules, row),
                plan: planRef(plan),
                state: (0, workCalendar_1.dayStateOf)(date, plan.workday, true, row, today, settings.late_grace_minutes, (0, workCalendar_1.noScanOf)(e)),
            };
        });
        res.status(200).json({
            date,
            workday,
            holiday: sched.holidays.get(date) ?? null,
            work_start: sched.base.start,
            work_end: sched.base.end,
            break_start: sched.base.breakStart,
            break_end: sched.base.breakEnd,
            grace: settings.late_grace_minutes,
            locked,
            ...lookups,
            data,
            summary: { total: data.length, ...countStates(data.map((d) => d.state)) },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting daily attendance");
    }
};
exports.getDailyAttendance = getDailyAttendance;
/**
 * POST /attendance/monthly { month?, branch_id? } — ຕາຕະລາງເດືອນ: ທຸກຄົນທີ່ເປັນພະນັກງານຢ່າງໜ້ອຍ 1 ມື້ໃນເດືອນ,
 * ສະຖິຕິ + ສະຖານະແຕ່ລະມື້ (states ລຽງຕາມ days) + ກະຂອງແຕ່ລະມື້ (shift_ids — ບໍລິສັດທີ່ເປີດກະ)
 */
const getMonthlyAttendance = async (req, res) => {
    try {
        const month = String(req.body?.month ?? "");
        // ເດືອນ = ຮອບເງິນເດືອນ (ວັນຕັດຮອບ — payCycle): ສິ່ງທີ່ HR ເຫັນ = ສິ່ງທີ່ຖືກຫັກ/ຈ່າຍ
        const cycle = async () => {
            const period = workCalendar_1.PERIOD.test(month) ? month : await (0, payCycle_1.currentPayrollPeriod)();
            const range = await (0, payCycle_1.cycleOf)(period);
            return { period, ...range, sched: await (0, workSchedule_1.loadSchedule)(range.start, range.end) };
        };
        const [{ period, start, end, dates, sched }, settings, employees, lockedOn] = await Promise.all([
            cycle(),
            (0, payrollRules_1.loadPayrollSettings)(),
            employee_1.default.findAll({ include: employeeInclude, order: [["emp_code", "ASC"]] }),
            (0, payCycle_1.lockedDateChecker)(),
        ]);
        const today = (0, workCalendar_1.todayLao)();
        const lockedDates = dates.filter((d) => !!lockedOn(d));
        const locked = lockedDates.length === dates.length;
        const branch = branchFilterOf(req.body?.branch_id, sched);
        const staff = employees.filter((e) => dates.some((d) => (0, workCalendar_1.employedOn)(e, d)) && inBranch(branch, e));
        const [rows, lookups] = await Promise.all([(0, workCalendar_1.attendanceByEmployee)(staff.map((e) => e._uuid), start, end), lookupsOf(sched)]);
        const data = staff.map((e) => {
            const own = rows.get(e._uuid) ?? new Map();
            const { stats, states, plans } = (0, workSchedule_1.monthStatsOf)(e, own, dates, sched, today, settings.late_grace_minutes);
            // ລາເຄິ່ງມື້ (1 ເຊົ້າ | 2 ບ່າຍ, 0 = ບໍ່ແມ່ນ) ລຽງຕາມ days — ສົ່ງສະເພາະຄົນທີ່ມີ
            const halves = dates.map((d) => (0, workCalendar_1.halfOf)(own.get(d)));
            return {
                employee: employeeRef(e),
                stats,
                states,
                ...(halves.some(Boolean) ? { halves } : {}),
                ...(sched.useShifts ? { shift_ids: plans.map((p) => p.shift?._uuid ?? null) } : {}),
                // ກະເພີ່ມຂອງແຕ່ລະມື້ — ສົ່ງສະເພາະຄົນທີ່ມີ
                ...(plans.some((p) => p.extra) ? { extra_ids: plans.map((p) => p.extra?._uuid ?? null) } : {}),
            };
        });
        res.status(200).json({
            period,
            start,
            end,
            today,
            locked_dates: lockedDates,
            work_start: sched.base.start,
            work_end: sched.base.end,
            break_start: sched.base.breakStart,
            break_end: sched.base.breakEnd,
            grace: settings.late_grace_minutes,
            locked,
            ...lookups,
            days: dates.map((date) => ({ date, workday: (0, workCalendar_1.isWorkday)(date, sched.base, sched.holidays), holiday: sched.holidays.get(date) ?? null })),
            data,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting monthly attendance");
    }
};
exports.getMonthlyAttendance = getMonthlyAttendance;
/**
 * POST /attendance/records { employee_id, month? } — ແຖວການເຂົ້າວຽກຂອງຄົນດຽວໃນເດືອນ (ລາຍລະອຽດ: ເວລາ, ໄລຍະຫ່າງ, ກະ, ສາຂາ, ໝາຍເຫດ)
 */
const getEmployeeAttendance = async (req, res) => {
    try {
        const employeeId = Number(req.body?.employee_id);
        const month = String(req.body?.month ?? "");
        const cycle = async () => {
            const period = workCalendar_1.PERIOD.test(month) ? month : await (0, payCycle_1.currentPayrollPeriod)();
            const range = await (0, payCycle_1.cycleOf)(period);
            return { period, ...range, sched: await (0, workSchedule_1.loadSchedule)(range.start, range.end, [employeeId]) };
        };
        const [employee, { period, start, end, dates, sched }] = await Promise.all([
            Number.isInteger(employeeId) ? employee_1.default.findByPk(employeeId, { include: employeeInclude }) : null,
            cycle(),
        ]);
        if (!employee) {
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        const today = (0, workCalendar_1.todayLao)();
        const [settings, rowsById, lockedOn, lookups] = await Promise.all([
            (0, payrollRules_1.loadPayrollSettings)(),
            (0, workCalendar_1.attendanceByEmployee)([employeeId], start, end),
            (0, payCycle_1.lockedDateChecker)(),
            lookupsOf(sched),
        ]);
        const locked = dates.every((d) => !!lockedOn(d));
        const rows = rowsById.get(employeeId) ?? new Map();
        const { stats, states, plans } = (0, workSchedule_1.monthStatsOf)(employee, rows, dates, sched, today, settings.late_grace_minutes);
        const base = (0, workSchedule_1.baseRulesOf)(sched, employee);
        res.status(200).json({
            period,
            start,
            end,
            locked,
            employee: employeeRef(employee),
            work_start: base.start,
            work_end: base.end,
            break_start: base.breakStart,
            break_end: base.breakEnd,
            grace: settings.late_grace_minutes,
            ...lookups,
            days: dates.map((date, i) => ({
                date,
                workday: plans[i].workday,
                holiday: plans[i].holiday,
                plan: planRef(plans[i]),
                state: states[i],
                record: (0, exports.presentAttendance)(rows.get(date)),
                half: (0, workCalendar_1.halfRefOf)(plans[i].rules, rows.get(date)),
                locked: !!lockedOn(date),
            })),
            summary: stats,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting employee attendance");
    }
};
exports.getEmployeeAttendance = getEmployeeAttendance;
/**
 * POST /attendance/save { employee_id, work_date, status, check_in?, check_out?, parts?, note? } — HR ບັນທຶກ/ແກ້ໄຂແທນ
 * (1 ແຖວ ຕໍ່ ຄົນ ຕໍ່ ມື້). ມາວຽກ = ຕ້ອງມີເວລາເຂົ້າ "HH:mm" (ເວລາອອກບໍ່ບັງຄັບ ແຕ່ຕ້ອງຫຼັງເວລາເຂົ້າ — ກະຂ້າມທ່ຽງຄືນ:
 * ເວລາອອກກ່ອນເວລາເຂົ້າ = ມື້ຖັດໄປ); ລາພັກ = ບໍ່ມີເວລາ.
 * ມື້ທີ່ມີຫຼາຍຊ່ວງ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ): parts = [{ s, e, extra, check_in?, check_out? }] — ເວລາຂອງແຕ່ລະຊ່ວງ
 * (s / e / extra ຂອງຊ່ວງຈາກ plan.blocks ຫຼື record.parts), ຢ່າງໜ້ອຍ 1 ຊ່ວງຕ້ອງມີເວລາເຂົ້າ
 */
const saveAttendance = async (req, res) => {
    try {
        const body = req.body || {};
        const employeeId = Number(body.employee_id);
        const date = (0, bansiHelpers_1.toDateOnly)(body.work_date);
        const status = Number(body.status);
        const fail = (message) => res.status(400).json({ message });
        const employee = Number.isInteger(employeeId) ? await employee_1.default.findByPk(employeeId) : null;
        if (!employee)
            return fail("ບໍ່ພົບພະນັກງານ");
        if (!date)
            return fail("ວັນທີບໍ່ຖືກຕ້ອງ");
        if (date > (0, workCalendar_1.todayLao)())
            return fail("ວັນທີຕ້ອງບໍ່ເກີນມື້ນີ້");
        if (!(0, workCalendar_1.employedOn)(employee, date))
            return fail("ວັນທີນີ້ ພະນັກງານຍັງບໍ່ໄດ້ເຂົ້າວຽກ ຫຼື ລາອອກແລ້ວ");
        if (!workCalendar_1.ATTENDANCE_STATUSES.includes(status))
            return fail("ສະຖານະບໍ່ຖືກຕ້ອງ");
        if (await paidPeriod(date))
            return fail(lockedMessage(date));
        const plan = (0, workSchedule_1.planOf)(await (0, workSchedule_1.loadSchedule)(date, date, [employeeId]), employee, date);
        const row = await attendance_1.default.findOne({ where: { employee_id: employeeId, work_date: date } });
        const note = String(body.note ?? "").trim().slice(0, 255) || null;
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        // ມື້ຫຼາຍຊ່ວງ: ເວລາເຂົ້າ-ອອກ ມາເປັນລາຍຊ່ວງ (partsFromInput ກວດເອງ) — ບໍ່ມີ check_in / check_out ຂອງມື້
        if (status === workCalendar_1.PRESENT && Array.isArray(body.parts) && (0, exports.multiPartDay)(plan, row)) {
            const parts = (0, exports.partsFromInput)((0, dayParts_1.mergeParts)((0, workSchedule_1.blocksOf)(plan), row), body.parts, date);
            if (typeof parts === "string")
                return fail(parts);
            const values = {
                ...(0, dayParts_1.summaryOf)((0, dayParts_1.withLateEarly)(parts, date, plan.workday)),
                half_leave: null, half_leave_status: null,
                status, source: workCalendar_1.BY_HR, shift_id: plan.shift?._uuid ?? null, note, updatedbyid: actor,
            };
            const saved = row
                ? await row.update({ ...values, updatedAt: new Date() })
                : await attendance_1.default.create({ employee_id: employeeId, work_date: date, ...values });
            await (0, payrollController_1.syncDraftPayrollForDates)([date], [employeeId]);
            res.status(200).json({ message: "Successfully saved attendance", data: (0, exports.presentAttendance)(saved) });
            return;
        }
        const inText = String(body.check_in ?? "").trim();
        const outText = String(body.check_out ?? "").trim();
        const nextDay = status === workCalendar_1.PRESENT && !!outText && (0, workCalendar_1.outIsNextDay)(plan.rules, inText, outText);
        if (status === workCalendar_1.PRESENT) {
            if (!workCalendar_1.HHMM.test(inText))
                return fail("ກະລຸນາປ້ອນເວລາເຂົ້າວຽກ (HH:mm)");
            if (outText && !workCalendar_1.HHMM.test(outText))
                return fail("ເວລາອອກວຽກບໍ່ຖືກຕ້ອງ (HH:mm)");
            if (outText && outText <= inText && !nextDay)
                return fail("ເວລາອອກວຽກຕ້ອງຫຼັງເວລາເຂົ້າວຽກ");
        }
        // ເວລາເທົ່າເດີມ = ຮັກສາເວລາຈິງຂອງການສະແກນ (ວິນາທີ), ພິກັດ ແລະ ສາຂາໄວ້
        const cleared = (prefix) => ({
            [`${prefix}_latitude`]: null, [`${prefix}_longitude`]: null, [`${prefix}_distance`]: null, [`${prefix}_accuracy`]: null, [`${prefix}_branch_id`]: null,
        });
        const keep = (current, text, prefix) => {
            if (!text)
                return { [`check_${prefix}`]: null, ...cleared(prefix) };
            if (current && (0, workCalendar_1.clockOf)(current) === text)
                return { [`check_${prefix}`]: current };
            return { [`check_${prefix}`]: (0, workCalendar_1.atWorkDay)(date, text, prefix === "out" && nextDay), ...cleared(prefix) };
        };
        const times = status === workCalendar_1.PRESENT
            ? { ...keep(row?.check_in, inText, "in"), ...keep(row?.check_out, outText, "out") }
            : { ...keep(null, "", "in"), ...keep(null, "", "out") };
        // ມື້ລາເຄິ່ງມື້: ບັນທຶກມາວຽກ = ເຄິ່ງທີ່ລາຍັງຢູ່ (ທຽບເວລາສະເພາະເຄິ່ງທີ່ມາວຽກ); ບັນທຶກລາພັກ = ລາທັງມື້ (ລຶບເຄິ່ງມື້ອອກ)
        const half = status === workCalendar_1.PRESENT ? (0, workCalendar_1.halfOf)(row) : 0;
        const values = {
            ...times,
            ...(status === workCalendar_1.PRESENT ? (0, workCalendar_1.lateEarlyOf)(plan.rules, date, times.check_in, times.check_out, plan.workday, half) : { late_minutes: 0, early_minutes: 0 }),
            ...(half ? {} : { half_leave: null, half_leave_status: null }),
            // 1 ຊ່ວງ (ຫຼື ລາພັກ) — ລຶບຊ່ວງເກົ່າອອກ
            parts: null,
            status,
            source: workCalendar_1.BY_HR,
            shift_id: plan.shift?._uuid ?? null,
            note,
            updatedbyid: actor,
        };
        const saved = row
            ? await row.update({ ...values, updatedAt: new Date() })
            : await attendance_1.default.create({ employee_id: employeeId, work_date: date, ...values });
        await (0, payrollController_1.syncDraftPayrollForDates)([date], [employeeId]);
        res.status(200).json({ message: "Successfully saved attendance", data: (0, exports.presentAttendance)(saved) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving attendance");
    }
};
exports.saveAttendance = saveAttendance;
/**
 * ເວລາທີ່ HR / ຄຳຮ້ອງປ້ອນໃຫ້ແຕ່ລະຊ່ວງ ([{ s, e, extra, check_in?, check_out? }] — "HH:mm") → ຊ່ວງໃໝ່ (ຍັງບໍ່ຄິດຊ້າ/ກ່ອນ).
 * ເວລາເທົ່າເດີມ = ຮັກສາເວລາຈິງຂອງການສະແກນ ແລະ ພິກັດ; ຊ່ວງທີ່ບໍ່ສົ່ງມາ = ຄືເກົ່າ. ຜິດ = ຂໍ້ຄວາມ error
 */
const partsFromInput = (current, input, date) => {
    const parts = current.map((p) => ({ ...p }));
    for (const item of input) {
        const index = parts.findIndex((p) => p.s === Number(item?.s) && p.e === Number(item?.e) && p.extra === !!item?.extra);
        if (index < 0)
            return "ຊ່ວງເວລາບໍ່ກົງກັບກະຂອງມື້ນີ້ — ໂຫຼດໜ້າໃໝ່ແລ້ວລອງອີກຄັ້ງ";
        const p = parts[index];
        const label = (0, dayParts_1.partLabel)(parts, index);
        const inText = String(item?.check_in ?? "").trim();
        const outText = String(item?.check_out ?? "").trim();
        if (inText && !workCalendar_1.HHMM.test(inText))
            return `${label}: ເວລາເຂົ້າບໍ່ຖືກຕ້ອງ (HH:mm)`;
        if (outText && !workCalendar_1.HHMM.test(outText))
            return `${label}: ເວລາອອກບໍ່ຖືກຕ້ອງ (HH:mm)`;
        if (outText && !inText)
            return `${label}: ປ້ອນເວລາເຂົ້າກ່ອນ`;
        const inMin = inText ? (0, dayParts_1.dayMinutesOf)(inText, p) : null;
        const outMin = outText ? (0, dayParts_1.dayMinutesOf)(outText, p) : null;
        if (inMin !== null && outMin !== null && outMin <= inMin)
            return `${label}: ເວລາອອກຕ້ອງຫຼັງເວລາເຂົ້າ`;
        if (!(inText && (0, workCalendar_1.clockOf)(p.in) === inText)) {
            Object.assign(p, { in: inMin === null ? null : (0, dayParts_1.atDayMinutes)(date, inMin).toISOString(), ...placeOf("in") });
        }
        if (!(outText && (0, workCalendar_1.clockOf)(p.out) === outText)) {
            Object.assign(p, { out: outMin === null ? null : (0, dayParts_1.atDayMinutes)(date, outMin).toISOString(), ...placeOf("out") });
        }
    }
    if (!parts.some((p) => p.in))
        return "ກະລຸນາປ້ອນເວລາເຂົ້າວຽກຢ່າງໜ້ອຍ 1 ຊ່ວງ";
    return parts;
};
exports.partsFromInput = partsFromInput;
/** ລຶບພິກັດ / ສາຂາ ຂອງການສະແກນເຂົ້າ ຫຼື ອອກ (HR ປ່ຽນເວລາ) */
const placeOf = (prefix) => ({
    [`${prefix}_latitude`]: dayParts_1.NO_PLACE.latitude, [`${prefix}_longitude`]: dayParts_1.NO_PLACE.longitude,
    [`${prefix}_distance`]: dayParts_1.NO_PLACE.distance, [`${prefix}_branch_id`]: dayParts_1.NO_PLACE.branch_id,
});
/** DELETE /attendance/:id — ລຶບແຖວ (ມື້ເຮັດວຽກທີ່ບໍ່ມີແຖວ = ຂາດວຽກ) */
const deleteAttendance = async (req, res) => {
    try {
        const row = await attendance_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບຂໍ້ມູນການເຂົ້າວຽກ" });
            return;
        }
        if (await paidPeriod(String(row.work_date))) {
            res.status(400).json({ message: lockedMessage(String(row.work_date)) });
            return;
        }
        await row.destroy();
        await (0, payrollController_1.syncDraftPayrollForDates)([String(row.work_date)], [Number(row.employee_id)]);
        res.status(200).json({ message: "Successfully deleted attendance" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting attendance");
    }
};
exports.deleteAttendance = deleteAttendance;
// ================= ວັນພັກລັດຖະການ
/** GET /holiday/fetch?year=YYYY — ບໍ່ສົ່ງ = ປີນີ້ */
const getHolidays = async (req, res) => {
    try {
        const year = /^\d{4}$/.test(String(req.query.year ?? "")) ? String(req.query.year) : (0, workCalendar_1.nowLao)().format("YYYY");
        const data = await holiday_1.default.findAll({
            where: { holiday_date: { [sequelize_1.Op.between]: [`${year}-01-01`, `${year}-12-31`] } },
            order: [["holiday_date", "ASC"]],
        });
        res.status(200).json({ data, year });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting holidays");
    }
};
exports.getHolidays = getHolidays;
/**
 * GET /holiday/me?year=YYYY — ວັນພັກລັດຖະການສຳລັບ app ມືຖື: ວັນພັກຂອງປີ (workday = ກົງມື້ເຮັດວຽກ, ບໍ່ແມ່ນວັນພັກປະຈຳອາທິດ)
 * + ຈຳນວນວັນພັກຂອງແຕ່ລະປີທີ່ HR ບັນທຶກໄວ້
 */
const getMyHolidays = async (req, res) => {
    try {
        const self = await (0, exports.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const today = (0, workCalendar_1.todayLao)();
        const year = /^\d{4}$/.test(String(req.query.year ?? "")) ? String(req.query.year) : today.slice(0, 4);
        const yearOf = (0, sequelize_1.fn)("YEAR", (0, sequelize_1.col)("holiday_date"));
        const [rows, years, sched] = await Promise.all([
            holiday_1.default.findAll({
                where: { holiday_date: { [sequelize_1.Op.between]: [`${year}-01-01`, `${year}-12-31`] } },
                attributes: ["_uuid", "holiday_date", "name", "kind"],
                order: [["holiday_date", "ASC"]],
                raw: true,
            }),
            holiday_1.default.findAll({
                attributes: [[yearOf, "year"], [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("_uuid")), "total"]],
                group: [yearOf],
                order: [[yearOf, "DESC"]],
                raw: true,
            }),
            (0, workSchedule_1.loadSchedule)(today, today, [self.employee._uuid]),
        ]);
        const { rules } = (0, workSchedule_1.usualScheduleOf)(sched, self.employee);
        const data = rows.map((r) => {
            const date = String(r.holiday_date);
            return {
                _uuid: r._uuid,
                holiday_date: date,
                name: r.name,
                kind: Number(r.kind) || 1, // 1 ທາງການ, 2 ບໍ່ເປັນທາງການ (ບໍລິສັດປະກາດພັກເອງ)
                workday: !rules.daysOff.includes((0, moment_1.default)(date, "YYYY-MM-DD").day()),
            };
        });
        res.status(200).json({
            year,
            today,
            days_off: rules.daysOff,
            data,
            summary: {
                total: data.length,
                on_workdays: data.filter((d) => d.workday).length,
                upcoming: data.filter((d) => d.holiday_date >= today).length,
            },
            years: years.map((y) => ({ year: Number(y.year), total: Number(y.total) || 0 })),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my holidays");
    }
};
exports.getMyHolidays = getMyHolidays;
/** ປະເພດວັນພັກ — 1 ທາງການ (ລັດຖະການ, ບັນທຶກມື້ລະລາຍການ), 2 ບໍ່ເປັນທາງການ (ບໍລິສັດປະກາດເອງ, ເລືອກເປັນຊ່ວງວັນທີ) */
const HOLIDAY_OFFICIAL = 1;
const HOLIDAY_COMPANY = 2;
const HOLIDAY_KINDS = [HOLIDAY_OFFICIAL, HOLIDAY_COMPANY];
/**
 * POST /holiday/create { items: [{ holiday_date, name, kind }] } — ບັນທຶກຫຼາຍວັນພ້ອມກັນ (ເຊັ່ນ ຄັດລອກວັນພັກຈາກປີກ່ອນ);
 * ວັນທີຕ້ອງບໍ່ຊ້ຳກັນ ແລະ ບໍ່ຊ້ຳກັບທີ່ມີແລ້ວ — ຜິດລາຍການດຽວ ບໍ່ບັນທຶກຈັກລາຍການ
 */
const createHoliday = async (req, res) => {
    try {
        const raw = Array.isArray(req.body?.items) ? req.body.items : [];
        if (!raw.length) {
            res.status(400).json({ message: "ກະລຸນາເພີ່ມວັນພັກຢ່າງໜ້ອຍ 1 ວັນ" });
            return;
        }
        if (raw.length > 100) {
            res.status(400).json({ message: "ບັນທຶກໄດ້ເທື່ອລະບໍ່ເກີນ 100 ວັນ" });
            return;
        }
        const items = [];
        for (const item of raw) {
            const date = (0, bansiHelpers_1.toDateOnly)(item?.holiday_date);
            const name = String(item?.name ?? "").trim().slice(0, 150);
            const kind = Number(item?.kind ?? 1);
            if (!HOLIDAY_KINDS.includes(kind)) {
                res.status(400).json({ message: "ປະເພດວັນພັກບໍ່ຖືກຕ້ອງ" });
                return;
            }
            if (!date) {
                res.status(400).json({ message: "ວັນທີບໍ່ຖືກຕ້ອງ" });
                return;
            }
            if (!name) {
                res.status(400).json({ message: `ກະລຸນາປ້ອນຊື່ວັນພັກ ວັນທີ ${(0, moment_1.default)(date).format("DD/MM/YYYY")}` });
                return;
            }
            if (items.some((x) => x.holiday_date === date)) {
                res.status(400).json({ message: `ວັນທີ ${(0, moment_1.default)(date).format("DD/MM/YYYY")} ຊ້ຳກັນໃນລາຍການ` });
                return;
            }
            items.push({ holiday_date: date, name, kind });
        }
        // ວັນພັກປ່ຽນມື້ເຮັດວຽກ — ມື້ທີ່ຢູ່ໃນຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ ປ່ຽນບໍ່ໄດ້ (ຄືກັບການແກ້ການເຂົ້າວຽກ)
        const lockedOn = await (0, payCycle_1.lockedDateChecker)();
        const lockedDate = items.map((x) => x.holiday_date).find((d) => lockedOn(d));
        if (lockedDate) {
            res.status(400).json({ message: lockedMessage(lockedDate) });
            return;
        }
        const taken = await holiday_1.default.findOne({ where: { holiday_date: items.map((x) => x.holiday_date) } });
        if (taken) {
            res.status(400).json({ message: `ວັນທີ ${(0, moment_1.default)(taken.holiday_date).format("DD/MM/YYYY")} ເປັນວັນພັກຢູ່ແລ້ວ` });
            return;
        }
        const createdbyid = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const data = await holiday_1.default.bulkCreate(items.map((x) => ({ ...x, createdbyid })));
        await (0, payrollController_1.syncDraftPayrollForDates)(items.map((x) => x.holiday_date));
        // ແຈ້ງພະນັກງານທຸກຄົນ
        const today = (0, workCalendar_1.todayLao)();
        const sorted = [...items].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
        const dayText = (d) => (0, moment_1.default)(d).format("DD/MM/YYYY");
        // ທາງການ: ສະເພາະວັນທີ່ຍັງບໍ່ຮອດ, ເພີ່ມຫຼາຍວັນພ້ອມກັນ (ເຊັ່ນ ທັງປີ) ແຈ້ງເທື່ອດຽວ
        const official = sorted.filter((x) => x.kind === HOLIDAY_OFFICIAL && x.holiday_date >= today);
        if (official.length) {
            await (0, notificationController_1.notifyAllWorking)({
                type: "holiday",
                title: official.length === 1 ? `ວັນພັກ: ${official[0].name} 🏖️` : `ເພີ່ມວັນພັກໃໝ່ ${official.length} ວັນ 🏖️`,
                body: official.length === 1
                    ? `ວັນທີ ${dayText(official[0].holiday_date)} ບໍລິສັດພັກວຽກ`
                    : official.slice(0, 5).map((x) => `${dayText(x.holiday_date)} ${x.name}`).join("\n") + (official.length > 5 ? "\n…" : ""),
                ref: `holiday:${official[0].holiday_date.slice(0, 4)}`,
                createdbyid,
            });
        }
        // ບໍ່ເປັນທາງການ (ບໍລິສັດປະກາດເອງ): ແຈ້ງທັນທີທີ່ບັນທຶກ ທຸກວັນທີ (ເດັ້ງຂຶ້ນຈໍມືຖື) — ແຕ່ລະຊ່ວງ:
        // ມື້ຕິດກັນ ຊື່ດຽວກັນ = ຊ່ວງດຽວ (ເຊັ່ນ ໄປທ່ຽວ 04–05/05)
        const runs = [];
        for (const x of sorted.filter((h) => h.kind === HOLIDAY_COMPANY)) {
            const last = runs[runs.length - 1];
            if (last && last.name === x.name && (0, moment_1.default)(last.end).add(1, "day").format("YYYY-MM-DD") === x.holiday_date) {
                last.end = x.holiday_date;
                last.days++;
            }
            else {
                runs.push({ name: x.name, start: x.holiday_date, end: x.holiday_date, days: 1 });
            }
        }
        for (const run of runs) {
            await (0, notificationController_1.notifyAllWorking)({
                type: "holiday",
                title: `ບໍລິສັດປະກາດພັກ: ${run.name} 🎉`,
                body: run.days === 1
                    ? `ວັນທີ ${dayText(run.start)} ພະນັກງານທຸກຄົນພັກວຽກ`
                    : `ວັນທີ ${dayText(run.start)} – ${dayText(run.end)} (${run.days} ມື້) ພະນັກງານທຸກຄົນພັກວຽກ`,
                ref: `holiday:${run.start}`,
                createdbyid,
                push: true,
            });
        }
        res.status(200).json({ message: "Successfully created holidays", data });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating holiday");
    }
};
exports.createHoliday = createHoliday;
/** DELETE /holiday/:id */
const deleteHoliday = async (req, res) => {
    try {
        const row = await holiday_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບວັນພັກ" });
            return;
        }
        if (await paidPeriod(String(row.holiday_date))) {
            res.status(400).json({ message: lockedMessage(String(row.holiday_date)) });
            return;
        }
        await row.destroy();
        await (0, payrollController_1.syncDraftPayrollForDates)([String(row.holiday_date)]);
        res.status(200).json({ message: "Successfully deleted holiday" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting holiday");
    }
};
exports.deleteHoliday = deleteHoliday;
