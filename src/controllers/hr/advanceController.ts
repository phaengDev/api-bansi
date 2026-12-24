import { fullName, notifyApprovers } from "./approvers";
import { Request, Response } from "express";
import moment from "moment";
import { Op, Transaction, col, fn } from "sequelize";
import SalaryAdvance from "../../models/salaryAdvance";
import SalaryAdvanceRepayment, { REPAY_CONFIRMED, REPAY_PENDING } from "../../models/salaryAdvanceRepayment";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import Payroll, { PAYROLL_LOCKED } from "../../models/payroll";
import TreasuryAccount from "../../models/treasuryAcount";
import TypeTreasury from "../../models/typeTreasury";
import Currency from "../../models/currencyModel";
import { actorOf, decodeId, sendError } from "../bansi/bansiHelpers";
import { accountInclude, entryDateOf } from "../bansi/journalHelpers";
import { MOVE_IN, MOVE_OUT, moveBalance } from "../bansi/accountMovement";
import { replyGlError, reverseSource } from "../bansi/glCore";
import { postAdvance, postAdvanceRepayment } from "../bansi/glPosting";
import { selfEmployee } from "./attendanceController";
import { profileUrl } from "./hrHelpers";
import { notify } from "./notificationController";
import { syncDraftPayrolls } from "./payrollController";
import { currentPayrollPeriod } from "./payCycle";
import { ADVANCE_ACTIVE, employeePayFx, loadPayrollSettings } from "./payrollRules";
import { BASE_FX, PayFx, currencyFx, fxJson, moneyText, roundMoney } from "./payCurrency";
import { PERIOD, WORKING } from "./workCalendar";
import { notifyAccounting, notifyUser } from "./accountingDesk";
import { canHandlePay, companyHasAccounting } from "../../middleware/accountingAccess";
import { outstandingAdvances } from "../../queries/hr/payments";

/**
 * ເງິນເບີກລ່ວງໜ້າ:
 * - ພະນັກງານ (app ມືຖື): GET/POST /advance/me, PUT /advance/me/cancel/:id — ສະເພາະຂອງຕົນເອງ, ຕາມເງື່ອນໄຂຢູ່ຕັ້ງຄ່າເງິນເດືອນ
 * - HR: POST /advance/fetch, GET /advance/:id, POST /advance/create, PUT /advance/approve|reject|cancel/:id,
 *   PUT /advance/pay|unpay/:id, PUT /advance/schedule/:id, POST /advance/repay/:id, DELETE /advance/repayment/:id
 * ຈ່າຍເງິນ = ເງິນອອກຈາກບັນຊີເງິນຄັງສະກຸນຂອງໃບເບີກ + ລົງບັນຊີ ໜີ້ ເງິນລ່ວງໜ້າພະນັກງານ. ຫັກຄືນຜ່ານເງິນເດືອນ (payrollRules → ໃບເງິນເດືອນ):
 * ຈ່າຍເງິນເດືອນ = applyPayrollRepayments, ຍົກເລີກການຈ່າຍ = reversePayrollRepayments.
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ (companyHasAccounting): HR ຈ່າຍ / ຮັບຄືນ ຈົບເລີຍ — ບໍ່ເລືອກບັນຊີເງິນຄັງ ແລະ ບໍ່ລົງບັນຊີ (account_id = null)
 * ສະກຸນ: ໃບເບີກໃໝ່ = ສະກຸນເງິນເດືອນຂອງພະນັກງານຄົນນັ້ນ (currency_id, null = ກີບ) — ຍອດ, ການຫັກຈາກເງິນເດືອນ (ໃບສະກຸນດຽວກັນ)
 * ແລະ ບັນຊີທີ່ຈ່າຍ / ຮັບຄືນ ເປັນສະກຸນນັ້ນ; ມີເງິນເບີກທີ່ຍັງບໍ່ຈົບ = ປ່ຽນສະກຸນເງິນເດືອນຂອງຄົນນັ້ນບໍ່ໄດ້
 * (ປ່ຽນສະກຸນເງິນເດືອນບໍ່ໄດ້ ຂະນະມີໃບເບີກ ລໍຖ້າ / ອະນຸມັດ / ກຳລັງຫັກ)
 */

const PENDING = 1;
const APPROVED = 2;
const SETTLED = 4;
const REJECTED = 5;
const CANCELLED = 6;
const STATUSES = [PENDING, APPROVED, ADVANCE_ACTIVE, SETTLED, REJECTED, CANCELLED];

const FROM_APP = 1;
const FROM_HR = 2;
const BY_PAYROLL = 1;
const BY_CASH = 2;
/** HR ກຳນົດຜ່ອນໄດ້ບໍ່ເກີນ (ຄຳຂໍຈາກ app ໃຊ້ຂີດຈຳກັດຢູ່ຕັ້ງຄ່າ) */
const MAX_INSTALLMENTS = 36;
/** ຊອກເດືອນທີ່ຍັງບໍ່ໄດ້ຈ່າຍເງິນເດືອນ ໄກສຸດຈັກເດືອນ */
const OPEN_PERIOD_LOOKAHEAD = 24;

const employeeInclude = {
  model: Employee,
  as: "employee",
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "phone", "profile", "branch_id", "basic_salary", "work_status"],
  include: [
    { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
  ],
};

const n = (value: unknown) => Number(value) || 0;
/** ຍອດເງິນ (ປັດ 2 ຕຳແໜ່ງ — ໃບກີບເປັນຈຳນວນເຕັມຢູ່ແລ້ວ) */
const money = (value: unknown) => roundMoney(value, 2);
const text = (value: unknown) => String(value ?? "").trim().slice(0, 255) || null;
const leftOf = (row: { amount: unknown; repaid: unknown }) => Math.max(0, money(n(row.amount) - n(row.repaid)));
/** ສະກຸນຂອງໃບເບີກ (null = ກີບ) */
const fxOf = (row: { currency_id?: unknown } | null | undefined) => (row ? currencyFx(row.currency_id) : Promise.resolve(BASE_FX));
/** ປັດຂຶ້ນ / ລົງ ຕາມທົດສະນິຍົມຂອງສະກຸນ */
const ceilTo = (value: number, decimals: number) => Math.ceil(roundMoney(value * 10 ** decimals, 6)) / 10 ** decimals;
const floorTo = (value: number, decimals: number) => Math.floor(roundMoney(value * 10 ** decimals, 6)) / 10 ** decimals;
const periodText = (period: string) => moment(`${period}-01`).format("MM/YYYY");
const docNumber = (id: number) => `ADV-${String(id).padStart(5, "0")}`;
/** ຫັກຕໍ່ເດືອນ — ປັດຂຶ້ນ (ຕາມທົດສະນິຍົມຂອງສະກຸນ) ບໍ່ໃຫ້ເຫຼືອເສດໃນງວດສຸດທ້າຍ */
const monthlyOf = (amount: number, installments: number, decimals: number) => ceilTo(amount / Math.max(1, installments), decimals);

const present = (row: SalaryAdvance) => {
  const { employee, repayments, account, ...r }: any = row.get({ plain: true });
  return {
    ...r,
    requested_amount: n(r.requested_amount),
    amount: n(r.amount),
    monthly_deduction: n(r.monthly_deduction),
    repaid: n(r.repaid),
    balance: leftOf(r),
    ...(employee ? { employee: { ...employee, basic_salary: n(employee.basic_salary), profile_url: profileUrl(employee.profile) } } : {}),
    ...(account !== undefined ? { account } : {}),
    ...(repayments ? { repayments: repayments.map((p: any) => ({ ...p, amount: n(p.amount) })) } : {}),
  };
};

