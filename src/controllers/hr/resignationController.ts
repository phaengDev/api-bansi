import { Request, Response } from "express";
import fs from "fs";
import path from "path";
import moment from "moment";
import { Op } from "sequelize";
import Resignation, {
  RESIGN_APPROVED, RESIGN_CANCELLED, RESIGN_DONE, RESIGN_FROM_APP, RESIGN_FROM_HR, RESIGN_PENDING, RESIGN_REJECTED,
} from "../../models/resignation";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import LeaveType from "../../models/leaveType";
import PayrollSetting from "../../models/payrollSetting";
import Users from "../../models/userModel";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { canSeeSalary } from "../../middleware/salaryAccess";
import { DOCUMENT_DIR, originalNameOf, profileUrl, removeQuietly } from "./hrHelpers";
import { notify } from "./notificationController";
import { fullName, notifyApprovers } from "./approvers";
import { higherAccountError } from "../userScope";
import { syncDraftPayrolls } from "./payrollController";
import { lockedPeriodOn, payrollPeriodResolver } from "./payCycle";
import { RESIGNED, WORKING, todayLao } from "./workCalendar";
import { forEachCompany } from "../../utils/tenantSchema";
import { DEFAULT_SEVERANCE_RATES, DEFAULT_TAX_BRACKETS, employeePayFx, findPayrollSetting, loadPayrollSettings } from "./payrollRules";
import { currencyFx, fxJson, moneyText, roundMoney } from "./payCurrency";
import { advanceBalanceOf } from "./advanceController";
import { selfEmployee } from "./attendanceController";
import { approverUser } from "./movementController";
import { closeAccountIfResigned } from "./employeeController";
import { RESIGN_KINDS, RESIGN_KIND_NAMES, RESIGN_KIND_SHORT, leaveLeftAtExit, monthsWorked, severanceOf } from "./resignationRules";
import { heldCountsOf } from "./assetRules";

/**
 * ການລາອອກ / ເລີກຈ້າງ — ພະນັກງານຂໍຜ່ານ app (ມື້ສຸດທ້າຍ + ເຫດຜົນ) ຫຼື HR ບັນທຶກ (ທຸກເຫດຜົນ ລວມທັງບໍລິສັດເລີກຈ້າງ) →
 * ຜູ້ມີສິດ approve_movement ອະນຸມັດ (ເວັບ ຫຼື app) → end_date ຂອງພະນັກງານ = ມື້ສຸດທ້າຍ; ມື້ຖັດຈາກມື້ສຸດທ້າຍ ລະບົບຕັ້ງ
 * work_status = ລາອອກ ເອງ (ປິດບັນຊີຜູ້ໃຊ້, ຍົກເລີກຄຳຮ້ອງທີ່ຄ້າງ — closeAccountIfResigned). ເງິນຊົດເຊີຍ (% ຕາມເຫດຜົນ × ເດືອນທີ່ເຮັດວຽກ)
 * ແລະ ມື້ລາພັກທີ່ເຫຼືອ (ບໍລິສັດເລືອກຈ່າຍຄືນ) ເຂົ້າໃບເງິນເດືອນຂອງຮອບທີ່ມື້ສຸດທ້າຍຢູ່ — ຈ່າຍ / ລົງບັນຊີພ້ອມເງິນເດືອນ.
 * ແຕ່ລະຄົນມີການລາອອກທີ່ຍັງບໍ່ຈົບໄດ້ເທື່ອລະອັນ. ມື້ສຸດທ້າຍຕ້ອງບໍ່ຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ / ຈ່າຍແລ້ວ
 */

