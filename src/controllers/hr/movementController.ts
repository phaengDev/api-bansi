import { Request, Response } from "express";
import fs from "fs";
import path from "path";
import moment from "moment";
import { Op } from "sequelize";
import EmployeeMovement, {
  MOVEMENT_APPLIED, MOVEMENT_APPROVED, MOVEMENT_CANCELLED, MOVEMENT_PENDING, MOVEMENT_REJECTED,
} from "../../models/employeeMovement";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import Branch from "../../models/branch";
import HrOption from "../../models/hrOption";
import Users from "../../models/userModel";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { canSeeSalary } from "../../middleware/salaryAccess";
import { DOCUMENT_DIR, originalNameOf, profileUrl, removeQuietly } from "./hrHelpers";
import { notify } from "./notificationController";
import { fullName, notifyApprovers } from "./approvers";
import { syncDraftPayrolls } from "./payrollController";
import { cycleOf, lastLockedCycle, nextPeriod, payrollPeriodOf } from "./payCycle";
import { MOVEMENT_COLUMNS, MOVEMENT_FIELDS, fieldsOf, type MovementField } from "./movementTimeline";
import { todayLao } from "./workCalendar";
import { forEachCompany } from "../../utils/tenantSchema";
import { activeAccount } from "../../queries/session";
import { inBranches, readBranchScope } from "../../utils/branchScope";
import { currentBranches } from "../../utils/tenant";
import { payFxOfCompany, payrollSetting } from "./payrollRules";
import { currencyKeys, moneyText } from "./payCurrency";
import { currencyMap } from "../../queries/currencies";
import { endOtherCurrencyRows } from "./payTerms";
import SalaryAdvance from "../../models/salaryAdvance";

/**
 * ການເຄື່ອນໄຫວພະນັກງານ — HR ສະເໜີ (ເລື່ອນ/ຫຼຸດຕຳແໜ່ງ, ຍ້າຍພະແນກ/ສາຂາ, ປັບເງິນເດືອນ, ຜ່ານທົດລອງວຽກ, ຕໍ່ສັນຍາ …) →
 * ຜູ້ມີສິດ approve_movement ອະນຸມັດ (ເວັບ ຫຼື app) → ມີຜົນໃນວັນທີກຳນົດ: ຂໍ້ມູນພະນັກງານປ່ຽນ (ມື້ນີ້ ຫຼື ລະບົບປ່ຽນໃຫ້ເອງ
 * ເມື່ອຮອດວັນ). ເງິນເດືອນຂອງເດືອນທີ່ປ່ຽນແບ່ງຕາມມື້ (payTerms). ຫຼັງເຂົ້າວຽກແລ້ວ ພະແນກ / ຕຳແໜ່ງ / ສາຂາ / ເງິນເດືອນ ປ່ຽນໄດ້ຜ່ານນີ້ເທົ່ານັ້ນ.
 * ແຕ່ລະຄົນມີການເຄື່ອນໄຫວທີ່ຍັງບໍ່ມີຜົນໄດ້ເທື່ອລະອັນ (ລໍຖ້າອະນຸມັດ / ລໍວັນມີຜົນ).
 * ປ່ຽນສະກຸນເງິນເດືອນ (currency): ມີຜົນມື້ທຳອິດຂອງຮອບເງິນເດືອນ, ຕ້ອງໃສ່ເງິນເດືອນໃໝ່ເປັນສະກຸນໃໝ່, ບໍ່ມີເງິນເບີກຄ້າງ;
 * ມີຜົນແລ້ວ = ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນສະກຸນເກົ່າ ສິ້ນສຸດ (HR ຕັ້ງໃໝ່ເປັນສະກຸນໃໝ່)
 */

export const MOVEMENT_KINDS = [1, 2, 3, 4, 5, 6, 7];
/** ປະເພດທີ່ບໍ່ຕ້ອງປ່ຽນຂໍ້ມູນກໍ່ໄດ້ (ບັນທຶກເປັນປະຫວັດ) */
const RECORD_ONLY_KINDS = [5, 7];
const KIND_NAMES: Record<number, string> = {
  1: "ເລື່ອນຕຳແໜ່ງ", 2: "ຫຼຸດຕຳແໜ່ງ", 3: "ຍ້າຍ", 4: "ປັບເງິນເດືອນ", 5: "ຜ່ານທົດລອງວຽກ", 6: "ຕໍ່ສັນຍາ", 7: "ອື່ນໆ",
};
/** ຊ່ອງທີ່ມີຜົນຕໍ່ເງິນເດືອນ — ວັນມີຜົນຕ້ອງບໍ່ຢູ່ໃນເດືອນທີ່ຈ່າຍແລ້ວ */
const MONEY_FIELDS: MovementField[] = ["salary", "position", "currency"];
/** ພາຍຫຼັງເຂົ້າວຽກ ປ່ຽນໄດ້ຜ່ານການເຄື່ອນໄຫວ — ຍົກເວັ້ນຜູ້ມີສິດອະນຸມັດ (ຕັ້ງຂໍ້ມູນເລີ່ມຕົ້ນ ເຊັ່ນ ໃສ່ສາຂາໃຫ້ພະນັກງານເກົ່າ) — employeeController ກວດ */
export const LOCKED_EMPLOYEE_FIELDS = ["department_id", "position_id", "branch_id", "basic_salary", "currency_id"];