const repaymentInclude = { model: SalaryAdvanceRepayment, as: "repayments" };
const repaymentOrder: any = [[{ model: SalaryAdvanceRepayment, as: "repayments" }, "repay_date", "DESC"], [{ model: SalaryAdvanceRepayment, as: "repayments" }, "_uuid", "DESC"]];

const findFull = (id: number) =>
  SalaryAdvance.findByPk(id, {
    include: [employeeInclude, repaymentInclude, { ...accountInclude, as: "account" }],
    order: repaymentOrder,
  });

const reply = async (res: Response, id: number, message: string) => {
  const saved = await findFull(id);
  res.status(200).json({ message, data: saved && present(saved) });
};

/**
 * ເດືອນທຳອິດ (ເລີ່ມຈາກ from, ບໍ່ກ່ອນເດືອນນີ້) ທີ່ໃບເງິນເດືອນສະກຸນຂອງເງິນເບີກ (currencyId, ກີບ = null) ຍັງບໍ່ໄດ້ສົ່ງ / ຈ່າຍ —
 * ເດືອນທີ່ຈ່າຍແລ້ວຫັກຄືນບໍ່ໄດ້ອີກ (ໃບສະກຸນອື່ນຂອງເດືອນນັ້ນບໍ່ກ່ຽວ)
 */
export const openPeriodFrom = async (from: string | null | undefined, currencyId: number | null, t?: Transaction) => {
  // ເດືອນເງິນເດືອນຂອງມື້ນີ້ (ວັນຕັດຮອບ — payCycle): ຫຼັງວັນຕັດຮອບ = ເດືອນຖັດໄປ
  const current = await currentPayrollPeriod(t);
  const start = from && from > current ? from : current;
  const paid = await Payroll.findAll({
    where: { status: PAYROLL_LOCKED, period: { [Op.gte]: start }, currency_id: currencyId ?? null }, attributes: ["period"], raw: true, transaction: t,
  });
  const closed = new Set(paid.map((p: any) => String(p.period)));
  const month = moment(`${start}-01`);
  for (let i = 0; i < OPEN_PERIOD_LOOKAHEAD && closed.has(month.format("YYYY-MM")); i++) month.add(1, "month");
  return month.format("YYYY-MM");
};

/** ຍອດທີ່ຕິດຢູ່ຂອງຄົນນີ້: ຄ້າງຄືນ + ລໍຖ້າ/ອະນຸມັດ ທີ່ຍັງບໍ່ໄດ້ຈ່າຍ */
const exposureOf = async (employeeId: number, excludeId?: number, t?: Transaction) => {
  const rows = await SalaryAdvance.findAll({
    where: {
      employee_id: employeeId,
      status: { [Op.in]: [PENDING, APPROVED, ADVANCE_ACTIVE] },
      ...(excludeId ? { _uuid: { [Op.ne]: excludeId } } : {}),
    },
    attributes: ["amount", "repaid", "status"],
    raw: true,
    transaction: t,
  });
  return rows.reduce((sum: number, r: any) => sum + leftOf(r), 0);
};

/** ຍອດສູງສຸດທີ່ເບີກໄດ້ຕາມຕັ້ງຄ່າ (null = ບໍ່ຈຳກັດ) — ເງິນເດືອນພື້ນຖານເປັນສະກຸນເງິນເດືອນ */
const limitOf = (basicSalary: unknown, percent: number, decimals: number) => (percent > 0 ? floorTo((n(basicSalary) * percent) / 100, decimals) : null);

const notifyAdvance = (row: SalaryAdvance, title: string, lines: (string | null)[], actor: number | null, push = true) => notify([{
  employee_id: Number(row.employee_id),
  type: "advance",
  title,
  body: lines.filter(Boolean).join("\n") || null,
  ref: `advance:${row._uuid}`,
  createdbyid: actor,
  push,
}]);

/** ບັນຊີເງິນຄັງທີ່ຮັບ/ຈ່າຍເງິນເບີກ (ລັອກແຖວ) — ຕ້ອງເປີດໃຊ້ງານ ແລະ ເປັນສະກຸນຂອງໃບເບີກ */
const cashAccountOf = async (accountId: number, fx: PayFx, t: Transaction): Promise<any | { error: string }> => {
  const account: any = await TreasuryAccount.findByPk(accountId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!account || Number(account.status) !== 1) return { error: "ບັນຊີເງິນຄັງບໍ່ມີ ຫຼື ປິດໃຊ້ງານແລ້ວ" };
  const type: any = await TypeTreasury.findByPk(account.type_treasuryid, {
    include: [{ model: Currency, as: "currency", attributes: ["_id", "name"] }],
    transaction: t,
  });
  if ((await currencyFx(type?.currency?._id)).currency_id !== fx.currency_id) {
    return { error: `ເງິນເບີກນີ້ເປັນສະກຸນ ${fx.code} — ໃຊ້ໄດ້ສະເພາະບັນຊີສະກຸນ ${fx.code}` };
  }
  return account;
};

/** ເດືອນຮ່າງທີ່ກະທົບຈາກການປ່ຽນເງິນເບີກຂອງຄົນນີ້ — ຄິດເງິນເດືອນຂອງຄົນນັ້ນໃໝ່ */
const syncEmployee = (row: SalaryAdvance) => syncDraftPayrolls([Number(row.employee_id)]);

// ================= ພະນັກງານ (app ມືຖື)

/**
 * GET /advance/me — ເງິນເບີກຂອງຕົນເອງ (ໃໝ່ສຸດກ່ອນ) ພ້ອມການຄືນ + balance ຍອດຄ້າງ + rules ເງື່ອນໄຂສຳລັບຟອມ
 * (enabled, max_amount = ຍັງເບີກໄດ້ເທົ່າໃດ — null ບໍ່ຈຳກັດ, max_installments, start_period, pending)
 */
export const getMyAdvances = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const { employee } = self;
    // ສະກຸນເງິນເດືອນຂອງຂ້ອຍ — ເງິນເບີກໃໝ່ເປັນສະກຸນນີ້
    const fx = await employeePayFx(employee);
    const [rows, settings, startPeriod, exposure] = await Promise.all([
      SalaryAdvance.findAll({
        where: { employee_id: employee._uuid },
        include: [repaymentInclude],
        order: [["createdAt", "DESC"], ["_uuid", "DESC"], ...repaymentOrder],
      }),
      loadPayrollSettings(),
      openPeriodFrom(null, fx.currency_id),
      exposureOf(employee._uuid),
    ]);
    // ເງິນສົດທີ່ HR ບັນທຶກວ່າຮັບຄືນ ແຕ່ບັນຊີຍັງບໍ່ຢືນຢັນ — ຍັງບໍ່ສະແດງໃຫ້ພະນັກງານ
    const data = rows.map(present).map((r: any) => ({
      ...r, repayments: r.repayments?.filter((p: any) => Number(p.status ?? REPAY_CONFIRMED) !== REPAY_PENDING),
    }));
    const limit = limitOf(employee.basic_salary, settings.advance_max_percent, fx.decimals);
    res.status(200).json({
      data,
      balance: money(data.filter((r) => Number(r.status) === ADVANCE_ACTIVE).reduce((sum, r) => sum + r.balance, 0)),
      currency: fxJson(fx),
      rules: {
        enabled: settings.advance_enabled,
        max_percent: settings.advance_max_percent,
        max_amount: limit === null ? null : Math.max(0, money(limit - exposure)),
        max_installments: settings.advance_max_installments,
        start_period: startPeriod,
        pending: data.some((r) => Number(r.status) === PENDING),
      },
    });
  } catch (error) {
    sendError(res, error, "Error getting my salary advances");
  }
};