const OPEN = [RESIGN_PENDING, RESIGN_APPROVED];
const STATE_NAMES: Record<number, string> = {
  [RESIGN_PENDING]: "ລໍຖ້າອະນຸມັດ",
  [RESIGN_APPROVED]: "ອະນຸມັດແລ້ວ — ລໍມື້ສຸດທ້າຍ",
  [RESIGN_REJECTED]: "ບໍ່ອະນຸມັດ",
  [RESIGN_CANCELLED]: "ຍົກເລີກ",
  [RESIGN_DONE]: "ອອກແລ້ວ",
};

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
const day = (date: unknown) => moment(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const uploadedFile = (req: Request) => (req as any).files?.[0] ?? (req as any).file;
const discardFile = (req: Request) => {
  const file = uploadedFile(req);
  if (file) removeQuietly(path.join(DOCUMENT_DIR, file.filename));
};
const flagOf = (value: unknown) => Number(value) === 1 || value === true || value === "true";

export const resignTitle = (row: { kind: unknown; last_day: unknown }) =>
  `${RESIGN_KIND_SHORT[Number(row.kind)] ?? "ອອກວຽກ"} · ມື້ສຸດທ້າຍ ${day(row.last_day)}`;

const employeeInclude = {
  model: Employee,
  as: "employee",
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status", "start_date", "end_date", "currency_id"],
  include: [
    { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
  ],
};

/** ຊື່ຜູ້ບັນທຶກ / ຜູ້ອະນຸມັດ (ຊື່ພະນັກງານທີ່ຜູກ ຫຼື ຊື່ບັນຊີ) */
const userNames = async (rows: Resignation[]) => {
  const ids = [...new Set(rows.flatMap((r) => [r.createdbyid, r.reviewedbyid]).filter(Boolean).map(Number))];
  const users = ids.length
    ? await Users.findAll({ where: { user_uuid: ids }, attributes: ["user_uuid", "user_name"], include: [{ model: Employee, as: "employee", attributes: ["first_name", "last_name"] }] })
    : [];
  return new Map(users.map((u: any) => [Number(u.user_uuid), fullName(u.employee) || String(u.user_name)]));
};

/** ແຖວ → ຮູບແບບສົ່ງອອກ (ເງິນເຊື່ອງ ເມື່ອບໍ່ມີສິດເງິນເດືອນ); periodOf = ເດືອນເງິນເດືອນຂອງມື້ສຸດທ້າຍ */
const presentAll = async (rows: Resignation[], showSalary: boolean) => {
  const [names, periodOf] = await Promise.all([userNames(rows), payrollPeriodResolver()]);
  const fxs = new Map<number, Awaited<ReturnType<typeof currencyFx>>>();
  for (const id of new Set(rows.map((r) => Number(r.currency_id) || 0))) fxs.set(id, await currencyFx(id || null));
  return rows.map((row) => {
    const r: any = row.get({ plain: true });
    const fx = fxs.get(Number(r.currency_id) || 0)!;
    const { file_name: _file, ...rest } = r;
    const money = (value: unknown) => (showSalary ? Number(value) || 0 : null);
    return {
      ...rest,
      kind_name: RESIGN_KIND_NAMES[Number(r.kind)] ?? "",
      status_name: STATE_NAMES[Number(r.status)] ?? "",
      severance_months: Number(r.severance_months) || 0,
      severance_rate: Number(r.severance_rate) || 0,
      severance_base: money(r.severance_base),
      severance_amount: money(r.severance_amount),
      leave_days: Number(r.leave_days) || 0,
      currency: fxJson(fx),
      pay_period: periodOf(String(r.last_day)),
      has_file: !!r.file_name,
      created_by: names.get(Number(r.createdbyid)) ?? null,
      reviewed_by: names.get(Number(r.reviewedbyid)) ?? null,
      employee: r.employee && { ...r.employee, profile_url: profileUrl(r.employee.profile) },
    };
  });
};

/** ສະຫຼຸບເປັນແຖວຂໍ້ຄວາມ (ແຈ້ງເຕືອນ / app ອະນຸມັດ) */
export const resignLines = async (row: Resignation) => {
  const fx = await currencyFx(Number(row.currency_id) || null);
  const lines = [RESIGN_KIND_NAMES[Number(row.kind)] ?? ""];
  if (Number(row.severance_months) > 0) lines.push(`ເຮັດວຽກ ${Number(row.severance_months)} ເດືອນ`);
  if (Number(row.severance_amount) > 0) lines.push(`ເງິນຊົດເຊີຍ ${moneyText(row.severance_amount, fx)}`);
  if (Number(row.leave_manual) === 1 && Number(row.leave_days) > 0) lines.push(`ຈ່າຍຄືນມື້ລາ ${Number(row.leave_days)} ມື້`);
  return lines.filter(Boolean);
};

// ================= ການຄິດ

type Settlement = {
  months: number;
  base: number;
  rate: number;
  /** ເງິນຊົດເຊີຍຕາມສູດ */
  formula: number;
  leave: { days: number; entitled: number; used: number; pending: number; full: number | null } | null;
  leave_payout: boolean;
  leave_type: { _uuid: number; name: string } | null;
  fx: Awaited<ReturnType<typeof employeePayFx>>;
};

/** ເງິນຊົດເຊີຍຕາມສູດ + ມື້ລາທີ່ເຫຼືອ ຂອງຄົນນີ້ ຖ້າອອກມື້ lastDay ດ້ວຍເຫດຜົນ kind */
const settlementOf = async (employee: Employee, kind: number, lastDay: string): Promise<Settlement> => {
  const [settings, fx] = await Promise.all([loadPayrollSettings(), employeePayFx(employee)]);
  const months = monthsWorked(employee.start_date, lastDay);
  const base = roundMoney(employee.basic_salary, fx.decimals);
  const rate = settings.severance_rates[kind] ?? 0;
  const typeId = settings.leave_payout_type_id;
  const [left, type] = await Promise.all([
    typeId ? leaveLeftAtExit([{ employeeId: employee._uuid, lastDay, startDate: employee.start_date }], typeId) : null,
    typeId ? LeaveType.findByPk(typeId, { attributes: ["_uuid", "name"] }) : null,
  ]);
  return {
    months, base, rate, formula: severanceOf(base, rate, months, fx.decimals),
    leave: left?.get(employee._uuid) ?? null,
    leave_payout: settings.leave_payout && !!typeId,
    leave_type: type ? { _uuid: type._uuid, name: String(type.name) } : null,
    fx,
  };
};

/** ມື້ສຸດທ້າຍຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ / ຈ່າຍແລ້ວ — ຂໍ້ຄວາມ ຫຼື null */
const lockedProblem = async (lastDay: string) => {
  const period = await lockedPeriodOn(lastDay);
  return period
    ? `ເງິນເດືອນງວດ ${moment(`${period}-01`).format("MM/YYYY")} ສົ່ງ / ຈ່າຍແລ້ວ — ເງິນຊົດເຊີຍເຂົ້າໃບນັ້ນບໍ່ໄດ້ (ດຶງໃບຄືນກ່ອນ ຫຼື ເລືອກມື້ສຸດທ້າຍຫຼັງຮອບນັ້ນ)`
    : null;
};

const openOf = (employeeId: number, exceptId?: number) =>
  Resignation.findOne({ where: { employee_id: employeeId, status: { [Op.in]: OPEN }, ...(exceptId ? { _uuid: { [Op.ne]: exceptId } } : {}) } });

type Parsed = { values: Record<string, unknown>; employee: Employee } | { error: string; code?: number };

/**
 * ກວດ body (HR): employee_id, kind, last_day, notice_date?, reason?, severance_manual + severance_amount (HR ແກ້ເງິນ),
 * leave_manual + leave_days (HR ແກ້ມື້ລາທີ່ຈ່າຍຄືນ) — ບໍ່ສົ່ງ = ຄືເກົ່າ (ແກ້ໄຂ)
 */
const parseInput = async (req: Request, existing: Resignation | null): Promise<Parsed> => {
  const body = req.body || {};
  const employeeId = existing ? Number(existing.employee_id) : Number(body.employee_id);
  const employee = Number.isInteger(employeeId) && employeeId > 0 ? await Employee.findByPk(employeeId) : null;
  if (!employee) return { error: "ກະລຸນາເລືອກພະນັກງານ" };
  if (Number(employee.work_status) !== WORKING) return { error: "ພະນັກງານນີ້ລາອອກແລ້ວ" };
  const kind = Number(body.kind ?? existing?.kind);
  if (!RESIGN_KINDS.includes(kind)) return { error: "ກະລຸນາເລືອກເຫດຜົນການອອກ" };
  const lastDay = toDateOnly(body.last_day ?? existing?.last_day);
  if (!lastDay) return { error: "ກະລຸນາເລືອກມື້ເຮັດວຽກມື້ສຸດທ້າຍ" };
  if (employee.start_date && lastDay < String(employee.start_date)) return { error: `ມື້ສຸດທ້າຍຕ້ອງບໍ່ກ່ອນວັນເຂົ້າວຽກ (${day(employee.start_date)})` };
  const notice = body.notice_date !== undefined ? toDateOnly(body.notice_date) : existing?.notice_date ?? null;
  if (body.notice_date && !notice) return { error: "ວັນທີແຈ້ງບໍ່ຖືກຕ້ອງ" };
  const open = await openOf(employee._uuid, existing?._uuid);
  if (open) return { error: `${fullName(employee)} ມີການລາອອກທີ່ຍັງບໍ່ຈົບ (ມື້ສຸດທ້າຍ ${day(open.last_day)}) — ແກ້ ຫຼື ຍົກເລີກອັນນັ້ນ` };
  const locked = await lockedProblem(lastDay);
  if (locked) return { error: locked };

  const settle = await settlementOf(employee, kind, lastDay);
  const show = await canSeeSalary(req);
  // ເງິນຊົດເຊີຍ: HR ແກ້ເອງ (ຕ້ອງມີສິດເງິນເດືອນ) ຫຼື ຕາມສູດ
  const severanceManual = body.severance_manual !== undefined ? flagOf(body.severance_manual) : Number(existing?.severance_manual) === 1;
  let severance = settle.formula;
  if (severanceManual) {
    if (!show) return { error: "ທ່ານບໍ່ມີສິດແກ້ເງິນຊົດເຊີຍ (ຕ້ອງມີສິດເງິນເດືອນ)", code: 403 };
    const raw = body.severance_amount !== undefined ? body.severance_amount : existing?.severance_amount;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return { error: "ເງິນຊົດເຊີຍຕ້ອງບໍ່ຕິດລົບ" };
    severance = roundMoney(n, settle.fx.decimals);
  }
  const leaveManual = body.leave_manual !== undefined ? flagOf(body.leave_manual) : Number(existing?.leave_manual) === 1;
  let leaveDays = settle.leave?.days ?? 0;
  if (leaveManual) {
    const raw = body.leave_days !== undefined ? body.leave_days : existing?.leave_days;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 366) return { error: "ມື້ລາທີ່ຈ່າຍຄືນບໍ່ຖືກຕ້ອງ (0–366)" };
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
const refreshSettlement = async (row: Resignation, employee: Employee) => {
  const settle = await settlementOf(employee, Number(row.kind), String(row.last_day));
  const patch: Record<string, unknown> = {
    severance_months: settle.months, severance_base: settle.base, severance_rate: settle.rate, currency_id: settle.fx.currency_id,
  };
  if (Number(row.severance_manual) !== 1) patch.severance_amount = settle.formula;
  if (Number(row.leave_manual) !== 1) patch.leave_days = settle.leave?.days ?? 0;
  await row.update(patch);
};

// ================= HR (ເວັບ)

/** GET /resignation/fetch?status=&employee_id= — ລາຍການ (ມື້ສຸດທ້າຍໃໝ່ສຸດກ່ອນ) + ສິດອະນຸມັດ + ຈຳນວນທີ່ລໍຖ້າ */
export const getResignations = async (req: Request, res: Response) => {
  try {
    const status = Number(req.query.status) || null;
    const employeeId = Number(req.query.employee_id) || null;
    const [rows, approver, pending, show] = await Promise.all([
      Resignation.findAll({
        where: { ...(status ? { status } : {}), ...(employeeId ? { employee_id: employeeId } : {}) },
        include: [employeeInclude],
        order: [["last_day", "DESC"], ["_uuid", "DESC"]],
        limit: 500,
      }),
      approverUser(req),
      Resignation.count({ where: { status: RESIGN_PENDING } }),
      canSeeSalary(req),
    ]);
    // ຊັບສິນທີ່ຍັງບໍ່ສົ່ງຄືນ (ເຕືອນກ່ອນມື້ສຸດທ້າຍ) — ສະເພາະການລາອອກທີ່ຍັງບໍ່ຈົບ ແລະ ທີ່ອອກແລ້ວ
    const held = await heldCountsOf(rows.filter((r) => ![RESIGN_REJECTED, RESIGN_CANCELLED].includes(Number(r.status))).map((r) => Number(r.employee_id)));
    const data = (await presentAll(rows, show)).map((item: any, index) => ({ ...item, assets_held: held.get(Number(rows[index].employee_id)) ?? 0 }));
    res.status(200).json({
      data,
      can_approve: !!approver,
      my_employee_id: approver?.employee_id ?? null,
      pending,
      can_see_salary: show,
    });
  } catch (error) {
    sendError(res, error, "Error getting resignations");
  }
};

/**
 * GET /resignation/preview?employee_id=&kind=&last_day=&id= — ການຄິດກ່ອນບັນທຶກ: ເດືອນທີ່ເຮັດວຽກ, ເງິນເດືອນ, %, ເງິນຊົດເຊີຍຕາມສູດ,
 * ມື້ລາທີ່ເຫຼືອ, ເງິນເບີກຄ້າງ (ຫັກໝົດໃນເງິນເດືອນງວດສຸດທ້າຍ), ເດືອນເງິນເດືອນທີ່ເຂົ້າ, ບັນຫາ (ລາອອກທີ່ຍັງບໍ່ຈົບ / ຮອບຈ່າຍແລ້ວ)
 */
export const previewResignation = async (req: Request, res: Response) => {
  try {
    const employee = await Employee.findByPk(Number(req.query.employee_id) || 0);
    if (!employee) {
      res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
      return;
    }
    const kind = RESIGN_KINDS.includes(Number(req.query.kind)) ? Number(req.query.kind) : 1;
    const lastDay = toDateOnly(req.query.last_day) ?? todayLao();
    const exceptId = Number(req.query.id) || undefined;
    const [settle, advance, open, locked, periodOf, show] = await Promise.all([
      settlementOf(employee, kind, lastDay),
      advanceBalanceOf(employee._uuid),
      openOf(employee._uuid, exceptId),
      lockedProblem(lastDay),
      payrollPeriodResolver(),
      canSeeSalary(req),
    ]);
    const money = (value: number) => (show ? value : null);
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
        currency: fxJson(settle.fx),
        pay_period: periodOf(lastDay),
        open: open && { _uuid: open._uuid, kind: open.kind, last_day: open.last_day, status: open.status },
        problem: locked,
      },
    });
  } catch (error) {
    sendError(res, error, "Error previewing resignation");
  }
};