/** ສະຖານະເງິນເບີກທີ່ຍັງບໍ່ຈົບ (ລໍຖ້າ / ອະນຸມັດ / ກຳລັງຫັກຄືນ) — ປ່ຽນສະກຸນເງິນເດືອນບໍ່ໄດ້ */
const OPEN_ADVANCE = [1, 2, 3];

/**
 * ປ່ຽນສະກຸນເງິນເດືອນຂອງຄົນນີ້ໄດ້ບໍ: ວັນມີຜົນຕ້ອງເປັນມື້ທຳອິດຂອງຮອບເງິນເດືອນ (ທັງຮອບເປັນສະກຸນດຽວ) ແລະ ບໍ່ມີເງິນເບີກທີ່ຍັງບໍ່ຈົບ
 * (ເງິນເບີກເປັນສະກຸນເກົ່າ ຫັກຈາກເງິນເດືອນສະກຸນໃໝ່ບໍ່ໄດ້) — ຄືນຂໍ້ຄວາມ ຫຼື null
 */
export const currencyChangeProblem = async (employeeId: number, effective: string | null) => {
  if (await SalaryAdvance.count({ where: { employee_id: employeeId, status: { [Op.in]: OPEN_ADVANCE } } })) {
    return "ຍັງມີເງິນເບີກລ່ວງໜ້າທີ່ລໍຖ້າ / ຍັງຫັກບໍ່ໝົດ (ເປັນສະກຸນເກົ່າ) — ໃຫ້ຈົບກ່ອນ ຈຶ່ງປ່ຽນສະກຸນເງິນເດືອນໄດ້";
  }
  if (effective === null) return null;
  const period = await payrollPeriodOf(effective);
  const [cycle, next] = await Promise.all([cycleOf(period), cycleOf(nextPeriod(period))]);
  if (effective === cycle.start) return null;
  return `ປ່ຽນສະກຸນເງິນເດືອນມີຜົນໄດ້ສະເພາະມື້ທຳອິດຂອງຮອບເງິນເດືອນ — ເລືອກວັນທີ ${day(next.start)} (ຮອບ ${day(next.start)} – ${day(next.end)})`;
};
const OPEN = [MOVEMENT_PENDING, MOVEMENT_APPROVED];
const MOVE_OUT = "ຍ້າຍພະນັກງານໄປສາຂາອື່ນ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ເຮັດ";

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
const day = (date: unknown) => moment(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const same = (a: unknown, b: unknown) => (a === null || a === undefined || a === "" ? null : String(a)) === (b === null || b === undefined || b === "" ? null : String(b));
const uploadedFile = (req: Request) => (req as any).files?.[0] ?? (req as any).file;
const discardFile = (req: Request) => {
  const file = uploadedFile(req);
  if (file) removeQuietly(path.join(DOCUMENT_DIR, file.filename));
};

const employeeInclude = {
  model: Employee,
  as: "employee",
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status", "currency_id"],
  include: [
    { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
  ],
};

/** ຊື່ຂອງ id ທີ່ອ້າງເຖິງ (ພະແນກ, ຕຳແໜ່ງ, ສາຂາ, ປະເພດພະນັກງານ, ຜູ້ໃຊ້) */
const namesOf = async (rows: EmployeeMovement[]) => {
  const ids = (from: keyof EmployeeMovement, to: keyof EmployeeMovement) =>
    [...new Set(rows.flatMap((r) => [r[from], r[to]]).filter((v) => v !== null && v !== undefined).map(Number))];
  const users = [...new Set(rows.flatMap((r) => [r.createdbyid, r.reviewedbyid]).filter(Boolean).map(Number))];
  const [departments, positions, branches, types, people, fxOf] = await Promise.all([
    Department.findAll({ where: { _uuid: ids("from_department_id", "to_department_id") }, attributes: ["_uuid", "depart_name"], raw: true }),
    Position.findAll({ where: { _uuid: ids("from_position_id", "to_position_id") }, attributes: ["_uuid", "position_name"], raw: true }),
    Branch.findAll({ where: { _uuid: ids("from_branch_id", "to_branch_id") }, attributes: ["_uuid", "name"], raw: true }),
    HrOption.findAll({ where: { _uuid: ids("from_employee_type_id", "to_employee_type_id") }, attributes: ["_uuid", "name"], raw: true }),
    users.length
      ? Users.findAll({ where: { user_uuid: users }, attributes: ["user_uuid", "user_name"], include: [{ model: Employee, as: "employee", attributes: ["first_name", "last_name"] }] })
      : Promise.resolve([] as Users[]),
    payFxOfCompany(),
  ]);
  return {
    /** currency_id → ສະກຸນ (ບໍ່ໄດ້ຕັ້ງ = ຂອງບໍລິສັດ) — ເງິນເດືອນພື້ນຖານ ເກົ່າ → ໃໝ່ ເປັນສະກຸນຂອງແຕ່ລະຝັ່ງ */
    fxOf,
    department: new Map((departments as any[]).map((d) => [Number(d._uuid), String(d.depart_name)])),
    position: new Map((positions as any[]).map((p) => [Number(p._uuid), String(p.position_name)])),
    branch: new Map((branches as any[]).map((b) => [Number(b._uuid), String(b.name)])),
    employee_type: new Map((types as any[]).map((x) => [Number(x._uuid), String(x.name)])),
    user: new Map(people.map((u: any) => [Number(u.user_uuid), fullName(u.employee) || String(u.user_name)])),
  };
};
type Names = Awaited<ReturnType<typeof namesOf>>;
/** ຊື່ (ພະແນກ, ຕຳແໜ່ງ, ສາຂາ, ປະເພດ, ຜູ້ໃຊ້) ຂອງຫຼາຍການເຄື່ອນໄຫວ — ອ່ານເທື່ອດຽວແລ້ວສົ່ງໃຫ້ movementLines */
export type MovementNames = Names;
export const movementNames = (rows: EmployeeMovement[]) => namesOf(rows);

/** ຄ່າຂອງຊ່ອງເປັນຂໍ້ຄວາມ (ສາຂາ null = ສຳນັກງານໃຫຍ່); currencyId = ສະກຸນຂອງເງິນເດືອນຝັ່ງນັ້ນ */
const labelOf = (field: MovementField, value: unknown, names: Names, currencyId?: unknown) => {
  if (field === "salary") return value === null || value === undefined ? "—" : moneyText(value, names.fxOf(currencyId));
  if (field === "currency") {
    const fx = names.fxOf(value);
    return `${fx.code} · ${fx.name_la}`;
  }
  if (field === "contract_end") return value ? day(value) : "ບໍ່ມີກຳນົດ";
  if (field === "branch" && !value) return "ສຳນັກງານໃຫຍ່";
  if (value === null || value === undefined) return "—";
  return (names as any)[field]?.get(Number(value)) ?? "—";
};
const FIELD_LABELS: Record<MovementField, string> = {
  department: "ພະແນກ", position: "ຕຳແໜ່ງ", branch: "ສາຂາ", salary: "ເງິນເດືອນ", employee_type: "ປະເພດພະນັກງານ", contract_end: "ສັນຍາສິ້ນສຸດ",
  currency: "ສະກຸນເງິນເດືອນ",
};

/** ແຖວ → ຮູບແບບສົ່ງອອກ: changes = [{ field, label, from, to }] (ເງິນເດືອນເຊື່ອງ ເມື່ອບໍ່ມີສິດເງິນເດືອນ) */
const present = (row: EmployeeMovement, names: Names, showSalary: boolean) => {
  const r: any = row.get({ plain: true });
  const fields = fieldsOf(r);
  // ສະກຸນຂອງເງິນເດືອນ: ປ່ຽນສະກຸນນຳ = ສະກຸນເກົ່າ → ໃໝ່, ບໍ່ດັ່ງນັ້ນ = ສະກຸນປັດຈຸບັນຂອງພະນັກງານ
  const moved = fields.includes("currency");
  const fromCurrency = moved ? r.from_currency_id : r.employee?.currency_id;
  const toCurrency = moved ? r.to_currency_id : r.employee?.currency_id;
  const changes = fields.map((field) => {
    const [from, to] = MOVEMENT_COLUMNS[field];
    const hide = (field === "salary" || field === "currency") && !showSalary;
    return {
      field, label: FIELD_LABELS[field],
      from: hide ? null : labelOf(field, r[from], names, fromCurrency), to: hide ? null : labelOf(field, r[to], names, toCurrency),
    };
  });
  const { file_name: _file, ...rest } = r;
  return {
    ...rest,
    from_salary: showSalary && r.from_salary !== null ? Number(r.from_salary) : null,
    to_salary: showSalary && r.to_salary !== null ? Number(r.to_salary) : null,
    from_currency_id: showSalary ? r.from_currency_id ?? null : null,
    to_currency_id: showSalary ? r.to_currency_id ?? null : null,
    kind_name: KIND_NAMES[Number(r.kind)] ?? "",
    changes,
    has_file: !!r.file_name,
    created_by: names.user.get(Number(r.createdbyid)) ?? null,
    reviewed_by: names.user.get(Number(r.reviewedbyid)) ?? null,
    employee: r.employee && { ...r.employee, profile_url: profileUrl(r.employee.profile) },
  };
};

/** ສະຫຼຸບການປ່ຽນເປັນແຖວຂໍ້ຄວາມ (ແຈ້ງເຕືອນ / app ອະນຸມັດ) */
export const movementLines = async (row: EmployeeMovement, showSalary = true, names?: MovementNames) => {
  names ??= await namesOf([row]);
  const changes: { label: string; from: string | null; to: string | null }[] = present(row, names, showSalary).changes;
  return changes.map((c) => `${c.label}: ${c.from ?? "•••"} → ${c.to ?? "•••"}`);
};
export const movementTitle = (row: EmployeeMovement) => `${KIND_NAMES[Number(row.kind)] ?? "ການເຄື່ອນໄຫວ"} · ມີຜົນ ${day(row.effective_date)}`;

/** ຜູ້ໃຊ້ທີ່ເອີ້ນ ມີສິດອະນຸມັດການເຄື່ອນໄຫວບໍ (ມີ = ແກ້ ພະແນກ/ຕຳແໜ່ງ/ສາຂາ/ເງິນເດືອນ ໃນຟອມພະນັກງານໂດຍກົງໄດ້ນຳ) */
export const approverUser = async (req: Request) => {
  const user = await activeAccount(actorOf(req));
  return user && Number(user.approve_movement) === 1 ? user : null;
};

/** GET /movement/fetch?status=&employee_id= — ລາຍການ (ໃໝ່ສຸດກ່ອນ) + ສິດອະນຸມັດຂອງຂ້ອຍ + ຈຳນວນທີ່ລໍຖ້າ */
export const getMovements = async (req: Request, res: Response) => {
  try {
    const status = Number(req.query.status) || null;
    const employeeId = Number(req.query.employee_id) || null;
    const [rows, approver, pending] = await Promise.all([
      EmployeeMovement.findAll({
        where: { ...(status ? { status } : {}), ...(employeeId ? { employee_id: employeeId } : {}) },
        include: [employeeInclude],
        order: [["effective_date", "DESC"], ["_uuid", "DESC"]],
        limit: 500,
      }),
      approverUser(req),
      EmployeeMovement.count({ where: { status: MOVEMENT_PENDING } }),
    ]);
    const names = await namesOf(rows);
    const show = await canSeeSalary(req);
    res.status(200).json({
      data: rows.map((r) => present(r, names, show)),
      can_approve: !!approver,
      /** ພະນັກງານທີ່ຜູກກັບບັນຊີຂອງຂ້ອຍ — ອະນຸມັດການເຄື່ອນໄຫວຂອງຕົນເອງບໍ່ໄດ້ */
      my_employee_id: approver?.employee_id ?? null,
      pending,
    });
  } catch (error) {
    sendError(res, error, "Error getting movements");
  }
};

/**
 * GET /movement/current/:id — ຂໍ້ມູນປັດຈຸບັນຂອງພະນັກງານສຳລັບຟອມສະເໜີ (ພະແນກ, ຕຳແໜ່ງ, ສາຂາ, ເງິນເດືອນ, ປະເພດ, ສັນຍາ)
 * + ການເຄື່ອນໄຫວທີ່ຍັງບໍ່ມີຜົນ (ມີ = ສະເໜີໃໝ່ບໍ່ໄດ້) ແລະ ເດືອນທີ່ຈ່າຍເງິນເດືອນແລ້ວຫຼ້າສຸດ;
 * ສະກຸນເງິນເດືອນ: currency (ຂອງຄົນນີ້) ແລະ next_cycle_start = ມື້ທຳອິດຂອງຮອບຖັດໄປ (ວັນມີຜົນທີ່ແນະນຳເມື່ອປ່ຽນສະກຸນ)
 */
export const getMovementCurrent = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const employee = await Employee.findByPk(Number(decodeId(req)), {
      attributes: ["_uuid", "emp_code", "first_name", "last_name", "department_id", "position_id", "branch_id", "basic_salary", "currency_id", "employee_type_id", "contract_end", "contract_fixed_term", "start_date", "work_status"],
    });
    if (!employee) {
      res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
      return;
    }
    const [open, paid, show, fxOf, current] = await Promise.all([
      EmployeeMovement.findOne({ where: { employee_id: employee._uuid, status: { [Op.in]: OPEN } }, attributes: ["_uuid", "kind", "effective_date", "status"] }),
      lastPaidPeriod(),
      canSeeSalary(req),
      payFxOfCompany(),
      payrollPeriodOf(todayLao()),
    ]);
    const next = await cycleOf(nextPeriod(current));
    const e: any = employee.get({ plain: true });
    const fx = fxOf(e.currency_id);
    res.status(200).json({
      data: { ...e, basic_salary: show ? Number(e.basic_salary) || 0 : null },
      currency: { currency_id: fx.currency_id, code: fx.code, symbol: fx.symbol, name_la: fx.name_la, decimals: fx.decimals },
      next_cycle_start: next.start,
      open: open && { ...(open.get({ plain: true }) as any), kind_name: KIND_NAMES[Number(open.kind)] ?? "" },
      paid_period: paid?.period ?? null,
      paid_until: paid?.end ?? null,
    });
  } catch (error) {
    sendError(res, error, "Error getting current employee terms");
  }
};

/** ເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວຫຼ້າສຸດ (period + ວັນສິ້ນຮອບ — payCycle) — ວັນທີມີຜົນຂອງເງິນເດືອນ / ຕຳແໜ່ງ ຕ້ອງຫຼັງວັນສິ້ນຮອບ */
const lastPaidPeriod = () => lastLockedCycle();

type Parsed = { values: Record<string, unknown>; employee: Employee } | { error: string; code?: number };

/** ກວດ body ຂອງການສະເໜີ — from_* = ຂໍ້ມູນປັດຈຸບັນຂອງພະນັກງານ, ສະເພາະຊ່ອງທີ່ປ່ຽນແທ້ */
const parseInput = async (req: Request, existing: EmployeeMovement | null): Promise<Parsed> => {
  const body = req.body || {};
  const employeeId = existing ? Number(existing.employee_id) : Number(body.employee_id);
  const employee = Number.isInteger(employeeId) && employeeId > 0 ? await Employee.findByPk(employeeId) : null;
  if (!employee) return { error: "ກະລຸນາເລືອກພະນັກງານ" };
  if (Number(employee.work_status) !== 1) return { error: "ພະນັກງານນີ້ລາອອກແລ້ວ" };
  const kind = Number(body.kind ?? existing?.kind);
  if (!MOVEMENT_KINDS.includes(kind)) return { error: "ກະລຸນາເລືອກປະເພດການເຄື່ອນໄຫວ" };
  const effective = toDateOnly(body.effective_date ?? existing?.effective_date);
  if (!effective) return { error: "ກະລຸນາເລືອກວັນທີມີຜົນ" };
  if (employee.start_date && effective < String(employee.start_date)) return { error: `ວັນທີມີຜົນຕ້ອງບໍ່ກ່ອນວັນເຂົ້າວຽກ (${day(employee.start_date)})` };
  const open = await EmployeeMovement.findOne({
    where: { employee_id: employee._uuid, status: { [Op.in]: OPEN }, ...(existing ? { _uuid: { [Op.ne]: existing._uuid } } : {}) },
  });
  if (open) return { error: `${fullName(employee)} ມີການເຄື່ອນໄຫວທີ່ຍັງບໍ່ມີຜົນ (ມີຜົນ ${day(open.effective_date)}) — ອະນຸມັດ ຫຼື ຍົກເລີກອັນນັ້ນກ່ອນ` };
  const latest = await EmployeeMovement.findOne({ where: { employee_id: employee._uuid, status: MOVEMENT_APPLIED }, order: [["effective_date", "DESC"]] });
  if (latest && effective < String(latest.effective_date)) return { error: `ວັນທີມີຜົນຕ້ອງບໍ່ກ່ອນການເຄື່ອນໄຫວລ່າສຸດ (${day(latest.effective_date)})` };

  const values: Record<string, unknown> = {};
  const fields: MovementField[] = [];
  const want = (field: MovementField, raw: unknown, parse: (v: unknown) => unknown) => {
    if (raw === undefined) return;
    const [from, to, column] = MOVEMENT_COLUMNS[field];
    const next = parse(raw);
    const current = (employee as any)[column] ?? null;
    if (same(next, current)) return;
    values[from] = current;
    values[to] = next;
    fields.push(field);
  };
  const id = (v: unknown) => Number(v) || null;
  if (body.department_id !== undefined) {
    if (!(await Department.findByPk(Number(body.department_id)))) return { error: "ບໍ່ພົບພະແນກ" };
    want("department", body.department_id, id);
  }
  if (body.position_id !== undefined) {
    if (body.position_id && !(await Position.findByPk(Number(body.position_id)))) return { error: "ບໍ່ພົບຕຳແໜ່ງ" };
    want("position", body.position_id, id);
  }
  if (body.branch_id !== undefined) {
    if (body.branch_id && !(await Branch.findByPk(Number(body.branch_id)))) return { error: "ບໍ່ພົບສາຂາ" };
    if (!inBranches(currentBranches(), id(body.branch_id))) return { error: MOVE_OUT, code: 403 };
    want("branch", body.branch_id, id);
  }
  // ສະກຸນເງິນເດືອນ: ທຽບຕາມສະກຸນແທ້ (ບໍ່ໄດ້ຕັ້ງ = ຂອງບໍລິສັດ) — ເລືອກສະກຸນດຽວກັບປັດຈຸບັນ = ບໍ່ປ່ຽນ
  if (body.currency_id !== undefined && body.currency_id !== null && body.currency_id !== "") {
    if (!(await canSeeSalary(req))) return { error: "ທ່ານບໍ່ມີສິດປ່ຽນເງິນເດືອນ", code: 403 };
    const wanted = Number(body.currency_id) || 0;
    if (!wanted || !(await currencyMap()).has(wanted)) return { error: "ບໍ່ພົບສະກຸນເງິນທີ່ເລືອກ" };
    const keys = await currencyKeys((await payrollSetting())?.currency_id);
    if (keys.keyOf(wanted) !== keys.keyOf(employee.currency_id)) {
      values.from_currency_id = employee.currency_id ?? null;
      values.to_currency_id = wanted;
      fields.push("currency");
    }
  }
  let salaryInput: number | null = null;
  if (body.basic_salary !== undefined && body.basic_salary !== null && body.basic_salary !== "") {
    if (!(await canSeeSalary(req))) return { error: "ທ່ານບໍ່ມີສິດປ່ຽນເງິນເດືອນ", code: 403 };
    const salary = Math.round((Number(body.basic_salary) || 0) * 100) / 100;
    if (salary < 0) return { error: "ເງິນເດືອນຕ້ອງບໍ່ຕິດລົບ" };
    salaryInput = salary;
    want("salary", salary, (v) => (Number(v) || 0).toFixed(2));
  }
  if (fields.includes("currency")) {
    // ເງິນເດືອນໃໝ່ເປັນສະກຸນໃໝ່ (ຕົວເລກເທົ່າເກົ່າກໍ່ບັນທຶກ — ສະກຸນປ່ຽນ)
    if (salaryInput === null || salaryInput <= 0) return { error: "ປ່ຽນສະກຸນເງິນເດືອນ: ກະລຸນາປ້ອນເງິນເດືອນໃໝ່ເປັນສະກຸນໃໝ່" };
    if (!fields.includes("salary")) {
      values.from_salary = employee.basic_salary ?? null;
      values.to_salary = salaryInput.toFixed(2);
      fields.push("salary");
    }
    const problem = await currencyChangeProblem(employee._uuid, effective);
    if (problem) return { error: problem };
  }
  if (body.employee_type_id !== undefined) {
    if (body.employee_type_id && !(await HrOption.findByPk(Number(body.employee_type_id)))) return { error: "ບໍ່ພົບປະເພດພະນັກງານ" };
    want("employee_type", body.employee_type_id, id);
  }
  if (body.contract_end !== undefined) {
    const end = body.contract_end ? toDateOnly(body.contract_end) : null;
    if (body.contract_end && !end) return { error: "ວັນທີສິ້ນສຸດສັນຍາບໍ່ຖືກຕ້ອງ" };
    want("contract_end", end, (v) => v);
  }
  if (!fields.length && !RECORD_ONLY_KINDS.includes(kind)) return { error: "ກະລຸນາປ້ອນສິ່ງທີ່ປ່ຽນ (ພະແນກ, ຕຳແໜ່ງ, ສາຂາ, ເງິນເດືອນ …)" };
  if (kind === 6 && !fields.includes("contract_end")) return { error: "ຕໍ່ສັນຍາ: ກະລຸນາເລືອກວັນທີສິ້ນສຸດສັນຍາໃໝ່" };
  if (fields.some((f) => MONEY_FIELDS.includes(f))) {
    const paid = await lastPaidPeriod();
    if (paid && effective <= paid.end) return { error: `ເງິນເດືອນເດືອນ ${moment(`${paid.period}-01`).format("MM/YYYY")} (ຮອດ ${moment(paid.end).format("DD/MM/YYYY")}) ຈ່າຍແລ້ວ — ວັນທີມີຜົນຂອງເງິນເດືອນ / ຕຳແໜ່ງ ຕ້ອງຫຼັງວັນນັ້ນ` };
  }
  // ຊ່ອງທີ່ບໍ່ໄດ້ປ່ຽນ: ລ້າງຄ່າເກົ່າ (ແກ້ໄຂການສະເໜີ)
  for (const field of MOVEMENT_FIELDS) {
    if (fields.includes(field)) continue;
    const [from, to] = MOVEMENT_COLUMNS[field];
    values[from] = null;
    values[to] = null;
  }
  return {
    employee,
    values: {
      ...values,
      employee_id: employee._uuid,
      kind,
      effective_date: effective,
      fields: fields.join(","),
      decision_no: text(body.decision_no ?? existing?.decision_no, 60),
      reason: text(body.reason ?? existing?.reason, 500),
    },
  };
};