/** POST /advance/me { amount, installments?, reason } — ສົ່ງຄຳຂໍ (ລໍຖ້າ HR ອະນຸມັດ); ມີຄຳຂໍລໍຖ້າຢູ່ ຫຼື ເກີນຂີດຈຳກັດ = ຂໍບໍ່ໄດ້ */
export const createMyAdvance = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const { employee } = self;
    const fail = (message: string) => res.status(400).json({ message });
    const settings = await loadPayrollSettings();
    if (!settings.advance_enabled) return fail("ບໍລິສັດປິດການຂໍເບີກເງິນລ່ວງໜ້າຜ່ານແອັບ — ຕິດຕໍ່ HR");
    const body = req.body || {};
    const fx = await employeePayFx(employee);
    const amount = roundMoney(body.amount, fx.decimals);
    const installments = Number(body.installments ?? 1);
    const reason = text(body.reason);
    if (amount <= 0) return fail("ກະລຸນາປ້ອນຈຳນວນເງິນທີ່ຂໍເບີກ");
    if (!reason) return fail("ກະລຸນາປ້ອນເຫດຜົນ");
    if (!Number.isInteger(installments) || installments < 1 || installments > settings.advance_max_installments) {
      return fail(`ຜ່ອນຄືນໄດ້ 1–${settings.advance_max_installments} ເດືອນ`);
    }
    if (await SalaryAdvance.count({ where: { employee_id: employee._uuid, status: PENDING } })) {
      return fail("ທ່ານມີຄຳຂໍເບີກທີ່ລໍຖ້າອະນຸມັດຢູ່ແລ້ວ");
    }
    const limit = limitOf(employee.basic_salary, settings.advance_max_percent, fx.decimals);
    if (limit !== null) {
      const available = Math.max(0, money(limit - (await exposureOf(employee._uuid))));
      if (amount > available) return fail(`ເບີກໄດ້ອີກບໍ່ເກີນ ${moneyText(available, fx)} (${settings.advance_max_percent}% ຂອງເງິນເດືອນ ລົບຍອດທີ່ຄ້າງຢູ່)`);
    }
    const row = await SalaryAdvance.create({
      employee_id: employee._uuid,
      requested_amount: amount,
      amount,
      installments,
      monthly_deduction: monthlyOf(amount, installments, fx.decimals),
      currency_id: fx.currency_id,
      start_period: await openPeriodFrom(null, fx.currency_id),
      reason,
      status: PENDING,
      source: FROM_APP,
    });
    await notifyApprovers("advance", employee._uuid, row._uuid, `💵 ${fullName(employee)} ຂໍເບີກເງິນລ່ວງໜ້າ`, `${moneyText(amount, fx)} · ຜ່ອນ ${installments} ເດືອນ\n${reason}`);
    res.status(200).json({ message: "ສົ່ງຄຳຂໍເບີກເງິນແລ້ວ — ລໍຖ້າ HR ອະນຸມັດ", data: present(row) });
  } catch (error) {
    sendError(res, error, "Error creating salary advance request");
  }
};

/** PUT /advance/me/cancel/:id — ຍົກເລີກຄຳຂໍຂອງຕົນເອງ (ສະເພາະທີ່ຍັງລໍຖ້າ) */
export const cancelMyAdvance = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const row = await SalaryAdvance.findByPk(decodeId(req));
    if (!row || Number(row.employee_id) !== self.employee._uuid) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍເບີກເງິນ" });
      return;
    }
    if (Number(row.status) !== PENDING) {
      res.status(400).json({ message: "ຍົກເລີກໄດ້ສະເພາະຄຳຂໍທີ່ຍັງລໍຖ້າອະນຸມັດ" });
      return;
    }
    await row.update({ status: CANCELLED, updatedAt: new Date() });
    res.status(200).json({ message: "ຍົກເລີກຄຳຂໍເບີກເງິນແລ້ວ", data: present(row) });
  } catch (error) {
    sendError(res, error, "Error cancelling salary advance request");
  }
};

// ================= HR

/** ຍອດຄ້າງຂອງແຖວ (ໃຊ້ໃນ SUM) */
/**
 * POST /advance/fetch { status?, year?, employee_id? } — ເງິນເບີກ (ລໍຖ້າກ່ອນ, ໃໝ່ສຸດກ່ອນ) + ຈຳນວນຕາມສະຖານະ + ຍອດຄ້າງລວມ;
 * ກຳລັງຫັກຄືນ ສະແດງທຸກປີ (ບໍ່ກັ່ນຕາມປີ) ເພາະຍັງຄ້າງຢູ່
 */
export const getAdvances = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const status = Number(body.status);
    const year = /^\d{4}$/.test(String(body.year ?? "")) ? String(body.year) : null;
    const employeeId = Number(body.employee_id) || null;
    const inYear = { createdAt: { [Op.between]: [new Date(`${year}-01-01T00:00:00+07:00`), new Date(`${year}-12-31T23:59:59+07:00`)] } };
    const scope = {
      ...(employeeId ? { employee_id: employeeId } : {}),
      ...(year ? { [Op.or]: [{ status: { [Op.in]: [PENDING, APPROVED, ADVANCE_ACTIVE] } }, inYear] } : {}),
    };
    const [rows, counts] = await Promise.all([
      SalaryAdvance.findAll({
        where: { ...scope, ...(STATUSES.includes(status) ? { status } : {}) },
        include: [employeeInclude, { ...accountInclude, as: "account" }],
        order: [["status", "ASC"], ["createdAt", "DESC"], ["_uuid", "DESC"]],
      }),
      SalaryAdvance.findAll({
        where: scope,
        attributes: ["status", [fn("COUNT", col("_uuid")), "total"]],
        group: ["status"],
        raw: true,
      }) as Promise<any[]>,
    ]);
    const countOf = (s: number) => Number(counts.find((c) => Number(c.status) === s)?.total) || 0;
    res.status(200).json({
      data: rows.map(present),
      summary: {
        pending: countOf(PENDING),
        approved: countOf(APPROVED),
        active: countOf(ADVANCE_ACTIVE),
        settled: countOf(SETTLED),
        rejected: countOf(REJECTED),
        cancelled: countOf(CANCELLED),
        // ຍອດຄ້າງ ແຍກຕາມສະກຸນ (ເງິນເບີກເປັນສະກຸນເງິນເດືອນຂອງແຕ່ລະຄົນ)
        outstanding: await outstandingAdvances(scope),
      },
    });
  } catch (error) {
    sendError(res, error, "Error getting salary advances");
  }
};

/** GET /advance/:id — ລາຍລະອຽດ + ການຄືນທັງໝົດ */
export const getAdvance = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await findFull(Number(decodeId(req)));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບເງິນເບີກ" });
      return;
    }
    res.status(200).json({ data: present(row) });
  } catch (error) {
    sendError(res, error, "Error getting salary advance");
  }
};

