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
exports.getAdvanceRepayments = exports.getPaidAdvances = exports.getPaidPayrolls = exports.getAccountingPending = exports.notifyUser = exports.notifyAccounting = exports.accountingEmployeeIds = exports.menuEmployeeIds = void 0;
const sequelize_1 = require("sequelize");
const userModel_1 = __importDefault(require("../../models/userModel"));
const employee_1 = __importDefault(require("../../models/employee"));
const payroll_1 = __importStar(require("../../models/payroll"));
const salaryAdvance_1 = __importDefault(require("../../models/salaryAdvance"));
const budgetRequest_1 = require("../../models/budgetRequest");
const salaryAdvanceRepayment_1 = __importStar(require("../../models/salaryAdvanceRepayment"));
const menuController_1 = require("../menuController");
const accountingAccess_1 = require("../../middleware/accountingAccess");
const notificationController_1 = require("./notificationController");
const workCalendar_1 = require("./workCalendar");
const approvers_1 = require("./approvers");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const payments_1 = require("../../queries/hr/payments");
const menus_1 = require("../../queries/menus");
const users_1 = require("../../queries/users");
const payCurrency_1 = require("./payCurrency");
/**
 * ໂຕະບັນຊີ — ວຽກເງິນທີ່ HR ສົ່ງມາໃຫ້ບັນຊີຈ່າຍ / ຮັບ (ຫຼັກ: HR ບໍ່ແຕະເງິນ):
 * ໃບເງິນເດືອນທີ່ສົ່ງໃຫ້ບັນຊີ, ເງິນເບີກທີ່ອະນຸມັດແລ້ວລໍຖ້າຈ່າຍ, ເງິນທີ່ພະນັກງານສົ່ງຄືນລໍຖ້າຢືນຢັນເຂົ້າບັນຊີ,
 * ສະເໜີງົບລໍຈ່າຍ / ລໍຢືນຢັນການສະຫຼຸບ.
 * ແຍກໄຟລ໌ຈາກ payroll / advance controller (ທັງສອງ import ໄຟລ໌ນີ້) ເພື່ອບໍ່ໃຫ້ import ວົນກັນ
 */
/** ເງິນເບີກທີ່ອະນຸມັດແລ້ວ ລໍຖ້າບັນຊີຈ່າຍ (advanceController APPROVED) */
const ADVANCE_APPROVED = 2;
/**
 * ພະນັກງານທີ່ໃຊ້ເມນູ path ໄດ້: ບັນຊີຜູ້ໃຊ້ໃຊ້ງານ, ຜູກກັບພະນັກງານທີ່ຍັງເຮັດວຽກ, ມີສິດເມນູນັ້ນ (menu_access NULL = ທຸກເມນູ).
 * ເມນູບໍ່ຢູ່ໃນແພັກເກດຂອງບໍລິສັດ = ບໍ່ມີໃຜ
 */
const menuEmployeeIds = async (path) => {
    if ((await (0, menuController_1.menusBlockedForCompany)()).has(path))
        return [];
    const [menuId, users] = await Promise.all([
        (0, menus_1.menuIdOf)(path),
        userModel_1.default.findAll({
            where: { status: 1, employee_id: { [sequelize_1.Op.ne]: null } },
            attributes: ["employee_id", "menu_access"],
            include: [{ model: employee_1.default, as: "employee", attributes: ["_uuid"], where: { work_status: workCalendar_1.WORKING }, required: true }],
        }),
    ]);
    return [...new Set(users
            .filter((u) => {
            const allowed = (0, menuController_1.readMenuAccess)(u.menu_access);
            return !allowed || menuId === null || allowed.includes(menuId);
        })
            .map((u) => Number(u.employee_id)))];
};
exports.menuEmployeeIds = menuEmployeeIds;
/** ພະນັກງານທີ່ເປັນ "ບັນຊີ": ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ */
const accountingEmployeeIds = () => (0, exports.menuEmployeeIds)(accountingAccess_1.ACCOUNTING_MENU_PATH);
exports.accountingEmployeeIds = accountingEmployeeIds;
/** ພະນັກງານທີ່ຜູກກັບບັນຊີຜູ້ໃຊ້ — ບໍ່ຜູກ = null */
const employeeOfUser = async (userId) => userId ? Number((await userModel_1.default.findByPk(userId, { attributes: ["employee_id"] }))?.employee_id) || null : null;
/**
 * ແຈ້ງຝ່າຍບັນຊີ (ໃນລະບົບ + ມືຖື) ວ່າມີວຽກລໍຖ້າ — ບໍ່ລວມຜູ້ສົ່ງເອງ. ref "acct:<ປະເພດ>:<id>" → ເປີດໜ້າ ບັນທຶກບັນຊີປະຈຳວັນ.
 * ແຈ້ງບໍ່ໄດ້ ບໍ່ໃຫ້ວຽກຫຼັກລົ້ມ; ຜູ້ໃຊ້ທີ່ບໍ່ຜູກພະນັກງານ ເຫັນຕົວເລກເທິງໄອຄອນ ບັນທຶກບັນຊີປະຈຳວັນ ແທນ
 */
