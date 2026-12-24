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
exports.getPayrollTaxReport = exports.getPayrollForAccounting = exports.returnPayroll = exports.recallPayroll = exports.submitPayroll = exports.unpayPayroll = exports.payPayroll = exports.getPayrollExpenseDefault = exports.deletePayroll = exports.deletePayrollLine = exports.setPayrollRate = exports.updatePayrollLine = exports.previewPayrollLine = exports.syncDraftPayrolls = exports.syncDraftPayrollForDates = exports.syncDraftPayroll = exports.recalcPayroll = exports.createPayroll = exports.getPayrollCycle = exports.getPayroll = exports.getMyPayrollPreview = exports.getMyPayslips = exports.getPayrolls = exports.savePayrollSetting = exports.getPayrollSetting = exports.payMonthPeople = void 0;
const tenant_1 = require("../../utils/tenant");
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
const payCurrency_1 = require("./payCurrency");
const leaveController_1 = require("./leaveController");
const leaveType_1 = __importDefault(require("../../models/leaveType"));
const salaryAdvance_1 = __importDefault(require("../../models/salaryAdvance"));
const currencies_1 = require("../../queries/currencies");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
const payTerms_1 = require("./payTerms");
const extraPayRules_1 = require("./extraPayRules");
const attendanceController_1 = require("./attendanceController");
const hrHelpers_1 = require("./hrHelpers");
const notificationController_1 = require("./notificationController");
const advanceController_1 = require("./advanceController");
const accountingDesk_1 = require("./accountingDesk");
const accountingAccess_1 = require("../../middleware/accountingAccess");
const userModel_1 = __importDefault(require("../../models/userModel"));
const payCycle_1 = require("./payCycle");
const movementTimeline_1 = require("./movementTimeline");
const resignationRules_1 = require("./resignationRules");
const assetRules_1 = require("./assetRules");
/**
 * ເງິນເດືອນປະຈຳເດືອນ: HR ສ້າງໃບ (ຄິດຈາກເງິນເດືອນພື້ນຖານ + ການເຂົ້າວຽກ) → ແກ້ລາຍຄົນ (ເງິນເພີ່ມ / ຫັກ / ປກສ / ອາກອນ)
 * → ສົ່ງໃຫ້ບັນຊີ (ລັອກ; HR ດຶງຄືນ / ບັນຊີສົ່ງຄືນ ພ້ອມເຫດຜົນ) → ບັນຊີຢືນຢັນຈ່າຍ (ເງິນອອກຈາກບັນຊີເງິນຄັງສະກຸນຂອງໃບ + ລົງບັນຊີຄູ່
 * + ຕັດຍອດເງິນເບີກລ່ວງໜ້າ) → ແຈ້ງພະນັກງານທຸກຄົນ. HR ບໍ່ແຕະເງິນ. ແກ້ໄຂໄດ້ສະເພາະໃບຮ່າງ; ຍົກເລີກການຈ່າຍ (ບັນຊີ) = ກັບເປັນ "ລໍຖ້າບັນຊີຈ່າຍ".
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ (companyHasAccounting): HR ກົດຈ່າຍຈາກໃບຮ່າງ ຈົບເລີຍ (payByHr) — ບໍ່ມີບັນຊີເງິນຄັງ / ລົງບັນຊີ / ລາຍຈ່າຍ.
 * ໃບຮ່າງຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (syncDraftPayroll): ການເຂົ້າວຽກ, ລາພັກ, ວັນພັກ, OT, ເງິນເບີກ, ຂໍ້ມູນພະນັກງານ ແລະ ຕັ້ງຄ່າ.
 * ສະກຸນ (payCurrency): ສະກຸນເງິນເດືອນເປັນລາຍຄົນ (tbl_employee.currency_id, ບໍ່ຕັ້ງ = ສະກຸນຂອງບໍລິສັດ) — 1 ເດືອນມີ 1 ໃບ ຕໍ່ ສະກຸນ
 * (ກີບ / ບາດ / ໂດລາ …), ແຕ່ລະໃບສົ່ງ / ຈ່າຍແຍກກັນ ຈາກບັນຊີສະກຸນດຽວກັນ; ອັດຕາຂອງວັນສິ້ນຮອບ (ຫຼື ທີ່ HR ແກ້ — PUT /payroll/rate).
 * ຄົນທີ່ສະກຸນປ່ຽນ (ການເຄື່ອນໄຫວ) ຍ້າຍໄປໃບຮ່າງຂອງສະກຸນໃໝ່ເອງ (placeInCurrency)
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
    "total_sso_employee_lak", "total_sso_employer_lak", "total_tax_lak",
];
const LINE_NUMBER_FIELDS = [
    "basic_salary", "base_pay", "absence_deduction", "late_deduction", "allowance", "overtime", "bonus", "gross",
    "sso_base", "sso_employee", "sso_employer", "taxable", "tax", "other_deduction", "advance_due", "advance_balance", "advance_deduction", "net",
    "ot_hours", "ot_weighted_hours", "ot_fixed_amount", "shift_allowance", "allowance_auto", "allowance_untaxed", "allowance_no_sso",
    "extra_shift_allowance", "extra_shift_pay",
    // ມື້ທີ່ມີເຄິ່ງມື້ໄດ້ (DECIMAL — ລາ / ຂາດເຄິ່ງມື້)
    "present_days", "leave_days", "unpaid_days", "absent_days",
    // ອາກອນ / ປກສ ເປັນກີບ, ມື້ລາທີ່ຕັດແທນມາຊ້າ
    "gross_lak", "sso_base_lak", "sso_employee_lak", "sso_employer_lak", "taxable_lak", "tax_lak", "late_leave_days",
    // ລາອອກໃນຮອບ: ເງິນຊົດເຊີຍ, ມື້ລາພັກທີ່ຈ່າຍຄືນ ແລະ ເງິນ; ຫັກຄ່າຊັບສິນທີ່ເສຍຫາຍ / ເສຍ
    "severance_pay", "leave_payout_days", "leave_payout", "asset_deduction",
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
        // ເງິນອຸດໜູນແຕ່ລະປະເພດ + ສະຫວັດດີການ (welfare_id) + ລາຍໄດ້ເພີ່ມ (extra_id) ແລະ ຊ່ວງເງິນເດືອນ (ປ່ຽນກາງເດືອນ) — ສະລິບສະແດງລາຍການ
        allowance_items: json(r.allowance_items) ?? [],
        salary_segments: json(r.salary_segments),
    };
};
const present = (row) => {
    const r = row.get({ plain: true });
    return {
        ...r,
        ...numbers(r, NUMBER_FIELDS),
        fx_rate: r.fx_rate === null || r.fx_rate === undefined ? null : Number(r.fx_rate),
        lines: r.lines?.map(presentLine),
        /** ຮອບສິ້ນສຸດແລ້ວບໍ່ — ຍັງບໍ່ສິ້ນສຸດ ມື້ທີ່ຍັງບໍ່ຮອດບໍ່ນັບເປັນຂາດວຽກ (ໃບເກົ່າທີ່ບໍ່ມີວັນທີ = ເດືອນປະຕິທິນ) */
        complete: (r.end_date ? String(r.end_date) : (0, workCalendar_1.monthOf)(r.period).end) < (0, workCalendar_1.todayLao)(),
    };
};
/** ແຖວເງິນເດືອນ + ສາຂາປັດຈຸບັນຂອງພະນັກງານ (ແຖວສຳເນົາໄວ້ແຕ່ພະແນກ / ຕຳແໜ່ງ) — ໜ້າເວັບກັ່ນ ແລະ ລວມຍອດຕາມສາຂາ */
const withBranch = async (lines) => {
    const people = await employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: lines.map((line) => line.employee_id) } }, attributes: ["_uuid", "branch_id"], raw: true });
    const branchOf = new Map(people.map((e) => [Number(e._uuid), e.branch_id ?? null]));
    return lines.map((line) => ({ ...line, branch_id: branchOf.get(Number(line.employee_id)) ?? null }));
};
/** ໃບເງິນເດືອນ + ສະກຸນຂອງມັນ (ສັນຍາລັກ, ທົດສະນິຍົມ, ອັດຕາ) — ໜ້າເວັບສະແດງເງິນຕາມສະກຸນຂອງໃບ */
const presentFx = async (row) => {
    const data = present(row);
    const [fx, lines] = await Promise.all([(0, payCurrency_1.payrollFxOf)(row), data.lines?.length ? withBranch(data.lines) : data.lines]);
    return { ...data, lines, currency: (0, payCurrency_1.fxJson)(fx) };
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
 * ທຸກຢ່າງທີ່ຕ້ອງໃຊ້ຄິດເງິນເດືອນຂອງເດືອນ (ທຸກສະກຸນ) — ຮອບ (ວັນຕັດຮອບ: payCycle), ຕັ້ງຄ່າ, ເວລາເຮັດວຽກ (ບໍລິສັດ / ສາຂາ / ກະ / ຕາຕະລາງກະ),
 * ວັນພັກ, ເງື່ອນໄຂເງິນເດືອນ (ການເຄື່ອນໄຫວ, ເງິນອຸດໜູນ, ສະຫວັດດີການ). ການເຂົ້າວຽກ, ລາພັກ, OT ນັບສະເພາະມື້ໃນຮອບ
 */
const monthContextOf = async (period, t, employeeIds = null) => {
    const [cycle, settings] = await Promise.all([(0, payCycle_1.cycleOf)(period, t), (0, payrollRules_1.loadPayrollSettings)(t)]);
    return monthContextIn(cycle, settings, employeeIds, t);
};
/** context ຂອງເດືອນ ເມື່ອຮູ້ຮອບ ແລະ ຕັ້ງຄ່າແລ້ວ (ໃຫ້ອ່ານຢ່າງອື່ນຂອງຮອບພ້ອມກັນໄດ້) */
const monthContextIn = async (cycle, settings, employeeIds = null, t) => {
    const [sched, terms] = await Promise.all([
        (0, workSchedule_1.loadSchedule)(cycle.start, cycle.end, employeeIds, t),
        (0, payTerms_1.loadPayTerms)(employeeIds, cycle.start, cycle.end, t),
    ]);
    return { ...cycle, settings, sched, terms, today: (0, workCalendar_1.todayLao)() };
};
/**
 * context ຂອງໃບເງິນເດືອນ 1 ໃບ (= 1 ສະກຸນ): key = ຄີສະກຸນ (0 ກີບ), fx = ສະກຸນ + ອັດຕາຂອງໃບຮ່າງ
 * (ອັດຕາຂອງວັນສິ້ນຮອບ; payroll = ໃບທີ່ມີແລ້ວ — ອັດຕາທີ່ HR ແກ້ເອງຢູ່ຄືເກົ່າ)
 */
const inCurrency = async (month, key, payroll, t) => ({ ...month, key, fx: await (0, payCurrency_1.draftFxOf)(key || null, payroll, month.end, t) });
/** ຄີສະກຸນຂອງໃບ (ໃບກີບ currency_id = null → 0) */
const keyOfPayroll = (payroll) => Number(payroll.currency_id) || 0;
/** ຄີສະກຸນເງິນເດືອນຂອງພະນັກງານໃນຮອບ (ວັນສິ້ນຮອບ — ການປ່ຽນສະກຸນມີຜົນມື້ທຳອິດຂອງຮອບ ຈຶ່ງທັງຮອບເປັນສະກຸນດຽວ) */
const payKeyOf = (emp, month) => (0, payTerms_1.payKeyAt)(month.terms.allowances, emp, month.terms.timeline, month.end);
/** ພະນັກງານແຍກຕາມສະກຸນເງິນເດືອນ — ສະກຸນຂອງບໍລິສັດກ່ອນ */
const byPayKey = (people, month) => {
    const groups = new Map();
    for (const emp of people) {
        const key = payKeyOf(emp, month);
        if (!groups.has(key))
            groups.set(key, []);
        groups.get(key).push(emp);
    }
    const first = month.terms.allowances.currency.companyKey;
    return [...groups].sort(([a], [b]) => (a === first ? -1 : b === first ? 1 : a - b));
};
/**
 * ຄົນທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນເດືອນ period + ສະກຸນເງິນເດືອນ (key: 0 ກີບ) ແລະ ສະຖານະຕໍ່ໃບເງິນເດືອນ — ໜ້າລາຍໄດ້ເພີ່ມ.
 * ຄົນຕາມສາຂາຂອງຜູ້ໃຊ້; t = ລັອກໃບຂອງເດືອນ (ກັນການສົ່ງ / ຈ່າຍ ໃນຂະນະທີ່ບັນທຶກຍອດ)
 */
const payMonthPeople = async (period, t) => {
    const [cycle, setting] = await Promise.all([(0, payCycle_1.cycleOf)(period, t), (0, payrollRules_1.payrollSetting)(t)]);
    const [people, payrolls, keys] = await Promise.all([
        eligibleEmployees(cycle, t),
        payroll_1.default.findAll({
            where: { period }, attributes: ["_uuid", "status", "currency_id"], order: [["_uuid", "ASC"]], transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}),
        }),
        (0, payCurrency_1.currencyKeys)(setting?.currency_id),
    ]);
    const ids = people.map((e) => Number(e._uuid));
    const [timeline, lines] = await Promise.all([
        (0, movementTimeline_1.loadTimeline)(ids, "currency", t),
        payrolls.length && ids.length
            ? payrollLine_1.default.findAll({
                where: { payroll_id: { [sequelize_1.Op.in]: payrolls.map((p) => p._uuid) }, employee_id: { [sequelize_1.Op.in]: ids } }, attributes: ["payroll_id", "employee_id"], raw: true, transaction: t,
            })
            : [],
    ]);
    const payrollOf = new Map(lines.map((line) => [Number(line.employee_id), payrolls.find((p) => p._uuid === Number(line.payroll_id))]));
    const byKey = new Map(payrolls.map((p) => [keyOfPayroll(p), p]));
    return {
        cycle,
        payrolls,
        people: people.map((employee) => {
            const id = Number(employee._uuid);
            const key = keys.keyOf((0, movementTimeline_1.valueAt)(employee, timeline.get(id), "currency", cycle.end));
            const own = payrollOf.get(id);
            const payroll = own ?? byKey.get(key);
            const state = !payroll ? "open" : Number(payroll.status) !== payroll_1.PAYROLL_DRAFT ? "locked" : own ? "open" : "missing";
            return { employee, key, state };
        }),
    };
};
exports.payMonthPeople = payMonthPeople;
/** ມື້ເຮັດວຽກທັງເດືອນຕາມເວລາຂອງບໍລິສັດ (ຫົວໃບເງິນເດືອນ — ແຕ່ລະຄົນນັບຕາມກະ/ສາຂາຂອງຕົນໃນແຖວ) */
const workdaysOf = (ctx) => ctx.dates.filter((d) => (0, workCalendar_1.isWorkday)(d, ctx.sched.base, ctx.sched.holidays)).length;
/** ມື້ລາພັກທີ່ຍັງຕັດແທນມາຊ້າໄດ້ (ບໍລິສັດເລືອກຕັດມື້ລາ) — null = ຕັດເງິນ (ບໍ່ຕ້ອງອ່ານສິດວັນລາ) */
const lateLeftFor = (ids, period, settings, payrollId) => settings.late_method === payrollRules_1.LATE_LEAVE && settings.late_leave_type_id && settings.deduct_late && ids.length
    ? (0, leaveController_1.lateLeaveLeftOf)(ids, period, settings.late_leave_type_id, payrollId)
    : Promise.resolve(null);