/** ຍອດ / ຈຳນວນງວດ / ເດືອນເລີ່ມຫັກ ຈາກຟອມຂອງ HR — ບໍ່ສົ່ງ = ຄ່າເດີມ */
const scheduleOf = async (body: any, fallback: { amount: number; installments: number; start_period?: string }, fx: Pick<PayFx, "currency_id" | "decimals">) => {
  const { decimals } = fx;
  const amount = body.amount === undefined || body.amount === "" ? fallback.amount : roundMoney(body.amount, decimals);
  const installments = body.installments === undefined || body.installments === "" ? fallback.installments : Number(body.installments);
  const wanted = String(body.start_period ?? fallback.start_period ?? "");
  if (amount <= 0) return { error: "ຈຳນວນເງິນຕ້ອງຫຼາຍກວ່າ 0" };
  if (!Number.isInteger(installments) || installments < 1 || installments > MAX_INSTALLMENTS) return { error: `ຈຳນວນງວດຕ້ອງຢູ່ລະຫວ່າງ 1–${MAX_INSTALLMENTS} ເດືອນ` };
  if (wanted && !PERIOD.test(wanted)) return { error: "ເດືອນເລີ່ມຫັກບໍ່ຖືກຕ້ອງ" };
  return { amount, installments, start_period: await openPeriodFrom(wanted || null, fx.currency_id) };
};

/** POST /advance/create { employee_id, amount, installments?, start_period?, reason } — HR ບັນທຶກແທນພະນັກງານ (ຖືວ່າອະນຸມັດແລ້ວ, ລໍຖ້າຈ່າຍເງິນ) */
export const createAdvance = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const fail = (message: string) => res.status(400).json({ message });
    const employee: any = await Employee.findByPk(Number(body.employee_id) || 0, { attributes: ["_uuid", "work_status", "currency_id"] });
    if (!employee) return fail("ບໍ່ພົບພະນັກງານ");
    if (Number(employee.work_status) !== WORKING) return fail("ພະນັກງານຄົນນີ້ລາອອກແລ້ວ");
    const reason = text(body.reason);
    if (!reason) return fail("ກະລຸນາປ້ອນເຫດຜົນ");
    // ເງິນເບີກເປັນສະກຸນເງິນເດືອນຂອງຄົນນີ້ (ຫັກຈາກໃບເງິນເດືອນສະກຸນດຽວກັນ)
    const fx = await employeePayFx(employee);
    const schedule = await scheduleOf(body, { amount: 0, installments: 1 }, fx);
    if ("error" in schedule) return fail(schedule.error!);
    const actor = Number(actorOf(req)) || null;
    const row = await SalaryAdvance.create({
      employee_id: employee._uuid,
      requested_amount: schedule.amount,
      amount: schedule.amount,
      installments: schedule.installments,
      monthly_deduction: monthlyOf(schedule.amount!, schedule.installments!, fx.decimals),
      currency_id: fx.currency_id,
      start_period: schedule.start_period,
      reason,
      status: APPROVED,
      source: FROM_HR,
      reviewedbyid: actor,
      reviewedAt: new Date(),
      createdbyid: actor,
    });
    await alertAccountingToPay(row, actor);
    await reply(res, row._uuid, "Successfully created salary advance");
  } catch (error) {
    sendError(res, error, "Error creating salary advance");
  }
};

/** ເງິນເບີກອະນຸມັດແລ້ວ → ແຈ້ງຝ່າຍບັນຊີໃຫ້ຈ່າຍ (HR ບໍ່ແຕະເງິນ) */
const alertAccountingToPay = async (row: SalaryAdvance, actor: number | null) => {
  const employee: any = await Employee.findByPk(row.employee_id, { attributes: ["emp_code", "first_name", "last_name"] });
  await notifyAccounting({
    title: "ເງິນເບີກລ່ວງໜ້າ ລໍຖ້າບັນຊີຈ່າຍ 💵",
    body: `${employee ? `${employee.emp_code} ${fullName(employee)} · ` : ""}${moneyText(row.amount, await fxOf(row))} · ຜ່ອນ ${row.installments} ເດືອນ`,
    ref: `acct:advance:${row._uuid}`, actorId: actor,
  });
};

/** PUT /advance/approve/:id { amount?, installments?, start_period?, note? } — ອະນຸມັດ (HR ປ່ຽນຍອດ / ງວດ ໄດ້); ລໍຖ້າຈ່າຍເງິນ */
export const approveAdvance = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await SalaryAdvance.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບເງິນເບີກ" });
      return;
    }
    if (Number(row.status) !== PENDING) {
      res.status(400).json({ message: "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" });
      return;
    }
    const body = req.body || {};
    const fx = await fxOf(row);
    const schedule = await scheduleOf(body, { amount: n(row.amount), installments: Number(row.installments), start_period: row.start_period }, fx);
    if ("error" in schedule) {
      res.status(400).json({ message: schedule.error });
      return;
    }
    const actor = Number(actorOf(req)) || null;
    const note = text(body.note);
    await row.update({
      amount: schedule.amount,
      installments: schedule.installments,
      monthly_deduction: monthlyOf(schedule.amount!, schedule.installments!, fx.decimals),
      start_period: schedule.start_period,
      status: APPROVED,
      review_note: note,
      reviewedbyid: actor,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    });
    await notifyAdvance(row, "ຄຳຂໍເບີກເງິນໄດ້ຮັບການອະນຸມັດແລ້ວ ✅", [
      `${moneyText(schedule.amount, fx)} · ຜ່ອນ ${schedule.installments} ເດືອນ ເລີ່ມຫັກ ${periodText(schedule.start_period!)}`,
      (await companyHasAccounting()) ? "ລໍຖ້າບັນຊີຈ່າຍເງິນ" : "ລໍຖ້າຈ່າຍເງິນ",
      note,
    ], actor);
    await alertAccountingToPay(row, actor);
    await reply(res, row._uuid, "ອະນຸມັດແລ້ວ — ລໍຖ້າຈ່າຍເງິນ");
  } catch (error) {
    sendError(res, error, "Error approving salary advance");
  }
};

/** PUT /advance/reject/:id { note? } — ປະຕິເສດ (ສະເພາະທີ່ລໍຖ້າ) */
export const rejectAdvance = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await SalaryAdvance.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບເງິນເບີກ" });
      return;
    }
    if (Number(row.status) !== PENDING) {
      res.status(400).json({ message: "ຄຳຂໍນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" });
      return;
    }
    const actor = Number(actorOf(req)) || null;
    const note = text(req.body?.note);
    await row.update({ status: REJECTED, review_note: note, reviewedbyid: actor, reviewedAt: new Date(), updatedAt: new Date() });
    await notifyAdvance(row, "ຄຳຂໍເບີກເງິນບໍ່ໄດ້ຮັບການອະນຸມັດ", [moneyText(row.amount, await fxOf(row)), note], actor);
    await reply(res, row._uuid, "ປະຕິເສດຄຳຂໍແລ້ວ");
  } catch (error) {
    sendError(res, error, "Error rejecting salary advance");
  }
};

/** PUT /advance/cancel/:id { note? } — ຍົກເລີກລາຍການທີ່ອະນຸມັດແລ້ວ ແຕ່ຍັງບໍ່ໄດ້ຈ່າຍເງິນ */
export const cancelAdvance = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await SalaryAdvance.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບເງິນເບີກ" });
      return;
    }
    if (Number(row.status) !== APPROVED) {
      res.status(400).json({ message: "ຍົກເລີກໄດ້ສະເພາະລາຍການທີ່ຍັງບໍ່ໄດ້ຈ່າຍເງິນ" });
      return;
    }
    const actor = Number(actorOf(req)) || null;
    const note = text(req.body?.note);
    await row.update({ status: CANCELLED, review_note: note ?? row.review_note, updatedAt: new Date() });
    await notifyAdvance(row, "ເງິນເບີກຖືກຍົກເລີກ", [moneyText(row.amount, await fxOf(row)), note], actor);
    await reply(res, row._uuid, "ຍົກເລີກແລ້ວ");
  } catch (error) {
    sendError(res, error, "Error cancelling salary advance");
  }
};