/** POST /resignation/create (multipart, ໄຟລ໌ "file" ບໍ່ບັງຄັບ) — HR ບັນທຶກ → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
export const createResignation = async (req: Request, res: Response) => {
  try {
    const input = await parseInput(req, null);
    if ("error" in input) {
      discardFile(req);
      res.status(input.code ?? 400).json({ message: input.error });
      return;
    }
    const file = uploadedFile(req);
    const row = await Resignation.create({
      ...input.values,
      notice_date: input.values.notice_date ?? todayLao(),
      source: RESIGN_FROM_HR,
      status: RESIGN_PENDING,
      createdbyid: Number(actorOf(req)) || null,
      ...(file ? { file_name: file.filename, original_name: originalNameOf(file) } : {}),
    });
    await notifyApprovers("resign", input.employee._uuid, row._uuid, `🚪 ${resignTitle(row)}`,
      `${fullName(input.employee)}\n${(await resignLines(row)).join("\n")}`);
    res.status(200).json({ message: "Successfully created resignation", data: row._uuid });
  } catch (error) {
    discardFile(req);
    sendError(res, error, "Error creating resignation");
  }
};

/**
 * PUT /resignation/:id (multipart) — ແກ້ໄຂທີ່ຍັງບໍ່ຈົບ: ລໍຖ້າອະນຸມັດ = ຜູ້ມີສິດບັນທຶກ; ອະນຸມັດແລ້ວ (ລໍມື້ສຸດທ້າຍ) = ສະເພາະຜູ້ມີສິດອະນຸມັດ
 * (ມື້ສຸດທ້າຍໃໝ່ → end_date ຂອງພະນັກງານ + ໃບເງິນເດືອນຮ່າງ); remove_file=1 = ລຶບໄຟລ໌
 */
