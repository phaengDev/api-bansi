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
exports.getPayrollTaxReport = exports.getPayrollForAccounting = exports.returnPayroll = exports.recallPayroll = exports.submitPayroll = exports.unpayPayroll = exports.payPayroll = exports.getPayrollExpenseDefault = exports.deletePayroll = exports.deletePayrollLine = exports.updatePayrollLine = exports.previewPayrollLine = exports.syncDraftPayrolls = exports.syncDraftPayrollForDates = exports.syncDraftPayroll = exports.recalcPayroll = exports.createPayroll = exports.getPayrollCycle = exports.getPayroll = exports.getMyPayrollPreview = exports.getMyPayslips = exports.getPayrolls = exports.savePayrollSetting = exports.getPayrollSetting = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const payroll_1 = __importStar(require("../../models/payroll"));
const payrollLine_1 = __importDefault(require("../../models/payrollLine"));
const payrollSetting_1 = __importDefault(require("../../models/payrollSetting"));
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const journalHelpers_1 = require("../bansi/journalHelpers");
const expenseController_1 = require("../bansi/expenseController");
const expenseModel_1 = __importDefault(require("../../models/expenseModel"));
const accountMovement_1 = require("../bansi/accountMovement");
const glCore_1 = require("../bansi/glCore");
const glPosting_1 = require("../bansi/glPosting");
const payrollRules_1 = require("./payrollRules");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
const payTerms_1 = require("./payTerms");
const attendanceController_1 = require("./attendanceController");
const hrHelpers_1 = require("./hrHelpers");
const notificationController_1 = require("./notificationController");
const advanceController_1 = require("./advanceController");
const accountSettingController_1 = require("../bansi/accountSettingController");
const accountingDesk_1 = require("./accountingDesk");
const accountingAccess_1 = require("../../middleware/accountingAccess");
const userModel_1 = __importDefault(require("../../models/userModel"));
const payCycle_1 = require("./payCycle");
/**
 * ເງິນເດືອນປະຈຳເດືອນ: HR ສ້າງໃບ (ຄິດຈາກເງິນເດືອນພື້ນຖານ + ການເຂົ້າວຽກ) → ແກ້ລາຍຄົນ (ເງິນເພີ່ມ / ຫັກ / ປກສ / ອາກອນ)
 * → ສົ່ງໃຫ້ບັນຊີ (ລັອກ; HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ ພ້ອມເຫດຜົນ) → ບັນຊີຢືນຢັນຈ່າຍ (ເງິນອອກຈາກບັນຊີເງິນຄັງສະກຸນກີບ + ລົງບັນຊີຄູ່
 * + ຕັດຍອດເງິນເບີກລ່ວງໜ້າ) → ແຈ້ງພະນັກງານທຸກຄົນ. HR ບໍ່ແຕະເງິນ. ແກ້ໄຂໄດ້ສະເພາະໃບຮ່າງ; ຍົກເລີກການຈ່າຍ (ບັນຊີ) = ກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ".
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ (companyHasAccounting): HR ກົດຈ່າຍຈາກໃບຮ່າງ ຈົບເລີຍ (payByHr) — ບໍ່ມີບັນຊີເງິນຄັງ / ລົງບັນຊີ / ລາຍຈ່າຍ.
 * ໃບຮ່າງຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (syncDraftPayroll): ການເຂົ້າວຽກ, ລາພັກ, ວັນພັກ, OT, ເງິນເບີກ, ຂໍ້ມູນພະນັກງານ ແລະ ຕັ້ງຄ່າ
 */