/**
 * PUT /advance/pay/:id { account_id, pay_date? } — ຈ່າຍເງິນເບີກ: ເງິນອອກຈາກບັນຊີເງິນຄັງສະກຸນຂອງໃບເບີກ (ຍອດໃຊ້ໄດ້ຕ້ອງພໍ)
 * + ລົງບັນຊີ ໜີ້ ເງິນລ່ວງໜ້າພະນັກງານ / ມີ ເງິນສົດ-ທະນາຄານ. ໃບເງິນເດືອນຮ່າງຂອງຄົນນີ້ຂຶ້ນງວດຫັກທັນທີ
 */
export const payAdvance = async (req: Request<{ id: string }>, res: Response) => {
  const t = await SalaryAdvance.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const row = await SalaryAdvance.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) return fail(404, "ບໍ່ພົບເງິນເບີກ");
    if (Number(row.status) !== APPROVED) return fail(400, "ຈ່າຍໄດ້ສະເພາະລາຍການທີ່ອະນຸມັດແລ້ວ ແລະ ຍັງບໍ່ໄດ້ຈ່າຍ");
    const body = req.body || {};
    const payDate = entryDateOf(body.pay_date, "ວັນທີຈ່າຍ");
    if ("error" in payDate) return fail(400, payDate.error);
    const amount = n(row.amount);
    const fx = await fxOf(row);
    const hasBooks = await companyHasAccounting();
    const accountId = hasBooks ? Number(body.account_id) : null;
    if (accountId !== null && !Number.isInteger(accountId)) return fail(400, "ກະລຸນາເລືອກບັນຊີທີ່ຈ່າຍເງິນ");
    const account = accountId === null ? null : await cashAccountOf(accountId, fx, t);
    if (account && "error" in account) return fail(400, account.error);
    if (account && n(account.balance_treasury) < amount) return fail(400, "ຍອດເງິນທີ່ໃຊ້ໄດ້ຂອງບັນຊີບໍ່ພໍຈ່າຍເງິນເບີກ");

    const actor = Number(actorOf(req)) || null;
    const number = docNumber(row._uuid);
    const employee: any = await Employee.findByPk(row.employee_id, { attributes: ["emp_code", "first_name", "last_name"], transaction: t });
    const who = employee ? `${employee.emp_code} ${[employee.first_name, employee.last_name].filter(Boolean).join(" ")}` : "";
    if (account) {
      await moveBalance(account, {
        direction: MOVE_OUT, amount, source: "ADVANCE", sourceId: row._uuid, docNumber: number, date: payDate.date,
        description: `ຈ່າຍເງິນເບີກລ່ວງໜ້າ ${who}`.trim().slice(0, 255), actorId: actor,
      }, t);
    }
    await row.update({
      status: ADVANCE_ACTIVE, number, account_id: accountId, pay_date: payDate.date,
      start_period: await openPeriodFrom(row.start_period, row.currency_id ?? null, t), paidbyid: actor, paidAt: new Date(), updatedAt: new Date(),
    }, { transaction: t });
    // ລົງບັນຊີຄູ່ — ບໍ່ສຳເລັດ (ເຊັ່ນ ຍັງບໍ່ຜູກບັນຊີ, ປີປິດແລ້ວ) = ບໍ່ຈ່າຍ
    if (account) await postAdvance(row, t, actor);
    await t.commit();
    await syncEmployee(row);
    await notifyAdvance(row, "ຈ່າຍເງິນເບີກລ່ວງໜ້າໃຫ້ແລ້ວ 💵", [
      `${moneyText(amount, fx)} · ຫັກຈາກເງິນເດືອນ ${moneyText(row.monthly_deduction, fx)}/ເດືອນ ເລີ່ມ ${periodText(row.start_period)}`,
    ], actor);
    await notifyUser(row.reviewedbyid, {
      title: hasBooks ? "ບັນຊີຈ່າຍເງິນເບີກແລ້ວ ✅" : "ຈ່າຍເງິນເບີກແລ້ວ ✅", body: `${who} · ${moneyText(amount, fx)} · ${number}`.trim(), ref: `hr-advance:${row._uuid}`, actorId: actor,
    });
    await reply(res, row._uuid, "ຈ່າຍເງິນເບີກແລ້ວ");
  } catch (error) {
    await t.rollback();
    if (replyGlError(res, error)) return;
    sendError(res, error, "Error paying salary advance");
  }
};

/** PUT /advance/unpay/:id — ຍົກເລີກການຈ່າຍ (ຍັງບໍ່ທັນມີການຄືນ): ຄືນເງິນເຂົ້າບັນຊີ + ກັບລາຍການບັນຊີຄູ່ ແລ້ວກັບເປັນ "ອະນຸມັດແລ້ວ" */
export const unpayAdvance = async (req: Request<{ id: string }>, res: Response) => {
  const t = await SalaryAdvance.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const row = await SalaryAdvance.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) return fail(404, "ບໍ່ພົບເງິນເບີກ");
    if (Number(row.status) !== ADVANCE_ACTIVE) return fail(400, "ຍົກເລີກໄດ້ສະເພາະລາຍການທີ່ຈ່າຍເງິນແລ້ວ");
    if (n(row.repaid) > 0 || await SalaryAdvanceRepayment.count({ where: { advance_id: row._uuid }, transaction: t })) {
      return fail(400, "ມີການຄືນເງິນແລ້ວ (ຫຼື ລໍຖ້າບັນຊີຢືນຢັນ) — ຍົກເລີກການຄືນເງິນກ່ອນ");
    }
    const actor = Number(actorOf(req)) || null;
    const account: any = row.account_id ? await TreasuryAccount.findByPk(row.account_id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
    if (account) {
      await moveBalance(account, {
        direction: MOVE_IN, amount: n(row.amount), source: "ADVANCE_CANCEL", sourceId: row._uuid, docNumber: row.number,
        description: `ຍົກເລີກຈ່າຍເງິນເບີກ ${row.number ?? ""}`.trim(), actorId: actor,
      }, t);
    }
    await reverseSource("ADVANCE", row._uuid, t, actor);
    await row.update({ status: APPROVED, number: null, account_id: null, pay_date: null, paidbyid: null, paidAt: null, updatedAt: new Date() }, { transaction: t });
    await t.commit();
    await syncEmployee(row);
    await reply(res, row._uuid, "ຍົກເລີກການຈ່າຍເງິນເບີກແລ້ວ");
  } catch (error) {
    await t.rollback();
    if (replyGlError(res, error)) return;
    sendError(res, error, "Error cancelling salary advance payment");
  }
};

/**
 * PUT /advance/schedule/:id { monthly_deduction?, installments?, start_period? } — ປ່ຽນແຜນຫັກຄືນຂອງລາຍການທີ່ກຳລັງຫັກ
 * (ເຊັ່ນ ຂໍຜ່ອນຍາວຂຶ້ນ): ສົ່ງ installments = ແບ່ງຍອດຄ້າງເທົ່າກັນ, ສົ່ງ monthly_deduction = ກຳນົດເອງ
 */