export const updateResignation = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await Resignation.findByPk(decodeId(req));
    if (!row || !OPEN.includes(Number(row.status))) {
      discardFile(req);
      res.status(400).json({ message: row ? "ແກ້ໄຂໄດ້ສະເພາະການລາອອກທີ່ຍັງບໍ່ຈົບ" : "ບໍ່ພົບການລາອອກ" });
      return;
    }
    const approved = Number(row.status) === RESIGN_APPROVED;
    if (approved && !(await approverUser(req))) {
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
      ...(file ? { file_name: file.filename, original_name: originalNameOf(file) } : dropFile ? { file_name: null, original_name: null } : {}),
      updatedAt: new Date(),
    });
    if (dropFile && oldFile) removeQuietly(path.join(DOCUMENT_DIR, oldFile));
    if (approved) {
      if (String(row.last_day) !== oldLastDay) await input.employee.update({ end_date: row.last_day, updatedAt: new Date() });
      if (String(row.last_day) < todayLao()) await finishResignation(row);
      await syncDraftPayrolls([Number(row.employee_id)]);
    }
    res.status(200).json({ message: "Successfully updated resignation" });
  } catch (error) {
    discardFile(req);
    sendError(res, error, "Error updating resignation");
  }
};

/** ອອກແລ້ວ: ພະນັກງານ = ລາອອກ (end_date = ມື້ສຸດທ້າຍ), ປິດບັນຊີ / ຍົກເລີກຄຳຮ້ອງທີ່ຄ້າງ */
const finishResignation = async (row: Resignation) => {
  const employee = await Employee.findByPk(row.employee_id);
  if (employee) {
    await employee.update({ work_status: RESIGNED, end_date: row.last_day, updatedAt: new Date() });
    await closeAccountIfResigned(employee._uuid, RESIGNED);
  }
  await row.update({ status: RESIGN_DONE, doneAt: new Date() });
};

