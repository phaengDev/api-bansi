import { Request, Response } from "express";
import { Op } from "sequelize";
import Users from "../../models/userModel";
import Employee from "../../models/employee";
import Payroll, { PAYROLL_SUBMITTED } from "../../models/payroll";
import SalaryAdvance from "../../models/salaryAdvance";
import { BR_APPROVED, BR_SETTLING, BudgetRequest } from "../../models/budgetRequest";
import SalaryAdvanceRepayment, { REPAY_PENDING } from "../../models/salaryAdvanceRepayment";
import { menusBlockedForCompany, readMenuAccess } from "../menuController";
import { ACCOUNTING_MENU_PATH } from "../../middleware/accountingAccess";
import { notify } from "./notificationController";
import { WORKING, todayLao } from "./workCalendar";
import { fullName } from "./approvers";
import { sendError } from "../bansi/bansiHelpers";
import { advanceRepayments, outstandingAdvances, paidAdvances, paidPayrolls } from "../../queries/hr/payments";
import { menuIdOf } from "../../queries/menus";
import { userNames } from "../../queries/users";
import { currencyFx, fxJson, payrollFxOf } from "./payCurrency";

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
export const menuEmployeeIds = async (path: string) => {
  if ((await menusBlockedForCompany()).has(path)) return [];
  const [menuId, users] = await Promise.all([
    menuIdOf(path),
    Users.findAll({
      where: { status: 1, employee_id: { [Op.ne]: null } },
      attributes: ["employee_id", "menu_access"],
      include: [{ model: Employee, as: "employee", attributes: ["_uuid"], where: { work_status: WORKING }, required: true }],
    }),
  ]);
  return [...new Set(users
    .filter((u) => {
      const allowed = readMenuAccess(u.menu_access);
      return !allowed || menuId === null || allowed.includes(menuId);
    })
    .map((u) => Number(u.employee_id)))];
};

/** ພະນັກງານທີ່ເປັນ "ບັນຊີ": ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ */
export const accountingEmployeeIds = () => menuEmployeeIds(ACCOUNTING_MENU_PATH);

type Alert = { title: string; body: string; ref: string; actorId: number | null };

/** ພະນັກງານທີ່ຜູກກັບບັນຊີຜູ້ໃຊ້ — ບໍ່ຜູກ = null */
const employeeOfUser = async (userId: number | null | undefined) =>
  userId ? Number((await Users.findByPk(userId, { attributes: ["employee_id"] }))?.employee_id) || null : null;

/**
 * ແຈ້ງຝ່າຍບັນຊີ (ໃນລະບົບ + ມືຖື) ວ່າມີວຽກລໍຖ້າ — ບໍ່ລວມຜູ້ສົ່ງເອງ. ref "acct:<ປະເພດ>:<id>" → ເປີດໜ້າ ບັນທຶກບັນຊີປະຈຳວັນ.
 * ແຈ້ງບໍ່ໄດ້ ບໍ່ໃຫ້ວຽກຫຼັກລົ້ມ; ຜູ້ໃຊ້ທີ່ບໍ່ຜູກພະນັກງານ ເຫັນຕົວເລກເທິງໄອຄອນ ບັນທຶກບັນຊີປະຈຳວັນ ແທນ
 */
export const notifyAccounting = async ({ title, body, ref, actorId }: Alert) => {
  try {
    const self = await employeeOfUser(actorId);
    const ids = (await accountingEmployeeIds()).filter((id) => id !== self);
    if (!ids.length) return;
    await notify(ids.map((employee_id) => ({ employee_id, type: "accounting", title, body: body.slice(0, 500), ref, createdbyid: actorId, push: true })));
  } catch (error) {
    console.error("notifyAccounting", error);
  }
};

/** ແຈ້ງຜູ້ໃຊ້ຄົນໜຶ່ງ (ເຊັ່ນ HR ທີ່ສົ່ງໃບເງິນເດືອນ / ບັນທຶກຮັບເງິນຄືນ) ຜ່ານພະນັກງານທີ່ຜູກ — ບໍ່ແຈ້ງຕົນເອງ */
export const notifyUser = async (userId: number | null | undefined, { title, body, ref, actorId }: Alert, type = "accounting") => {
  try {
    if (!userId || userId === actorId) return;
    const employeeId = await employeeOfUser(userId);
    if (!employeeId) return;
    await notify([{ employee_id: employeeId, type, title, body: body.slice(0, 500), ref, createdbyid: actorId, push: true }]);
  } catch (error) {
    console.error("notifyUser", error);
  }
};

const n = (value: unknown) => Number(value) || 0;
const employeeBrief = { model: Employee, as: "employee", attributes: ["_uuid", "emp_code", "first_name", "last_name"] };
const who = (e: any) => (e ? `${e.emp_code} ${fullName(e)}`.trim() : "");

/**
 * GET /accounting/pending — ວຽກທີ່ລໍຖ້າບັນຊີ (ບັນທຶກບັນຊີປະຈຳວັນ → ວຽກຈາກ HR, ຕົວເລກເທິງໄອຄອນ):
 * payrolls = ໃບເງິນເດືອນທີ່ HR ສົ່ງມາ (ຍອດລວມ, ບໍ່ມີລາຍຄົນ), advances = ເງິນເບີກອະນຸມັດແລ້ວລໍຖ້າຈ່າຍ,
 * repayments = ເງິນທີ່ພະນັກງານສົ່ງຄືນ HR ບັນທຶກແລ້ວ ລໍຖ້າຢືນຢັນເງິນເຂົ້າບັນຊີ,
 * counts.budgets / budget_settles = ສະເໜີງົບລໍຈ່າຍ / ລໍຢືນຢັນການສະຫຼຸບ (ລາຍການຢູ່ POST /budget-request/fetch)
 */