/**
 * ຂໍ້ມູນຕົ້ນທາງຂອງຄົນເຫຼົ່ານີ້ໃນຮອບ: ການເຂົ້າວຽກ, OT, ງວດເງິນເບີກ, ມື້ລາທີ່ຕັດແທນມາຊ້າໄດ້, ການລາອອກທີ່ມື້ສຸດທ້າຍຢູ່ໃນຮອບ,
 * ຄ່າຊັບສິນທີ່ຫັກເດືອນນີ້ ແລະ ລາຍໄດ້ເພີ່ມທີ່ປ້ອນຂອງເດືອນນີ້ (ສະກຸນຂອງໃບ)
 */
const sourcesOf = async (ctx, ids, period, payrollId, t) => {
    const [attendance, overtime, advances, lateLeft, leaving, assets, extra] = await Promise.all([
        (0, workCalendar_1.attendanceByEmployee)(ids, ctx.start, ctx.end, t),
        (0, payrollRules_1.overtimeByEmployee)(ids, ctx.start, ctx.end, ctx.settings, t, ctx.fx.decimals),
        (0, payrollRules_1.advancesByEmployee)(ids, period, t, ctx.fx),
        lateLeftFor(ids, period, ctx.settings, payrollId),
        (0, resignationRules_1.leavingByEmployee)(ids, ctx.start, ctx.end, ctx.settings, t),
        (0, assetRules_1.assetDuesByEmployee)(ids, period, ctx.fx.currency_id, t),
        (0, extraPayRules_1.extraPayByEmployee)(ids, period, ctx.fx.currency_id, t),
    ]);
    return { attendance, overtime, advances, lateLeft, leaving, assets, extra };
};
/**
 * ຄົນທີ່ການລາອອກອະນຸມັດແລ້ວ ແລະ ມື້ສຸດທ້າຍຢູ່ໃນຮອບ = ຄິດຄືອອກແລ້ວ (ກ່ອນຮອດມື້ທີ່ລະບົບປ່ຽນສະຖານະ): ຫຼັງມື້ສຸດທ້າຍບໍ່ນັບ,
 * ຫັກເງິນເບີກຄ້າງທັງໝົດ
 */