/** ການລາອອກທີ່ອະນຸມັດແລ້ວ ແລະ ຜ່ານມື້ສຸດທ້າຍແລ້ວ → ອອກ (ຂອງບໍລິສັດປັດຈຸບັນ) */
export const finishDueResignations = async () => {
  const due = await Resignation.findAll({
    where: { status: RESIGN_APPROVED, last_day: { [Op.lt]: todayLao() } },
    order: [["last_day", "ASC"], ["_uuid", "ASC"]],
  });
  for (const row of due) await finishResignation(row);
  if (due.length) await syncDraftPayrolls([...new Set(due.map((r) => Number(r.employee_id)))]);
  return due.length;
};

/** ກວດທຸກຊົ່ວໂມງ (ແລະ ຕອນເປີດ server) — ຜ່ານມື້ສຸດທ້າຍແລ້ວ ສະຖານະເປັນລາອອກເອງ */
export const scheduleResignationFinish = () => {
  const run = () => forEachCompany(async () => {
    const done = await finishDueResignations();
    if (done) console.log(`🚪 ພະນັກງານອອກວຽກ ${done} ຄົນ`);
  }, "resignation finish").catch((error) => console.error("❌ resignation finish:", error));
  run();
  setInterval(run, 60 * 60 * 1000);
};

/**
 * PUT /resignation/approve/:id { note? } — ສະເພາະຜູ້ມີສິດ approve_movement (ບໍ່ແມ່ນຂອງຕົນເອງ): end_date = ມື້ສຸດທ້າຍ;
 * ມື້ສຸດທ້າຍຜ່ານມາແລ້ວ = ອອກທັນທີ. ແຈ້ງພະນັກງານ
 */