const MONEY_FIELDS = ["allowance", "overtime", "bonus", "other_deduction", "advance_deduction", "absence_deduction", "late_deduction", "sso_employee", "sso_employer", "tax"];
/** ນະໂຍບາຍສະເພາະຄົນຂອງແຕ່ລະກຸ່ມການຫັກ (MODE_* ໃນ payrollRules) */
const MODE_FIELDS = ["deduction_mode", "sso_mode", "tax_mode"];
/** ຖັນທີ່ຜູ້ໃຊ້ປ້ອນ/ເລືອກເອງ — ຄິດໄລ່ໃໝ່ຈາກການເຂົ້າວຽກແລ້ວຍັງຢູ່ຄືເກົ່າ (overtime_mode: 1 ຈາກບັນທຶກ OT, 0 ປ້ອນເອງ; advance_mode: 1 ຕາມງວດ, 0 ປ້ອນເອງ) */
const MANUAL_FIELDS = [...MONEY_FIELDS, ...MODE_FIELDS, "overtime_mode", "advance_mode", "note"];
const periodText = (period) => (0, moment_1.default)(`${period}-01`).format("MM/YYYY");
const lineOrder = [[{ model: payrollLine_1.default, as: "lines" }, "emp_code", "ASC"]];
const NUMBER_FIELDS = [
    "total_base", "total_attendance_deduction", "total_additions", "total_gross", "total_sso_employee",
    "total_sso_employer", "total_tax", "total_other_deduction", "total_advance_deduction", "total_net",
];
const LINE_NUMBER_FIELDS = [
    "basic_salary", "base_pay", "absence_deduction", "late_deduction", "allowance", "overtime", "bonus", "gross",
    "sso_base", "sso_employee", "sso_employer", "taxable", "tax", "other_deduction", "advance_due", "advance_balance", "advance_deduction", "net",
    "ot_hours", "ot_weighted_hours", "ot_fixed_amount", "shift_allowance", "allowance_auto", "allowance_untaxed", "allowance_no_sso",
    // ມື້ທີ່ມີເຄິ່ງມື້ໄດ້ (DECIMAL — ລາ / ຂາດເຄິ່ງມື້)
    "present_days", "leave_days", "unpaid_days", "absent_days",
];
const numbers = (r, fields) => Object.fromEntries(fields.map((f) => [f, Number(r[f]) || 0]));
const json = (value) => {
    if (Array.isArray(value))
        return value;
    try {
        return value ? JSON.parse(String(value)) : null;
    }
    catch {
        return null;
    }
};
const presentLine = (row) => {
    const r = row.get ? row.get({ plain: true }) : row;
    return {
        ...r,
        ...numbers(r, LINE_NUMBER_FIELDS),
        prorated_base: r.prorated_base === null || r.prorated_base === undefined ? null : Number(r.prorated_base),
        // ເງິນອຸດໜູນແຕ່ລະປະເພດ ແລະ ຊ່ວງເງິນເດືອນ (ປ່ຽນກາງເດືອນ) — ສະລິບສະແດງລາຍການ
        allowance_items: json(r.allowance_items) ?? [],
        salary_segments: json(r.salary_segments),
    };
};
const present = (row) => {
    const r = row.get({ plain: true });
    return {
        ...r,
        ...numbers(r, NUMBER_FIELDS),
        lines: r.lines?.map(presentLine),
        /** ຮອບສິ້ນສຸດແລ້ວບໍ່ — ຍັງບໍ່ສິ້ນສຸດ ມື້ທີ່ຍັງບໍ່ຮອດບໍ່ນັບເປັນຂາດວຽກ (ໃບເກົ່າທີ່ບໍ່ມີວັນທີ = ເດືອນປະຕິທິນ) */
        complete: (r.end_date ? String(r.end_date) : (0, workCalendar_1.monthOf)(r.period).end) < (0, workCalendar_1.todayLao)(),
    };
};
const findFull = (id, t) => payroll_1.default.findByPk(id, {
    include: [{ model: payrollLine_1.default, as: "lines" }, { ...journalHelpers_1.accountInclude, as: "account" }],
    order: lineOrder,
    transaction: t,
});
/** ພະແນກ / ຕຳແໜ່ງ / ທະນາຄານ — ສຳເນົາລົງແຖວເງິນເດືອນ */
const employeeInclude = [
    { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
    { model: bankModel_1.default, as: "bank", attributes: ["_uuid", "abbr", "name_la"] },
];
/** ພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນຂອງເດືອນ — ເຂົ້າວຽກກ່ອນ/ໃນເດືອນ ແລະ ຍັງເຮັດວຽກ ຫຼື ລາອອກໃນ/ຫຼັງເດືອນນັ້ນ */
/** ພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນຮອບ (ເຂົ້າວຽກກ່ອນ/ໃນຮອບ, ຍັງເຮັດວຽກ ຫຼື ອອກໃນ/ຫຼັງຮອບ) */
const eligibleEmployees = ({ start, end }, t) => {
    return employee_1.default.findAll({
        where: {
            [sequelize_1.Op.and]: [
                { [sequelize_1.Op.or]: [{ start_date: null }, { start_date: { [sequelize_1.Op.lte]: end } }] },
                { [sequelize_1.Op.or]: [{ work_status: workCalendar_1.WORKING }, { work_status: workCalendar_1.RESIGNED, end_date: { [sequelize_1.Op.gte]: start } }] },
            ],
        },
        include: employeeInclude,
        order: [["emp_code", "ASC"]],
        transaction: t,
    });
};
/**
 * ທຸກຢ່າງທີ່ຕ້ອງໃຊ້ຄິດເງິນເດືອນຂອງເດືອນ — ຮອບ (ວັນຕັດຮອບ: payCycle), ຕັ້ງຄ່າ, ເວລາເຮັດວຽກ (ບໍລິສັດ / ສາຂາ / ກະ / ຕາຕະລາງກະ), ວັນພັກ.
 * ການເຂົ້າວຽກ, ລາພັກ, OT ນັບສະເພາະມື້ໃນຮອບ
 */
const contextOf = async (period, t, employeeIds = null) => {
    const [cycle, settings] = await Promise.all([(0, payCycle_1.cycleOf)(period, t), (0, payrollRules_1.loadPayrollSettings)(t)]);
    return contextIn(cycle, settings, employeeIds, t);
};
/** context ເມື່ອຮູ້ຮອບ ແລະ ຕັ້ງຄ່າແລ້ວ — ໂຫຼດເວລາເຮັດວຽກ ແລະ ເງື່ອນໄຂເງິນເດືອນຂອງຮອບ (ໃຫ້ອ່ານຢ່າງອື່ນຂອງຮອບພ້ອມກັນໄດ້) */
const contextIn = async (cycle, settings, employeeIds = null, t) => {
    const [sched, terms] = await Promise.all([
        (0, workSchedule_1.loadSchedule)(cycle.start, cycle.end, employeeIds, t),
        (0, payTerms_1.loadPayTerms)(employeeIds, cycle.start, cycle.end, t),
    ]);
    return { ...cycle, settings, sched, terms, today: (0, workCalendar_1.todayLao)() };
};
/** ມື້ເຮັດວຽກທັງເດືອນຕາມເວລາຂອງບໍລິສັດ (ຫົວໃບເງິນເດືອນ — ແຕ່ລະຄົນນັບຕາມກະ/ສາຂາຂອງຕົນໃນແຖວ) */
const workdaysOf = (ctx) => ctx.dates.filter((d) => (0, workCalendar_1.isWorkday)(d, ctx.sched.base, ctx.sched.holidays)).length;
/**
 * ແຖວເງິນເດືອນຂອງພະນັກງານ: ສຳເນົາຂໍ້ມູນພະນັກງານ + ສະຖິຕິການເຂົ້າວຽກ + OT ແລະ ງວດເງິນເບີກຂອງເດືອນ + ຄ່າທີ່ປ້ອນເອງ (ຈາກແຖວເດີມ ຖ້າມີ)
 * → ຄິດໃໝ່ທັງແຖວ. ລາອອກແລ້ວ = ຫັກເງິນເບີກທີ່ຄ້າງທັງໝົດໃນເງິນເດືອນງວດນີ້ (ຫັກບໍ່ໝົດ HR ຮັບຄືນເງິນສົດ)
 */
const buildLine = (emp, attendance, ctx, existing, ot = payrollRules_1.NO_OVERTIME, advance = payrollRules_1.NO_ADVANCE) => {
    const { stats, plans, states } = (0, workSchedule_1.monthStatsOf)(emp, attendance, ctx.dates, ctx.sched, ctx.today, ctx.settings.late_grace_minutes);
    // ເງິນເດືອນ (ແບ່ງຕາມມື້ເມື່ອປ່ຽນກາງເດືອນ) + ເງິນອຸດໜູນຕາມປະເພດ
    const pay = (0, payTerms_1.monthPayOf)(emp, ctx.terms.timeline, ctx.terms.allowances, ctx.dates, plans, states, stats.workdays);
    const manual = existing
        ? Object.fromEntries(MANUAL_FIELDS.map((f) => [f, existing[f]]))
        : {
            ...Object.fromEntries(MONEY_FIELDS.map((f) => [f, 0])),
            ...Object.fromEntries(MODE_FIELDS.map((f) => [f, payrollRules_1.MODE_POLICY])),
            overtime_mode: payrollRules_1.MODE_POLICY,
            advance_mode: payrollRules_1.MODE_POLICY,
            note: null,
        };
    const snapshot = {
        employee_id: emp._uuid,
        emp_code: emp.emp_code,
        employee_name: [emp.first_name, emp.last_name].filter(Boolean).join(" "),
        department_name: emp.department?.depart_name ?? null,
        position_name: emp.position?.position_name ?? null,
        bank_name: emp.bank?.abbr ?? null,
        bank_account_no: emp.bank_account_no ?? null,
        bank_account_name: emp.bank_account_name ?? null,
        basic_salary: pay.basic_salary,
        prorated_base: pay.prorated_base,
        salary_segments: pay.salary_segments ? JSON.stringify(pay.salary_segments) : null,
        allowance_auto: pay.allowance_auto,
        allowance_untaxed: pay.allowance_untaxed,
        allowance_no_sso: pay.allowance_no_sso,
        allowance_items: pay.allowance_items.length ? JSON.stringify(pay.allowance_items) : null,
        workdays: stats.workdays,
        employed_days: stats.employed_days,
        present_days: stats.present_days,
        leave_days: stats.leave_days,
        unpaid_days: stats.unpaid_days,
        absent_days: stats.absent_days,
        late_days: stats.late_days,
        late_minutes: stats.late_minutes + stats.early_minutes,
        attendance_mode: Number(emp.attendance_mode) || 0,
        ot_hours: ot.hours,
        ot_weighted_hours: ot.weighted,
        ot_fixed_amount: ot.fixed,
        shift_days: stats.shift_days,
        shift_allowance: stats.shift_allowance,
        minutes_per_day: stats.minutes_per_day,
        advance_due: advanceDueOf(emp, advance),
        advance_balance: advance.balance,
    };
    return { ...snapshot, ...manual, ...(0, payrollRules_1.computeLine)({ ...snapshot, ...manual }, ctx.settings, stats.minutes_per_day) };
};
/** ງວດເງິນເບີກທີ່ຕ້ອງຫັກເດືອນນີ້ — ລາອອກແລ້ວ = ຍອດຄ້າງທັງໝົດ */
const advanceDueOf = (emp, advance) => (Number(emp.work_status) === workCalendar_1.RESIGNED ? advance.balance : advance.due);
/** ຄິດຍອດລວມຂອງໃບຈາກທຸກແຖວ */
const refreshTotals = async (payroll, t) => {
    const lines = await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
    const sum = (pick) => lines.reduce((n, l) => n + pick(l), 0);
    const n = (v) => Number(v) || 0;
    await payroll.update({
        employees: lines.length,
        total_base: sum((l) => n(l.base_pay)),
        total_attendance_deduction: sum((l) => n(l.absence_deduction) + n(l.late_deduction)),
        total_additions: sum((l) => n(l.allowance) + n(l.allowance_auto) + n(l.overtime) + n(l.shift_allowance) + n(l.bonus)),
        total_gross: sum((l) => n(l.gross)),
        total_sso_employee: sum((l) => n(l.sso_employee)),
        total_sso_employer: sum((l) => n(l.sso_employer)),
        total_tax: sum((l) => n(l.tax)),
        total_other_deduction: sum((l) => n(l.other_deduction)),
        total_advance_deduction: sum((l) => n(l.advance_deduction)),
        total_net: sum((l) => n(l.net)),
        updatedAt: new Date(),
    }, { transaction: t });
};
/** ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນ (ຕິກ "ບັນທຶກເປັນລາຍຈ່າຍ" ຕອນຈ່າຍ) */
const expenseOf = (payrollId) => expenseModel_1.default.findOne({ where: { payroll_id: payrollId }, attributes: ["_uuid", "number", "status"], include: [journalHelpers_1.subInclude] });
const reply = async (res, id, message) => {
    const saved = await findFull(id);
    res.status(200).json({ message, data: saved && { ...present(saved), expense: await expenseOf(id) } });
};
/** ໃບຮ່າງ (ລັອກແຖວ) — ບໍ່ພົບ / ສົ່ງໃຫ້ບັນຊີແລ້ວ / ຈ່າຍແລ້ວ = error */
const draftOf = async (id, t) => {
    const payroll = await payroll_1.default.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!payroll)
        return { code: 404, message: "ບໍ່ພົບໃບເງິນເດືອນ" };
    if (Number(payroll.status) === payroll_1.PAYROLL_SUBMITTED)
        return { code: 400, message: "ໃບເງິນເດືອນນີ້ສົ່ງໃຫ້ບັນຊີແລ້ວ — ດຶງຄືນກ່ອນຈຶ່ງແກ້ໄຂໄດ້" };
    if (Number(payroll.status) !== payroll_1.PAYROLL_DRAFT)
        return { code: 400, message: "ໃບເງິນເດືອນນີ້ຈ່າຍແລ້ວ — ຍົກເລີກການຈ່າຍກ່ອນຈຶ່ງແກ້ໄຂໄດ້" };
    return payroll;
};
/** ໃບທີ່ສົ່ງໃຫ້ບັນຊີ ລໍຖ້າຈ່າຍ (ລັອກແຖວ) */
const submittedOf = async (id, t) => {
    const payroll = await payroll_1.default.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!payroll)
        return { code: 404, message: "ບໍ່ພົບໃບເງິນເດືອນ" };
    if (Number(payroll.status) === payroll_1.PAYROLL_DRAFT)
        return { code: 400, message: "ໃບເງິນເດືອນນີ້ HR ຍັງບໍ່ໄດ້ສົ່ງໃຫ້ບັນຊີ" };
    if (Number(payroll.status) !== payroll_1.PAYROLL_SUBMITTED)
        return { code: 400, message: "ໃບເງິນເດືອນນີ້ຈ່າຍແລ້ວ" };
    return payroll;
};
const kip = (value) => `₭ ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;
/** ໃບນີ້ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍໄດ້ບໍ: ມີພະນັກງານ, ບໍ່ມີໃຜສຸດທິຕິດລົບ, ຍອດລວມ > 0 — ຄືນຂໍ້ຄວາມ ຫຼື null */
const payProblemOf = (payroll, lines) => {
    if (!lines.length)
        return "ໃບເງິນເດືອນນີ້ບໍ່ມີພະນັກງານ";
    const negative = lines.find((l) => Number(l.net) < 0);
    if (negative)
        return `${negative.emp_code} ${negative.employee_name}: ເງິນເດືອນສຸດທິຕິດລົບ`;
    return Number(payroll.total_net) > 0 ? null : "ຍອດເງິນເດືອນສຸດທິຕ້ອງຫຼາຍກວ່າ 0";
};
/**
 * ຮອບທີ່ຈະແຊ່ໄວ້ຕອນສົ່ງ / ຈ່າຍ — ຖ້າຮອບປັດຈຸບັນ (ວັນຕັດຮອບ / ໃບເດືອນກ່ອນ) ຕ່າງຈາກທີ່ຄິດໄວ້ ໃຫ້ຄິດໄລ່ໃໝ່ກ່ອນ
 * (ໃບຮ່າງເກົ່າທີ່ບໍ່ມີວັນທີ = ຄິດໄວ້ຕາມເດືອນປະຕິທິນ)
 */
const cycleToFreeze = async (payroll, t) => {
    const { start, end } = await (0, payCycle_1.cycleOf)(payroll.period, t);
    const computed = payroll.start_date ? { start: String(payroll.start_date), end: String(payroll.end_date) } : (0, workCalendar_1.monthOf)(payroll.period);
    if (start === computed.start && end === computed.end)
        return { start, end };
    return { error: `ຮອບເງິນເດືອນປ່ຽນເປັນ ${(0, payCycle_1.cycleText)(start, end)} — ກົດຄິດໄລ່ໃໝ່ກ່ອນ` };
};
/** ແຈ້ງພະນັກງານແຕ່ລະຄົນວ່າໂອນເງິນເດືອນແລ້ວ (ຫຼັງ commit — ແຈ້ງບໍ່ສຳເລັດ ບໍ່ກະທົບການຈ່າຍ) */
const notifyPaid = (payroll, lines, actor) => (0, notificationController_1.notify)(lines.map((l) => ({
    employee_id: Number(l.employee_id),
    type: "payroll",
    title: `ເງິນເດືອນ ${periodText(payroll.period)} ໂອນແລ້ວ 💰`,
    body: `ຍອດສຸດທິ ${kip(l.net)}${Number(l.advance_deduction) > 0 ? ` (ຫັກເງິນເບີກ ${kip(l.advance_deduction)})` : ""} — ເບິ່ງສະລິບເງິນເດືອນໄດ້ໃນແອັບ`,
    ref: `payroll:${payroll.period}`,
    createdbyid: actor,
    push: true,
})));
// ================= ຕັ້ງຄ່າ
/** GET /payroll/setting — ຕັ້ງຄ່າປັດຈຸບັນ (ຍັງບໍ່ເຄີຍບັນທຶກ = ຄ່າເລີ່ມຕົ້ນ) + ຄ່າເລີ່ມຕົ້ນ (ປຸ່ມ "ໃຊ້ຄ່າເລີ່ມຕົ້ນ") */
const getPayrollSetting = async (_req, res) => {
    try {
        // ສົ່ງຄ່າທີ່ຕັ້ງໄວ້ແທ້ (ບໍ່ແມ່ນຄ່າທີ່ໃຊ້ຄິດ) ບໍ່ດັ່ງນັ້ນບັນທຶກຈາກໜ້າຕັ້ງຄ່າ ຈະທັບ tax_enabled ເປັນ 0;
        // tax_locked = ບໍລິສັດແບບທຳມະດາ — ບໍ່ຫັກອາກອນລາຍໄດ້ (ໜ້າຕັ້ງຄ່າປິດສ່ວນອາກອນໄວ້)
        const [row, simple] = await Promise.all([(0, payrollRules_1.payrollSetting)(), (0, accountSettingController_1.isSimpleMode)()]);
        res.status(200).json({ data: (0, payrollRules_1.presentSettings)(row), defaults: payrollRules_1.DEFAULT_SETTINGS, tax_locked: simple });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll setting");
    }
};
exports.getPayrollSetting = getPayrollSetting;
/**
 * PUT /payroll/setting — ເປີດ/ປິດ (1/0): sso_enabled, tax_enabled, deduct_absent, deduct_late; ອັດຕາ 0–100%, ເພດານ/ເງິນເດືອນ ≥ 0,
 * ນາທີຜ່ອນຜັນ 0–120, ຂັ້ນອາກອນ (ເບິ່ງ parseBrackets), OT: ຊົ່ວໂມງຕໍ່ມື້ 1–24, ອັດຕາ ot_rate_* 0–1000%
 */
const savePayrollSetting = async (req, res) => {
    try {
        const body = req.body || {};
        const rate = (value) => {
            const n = Number(value);
            return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
        };
        const amount = (value) => {
            const n = Number(value);
            return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
        };
        const employeeRate = rate(body.sso_employee_rate);
        const employerRate = rate(body.sso_employer_rate);
        const cap = amount(body.sso_salary_cap);
        const otFree = amount(body.ot_tax_free_salary);
        const grace = Number(body.late_grace_minutes);
        const brackets = (0, payrollRules_1.parseBrackets)(body.tax_brackets);
        const fail = (message) => res.status(400).json({ message });
        if (employeeRate === null || employerRate === null)
            return fail("ອັດຕາປະກັນສັງຄົມຕ້ອງຢູ່ລະຫວ່າງ 0–100%");
        if (cap === null)
            return fail("ເພດານເງິນເດືອນຂອງປະກັນສັງຄົມບໍ່ຖືກຕ້ອງ");
        if (otFree === null)
            return fail("ເງິນເດືອນທີ່ຄ່າລ່ວງເວລາບໍ່ເສຍອາກອນ ບໍ່ຖືກຕ້ອງ");
        if (!Number.isInteger(grace) || grace < 0 || grace > 120)
            return fail("ນາທີຜ່ອນຜັນຕ້ອງຢູ່ລະຫວ່າງ 0–120");
        if (!brackets)
            return fail("ຂັ້ນອາກອນບໍ່ຖືກຕ້ອງ — ແຕ່ລະຂັ້ນຕ້ອງສູງກວ່າຂັ້ນກ່ອນ ແລະ ອັດຕາ 0–100%");
        const hoursPerDay = Number(body.ot_hours_per_day);
        if (!Number.isFinite(hoursPerDay) || hoursPerDay < 1 || hoursPerDay > 24)
            return fail("ຊົ່ວໂມງເຮັດວຽກຕໍ່ມື້ຕ້ອງຢູ່ລະຫວ່າງ 1–24");
        const otRate = (value) => {
            const n = Number(value);
            return Number.isFinite(n) && n >= 0 && n <= 1000 ? Math.round(n * 100) / 100 : null;
        };
        const otRates = {
            ot_rate_normal: otRate(body.ot_rate_normal),
            ot_rate_night: otRate(body.ot_rate_night),
            ot_rate_dayoff: otRate(body.ot_rate_dayoff),
            ot_rate_dayoff_night: otRate(body.ot_rate_dayoff_night),
        };
        if (Object.values(otRates).some((r) => r === null))
            return fail("ອັດຕາຄ່າລ່ວງເວລາຕ້ອງຢູ່ລະຫວ່າງ 0–1000%");
        const advancePercent = rate(body.advance_max_percent ?? payrollRules_1.DEFAULT_SETTINGS.advance_max_percent);
        if (advancePercent === null)
            return fail("ເພດານເບີກລ່ວງໜ້າຕ້ອງຢູ່ລະຫວ່າງ 0–100%");
        const advanceInstallments = Number(body.advance_max_installments ?? payrollRules_1.DEFAULT_SETTINGS.advance_max_installments);
        if (!Number.isInteger(advanceInstallments) || advanceInstallments < 1 || advanceInstallments > 36)
            return fail("ຈຳນວນງວດຜ່ອນເງິນເບີກຕ້ອງຢູ່ລະຫວ່າງ 1–36 ເດືອນ");
        const cutoff = Number(body.cutoff_day ?? 0);
        if (!Number.isInteger(cutoff) || cutoff < 0 || cutoff > 30)
            return fail("ວັນຕັດຮອບເງິນເດືອນຕ້ອງຢູ່ລະຫວ່າງ 1–30 (ຫຼື ທ້າຍເດືອນ)");
        const flag = (value) => (Number(value) === 1 || value === true ? 1 : 0);
        const values = {
            sso_enabled: flag(body.sso_enabled),
            sso_employee_rate: employeeRate,
            sso_employer_rate: employerRate,
            sso_salary_cap: cap,
            tax_enabled: flag(body.tax_enabled),
            tax_brackets: JSON.stringify(brackets),
            ot_tax_free_salary: otFree,
            late_grace_minutes: grace,
            deduct_absent: flag(body.deduct_absent),
            deduct_late: flag(body.deduct_late),
            ot_hours_per_day: Math.round(hoursPerDay * 100) / 100,
            ...otRates,
            advance_enabled: flag(body.advance_enabled ?? 1),
            advance_max_percent: advancePercent,
            advance_max_installments: advanceInstallments,
            budget_category_id: Number(body.budget_category_id) || null,
            cutoff_day: cutoff,
            updatedbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
        };
        const row = await (0, payrollRules_1.findPayrollSetting)();
        const saved = row ? await row.update({ ...values, updatedAt: new Date() }) : await payrollSetting_1.default.create(values);
        await (0, exports.syncDraftPayrolls)();
        res.status(200).json({ message: "Successfully saved payroll setting", data: (0, payrollRules_1.presentSettings)(saved) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving payroll setting");
    }
};
exports.savePayrollSetting = savePayrollSetting;
// ================= ໃບເງິນເດືອນ
/** POST /payroll/fetch { year? } — ໃບເງິນເດືອນ (ບໍ່ມີລາຍຄົນ) ໃໝ່ສຸດກ່ອນ; ບໍ່ສົ່ງປີ = ທັງໝົດ */
const getPayrolls = async (req, res) => {
    try {
        const year = String(req.body?.year ?? "");
        const where = /^\d{4}$/.test(year) ? { period: { [sequelize_1.Op.like]: `${year}-%` } } : {};
        const rows = await payroll_1.default.findAll({ where, order: [["period", "DESC"]], include: [{ ...journalHelpers_1.accountInclude, as: "account" }] });
        const payerIds = [...new Set(rows.map((r) => Number(r.paidbyid)).filter(Boolean))];
        const [current, settings, payers] = await Promise.all([
            (0, payCycle_1.currentPayrollPeriod)(),
            (0, payrollRules_1.loadPayrollSettings)(),
            payerIds.length ? userModel_1.default.findAll({ where: { user_uuid: payerIds }, attributes: ["user_uuid", "user_name"] }) : [],
        ]);
        const nameOf = new Map(payers.map((u) => [Number(u.user_uuid), u.user_name]));
        // cutoff_day: ໜ້າເວັບຄິດຮອບຂອງເດືອນທີ່ຍັງບໍ່ສ້າງໃບ (ໃບທີ່ມີແລ້ວມີ start_date / end_date ຂອງມັນ)
        const data = rows.map((r) => ({ ...present(r), paid_by: nameOf.get(Number(r.paidbyid)) ?? null }));
        res.status(200).json({ data, current_period: current, cutoff_day: settings.cutoff_day });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payrolls");
    }
};
exports.getPayrolls = getPayrolls;
/**
 * GET /payroll/me?year=YYYY — ສະລິບເງິນເດືອນຂອງຕົນເອງ (app ມືຖື, ບັນຊີຕ້ອງຜູກກັບພະນັກງານ): ສະເພາະໃບທີ່ຈ່າຍແລ້ວ
 * (ໃບຮ່າງຍອດຍັງປ່ຽນໄດ້), ເດືອນໃໝ່ສຸດກ່ອນ; ບໍ່ສົ່ງປີ = ທັງໝົດ. ແຕ່ລະແຖວມີ payroll { period, pay_date, … } ຕິດມາ
 */
const getMyPayslips = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const year = String(req.query.year ?? "");
        const [lines, company] = await Promise.all([
            payrollLine_1.default.findAll({
                where: { employee_id: self.employee._uuid },
                include: [{
                        model: payroll_1.default,
                        as: "payroll",
                        required: true,
                        where: { status: payroll_1.PAYROLL_PAID, ...(/^\d{4}$/.test(year) ? { period: { [sequelize_1.Op.like]: `${year}-%` } } : {}) },
                        attributes: ["_uuid", "period", "workdays", "number", "pay_date"],
                    }],
                order: [[{ model: payroll_1.default, as: "payroll" }, "period", "DESC"]],
            }),
            (0, workCalendar_1.findCompany)(),
        ]);
        res.status(200).json({
            data: lines.map(presentLine),
            company: company && { name_la: company.name_la, name_en: company.name_en, logo_url: (0, hrHelpers_1.companyLogoUrl)(company.logo) },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my payslips");
    }
};
exports.getMyPayslips = getMyPayslips;
/**
 * GET /payroll/me/preview?month=YYYY-MM — ກວດເງິນເດືອນຫຼວງໜ້າຂອງຕົນເອງ (app): ຄິດແບບດຽວກັບໃບເງິນເດືອນ (buildLine) ຈາກການເຂົ້າວຽກ
 * ເຖິງມື້ນີ້ — ມື້ເຮັດວຽກທີ່ຍັງບໍ່ຮອດ ນັບວ່າມາວຽກ. ມີໃບຮ່າງຂອງເດືອນແລ້ວ = ໃຊ້ເງິນເພີ່ມ/ຫັກທີ່ HR ປ້ອນໄວ້ (OT, ໂບນັດ, ຫັກອື່ນ…);
 * ຈ່າຍແລ້ວ = ແຖວຈິງ. status: "estimate" ຍັງບໍ່ມີໃບເງິນເດືອນ, "draft" HR ກຳລັງກວດ, "paid" ຈ່າຍແລ້ວ. ບໍ່ສົ່ງເດືອນ = ເດືອນນີ້
 */
const getMyPayrollPreview = async (req, res) => {
    try {
        const [self, current] = await Promise.all([(0, attendanceController_1.selfEmployee)(req, employeeInclude), (0, payCycle_1.currentPayrollPeriod)()]);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const month = String(req.query.month ?? "");
        const period = workCalendar_1.PERIOD.test(month) ? month : current;
        if (period > current) {
            res.status(400).json({ message: "ເດືອນທີ່ຍັງບໍ່ຮອດ ກວດເງິນເດືອນບໍ່ໄດ້" });
            return;
        }
        const { employee } = self;
        const employeeId = employee._uuid;
        // ຮອບ + ຕັ້ງຄ່າກ່ອນ, ແລ້ວອ່ານເວລາເຮັດວຽກ, ການເຂົ້າວຽກ, OT ແລະ ແຖວເດີມຂອງຮອບພ້ອມກັນ
        const [payroll, cycle, settings, advances] = await Promise.all([
            payroll_1.default.findOne({ where: { period }, attributes: ["_uuid", "status", "pay_date"] }),
            (0, payCycle_1.cycleOf)(period),
            (0, payrollRules_1.loadPayrollSettings)(),
            (0, payrollRules_1.advancesByEmployee)([employeeId], period),
        ]);
        const [ctx, existing, attendance, overtime] = await Promise.all([
            contextIn(cycle, settings, [employeeId]),
            payroll ? payrollLine_1.default.findOne({ where: { payroll_id: payroll._uuid, employee_id: employeeId } }) : null,
            (0, workCalendar_1.attendanceByEmployee)([employeeId], cycle.start, cycle.end),
            (0, payrollRules_1.overtimeByEmployee)([employeeId], cycle.start, cycle.end, settings),
        ]);
        const rows = attendance.get(employeeId) ?? new Map();
        const { stats } = (0, workSchedule_1.monthStatsOf)(employee, rows, ctx.dates, ctx.sched, ctx.today, settings.late_grace_minutes);
        const paid = !!payroll && Number(payroll.status) === payroll_1.PAYROLL_PAID && !!existing;
        const line = paid ? existing : buildLine(employee, rows, ctx, existing ?? undefined, overtime.get(employeeId), advances.get(employeeId));
        res.status(200).json({
            period,
            status: paid ? "paid" : existing ? "draft" : "estimate",
            pay_date: paid ? payroll.pay_date : null,
            today: ctx.today,
            complete: ctx.end < ctx.today,
            stats,
            line: presentLine(line),
            settings: {
                deduct_absent: settings.deduct_absent,
                deduct_late: settings.deduct_late,
                late_grace_minutes: settings.late_grace_minutes,
                sso_enabled: settings.sso_enabled,
                sso_employee_rate: settings.sso_employee_rate,
                tax_enabled: settings.tax_enabled,
            },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error previewing my payroll");
    }
};
exports.getMyPayrollPreview = getMyPayrollPreview;
/** GET /payroll/:id — ໃບເງິນເດືອນ + ລາຍຄົນ (ລະຫັດພະນັກງານນ້ອຍກ່ອນ) + ບັນຊີທີ່ຈ່າຍ */
const getPayroll = async (req, res) => {
    try {
        const row = await findFull(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບໃບເງິນເດືອນ" });
            return;
        }
        res.status(200).json({ data: { ...present(row), expense: await expenseOf(row._uuid) }, settings: await (0, payrollRules_1.loadPayrollSettings)() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll");
    }
};
exports.getPayroll = getPayroll;
/**
 * GET /payroll/cycle — ເງິນເດືອນເດືອນປັດຈຸບັນ (ຫຼັງວັນຕັດຮອບ = ເດືອນຖັດໄປ) + ຮອບຂອງມັນ + ວັນຕັດຮອບ.
 * ໜ້າການເຂົ້າວຽກ / OT ໃຊ້ເປັນ "ເດືອນນີ້" (ບໍ່ມີຕົວເລກເງິນ — ທຸກຄົນທີ່ເຂົ້າລະບົບ)
 */
const getPayrollCycle = async (_req, res) => {
    try {
        const [period, settings] = await Promise.all([(0, payCycle_1.currentPayrollPeriod)(), (0, payrollRules_1.loadPayrollSettings)()]);
        const { start, end } = await (0, payCycle_1.cycleOf)(period);
        res.status(200).json({ current_period: period, cutoff_day: settings.cutoff_day, start, end });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll cycle");
    }
};
exports.getPayrollCycle = getPayrollCycle;
/** POST /payroll/create { period: "YYYY-MM" } — ສ້າງໃບຮ່າງ + ລາຍຄົນຂອງທຸກຄົນທີ່ຕ້ອງຈ່າຍ (1 ໃບ ຕໍ່ ເດືອນ) */
const createPayroll = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (message) => {
        await t.rollback();
        res.status(400).json({ message });
    };
    try {
        const period = String(req.body?.period ?? "");
        if (!workCalendar_1.PERIOD.test(period))
            return fail("ເດືອນບໍ່ຖືກຕ້ອງ");
        if (period > (await (0, payCycle_1.currentPayrollPeriod)(t)))
            return fail("ສ້າງເງິນເດືອນຂອງເດືອນທີ່ຍັງບໍ່ຮອດບໍ່ໄດ້ (ຮອບຍັງບໍ່ເລີ່ມ)");
        if (await payroll_1.default.count({ where: { period }, transaction: t }))
            return fail(`ເດືອນ ${periodText(period)} ມີໃບເງິນເດືອນແລ້ວ`);
        const ctx = await contextOf(period, t);
        const employees = await eligibleEmployees(ctx, t);
        if (!employees.length)
            return fail(`ບໍ່ມີພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນຮອບ ${(0, payCycle_1.cycleText)(ctx.start, ctx.end)}`);
        const ids = employees.map((e) => e._uuid);
        const attendance = await (0, workCalendar_1.attendanceByEmployee)(ids, ctx.start, ctx.end, t);
        const overtime = await (0, payrollRules_1.overtimeByEmployee)(ids, ctx.start, ctx.end, ctx.settings, t);
        const advances = await (0, payrollRules_1.advancesByEmployee)(ids, period, t);
        const payroll = await payroll_1.default.create({
            period,
            start_date: ctx.start,
            end_date: ctx.end,
            workdays: workdaysOf(ctx),
            status: payroll_1.PAYROLL_DRAFT,
            createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
        }, { transaction: t });
        await payrollLine_1.default.bulkCreate(employees.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, attendance.get(e._uuid) ?? new Map(), ctx, undefined, overtime.get(e._uuid), advances.get(e._uuid)) })), { transaction: t });
        await refreshTotals(payroll, t);
        await t.commit();
        await reply(res, payroll._uuid, "Successfully created payroll");
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error creating payroll");
    }
};
exports.createPayroll = createPayroll;
/**
 * PUT /payroll/recalc/:id — ຄິດໄລ່ໃໝ່ (ໃບຮ່າງ): ດຶງເງິນເດືອນພື້ນຖານ/ບັນຊີທະນາຄານ/ການເຂົ້າວຽກ/OT ແລະ ຕັ້ງຄ່າລ່າສຸດ,
 * ເພີ່ມຄົນທີ່ຍັງບໍ່ມີ. ເງິນເພີ່ມ/ຫັກທີ່ປ້ອນເອງ ແລະ ຄ່າທີ່ກຳນົດເອງ ຢູ່ຄືເກົ່າ
 */
const recalcPayroll = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    try {
        const payroll = await draftOf((0, bansiHelpers_1.decodeId)(req), t);
        if ("code" in payroll) {
            await t.rollback();
            res.status(payroll.code).json({ message: payroll.message });
            return;
        }
        const ctx = await contextOf(payroll.period, t);
        const lines = await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
        const eligible = await eligibleEmployees(ctx, t);
        const lineEmployeeIds = lines.map((l) => Number(l.employee_id));
        const extra = await employee_1.default.findAll({
            where: { _uuid: { [sequelize_1.Op.in]: lineEmployeeIds.filter((id) => !eligible.some((e) => e._uuid === id)) } },
            include: employeeInclude,
            transaction: t,
        });
        const employees = new Map([...eligible, ...extra].map((e) => [e._uuid, e]));
        const attendance = await (0, workCalendar_1.attendanceByEmployee)([...employees.keys()], ctx.start, ctx.end, t);
        const overtime = await (0, payrollRules_1.overtimeByEmployee)([...employees.keys()], ctx.start, ctx.end, ctx.settings, t);
        const advances = await (0, payrollRules_1.advancesByEmployee)([...employees.keys()], payroll.period, t);
        for (const line of lines) {
            const emp = employees.get(Number(line.employee_id));
            if (!emp)
                continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
            await line.update({
                ...buildLine(emp, attendance.get(emp._uuid) ?? new Map(), ctx, line, overtime.get(emp._uuid), advances.get(emp._uuid)),
                updatedAt: new Date(),
            }, { transaction: t });
        }
        const missing = eligible.filter((e) => !lineEmployeeIds.includes(e._uuid));
        if (missing.length) {
            await payrollLine_1.default.bulkCreate(missing.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, attendance.get(e._uuid) ?? new Map(), ctx, undefined, overtime.get(e._uuid), advances.get(e._uuid)) })), { transaction: t });
        }
        await payroll.update({ workdays: workdaysOf(ctx), start_date: ctx.start, end_date: ctx.end }, { transaction: t });
        await refreshTotals(payroll, t);
        await t.commit();
        await reply(res, payroll._uuid, `Successfully recalculated payroll (+${missing.length})`);
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error recalculating payroll");
    }
};
exports.recalcPayroll = recalcPayroll;
/** ຄ່າທີ່ປ້ອນເອງຈາກ body ທັບແຖວເດີມ — ບໍ່ສົ່ງ = ຄືເກົ່າ; ຈຳນວນເງິນຕິດລົບ = error */
const manualOf = (line, body) => {
    const manual = Object.fromEntries(MANUAL_FIELDS.map((f) => [f, line[f]]));
    for (const field of MONEY_FIELDS) {
        if (body[field] === undefined)
            continue;
        const n = Number(body[field]);
        if (!Number.isFinite(n) || n < 0)
            return { error: "ຈຳນວນເງິນຕ້ອງບໍ່ຕິດລົບ" };
        manual[field] = Math.round(n);
    }
    for (const field of MODE_FIELDS) {
        if (body[field] === undefined)
            continue;
        const mode = Number(body[field]);
        if (!payrollRules_1.LINE_MODES.includes(mode))
            return { error: "ວິທີຄິດບໍ່ຖືກຕ້ອງ" };
        manual[field] = mode;
    }
    if (body.overtime_mode !== undefined) {
        const mode = Number(body.overtime_mode);
        if (mode !== payrollRules_1.MODE_MANUAL && mode !== payrollRules_1.MODE_POLICY)
            return { error: "ວິທີຄິດລ່ວງເວລາບໍ່ຖືກຕ້ອງ" };
        manual.overtime_mode = mode;
    }
    if (body.advance_mode !== undefined) {
        const mode = Number(body.advance_mode);
        if (mode !== payrollRules_1.MODE_MANUAL && mode !== payrollRules_1.MODE_POLICY)
            return { error: "ວິທີຫັກເງິນເບີກບໍ່ຖືກຕ້ອງ" };
        manual.advance_mode = mode;
    }
    if (body.note !== undefined)
        manual.note = String(body.note ?? "").trim().slice(0, 255) || null;
    return manual;
};
/** OT ຂອງຄົນໃນແຖວ ຕາມບັນທຶກ OT ປັດຈຸບັນຂອງເດືອນ → ຖັນ ot_* ຂອງແຖວ */
const otFieldsOf = (ot = payrollRules_1.NO_OVERTIME) => ({ ot_hours: ot.hours, ot_weighted_hours: ot.weighted, ot_fixed_amount: ot.fixed });
/** ຄິດແຖວໃໝ່ດ້ວຍຕັ້ງຄ່າ, ເວລາເຮັດວຽກ, ບັນທຶກ OT ແລະ ເງິນເບີກປັດຈຸບັນ (ບັນທຶກຫຼັງສ້າງໃບ ກໍ່ຂຶ້ນທັນທີ) */
const recompute = async (line, manual, t) => {
    const employeeId = Number(line.employee_id);
    const [settings, company, payroll, employee] = await Promise.all([
        (0, payrollRules_1.loadPayrollSettings)(t),
        (0, workCalendar_1.findCompany)(t),
        payroll_1.default.findByPk(line.payroll_id, { attributes: ["period"], transaction: t }),
        employee_1.default.findByPk(employeeId, { attributes: ["work_status"], transaction: t }),
    ]);
    const month = payroll ? await (0, payCycle_1.cycleOf)(payroll.period, t) : null;
    const ot = otFieldsOf(month ? (await (0, payrollRules_1.overtimeByEmployee)([employeeId], month.start, month.end, settings, t)).get(employeeId) : undefined);
    const advance = payroll ? (await (0, payrollRules_1.advancesByEmployee)([employeeId], payroll.period, t)).get(employeeId) ?? payrollRules_1.NO_ADVANCE : payrollRules_1.NO_ADVANCE;
    const advanceFields = { advance_due: advanceDueOf(employee ?? {}, advance), advance_balance: advance.balance };
    // ນາທີຕໍ່ມື້ຂອງແຖວ (ຕາມກະ/ສາຂາ ຕອນສ້າງ/ຄິດໄລ່ໃໝ່) — ແຖວເກົ່າທີ່ບໍ່ມີ = ເວລາຂອງບໍລິສັດ
    const minutesPerDay = Number(line.minutes_per_day) || (0, workCalendar_1.workRulesOf)(company).minutesPerDay;
    return { ...ot, ...advanceFields, ...(0, payrollRules_1.computeLine)({ ...line.get({ plain: true }), ...manual, ...ot, ...advanceFields }, settings, minutesPerDay) };
};
/**
 * ໃຫ້ໃບເງິນເດືອນຮ່າງຂອງເດືອນ ຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (ບໍ່ຕ້ອງກົດຄິດໄລ່ໃໝ່) — ເອີ້ນຫຼັງ ການເຂົ້າວຽກ / ລາພັກ / ວັນພັກ / OT /
 * ເງິນເບີກ / ຂໍ້ມູນພະນັກງານ / ຕັ້ງຄ່າ ປ່ຽນ. employeeIds = null ທຸກແຖວຂອງໃບ. ສະເພາະແຖວທີ່ມີຢູ່ (ຄົນທີ່ HR ເອົາອອກບໍ່ກັບມາເອງ);
 * ຄ່າທີ່ປ້ອນເອງຢູ່ຄືເກົ່າ. ບໍ່ມີໃບຮ່າງ / ໃບຈ່າຍແລ້ວ = ບໍ່ເຮັດຫຍັງ. ບໍ່ throw — ວຽກຫຼັກບັນທຶກແລ້ວ, HR ຍັງກົດຄິດໄລ່ໃໝ່ໄດ້
 */
const syncDraftPayroll = async (period, employeeIds = null) => {
    if (employeeIds && !employeeIds.length)
        return;
    const t = await payroll_1.default.sequelize.transaction();
    try {
        const payroll = await payroll_1.default.findOne({ where: { period, status: payroll_1.PAYROLL_DRAFT }, transaction: t, lock: t.LOCK.UPDATE });
        const lines = payroll
            ? await payrollLine_1.default.findAll({
                where: { payroll_id: payroll._uuid, ...(employeeIds ? { employee_id: { [sequelize_1.Op.in]: employeeIds } } : {}) },
                transaction: t,
            })
            : [];
        if (!payroll || !lines.length) {
            await t.rollback();
            return;
        }
        const ids = lines.map((l) => Number(l.employee_id));
        const ctx = await contextOf(period, t, ids);
        const [employees, attendance, overtime, advances] = await Promise.all([
            employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids } }, include: employeeInclude, transaction: t }),
            (0, workCalendar_1.attendanceByEmployee)(ids, ctx.start, ctx.end, t),
            (0, payrollRules_1.overtimeByEmployee)(ids, ctx.start, ctx.end, ctx.settings, t),
            (0, payrollRules_1.advancesByEmployee)(ids, period, t),
        ]);
        const byId = new Map(employees.map((e) => [e._uuid, e]));
        for (const line of lines) {
            const id = Number(line.employee_id);
            const emp = byId.get(id);
            if (!emp)
                continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
            await line.update({
                ...buildLine(emp, attendance.get(id) ?? new Map(), ctx, line, overtime.get(id), advances.get(id)),
                updatedAt: new Date(),
            }, { transaction: t });
        }
        await payroll.update({ workdays: workdaysOf(ctx), start_date: ctx.start, end_date: ctx.end }, { transaction: t });
        await refreshTotals(payroll, t);
        await t.commit();
    }
    catch (error) {
        await t.rollback();
        console.error("❌ syncDraftPayroll:", error);
    }
};
exports.syncDraftPayroll = syncDraftPayroll;
/** ໃບຮ່າງຂອງຮອບທີ່ວັນທີເຫຼົ່ານີ້ຢູ່ (ຫຼັງວັນຕັດຮອບ = ເດືອນຖັດໄປ; ລາພັກຂ້າມຮອບ, ວັນພັກຫຼາຍວັນ) */
const syncDraftPayrollForDates = async (dates, employeeIds = null) => {
    try {
        for (const period of await (0, payCycle_1.payrollPeriodsOf)(dates.map(String)))
            await (0, exports.syncDraftPayroll)(period, employeeIds);
    }
    catch (error) {
        console.error("❌ syncDraftPayrollForDates:", error);
    }
};
exports.syncDraftPayrollForDates = syncDraftPayrollForDates;
/** ທຸກໃບຮ່າງ — ຕັ້ງຄ່າ / ເວລາເຮັດວຽກ ປ່ຽນ, ຫຼື ຂໍ້ມູນພະນັກງານ / ເງິນເບີກຂອງຄົນ ປ່ຽນ */
const syncDraftPayrolls = async (employeeIds = null) => {
    try {
        const drafts = await payroll_1.default.findAll({ where: { status: payroll_1.PAYROLL_DRAFT }, attributes: ["period"], raw: true });
        for (const row of drafts)
            await (0, exports.syncDraftPayroll)(String(row.period), employeeIds);
    }
    catch (error) {
        console.error("❌ syncDraftPayrolls:", error);
    }
};
exports.syncDraftPayrolls = syncDraftPayrolls;
const negativeNet = (net) => `ເງິນເດືອນສຸດທິຕິດລົບ (${net.toLocaleString("en-US")}) — ກວດຍອດຫັກ`;
/**
 * POST /payroll/line/preview/:id { …ຄືກັບ PUT /payroll/line/:id } — ຜົນການຄິດໂດຍບໍ່ບັນທຶກ (ຟອມແກ້ລາຍຄົນສະແດງທັນທີ)
 */
const previewPayrollLine = async (req, res) => {
    try {
        const line = await payrollLine_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!line) {
            res.status(404).json({ message: "ບໍ່ພົບລາຍການເງິນເດືອນ" });
            return;
        }
        const manual = manualOf(line, req.body || {});
        if ("error" in manual) {
            res.status(400).json({ message: manual.error });
            return;
        }
        const data = await recompute(line, manual);
        res.status(200).json({ data, warning: data.net < 0 ? negativeNet(data.net) : null });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error previewing payroll line");
    }
};
exports.previewPayrollLine = previewPayrollLine;
/**
 * PUT /payroll/line/:id { allowance, overtime, bonus, other_deduction, deduction_mode, absence_deduction, late_deduction,
 * sso_mode, sso_employee, sso_employer, tax_mode, tax, note } — ແກ້ລາຍຄົນ (ໃບຮ່າງ); *_mode ≠ 0 = ລະບົບຄິດໃຫ້
 * (ບໍ່ສົນຈຳນວນທີ່ສົ່ງມາ). ເງິນສຸດທິຕິດລົບ = ບັນທຶກບໍ່ໄດ້
 */
const updatePayrollLine = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const line = await payrollLine_1.default.findByPk((0, bansiHelpers_1.decodeId)(req), { transaction: t, lock: t.LOCK.UPDATE });
        if (!line)
            return fail(404, "ບໍ່ພົບລາຍການເງິນເດືອນ");
        const payroll = await draftOf(line.payroll_id, t);
        if ("code" in payroll)
            return fail(payroll.code, payroll.message);
        const manual = manualOf(line, req.body || {});
        if ("error" in manual)
            return fail(400, manual.error);
        const values = await recompute(line, manual, t);
        if (values.net < 0)
            return fail(400, negativeNet(values.net));
        await line.update({ ...manual, ...values, updatedAt: new Date() }, { transaction: t });
        await refreshTotals(payroll, t);
        await t.commit();
        await reply(res, payroll._uuid, "Successfully updated payroll line");
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error updating payroll line");
    }
};
exports.updatePayrollLine = updatePayrollLine;
/** DELETE /payroll/line/:id — ເອົາຄົນອອກຈາກໃບຮ່າງ (ຄິດໄລ່ໃໝ່ຈະເພີ່ມຄືນ ຖ້າຍັງຕ້ອງຈ່າຍ) */
const deletePayrollLine = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    try {
        const line = await payrollLine_1.default.findByPk((0, bansiHelpers_1.decodeId)(req), { transaction: t });
        const payroll = line ? await draftOf(line.payroll_id, t) : { code: 404, message: "ບໍ່ພົບລາຍການເງິນເດືອນ" };
        if ("code" in payroll) {
            await t.rollback();
            res.status(payroll.code).json({ message: payroll.message });
            return;
        }
        await line.destroy({ transaction: t });
        await refreshTotals(payroll, t);
        await t.commit();
        await reply(res, payroll._uuid, "Successfully deleted payroll line");
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting payroll line");
    }
};
exports.deletePayrollLine = deletePayrollLine;
/** DELETE /payroll/:id — ລຶບໃບຮ່າງທັງໃບ */
const deletePayroll = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    try {
        const payroll = await draftOf((0, bansiHelpers_1.decodeId)(req), t);
        if ("code" in payroll) {
            await t.rollback();
            res.status(payroll.code).json({ message: payroll.message });
            return;
        }
        await payrollLine_1.default.destroy({ where: { payroll_id: payroll._uuid }, transaction: t });
        await payroll.destroy({ transaction: t });
        await t.commit();
        res.status(200).json({ message: "Successfully deleted payroll" });
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting payroll");
    }
};
exports.deletePayroll = deletePayroll;
/**
 * GET /payroll/expense-default — ຄ່າຕັ້ງຕົ້ນຂອງ "ບັນທຶກເປັນລາຍຈ່າຍ" ໃນຟອມຈ່າຍເງິນເດືອນ: record = ໃບທີ່ຈ່າຍຫຼ້າສຸດໄດ້ບັນທຶກໄວ້,
 * sub = ລາຍການຍ່ອຍທີ່ໃຊ້ຫຼ້າສຸດ (ຍັງໃຊ້ງານຢູ່ເທົ່ານັ້ນ)
 */
const getPayrollExpenseDefault = async (_req, res) => {
    try {
        const last = await payroll_1.default.findOne({ where: { status: payroll_1.PAYROLL_PAID }, attributes: ["_uuid"], order: [["paidAt", "DESC"], ["_uuid", "DESC"]] });
        const recorded = await expenseModel_1.default.findOne({
            where: { payroll_id: { [sequelize_1.Op.ne]: null } },
            attributes: ["_uuid", "payroll_id"],
            include: [journalHelpers_1.subInclude],
            order: [["_uuid", "DESC"]],
        });
        const sub = recorded?.sub;
        const usable = sub && Number(sub.status) === 1 && Number(sub.category?.status) === 1;
        res.status(200).json({
            record: !!last && !!recorded && Number(recorded.payroll_id) === last._uuid,
            sub: usable ? sub : null,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll expense default");
    }
};
exports.getPayrollExpenseDefault = getPayrollExpenseDefault;
/**
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ: PUT /payroll/pay/:id { pay_date?, description? } — HR ຈ່າຍຈົບເລີຍຈາກໃບຮ່າງ (ຫຼື ໃບທີ່ເຄີຍສົ່ງໃຫ້ບັນຊີ
 * ກ່ອນປ່ຽນແພັກເກດ): ບໍ່ມີບັນຊີເງິນຄັງ, ບໍ່ລົງບັນຊີ, ບໍ່ບັນທຶກລາຍຈ່າຍ — ເກັບແຕ່ປະຫວັດການຈ່າຍ; ເງິນເບີກທີ່ຫັກ ຕັດຍອດຄ້າງ ແລະ ແຈ້ງພະນັກງານຄືກັນ
 */
const payByHr = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const payroll = await payroll_1.default.findByPk((0, bansiHelpers_1.decodeId)(req), { transaction: t, lock: t.LOCK.UPDATE });
        if (!payroll)
            return fail(404, "ບໍ່ພົບໃບເງິນເດືອນ");
        if (Number(payroll.status) === payroll_1.PAYROLL_PAID)
            return fail(400, "ໃບເງິນເດືອນນີ້ຈ່າຍແລ້ວ");
        const lines = await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
        const problem = payProblemOf(payroll, lines);
        if (problem)
            return fail(400, problem);
        const cycle = await cycleToFreeze(payroll, t);
        if ("error" in cycle)
            return fail(400, cycle.error);
        const payDate = (0, journalHelpers_1.entryDateOf)(req.body?.pay_date, "ວັນທີຈ່າຍເງິນເດືອນ");
        if ("error" in payDate)
            return fail(400, payDate.error);
        if (payDate.date < cycle.start)
            return fail(400, "ວັນທີຈ່າຍຕ້ອງບໍ່ກ່ອນຮອບຂອງເງິນເດືອນ");
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        await payroll.update({
            start_date: cycle.start, end_date: cycle.end, status: payroll_1.PAYROLL_PAID, number: `SAL-${payroll.period}`, pay_date: payDate.date, account_id: null,
            description: String(req.body?.description ?? "").trim().slice(0, 255) || `ຈ່າຍເງິນເດືອນ ${periodText(payroll.period)}`,
            return_note: null, returnedbyid: null, returnedAt: null, paidbyid: actor, paidAt: new Date(), updatedAt: new Date(),
        }, { transaction: t });
        const settledAdvances = await (0, advanceController_1.applyPayrollRepayments)(payroll, lines, payDate.date, actor, t);
        await t.commit();
        await notifyPaid(payroll, lines, actor);
        await (0, advanceController_1.notifyAdvancesSettled)(settledAdvances, actor);
        await reply(res, payroll._uuid, "ຈ່າຍເງິນເດືອນແລ້ວ");
    }
    catch (error) {
        await t.rollback();
        if (error instanceof advanceController_1.AdvanceMismatch) {
            res.status(400).json({ message: error.message });
            return;
        }
        (0, bansiHelpers_1.sendError)(res, error, "Error paying payroll");
    }
};
/**
 * PUT /payroll/pay/:id { account_id, pay_date?, description?, expense_sub_id? } — ຈ່າຍເງິນເດືອນ: ຍອດສຸດທິລວມອອກຈາກບັນຊີເງິນຄັງ
 * (ສະກຸນກີບ, ຍອດໃຊ້ໄດ້ຕ້ອງພໍ) + ລົງບັນຊີຄູ່ (ໜີ້ ເງິນເດືອນ + ປກສ ບໍລິສັດ / ມີ ເງິນສົດ-ທະນາຄານ, ປກສ ຄ້າງຈ່າຍ,
 * ອາກອນຄ້າງຈ່າຍ, ຫັກອື່ນ). ວັນທີຈ່າຍ: ບໍ່ສົ່ງ = ມື້ນີ້, ບໍ່ກ່ອນເດືອນຂອງເງິນເດືອນ ແລະ ບໍ່ເກີນມື້ນີ້.
 * expense_sub_id = ບັນທຶກເປັນລາຍຈ່າຍນຳ (ລາຍການຍ່ອຍຂອງປະເພດລາຍຈ່າຍ) — ບັນທຶກຄູ່ເທົ່ານັ້ນ ບໍ່ຫັກເງິນ / ບໍ່ລົງບັນຊີຊ້ຳ
 */
const payPayroll = async (req, res) => {
    if (!(await (0, accountingAccess_1.companyHasAccounting)()))
        return payByHr(req, res);
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const payroll = await submittedOf((0, bansiHelpers_1.decodeId)(req), t);
        if ("code" in payroll)
            return fail(payroll.code, payroll.message);
        const body = req.body || {};
        const lines = await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
        const problem = payProblemOf(payroll, lines);
        if (problem)
            return fail(400, problem);
        const total = Number(payroll.total_net) || 0;
        const payDate = (0, journalHelpers_1.entryDateOf)(body.pay_date, "ວັນທີຈ່າຍເງິນເດືອນ");
        if ("error" in payDate)
            return fail(400, payDate.error);
        if (payDate.date < (payroll.start_date ? String(payroll.start_date) : (0, workCalendar_1.monthOf)(payroll.period).start))
            return fail(400, "ວັນທີຈ່າຍຕ້ອງບໍ່ກ່ອນຮອບຂອງເງິນເດືອນ");
        const accountId = Number(body.account_id);
        if (!Number.isInteger(accountId))
            return fail(400, "ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເງິນ");
        const account = await treasuryAcount_1.default.findByPk(accountId, { transaction: t, lock: t.LOCK.UPDATE });
        if (!account || Number(account.status) !== 1)
            return fail(400, "ບັນຊີທີ່ຈ່າຍເງິນບໍ່ມີ ຫຼື ປິດໃຊ້ງານແລ້ວ");
        const type = await typeTreasury_1.default.findByPk(account.type_treasuryid, {
            include: [{ model: currencyModel_1.default, as: "currency", attributes: ["_id", "name"] }],
            transaction: t,
        });
        if (!(0, glCore_1.isBaseCurrency)(type?.currency))
            return fail(400, "ຈ່າຍເງິນເດືອນໄດ້ສະເພາະບັນຊີສະກຸນກີບ (LAK)");
        if ((Number(account.balance_treasury) || 0) < total)
            return fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍເງິນເດືອນ");
        // ບັນທຶກເປັນລາຍຈ່າຍນຳ — ກວດລາຍການຍ່ອຍກ່ອນເງິນອອກ
        const recordAs = body.expense_sub_id ? await (0, journalHelpers_1.resolveSubCategory)(body.expense_sub_id, 2, { t }) : null;
        if (recordAs && "error" in recordAs)
            return fail(400, recordAs.error);
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const number = `SAL-${payroll.period}`;
        const description = String(body.description ?? "").trim().slice(0, 255) || `ຈ່າຍເງິນເດືອນ ${periodText(payroll.period)}`;
        await (0, accountMovement_1.moveBalance)(account, {
            direction: accountMovement_1.MOVE_OUT, amount: total, source: "PAYROLL", sourceId: payroll._uuid,
            docNumber: number, date: payDate.date, description, actorId: actor,
        }, t);
        await payroll.update({
            status: payroll_1.PAYROLL_PAID, number, pay_date: payDate.date, account_id: accountId, description, paidbyid: actor, paidAt: new Date(), updatedAt: new Date(),
        }, { transaction: t });
        // ຫັກເງິນເບີກລ່ວງໜ້າ: ຕັດຍອດຄ້າງຂອງແຕ່ລະຄົນ
        const settledAdvances = await (0, advanceController_1.applyPayrollRepayments)(payroll, lines, payDate.date, actor, t);
        // ລົງບັນຊີຄູ່ — ບໍ່ສຳເລັດ (ເຊັ່ນ ຍັງບໍ່ຜູກບັນຊີ, ປີປິດແລ້ວ) = ບໍ່ຈ່າຍ
        await (0, glPosting_1.postPayroll)(payroll, t, actor);
        if (recordAs) {
            await (0, expenseController_1.recordLinkedExpense)({
                link: { payroll_id: payroll._uuid },
                billNo: number,
                payee: `ພະນັກງານ ${lines.length} ຄົນ`,
                itemName: `${description} (${lines.length} ຄົນ)`,
                sub: recordAs.sub,
                account,
                amount: total,
                date: payDate.date,
                description,
                actorId: actor,
            }, t);
        }
        await t.commit();
        await notifyPaid(payroll, lines, actor);
        await (0, advanceController_1.notifyAdvancesSettled)(settledAdvances, actor);
        // ແຈ້ງ HR ທີ່ສົ່ງໃບນີ້ມາ
        await (0, accountingDesk_1.notifyUser)(payroll.submittedbyid, {
            title: `ບັນຊີຈ່າຍເງິນເດືອນ ${periodText(payroll.period)} ແລ້ວ ✅`,
            body: `${lines.length} ຄົນ · ສຸດທິ ${kip(total)} · ${account.acountName ?? ""}`.trim(),
            ref: `hr-payroll:${payroll.period}`, actorId: actor,
        });
        await reply(res, payroll._uuid, "Successfully paid payroll");
    }
    catch (error) {
        await t.rollback();
        if (error instanceof advanceController_1.AdvanceMismatch) {
            res.status(400).json({ message: error.message });
            return;
        }
        if ((0, glCore_1.replyGlError)(res, error))
            return;
        (0, bansiHelpers_1.sendError)(res, error, "Error paying payroll");
    }
};
exports.payPayroll = payPayroll;
/**
 * PUT /payroll/unpay/:id — ຍົກເລີກການຈ່າຍ (ບັນຊີ): ຄືນເງິນເຂົ້າບັນຊີ + ກັບລາຍການບັນຊີຄູ່ + ຖອນການຫັກເງິນເບີກ + ລຶບລາຍຈ່າຍທີ່ບັນທຶກຄູ່ໄວ້
 * ແລ້ວກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ" (ຈ່າຍໃໝ່ ຫຼື ສົ່ງຄືນ HR ໃຫ້ແກ້). ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ = HR ຍົກເລີກເອງ ແລະ ກັບເປັນຮ່າງເລີຍ
 */
const unpayPayroll = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const payroll = await payroll_1.default.findByPk((0, bansiHelpers_1.decodeId)(req), { transaction: t, lock: t.LOCK.UPDATE });
        if (!payroll)
            return fail(404, "ບໍ່ພົບໃບເງິນເດືອນ");
        if (Number(payroll.status) !== payroll_1.PAYROLL_PAID)
            return fail(400, "ໃບເງິນເດືອນນີ້ຍັງບໍ່ໄດ້ຈ່າຍ");
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const account = payroll.account_id
            ? await treasuryAcount_1.default.findByPk(payroll.account_id, { transaction: t, lock: t.LOCK.UPDATE })
            : null;
        if (account) {
            await (0, accountMovement_1.moveBalance)(account, {
                direction: accountMovement_1.MOVE_IN, amount: Number(payroll.total_net) || 0, source: "PAYROLL_CANCEL", sourceId: payroll._uuid,
                docNumber: payroll.number, description: `ຍົກເລີກ${payroll.description ? ` — ${payroll.description}` : ""}`, actorId: actor,
            }, t);
        }
        await (0, glCore_1.reverseSource)("PAYROLL", payroll._uuid, t, actor);
        // ຈ່າຍຫຼັງສິ້ນເດືອນ = ມີໃບລົງຄ້າງຈ່າຍ (ວັນສິ້ນເດືອນ) ນຳ
        await (0, glCore_1.reverseSource)("PAYROLL_ACCRUAL", payroll._uuid, t, actor);
        await (0, advanceController_1.reversePayrollRepayments)(payroll._uuid, t);
        await (0, expenseController_1.removeLinkedExpenses)({ payroll_id: payroll._uuid }, t);
        const hasBooks = await (0, accountingAccess_1.companyHasAccounting)();
        await payroll.update({
            status: hasBooks ? payroll_1.PAYROLL_SUBMITTED : payroll_1.PAYROLL_DRAFT, number: null, pay_date: null, account_id: null, paidbyid: null, paidAt: null, updatedAt: new Date(),
        }, { transaction: t });
        await t.commit();
        // ໃບຮ່າງຕາມຂໍ້ມູນທີ່ອາດປ່ຽນຫຼັງຈ່າຍ
        if (!hasBooks)
            await (0, exports.syncDraftPayroll)(payroll.period);
        await reply(res, payroll._uuid, "Successfully cancelled payroll payment");
    }
    catch (error) {
        await t.rollback();
        if ((0, glCore_1.replyGlError)(res, error))
            return;
        (0, bansiHelpers_1.sendError)(res, error, "Error cancelling payroll payment");
    }
};
exports.unpayPayroll = unpayPayroll;
/**
 * PUT /payroll/submit/:id — HR ສົ່ງໃບເງິນເດືອນໃຫ້ບັນຊີຈ່າຍ: ກວດຄືກັບຕອນຈ່າຍ (ມີພະນັກງານ, ບໍ່ມີສຸດທິຕິດລົບ, ຍອດ > 0) ແລ້ວລັອກ
 * (ແກ້ບໍ່ໄດ້ ຂໍ້ມູນເຂົ້າວຽກ/OT/ລາພັກ ຂອງເດືອນນີ້ກໍ່ລັອກ) + ແຈ້ງຝ່າຍບັນຊີ
 */
const submitPayroll = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const payroll = await draftOf((0, bansiHelpers_1.decodeId)(req), t);
        if ("code" in payroll)
            return fail(payroll.code, payroll.message);
        if (!(await (0, accountingAccess_1.companyHasAccounting)()))
            return fail(400, "ບໍລິສັດນີ້ບໍ່ໄດ້ໃຊ້ໂມດູນບັນຊີ — ກົດຈ່າຍເງິນເດືອນໄດ້ເລີຍ");
        const lines = await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
        const problem = payProblemOf(payroll, lines);
        if (problem)
            return fail(400, problem);
        const cycle = await cycleToFreeze(payroll, t);
        if ("error" in cycle)
            return fail(400, cycle.error);
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        await payroll.update({
            start_date: cycle.start, end_date: cycle.end,
            status: payroll_1.PAYROLL_SUBMITTED, submittedbyid: actor, submittedAt: new Date(), return_note: null, returnedbyid: null, returnedAt: null, updatedAt: new Date(),
        }, { transaction: t });
        await t.commit();
        await (0, accountingDesk_1.notifyAccounting)({
            title: `ເງິນເດືອນ ${periodText(payroll.period)} ລໍຖ້າບັນຊີຈ່າຍ 💼`,
            body: `${lines.length} ຄົນ · ສຸດທິ ${kip(payroll.total_net)} — HR ສົ່ງມາແລ້ວ, ກວດແລ້ວຢືນຢັນຈ່າຍ`,
            ref: `acct:payroll:${payroll._uuid}`, actorId: actor,
        });
        await reply(res, payroll._uuid, "ສົ່ງໃຫ້ບັນຊີແລ້ວ — ລໍຖ້າບັນຊີຈ່າຍ");
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error submitting payroll");
    }
};
exports.submitPayroll = submitPayroll;
/** ກັບເປັນຮ່າງ (HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ) — ຫຼັງ commit ໃບຮ່າງຕາມຂໍ້ມູນທີ່ອາດປ່ຽນລະຫວ່າງລໍຖ້າ */
const backToDraft = async (req, res, by) => {
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const payroll = await submittedOf((0, bansiHelpers_1.decodeId)(req), t);
        if ("code" in payroll)
            return fail(payroll.code, payroll.message);
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const note = String(req.body?.note ?? "").trim().slice(0, 255) || null;
        if (by === "accounting" && !note)
            return fail(400, "ກະລຸນາບອກເຫດຜົນທີ່ສົ່ງຄືນ HR");
        await payroll.update(by === "accounting"
            ? { status: payroll_1.PAYROLL_DRAFT, return_note: note, returnedbyid: actor, returnedAt: new Date(), updatedAt: new Date() }
            : { status: payroll_1.PAYROLL_DRAFT, submittedbyid: null, submittedAt: null, updatedAt: new Date() }, { transaction: t });
        await t.commit();
        await (0, exports.syncDraftPayroll)(payroll.period);
        if (by === "accounting") {
            await (0, accountingDesk_1.notifyUser)(payroll.submittedbyid, {
                title: `ບັນຊີສົ່ງເງິນເດືອນ ${periodText(payroll.period)} ຄືນ ↩️`,
                body: `ເຫດຜົນ: ${note}`, ref: `hr-payroll:${payroll.period}`, actorId: actor,
            });
        }
        await reply(res, payroll._uuid, by === "accounting" ? "ສົ່ງຄືນ HR ແລ້ວ" : "ດຶງຄືນແລ້ວ — ແກ້ໄຂໄດ້");
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error returning payroll to draft");
    }
};
/** PUT /payroll/recall/:id — HR ດຶງໃບທີ່ສົ່ງໃຫ້ບັນຊີຄືນມາແກ້ (ບັນຊີຍັງບໍ່ໄດ້ຈ່າຍ) */
const recallPayroll = (req, res) => backToDraft(req, res, "hr");
exports.recallPayroll = recallPayroll;
/** PUT /payroll/return/:id { note } — ບັນຊີສົ່ງຄືນ HR ພ້ອມເຫດຜົນ (ເຊັ່ນ ຍອດບໍ່ຖືກ) */
const returnPayroll = (req, res) => backToDraft(req, res, "accounting");
exports.returnPayroll = returnPayroll;
/** GET /accounting/payroll/:id — ບັນຊີເບິ່ງໃບທີ່ສົ່ງມາ / ຈ່າຍແລ້ວ (ລາຍຄົນ, ໄຟລ໌ໂອນເງິນ) — ໃບຮ່າງຂອງ HR ບໍ່ສະແດງ */
const getPayrollForAccounting = async (req, res) => {
    try {
        const row = await findFull(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row || Number(row.status) === payroll_1.PAYROLL_DRAFT) {
            res.status(404).json({ message: "ບໍ່ພົບໃບເງິນເດືອນທີ່ສົ່ງໃຫ້ບັນຊີ" });
            return;
        }
        res.status(200).json({ data: { ...present(row), expense: await expenseOf(row._uuid) }, settings: await (0, payrollRules_1.loadPayrollSettings)() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll");
    }
};
exports.getPayrollForAccounting = getPayrollForAccounting;
/**
 * POST /payroll/tax-report { year } — ອາກອນລາຍໄດ້ເງິນເດືອນ ແລະ ປະກັນສັງຄົມ ລາຍເດືອນ ຕໍ່ພະນັກງານ (ສະເພາະເງິນເດືອນທີ່ຈ່າຍແລ້ວ
 * = ຫັກແລ້ວແທ້) — ໃຊ້ແຈ້ງອາກອນເງິນເດືອນ ແລະ ປກສ ປະຈຳເດືອນ, ລວມປີຕໍ່ຄົນ
 */
const getPayrollTaxReport = async (req, res) => {
    try {
        const year = Number(req.body?.year) || Number((0, moment_1.default)().format("YYYY"));
        if (year < 2000 || year > 2100) {
            res.status(400).json({ message: "ປີບໍ່ຖືກຕ້ອງ" });
            return;
        }
        const rows = await payroll_1.default.findAll({
            where: { status: payroll_1.PAYROLL_PAID, period: { [sequelize_1.Op.like]: `${year}-%` } },
            attributes: ["_uuid", "period", "number", "pay_date"],
            include: [{
                    model: payrollLine_1.default, as: "lines",
                    attributes: ["employee_id", "emp_code", "employee_name", "department_name", "gross", "sso_base", "sso_employee", "sso_employer", "taxable", "tax"],
                }],
            order: [["period", "ASC"]],
        });
        const n = (v) => Math.round((Number(v) || 0) * 100) / 100;
        // ເລກ ປກສ ແລະ ເລກບັດປະຈຳຕົວ (ຂໍ້ມູນພະນັກງານປັດຈຸບັນ) — ໃຊ້ຂຽນແບບແຈ້ງ ປກສ / ອາກອນ
        const ids = [...new Set(rows.flatMap((p) => (p.lines ?? []).map((l) => Number(l.employee_id))))];
        const people = new Map((ids.length
            ? await employee_1.default.findAll({ where: { _uuid: ids }, attributes: ["_uuid", "sso_no", "id_card_no"], raw: true })
            : []).map((e) => [Number(e._uuid), e]));
        res.status(200).json({
            year,
            data: rows.map((p) => ({
                period: p.period,
                number: p.number,
                pay_date: p.pay_date,
                lines: (p.lines ?? []).map((l) => ({
                    employee_id: Number(l.employee_id), emp_code: l.emp_code, employee_name: l.employee_name, department_name: l.department_name,
                    sso_no: people.get(Number(l.employee_id))?.sso_no ?? null, id_card_no: people.get(Number(l.employee_id))?.id_card_no ?? null,
                    gross: n(l.gross), sso_base: n(l.sso_base), sso_employee: n(l.sso_employee), sso_employer: n(l.sso_employer),
                    taxable: n(l.taxable), tax: n(l.tax),
                })).sort((a, b) => String(a.emp_code).localeCompare(String(b.emp_code))),
            })),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll tax report");
    }
};
exports.getPayrollTaxReport = getPayrollTaxReport;
