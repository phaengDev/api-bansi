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
exports.cancelMyResignation = exports.createMyResignation = exports.getMyResignations = exports.saveResignationSetting = exports.getResignationSetting = exports.pendingResignations = exports.downloadResignationFile = exports.cancelResignation = exports.rejectResignation = exports.approveResignation = exports.scheduleResignationFinish = exports.finishDueResignations = exports.updateResignation = exports.createResignation = exports.previewResignation = exports.getResignations = exports.resignLines = exports.resignTitle = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const resignation_1 = __importStar(require("../../models/resignation"));
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const leaveType_1 = __importDefault(require("../../models/leaveType"));
const payrollSetting_1 = __importDefault(require("../../models/payrollSetting"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const salaryAccess_1 = require("../../middleware/salaryAccess");
const hrHelpers_1 = require("./hrHelpers");
const notificationController_1 = require("./notificationController");
const approvers_1 = require("./approvers");
const userScope_1 = require("../userScope");
const payrollController_1 = require("./payrollController");
const payCycle_1 = require("./payCycle");
const workCalendar_1 = require("./workCalendar");
const tenantSchema_1 = require("../../utils/tenantSchema");
const payrollRules_1 = require("./payrollRules");
const payCurrency_1 = require("./payCurrency");
const advanceController_1 = require("./advanceController");
const attendanceController_1 = require("./attendanceController");
const movementController_1 = require("./movementController");
const employeeController_1 = require("./employeeController");
const resignationRules_1 = require("./resignationRules");
const assetRules_1 = require("./assetRules");
/**
 * ການລາອອກ / ເລີກຈ້າງ — ພະນັກງານຂໍຜ່ານ app (ມື້ສຸດທ້າຍ + ເຫດຜົນ) ຫຼື HR ບັນທຶກ (ທຸກເຫດຜົນ ລວມທັງບໍລິສັດເລີກຈ້າງ) →
 * ຜູ້ມີສິດ approve_movement ອະນຸມັດ (ເວັບ ຫຼື app) → end_date ຂອງພະນັກງານ = ມື້ສຸດທ້າຍ; ມື້ຖັດຈາກມື້ສຸດທ້າຍ ລະບົບຕັ້ງ
 * work_status = ລາອອກ ເອງ (ປິດບັນຊີຜູ້ໃຊ້, ຍົກເລີກຄຳຮ້ອງທີ່ຄ້າງ — closeAccountIfResigned). ເງິນຊົດເຊີຍ (% ຕາມເຫດຜົນ × ເດືອນທີ່ເຮັດວຽກ)
 * ແລະ ມື້ລາພັກທີ່ເຫຼືອ (ບໍລິສັດເລືອກຈ່າຍຄືນ) ເຂົ້າໃບເງິນເດືອນຂອງຮອບທີ່ມື້ສຸດທ້າຍຢູ່ — ຈ່າຍ / ລົງບັນຊີພ້ອມເງິນເດືອນ.
 * ແຕ່ລະຄົນມີການລາອອກທີ່ຍັງບໍ່ຈົບໄດ້ເທື່ອລະອັນ. ມື້ສຸດທ້າຍຕ້ອງບໍ່ຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ / ຈ່າຍແລ້ວ
 */
const OPEN = [resignation_1.RESIGN_PENDING, resignation_1.RESIGN_APPROVED];
const STATE_NAMES = {
    [resignation_1.RESIGN_PENDING]: "ລໍຖ້າອະນຸມັດ",
    [resignation_1.RESIGN_APPROVED]: "ອະນຸມັດແລ້ວ — ລໍມື້ສຸດທ້າຍ",
    [resignation_1.RESIGN_REJECTED]: "ບໍ່ອະນຸມັດ",
    [resignation_1.RESIGN_CANCELLED]: "ຍົກເລີກ",
    [resignation_1.RESIGN_DONE]: "ອອກແລ້ວ",
};
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
const day = (date) => (0, moment_1.default)(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const uploadedFile = (req) => req.files?.[0] ?? req.file;
const discardFile = (req) => {
    const file = uploadedFile(req);
    if (file)
        (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.DOCUMENT_DIR, file.filename));
};
const flagOf = (value) => Number(value) === 1 || value === true || value === "true";
const resignTitle = (row) => `${resignationRules_1.RESIGN_KIND_SHORT[Number(row.kind)] ?? "ອອກວຽກ"} · ມື້ສຸດທ້າຍ ${day(row.last_day)}`;
exports.resignTitle = resignTitle;
const employeeInclude = {
    model: employee_1.default,
    as: "employee",
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status", "start_date", "end_date", "currency_id"],
    include: [
        { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
        { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
    ],
};
/** ຊື່ຜູ້ບັນທຶກ / ຜູ້ອະນຸມັດ (ຊື່ພະນັກງານທີ່ຜູກ ຫຼື ຊື່ບັນຊີ) */
const userNames = async (rows) => {
    const ids = [...new Set(rows.flatMap((r) => [r.createdbyid, r.reviewedbyid]).filter(Boolean).map(Number))];
    const users = ids.length
        ? await userModel_1.default.findAll({ where: { user_uuid: ids }, attributes: ["user_uuid", "user_name"], include: [{ model: employee_1.default, as: "employee", attributes: ["first_name", "last_name"] }] })
        : [];
    return new Map(users.map((u) => [Number(u.user_uuid), (0, approvers_1.fullName)(u.employee) || String(u.user_name)]));
};
/** ແຖວ → ຮູບແບບສົ່ງອອກ (ເງິນເຊື່ອງ ເມື່ອບໍ່ມີສິດເງິນເດືອນ); periodOf = ເດືອນເງິນເດືອນຂອງມື້ສຸດທ້າຍ */
const presentAll = async (rows, showSalary) => {
    const [names, periodOf] = await Promise.all([userNames(rows), (0, payCycle_1.payrollPeriodResolver)()]);
    const fxs = new Map();
    for (const id of new Set(rows.map((r) => Number(r.currency_id) || 0)))
        fxs.set(id, await (0, payCurrency_1.currencyFx)(id || null));
    return rows.map((row) => {
        const r = row.get({ plain: true });
        const fx = fxs.get(Number(r.currency_id) || 0);
        const { file_name: _file, ...rest } = r;
        const money = (value) => (showSalary ? Number(value) || 0 : null);
        return {
            ...rest,
            kind_name: resignationRules_1.RESIGN_KIND_NAMES[Number(r.kind)] ?? "",
            status_name: STATE_NAMES[Number(r.status)] ?? "",
            severance_months: Number(r.severance_months) || 0,
            severance_rate: Number(r.severance_rate) || 0,
            severance_base: money(r.severance_base),
            severance_amount: money(r.severance_amount),
            leave_days: Number(r.leave_days) || 0,
            currency: (0, payCurrency_1.fxJson)(fx),
            pay_period: periodOf(String(r.last_day)),
            has_file: !!r.file_name,
            created_by: names.get(Number(r.createdbyid)) ?? null,
            reviewed_by: names.get(Number(r.reviewedbyid)) ?? null,
            employee: r.employee && { ...r.employee, profile_url: (0, hrHelpers_1.profileUrl)(r.employee.profile) },
        };
    });
};
/** ສະຫຼຸບເປັນແຖວຂໍ້ຄວາມ (ແຈ້ງເຕືອນ / app ອະນຸມັດ) */
const resignLines = async (row) => {
    const fx = await (0, payCurrency_1.currencyFx)(Number(row.currency_id) || null);
    const lines = [resignationRules_1.RESIGN_KIND_NAMES[Number(row.kind)] ?? ""];
    if (Number(row.severance_months) > 0)
        lines.push(`ເຮັດວຽກ ${Number(row.severance_months)} ເດືອນ`);
    if (Number(row.severance_amount) > 0)
        lines.push(`ເງິນຊົດເຊີຍ ${(0, payCurrency_1.moneyText)(row.severance_amount, fx)}`);
    if (Number(row.leave_manual) === 1 && Number(row.leave_days) > 0)
        lines.push(`ຈ່າຍຄືນມື້ລາ ${Number(row.leave_days)} ມື້`);
    return lines.filter(Boolean);
};
exports.resignLines = resignLines;
/** ເງິນຊົດເຊີຍຕາມສູດ + ມື້ລາທີ່ເຫຼືອ ຂອງຄົນນີ້ ຖ້າອອກມື້ lastDay ດ້ວຍເຫດຜົນ kind */
const settlementOf = async (employee, kind, lastDay) => {
    const [settings, fx] = await Promise.all([(0, payrollRules_1.loadPayrollSettings)(), (0, payrollRules_1.employeePayFx)(employee)]);
    const months = (0, resignationRules_1.monthsWorked)(employee.start_date, lastDay);
    const base = (0, payCurrency_1.roundMoney)(employee.basic_salary, fx.decimals);
    const rate = settings.severance_rates[kind] ?? 0;
    const typeId = settings.leave_payout_type_id;
    const [left, type] = await Promise.all([
        typeId ? (0, resignationRules_1.leaveLeftAtExit)([{ employeeId: employee._uuid, lastDay, startDate: employee.start_date }], typeId) : null,
        typeId ? leaveType_1.default.findByPk(typeId, { attributes: ["_uuid", "name"] }) : null,
    ]);
    return {
        months, base, rate, formula: (0, resignationRules_1.severanceOf)(base, rate, months, fx.decimals),
        leave: left?.get(employee._uuid) ?? null,
        leave_payout: settings.leave_payout && !!typeId,
        leave_type: type ? { _uuid: type._uuid, name: String(type.name) } : null,
        fx,
    };
};
/** ມື້ສຸດທ້າຍຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ / ຈ່າຍແລ້ວ — ຂໍ້ຄວາມ ຫຼື null */
const lockedProblem = async (lastDay) => {
    const period = await (0, payCycle_1.lockedPeriodOn)(lastDay);
    return period
        ? `ເງິນເດືອນງວດ ${(0, moment_1.default)(`${period}-01`).format("MM/YYYY")} ສົ່ງ / ຈ່າຍແລ້ວ — ເງິນຊົດເຊີຍເຂົ້າໃບນັ້ນບໍ່ໄດ້ (ດຶງໃບຄືນກ່ອນ ຫຼື ເລືອກມື້ສຸດທ້າຍຫຼັງຮອບນັ້ນ)`
        : null;
};
const openOf = (employeeId, exceptId) => resignation_1.default.findOne({ where: { employee_id: employeeId, status: { [sequelize_1.Op.in]: OPEN }, ...(exceptId ? { _uuid: { [sequelize_1.Op.ne]: exceptId } } : {}) } });
/**
 * ກວດ body (HR): employee_id, kind, last_day, notice_date?, reason?, severance_manual + severance_amount (HR ແກ້ເງິນ),
 * leave_manual + leave_days (HR ແກ້ມື້ລາທີ່ຈ່າຍຄືນ) — ບໍ່ສົ່ງ = ຄືເກົ່າ (ແກ້ໄຂ)
 */
const parseInput = async (req, existing) => {
    const body = req.body || {};
    const employeeId = existing ? Number(existing.employee_id) : Number(body.employee_id);
    const employee = Number.isInteger(employeeId) && employeeId > 0 ? await employee_1.default.findByPk(employeeId) : null;
    if (!employee)
        return { error: "ກະລຸນາເລືອກພະນັກງານ" };
    if (Number(employee.work_status) !== workCalendar_1.WORKING)
        return { error: "ພະນັກງານນີ້ລາອອກແລ້ວ" };
    const kind = Number(body.kind ?? existing?.kind);
    if (!resignationRules_1.RESIGN_KINDS.includes(kind))
        return { error: "ກະລຸນາເລືອກເຫດຜົນການອອກ" };
    const lastDay = (0, bansiHelpers_1.toDateOnly)(body.last_day ?? existing?.last_day);
    if (!lastDay)
        return { error: "ກະລຸນາເລືອກມື້ເຮັດວຽກມື້ສຸດທ້າຍ" };
    if (employee.start_date && lastDay < String(employee.start_date))
        return { error: `ມື້ສຸດທ້າຍຕ້ອງບໍ່ກ່ອນວັນເຂົ້າວຽກ (${day(employee.start_date)})` };
    const notice = body.notice_date !== undefined ? (0, bansiHelpers_1.toDateOnly)(body.notice_date) : existing?.notice_date ?? null;
    if (body.notice_date && !notice)
        return { error: "ວັນທີແຈ້ງບໍ່ຖືກຕ້ອງ" };
    const open = await openOf(employee._uuid, existing?._uuid);
    if (open)
        return { error: `${(0, approvers_1.fullName)(employee)} ມີການລາອອກທີ່ຍັງບໍ່ຈົບ (ມື້ສຸດທ້າຍ ${day(open.last_day)}) — ແກ້ ຫຼື ຍົກເລີກອັນນັ້ນ` };
    const locked = await lockedProblem(lastDay);
    if (locked)
        return { error: locked };
    const settle = await settlementOf(employee, kind, lastDay);
    const show = await (0, salaryAccess_1.canSeeSalary)(req);
    // ເງິນຊົດເຊີຍ: HR ແກ້ເອງ (ຕ້ອງມີສິດເງິນເດືອນ) ຫຼື ຕາມສູດ
    const severanceManual = body.severance_manual !== undefined ? flagOf(body.severance_manual) : Number(existing?.severance_manual) === 1;
    let severance = settle.formula;
    if (severanceManual) {
        if (!show)
            return { error: "ທ່ານບໍ່ມີສິດແກ້ເງິນຊົດເຊີຍ (ຕ້ອງມີສິດເງິນເດືອນ)", code: 403 };
        const raw = body.severance_amount !== undefined ? body.severance_amount : existing?.severance_amount;
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0)
            return { error: "ເງິນຊົດເຊີຍຕ້ອງບໍ່ຕິດລົບ" };
        severance = (0, payCurrency_1.roundMoney)(n, settle.fx.decimals);
    }
    const leaveManual = body.leave_manual !== undefined ? flagOf(body.leave_manual) : Number(existing?.leave_manual) === 1;
    let leaveDays = settle.leave?.days ?? 0;
    if (leaveManual) {
        const raw = body.leave_days !== undefined ? body.leave_days : existing?.leave_days;
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 366)
            return { error: "ມື້ລາທີ່ຈ່າຍຄືນບໍ່ຖືກຕ້ອງ (0–366)" };
        leaveDays = Math.round(n * 2) / 2;
    }
    return {
        employee,
        values: {
            employee_id: employee._uuid,
            kind,
            last_day: lastDay,
            notice_date: notice,
            reason: text(body.reason !== undefined ? body.reason : existing?.reason, 500),
            severance_months: settle.months,
            severance_base: settle.base,
            severance_rate: settle.rate,
            severance_amount: severance,
            severance_manual: severanceManual ? 1 : 0,
            leave_days: leaveDays,
            leave_manual: leaveManual ? 1 : 0,
            currency_id: settle.fx.currency_id,
        },
    };
};
/** ຄິດເງິນຊົດເຊີຍຄືນ (ເມື່ອບໍ່ໄດ້ແກ້ເອງ) — ຕອນອະນຸມັດ: ເງິນເດືອນ / ຕັ້ງຄ່າ ອາດປ່ຽນຫຼັງຂໍ */
const refreshSettlement = async (row, employee) => {
    const settle = await settlementOf(employee, Number(row.kind), String(row.last_day));
    const patch = {
        severance_months: settle.months, severance_base: settle.base, severance_rate: settle.rate, currency_id: settle.fx.currency_id,
    };
    if (Number(row.severance_manual) !== 1)
        patch.severance_amount = settle.formula;
    if (Number(row.leave_manual) !== 1)
        patch.leave_days = settle.leave?.days ?? 0;
    await row.update(patch);
};
// ================= HR (ເວັບ)
/** GET /resignation/fetch?status=&employee_id= — ລາຍການ (ມື້ສຸດທ້າຍໃໝ່ສຸດກ່ອນ) + ສິດອະນຸມັດ + ຈຳນວນທີ່ລໍຖ້າ */
const getResignations = async (req, res) => {
    try {
        const status = Number(req.query.status) || null;
        const employeeId = Number(req.query.employee_id) || null;
        const [rows, approver, pending, show] = await Promise.all([
            resignation_1.default.findAll({
                where: { ...(status ? { status } : {}), ...(employeeId ? { employee_id: employeeId } : {}) },
                include: [employeeInclude],
                order: [["last_day", "DESC"], ["_uuid", "DESC"]],
                limit: 500,
            }),
            (0, movementController_1.approverUser)(req),
            resignation_1.default.count({ where: { status: resignation_1.RESIGN_PENDING } }),
            (0, salaryAccess_1.canSeeSalary)(req),
        ]);
        // ຊັບສິນທີ່ຍັງບໍ່ສົ່ງຄືນ (ເຕືອນກ່ອນມື້ສຸດທ້າຍ) — ສະເພາະການລາອອກທີ່ຍັງບໍ່ຈົບ ແລະ ທີ່ອອກແລ້ວ
        const held = await (0, assetRules_1.heldCountsOf)(rows.filter((r) => ![resignation_1.RESIGN_REJECTED, resignation_1.RESIGN_CANCELLED].includes(Number(r.status))).map((r) => Number(r.employee_id)));
        const data = (await presentAll(rows, show)).map((item, index) => ({ ...item, assets_held: held.get(Number(rows[index].employee_id)) ?? 0 }));
        res.status(200).json({
            data,
            can_approve: !!approver,
            my_employee_id: approver?.employee_id ?? null,
            pending,
            can_see_salary: show,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting resignations");
    }
};
exports.getResignations = getResignations;
/**
 * GET /resignation/preview?employee_id=&kind=&last_day=&id= — ການຄິດກ່ອນບັນທຶກ: ເດືອນທີ່ເຮັດວຽກ, ເງິນເດືອນ, %, ເງິນຊົດເຊີຍຕາມສູດ,
 * ມື້ລາທີ່ເຫຼືອ, ເງິນເບີກຄ້າງ (ຫັກໝົດໃນເງິນເດືອນງວດສຸດທ້າຍ), ເດືອນເງິນເດືອນທີ່ເຂົ້າ, ບັນຫາ (ລາອອກທີ່ຍັງບໍ່ຈົບ / ຮອບຈ່າຍແລ້ວ)
 */
const previewResignation = async (req, res) => {
    try {
        const employee = await employee_1.default.findByPk(Number(req.query.employee_id) || 0);
        if (!employee) {
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        const kind = resignationRules_1.RESIGN_KINDS.includes(Number(req.query.kind)) ? Number(req.query.kind) : 1;
        const lastDay = (0, bansiHelpers_1.toDateOnly)(req.query.last_day) ?? (0, workCalendar_1.todayLao)();
        const exceptId = Number(req.query.id) || undefined;
        const [settle, advance, open, locked, periodOf, show] = await Promise.all([
            settlementOf(employee, kind, lastDay),
            (0, advanceController_1.advanceBalanceOf)(employee._uuid),
            openOf(employee._uuid, exceptId),
            lockedProblem(lastDay),
            (0, payCycle_1.payrollPeriodResolver)(),
            (0, salaryAccess_1.canSeeSalary)(req),
        ]);
        const money = (value) => (show ? value : null);
        res.status(200).json({
            data: {
                employee_id: employee._uuid,
                start_date: employee.start_date ?? null,
                work_status: Number(employee.work_status),
                kind,
                last_day: lastDay,
                months: settle.months,
                base: money(settle.base),
                rate: settle.rate,
                severance: money(settle.formula),
                leave_payout: settle.leave_payout,
                leave_type: settle.leave_type,
                leave: settle.leave,
                advance_balance: money(Number(advance) || 0),
                currency: (0, payCurrency_1.fxJson)(settle.fx),
                pay_period: periodOf(lastDay),
                open: open && { _uuid: open._uuid, kind: open.kind, last_day: open.last_day, status: open.status },
                problem: locked,
            },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error previewing resignation");
    }
};
exports.previewResignation = previewResignation;
/** POST /resignation/create (multipart, ໄຟລ໌ "file" ບໍ່ບັງຄັບ) — HR ບັນທຶກ → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
const createResignation = async (req, res) => {
    try {
        const input = await parseInput(req, null);
        if ("error" in input) {
            discardFile(req);
            res.status(input.code ?? 400).json({ message: input.error });
            return;
        }
        const file = uploadedFile(req);
        const row = await resignation_1.default.create({
            ...input.values,
            notice_date: input.values.notice_date ?? (0, workCalendar_1.todayLao)(),
            source: resignation_1.RESIGN_FROM_HR,
            status: resignation_1.RESIGN_PENDING,
            createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
            ...(file ? { file_name: file.filename, original_name: (0, hrHelpers_1.originalNameOf)(file) } : {}),
        });
        await (0, approvers_1.notifyApprovers)("resign", input.employee._uuid, row._uuid, `🚪 ${(0, exports.resignTitle)(row)}`, `${(0, approvers_1.fullName)(input.employee)}\n${(await (0, exports.resignLines)(row)).join("\n")}`);
        res.status(200).json({ message: "Successfully created resignation", data: row._uuid });
    }
    catch (error) {
        discardFile(req);
        (0, bansiHelpers_1.sendError)(res, error, "Error creating resignation");
    }
};
exports.createResignation = createResignation;
/**
 * PUT /resignation/:id (multipart) — ແກ້ໄຂທີ່ຍັງບໍ່ຈົບ: ລໍຖ້າອະນຸມັດ = ຜູ້ມີສິດບັນທຶກ; ອະນຸມັດແລ້ວ (ລໍມື້ສຸດທ້າຍ) = ສະເພາະຜູ້ມີສິດອະນຸມັດ
 * (ມື້ສຸດທ້າຍໃໝ່ → end_date ຂອງພະນັກງານ + ໃບເງິນເດືອນຮ່າງ); remove_file=1 = ລຶບໄຟລ໌
 */
const updateResignation = async (req, res) => {
    try {
        const row = await resignation_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || !OPEN.includes(Number(row.status))) {
            discardFile(req);
            res.status(400).json({ message: row ? "ແກ້ໄຂໄດ້ສະເພາະການລາອອກທີ່ຍັງບໍ່ຈົບ" : "ບໍ່ພົບການລາອອກ" });
            return;
        }
        const approved = Number(row.status) === resignation_1.RESIGN_APPROVED;
        if (approved && !(await (0, movementController_1.approverUser)(req))) {
            discardFile(req);
            res.status(403).json({ message: "ອະນຸມັດແລ້ວ — ແກ້ໄຂໄດ້ສະເພາະຜູ້ມີສິດອະນຸມັດ" });
            return;
        }
        const input = await parseInput(req, row);
        if ("error" in input) {
            discardFile(req);
            res.status(input.code ?? 400).json({ message: input.error });
            return;
        }
        const file = uploadedFile(req);
        const oldFile = row.file_name;
        const dropFile = !!file || Number(req.body?.remove_file) === 1;
        const oldLastDay = String(row.last_day);
        await row.update({
            ...input.values,
            ...(file ? { file_name: file.filename, original_name: (0, hrHelpers_1.originalNameOf)(file) } : dropFile ? { file_name: null, original_name: null } : {}),
            updatedAt: new Date(),
        });
        if (dropFile && oldFile)
            (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.DOCUMENT_DIR, oldFile));
        if (approved) {
            if (String(row.last_day) !== oldLastDay)
                await input.employee.update({ end_date: row.last_day, updatedAt: new Date() });
            if (String(row.last_day) < (0, workCalendar_1.todayLao)())
                await finishResignation(row);
            await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
        }
        res.status(200).json({ message: "Successfully updated resignation" });
    }
    catch (error) {
        discardFile(req);
        (0, bansiHelpers_1.sendError)(res, error, "Error updating resignation");
    }
};
exports.updateResignation = updateResignation;
/** ອອກແລ້ວ: ພະນັກງານ = ລາອອກ (end_date = ມື້ສຸດທ້າຍ), ປິດບັນຊີ / ຍົກເລີກຄຳຮ້ອງທີ່ຄ້າງ */
const finishResignation = async (row) => {
    const employee = await employee_1.default.findByPk(row.employee_id);
    if (employee) {
        await employee.update({ work_status: workCalendar_1.RESIGNED, end_date: row.last_day, updatedAt: new Date() });
        await (0, employeeController_1.closeAccountIfResigned)(employee._uuid, workCalendar_1.RESIGNED);
    }
    await row.update({ status: resignation_1.RESIGN_DONE, doneAt: new Date() });
};
/** ການລາອອກທີ່ອະນຸມັດແລ້ວ ແລະ ຜ່ານມື້ສຸດທ້າຍແລ້ວ → ອອກ (ຂອງບໍລິສັດປັດຈຸບັນ) */
const finishDueResignations = async () => {
    const due = await resignation_1.default.findAll({
        where: { status: resignation_1.RESIGN_APPROVED, last_day: { [sequelize_1.Op.lt]: (0, workCalendar_1.todayLao)() } },
        order: [["last_day", "ASC"], ["_uuid", "ASC"]],
    });
    for (const row of due)
        await finishResignation(row);
    if (due.length)
        await (0, payrollController_1.syncDraftPayrolls)([...new Set(due.map((r) => Number(r.employee_id)))]);
    return due.length;
};
exports.finishDueResignations = finishDueResignations;
/** ກວດທຸກຊົ່ວໂມງ (ແລະ ຕອນເປີດ server) — ຜ່ານມື້ສຸດທ້າຍແລ້ວ ສະຖານະເປັນລາອອກເອງ */
const scheduleResignationFinish = () => {
    const run = () => (0, tenantSchema_1.forEachCompany)(async () => {
        const done = await (0, exports.finishDueResignations)();
        if (done)
            console.log(`🚪 ພະນັກງານອອກວຽກ ${done} ຄົນ`);
    }, "resignation finish").catch((error) => console.error("❌ resignation finish:", error));
    run();
    setInterval(run, 60 * 60 * 1000);
};
exports.scheduleResignationFinish = scheduleResignationFinish;
/**
 * PUT /resignation/approve/:id { note? } — ສະເພາະຜູ້ມີສິດ approve_movement (ບໍ່ແມ່ນຂອງຕົນເອງ): end_date = ມື້ສຸດທ້າຍ;
 * ມື້ສຸດທ້າຍຜ່ານມາແລ້ວ = ອອກທັນທີ. ແຈ້ງພະນັກງານ
 */
const approveResignation = async (req, res) => decide(req, res, true);
exports.approveResignation = approveResignation;
/** PUT /resignation/reject/:id { note? } */
const rejectResignation = async (req, res) => decide(req, res, false);
exports.rejectResignation = rejectResignation;
const decide = async (req, res, approve) => {
    try {
        const approver = await (0, movementController_1.approverUser)(req);
        if (!approver) {
            res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດການລາອອກ" });
            return;
        }
        const row = await resignation_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || Number(row.status) !== resignation_1.RESIGN_PENDING) {
            res.status(400).json({ message: row ? "ການລາອອກນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບການລາອອກ" });
            return;
        }
        if (approver.employee_id && Number(approver.employee_id) === Number(row.employee_id)) {
            res.status(403).json({ message: "ອະນຸມັດການລາອອກຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ" });
            return;
        }
        const employee = await employee_1.default.findByPk(row.employee_id);
        if (approve) {
            if (!employee || Number(employee.work_status) !== workCalendar_1.WORKING) {
                res.status(400).json({ message: "ພະນັກງານນີ້ລາອອກແລ້ວ" });
                return;
            }
            // ອອກ = ປິດບັນຊີຜູ້ໃຊ້ນຳ — ຫົວໜ້າສາຂາປິດບັນຊີທີ່ໃຫຍ່ກວ່າຕົນບໍ່ໄດ້
            const higher = await (0, userScope_1.higherAccountError)(approver, employee._uuid);
            if (higher) {
                res.status(403).json({ message: higher });
                return;
            }
            const locked = await lockedProblem(String(row.last_day));
            if (locked) {
                res.status(400).json({ message: locked });
                return;
            }
            await refreshSettlement(row, employee);
        }
        const note = text(req.body?.note, 255);
        await row.update({
            status: approve ? resignation_1.RESIGN_APPROVED : resignation_1.RESIGN_REJECTED,
            reviewedbyid: Number(approver.user_uuid), reviewedAt: new Date(), review_note: note, updatedAt: new Date(),
        });
        if (approve && employee) {
            await employee.update({ end_date: row.last_day, updatedAt: new Date() });
            if (String(row.last_day) < (0, workCalendar_1.todayLao)())
                await finishResignation(row);
            await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
        }
        await (0, notificationController_1.notify)([{
                employee_id: Number(row.employee_id),
                type: "resign",
                title: approve ? `${(0, exports.resignTitle)(row)} ✅` : `${resignationRules_1.RESIGN_KIND_SHORT[Number(row.kind)] ?? "ການລາອອກ"} ບໍ່ໄດ້ຮັບການອະນຸມັດ`,
                body: [approve ? `ມື້ເຮັດວຽກມື້ສຸດທ້າຍ ${day(row.last_day)}` : "", note ? `ໝາຍເຫດ: ${note}` : ""].filter(Boolean).join("\n").slice(0, 500),
                ref: `resign:${row._uuid}`,
                createdbyid: Number(approver.user_uuid),
                push: true,
            }]);
        res.status(200).json({ message: approve ? "Successfully approved resignation" : "Successfully rejected resignation" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deciding resignation");
    }
};
/** ຍົກເລີກ (ທີ່ຍັງບໍ່ຈົບ) — ອະນຸມັດແລ້ວ: ລ້າງ end_date ຂອງພະນັກງານ (ຍັງເຮັດວຽກ) + ໃບເງິນເດືອນຮ່າງ */
const cancelRow = async (row, note) => {
    const wasApproved = Number(row.status) === resignation_1.RESIGN_APPROVED;
    await row.update({ status: resignation_1.RESIGN_CANCELLED, review_note: note ?? row.review_note, updatedAt: new Date() });
    if (wasApproved) {
        const employee = await employee_1.default.findByPk(row.employee_id);
        if (employee && Number(employee.work_status) === workCalendar_1.WORKING && String(employee.end_date ?? "") === String(row.last_day)) {
            await employee.update({ end_date: null, updatedAt: new Date() });
        }
        await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
    }
};
/** PUT /resignation/cancel/:id { note? } — HR ຍົກເລີກ; ອະນຸມັດແລ້ວ = ສະເພາະຜູ້ມີສິດອະນຸມັດ */
const cancelResignation = async (req, res) => {
    try {
        const row = await resignation_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || !OPEN.includes(Number(row.status))) {
            res.status(400).json({ message: row ? "ຍົກເລີກໄດ້ສະເພາະທີ່ຍັງບໍ່ຈົບ" : "ບໍ່ພົບການລາອອກ" });
            return;
        }
        if (Number(row.status) === resignation_1.RESIGN_APPROVED && !(await (0, movementController_1.approverUser)(req))) {
            res.status(403).json({ message: "ອະນຸມັດແລ້ວ — ຍົກເລີກໄດ້ສະເພາະຜູ້ມີສິດອະນຸມັດ" });
            return;
        }
        await cancelRow(row, text(req.body?.note, 255));
        res.status(200).json({ message: "ຖອນຄຳຂໍລາອອກແລ້ວ" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error cancelling resignation");
    }
};
exports.cancelResignation = cancelResignation;
/** GET /resignation/file/:id — ໃບລາອອກ / ໜັງສືເລີກຈ້າງ */
const downloadResignationFile = async (req, res) => {
    try {
        const row = await resignation_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        const filePath = row?.file_name && path_1.default.join(hrHelpers_1.DOCUMENT_DIR, path_1.default.basename(row.file_name));
        if (!row || !filePath || !fs_1.default.existsSync(filePath)) {
            res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
            return;
        }
        res.download(filePath, row.original_name ?? row.file_name);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error downloading resignation file");
    }
};
exports.downloadResignationFile = downloadResignationFile;
/** ຈຳນວນທີ່ລໍຖ້າອະນຸມັດ (ໄອຄອນ desktop / HR pending) */
const pendingResignations = () => resignation_1.default.count({ where: { status: resignation_1.RESIGN_PENDING } });
exports.pendingResignations = pendingResignations;
// ================= ຕັ້ງຄ່າ
const settingOf = async () => {
    const settings = await (0, payrollRules_1.loadPayrollSettings)();
    return {
        severance_rates: settings.severance_rates,
        default_rates: payrollRules_1.DEFAULT_SEVERANCE_RATES,
        severance_untaxed: settings.severance_untaxed,
        severance_no_sso: settings.severance_no_sso,
        leave_payout: settings.leave_payout,
        leave_payout_type_id: settings.leave_payout_type_id,
        kinds: resignationRules_1.RESIGN_KINDS.map((kind) => ({ kind, name: resignationRules_1.RESIGN_KIND_NAMES[kind] })),
    };
};
/** GET /resignation/setting — % ເງິນຊົດເຊີຍຕາມເຫດຜົນ, ອາກອນ / ປກສ ຂອງເງິນຊົດເຊີຍ, ຈ່າຍຄືນມື້ລາພັກ */
const getResignationSetting = async (_req, res) => {
    try {
        res.status(200).json({ data: await settingOf() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting resignation setting");
    }
};
exports.getResignationSetting = getResignationSetting;
/**
 * PUT /resignation/setting { severance_rates: { "<kind>": % }, severance_untaxed, severance_no_sso, leave_payout, leave_payout_type_id }
 * — ບໍ່ສົ່ງ = ຄືເກົ່າ. ເກັບໃນແຖວຕັ້ງຄ່າເງິນເດືອນ (ຍັງບໍ່ມີແຖວ = ສ້າງດ້ວຍຄ່າເລີ່ມຕົ້ນ). ການລາອອກທີ່ຍັງລໍຖ້າ ຄິດຄືນຕອນອະນຸມັດ
 */
const saveResignationSetting = async (req, res) => {
    try {
        const body = req.body || {};
        const fail = (message) => res.status(400).json({ message });
        const row = await (0, payrollRules_1.findPayrollSetting)();
        const values = {};
        if (body.severance_rates !== undefined) {
            const raw = body.severance_rates;
            if (!raw || typeof raw !== "object")
                return fail("ອັດຕາເງິນຊົດເຊີຍບໍ່ຖືກຕ້ອງ");
            const rates = {};
            for (const kind of resignationRules_1.RESIGN_KINDS) {
                if (raw[kind] === undefined || raw[kind] === null || raw[kind] === "")
                    continue;
                const n = Number(raw[kind]);
                if (!Number.isFinite(n) || n < 0 || n > 100)
                    return fail(`${resignationRules_1.RESIGN_KIND_NAMES[kind]}: ອັດຕາຕ້ອງຢູ່ລະຫວ່າງ 0–100%`);
                rates[kind] = Math.round(n * 100) / 100;
            }
            values.severance_rates = JSON.stringify(rates);
        }
        if (body.severance_untaxed !== undefined)
            values.severance_untaxed = flagOf(body.severance_untaxed) ? 1 : 0;
        if (body.severance_no_sso !== undefined)
            values.severance_no_sso = flagOf(body.severance_no_sso) ? 1 : 0;
        if (body.leave_payout !== undefined)
            values.leave_payout = flagOf(body.leave_payout) ? 1 : 0;
        if (body.leave_payout_type_id !== undefined) {
            const typeId = Number(body.leave_payout_type_id) || null;
            if (typeId && !(await leaveType_1.default.count({ where: { _uuid: typeId, status: 1 } })))
                return fail("ບໍ່ພົບປະເພດການລາ");
            values.leave_payout_type_id = typeId;
        }
        const payout = values.leave_payout !== undefined ? values.leave_payout === 1 : Number(row?.leave_payout) === 1;
        const typeId = values.leave_payout_type_id !== undefined ? values.leave_payout_type_id : row?.leave_payout_type_id;
        if (payout && !typeId)
            return fail("ຈ່າຍຄືນມື້ລາພັກ: ກະລຸນາເລືອກປະເພດການລາ (ລາພັກປະຈຳປີ)");
        values.updatedbyid = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        if (row)
            await row.update({ ...values, updatedAt: new Date() });
        // ຍັງບໍ່ມີແຖວ: ຄ່າອື່ນໃຊ້ຄ່າເລີ່ມຕົ້ນຂອງຕາຕະລາງ (= DEFAULT_SETTINGS), ຂັ້ນອາກອນບໍ່ມີຄ່າເລີ່ມຕົ້ນໃນຕາຕະລາງ
        else
            await payrollSetting_1.default.create({ tax_brackets: JSON.stringify(payrollRules_1.DEFAULT_TAX_BRACKETS), ...values });
        await (0, payrollController_1.syncDraftPayrolls)();
        res.status(200).json({ message: "Successfully saved resignation setting", data: await settingOf() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving resignation setting");
    }
};
exports.saveResignationSetting = saveResignationSetting;
// ================= ພະນັກງານ (app)
/** ການລາອອກຂອງຂ້ອຍ (ບໍ່ມີເງິນ — app ສະແດງສະຖານະ) */
const presentMine = (row) => {
    const r = row.get({ plain: true });
    return {
        _uuid: r._uuid,
        kind: Number(r.kind),
        kind_name: resignationRules_1.RESIGN_KIND_NAMES[Number(r.kind)] ?? "",
        last_day: r.last_day,
        notice_date: r.notice_date ?? null,
        reason: r.reason ?? null,
        status: Number(r.status),
        status_name: STATE_NAMES[Number(r.status)] ?? "",
        source: Number(r.source),
        review_note: r.review_note ?? null,
        reviewed_at: r.reviewedAt ?? null,
        created_at: r.createdAt,
    };
};
/** GET /resignation/me — ການລາອອກຂອງຂ້ອຍ (ໃໝ່ສຸດກ່ອນ) + ອັນທີ່ຍັງບໍ່ຈົບ (ມີ = ຂໍໃໝ່ບໍ່ໄດ້) */
const getMyResignations = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const rows = await resignation_1.default.findAll({ where: { employee_id: self.employee._uuid }, order: [["createdAt", "DESC"], ["_uuid", "DESC"]], limit: 20 });
        const open = rows.find((r) => OPEN.includes(Number(r.status)));
        res.status(200).json({ data: rows.map(presentMine), open: open ? presentMine(open) : null, today: (0, workCalendar_1.todayLao)() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my resignations");
    }
};
exports.getMyResignations = getMyResignations;
/** POST /resignation/me { last_day, reason } — ຂໍລາອອກ (ລາອອກເອງ) → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
const createMyResignation = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const employee = self.employee;
        const fail = (message) => res.status(400).json({ message });
        const lastDay = (0, bansiHelpers_1.toDateOnly)(req.body?.last_day);
        if (!lastDay)
            return fail("ກະລຸນາເລືອກມື້ເຮັດວຽກມື້ສຸດທ້າຍ");
        if (lastDay < (0, workCalendar_1.todayLao)())
            return fail("ມື້ສຸດທ້າຍຕ້ອງບໍ່ກ່ອນມື້ນີ້");
        if (lastDay > (0, moment_1.default)((0, workCalendar_1.todayLao)()).add(1, "year").format("YYYY-MM-DD"))
            return fail("ມື້ສຸດທ້າຍໄກເກີນໄປ (ບໍ່ເກີນ 1 ປີ)");
        const reason = text(req.body?.reason, 500);
        if (!reason)
            return fail("ກະລຸນາປ້ອນເຫດຜົນ");
        if (await openOf(employee._uuid))
            return fail("ທ່ານມີຄຳຂໍລາອອກທີ່ຍັງບໍ່ຈົບຢູ່ແລ້ວ");
        const locked = await lockedProblem(lastDay);
        if (locked)
            return fail("ເງິນເດືອນຂອງຮອບນີ້ຈ່າຍແລ້ວ — ເລືອກມື້ສຸດທ້າຍຫຼັງຮອບນັ້ນ");
        const settle = await settlementOf(employee, 1, lastDay);
        const row = await resignation_1.default.create({
            employee_id: employee._uuid,
            kind: 1,
            last_day: lastDay,
            notice_date: (0, workCalendar_1.todayLao)(),
            reason,
            source: resignation_1.RESIGN_FROM_APP,
            status: resignation_1.RESIGN_PENDING,
            severance_months: settle.months,
            severance_base: settle.base,
            severance_rate: settle.rate,
            severance_amount: settle.formula,
            leave_days: settle.leave?.days ?? 0,
            currency_id: settle.fx.currency_id,
        });
        await (0, approvers_1.notifyApprovers)("resign", employee._uuid, row._uuid, `🚪 ${(0, approvers_1.fullName)(employee)} ຂໍລາອອກ`, [`ມື້ເຮັດວຽກມື້ສຸດທ້າຍ ${day(lastDay)}`, `ເຫດຜົນ: ${reason}`].join("\n"));
        res.status(200).json({ message: "ສົ່ງຄຳຂໍລາອອກແລ້ວ — ລໍຖ້າອະນຸມັດ", data: presentMine(row) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error requesting resignation");
    }
};
exports.createMyResignation = createMyResignation;
/** PUT /resignation/me/cancel/:id — ຖອນຄຳຂໍລາອອກຂອງຕົນເອງ (ສະເພາະທີ່ຍັງລໍຖ້າອະນຸມັດ) */
const cancelMyResignation = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const row = await resignation_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || Number(row.employee_id) !== Number(self.employee._uuid)) {
            res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍລາອອກ" });
            return;
        }
        if (Number(row.status) !== resignation_1.RESIGN_PENDING) {
            res.status(400).json({ message: "ຖອນໄດ້ສະເພາະຄຳຂໍທີ່ຍັງລໍຖ້າອະນຸມັດ — ອະນຸມັດແລ້ວ ຕິດຕໍ່ HR" });
            return;
        }
        await cancelRow(row, "ພະນັກງານຖອນຄຳຂໍ");
        res.status(200).json({ message: "ຖອນຄຳຂໍລາອອກແລ້ວ" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error cancelling my resignation");
    }
};
exports.cancelMyResignation = cancelMyResignation;