export const approveResignation = async (req: Request<{ id: string }>, res: Response) => decide(req, res, true);
/** PUT /resignation/reject/:id { note? } */
export const rejectResignation = async (req: Request<{ id: string }>, res: Response) => decide(req, res, false);

const decide = async (req: Request<{ id: string }>, res: Response, approve: boolean) => {
  try {
    const approver = await approverUser(req);
    if (!approver) {
      res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດການລາອອກ" });
      return;
    }
    const row = await Resignation.findByPk(decodeId(req));
    if (!row || Number(row.status) !== RESIGN_PENDING) {
      res.status(400).json({ message: row ? "ການລາອອກນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບການລາອອກ" });
      return;
    }
    if (approver.employee_id && Number(approver.employee_id) === Number(row.employee_id)) {
      res.status(403).json({ message: "ອະນຸມັດການລາອອກຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ" });
      return;
    }
    const employee = await Employee.findByPk(row.employee_id);
    if (approve) {
      if (!employee || Number(employee.work_status) !== WORKING) {
        res.status(400).json({ message: "ພະນັກງານນີ້ລາອອກແລ້ວ" });
        return;
      }
      // ອອກ = ປິດບັນຊີຜູ້ໃຊ້ນຳ — ຫົວໜ້າສາຂາປິດບັນຊີທີ່ໃຫຍ່ກວ່າຕົນບໍ່ໄດ້
      const higher = await higherAccountError(approver, employee._uuid);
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
      status: approve ? RESIGN_APPROVED : RESIGN_REJECTED,
      reviewedbyid: Number(approver.user_uuid), reviewedAt: new Date(), review_note: note, updatedAt: new Date(),
    });
    if (approve && employee) {
      await employee.update({ end_date: row.last_day, updatedAt: new Date() });
      if (String(row.last_day) < todayLao()) await finishResignation(row);
      await syncDraftPayrolls([Number(row.employee_id)]);
    }
    await notify([{
      employee_id: Number(row.employee_id),
      type: "resign",
      title: approve ? `${resignTitle(row)} ✅` : `${RESIGN_KIND_SHORT[Number(row.kind)] ?? "ການລາອອກ"} ບໍ່ໄດ້ຮັບການອະນຸມັດ`,
      body: [approve ? `ມື້ເຮັດວຽກມື້ສຸດທ້າຍ ${day(row.last_day)}` : "", note ? `ໝາຍເຫດ: ${note}` : ""].filter(Boolean).join("\n").slice(0, 500),
      ref: `resign:${row._uuid}`,
      createdbyid: Number(approver.user_uuid),
      push: true,
    }]);
    res.status(200).json({ message: approve ? "Successfully approved resignation" : "Successfully rejected resignation" });
  } catch (error) {
    sendError(res, error, "Error deciding resignation");
  }
};

/** ຍົກເລີກ (ທີ່ຍັງບໍ່ຈົບ) — ອະນຸມັດແລ້ວ: ລ້າງ end_date ຂອງພະນັກງານ (ຍັງເຮັດວຽກ) + ໃບເງິນເດືອນຮ່າງ */
const cancelRow = async (row: Resignation, note: string | null) => {
  const wasApproved = Number(row.status) === RESIGN_APPROVED;
  await row.update({ status: RESIGN_CANCELLED, review_note: note ?? row.review_note, updatedAt: new Date() });
  if (wasApproved) {
    const employee = await Employee.findByPk(row.employee_id);
    if (employee && Number(employee.work_status) === WORKING && String(employee.end_date ?? "") === String(row.last_day)) {
      await employee.update({ end_date: null, updatedAt: new Date() });
    }
    await syncDraftPayrolls([Number(row.employee_id)]);
  }
};

/** PUT /resignation/cancel/:id { note? } — HR ຍົກເລີກ; ອະນຸມັດແລ້ວ = ສະເພາະຜູ້ມີສິດອະນຸມັດ */
export const cancelResignation = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await Resignation.findByPk(decodeId(req));
    if (!row || !OPEN.includes(Number(row.status))) {
      res.status(400).json({ message: row ? "ຍົກເລີກໄດ້ສະເພາະທີ່ຍັງບໍ່ຈົບ" : "ບໍ່ພົບການລາອອກ" });
      return;
    }
    if (Number(row.status) === RESIGN_APPROVED && !(await approverUser(req))) {
      res.status(403).json({ message: "ອະນຸມັດແລ້ວ — ຍົກເລີກໄດ້ສະເພາະຜູ້ມີສິດອະນຸມັດ" });
      return;
    }
    await cancelRow(row, text(req.body?.note, 255));
    res.status(200).json({ message: "ຖອນຄຳຂໍລາອອກແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error cancelling resignation");
  }
};