const asLeaving = (emp, leaving) => {
    if (!leaving)
        return emp;
    const plain = typeof emp?.get === "function" ? emp.get({ plain: true }) : emp;
    return { ...plain, work_status: workCalendar_1.RESIGNED, end_date: leaving.last_day };
};
/** ມື້ລາທີ່ເຫຼືອຂອງຄົນ (undefined = ບໍ່ຕັດມື້ລາ) */
const lateLeftOf = (lateLeft, id) => (lateLeft ? (lateLeft.has(id) ? lateLeft.get(id) : 0) : undefined);
/** ລາຍການເງິນອຸດໜູນ / ສະຫວັດດີການ / ລາຍໄດ້ເພີ່ມ → ຖັນຂອງແຖວ (ຍອດລວມ + JSON ຂອງລາຍການ) */
const itemFieldsOf = (items, decimals) => ({
    ...(0, payTerms_1.allowanceTotals)(items, decimals),
    allowance_items: items.length ? JSON.stringify(items) : null,
});
/**
 * ແຖວເງິນເດືອນຂອງພະນັກງານ: ສຳເນົາຂໍ້ມູນພະນັກງານ + ສະຖິຕິການເຂົ້າວຽກ + OT ແລະ ງວດເງິນເບີກຂອງເດືອນ + ຄ່າທີ່ປ້ອນເອງ (ຈາກແຖວເດີມ ຖ້າມີ)
 * → ຄິດໃໝ່ທັງແຖວ. ລາອອກແລ້ວ = ຫັກເງິນເບີກທີ່ຄ້າງທັງໝົດໃນເງິນເດືອນງວດນີ້ (ຫັກບໍ່ໝົດ HR ຮັບຄືນເງິນສົດ)
 */