export const updateAdvanceSchedule = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await SalaryAdvance.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບເງິນເບີກ" });
      return;
    }
    const fail = (message: string) => res.status(400).json({ message });
    if (Number(row.status) !== ADVANCE_ACTIVE) return fail("ປ່ຽນແຜນໄດ້ສະເພາະລາຍການທີ່ກຳລັງຫັກຄືນ");
    const body = req.body || {};
    const fx = await fxOf(row);
    const left = leftOf(row);
    const installments = body.installments === undefined || body.installments === "" ? null : Number(body.installments);
    if (installments !== null && (!Number.isInteger(installments) || installments < 1 || installments > MAX_INSTALLMENTS)) {
      return fail(`ຈຳນວນງວດຕ້ອງຢູ່ລະຫວ່າງ 1–${MAX_INSTALLMENTS} ເດືອນ`);
    }
    const monthly = installments !== null ? monthlyOf(left, installments, fx.decimals) : roundMoney(body.monthly_deduction ?? row.monthly_deduction, fx.decimals);
    if (monthly <= 0) return fail("ຫັກຕໍ່ເດືອນຕ້ອງຫຼາຍກວ່າ 0");
    const wanted = String(body.start_period ?? row.start_period);
    if (!PERIOD.test(wanted)) return fail("ເດືອນເລີ່ມຫັກບໍ່ຖືກຕ້ອງ");
    await row.update({
      monthly_deduction: monthly,
      installments: installments ?? Number(row.installments),
      start_period: await openPeriodFrom(wanted, row.currency_id ?? null),
      updatedAt: new Date(),
    });
    await syncEmployee(row);
    await notifyAdvance(row, "ແຜນຫັກຄືນເງິນເບີກປ່ຽນແລ້ວ", [`ຫັກ ${moneyText(monthly, fx)}/ເດືອນ · ເລີ່ມ ${periodText(row.start_period)} · ຄ້າງ ${moneyText(left, fx)}`], Number(actorOf(req)) || null, false);
    await reply(res, row._uuid, "ປ່ຽນແຜນຫັກຄືນແລ້ວ");
  } catch (error) {
    sendError(res, error, "Error updating salary advance schedule");
  }
};

/** ບວກ/ລົບຍອດທີ່ຄືນແລ້ວ ແລະ ປັບສະຖານະ (ຄົບ = ຄືນຄົບແລ້ວ, ຍັງບໍ່ຄົບ = ກຳລັງຫັກຄືນ); ຄືນ true ເມື່ອຫາກໍ່ຄືນຄົບ */
const applyRepaid = async (row: SalaryAdvance, delta: number, t: Transaction) => {
  const repaid = Math.max(0, money(n(row.repaid) + delta));
  const done = repaid >= money(row.amount);
  const settledNow = done && Number(row.status) !== SETTLED;
  await row.update({ repaid, status: done ? SETTLED : ADVANCE_ACTIVE, settledAt: done ? row.settledAt ?? new Date() : null, updatedAt: new Date() }, { transaction: t });
  return settledNow;
};

const notifySettled = async (rows: SalaryAdvance[], actor: number | null) => notify(await Promise.all(rows.map(async (row) => ({
  employee_id: Number(row.employee_id),
  type: "advance",
  title: "ຄືນເງິນເບີກລ່ວງໜ້າຄົບແລ້ວ ✅",
  body: `${row.number ?? ""} · ${moneyText(row.amount, await fxOf(row))}`.trim(),
  ref: `advance:${row._uuid}`,
  createdbyid: actor,
}))));

/** ແຈ້ງພະນັກງານວ່າໄດ້ຮັບເງິນທີ່ສົ່ງຄືນແລ້ວ (+ ຄືນຄົບ) */
const notifyRepaid = async (row: SalaryAdvance, amount: number, settled: boolean, actor: number | null) => {
  const fx = await fxOf(row);
  await notifyAdvance(row, "ໄດ້ຮັບເງິນເບີກທີ່ສົ່ງຄືນແລ້ວ ✅", [`${moneyText(amount, fx)} · ຄົງເຫຼືອ ${moneyText(leftOf(row), fx)}`], actor);
  if (settled) await notifySettled([row], actor);
};

/** ຍອດທີ່ HR ບັນທຶກວ່າຮັບຄືນ ແຕ່ບັນຊີຍັງບໍ່ຢືນຢັນ (ຍັງບໍ່ນັບໃນ repaid) */
const pendingRepaidOf = async (advanceId: number, t: Transaction) =>
  n(await SalaryAdvanceRepayment.sum("amount", { where: { advance_id: advanceId, status: REPAY_PENDING }, transaction: t }));

/**
 * POST /advance/repay/:id { amount, repay_date?, note? } — HR ບັນທຶກວ່າພະນັກງານສົ່ງເງິນເບີກຄືນ (ເງິນສົດ / ໂອນ, ເຊັ່ນ ກ່ອນລາອອກ):
 * ຍັງບໍ່ເຂົ້າບັນຊີ — ລໍຖ້າບັນຊີຢືນຢັນວ່າເງິນເຂົ້າບັນຊີໃດ (PUT /advance/repayment/confirm/:id). ບໍ່ເກີນຍອດຄ້າງ − ທີ່ລໍຖ້າຢູ່.
 * ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ = ນັບເປັນຄືນແລ້ວທັນທີ
 */
export const repayAdvance = async (req: Request<{ id: string }>, res: Response) => {
  const t = await SalaryAdvance.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const row = await SalaryAdvance.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) return fail(404, "ບໍ່ພົບເງິນເບີກ");
    if (Number(row.status) !== ADVANCE_ACTIVE) return fail(400, "ຮັບຄືນໄດ້ສະເພາະລາຍການທີ່ກຳລັງຫັກຄືນ");
    const body = req.body || {};
    const fx = await fxOf(row);
    const amount = roundMoney(body.amount, fx.decimals);
    const left = Math.max(0, money(leftOf(row) - (await pendingRepaidOf(row._uuid, t))));
    if (amount <= 0) return fail(400, "ກະລຸນາປ້ອນຈຳນວນເງິນ");
    if (amount > left) return fail(400, `ຮັບຄືນໄດ້ບໍ່ເກີນຍອດຄ້າງ ${moneyText(left, fx)} (ລວມທີ່ລໍຖ້າບັນຊີຢືນຢັນແລ້ວ)`);
    const date = entryDateOf(body.repay_date, "ວັນທີຮັບຄືນ");
    if ("error" in date) return fail(400, date.error);

    const actor = Number(actorOf(req)) || null;
    const note = text(body.note) ?? `ຮັບຄືນເງິນເບີກ ${row.number ?? ""}`.trim();
    const hasBooks = await companyHasAccounting();
    const repayment = await SalaryAdvanceRepayment.create({
      advance_id: row._uuid, employee_id: row.employee_id, kind: BY_CASH, amount, repay_date: date.date, account_id: null, note,
      status: hasBooks ? REPAY_PENDING : REPAY_CONFIRMED, createdbyid: actor,
      ...(hasBooks ? {} : { confirmedbyid: actor, confirmedAt: new Date() }),
    }, { transaction: t });
    const settled = hasBooks ? false : await applyRepaid(row, amount, t);
    await t.commit();
    if (!hasBooks) {
      await syncEmployee(row);
      await notifyRepaid(row, amount, settled, actor);
      await reply(res, row._uuid, settled ? "ຮັບຄືນຄົບແລ້ວ" : "ບັນທຶກຮັບເງິນຄືນແລ້ວ");
      return;
    }
    const employee: any = await Employee.findByPk(row.employee_id, { attributes: ["emp_code", "first_name", "last_name"] });
    await notifyAccounting({
      title: "ຮັບເງິນຄືນຈາກພະນັກງານ ລໍຖ້າບັນຊີຢືນຢັນ 💰",
      body: `${employee ? `${employee.emp_code} ${fullName(employee)} · ` : ""}${moneyText(amount, fx)} · ${row.number ?? ""}`.trim(),
      ref: `acct:repay:${repayment._uuid}`, actorId: actor,
    });
    await reply(res, row._uuid, "ບັນທຶກແລ້ວ — ລໍຖ້າບັນຊີຢືນຢັນເງິນເຂົ້າ");
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error recording salary advance repayment");
  }
};