/** GET /resignation/file/:id — ໃບລາອອກ / ໜັງສືເລີກຈ້າງ */
export const downloadResignationFile = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await Resignation.findByPk(decodeId(req));
    const filePath = row?.file_name && path.join(DOCUMENT_DIR, path.basename(row.file_name));
    if (!row || !filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
      return;
    }
    res.download(filePath, row.original_name ?? row.file_name!);
  } catch (error) {
    sendError(res, error, "Error downloading resignation file");
  }
};

/** ຈຳນວນທີ່ລໍຖ້າອະນຸມັດ (ໄອຄອນ desktop / HR pending) */
export const pendingResignations = () => Resignation.count({ where: { status: RESIGN_PENDING } });

// ================= ຕັ້ງຄ່າ

const settingOf = async () => {
  const settings = await loadPayrollSettings();
  return {
    severance_rates: settings.severance_rates,
    default_rates: DEFAULT_SEVERANCE_RATES,
    severance_untaxed: settings.severance_untaxed,
    severance_no_sso: settings.severance_no_sso,
    leave_payout: settings.leave_payout,
    leave_payout_type_id: settings.leave_payout_type_id,
    kinds: RESIGN_KINDS.map((kind) => ({ kind, name: RESIGN_KIND_NAMES[kind] })),
  };
};

/** GET /resignation/setting — % ເງິນຊົດເຊີຍຕາມເຫດຜົນ, ອາກອນ / ປກສ ຂອງເງິນຊົດເຊີຍ, ຈ່າຍຄືນມື້ລາພັກ */
export const getResignationSetting = async (_req: Request, res: Response) => {
  try {
    res.status(200).json({ data: await settingOf() });
  } catch (error) {
    sendError(res, error, "Error getting resignation setting");
  }
};

/**
 * PUT /resignation/setting { severance_rates: { "<kind>": % }, severance_untaxed, severance_no_sso, leave_payout, leave_payout_type_id }
 * — ບໍ່ສົ່ງ = ຄືເກົ່າ. ເກັບໃນແຖວຕັ້ງຄ່າເງິນເດືອນ (ຍັງບໍ່ມີແຖວ = ສ້າງດ້ວຍຄ່າເລີ່ມຕົ້ນ). ການລາອອກທີ່ຍັງລໍຖ້າ ຄິດຄືນຕອນອະນຸມັດ
 */
export const saveResignationSetting = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const fail = (message: string) => res.status(400).json({ message });
    const row = await findPayrollSetting();
    const values: Record<string, unknown> = {};
    if (body.severance_rates !== undefined) {
      const raw = body.severance_rates;
      if (!raw || typeof raw !== "object") return fail("ອັດຕາເງິນຊົດເຊີຍບໍ່ຖືກຕ້ອງ");
      const rates: Record<number, number> = {};
      for (const kind of RESIGN_KINDS) {
        if (raw[kind] === undefined || raw[kind] === null || raw[kind] === "") continue;
        const n = Number(raw[kind]);
        if (!Number.isFinite(n) || n < 0 || n > 100) return fail(`${RESIGN_KIND_NAMES[kind]}: ອັດຕາຕ້ອງຢູ່ລະຫວ່າງ 0–100%`);
        rates[kind] = Math.round(n * 100) / 100;
      }
      values.severance_rates = JSON.stringify(rates);
    }
    if (body.severance_untaxed !== undefined) values.severance_untaxed = flagOf(body.severance_untaxed) ? 1 : 0;
    if (body.severance_no_sso !== undefined) values.severance_no_sso = flagOf(body.severance_no_sso) ? 1 : 0;
    if (body.leave_payout !== undefined) values.leave_payout = flagOf(body.leave_payout) ? 1 : 0;
    if (body.leave_payout_type_id !== undefined) {
      const typeId = Number(body.leave_payout_type_id) || null;
      if (typeId && !(await LeaveType.count({ where: { _uuid: typeId, status: 1 } }))) return fail("ບໍ່ພົບປະເພດການລາ");
      values.leave_payout_type_id = typeId;
    }
    const payout = values.leave_payout !== undefined ? values.leave_payout === 1 : Number(row?.leave_payout) === 1;
    const typeId = values.leave_payout_type_id !== undefined ? values.leave_payout_type_id : row?.leave_payout_type_id;
    if (payout && !typeId) return fail("ຈ່າຍຄືນມື້ລາພັກ: ກະລຸນາເລືອກປະເພດການລາ (ລາພັກປະຈຳປີ)");
    values.updatedbyid = Number(actorOf(req)) || null;
    if (row) await row.update({ ...values, updatedAt: new Date() });
    // ຍັງບໍ່ມີແຖວ: ຄ່າອື່ນໃຊ້ຄ່າເລີ່ມຕົ້ນຂອງຕາຕະລາງ (= DEFAULT_SETTINGS), ຂັ້ນອາກອນບໍ່ມີຄ່າເລີ່ມຕົ້ນໃນຕາຕະລາງ
    else await PayrollSetting.create({ tax_brackets: JSON.stringify(DEFAULT_TAX_BRACKETS), ...values });
    await syncDraftPayrolls();
    res.status(200).json({ message: "Successfully saved resignation setting", data: await settingOf() });
  } catch (error) {
    sendError(res, error, "Error saving resignation setting");
  }
};