const buildLine = (person, ctx, src, existing) => {
    const id = Number(person._uuid);
    const leaving = src.leaving.get(id);
    const emp = asLeaving(person, leaving);
    const attendance = src.attendance.get(id) ?? new Map();
    const ot = src.overtime.get(id) ?? payrollRules_1.NO_OVERTIME;
    const advance = src.advances.get(id) ?? payrollRules_1.NO_ADVANCE;
    const { stats, plans, states } = (0, workSchedule_1.monthStatsOf)(emp, attendance, ctx.dates, ctx.sched, ctx.today, ctx.settings.late_grace_minutes);
    // ເງິນເດືອນ (ແບ່ງຕາມມື້ເມື່ອປ່ຽນກາງເດືອນ) + ເງິນອຸດໜູນຕາມປະເພດ + ສະຫວັດດີການລາຍຄົນ — ສະເພາະຂອງສະກຸນໃບນີ້
    const pay = (0, payTerms_1.monthPayOf)(emp, ctx.terms.timeline, ctx.terms.allowances, ctx.dates, plans, states, stats.workdays, { key: ctx.key, decimals: ctx.fx.decimals });
    // ເງິນອຸດໜູນກະ (ຈຳນວນຂອງກະ) ເປັນສະກຸນຂອງບໍລິສັດ — ຄົນທີ່ຮັບສະກຸນອື່ນບໍ່ໄດ້ (HR ຕັ້ງເງິນອຸດໜູນລາຍຄົນແທນ)
    const companyCurrency = ctx.key === ctx.terms.allowances.currency.companyKey;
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
        // ທີ່ລະບົບຄິດໃຫ້ + ລາຍໄດ້ເພີ່ມທີ່ປ້ອນຂອງເດືອນ
        ...itemFieldsOf([...pay.allowance_items, ...(src.extra.get(id) ?? [])], ctx.fx.decimals),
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
        shift_allowance: companyCurrency ? stats.shift_allowance : 0,
        // ກະເພີ່ມ (2 ກະໃນມື້ດຽວ): ຄ່າແຮງຕາມຊົ່ວໂມງ (ທຸກສະກຸນ) + ເງິນອຸດໜູນຂອງກະ (ສະກຸນຂອງບໍລິສັດ ຄືເງິນອຸດໜູນກະ)
        extra_shifts: stats.extra_shifts,
        extra_shift_minutes: stats.extra_minutes,
        extra_shift_allowance: companyCurrency ? stats.extra_allowance : 0,
        minutes_per_day: stats.minutes_per_day,
        advance_due: advanceDueOf(emp, advance),
        advance_balance: advance.balance,
        // ລາອອກ: ເງິນຊົດເຊີຍ (ສະເພາະໃບສະກຸນດຽວກັນ — null = ກີບ) + ມື້ລາທີ່ຈ່າຍຄືນ (ເງິນ = ຄ່າແຮງຕໍ່ມື້ຂອງແຖວນີ້ × ມື້)
        resignation_id: leaving?.resignation_id ?? null,
        severance_pay: leaving && (leaving.currency_id ? ctx.terms.allowances.currency.keyOf(leaving.currency_id) : 0) === ctx.key ? leaving.severance : 0,
        leave_payout_days: leaving?.leave_days ?? 0,
        // ຊັບສິນທີ່ເສຍຫາຍ / ເສຍ: ລາຍການ (ສະລິບ) — ເງິນຫັກຄິດໃນ computeLine (ບໍ່ເກີນເງິນທີ່ເຫຼືອ)
        asset_note: src.assets.get(id)?.note ?? null,
    };
    const input = { ...snapshot, ...manual, late_leave_left: lateLeftOf(src.lateLeft, id), asset_due: src.assets.get(id)?.amount ?? 0 };
    return { ...snapshot, ...manual, ...(0, payrollRules_1.computeLine)(input, ctx.settings, stats.minutes_per_day, ctx.fx) };
};
/** ສະກຸນ / ອັດຕາ ຂອງໃບຮ່າງ ຕາມ context (ຂຽນລົງໃບທຸກຄັ້ງທີ່ຄິດໄລ່) */
const fxFieldsOf = (fx) => ({ currency_id: fx.currency_id, fx_rate: (0, payCurrency_1.isBaseFx)(fx) ? null : fx.rate });
/** "ເງິນເດືອນ 12/2026" — ໃບທີ່ບໍ່ແມ່ນກີບ ບອກສະກຸນນຳ (1 ເດືອນມີຫຼາຍໃບໄດ້): "ເງິນເດືອນ 12/2026 (USD)" */
const payrollTitle = (payroll, fx) => `ເງິນເດືອນ ${periodText(payroll.period)}${(0, payCurrency_1.isBaseFx)(fx) ? "" : ` (${fx.code})`}`;
/** ເລກທີການຈ່າຍ: SAL-2026-12 (ກີບ), SAL-2026-12-USD */
const payNumberOf = (payroll, fx) => `SAL-${payroll.period}${(0, payCurrency_1.isBaseFx)(fx) ? "" : `-${fx.code}`}`;
/** ງວດເງິນເບີກທີ່ຕ້ອງຫັກເດືອນນີ້ — ລາອອກແລ້ວ = ຍອດຄ້າງທັງໝົດ */
const advanceDueOf = (emp, advance) => (Number(emp.work_status) === workCalendar_1.RESIGNED ? advance.balance : advance.due);
/** ຄິດຍອດລວມຂອງໃບຈາກທຸກແຖວ */
const refreshTotals = async (payroll, t) => {
    const lines = await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
    const sum = (pick) => (0, payCurrency_1.roundMoney)(lines.reduce((n, l) => n + pick(l), 0), 2);
    const n = (v) => Number(v) || 0;
    await payroll.update({
        employees: lines.length,
        total_base: sum((l) => n(l.base_pay)),
        total_attendance_deduction: sum((l) => n(l.absence_deduction) + n(l.late_deduction)),
        total_additions: sum((l) => n(l.allowance) + n(l.allowance_auto) + n(l.overtime) + n(l.shift_allowance) + n(l.extra_shift_pay) + n(l.bonus)
            + n(l.severance_pay) + n(l.leave_payout)),
        total_gross: sum((l) => n(l.gross)),
        total_sso_employee: sum((l) => n(l.sso_employee)),
        total_sso_employer: sum((l) => n(l.sso_employer)),
        total_tax: sum((l) => n(l.tax)),
        // ຫັກອື່ນ + ຫັກຄ່າຊັບສິນ = ບັນຊີ "ຍອດຫັກອື່ນຈາກເງິນເດືອນ" ດຽວກັນຕອນລົງບັນຊີ
        total_other_deduction: sum((l) => n(l.other_deduction) + n(l.asset_deduction)),
        total_advance_deduction: sum((l) => n(l.advance_deduction)),
        total_net: sum((l) => n(l.net)),
        total_sso_employee_lak: sum((l) => n(l.sso_employee_lak)),
        total_sso_employer_lak: sum((l) => n(l.sso_employer_lak)),
        total_tax_lak: sum((l) => n(l.tax_lak)),
        updatedAt: new Date(),
    }, { transaction: t });
};
/** ລາຍຈ່າຍທີ່ບັນທຶກຄູ່ກັບໃບເງິນເດືອນ (ຕິກ "ບັນທຶກເປັນລາຍຈ່າຍ" ຕອນຈ່າຍ) */
const expenseOf = (payrollId) => expenseModel_1.default.findOne({ where: { payroll_id: payrollId }, attributes: ["_uuid", "number", "status"], include: [journalHelpers_1.subInclude] });
const reply = async (res, id, message) => {
    const saved = await findFull(id);
    res.status(200).json({ message, data: saved && { ...(await presentFx(saved)), expense: await expenseOf(id) } });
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
/** ໃບນີ້ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍໄດ້ບໍ: ມີພະນັກງານ, ມີອັດຕາແລກປ່ຽນ (ສະກຸນອື່ນ), ບໍ່ມີໃຜສຸດທິຕິດລົບ, ຍອດລວມ > 0 — ຄືນຂໍ້ຄວາມ ຫຼື null */
const payProblemOf = (payroll, lines, fx) => {
    if (!lines.length)
        return "ໃບເງິນເດືອນນີ້ບໍ່ມີພະນັກງານ";
    const noRate = (0, payCurrency_1.missingRateOf)(fx);
    if (noRate)
        return noRate;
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
const notifyPaid = (payroll, lines, actor, fx) => (0, notificationController_1.notify)(lines.map((l) => ({
    employee_id: Number(l.employee_id),
    type: "payroll",
    title: `${payrollTitle(payroll, fx)} ໂອນແລ້ວ 💰`,
    body: `ຍອດສຸດທິ ${(0, payCurrency_1.moneyText)(l.net, fx)}${Number(l.advance_deduction) > 0 ? ` (ຫັກເງິນເບີກ ${(0, payCurrency_1.moneyText)(l.advance_deduction, fx)})` : ""} — ເບິ່ງສະລິບເງິນເດືອນໄດ້ໃນແອັບ`,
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
        const [row, locked] = await Promise.all([(0, payrollRules_1.payrollSetting)(), (0, payrollRules_1.payrollTaxLocked)()]);
        res.status(200).json({ data: (0, payrollRules_1.presentSettings)(row), defaults: payrollRules_1.DEFAULT_SETTINGS, tax_locked: locked });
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
        const row = await (0, payrollRules_1.findPayrollSetting)();
        // ສະກຸນເງິນເດືອນຂອງບໍລິສັດ = ສະກຸນຂອງຄົນທີ່ບໍ່ໄດ້ຕັ້ງສະກຸນເອງ + ເງິນອຸດໜູນຕາມຕຳແໜ່ງ / ກະ (ບໍ່ສົ່ງ = ຄືເກົ່າ; LAK = null).
        // ປ່ຽນໄດ້ເມື່ອບໍ່ມີໃບລໍຖ້າບັນຊີຈ່າຍ ແລະ ເງິນເບີກທີ່ຍັງບໍ່ຈົບ (ເປັນສະກຸນເກົ່າ); ໃບຮ່າງ: ຄົນເຫຼົ່ານັ້ນຍ້າຍໄປໃບສະກຸນໃໝ່ເອງ
        const oldCurrency = Number(row?.currency_id) || null;
        let currencyId = oldCurrency;
        if (body.currency_id !== undefined) {
            const wanted = Number(body.currency_id) || null;
            if (wanted && !(await (0, currencies_1.currencyMap)()).has(wanted))
                return fail("ບໍ່ພົບສະກຸນເງິນທີ່ເລືອກ");
            currencyId = (await (0, payCurrency_1.currencyFx)(wanted)).currency_id;
        }
        if (currencyId !== oldCurrency) {
            if (await payroll_1.default.count({ where: { status: payroll_1.PAYROLL_SUBMITTED } }))
                return fail("ມີໃບເງິນເດືອນລໍຖ້າບັນຊີຈ່າຍ — ຈ່າຍ ຫຼື ດຶງຄືນກ່ອນ ຈຶ່ງປ່ຽນສະກຸນເງິນເດືອນໄດ້");
            if (await salaryAdvance_1.default.count({ where: { status: { [sequelize_1.Op.in]: [1, 2, 3] } } })) {
                return fail("ຍັງມີເງິນເບີກລ່ວງໜ້າທີ່ລໍຖ້າ / ຍັງຫັກບໍ່ໝົດ (ເປັນສະກຸນເກົ່າ) — ໃຫ້ຈົບກ່ອນ ຈຶ່ງປ່ຽນສະກຸນເງິນເດືອນໄດ້");
            }
        }
        // ມາຊ້າ: 1 ຕັດເງິນ / 2 ຕັດມື້ລາພັກ (ຕ້ອງເລືອກປະເພດລາທີ່ໃຊ້ງານຢູ່)
        const lateMethod = Number(body.late_method ?? row?.late_method ?? payrollRules_1.DEFAULT_SETTINGS.late_method);
        if (!payrollRules_1.LATE_METHODS.includes(lateMethod))
            return fail("ວິທີຫັກມາຊ້າບໍ່ຖືກຕ້ອງ");
        // ບໍ່ສົ່ງ = ຄືເກົ່າ; ສົ່ງ null / "" = ລ້າງ (ແບບຕັດມື້ລາ ຈຶ່ງຕ້ອງເລືອກໃໝ່)
        const lateTypeId = Number(body.late_leave_type_id !== undefined ? body.late_leave_type_id : row?.late_leave_type_id) || null;
        if (lateMethod === payrollRules_1.LATE_LEAVE && !(lateTypeId && (await leaveType_1.default.count({ where: { _uuid: lateTypeId, status: 1 } })))) {
            return fail("ກະລຸນາເລືອກປະເພດການລາທີ່ຈະຕັດມື້ແທນມາຊ້າ");
        }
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
            // ເວັບລຸ້ນເກົ່າບໍ່ສົ່ງ = ຄ່າເດີມ
            ot_request_enabled: flag(body.ot_request_enabled ?? row?.ot_request_enabled ?? 1),
            advance_max_percent: advancePercent,
            advance_max_installments: advanceInstallments,
            budget_category_id: Number(body.budget_category_id) || null,
            cutoff_day: cutoff,
            currency_id: currencyId,
            late_method: lateMethod,
            late_leave_type_id: lateTypeId,
            updatedbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
        };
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
/**
 * ສະກຸນທີ່ຍັງບໍ່ມີໃບຂອງເດືອນ period (ເດືອນທີ່ມີໃບແລ້ວຢ່າງໜ້ອຍ 1 ໃບ) — ເຊັ່ນ ຄົນຕ່າງປະເທດເຂົ້າວຽກໃໝ່ຫຼັງສ້າງໃບ: ໜ້າເວັບສະແດງປຸ່ມສ້າງ.
 * ອ່ານແບບເບົາ: ພະນັກງານທີ່ຕ້ອງຈ່າຍ + ການເຄື່ອນໄຫວປ່ຽນສະກຸນ (ບໍ່ໂຫຼດເວລາເຮັດວຽກ / ການເຂົ້າວຽກ)
 */
const missingCurrenciesOf = async (period, existing) => {
    const have = new Set(existing.filter((p) => p.period === period).map(keyOfPayroll));
    if (!have.size)
        return [];
    const cycle = await (0, payCycle_1.cycleOf)(period);
    const people = await employee_1.default.findAll({
        where: {
            [sequelize_1.Op.and]: [
                { [sequelize_1.Op.or]: [{ start_date: null }, { start_date: { [sequelize_1.Op.lte]: cycle.end } }] },
                { [sequelize_1.Op.or]: [{ work_status: workCalendar_1.WORKING }, { work_status: workCalendar_1.RESIGNED, end_date: { [sequelize_1.Op.gte]: cycle.start } }] },
            ],
        },
        attributes: ["_uuid", "currency_id"],
    });
    const [timeline, keys] = await Promise.all([
        (0, movementTimeline_1.loadTimeline)(people.map((e) => e._uuid), "currency"),
        (0, payCurrency_1.currencyKeys)((await (0, payrollRules_1.payrollSetting)())?.currency_id),
    ]);
    const missing = new Set();
    for (const e of people) {
        const key = keys.keyOf((0, movementTimeline_1.valueAt)(e, timeline.get(e._uuid), "currency", cycle.end));
        if (!have.has(key))
            missing.add(key);
    }
    return Promise.all([...missing].map(async (key) => ({ period, currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.currencyFx)(key || null)) })));
};
/**
 * POST /payroll/fetch { year? } — ໃບເງິນເດືອນ (ບໍ່ມີລາຍຄົນ) ໃໝ່ສຸດກ່ອນ — ເດືອນໜຶ່ງມີຫຼາຍໃບໄດ້ (1 ໃບ ຕໍ່ ສະກຸນ); ບໍ່ສົ່ງປີ = ທັງໝົດ.
 * missing = ສະກຸນທີ່ຍັງບໍ່ມີໃບ ຂອງເດືອນນີ້ / ເດືອນກ່ອນ (POST /payroll/create ສ້າງເພີ່ມ)
 */
const getPayrolls = async (req, res) => {
    try {
        const year = String(req.body?.year ?? "");
        const where = /^\d{4}$/.test(year) ? { period: { [sequelize_1.Op.like]: `${year}-%` } } : {};
        // ເດືອນໃໝ່ສຸດກ່ອນ; ເດືອນດຽວກັນ (ແຍກສະກຸນ) ໃບກີບກ່ອນ
        const rows = await payroll_1.default.findAll({ where, order: [["period", "DESC"], ["currency_id", "ASC"]], include: [{ ...journalHelpers_1.accountInclude, as: "account" }] });
        const payerIds = [...new Set(rows.map((r) => Number(r.paidbyid)).filter(Boolean))];
        const [current, settings, payers] = await Promise.all([
            (0, payCycle_1.currentPayrollPeriod)(),
            (0, payrollRules_1.loadPayrollSettings)(),
            payerIds.length ? userModel_1.default.findAll({ where: { user_uuid: payerIds }, attributes: ["user_uuid", "user_name"] }) : [],
        ]);
        const nameOf = new Map(payers.map((u) => [Number(u.user_uuid), u.user_name]));
        // cutoff_day: ໜ້າເວັບຄິດຮອບຂອງເດືອນທີ່ຍັງບໍ່ສ້າງໃບ (ໃບທີ່ມີແລ້ວມີ start_date / end_date ຂອງມັນ)
        const data = await Promise.all(rows.map(async (r) => ({ ...(await presentFx(r)), paid_by: nameOf.get(Number(r.paidbyid)) ?? null })));
        const missing = (await Promise.all([current, (0, payCycle_1.prevPeriod)(current)].map((period) => missingCurrenciesOf(period, rows)))).flat();
        res.status(200).json({ data, current_period: current, cutoff_day: settings.cutoff_day, missing });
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
                        attributes: ["_uuid", "period", "workdays", "number", "pay_date", "currency_id", "fx_rate"],
                    }],
                order: [[{ model: payroll_1.default, as: "payroll" }, "period", "DESC"]],
            }),
            (0, workCalendar_1.findCompany)(),
        ]);
        // ສະກຸນຂອງແຕ່ລະໃບ (ສະລິບເກົ່າເປັນກີບ — ບໍລິສັດປ່ຽນສະກຸນພາຍຫຼັງ)
        const fxOf = new Map();
        for (const l of lines)
            if (!fxOf.has(l.payroll._uuid))
                fxOf.set(l.payroll._uuid, await (0, payCurrency_1.payrollFxOf)(l.payroll));
        res.status(200).json({
            data: lines.map((l) => ({ ...presentLine(l), currency: (0, payCurrency_1.fxJson)(fxOf.get(l.payroll._uuid)) })),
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
        const wanted = String(req.query.month ?? "");
        const period = workCalendar_1.PERIOD.test(wanted) ? wanted : current;
        if (period > current) {
            res.status(400).json({ message: "ເດືອນທີ່ຍັງບໍ່ຮອດ ກວດເງິນເດືອນບໍ່ໄດ້" });
            return;
        }
        const { employee } = self;
        const employeeId = employee._uuid;
        // ຮອບ + ຕັ້ງຄ່າ → ເງື່ອນໄຂຂອງເດືອນ → ສະກຸນເງິນເດືອນຂອງຂ້ອຍ → ໃບຂອງສະກຸນນັ້ນ, ແລ້ວອ່ານການເຂົ້າວຽກ, OT ແລະ ແຖວເດີມພ້ອມກັນ
        const [cycle, settings] = await Promise.all([(0, payCycle_1.cycleOf)(period), (0, payrollRules_1.loadPayrollSettings)()]);
        const month = await monthContextIn(cycle, settings, [employeeId]);
        const key = payKeyOf(employee, month);
        const payroll = await payroll_1.default.findOne({
            where: { period, currency_id: key || null }, attributes: ["_uuid", "period", "status", "pay_date", "currency_id", "fx_rate", "fx_rate_manual"],
        });
        const ctx = await inCurrency(month, key, payroll);
        const [existing, src] = await Promise.all([
            payroll ? payrollLine_1.default.findOne({ where: { payroll_id: payroll._uuid, employee_id: employeeId } }) : null,
            sourcesOf(ctx, [employeeId], period, payroll?._uuid ?? null),
        ]);
        const rows = src.attendance.get(employeeId) ?? new Map();
        const { stats } = (0, workSchedule_1.monthStatsOf)(employee, rows, ctx.dates, ctx.sched, ctx.today, settings.late_grace_minutes);
        const paid = !!payroll && Number(payroll.status) === payroll_1.PAYROLL_PAID && !!existing;
        const line = paid ? existing : buildLine(employee, ctx, src, existing ?? undefined);
        // ຈ່າຍແລ້ວ = ສະກຸນຂອງໃບ; ອື່ນ = ສະກຸນເງິນເດືອນຂອງຂ້ອຍ (ອັດຕາຂອງໃບຮ່າງ / ວັນສິ້ນຮອບ)
        const fx = paid ? await (0, payCurrency_1.payrollFxOf)(payroll) : ctx.fx;
        res.status(200).json({
            period,
            currency: (0, payCurrency_1.fxJson)(fx),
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
                late_method: settings.late_method,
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
        res.status(200).json({ data: { ...(await presentFx(row)), expense: await expenseOf(row._uuid) }, settings: await (0, payrollRules_1.loadPayrollSettings)() });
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
        const [{ start, end }, fx] = await Promise.all([(0, payCycle_1.cycleOf)(period), (0, payCurrency_1.currencyFx)(settings.currency_id)]);
        // currency = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ (ສະກຸນຂອງຄົນທີ່ບໍ່ໄດ້ຕັ້ງສະກຸນ, ເງິນອຸດໜູນຕາມຕຳແໜ່ງ / ກະ) — ຄົນທີ່ຕັ້ງສະກຸນເອງ ໜ້າ HR ໃຊ້ currency_id ຂອງຄົນ
        res.status(200).json({ current_period: period, cutoff_day: settings.cutoff_day, start, end, currency: (0, payCurrency_1.fxJson)(fx), late_method: settings.late_method });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll cycle");
    }
};
exports.getPayrollCycle = getPayrollCycle;
/**
 * POST /payroll/create { period: "YYYY-MM" } — ສ້າງໃບຮ່າງ + ລາຍຄົນຂອງທຸກຄົນທີ່ຕ້ອງຈ່າຍ: 1 ໃບ ຕໍ່ ສະກຸນເງິນເດືອນ
 * (ສະກຸນທີ່ມີໃບຂອງເດືອນແລ້ວ ຂ້າມ — ເອີ້ນຊ້ຳ = ສ້າງສະເພາະສະກຸນທີ່ຍັງບໍ່ມີ ເຊັ່ນ ຄົນຕ່າງປະເທດເຂົ້າວຽກໃໝ່). data = ໃບທຳອິດທີ່ສ້າງ
 */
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
        const month = await monthContextOf(period, t);
        const employees = await eligibleEmployees(month, t);
        if (!employees.length)
            return fail(`ບໍ່ມີພະນັກງານທີ່ຕ້ອງຈ່າຍເງິນເດືອນໃນຮອບ ${(0, payCycle_1.cycleText)(month.start, month.end)}`);
        // ສະກຸນທີ່ມີໃບຂອງເດືອນແລ້ວ (ຮ່າງ / ສົ່ງ / ຈ່າຍ) ບໍ່ສ້າງຊ້ຳ
        const existing = await payroll_1.default.findAll({ where: { period }, attributes: ["currency_id"], raw: true, transaction: t });
        const have = new Set(existing.map(keyOfPayroll));
        const todo = byPayKey(employees, month).filter(([key]) => !have.has(key));
        if (!todo.length)
            return fail(`ເດືອນ ${periodText(period)} ມີໃບເງິນເດືອນແລ້ວ${existing.length > 1 ? " (ຄົບທຸກສະກຸນ)" : ""}`);
        const created = [];
        for (const [key, people] of todo) {
            const payroll = (await draftFor(period, month, key, Number((0, bansiHelpers_1.actorOf)(req)) || null, t));
            const ctx = await inCurrency(month, key, payroll, t);
            const src = await sourcesOf(ctx, people.map((e) => e._uuid), period, null, t);
            await payrollLine_1.default.bulkCreate(people.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, ctx, src) })), { transaction: t });
            await refreshTotals(payroll, t);
            created.push(payroll._uuid);
        }
        await t.commit();
        await reply(res, created[0], `Successfully created payroll (${created.length})`);
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error creating payroll");
    }
};
exports.createPayroll = createPayroll;
/**
 * ໃບຮ່າງຂອງເດືອນ period ສະກຸນ key — ມີແລ້ວ = ໃບນັ້ນ (ລັອກແຖວ), ບໍ່ມີ = ສ້າງໃໝ່ (ຍັງບໍ່ມີລາຍຄົນ).
 * ໃບຂອງສະກຸນນັ້ນສົ່ງ / ຈ່າຍແລ້ວ = null (ເພີ່ມຄົນບໍ່ໄດ້)
 */