/** POST /movement/create (multipart, ໄຟລ໌ຂໍ້ຕົກລົງ "file" ບໍ່ບັງຄັບ) — ສະເໜີ → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
export const createMovement = async (req: Request, res: Response) => {
  try {
    const input = await parseInput(req, null);
    if ("error" in input) {
      discardFile(req);
      res.status(input.code ?? 400).json({ message: input.error });
      return;
    }
    const file = uploadedFile(req);
    const row = await EmployeeMovement.create({
      ...input.values,
      status: MOVEMENT_PENDING,
      createdbyid: Number(actorOf(req)) || null,
      ...(file ? { file_name: file.filename, original_name: originalNameOf(file) } : {}),
    });
    await notifyApprovers("movement", input.employee._uuid, row._uuid,
      `📋 ${movementTitle(row)}`, `${fullName(input.employee)}\n${(await movementLines(row)).join("\n")}`);
    res.status(200).json({ message: "Successfully created movement", data: row._uuid });
  } catch (error) {
    discardFile(req);
    sendError(res, error, "Error creating movement");
  }
};

/** PUT /movement/:id (multipart) — ແກ້ໄຂການສະເໜີທີ່ຍັງລໍຖ້າອະນຸມັດ; remove_file=1 = ລຶບໄຟລ໌ */
export const updateMovement = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await EmployeeMovement.findByPk(decodeId(req));
    if (!row || Number(row.status) !== MOVEMENT_PENDING) {
      discardFile(req);
      res.status(400).json({ message: row ? "ແກ້ໄຂໄດ້ສະເພາະການສະເໜີທີ່ຍັງລໍຖ້າອະນຸມັດ" : "ບໍ່ພົບການເຄື່ອນໄຫວ" });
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
    await row.update({
      ...input.values,
      ...(file ? { file_name: file.filename, original_name: originalNameOf(file) } : dropFile ? { file_name: null, original_name: null } : {}),
      updatedAt: new Date(),
    });
    if (dropFile && oldFile) removeQuietly(path.join(DOCUMENT_DIR, oldFile));
    res.status(200).json({ message: "Successfully updated movement" });
  } catch (error) {
    discardFile(req);
    sendError(res, error, "Error updating movement");
  }
};

