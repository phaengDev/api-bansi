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
exports.leavingByEmployee = exports.leaveLeftAtExit = exports.severanceOf = exports.monthsWorked = exports.RESIGN_KIND_SHORT = exports.RESIGN_KIND_NAMES = exports.RESIGN_KINDS = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const resignation_1 = __importStar(require("../../models/resignation"));
const leaveController_1 = require("./leaveController");
const payCurrency_1 = require("./payCurrency");
/**
 * ກົດການລາອອກ — ເຫດຜົນ, ເງິນຊົດເຊີຍ ແລະ ມື້ລາພັກທີ່ຈ່າຍຄືນ (ໃຊ້ທັງຟອມລາອອກ ແລະ ການຄິດເງິນເດືອນ):
 * - ເງິນຊົດເຊີຍ = ເງິນເດືອນພື້ນຖານເດືອນສຸດທ້າຍ × % ຕາມເຫດຜົນ (ຕັ້ງຄ່າຂອງບໍລິສັດ) × ເດືອນທີ່ເຮັດວຽກ (ເຕັມເດືອນ, ວັນເຂົ້າວຽກ → ມື້ສຸດທ້າຍ)
 * - ມື້ລາພັກທີ່ເຫຼືອ = ສິດເຕັມປີ × ເດືອນທີ່ເປັນພະນັກງານໃນປີທີ່ອອກ ÷ 12 − ໃຊ້ແລ້ວ − ລໍຖ້າອະນຸມັດ (ປັດລົງເປັນເຄິ່ງມື້);
 *   ປະເພດລາບໍ່ຈຳກັດ = 0; ບໍລິສັດບໍ່ຈ່າຍຄືນ = 0. ເງິນ = ຄ່າແຮງຕໍ່ມື້ຂອງໃບເງິນເດືອນ × ມື້ (payrollRules.computeLine)
 */
exports.RESIGN_KINDS = [1, 2, 3, 4, 5, 6];
exports.RESIGN_KIND_NAMES = {
    1: "ລາອອກເອງ",
    2: "ໝົດສັນຍາ",
    3: "ເລີກຈ້າງ (ຂາດຄວາມສາມາດ / ສຸຂະພາບ / ຫຼຸດພະນັກງານ)",
    4: "ເລີກຈ້າງ ບໍ່ມີເຫດຜົນພຽງພໍ",
    5: "ໄລ່ອອກ (ຜິດວິໄນ)",
    6: "ອື່ນໆ",
};
/** ຊື່ສັ້ນ (ປ້າຍ / ແຈ້ງເຕືອນ) */
exports.RESIGN_KIND_SHORT = {
    1: "ລາອອກ", 2: "ໝົດສັນຍາ", 3: "ເລີກຈ້າງ", 4: "ເລີກຈ້າງ", 5: "ໄລ່ອອກ", 6: "ອອກວຽກ",
};
/** ເດືອນທີ່ເຮັດວຽກເຕັມເດືອນ ຈາກວັນເຂົ້າວຽກ ຫາ ມື້ສຸດທ້າຍ (ລວມມື້ສຸດທ້າຍ); ບໍ່ມີວັນເຂົ້າວຽກ = 0 */
const monthsWorked = (startDate, lastDay) => {
    if (!startDate)
        return 0;
    const start = (0, moment_1.default)(String(startDate), "YYYY-MM-DD");
    const after = (0, moment_1.default)(lastDay, "YYYY-MM-DD").add(1, "day");
    if (!start.isValid() || !after.isAfter(start))
        return 0;
    return Math.max(0, Math.floor(after.diff(start, "months", true) + 1e-9));
};
exports.monthsWorked = monthsWorked;
/** ເງິນຊົດເຊີຍຕາມສູດ (ປັດຕາມທົດສະນິຍົມຂອງສະກຸນ) */
const severanceOf = (base, rate, months, decimals) => Math.max(0, (0, payCurrency_1.roundMoney)((Number(base) || 0) * ((Number(rate) || 0) / 100) * (Number(months) || 0), decimals));
exports.severanceOf = severanceOf;
/** ເດືອນທີ່ເປັນພະນັກງານໃນປີທີ່ອອກ (ນັບເດືອນທີ່ເລີ່ມ ແລະ ເດືອນທີ່ອອກ) */
const monthsInLeavingYear = (startDate, lastDay) => {
    const year = lastDay.slice(0, 4);
    const start = String(startDate ?? "");
    const from = start.slice(0, 4) === year ? Number(start.slice(5, 7)) : start && start.slice(0, 4) > year ? 13 : 1;
    return Math.max(0, Number(lastDay.slice(5, 7)) - from + 1);
};
/** ປັດລົງເປັນເຄິ່ງມື້ */
const halfDown = (days) => Math.max(0, Math.floor(days * 2 + 1e-9) / 2);
/**
 * ມື້ລາພັກທີ່ເຫຼືອ ຕອນອອກ ຂອງຫຼາຍຄົນ — asks = ຄົນ + ມື້ສຸດທ້າຍ + ວັນເຂົ້າວຽກ; typeId = ປະເພດລາທີ່ຈ່າຍຄືນ.
 * ຄືນ Map(employee_id, { days, entitled, used, pending, full }) — full null = ປະເພດບໍ່ຈຳກັດ (ບໍ່ຈ່າຍຄືນ)
 */