// ================= ພະນັກງານ (app)

/** ການລາອອກຂອງຂ້ອຍ (ບໍ່ມີເງິນ — app ສະແດງສະຖານະ) */
const presentMine = (row: Resignation) => {
  const r: any = row.get({ plain: true });
  return {
    _uuid: r._uuid,
    kind: Number(r.kind),
    kind_name: RESIGN_KIND_NAMES[Number(r.kind)] ?? "",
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
export const getMyResignations = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const rows = await Resignation.findAll({ where: { employee_id: self.employee._uuid }, order: [["createdAt", "DESC"], ["_uuid", "DESC"]], limit: 20 });
    const open = rows.find((r) => OPEN.includes(Number(r.status)));
    res.status(200).json({ data: rows.map(presentMine), open: open ? presentMine(open) : null, today: todayLao() });
  } catch (error) {
    sendError(res, error, "Error getting my resignations");
  }
};

/** POST /resignation/me { last_day, reason } — ຂໍລາອອກ (ລາອອກເອງ) → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
export const createMyResignation = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const employee = self.employee;
    const fail = (message: string) => res.status(400).json({ message });
    const lastDay = toDateOnly(req.body?.last_day);
    if (!lastDay) return fail("ກະລຸນາເລືອກມື້ເຮັດວຽກມື້ສຸດທ້າຍ");
    if (lastDay < todayLao()) return fail("ມື້ສຸດທ້າຍຕ້ອງບໍ່ກ່ອນມື້ນີ້");
    if (lastDay > moment(todayLao()).add(1, "year").format("YYYY-MM-DD")) return fail("ມື້ສຸດທ້າຍໄກເກີນໄປ (ບໍ່ເກີນ 1 ປີ)");
    const reason = text(req.body?.reason, 500);
    if (!reason) return fail("ກະລຸນາປ້ອນເຫດຜົນ");
    if (await openOf(employee._uuid)) return fail("ທ່ານມີຄຳຂໍລາອອກທີ່ຍັງບໍ່ຈົບຢູ່ແລ້ວ");
    const locked = await lockedProblem(lastDay);
    if (locked) return fail("ເງິນເດືອນຂອງຮອບນີ້ຈ່າຍແລ້ວ — ເລືອກມື້ສຸດທ້າຍຫຼັງຮອບນັ້ນ");
    const settle = await settlementOf(employee, 1, lastDay);
    const row = await Resignation.create({
      employee_id: employee._uuid,
      kind: 1,
      last_day: lastDay,
      notice_date: todayLao(),
      reason,
      source: RESIGN_FROM_APP,
      status: RESIGN_PENDING,
      severance_months: settle.months,
      severance_base: settle.base,
      severance_rate: settle.rate,
      severance_amount: settle.formula,
      leave_days: settle.leave?.days ?? 0,
      currency_id: settle.fx.currency_id,
    });
    await notifyApprovers("resign", employee._uuid, row._uuid, `🚪 ${fullName(employee)} ຂໍລາອອກ`,
      [`ມື້ເຮັດວຽກມື້ສຸດທ້າຍ ${day(lastDay)}`, `ເຫດຜົນ: ${reason}`].join("\n"));
    res.status(200).json({ message: "ສົ່ງຄຳຂໍລາອອກແລ້ວ — ລໍຖ້າອະນຸມັດ", data: presentMine(row) });
  } catch (error) {
    sendError(res, error, "Error requesting resignation");
  }
};

/** PUT /resignation/me/cancel/:id — ຖອນຄຳຂໍລາອອກຂອງຕົນເອງ (ສະເພາະທີ່ຍັງລໍຖ້າອະນຸມັດ) */
export const cancelMyResignation = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const row = await Resignation.findByPk(decodeId(req));
    if (!row || Number(row.employee_id) !== Number(self.employee._uuid)) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍລາອອກ" });
      return;
    }
    if (Number(row.status) !== RESIGN_PENDING) {
      res.status(400).json({ message: "ຖອນໄດ້ສະເພາະຄຳຂໍທີ່ຍັງລໍຖ້າອະນຸມັດ — ອະນຸມັດແລ້ວ ຕິດຕໍ່ HR" });
      return;
    }
    await cancelRow(row, "ພະນັກງານຖອນຄຳຂໍ");
    res.status(200).json({ message: "ຖອນຄຳຂໍລາອອກແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error cancelling my resignation");
  }
};