/** ປ່ຽນຂໍ້ມູນພະນັກງານຕາມການເຄື່ອນໄຫວ (ຮອດວັນມີຜົນແລ້ວ) */
const applyMovement = async (row: EmployeeMovement) => {
  const employee = await Employee.findByPk(row.employee_id);
  if (employee) {
    const patch: Record<string, unknown> = {};
    for (const field of fieldsOf(row)) {
      const [, to, column] = MOVEMENT_COLUMNS[field];
      patch[column] = (row as any)[to];
    }
    if (Object.keys(patch).length) await employee.update({ ...patch, updatedAt: new Date() });
    // ສະກຸນເງິນເດືອນປ່ຽນ: ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນສະກຸນເກົ່າ ສິ້ນສຸດກ່ອນວັນມີຜົນ
    if (fieldsOf(row).includes("currency")) await endOtherCurrencyRows(employee._uuid, row.to_currency_id, String(row.effective_date));
  }
  await row.update({ status: MOVEMENT_APPLIED, appliedAt: new Date() });
};

/** ການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວ ແລະ ຮອດວັນມີຜົນ → ມີຜົນ (ຂອງບໍລິສັດປັດຈຸບັນ) */
export const applyDueMovements = async () => {
  const due = await EmployeeMovement.findAll({
    where: { status: MOVEMENT_APPROVED, effective_date: { [Op.lte]: todayLao() } },
    order: [["effective_date", "ASC"], ["_uuid", "ASC"]],
  });
  for (const row of due) await applyMovement(row);
  if (due.length) await syncDraftPayrolls([...new Set(due.map((r) => Number(r.employee_id)))]);
  return due.length;
};