const notifyAccounting = async ({ title, body, ref, actorId }) => {
    try {
        const self = await employeeOfUser(actorId);
        const ids = (await (0, exports.accountingEmployeeIds)()).filter((id) => id !== self);
        if (!ids.length)
            return;
        await (0, notificationController_1.notify)(ids.map((employee_id) => ({ employee_id, type: "accounting", title, body: body.slice(0, 500), ref, createdbyid: actorId, push: true })));
    }
    catch (error) {
        console.error("notifyAccounting", error);
    }
};
exports.notifyAccounting = notifyAccounting;
/** ແຈ້ງຜູ້ໃຊ້ຄົນໜຶ່ງ (ເຊັ່ນ HR ທີ່ສົ່ງໃບເງິນເດືອນ / ບັນທຶກຮັບເງິນຄືນ) ຜ່ານພະນັກງານທີ່ຜູກ — ບໍ່ແຈ້ງຕົນເອງ */
const notifyUser = async (userId, { title, body, ref, actorId }, type = "accounting") => {
    try {
        if (!userId || userId === actorId)
            return;
        const employeeId = await employeeOfUser(userId);
        if (!employeeId)
            return;
        await (0, notificationController_1.notify)([{ employee_id: employeeId, type, title, body: body.slice(0, 500), ref, createdbyid: actorId, push: true }]);
    }
    catch (error) {
        console.error("notifyUser", error);
    }
};
exports.notifyUser = notifyUser;
const n = (value) => Number(value) || 0;
const employeeBrief = { model: employee_1.default, as: "employee", attributes: ["_uuid", "emp_code", "first_name", "last_name"] };
const who = (e) => (e ? `${e.emp_code} ${(0, approvers_1.fullName)(e)}`.trim() : "");
/**
 * GET /accounting/pending — ວຽກທີ່ລໍຖ້າບັນຊີ (ບັນທຶກບັນຊີປະຈຳວັນ → ວຽກຈາກ HR, ຕົວເລກເທິງໄອຄອນ):
 * payrolls = ໃບເງິນເດືອນທີ່ HR ສົ່ງມາ (ຍອດລວມ, ບໍ່ມີລາຍຄົນ), advances = ເງິນເບີກອະນຸມັດແລ້ວລໍຖ້າຈ່າຍ,
 * repayments = ເງິນທີ່ພະນັກງານສົ່ງຄືນ HR ບັນທຶກແລ້ວ ລໍຖ້າຢືນຢັນເງິນເຂົ້າບັນຊີ,
 * counts.budgets / budget_settles = ສະເໜີງົບລໍຈ່າຍ / ລໍຢືນຢັນການສະຫຼຸບ (ລາຍການຢູ່ POST /budget-request/fetch)
 */