const leaveLeftAtExit = async (asks, typeId) => {
    const result = new Map();
    if (!typeId || !asks.length)
        return result;
    const balances = await (0, leaveController_1.leaveBalances)(asks.map((a) => ({ employeeId: a.employeeId, year: a.lastDay.slice(0, 4) })));
    for (const ask of asks) {
        const row = (await balances(ask.employeeId, ask.lastDay.slice(0, 4))).find((r) => r._uuid === typeId);
        const full = row?.full_per_year === null || row?.full_per_year === undefined ? null : Number(row.full_per_year);
        if (!row || full === null || !(full > 0)) {
            result.set(ask.employeeId, { days: 0, entitled: 0, used: Number(row?.used) || 0, pending: Number(row?.pending) || 0, full: row ? full : 0 });
            continue;
        }
        const entitled = Math.round(((full * monthsInLeavingYear(ask.startDate, ask.lastDay)) / 12) * 10) / 10;
        const used = Number(row.used) || 0;
        const pending = Number(row.pending) || 0;
        result.set(ask.employeeId, { days: halfDown(entitled - used - pending), entitled, used, pending, full });
    }
    return result;
};
exports.leaveLeftAtExit = leaveLeftAtExit;
/**
 * ຄົນທີ່ອອກໃນຮອບ start–end → Map(employee_id, Leaving). ມື້ລາຈ່າຍຄືນ: HR ແກ້ເອງ = ຕາມນັ້ນ, ບໍ່ດັ່ງນັ້ນ ຄິດຕອນນີ້ (ລາພັກລ່າສຸດ)
 * ເມື່ອບໍລິສັດເລືອກຈ່າຍຄືນ (ບໍ່ເລືອກ = 0)
 */
const leavingByEmployee = async (ids, start, end, settings, t) => {
    const result = new Map();
    if (!ids.length)
        return result;
    const rows = await resignation_1.default.findAll({
        where: { employee_id: { [sequelize_1.Op.in]: ids }, status: { [sequelize_1.Op.in]: [resignation_1.RESIGN_APPROVED, resignation_1.RESIGN_DONE] }, last_day: { [sequelize_1.Op.between]: [start, end] } },
        include: [{ association: "employee", attributes: ["start_date"] }],
        order: [["last_day", "DESC"], ["_uuid", "DESC"]],
        transaction: t,
    });
    const latest = new Map();
    for (const row of rows)
        if (!latest.has(Number(row.employee_id)))
            latest.set(Number(row.employee_id), row);
    const typeId = settings.leave_payout ? settings.leave_payout_type_id : null;
    const auto = [...latest.values()].filter((r) => Number(r.leave_manual) !== 1);
    const left = await (0, exports.leaveLeftAtExit)(auto.map((r) => ({ employeeId: Number(r.employee_id), lastDay: String(r.last_day), startDate: r.employee?.start_date })), typeId);
    for (const [id, row] of latest) {
        const manual = Number(row.leave_manual) === 1;
        result.set(id, {
            resignation_id: row._uuid,
            last_day: String(row.last_day),
            currency_id: Number(row.currency_id) || null,
            severance: Number(row.severance_amount) || 0,
            // HR ແກ້ມື້ເອງ = ຈ່າຍຕາມນັ້ນ (ເຖິງບໍລິສັດບໍ່ໄດ້ເລືອກຈ່າຍຄືນທົ່ວໄປ)
            leave_days: manual ? Math.max(0, Number(row.leave_days) || 0) : left.get(id)?.days ?? 0,
        });
    }
    return result;
};
exports.leavingByEmployee = leavingByEmployee;