const draftFor = async (period, month, key, actor, t) => {
    const found = await payroll_1.default.findOne({ where: { period, currency_id: key || null }, transaction: t, lock: t.LOCK.UPDATE });
    if (found)
        return Number(found.status) === payroll_1.PAYROLL_DRAFT ? found : null;
    const fx = (await inCurrency(month, key, null, t)).fx;
    return payroll_1.default.create({
        period, start_date: month.start, end_date: month.end, workdays: workdaysOf(month), status: payroll_1.PAYROLL_DRAFT, ...fxFieldsOf(fx), createdbyid: actor,
    }, { transaction: t });
};
/**
 * ຄົນທີ່ສະກຸນເງິນເດືອນປ່ຽນ (ການເຄື່ອນໄຫວ / ແກ້ຂໍ້ມູນ / ສະກຸນຂອງບໍລິສັດ) ຖືກເອົາອອກຈາກໃບຮ່າງເກົ່າແລ້ວ → ເພີ່ມເຂົ້າໃບຮ່າງຂອງສະກຸນໃໝ່
 * ໃນເດືອນດຽວກັນ (ຍັງບໍ່ມີ = ສ້າງ). ໃບຂອງສະກຸນນັ້ນສົ່ງ / ຈ່າຍແລ້ວ = ຂ້າມ — HR ເພີ່ມໄດ້ຫຼັງດຶງຄືນ (ຄິດໄລ່ໃໝ່)
 */
