"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cycleText = exports.lastLockedCycle = exports.lockedPeriodOn = exports.lockedDateChecker = exports.payrollPeriodsOf = exports.currentPayrollPeriod = exports.payrollPeriodOf = exports.payrollPeriodResolver = exports.cycleOf = exports.datesBetween = exports.cycleEndOf = exports.loadCutoff = exports.prevPeriod = exports.nextPeriod = void 0;
const moment_1 = __importDefault(require("moment"));
const payroll_1 = __importStar(require("../../models/payroll"));
const payrollRules_1 = require("./payrollRules");
const workCalendar_1 = require("./workCalendar");
/**
 * ຮອບເງິນເດືອນ (ວັນຕັດຮອບ — ຕັ້ງຢູ່ ຕັ້ງຄ່າເງິນເດືອນ, ຕໍ່ບໍລິສັດ):
 * ເງິນເດືອນເດືອນ M = ມື້ຖັດຈາກວັນຕັດຮອບຂອງເດືອນ M-1 ຫາ ວັນຕັດຮອບຂອງເດືອນ M (ຊື່ຕາມເດືອນທີ່ຮອບສິ້ນສຸດ).
 * ວັນຕັດຮອບ 0 (ຄ່າຕັ້ງຕົ້ນ) ຫຼື ເກີນຈຳນວນມື້ຂອງເດືອນ = ທ້າຍເດືອນ (ເດືອນປະຕິທິນ). ຕົວຢ່າງ ຕັດ 25: ເງິນເດືອນ 12/2026 =
 * 26/11–25/12 — ຂາດວຽກ 27/12 ຫັກໃນເງິນເດືອນ 01/2027.
 *
 * ໃບເງິນເດືອນເກັບ start_date / end_date ຂອງມັນ: ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ ໃຊ້ວັນທີທີ່ເກັບ (ປ່ຽນວັນຕັດຮອບພາຍຫຼັງບໍ່ກະທົບ),
 * ໃບຮ່າງ / ຍັງບໍ່ສ້າງ ໃຊ້ສູດປັດຈຸບັນ ແຕ່ເລີ່ມຖັດຈາກວັນສິ້ນຮອບຂອງໃບເດືອນກ່ອນທີ່ສົ່ງ/ຈ່າຍແລ້ວ — ບໍ່ຊ້ອນ ບໍ່ຂາດມື້.
 * ໃບເກົ່າທີ່ບໍ່ມີວັນທີ = ເດືອນປະຕິທິນ.
 * ໃບເງິນເດືອນແຍກຕາມສະກຸນ (ຫຼາຍໃບຕໍ່ເດືອນ) ໃຊ້ຮອບດຽວກັນ; ຮອບລັອກເມື່ອໃບໃດໜຶ່ງຂອງເດືອນສົ່ງ / ຈ່າຍແລ້ວ (ລັອກທັງຮອບ — ບໍ່ແຍກສະກຸນ)
 */
const DAY = "YYYY-MM-DD";
const monthStart = (period) => `${period}-01`;
const monthEnd = (period) => (0, moment_1.default)(`${period}-01`, DAY).endOf("month").format(DAY);
const nextPeriod = (period) => (0, moment_1.default)(`${period}-01`, DAY).add(1, "month").format("YYYY-MM");
exports.nextPeriod = nextPeriod;
const prevPeriod = (period) => (0, moment_1.default)(`${period}-01`, DAY).subtract(1, "month").format("YYYY-MM");
exports.prevPeriod = prevPeriod;
const addDays = (date, days) => (0, moment_1.default)(date, DAY).add(days, "day").format(DAY);
/** ວັນຕັດຮອບຂອງບໍລິສັດ (0 = ທ້າຍເດືອນ) */
const loadCutoff = async (t) => Number((await (0, payrollRules_1.payrollSetting)(t))?.cutoff_day) || 0;
exports.loadCutoff = loadCutoff;
/** ວັນສິ້ນຮອບຂອງເດືອນ period ຕາມວັນຕັດຮອບ */
const cycleEndOf = (period, cutoff) => {
    const first = (0, moment_1.default)(`${period}-01`, DAY);
    const days = first.daysInMonth();
    return first.date(cutoff > 0 && cutoff < days ? cutoff : days).format(DAY);
};
exports.cycleEndOf = cycleEndOf;
const datesBetween = (start, end) => {
    const dates = [];
    for (let d = start; d <= end; d = addDays(d, 1))
        dates.push(d);
    return dates;
};
exports.datesBetween = datesBetween;
const rangeOf = (row) => ({
    period: String(row.period),
    start: row.start_date ? String(row.start_date) : monthStart(String(row.period)),
    end: row.end_date ? String(row.end_date) : monthEnd(String(row.period)),
});
/** ໃບເງິນເດືອນທີ່ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍແລ້ວ ພ້ອມຮອບຂອງມັນ (ລັອກ: ແກ້ຂໍ້ມູນ HR ໃນຮອບນີ້ບໍ່ໄດ້) */
const lockedRanges = async (t) => (await payroll_1.default.findAll({ where: { status: payroll_1.PAYROLL_LOCKED }, attributes: ["period", "start_date", "end_date"], raw: true, transaction: t }))
    .map(rangeOf);