export const getAccountingPending = async (_req: Request, res: Response) => {
  try {
    const [payrolls, advances, repayments, budgets, budgetSettles] = await Promise.all([
      Payroll.findAll({
        where: { status: PAYROLL_SUBMITTED },
        attributes: ["_uuid", "period", "start_date", "end_date", "employees", "total_gross", "total_net", "total_tax", "total_sso_employee", "total_sso_employer", "total_other_deduction", "total_advance_deduction", "submittedbyid", "submittedAt", "currency_id", "fx_rate", "total_sso_employee_lak", "total_sso_employer_lak", "total_tax_lak"],
        order: [["period", "ASC"]],
        raw: true,
      }) as Promise<any[]>,
      SalaryAdvance.findAll({ where: { status: ADVANCE_APPROVED }, include: [employeeBrief], order: [["reviewedAt", "ASC"], ["_uuid", "ASC"]] }),
      SalaryAdvanceRepayment.findAll({
        where: { status: REPAY_PENDING },
        include: [{ model: SalaryAdvance, as: "advance", attributes: ["_uuid", "number", "amount", "repaid", "currency_id"], include: [employeeBrief] }],
        order: [["repay_date", "ASC"], ["_uuid", "ASC"]],
      }),
      BudgetRequest.count({ where: { status: BR_APPROVED } }),
      BudgetRequest.count({ where: { status: BR_SETTLING } }),
    ]);
    const nameOf = await userNames(payrolls.map((p) => p.submittedbyid), advances.map((a) => a.reviewedbyid), repayments.map((r) => r.createdbyid));
    const data = {
      // ສະກຸນຂອງແຕ່ລະໃບ (ເງິນເດືອນ / ເບີກ) — ໜ້າເວັບສະແດງສັນຍາລັກ ແລະ ກັ່ນບັນຊີທີ່ຈ່າຍຕາມສະກຸນ
      payrolls: await Promise.all(payrolls.map(async (p) => ({
        _uuid: p._uuid, period: p.period, start_date: p.start_date ?? null, end_date: p.end_date ?? null, employees: Number(p.employees), total_net: n(p.total_net), total_gross: n(p.total_gross),
        total_tax: n(p.total_tax), total_sso_employee: n(p.total_sso_employee), total_sso_employer: n(p.total_sso_employer),
        total_other_deduction: n(p.total_other_deduction), total_advance_deduction: n(p.total_advance_deduction),
        total_sso_employee_lak: n(p.total_sso_employee_lak), total_sso_employer_lak: n(p.total_sso_employer_lak), total_tax_lak: n(p.total_tax_lak),
        submitted_by: nameOf(p.submittedbyid), submittedAt: p.submittedAt, currency: fxJson(await payrollFxOf(p)),
      }))),
      advances: await Promise.all(advances.map(async (a: any) => ({
        _uuid: a._uuid, employee: who(a.employee), employee_id: a.employee_id, amount: n(a.amount), installments: Number(a.installments),
        monthly_deduction: n(a.monthly_deduction), start_period: a.start_period, reason: a.reason, approved_by: nameOf(a.reviewedbyid), approvedAt: a.reviewedAt,
        currency: fxJson(await currencyFx(a.currency_id)),
      }))),
      repayments: await Promise.all(repayments.map(async (r: any) => ({
        _uuid: r._uuid, advance_id: r.advance_id, number: r.advance?.number ?? null, employee: who(r.advance?.employee), amount: n(r.amount),
        repay_date: r.repay_date, note: r.note, left: Math.max(0, n(r.advance?.amount) - n(r.advance?.repaid)), recorded_by: nameOf(r.createdbyid),
        currency: fxJson(await currencyFx(r.advance?.currency_id)),
      }))),
    };
    res.status(200).json({
      ...data,
      counts: {
        payrolls: data.payrolls.length, advances: data.advances.length, repayments: data.repayments.length, budgets, budget_settles: budgetSettles,
        total: data.payrolls.length + data.advances.length + data.repayments.length + budgets + budgetSettles,
      },
    });
  } catch (error) {
    sendError(res, error, "Error getting accounting pending work");
  }
};

/** ປີທີ່ຂໍ (body.year) — ບໍ່ສົ່ງ = ປີນີ້ */
const yearOf = (req: Request) => (/^\d{4}$/.test(String(req.body?.year ?? "")) ? Number(req.body.year) : Number(todayLao().slice(0, 4)));

/** ປະຫວັດ 1 ປີ */
const yearly = (load: (year: number) => Promise<object>, label: string) => async (req: Request, res: Response) => {
  try {
    res.status(200).json(await load(yearOf(req)));
  } catch (error) {
    sendError(res, error, label);
  }
};

/** POST /accounting/payroll/fetch { year } — ໃບເງິນເດືອນທີ່ບັນຊີຈ່າຍແລ້ວ (ຍອດລວມ) */
export const getPaidPayrolls = yearly(async (year) => ({ data: await paidPayrolls(year) }), "Error getting paid payrolls");

/** POST /accounting/advance/fetch { year } — ເງິນເບີກທີ່ຈ່າຍແລ້ວໃນປີ + ຍອດຄ້າງຄືນທັງໝົດ */
export const getPaidAdvances = yearly(async (year) => {
  const [data, outstanding] = await Promise.all([paidAdvances(year), outstandingAdvances()]);
  return { data, outstanding };
}, "Error getting paid salary advances");

/** POST /advance/repayment/fetch { year } — ການສົ່ງຄືນເງິນເບີກທັງໝົດຂອງປີ (HR ແລະ ບັນຊີ) */
export const getAdvanceRepayments = yearly(async (year) => ({ data: await advanceRepayments(year) }), "Error getting salary advance repayments");