const placeInCurrency = async (period, month, people, t) => {
    for (const [key, list] of byPayKey(people, month)) {
        const payroll = await draftFor(period, month, key, null, t);
        if (!payroll)
            continue;
        const have = new Set((await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, attributes: ["employee_id"], raw: true, transaction: t }))
            .map((l) => Number(l.employee_id)));
        const add = list.filter((e) => !have.has(Number(e._uuid)));
        if (!add.length)
            continue;
        const ctx = await inCurrency(month, key, payroll, t);
        const src = await sourcesOf(ctx, add.map((e) => Number(e._uuid)), period, payroll._uuid, t);
        await payrollLine_1.default.bulkCreate(add.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, ctx, src) })), { transaction: t });
        await refreshTotals(payroll, t);
    }
};
/**
 * PUT /payroll/recalc/:id — ຄິດໄລ່ໃໝ່ (ໃບຮ່າງ): ດຶງເງິນເດືອນພື້ນຖານ/ບັນຊີທະນາຄານ/ການເຂົ້າວຽກ/OT ແລະ ຕັ້ງຄ່າລ່າສຸດ,
 * ເພີ່ມຄົນຂອງສະກຸນນີ້ທີ່ຍັງບໍ່ມີ; ຄົນທີ່ສະກຸນປ່ຽນ ຍ້າຍໄປໃບຂອງສະກຸນໃໝ່. ເງິນເພີ່ມ/ຫັກທີ່ປ້ອນເອງ ແລະ ຄ່າທີ່ກຳນົດເອງ ຢູ່ຄືເກົ່າ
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
        const month = await monthContextOf(payroll.period, t);
        const key = keyOfPayroll(payroll);
        const ctx = await inCurrency(month, key, payroll, t);
        const lines = await payrollLine_1.default.findAll({ where: { payroll_id: payroll._uuid }, transaction: t });
        const everyone = await eligibleEmployees(month, t);
        const eligible = everyone.filter((e) => payKeyOf(e, month) === key);
        const lineEmployeeIds = lines.map((l) => Number(l.employee_id));
        const extra = await employee_1.default.findAll({
            where: { _uuid: { [sequelize_1.Op.in]: lineEmployeeIds.filter((id) => !everyone.some((e) => e._uuid === id)) } },
            include: employeeInclude,
            transaction: t,
        });
        const employees = new Map([...everyone, ...extra].map((e) => [e._uuid, e]));
        const src = await sourcesOf(ctx, [...employees.keys()], payroll.period, payroll._uuid, t);
        const moved = [];
        for (const line of lines) {
            const emp = employees.get(Number(line.employee_id));
            if (!emp)
                continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
            if (payKeyOf(emp, month) !== key) {
                // ສະກຸນເງິນເດືອນປ່ຽນ → ໄປໃບຂອງສະກຸນໃໝ່ (ຍອດທີ່ປ້ອນເອງເປັນສະກຸນເກົ່າ — ບໍ່ເອົາໄປ)
                moved.push(emp);
                await line.destroy({ transaction: t });
                continue;
            }
            await line.update({ ...buildLine(emp, ctx, src, line), updatedAt: new Date() }, { transaction: t });
        }
        const missing = eligible.filter((e) => !lineEmployeeIds.includes(e._uuid));
        if (missing.length) {
            await payrollLine_1.default.bulkCreate(missing.map((e) => ({ payroll_id: payroll._uuid, ...buildLine(e, ctx, src) })), { transaction: t });
        }
        await payroll.update({ workdays: workdaysOf(month), start_date: ctx.start, end_date: ctx.end, ...fxFieldsOf(ctx.fx) }, { transaction: t });
        await refreshTotals(payroll, t);
        if (moved.length)
            await placeInCurrency(payroll.period, month, moved, t);
        await t.commit();
        await reply(res, payroll._uuid, `Successfully recalculated payroll (+${missing.length}${moved.length ? `, -${moved.length}` : ""})`);
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error recalculating payroll");
    }
};
exports.recalcPayroll = recalcPayroll;
/** ຄ່າທີ່ປ້ອນເອງຈາກ body ທັບແຖວເດີມ — ບໍ່ສົ່ງ = ຄືເກົ່າ; ຈຳນວນເງິນຕິດລົບ = error; ປັດຕາມທົດສະນິຍົມຂອງສະກຸນ */
const manualOf = (line, body, decimals = 0) => {
    const manual = Object.fromEntries(MANUAL_FIELDS.map((f) => [f, line[f]]));
    for (const field of MONEY_FIELDS) {
        if (body[field] === undefined)
            continue;
        const n = Number(body[field]);
        if (!Number.isFinite(n) || n < 0)
            return { error: "ຈຳນວນເງິນຕ້ອງບໍ່ຕິດລົບ" };
        manual[field] = (0, payCurrency_1.roundMoney)(n, decimals);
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
/** ສະກຸນ + ອັດຕາ ຂອງໃບຮ່າງ (ສະກຸນຂອງໃບ + ວັນສິ້ນຮອບ / ອັດຕາທີ່ HR ແກ້) */
const draftFxFor = async (payroll, t) => (0, payCurrency_1.draftFxOf)(keyOfPayroll(payroll) || null, payroll, (await (0, payCycle_1.cycleOf)(payroll.period, t)).end, t);
/**
 * ຄິດແຖວໃໝ່ດ້ວຍຕັ້ງຄ່າ, ເວລາເຮັດວຽກ, ບັນທຶກ OT, ເງິນເບີກ, ມື້ລາ ແລະ ລາຍໄດ້ເພີ່ມປັດຈຸບັນ (ບັນທຶກຫຼັງສ້າງໃບ ກໍ່ຂຶ້ນທັນທີ).
 * entries = ລາຍໄດ້ເພີ່ມທີ່ກຳລັງແກ້ໃນຟອມ (ຍັງບໍ່ບັນທຶກ)
 */
const recompute = async (line, manual, payroll, t, entries = []) => {
    const employeeId = Number(line.employee_id);
    const [settings, company, employee, month] = await Promise.all([
        (0, payrollRules_1.loadPayrollSettings)(t),
        (0, workCalendar_1.findCompany)(t),
        employee_1.default.findByPk(employeeId, { attributes: ["work_status"], transaction: t }),
        (0, payCycle_1.cycleOf)(payroll.period, t),
    ]);
    const fx = await (0, payCurrency_1.draftFxOf)(keyOfPayroll(payroll) || null, payroll, month.end, t);
    const [overtime, advances, lateLeft, assets, extra, extraItems] = await Promise.all([
        (0, payrollRules_1.overtimeByEmployee)([employeeId], month.start, month.end, settings, t, fx.decimals),
        (0, payrollRules_1.advancesByEmployee)([employeeId], payroll.period, t, fx),
        lateLeftFor([employeeId], payroll.period, settings, payroll._uuid),
        (0, assetRules_1.assetDuesByEmployee)([employeeId], payroll.period, fx.currency_id, t),
        (0, extraPayRules_1.extraPayByEmployee)([employeeId], payroll.period, fx.currency_id, t),
        entries.length ? (0, extraPayRules_1.loadExtraItems)(t) : [],
    ]);
    const ot = otFieldsOf(overtime.get(employeeId));
    const advance = advances.get(employeeId) ?? payrollRules_1.NO_ADVANCE;
    // ແຖວຂອງຄົນທີ່ອອກໃນຮອບນີ້ (resignation_id) = ຫັກເງິນເບີກຄ້າງທັງໝົດ ຄືຄົນທີ່ອອກແລ້ວ
    const advanceFields = { advance_due: advanceDueOf(line.resignation_id ? { work_status: workCalendar_1.RESIGNED } : employee ?? {}, advance), advance_balance: advance.balance };
    // ນາທີຕໍ່ມື້ຂອງແຖວ (ຕາມກະ/ສາຂາ ຕອນສ້າງ/ຄິດໄລ່ໃໝ່) — ແຖວເກົ່າທີ່ບໍ່ມີ = ເວລາຂອງບໍລິສັດ
    const minutesPerDay = Number(line.minutes_per_day) || (0, workCalendar_1.workRulesOf)(company).minutesPerDay;
    // ຄ່າຊັບສິນທີ່ຫັກເດືອນນີ້ (ຕາມການຮັບຄືນປັດຈຸບັນ)
    const asset = assets.get(employeeId);
    const assetFields = { asset_note: asset?.note ?? null };
    // ເງິນອຸດໜູນ / ສະຫວັດດີການຂອງແຖວຢູ່ຄືເກົ່າ — ປ່ຽນແຕ່ລາຍໄດ້ເພີ່ມ
    const auto = (json(line.allowance_items) ?? []).filter((item) => !item.extra_id);
    const extraNow = extra.get(employeeId) ?? [];
    const itemFields = itemFieldsOf([...auto, ...(entries.length ? (0, extraPayRules_1.overlayExtra)(extraNow, entries, extraItems) : extraNow)], fx.decimals);
    const input = { ...line.get({ plain: true }), ...manual, ...itemFields, ...ot, ...advanceFields, late_leave_left: lateLeftOf(lateLeft, employeeId), asset_due: asset?.amount ?? 0 };
    return { ...itemFields, ...ot, ...advanceFields, ...assetFields, ...(0, payrollRules_1.computeLine)(input, settings, minutesPerDay, fx) };
};
/** ລາຍໄດ້ເພີ່ມທີ່ສົ່ງມາກັບຟອມແກ້ລາຍຄົນ (body.extra_items) — ບໍ່ສົ່ງ = ບໍ່ແຕະ */
const extraEntriesOf = async (line, payroll, body, fx, t) => {
    if (body?.extra_items === undefined)
        return [];
    const [items, current] = await Promise.all([
        (0, extraPayRules_1.loadExtraItems)(t), (0, extraPayRules_1.extraPayByEmployee)([Number(line.employee_id)], payroll.period, fx.currency_id, t),
    ]);
    const have = new Set((current.get(Number(line.employee_id)) ?? []).map((item) => Number(item.extra_id)));
    return (0, extraPayRules_1.parseExtraEntries)(body.extra_items, items, have, fx.decimals);
};
/**
 * ໃຫ້ໃບເງິນເດືອນຮ່າງຂອງເດືອນ (ທຸກສະກຸນ) ຕາມຂໍ້ມູນຕົ້ນທາງທັນທີ (ບໍ່ຕ້ອງກົດຄິດໄລ່ໃໝ່) — ເອີ້ນຫຼັງ ການເຂົ້າວຽກ / ລາພັກ / ວັນພັກ / OT /
 * ເງິນເບີກ / ຂໍ້ມູນພະນັກງານ / ຕັ້ງຄ່າ ປ່ຽນ. employeeIds = null ທຸກແຖວຂອງໃບ. ສະເພາະແຖວທີ່ມີຢູ່ (ຄົນທີ່ HR ເອົາອອກບໍ່ກັບມາເອງ);
 * ຄ່າທີ່ປ້ອນເອງຢູ່ຄືເກົ່າ. ຄົນທີ່ສະກຸນເງິນເດືອນປ່ຽນ ຍ້າຍໄປໃບຮ່າງຂອງສະກຸນໃໝ່ (ໃບຮ່າງທີ່ບໍ່ເຫຼືອໃຜຍ້ອນການຍ້າຍ = ລຶບ).
 * ບໍ່ມີໃບຮ່າງ / ໃບຈ່າຍແລ້ວ = ບໍ່ເຮັດຫຍັງ. ບໍ່ throw — ວຽກຫຼັກບັນທຶກແລ້ວ, HR ຍັງກົດຄິດໄລ່ໃໝ່ໄດ້
 */
const syncDraftPayroll = (period, employeeIds = null) => 
// ໃບເງິນເດືອນເປັນຂອງທັງບໍລິສັດ — ຄິດຄືນຄົບທຸກຄົນ ເຖິງວ່າຫົວໜ້າສາຂາເປັນຜູ້ແກ້ຂໍ້ມູນ
(0, tenant_1.acrossBranches)(() => syncDraft(period, employeeIds));
exports.syncDraftPayroll = syncDraftPayroll;
const syncDraft = async (period, employeeIds) => {
    if (employeeIds && !employeeIds.length)
        return;
    const t = await payroll_1.default.sequelize.transaction();
    try {
        const drafts = await payroll_1.default.findAll({ where: { period, status: payroll_1.PAYROLL_DRAFT }, order: [["_uuid", "ASC"]], transaction: t, lock: t.LOCK.UPDATE });
        const linesOf = new Map();
        for (const payroll of drafts) {
            linesOf.set(payroll._uuid, await payrollLine_1.default.findAll({
                where: { payroll_id: payroll._uuid, ...(employeeIds ? { employee_id: { [sequelize_1.Op.in]: employeeIds } } : {}) },
                transaction: t,
            }));
        }
        const ids = [...new Set([...linesOf.values()].flat().map((l) => Number(l.employee_id)))];
        if (!ids.length) {
            await t.rollback();
            return;
        }
        const [month, employees] = await Promise.all([
            monthContextOf(period, t, ids),
            employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids } }, include: employeeInclude, transaction: t }),
        ]);
        const byId = new Map(employees.map((e) => [e._uuid, e]));
        const moved = [];
        const emptied = [];
        for (const payroll of drafts) {
            const lines = linesOf.get(payroll._uuid);
            if (!lines.length)
                continue;
            const key = keyOfPayroll(payroll);
            const ctx = await inCurrency(month, key, payroll, t);
            const src = await sourcesOf(ctx, lines.map((l) => Number(l.employee_id)), period, payroll._uuid, t);
            let removed = 0;
            for (const line of lines) {
                const emp = byId.get(Number(line.employee_id));
                if (!emp)
                    continue; // ພະນັກງານຖືກລຶບ — ແຖວຢູ່ຄືເກົ່າ
                if (payKeyOf(emp, month) !== key) {
                    moved.push(emp);
                    removed++;
                    await line.destroy({ transaction: t });
                    continue;
                }
                await line.update({ ...buildLine(emp, ctx, src, line), updatedAt: new Date() }, { transaction: t });
            }
            // ອັດຕາຂອງວັນສິ້ນຮອບ (ອັດຕາທີ່ HR ແກ້ເອງ ຢູ່ຄືເກົ່າ)
            await payroll.update({
                workdays: workdaysOf(month), start_date: ctx.start, end_date: ctx.end, ...fxFieldsOf(ctx.fx), fx_rate_manual: Number(payroll.fx_rate_manual) === 1 ? 1 : 0,
            }, { transaction: t });
            await refreshTotals(payroll, t);
            if (removed)
                emptied.push(payroll);
        }
        if (moved.length) {
            await placeInCurrency(period, month, moved, t);
            for (const payroll of emptied) {
                if (!(await payrollLine_1.default.count({ where: { payroll_id: payroll._uuid }, transaction: t })))
                    await payroll.destroy({ transaction: t });
            }
        }
        await t.commit();
    }
    catch (error) {
        await t.rollback();
        console.error("❌ syncDraftPayroll:", error);
    }
};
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
        for (const period of new Set(drafts.map((row) => String(row.period))))
            await (0, exports.syncDraftPayroll)(period, employeeIds);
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
        const payroll = await payroll_1.default.findByPk(line.payroll_id);
        if (!payroll) {
            res.status(404).json({ message: "ບໍ່ພົບໃບເງິນເດືອນ" });
            return;
        }
        const fx = await draftFxFor(payroll);
        const manual = manualOf(line, req.body || {}, fx.decimals);
        if ("error" in manual) {
            res.status(400).json({ message: manual.error });
            return;
        }
        const entries = await extraEntriesOf(line, payroll, req.body, fx);
        if ("error" in entries) {
            res.status(400).json({ message: entries.error });
            return;
        }
        const data = await recompute(line, manual, payroll, undefined, entries);
        res.status(200).json({ data: { ...data, allowance_items: json(data.allowance_items) ?? [] }, warning: data.net < 0 ? negativeNet(data.net) : null });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error previewing payroll line");
    }
};
exports.previewPayrollLine = previewPayrollLine;
/**
 * PUT /payroll/line/:id { allowance, overtime, bonus, other_deduction, deduction_mode, absence_deduction, late_deduction,
 * sso_mode, sso_employee, sso_employer, tax_mode, tax, note, extra_items } — ແກ້ລາຍຄົນ (ໃບຮ່າງ); *_mode ≠ 0 = ລະບົບຄິດໃຫ້;
 * extra_items = [{ item_id, price, qty }] ລາຍໄດ້ເພີ່ມຂອງເດືອນ (qty 0 = ເອົາອອກ, ລາຍການທີ່ບໍ່ສົ່ງ = ຄືເກົ່າ)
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
        const fx = await draftFxFor(payroll, t);
        const manual = manualOf(line, req.body || {}, fx.decimals);
        if ("error" in manual)
            return fail(400, manual.error);
        const entries = await extraEntriesOf(line, payroll, req.body, fx, t);
        if ("error" in entries)
            return fail(400, entries.error);
        // ລາຍໄດ້ເພີ່ມເກັບແຍກຈາກແຖວ (tbl_extra_pay) — ບັນທຶກກ່ອນ ແລ້ວຄິດແຖວຈາກຂອງທີ່ບັນທຶກ
        await (0, extraPayRules_1.saveExtraEntries)(payroll.period, Number(line.employee_id), fx.currency_id, entries, Number((0, bansiHelpers_1.actorOf)(req)) || null, t);
        const values = await recompute(line, manual, payroll, t);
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
/**
 * PUT /payroll/rate/:id { rate } — ອັດຕາແລກປ່ຽນຂອງໃບຮ່າງສະກຸນຕ່າງປະເທດ (1 ໜ່ວຍ = rate ກີບ) ທີ່ໃຊ້ຄິດອາກອນ / ປກສ ແລະ ລົງບັນຊີ;
 * rate ວ່າງ = ກັບໃຊ້ອັດຕາຂອງວັນສິ້ນຮອບ (ຕາຕະລາງອັດຕາແລກປ່ຽນ). ຄິດທຸກແຖວໃໝ່
 */