/** ຮອບຂອງໃບເງິນເດືອນ period — ເບິ່ງຄຳອະທິບາຍເທິງສຸດ */
const cycleOf = async (period, t, cutoff) => {
    // ໃບທີ່ລັອກຂອງເດືອນ (ສະກຸນໃດກໍ່ໄດ້), ວັນຕັດຮອບ ແລະ ໃບເດືອນກ່ອນທີ່ລັອກ ອ່ານພ້ອມກັນ (ມີໃບລັອກ = ບໍ່ໃຊ້ສອງອັນຫຼັງ)
    const [row, cut, prev] = await Promise.all([
        payroll_1.default.findOne({ where: { period, status: payroll_1.PAYROLL_LOCKED }, attributes: ["period", "status", "start_date", "end_date"], raw: true, transaction: t }),
        cutoff ?? (0, exports.loadCutoff)(t),
        payroll_1.default.findOne({
            where: { period: (0, exports.prevPeriod)(period), status: payroll_1.PAYROLL_LOCKED }, attributes: ["period", "start_date", "end_date"], raw: true, transaction: t,
        }),
    ]);
    if (row) {
        const { start, end } = rangeOf(row);
        return { start, end, dates: (0, exports.datesBetween)(start, end) };
    }
    const end = (0, exports.cycleEndOf)(period, cut);
    const formulaStart = addDays((0, exports.cycleEndOf)((0, exports.prevPeriod)(period), cut), 1);
    const start = prev ? addDays(rangeOf(prev).end, 1) : formulaStart;
    // ກັນກໍລະນີແປກ (ຮອບກ່ອນສິ້ນສຸດຫຼັງວັນສິ້ນຮອບນີ້) — ຢ່າງໜ້ອຍ 1 ມື້
    const safeStart = start > end ? end : start;
    return { start: safeStart, end, dates: (0, exports.datesBetween)(safeStart, end) };
};
exports.cycleOf = cycleOf;
/**
 * ຕົວແປງ ວັນທີ → ເງິນເດືອນເດືອນໃດ (ໂຫຼດວັນຕັດຮອບ ແລະ ໃບທີ່ລັອກເທື່ອດຽວ ໃຊ້ຫຼາຍວັນທີ):
 * ຢູ່ໃນຮອບຂອງໃບທີ່ສົ່ງ/ຈ່າຍແລ້ວ = ໃບນັ້ນ; ບໍ່ດັ່ງນັ້ນ ຕາມສູດ (ຫຼັງວັນຕັດຮອບ = ເດືອນຖັດໄປ); ເດືອນນັ້ນລັອກແລ້ວ ແຕ່ຮອບຂອງມັນ
 * ຈົບກ່ອນວັນທີນີ້ (ປ່ຽນວັນຕັດຮອບພາຍຫຼັງ) = ເດືອນຖັດໄປ
 */
const payrollPeriodResolver = async (t) => {
    const [cutoff, locked] = await Promise.all([(0, exports.loadCutoff)(t), lockedRanges(t)]);
    return (date) => {
        const hit = locked.find((r) => r.start <= date && date <= r.end);
        if (hit)
            return hit.period;
        const month = date.slice(0, 7);
        let period = date > (0, exports.cycleEndOf)(month, cutoff) ? (0, exports.nextPeriod)(month) : month;
        for (let i = 0; i < 24 && locked.some((r) => r.period === period && r.end < date); i++)
            period = (0, exports.nextPeriod)(period);
        return period;
    };
};
exports.payrollPeriodResolver = payrollPeriodResolver;
/** ເງິນເດືອນເດືອນໃດ ທີ່ວັນທີນີ້ຢູ່ໃນຮອບ */
const payrollPeriodOf = async (date, t) => (await (0, exports.payrollPeriodResolver)(t))(date);
exports.payrollPeriodOf = payrollPeriodOf;
/** ເງິນເດືອນເດືອນຂອງມື້ນີ້ (ເດືອນທີ່ສ້າງໃບໄດ້ຫຼ້າສຸດ) */
const currentPayrollPeriod = (t) => (0, exports.payrollPeriodOf)((0, workCalendar_1.todayLao)(), t);
exports.currentPayrollPeriod = currentPayrollPeriod;
/** ຫຼາຍວັນທີ → ເດືອນເງິນເດືອນ (ບໍ່ຊ້ຳ) */
const payrollPeriodsOf = async (dates, t) => {
    const of = await (0, exports.payrollPeriodResolver)(t);
    return [...new Set(dates.map(of))];
};
exports.payrollPeriodsOf = payrollPeriodsOf;
/** ຕົວກວດ ວັນທີ → ເດືອນເງິນເດືອນທີ່ລັອກ (ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍແລ້ວ) ທີ່ຄຸມວັນທີນັ້ນ, ບໍ່ລັອກ = null */
const lockedDateChecker = async (t) => {
    const locked = await lockedRanges(t);
    return (date) => locked.find((r) => r.start <= date && date <= r.end)?.period ?? null;
};
exports.lockedDateChecker = lockedDateChecker;
/** ວັນທີນີ້ຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວບໍ່ — ຄືນເດືອນເງິນເດືອນນັ້ນ ຫຼື null */
const lockedPeriodOn = async (date, t) => (await (0, exports.lockedDateChecker)(t))(date);
exports.lockedPeriodOn = lockedPeriodOn;
/** ວັນສຸດທ້າຍຂອງຮອບທີ່ລັອກຫຼ້າສຸດ (ວັນທີມີຜົນຂອງເງິນເດືອນ / ເງິນອຸດໜູນ ຕ້ອງຫຼັງວັນນີ້) — ບໍ່ມີ = null */
const lastLockedCycle = async (t) => {
    const locked = await lockedRanges(t);
    return locked.reduce((last, r) => (!last || r.end > last.end ? r : last), null);
};
exports.lastLockedCycle = lastLockedCycle;
/** "26/11/2026 – 25/12/2026" */
const cycleText = (start, end) => `${(0, moment_1.default)(start).format("DD/MM/YYYY")} – ${(0, moment_1.default)(end).format("DD/MM/YYYY")}`;
exports.cycleText = cycleText;