/** ກວດທຸກຊົ່ວໂມງ (ແລະ ຕອນເປີດ server) — ການເຄື່ອນໄຫວທີ່ຮອດວັນມີຜົນ ມີຜົນເອງ */
export const scheduleMovementApply = () => {
  const run = () => forEachCompany(async () => {
    const applied = await applyDueMovements();
    if (applied) console.log(`📋 ການເຄື່ອນໄຫວມີຜົນ ${applied} ລາຍການ`);
  }, "movement apply").catch((error) => console.error("❌ movement apply:", error));
  run();
  setInterval(run, 60 * 60 * 1000);
};

/**
 * PUT /movement/approve/:id { note? } — ສະເພາະຜູ້ມີສິດ approve_movement (ບໍ່ແມ່ນການເຄື່ອນໄຫວຂອງຕົນເອງ):
 * ວັນມີຜົນ ≤ ມື້ນີ້ = ມີຜົນທັນທີ, ບໍ່ດັ່ງນັ້ນ ລໍວັນມີຜົນ. ແຈ້ງພະນັກງານ
 */
export const approveMovement = async (req: Request<{ id: string }>, res: Response) => decide(req, res, true);
/** PUT /movement/reject/:id { note? } */
export const rejectMovement = async (req: Request<{ id: string }>, res: Response) => decide(req, res, false);