const getAccountingPending = async (_req, res) => {
    try {
        const [payrolls, advances, repayments, budgets, budgetSettles] = await Promise.all([
            payroll_1.default.findAll({
                where: { status: payroll_1.PAYROLL_SUBMITTED },
                attributes: ["_uuid", "period", "start_date", "end_date", "employees", "total_gross", "total_net", "total_tax", "total_sso_employee", "total_sso_employer", "total_other_deduction", "total_advance_deduction", "submittedbyid", "submittedAt", "currency_id", "fx_rate", "total_sso_employee_lak", "total_sso_employer_lak", "total_tax_lak"],
                order: [["period", "ASC"]],
                raw: true,
            }),
            salaryAdvance_1.default.findAll({ where: { status: ADVANCE_APPROVED }, include: [employeeBrief], order: [["reviewedAt", "ASC"], ["_uuid", "ASC"]] }),
            salaryAdvanceRepayment_1.default.findAll({
                where: { status: salaryAdvanceRepayment_1.REPAY_PENDING },
                include: [{ model: salaryAdvance_1.default, as: "advance", attributes: ["_uuid", "number", "amount", "repaid", "currency_id"], include: [employeeBrief] }],
                order: [["repay_date", "ASC"], ["_uuid", "ASC"]],
            }),
            budgetRequest_1.BudgetRequest.count({ where: { status: budgetRequest_1.BR_APPROVED } }),
            budgetRequest_1.BudgetRequest.count({ where: { status: budgetRequest_1.BR_SETTLING } }),
        ]);
        const nameOf = await (0, users_1.userNames)(payrolls.map((p) => p.submittedbyid), advances.map((a) => a.reviewedbyid), repayments.map((r) => r.createdbyid));
        const data = {
            // ສະກຸນຂອງແຕ່ລະໃບ (ເງິນເດືອນ / ເບີກ) — ໜ້າເວັບສະແດງສັນຍາລັກ ແລະ ກັ່ນບັນຊີທີ່ຈ່າຍຕາມສະກຸນ
            payrolls: await Promise.all(payrolls.map(async (p) => ({
                _uuid: p._uuid, period: p.period, start_date: p.start_date ?? null, end_date: p.end_date ?? null, employees: Number(p.employees), total_net: n(p.total_net), total_gross: n(p.total_gross),
                total_tax: n(p.total_tax), total_sso_employee: n(p.total_sso_employee), total_sso_employer: n(p.total_sso_employer),
                total_other_deduction: n(p.total_other_deduction), total_advance_deduction: n(p.total_advance_deduction),
                total_sso_employee_lak: n(p.total_sso_employee_lak), total_sso_employer_lak: n(p.total_sso_employer_lak), total_tax_lak: n(p.total_tax_lak),
                submitted_by: nameOf(p.submittedbyid), submittedAt: p.submittedAt, currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.payrollFxOf)(p)),
            }))),
            advances: await Promise.all(advances.map(async (a) => ({
                _uuid: a._uuid, employee: who(a.employee), employee_id: a.employee_id, amount: n(a.amount), installments: Number(a.installments),
                monthly_deduction: n(a.monthly_deduction), start_period: a.start_period, reason: a.reason, approved_by: nameOf(a.reviewedbyid), approvedAt: a.reviewedAt,
                currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.currencyFx)(a.currency_id)),
            }))),
            repayments: await Promise.all(repayments.map(async (r) => ({
                _uuid: r._uuid, advance_id: r.advance_id, number: r.advance?.number ?? null, employee: who(r.advance?.employee), amount: n(r.amount),
                repay_date: r.repay_date, note: r.note, left: Math.max(0, n(r.advance?.amount) - n(r.advance?.repaid)), recorded_by: nameOf(r.createdbyid),
                currency: (0, payCurrency_1.fxJson)(await (0, payCurrency_1.currencyFx)(r.advance?.currency_id)),
            }))),
        };
        res.status(200).json({
            ...data,
            counts: {
                payrolls: data.payrolls.length, advances: data.advances.length, repayments: data.repayments.length, budgets, budget_settles: budgetSettles,
                total: data.payrolls.length + data.advances.length + data.repayments.length + budgets + budgetSettles,
            },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting accounting pending work");
    }
};
exports.getAccountingPending = getAccountingPending;
/** ປີທີ່ຂໍ (body.year) — ບໍ່ສົ່ງ = ປີນີ້ */
const yearOf = (req) => (/^\d{4}$/.test(String(req.body?.year ?? "")) ? Number(req.body.year) : Number((0, workCalendar_1.todayLao)().slice(0, 4)));
/** ປະຫວັດ 1 ປີ */
const yearly = (load, label) => async (req, res) => {
    try {
        res.status(200).json(await load(yearOf(req)));
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, label);
    }
};
/** POST /accounting/payroll/fetch { year } — ໃບເງິນເດືອນທີ່ບັນຊີຈ່າຍແລ້ວ (ຍອດລວມ) */
exports.getPaidPayrolls = yearly(async (year) => ({ data: await (0, payments_1.paidPayrolls)(year) }), "Error getting paid payrolls");
/** POST /accounting/advance/fetch { year } — ເງິນເບີກທີ່ຈ່າຍແລ້ວໃນປີ + ຍອດຄ້າງຄືນທັງໝົດ */
exports.getPaidAdvances = yearly(async (year) => {
    const [data, outstanding] = await Promise.all([(0, payments_1.paidAdvances)(year), (0, payments_1.outstandingAdvances)()]);
    return { data, outstanding };
}, "Error getting paid salary advances");
/** POST /advance/repayment/fetch { year } — ການສົ່ງຄືນເງິນເບີກທັງໝົດຂອງປີ (HR ແລະ ບັນຊີ) */
exports.getAdvanceRepayments = yearly(async (year) => ({ data: await (0, payments_1.advanceRepayments)(year) }), "Error getting salary advance repayments");