/**
 * PUT /advance/repayment/confirm/:id { account_id, repay_date? } — ບັນຊີຢືນຢັນວ່າເງິນທີ່ພະນັກງານສົ່ງຄືນເຂົ້າບັນຊີແລ້ວ:
 * ເງິນເຂົ້າບັນຊີເງິນຄັງສະກຸນຂອງໃບເບີກ + ລົງບັນຊີ ໜີ້ ເງິນສົດ-ທະນາຄານ / ມີ ເງິນລ່ວງໜ້າພະນັກງານ + ນັບໃນຍອດຄືນ. ເກີນຍອດຄ້າງ (ເຊັ່ນ
 * ເງິນເດືອນຫັກໄປແລ້ວລະຫວ່າງລໍ) = error → ສົ່ງຄືນ HR
 */
export const confirmAdvanceRepayment = async (req: Request<{ id: string }>, res: Response) => {
  const t = await SalaryAdvance.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const repayment = await SalaryAdvanceRepayment.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!repayment || Number(repayment.status) !== REPAY_PENDING) return fail(404, "ບໍ່ພົບລາຍການທີ່ລໍຖ້າຢືນຢັນ");
    const row = await SalaryAdvance.findByPk(repayment.advance_id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row || Number(row.status) !== ADVANCE_ACTIVE) return fail(400, "ເງິນເບີກນີ້ບໍ່ໄດ້ກຳລັງຫັກຄືນແລ້ວ — ສົ່ງຄືນ HR");
    const fx = await fxOf(row);
    const amount = money(repayment.amount);
    if (amount > leftOf(row)) return fail(400, `ຍອດຄ້າງເຫຼືອ ${moneyText(leftOf(row), fx)} ໜ້ອຍກວ່າທີ່ບັນທຶກ — ສົ່ງຄືນ HR ໃຫ້ແກ້`);
    const body = req.body || {};
    const date = entryDateOf(body.repay_date ?? repayment.repay_date, "ວັນທີຮັບຄືນ");
    if ("error" in date) return fail(400, date.error);
    const accountId = (await companyHasAccounting()) ? Number(body.account_id) : null;
    if (accountId !== null && !Number.isInteger(accountId)) return fail(400, "ກະລຸນາເລືອກບັນຊີທີ່ເງິນເຂົ້າ");
    const account = accountId === null ? null : await cashAccountOf(accountId, fx, t);
    if (account && "error" in account) return fail(400, account.error);

    const actor = Number(actorOf(req)) || null;
    await repayment.update({
      account_id: accountId, repay_date: date.date, status: REPAY_CONFIRMED, confirmedbyid: actor, confirmedAt: new Date(), updatedAt: new Date(),
    }, { transaction: t });
    if (account) {
      await moveBalance(account, {
        direction: MOVE_IN, amount, source: "ADVANCE_REPAY", sourceId: repayment._uuid, docNumber: row.number, date: date.date,
        description: repayment.note ?? `ຮັບຄືນເງິນເບີກ ${row.number ?? ""}`.trim(), actorId: actor,
      }, t);
    }
    const settled = await applyRepaid(row, amount, t);
    if (account) await postAdvanceRepayment(repayment, row.number, t, actor);
    await t.commit();
    await syncEmployee(row);
    await notifyRepaid(row, amount, settled, actor);
    await notifyUser(repayment.createdbyid, {
      title: account ? "ບັນຊີຢືນຢັນຮັບເງິນຄືນແລ້ວ ✅" : "ຢືນຢັນຮັບເງິນຄືນແລ້ວ ✅",
      body: [row.number, moneyText(amount, fx), account?.acountName].filter(Boolean).join(" · "),
      ref: `hr-advance:${row._uuid}`, actorId: actor,
    });
    await reply(res, row._uuid, settled ? "ຮັບຄືນຄົບແລ້ວ" : "ຢືນຢັນຮັບເງິນແລ້ວ");
  } catch (error) {
    await t.rollback();
    if (replyGlError(res, error)) return;
    sendError(res, error, "Error confirming salary advance repayment");
  }
};

/** PUT /advance/repayment/reject/:id { note } — ບັນຊີປະຕິເສດ (ບໍ່ໄດ້ຮັບເງິນແທ້ / ຍອດບໍ່ຖືກ): ລຶບລາຍການທີ່ລໍຖ້າ + ແຈ້ງ HR */
export const rejectAdvanceRepayment = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const repayment = await SalaryAdvanceRepayment.findByPk(decodeId(req));
    if (!repayment || Number(repayment.status) !== REPAY_PENDING) {
      res.status(404).json({ message: "ບໍ່ພົບລາຍການທີ່ລໍຖ້າຢືນຢັນ" });
      return;
    }
    const note = text(req.body?.note);
    if (!note) {
      res.status(400).json({ message: "ກະລຸນາບອກເຫດຜົນ" });
      return;
    }
    const actor = Number(actorOf(req)) || null;
    const row = await SalaryAdvance.findByPk(repayment.advance_id);
    await repayment.destroy();
    await notifyUser(repayment.createdbyid, {
      title: "ບັນຊີບໍ່ຢືນຢັນການຮັບເງິນຄືນ ↩️", body: `${row?.number ?? ""} · ${moneyText(repayment.amount, await fxOf(row))} — ${note}`.trim(),
      ref: `hr-advance:${repayment.advance_id}`, actorId: actor,
    });
    if (row) await reply(res, row._uuid, "ສົ່ງຄືນ HR ແລ້ວ");
    else res.status(200).json({ message: "ສົ່ງຄືນ HR ແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error rejecting salary advance repayment");
  }
};