const decide = async (req: Request<{ id: string }>, res: Response, approve: boolean) => {
  try {
    const approver = await approverUser(req);
    if (!approver) {
      res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດການເຄື່ອນໄຫວພະນັກງານ" });
      return;
    }
    const row = await EmployeeMovement.findByPk(decodeId(req));
    if (!row || Number(row.status) !== MOVEMENT_PENDING) {
      res.status(400).json({ message: row ? "ການເຄື່ອນໄຫວນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບການເຄື່ອນໄຫວ" });
      return;
    }
    if (approver.employee_id && Number(approver.employee_id) === Number(row.employee_id)) {
      res.status(403).json({ message: "ອະນຸມັດການເຄື່ອນໄຫວຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ" });
      return;
    }
    // ຍ້າຍອອກຈາກສາຂາທີ່ຕົນຄຸມ (ເວັບ ແລະ app) = ການຕັດສິນຂອງ admin ຫຼັກ
    if (approve && fieldsOf(row).includes("branch") && !inBranches(readBranchScope(approver.branch_scope), row.to_branch_id)) {
      res.status(403).json({ message: MOVE_OUT });
      return;
    }
    if (approve && fieldsOf(row).some((f) => MONEY_FIELDS.includes(f))) {
      const paid = await lastPaidPeriod();
      if (paid && String(row.effective_date) <= paid.end) {
        res.status(400).json({ message: `ເງິນເດືອນເດືອນ ${moment(`${paid.period}-01`).format("MM/YYYY")} (ຮອດ ${moment(paid.end).format("DD/MM/YYYY")}) ຈ່າຍແລ້ວ — ແກ້ວັນທີມີຜົນກ່ອນອະນຸມັດ` });
        return;
      }
    }
    if (approve && fieldsOf(row).includes("currency")) {
      // ກວດຄືນຕອນອະນຸມັດ (ວັນຕັດຮອບ / ເງິນເບີກ ອາດປ່ຽນຫຼັງສະເໜີ)
      const problem = await currencyChangeProblem(Number(row.employee_id), String(row.effective_date));
      if (problem) {
        res.status(400).json({ message: problem });
        return;
      }
    }
    const note = text(req.body?.note, 255);
    await row.update({
      status: approve ? MOVEMENT_APPROVED : MOVEMENT_REJECTED,
      reviewedbyid: Number(approver.user_uuid), reviewedAt: new Date(), review_note: note, updatedAt: new Date(),
    });
    if (approve) {
      if (String(row.effective_date) <= todayLao()) await applyMovement(row);
      await syncDraftPayrolls([Number(row.employee_id)]);
    }
    const lines = await movementLines(row);
    await notify([{
      employee_id: Number(row.employee_id),
      type: "movement",
      title: approve ? `${movementTitle(row)} ✅` : `${KIND_NAMES[Number(row.kind)] ?? "ການເຄື່ອນໄຫວ"} ບໍ່ໄດ້ຮັບການອະນຸມັດ`,
      body: [...lines, note ? `ໝາຍເຫດ: ${note}` : ""].filter(Boolean).join("\n").slice(0, 500),
      ref: `movement:${row._uuid}`,
      createdbyid: Number(approver.user_uuid),
      push: approve,
    }]);
    res.status(200).json({ message: approve ? "Successfully approved movement" : "Successfully rejected movement" });
  } catch (error) {
    sendError(res, error, "Error deciding movement");
  }
};