const setPayrollRate = async (req, res) => {
    const t = await payroll_1.default.sequelize.transaction();
    const fail = async (code, message) => {
        await t.rollback();
        res.status(code).json({ message });
    };
    try {
        const payroll = await draftOf((0, bansiHelpers_1.decodeId)(req), t);
        if ("code" in payroll)
            return fail(payroll.code, payroll.message);
        const fx = await draftFxFor(payroll, t);
        if ((0, payCurrency_1.isBaseFx)(fx))
            return fail(400, "ໃບເງິນເດືອນນີ້ເປັນສະກຸນກີບ — ບໍ່ຕ້ອງໃຊ້ອັດຕາແລກປ່ຽນ");
        const raw = req.body?.rate;
        const auto = raw === undefined || raw === null || raw === "";
        const rate = auto ? null : Number(raw);
        if (!auto && !(Number.isFinite(rate) && rate > 0 && rate < 1e9))
            return fail(400, "ອັດຕາແລກປ່ຽນຕ້ອງຫຼາຍກວ່າ 0");
        await payroll.update({
            currency_id: fx.currency_id, fx_rate: auto ? null : Math.round(rate * 10000) / 10000, fx_rate_manual: auto ? 0 : 1, updatedAt: new Date(),
        }, { transaction: t });
        await t.commit();
        // ຄິດທຸກແຖວໃໝ່ດ້ວຍອັດຕາໃໝ່ (ອັດຕາອັດຕະໂນມັດ = ອ່ານຈາກຕາຕະລາງຄືນ)
        await (0, exports.syncDraftPayroll)(payroll.period);
        await reply(res, payroll._uuid, "ບັນທຶກອັດຕາແລກປ່ຽນແລ້ວ");
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error saving payroll rate");
    }
};
exports.setPayrollRate = setPayrollRate;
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
        const fx = await (0, payCurrency_1.payrollFxOf)(payroll);
        const problem = payProblemOf(payroll, lines, fx);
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
            start_date: cycle.start, end_date: cycle.end, status: payroll_1.PAYROLL_PAID, number: payNumberOf(payroll, fx), pay_date: payDate.date, account_id: null,
            description: String(req.body?.description ?? "").trim().slice(0, 255) || `ຈ່າຍ${payrollTitle(payroll, fx)}`,
            return_note: null, returnedbyid: null, returnedAt: null, paidbyid: actor, paidAt: new Date(), updatedAt: new Date(),
        }, { transaction: t });
        const settledAdvances = await (0, advanceController_1.applyPayrollRepayments)(payroll, lines, payDate.date, actor, t);
        await t.commit();
        await notifyPaid(payroll, lines, actor, fx);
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
 * (ສະກຸນຂອງໃບ, ຍອດໃຊ້ໄດ້ຕ້ອງພໍ) + ລົງບັນຊີຄູ່ (ໜີ້ ເງິນເດືອນ + ປກສ ບໍລິສັດ / ມີ ເງິນສົດ-ທະນາຄານ, ປກສ ຄ້າງຈ່າຍ,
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
        const fx = await (0, payCurrency_1.payrollFxOf)(payroll);
        const problem = payProblemOf(payroll, lines, fx);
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
        // ຈ່າຍຈາກບັນຊີສະກຸນດຽວກັບໃບເງິນເດືອນ (ກີບ → ບັນຊີກີບ, USD → ບັນຊີ USD …)
        if ((await (0, payCurrency_1.currencyFx)(type?.currency?._id)).currency_id !== fx.currency_id) {
            return fail(400, `ເງິນເດືອນໃບນີ້ເປັນສະກຸນ ${fx.code} — ຈ່າຍໄດ້ສະເພາະບັນຊີສະກຸນ ${fx.code}`);
        }
        if ((Number(account.balance_treasury) || 0) < total)
            return fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍເງິນເດືອນ");
        // ບັນທຶກເປັນລາຍຈ່າຍນຳ — ກວດລາຍການຍ່ອຍກ່ອນເງິນອອກ
        const recordAs = body.expense_sub_id ? await (0, journalHelpers_1.resolveSubCategory)(body.expense_sub_id, 2, { t }) : null;
        if (recordAs && "error" in recordAs)
            return fail(400, recordAs.error);
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const number = payNumberOf(payroll, fx);
        const description = String(body.description ?? "").trim().slice(0, 255) || `ຈ່າຍ${payrollTitle(payroll, fx)}`;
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
        await notifyPaid(payroll, lines, actor, fx);
        await (0, advanceController_1.notifyAdvancesSettled)(settledAdvances, actor);
        // ແຈ້ງ HR ທີ່ສົ່ງໃບນີ້ມາ
        await (0, accountingDesk_1.notifyUser)(payroll.submittedbyid, {
            title: `ບັນຊີຈ່າຍ${payrollTitle(payroll, fx)} ແລ້ວ ✅`,
            body: `${lines.length} ຄົນ · ສຸດທິ ${(0, payCurrency_1.moneyText)(total, fx)} · ${account.acountName ?? ""}`.trim(),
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
        const fx = await (0, payCurrency_1.payrollFxOf)(payroll);
        const problem = payProblemOf(payroll, lines, fx);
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
            title: `${payrollTitle(payroll, fx)} ລໍຖ້າບັນຊີຈ່າຍ 💼`,
            body: `${lines.length} ຄົນ · ສຸດທິ ${(0, payCurrency_1.moneyText)(payroll.total_net, fx)} — HR ສົ່ງມາແລ້ວ, ກວດແລ້ວຢືນຢັນຈ່າຍ`,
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
                title: `ບັນຊີສົ່ງ${payrollTitle(payroll, await (0, payCurrency_1.payrollFxOf)(payroll))} ຄືນ ↩️`,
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
        res.status(200).json({ data: { ...(await presentFx(row)), expense: await expenseOf(row._uuid) }, settings: await (0, payrollRules_1.loadPayrollSettings)() });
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
            attributes: ["_uuid", "period", "number", "pay_date", "currency_id", "fx_rate"],
            include: [{
                    model: payrollLine_1.default, as: "lines",
                    attributes: [
                        "employee_id", "emp_code", "employee_name", "department_name", "gross", "sso_base", "sso_employee", "sso_employer", "taxable", "tax",
                        "gross_lak", "sso_base_lak", "sso_employee_lak", "sso_employer_lak", "taxable_lak", "tax_lak",
                    ],
                }],
            order: [["period", "ASC"]],
        });
        const n = (v) => Math.round((Number(v) || 0) * 100) / 100;
        // ເລກ ປກສ ແລະ ເລກບັດປະຈຳຕົວ (ຂໍ້ມູນພະນັກງານປັດຈຸບັນ) — ໃຊ້ຂຽນແບບແຈ້ງ ປກສ / ອາກອນ
        const ids = [...new Set(rows.flatMap((p) => (p.lines ?? []).map((l) => Number(l.employee_id))))];
        const people = new Map((ids.length
            ? await employee_1.default.findAll({ where: { _uuid: ids }, attributes: ["_uuid", "sso_no", "id_card_no"], raw: true })
            : []).map((e) => [Number(e._uuid), e]));
        // ແຈ້ງອາກອນ / ປກສ ເປັນກີບສະເໝີ: ໃບສະກຸນອື່ນ = ຍອດກີບທີ່ຄິດໄວ້ (*_lak), ໃບກີບ = ຍອດຂອງແຖວ
        const kipOf = (p, l, field) => (Number(p.currency_id) ? n(l[`${field}_lak`]) : n(l[field]));
        const months = new Map();
        for (const p of rows) {
            const month = months.get(p.period) ?? { period: p.period, number: null, pay_date: null, currency: (0, payCurrency_1.fxJson)(payCurrency_1.BASE_FX), lines: [] };
            month.number = [month.number, p.number].filter(Boolean).join(", ") || null;
            month.pay_date = [month.pay_date, p.pay_date ? String(p.pay_date) : null].filter((d) => !!d).sort().pop() ?? null;
            month.lines.push(...(p.lines ?? []).map((l) => ({
                employee_id: Number(l.employee_id), emp_code: l.emp_code, employee_name: l.employee_name, department_name: l.department_name,
                sso_no: people.get(Number(l.employee_id))?.sso_no ?? null, id_card_no: people.get(Number(l.employee_id))?.id_card_no ?? null,
                gross: kipOf(p, l, "gross"), sso_base: kipOf(p, l, "sso_base"), sso_employee: kipOf(p, l, "sso_employee"), sso_employer: kipOf(p, l, "sso_employer"),
                taxable: kipOf(p, l, "taxable"), tax: kipOf(p, l, "tax"),
            })));
            months.set(p.period, month);
        }
        for (const month of months.values())
            month.lines.sort((a, b) => String(a.emp_code).localeCompare(String(b.emp_code)));
        res.status(200).json({ year, data: [...months.values()] });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting payroll tax report");
    }
};
exports.getPayrollTaxReport = getPayrollTaxReport;