/** DELETE /advance/repayment/:id — ຍົກເລີກການຮັບຄືນເງິນສົດ; ສ່ວນທີ່ຫັກຈາກເງິນເດືອນ ຍົກເລີກຜ່ານ "ຍົກເລີກການຈ່າຍ" ຂອງໃບເງິນເດືອນ */
export const deleteAdvanceRepayment = async (req: Request<{ id: string }>, res: Response) => {
  const t = await SalaryAdvance.sequelize!.transaction();
  const fail = async (code: number, message: string) => {
    await t.rollback();
    res.status(code).json({ message });
  };
  try {
    const repayment = await SalaryAdvanceRepayment.findByPk(decodeId(req), { transaction: t, lock: t.LOCK.UPDATE });
    if (!repayment) return fail(404, "ບໍ່ພົບລາຍການຄືນເງິນ");
    if (Number(repayment.kind) !== BY_CASH) return fail(400, "ຫັກຈາກເງິນເດືອນ — ຍົກເລີກຜ່ານ \"ຍົກເລີກການຈ່າຍ\" ຂອງໃບເງິນເດືອນ");
    const row = await SalaryAdvance.findByPk(repayment.advance_id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) return fail(404, "ບໍ່ພົບເງິນເບີກ");
    // ຍັງລໍຖ້າບັນຊີ = ບໍ່ມີເງິນເຂົ້າ / ບໍ່ມີລົງບັນຊີ — ລຶບໄດ້ເລີຍ; ຢືນຢັນແລ້ວ = ເງິນອອກຈາກບັນຊີ → ສະເພາະບັນຊີ
    if (Number(repayment.status) === REPAY_PENDING) {
      await repayment.destroy({ transaction: t });
      await t.commit();
      await reply(res, row._uuid, "ລຶບລາຍການທີ່ລໍຖ້າແລ້ວ");
      return;
    }
    if (!(await canHandlePay(req))) return fail(403, "ເງິນເຂົ້າບັນຊີແລ້ວ — ສະເພາະຝ່າຍບັນຊີຍົກເລີກໄດ້");
    const actor = Number(actorOf(req)) || null;
    const account: any = repayment.account_id ? await TreasuryAccount.findByPk(repayment.account_id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
    if (account) {
      await moveBalance(account, {
        direction: MOVE_OUT, amount: n(repayment.amount), source: "ADVANCE_REPAY_CANCEL", sourceId: repayment._uuid, docNumber: row.number,
        description: `ຍົກເລີກຮັບຄືນເງິນເບີກ ${row.number ?? ""}`.trim(), actorId: actor,
      }, t);
    }
    await reverseSource("ADVANCE_REPAY", repayment._uuid, t, actor);
    await applyRepaid(row, -n(repayment.amount), t);
    await repayment.destroy({ transaction: t });
    await t.commit();
    await syncEmployee(row);
    await reply(res, row._uuid, "ຍົກເລີກການຮັບຄືນແລ້ວ");
  } catch (error) {
    await t.rollback();
    if (replyGlError(res, error)) return;
    sendError(res, error, "Error deleting salary advance repayment");
  }
};

// ================= ເຊື່ອມກັບໃບເງິນເດືອນ

/**
 * ຈ່າຍເງິນເດືອນ (ໃນ transaction ດຽວກັນ): ຍອດ advance_deduction ຂອງແຕ່ລະແຖວ ຕັດລາຍການເກົ່າກ່ອນ (ຕາມວັນທີຈ່າຍ).
 * ຍອດຫັກເກີນຍອດຄ້າງ (ເຊັ່ນ ຮັບຄືນເງິນສົດຫຼັງສ້າງໃບ ແລ້ວແຖວປ້ອນເອງ) = error ບໍ່ຈ່າຍ. ຄືນລາຍການທີ່ຄືນຄົບ (ແຈ້ງພະນັກງານຫຼັງ commit)
 */
export const applyPayrollRepayments = async (
  payroll: { _uuid: number; period: string; currency_id: number | null }, lines: any[], date: string, actor: number | null, t: Transaction,
) => {
  const settled: SalaryAdvance[] = [];
  for (const line of lines) {
    let left = money(line.advance_deduction);
    if (left <= 0) continue;
    // ສະເພາະເງິນເບີກສະກຸນດຽວກັບໃບເງິນເດືອນ (ໃບກີບ currency_id = null)
    const rows = await SalaryAdvance.findAll({
      where: { employee_id: line.employee_id, status: ADVANCE_ACTIVE, currency_id: payroll.currency_id ?? null },
      order: [["pay_date", "ASC"], ["_uuid", "ASC"]],
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    for (const row of rows) {
      if (left <= 0) break;
      const portion = Math.min(left, leftOf(row));
      if (portion <= 0) continue;
      await SalaryAdvanceRepayment.create({
        advance_id: row._uuid, employee_id: row.employee_id, kind: BY_PAYROLL, amount: portion, repay_date: date,
        period: payroll.period, payroll_id: payroll._uuid, createdbyid: actor,
      }, { transaction: t });
      if (await applyRepaid(row, portion, t)) settled.push(row);
      left = money(left - portion);
    }
    if (left > 0) throw new AdvanceMismatch(`${line.emp_code} ${line.employee_name}: ຍອດຫັກເງິນເບີກເກີນຍອດຄ້າງ — ກົດ "ຄິດໄລ່ໃໝ່" ກ່ອນຈ່າຍ`);
  }
  return settled;
};

export const notifyAdvancesSettled = notifySettled;

/** ຍົກເລີກການຈ່າຍເງິນເດືອນ: ຖອນການຫັກຄືນຂອງໃບນີ້ (ລາຍການທີ່ຄືນຄົບ ກັບມາກຳລັງຫັກຄືນ) */
export const reversePayrollRepayments = async (payrollId: number, t: Transaction) => {
  const repayments = await SalaryAdvanceRepayment.findAll({ where: { payroll_id: payrollId, kind: BY_PAYROLL }, transaction: t, lock: t.LOCK.UPDATE });
  for (const repayment of repayments) {
    const row = await SalaryAdvance.findByPk(repayment.advance_id, { transaction: t, lock: t.LOCK.UPDATE });
    if (row) await applyRepaid(row, -n(repayment.amount), t);
    await repayment.destroy({ transaction: t });
  }
};

/** ຍອດຫັກເງິນເບີກບໍ່ກົງກັບຍອດຄ້າງ — ບອກ HR ຕອນຈ່າຍເງິນເດືອນ (400) */
export class AdvanceMismatch extends Error {}

/** ພະນັກງານລາອອກ: ຍົກເລີກຄຳຂໍທີ່ຍັງບໍ່ໄດ້ຈ່າຍເງິນ; ຄືນຍອດຄ້າງ (ຫັກໝົດໃນເງິນເດືອນງວດສຸດທ້າຍ ຫຼື ຮັບຄືນເງິນສົດ) */
export const closeAdvancesOfResigned = async (employeeId: number) => {
  await SalaryAdvance.update(
    { status: CANCELLED, review_note: "ພະນັກງານລາອອກ", updatedAt: new Date() } as any,
    { where: { employee_id: employeeId, status: { [Op.in]: [PENDING, APPROVED] } } },
  );
};

/** ຍອດເບີກຄ້າງຂອງຄົນ (ຈ່າຍເງິນແລ້ວ ຍັງຄືນບໍ່ຄົບ) */
export const advanceBalanceOf = async (employeeId: number) => (await advanceBalances([employeeId]))(employeeId);

/** ຍອດເບີກທີ່ຍັງຄ້າງ ຂອງຫຼາຍຄົນໃນ query ດຽວ — ຄືນຟັງຊັນ ພະນັກງານ → ຍອດ */
export const advanceBalances = async (employeeIds: number[]) => {
  const ids = [...new Set(employeeIds.map(Number).filter(Boolean))];
  const rows = ids.length
    ? await SalaryAdvance.findAll({ where: { employee_id: ids, status: ADVANCE_ACTIVE }, attributes: ["employee_id", "amount", "repaid"], raw: true })
    : [];
  const owed = new Map<number, number>();
  for (const r of rows) owed.set(Number(r.employee_id), (owed.get(Number(r.employee_id)) ?? 0) + leftOf(r));
  return (employeeId: number) => owed.get(Number(employeeId)) ?? 0;
};

/** ຄຳຂໍທີ່ລໍຖ້າ / ລາຍການທີ່ອະນຸມັດລໍຖ້າຈ່າຍ — ໜ້າ desktop ຂອງ HR */
export const advancePendingCounts = async () => {
  const [pending, approved] = await Promise.all([
    SalaryAdvance.count({ where: { status: PENDING } }),
    SalaryAdvance.count({ where: { status: APPROVED } }),
  ]);
  return { pending, approved };
};