/** PUT /movement/cancel/:id { note? } — ຍົກເລີກທີ່ຍັງບໍ່ມີຜົນ (ລໍຖ້າອະນຸມັດ / ລໍວັນມີຜົນ) */
export const cancelMovement = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await EmployeeMovement.findByPk(decodeId(req));
    if (!row || !OPEN.includes(Number(row.status))) {
      res.status(400).json({ message: row ? "ຍົກເລີກໄດ້ສະເພາະທີ່ຍັງບໍ່ມີຜົນ" : "ບໍ່ພົບການເຄື່ອນໄຫວ" });
      return;
    }
    const wasApproved = Number(row.status) === MOVEMENT_APPROVED;
    await row.update({ status: MOVEMENT_CANCELLED, review_note: text(req.body?.note, 255) ?? row.review_note, updatedAt: new Date() });
    if (wasApproved) await syncDraftPayrolls([Number(row.employee_id)]);
    res.status(200).json({ message: "Successfully cancelled movement" });
  } catch (error) {
    sendError(res, error, "Error cancelling movement");
  }
};

/** GET /movement/file/:id — ໄຟລ໌ຂໍ້ຕົກລົງ */
export const downloadMovementFile = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await EmployeeMovement.findByPk(decodeId(req));
    const filePath = row?.file_name && path.join(DOCUMENT_DIR, path.basename(row.file_name));
    if (!row || !filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
      return;
    }
    res.download(filePath, row.original_name ?? row.file_name!);
  } catch (error) {
    sendError(res, error, "Error downloading movement file");
  }
};

/** ຈຳນວນການເຄື່ອນໄຫວທີ່ລໍຖ້າອະນຸມັດ (ໄອຄອນ desktop / HR pending) */
export const pendingMovements = () => EmployeeMovement.count({ where: { status: MOVEMENT_PENDING } });

export { MOVEMENT_APPLIED, MOVEMENT_APPROVED, MOVEMENT_CANCELLED, MOVEMENT_PENDING, MOVEMENT_REJECTED };
