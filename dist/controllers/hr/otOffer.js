"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.offdayOtOffer = exports.kindOfSpan = exports.OT_TIMING_AFTER = exports.OT_TIMING_BEFORE = exports.OT_KIND_NAMES = void 0;
const sequelize_1 = require("sequelize");
const overtime_1 = __importDefault(require("../../models/overtime"));
const overtimeRequest_1 = require("../../models/overtimeRequest");
const payrollRules_1 = require("./payrollRules");
const workCalendar_1 = require("./workCalendar");
/**
 * ສ່ວນນ້ອຍຂອງຄຳຂໍ OT ທີ່ໃຊ້ຮ່ວມກັນ (ແຍກໄຟລ໌ — attendanceController ເອີ້ນຕອນສະແກນ ໂດຍບໍ່ import ວົນກັບ otRequestController):
 * ຊື່ປະເພດ OT, ຂໍລ່ວງໜ້າ / ແຈ້ງຫຼັງເຮັດ, ປະເພດ OT ຈາກມື້ + ເວລາ, ແລະ ຄຳຖາມ "ແຈ້ງ OT ບໍ່?" ຫຼັງສະແກນອອກໃນມື້ພັກ
 */
exports.OT_KIND_NAMES = {
    1: "ມື້ເຮັດວຽກ",
    2: "ມື້ເຮັດວຽກ ກາງຄືນ",
    3: "ວັນພັກ",
    4: "ວັນພັກ ກາງຄືນ",
};
/** timing ຂອງຄຳຂໍ: 1 ຂໍລ່ວງໜ້າ (ຍັງບໍ່ຈົບເວລາ OT ຕອນສົ່ງ), 2 ແຈ້ງຫຼັງເຮັດ */
exports.OT_TIMING_BEFORE = 1;
exports.OT_TIMING_AFTER = 2;
/** ຊ່ວງກາງຄືນຕາມກົດໝາຍແຮງງານ 22:00–05:00 — ນາທີນັບແຕ່ 00:00 ຂອງມື້ OT (ຄືນນີ້ ແລະ ຄືນຖັດໄປ) */
const NIGHTS = [[0, 300], [1320, 1740], [2760, 3180]];
/** ປະເພດ OT: ມື້ເຮັດວຽກ / ວັນພັກ × ກາງເວັນ / ກາງຄືນ (ເກີນເຄິ່ງໜຶ່ງຂອງເວລາຢູ່ໃນ 22:00–05:00 = ກາງຄືນ) */
const kindOfSpan = (workday, from, to) => {
    const night = NIGHTS.reduce((n, [a, b]) => n + Math.max(0, Math.min(to, b) - Math.max(from, a)), 0);
    const isNight = night * 2 > to - from;
    return workday ? (isNight ? 2 : 1) : (isNight ? 4 : 3);
};
exports.kindOfSpan = kindOfSpan;
/**
 * ສະແກນອອກໃນມື້ພັກ → app ຖາມ "ແຈ້ງ OT ບໍ່?" ພ້ອມເວລາເຂົ້າ-ອອກ: ສະເພາະບໍລິສັດທີ່ເປີດໃຫ້ຂໍ OT ແລະ ມື້ນັ້ນຍັງບໍ່ມີ OT / ຄຳຂໍ OT.
 * null = ບໍ່ຖາມ
 */
const offdayOtOffer = async (employeeId, date, checkIn, checkOut) => {
    try {
        if (!checkIn || !checkOut)
            return null;
        const [settings, ot, asked] = await Promise.all([
            (0, payrollRules_1.loadPayrollSettings)(),
            overtime_1.default.count({ where: { employee_id: employeeId, work_date: date } }),
            overtimeRequest_1.OvertimeRequest.count({ where: { employee_id: employeeId, work_date: date, status: { [sequelize_1.Op.in]: [1, 2] } } }),
        ]);
        if (!settings.ot_request_enabled || ot || asked)
            return null;
        const start = (0, workCalendar_1.clockOf)(checkIn);
        const end = (0, workCalendar_1.clockOf)(checkOut);
        return start && end && start !== end ? { work_date: date, start_time: start, end_time: end } : null;
    }
    catch (error) {
        console.error("offdayOtOffer", error);
        return null;
    }
};
exports.offdayOtOffer = offdayOtOffer;
