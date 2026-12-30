import { Request, Response } from "express";
import moment from "moment";
import { Op } from "sequelize";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import LeaveRequest from "../../models/leaveRequest";
import LeaveType from "../../models/leaveType";
import AttendanceRequest from "../../models/attendanceRequest";
import Attendance from "../../models/attendance";
import SalaryAdvance from "../../models/salaryAdvance";
import EmployeeMovement from "../../models/employeeMovement";
import { approveMovement, movementLines, movementNames, movementTitle, rejectMovement } from "./movementController";
import Resignation from "../../models/resignation";
import { approveResignation, rejectResignation, resignLines, resignTitle } from "./resignationController";
import { AssetRequest } from "../../models/asset";
import { approveAssetRequest, assetRequestLines, assetRequestTitle, rejectAssetRequest } from "./assetController";
import { assetCategories } from "./assetCategories";
import { BR_WAITING, BudgetRequest } from "../../models/budgetRequest";
import { DECIDED, approveBudgetRequest, budgetApproval, myBudgetMenu, rejectBudgetRequest, returnBudgetRequest } from "./budgetRequestController";
import { partsInclude } from "./budgetRequestKit";
import { decodeId, sendError } from "../bansi/bansiHelpers";
import { selfEmployee, selfEmployeeId } from "./attendanceController";
import { profileUrl } from "./hrHelpers";
import {
  LEAD_APPROVED, LEAD_REJECTED, LEAD_WAITING, approveLeave, decideLeaveAsLead, leadInclude, leaveBalances, leaveDaysOf, leaveFileInclude, leaveSpanText,
  rejectLeave,
} from "./leaveController";
import { approveCorrection, rejectCorrection } from "./correctionController";
import { advanceBalances, approveAdvance, rejectAdvance } from "./advanceController";
import { APPROVAL_FLAGS, ApprovalKind, fullName } from "./approvers";
import { WORKING } from "./workCalendar";
import { partLabel, partsOfRow } from "./dayParts";
import { accountOfEmployee } from "../../queries/session";
import { BASE_FX, currencyFx, moneyText } from "./payCurrency";
import { otApproval } from "./otRequestController";
import { swapApproval } from "./shiftSwapController";
import { loadPayrollSettings } from "./payrollRules";
import { hrFeatures } from "./workSchedule";
import { approvalPerson, reviewerNames } from "./requestChain";
import { branchNamer } from "./branchView";
import { readBranchScope } from "../../utils/branchScope";
import { runInBranches } from "../../utils/tenant";

/**
 * ອະນຸມັດຄຳຂໍຜ່ານ app — ສະເພາະພະນັກງານທີ່ຜູກກັບບັນຊີຜູ້ໃຊ້ ແລະ HR ຕິກສິດແຕ່ລະປະເພດໃນຟອມຜູ້ໃຊ້ (ເວັບ).
 * ຫົວໜ້າສາຂາ (branch_scope): ສິດຂອງ HR ໃຊ້ໄດ້ສະເພາະຄຳຂໍຂອງສາຂາທີ່ຄຸມ (runInBranches); ຂັ້ນຫົວໜ້າທີມ ບໍ່ຂຶ້ນກັບສາຂາ.
 * ເຫັນຄຳຂໍຂອງທຸກຄົນ (ຄືໃນເວັບ) ຍົກເວັ້ນຂອງຕົນເອງ — ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້.
 * ອະນຸມັດ / ປະຕິເສດ ໃຊ້ຂັ້ນຕອນດຽວກັບເວັບ (ບັນທຶກມື້ລາ / ເວລາເຂົ້າວຽກ, ແຈ້ງຜູ້ຂໍ, ອັບເດດເງິນເດືອນຮ່າງ) ໂດຍຜູ້ອະນຸມັດ = ບັນຊີຜູ້ໃຊ້ທີ່ຜູກ.
 * ເບີກເງິນລ່ວງໜ້າ: ອະນຸມັດ / ປະຕິເສດ ຕາມຈຳນວນທີ່ຂໍ — ການຈ່າຍເງິນຍັງເຮັດຢູ່ເວັບ.
 * - GET /approve/me — ສິດ + ຈຳນວນທີ່ລໍຖ້າ (app ສະແດງເມນູສະເພາະຄົນທີ່ມີສິດ)
 * - GET /approve/me/:kind — ລໍຖ້າອະນຸມັດ (ເກົ່າສຸດກ່ອນ) + ທີ່ຕັດສິນແລ້ວໃນ 30 ມື້
 * - PUT /approve/me/:kind/:id/approve { note? }, PUT /approve/me/:kind/:id/reject { note? }
 * ສະເໜີງົບ (kind "budget"): ມີ PUT …/return { note } ສົ່ງກັບໃຫ້ແກ້ ນຳ; ລໍ = ໃບໃໝ່ ຫຼື ສ່ວນເກີນຕອນສະຫຼຸບ (budgetRequestController.budgetApproval)
 * ລາພັກລູກທີມ (kind "team"): ຫົວໜ້າທີມອະນຸມັດຂັ້ນທຳອິດ — ບໍ່ຕ້ອງມີສິດຈາກ HR, ເຫັນສະເພາະຄຳຂໍທີ່ລໍຕົນ (lead_id).
 * ລາພັກ (kind "leave", HR): ເຫັນທຸກຄຳຂໍ — ທີ່ຍັງລໍຫົວໜ້າທີມ = locked (ຕັດສິນບໍ່ໄດ້ຈົນກວ່າຫົວໜ້າອະນຸມັດ, ບໍ່ນັບໃນຈຳນວນ),
 * ຍົກເວັ້ນຜູ້ອະນຸມັດເປັນຫົວໜ້າທີມຂອງຄຳຂໍນັ້ນເອງ = ກົດເທື່ອດຽວໄດ້ທັງສອງຂັ້ນ (ຜ່ານ kind leave ຫຼື team)
 * OT (kind "overtime") ແລະ ແລກກະ (kind "swap"): ຂັ້ນຫົວໜ້າທີມ ແລະ ຂັ້ນສຸດທ້າຍ (approve_overtime) ຢູ່ໃນລາຍການດຽວ —
 * ລາຍການ / ການຕັດສິນ ຢູ່ otRequestController.otApproval / shiftSwapController.swapApproval (requestChain)
 */

const PENDING = 1;
const HISTORY_DAYS = 30;
const HISTORY_LIMIT = 30;

const personInclude = {
  model: Employee,
  as: "employee",
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "basic_salary"],
  include: [
    { model: Department, as: "department", attributes: ["depart_name"] },
    { model: Position, as: "position", attributes: ["position_name"] },
  ],
};

/** team = ລາພັກຂອງລູກທີມ (ຂັ້ນຫົວໜ້າທີມ) */
type Kind = ApprovalKind | "team";
const KINDS: Kind[] = ["leave", "correction", "advance", "movement", "resign", "asset", "team", "overtime", "swap", "budget"];
type SimpleKind = Exclude<ApprovalKind, "overtime" | "swap">;
const HR_KINDS: SimpleKind[] = ["leave", "correction", "advance", "movement", "resign", "asset", "budget"];
/** ປະເພດທີ່ມີຂັ້ນຫົວໜ້າທີມ + ຂັ້ນສຸດທ້າຍໃນລາຍການດຽວ */
const CHAINS = { overtime: otApproval, swap: swapApproval } as const;
const isChain = (kind: Kind): kind is keyof typeof CHAINS => kind === "overtime" || kind === "swap";

/** ລາພັກທີ່ HR ຕັດສິນໄດ້ = ບໍ່ໄດ້ລໍຫົວໜ້າທີມ */
const notWaitingLead = { [Op.or]: [{ lead_status: null }, { lead_status: { [Op.ne]: LEAD_WAITING } }] };

/** ສະຖານະແບບດຽວກັນທຸກປະເພດ (ເບີກເງິນ: ອະນຸມັດ / ຈ່າຍແລ້ວ / ຫັກຄົບ = approved) */
const stateOf = (kind: Kind, status: number) => {
  if (status === PENDING) return "pending";
  // ການເຄື່ອນໄຫວ: 2 ລໍວັນມີຜົນ / 5 ມີຜົນແລ້ວ = approved, 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ
  // ການລາອອກ: 2 ລໍມື້ສຸດທ້າຍ / 5 ອອກແລ້ວ = approved
  if (kind === "movement" || kind === "resign") return status === 3 ? "rejected" : status === 4 ? "cancelled" : "approved";
  if (kind === "advance") return status === 5 ? "rejected" : status === 6 ? "cancelled" : "approved";
  // ເບີກຊັບສິນ: 2 ລໍ HR ເບີກໃຫ້ / 5 ເບີກໃຫ້ແລ້ວ = approved
  if (kind === "asset") return status === 3 ? "rejected" : status === 4 ? "cancelled" : "approved";
  return status === 2 ? "approved" : status === 3 ? "rejected" : "cancelled";
};
const ADVANCE_STATES: Record<number, string> = { 2: "ອະນຸມັດແລ້ວ — ລໍຖ້າຈ່າຍ", 3: "ຈ່າຍແລ້ວ — ກຳລັງຫັກຄືນ", 4: "ຫັກຄືນຄົບແລ້ວ" };

const day = (date: unknown) => moment(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const period = (value: unknown) => moment(`${value}-01`).format("MM/YYYY");
const clock = (value: Date | null | undefined) => (value ? moment(value).utcOffset(7 * 60).format("HH:mm") : null);
const times = (inText: string | null, outText: string | null) =>
  inText && outText ? `${inText} – ${outText}` : inText ? `ເຂົ້າ ${inText}` : outText ? `ອອກ ${outText}` : "—";

/** ສິດຂອງຄົນທີ່ເອີ້ນ (ພະນັກງານ + ບັນຊີຜູ້ໃຊ້ທີ່ຜູກ) — ພະນັກງານ ແລະ ທີມ ອ່ານພ້ອມກັນ (ລະຫັດພະນັກງານຮູ້ຈາກ token / ບັນຊີ) */
const approverOf = async (req: Request) => {
  const known = await selfEmployeeId(req);
  // ຫົວໜ້າທີມ: ມີລູກທີມ ຫຼື ມີຄຳຂໍທີ່ເຄີຍລໍຕົນ (ປ່ຽນໂຄງຮ່າງພາຍຫຼັງກໍ່ຍັງເຫັນ)
  const [self, user, member, asked, askedOt, askedSwap, settings, features] = await Promise.all([
    selfEmployee(req),
    known ? accountOfEmployee(known) : null,
    known ? Employee.findOne({ where: { reports_to_id: known, work_status: WORKING }, attributes: ["_uuid"] }) : null,
    known ? LeaveRequest.findOne({ where: { lead_id: known }, attributes: ["_uuid"] }) : null,
    known ? otApproval.asked(known) : false,
    known ? swapApproval.asked(known) : false,
    loadPayrollSettings(),
    hrFeatures(),
  ]);
  if ("code" in self) return self;
  const me = Number(self.employee._uuid);
  const rights = Object.fromEntries(HR_KINDS.map((k) => [k, !!user && Number(user[APPROVAL_FLAGS[k]]) === 1])) as Record<Kind, boolean>;
  rights.team = !!member || !!asked;
  // OT / ແລກກະ: ຜູ້ມີສິດຂັ້ນສຸດທ້າຍ ຫຼື ຫົວໜ້າທີມ — ສະເພາະບໍລິສັດທີ່ເປີດໃຫ້ຂໍ OT / ໃຊ້ກະ
  const finalRight = !!user && Number(user.approve_overtime) === 1;
  rights.overtime = (finalRight || !!member || askedOt) && settings.ot_request_enabled;
  rights.swap = (finalRight || !!member || askedSwap) && features.useShifts;
  const branches = user ? readBranchScope(user.branch_scope) : null;
  const chain = { me, userId: user ? Number(user.user_uuid) : null, hr: finalRight, branches };
  return { me, user, rights, chain, branches };
};

const modelOf = (kind: Kind): any => (
  kind === "leave" || kind === "team" ? LeaveRequest : kind === "correction" ? AttendanceRequest : kind === "movement" ? EmployeeMovement
    : kind === "resign" ? Resignation : kind === "asset" ? AssetRequest : kind === "budget" ? BudgetRequest : SalaryAdvance
);

/** ສະຖານະທີ່ລໍຜູ້ອະນຸມັດ / ທີ່ຕັດສິນແລ້ວ (ສະເໜີງົບ: ລໍມີ 2 ແບບ, ຮ່າງບໍ່ສະແດງ) */
const waitingOf = (kind: Kind) => (kind === "budget" ? { [Op.in]: BR_WAITING } : PENDING);
const decidedOf = (kind: Kind) => (kind === "budget" ? DECIDED : { [Op.ne]: PENDING });

/** ຂັ້ນຫົວໜ້າທີມ: "ລໍຖ້າ" = ລໍຕົນ; ອະນຸມັດແລ້ວ = ສົ່ງຕໍ່ HR */
const isPending = (kind: Kind, r: any) => (kind === "team" ? Number(r.status) === PENDING && Number(r.lead_status) === LEAD_WAITING : Number(r.status) === PENDING);

/** ສະແກນຂອງມື້ທີ່ຂໍແກ້ (ພະນັກງານ|ວັນທີ → ແຖວ) — query ດຽວສຳລັບທຸກຄຳຂໍ */
const scansOf = async (rows: any[]) => {
  const scans = rows.length ? await Attendance.findAll({
    where: { [Op.or]: rows.map((r) => ({ employee_id: r.employee_id, work_date: r.work_date })) }, attributes: ["employee_id", "work_date", "check_in", "check_out", "parts"],
  }) : [];
  const byDay = new Map<string, Attendance>();
  for (const scan of scans) if (!byDay.has(`${scan.employee_id}|${scan.work_date}`)) byDay.set(`${scan.employee_id}|${scan.work_date}`, scan);
  return (r: any) => byDay.get(`${r.employee_id}|${r.work_date}`) ?? null;
};

/**
 * ຄຳຂໍ → ຮູບແບບດຽວກັນສຳລັບ app: ຫົວຂໍ້, ລາຍລະອຽດ (lines), ຄຳເຕືອນ (warn), ເຫດຜົນ, ຜົນການຕັດສິນ.
 * ຂໍ້ມູນເສີມ (ສິດວັນລາ, ສະແກນ, ເບີກຄ້າງ, ຊື່ໃນການເຄື່ອນໄຫວ) ອ່ານເທື່ອດຽວສຳລັບທຸກແຖວ
 */
const itemsOf = async (kind: Kind, rows: any[], me: number) => {
  if (kind === "budget") {
    const [cards, branchOf] = await Promise.all([budgetApproval(rows), branchNamer()]);
    return rows.map((row, index) => ({
      _uuid: row._uuid, kind, ...cards[index], locked: null, reason: row.reason ?? null, files: [...cards[index].budget.quotes ?? [], ...cards[index].budget.receipts ?? []],
      created_at: row.submittedAt ?? row.createdAt, reviewed_at: row.reviewedAt ?? null, review_note: row.review_note ?? null, reviewer: cards[index].budget.reviewer,
      person: approvalPerson(row.employee?.get({ plain: true }) ?? {}, branchOf),
    }));
  }
  const waiting = rows.filter((row) => isPending(kind, row));
  const leaveLike = kind === "leave" || kind === "team";
  const asked = waiting.filter((r) => leaveLike && r.leave_type_id);
  const [reviewers, balances, scanOf, owedOf, names, assetCats, branchOf] = await Promise.all([
    reviewerNames(rows.map((r) => Number(r.reviewedbyid) || 0)),
    asked.length ? leaveBalances(asked.map((r) => ({ employeeId: r.employee_id, year: String(r.start_date).slice(0, 4) }))) : null,
    kind === "correction" ? scansOf(waiting) : null,
    kind === "advance" ? advanceBalances(waiting.map((r) => r.employee_id)) : null,
    kind === "movement" ? movementNames(rows) : null,
    kind === "asset" ? assetCategories() : null,
    branchNamer(),
  ]);
  return Promise.all(rows.map(async (row) => {
    const r: any = row.get({ plain: true });
    /** ເງິນເບີກ / ເງິນເດືອນ ເປັນສະກຸນຂອງເງິນເບີກ (= ສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ, null = ກີບ) */
    const pay = kind === "advance" ? await currencyFx(r.currency_id) : BASE_FX;
    const money = (value: unknown) => moneyText(value, pay);
    const e = r.employee ?? {};
    const pending = isPending(kind, r);
    const lines: string[] = [];
    const warn: string[] = [];
    /** ລາພັກທີ່ຍັງລໍຫົວໜ້າທີມຄົນອື່ນ — app ສະແດງແຕ່ບໍ່ມີປຸ່ມ */
    let locked: string | null = null;
    let title = "";
    if (kind === "leave" || kind === "team") {
      title = r.type?.name ?? "ລາພັກ";
      lines.push(leaveSpanText(r));
      if (pending && r.leave_type_id) {
        // ສິດທີ່ເຫຼືອຂອງປະເພດນີ້ (ບໍ່ນັບຄຳຂໍນີ້) — ໃຫ້ຜູ້ອະນຸມັດເຫັນກ່ອນຕັດສິນ
        const balance = (await balances!(r.employee_id, String(r.start_date).slice(0, 4), r._uuid)).find((b) => b._uuid === r.leave_type_id);
        if (balance && balance.remaining !== null) {
          lines.push(`ສິດ${balance.name}ເຫຼືອ ${balance.remaining} ມື້`);
          if (leaveDaysOf(r) > balance.remaining) warn.push(`ເກີນສິດ ${leaveDaysOf(r) - balance.remaining} ມື້ — ອະນຸມັດແລ້ວຈະເປັນ ${balance.paid ? "ໄດ້ເງິນເດືອນຕາມປະເພດ" : "ບໍ່ໄດ້ເງິນເດືອນ"}`);
        }
      }
      if (kind === "team") {
        if (Number(r.lead_status) === LEAD_APPROVED) {
          lines.push(Number(r.status) === PENDING ? "ສົ່ງຕໍ່ HR ແລ້ວ — ລໍ HR ອະນຸມັດ" : Number(r.status) === 2 ? "HR ອະນຸມັດແລ້ວ" : Number(r.status) === 3 ? "HR ບໍ່ອະນຸມັດ" : "ພະນັກງານຍົກເລີກ");
        }
      } else {
        if (pending && Number(r.lead_status) === LEAD_WAITING) {
          if (Number(r.lead_id) === me) lines.push("ທ່ານເປັນຫົວໜ້າທີມຂອງຄົນນີ້ — ອະນຸມັດເທື່ອດຽວ ໄດ້ທັງຂັ້ນຫົວໜ້າ ແລະ HR");
          else locked = `ລໍຫົວໜ້າທີມ${r.lead ? ` (${fullName(r.lead)})` : ""} ອະນຸມັດກ່ອນ`;
        }
        if (Number(r.lead_status) === LEAD_APPROVED) lines.push(`✓ ຫົວໜ້າທີມ${r.lead ? ` (${fullName(r.lead)})` : ""} ອະນຸມັດແລ້ວ${r.lead_note ? `: ${r.lead_note}` : ""}`);
        if (Number(r.lead_status) === LEAD_REJECTED) lines.push(`ຫົວໜ້າທີມ${r.lead ? ` (${fullName(r.lead)})` : ""} ບໍ່ອະນຸມັດ`);
        if (!pending) lines.push(Number(r.leave_type) === 2 ? "ໄດ້ເງິນເດືອນ" : "ບໍ່ໄດ້ເງິນເດືອນ");
      }
    } else if (kind === "correction") {
      title = `ລືມສະແກນ ${day(r.work_date)}`;
      // ມື້ຫຼາຍຊ່ວງ (ກະແບ່ງ / ກະເພີ່ມ): ຂໍແກ້ສະເພາະ 1 ຊ່ວງ — ບອກຊ່ວງ ແລະ ເວລາທີ່ສະແກນໄວ້ຂອງຊ່ວງນັ້ນ
      const part = r.part === null || r.part === undefined ? null : Number(r.part);
      const parts = part === null ? null : partsOfRow(scanOf ? scanOf(r) : null);
      if (part !== null) lines.push(parts?.[part] ? partLabel(parts, part) : `ຊ່ວງ ${part + 1}`);
      lines.push(`ຂໍ: ${times(r.check_in, r.check_out)}`);
      if (pending) {
        const scan = scanOf!(r);
        const recorded = parts?.[part!];
        lines.push(`ສະແກນໄວ້: ${recorded ? times(clock(recorded.in ? new Date(recorded.in) : null), clock(recorded.out ? new Date(recorded.out) : null)) : times(clock(scan?.check_in), clock(scan?.check_out))}`);
      }
    } else if (kind === "movement") {
      // ຜູ້ມີສິດອະນຸມັດເຫັນເງິນເດືອນທີ່ຈະປ່ຽນ (ຕ້ອງໃຊ້ຕັດສິນ)
      title = movementTitle(row);
      lines.push(...(await movementLines(row, true, names!)));
      if (r.decision_no) lines.push(`ເລກທີ: ${r.decision_no}`);
      if (!pending && Number(r.status) === 2) lines.push("ອະນຸມັດແລ້ວ — ລໍວັນມີຜົນ");
    } else if (kind === "resign") {
      // ຜູ້ມີສິດອະນຸມັດເຫັນເງິນຊົດເຊີຍ (ຕ້ອງໃຊ້ຕັດສິນ)
      title = resignTitle(r);
      lines.push(...(await resignLines(row)));
      if (!pending && Number(r.status) === 2) lines.push("ອະນຸມັດແລ້ວ — ລໍມື້ສຸດທ້າຍ");
      if (!pending && Number(r.status) === 5) lines.push("ອອກແລ້ວ");
    } else if (kind === "asset") {
      title = assetRequestTitle(r);
      lines.push(...assetRequestLines(r, assetCats!));
    } else {
      title = `ເບີກເງິນ ${money(r.amount)}`;
      lines.push(`ຜ່ອນ ${r.installments} ເດືອນ · ຫັກ ${money(r.monthly_deduction)}/ເດືອນ · ເລີ່ມ ${period(r.start_period)}`);
      if (pending) {
        lines.push(`ເງິນເດືອນພື້ນຖານ ${money(e.basic_salary)}`);
        const owed = owedOf!(r.employee_id);
        if (owed > 0) warn.push(`ຍັງຄ້າງເບີກເກົ່າ ${money(owed)}`);
      } else if (ADVANCE_STATES[Number(r.status)]) {
        lines.push(ADVANCE_STATES[Number(r.status)]);
      }
    }
    // ລາພັກລູກທີມ: ສະຖານະ / ໝາຍເຫດ / ເວລາ = ຂອງການຕັດສິນຂັ້ນຫົວໜ້າ
    const team = kind === "team";
    return {
      _uuid: r._uuid,
      kind,
      state: team
        ? (pending ? "pending" : Number(r.lead_status) === LEAD_APPROVED ? "approved" : Number(r.lead_status) === LEAD_REJECTED ? "rejected" : stateOf("leave", Number(r.status)))
        : stateOf(kind, Number(r.status)),
      title,
      lines,
      warn,
      locked,
      reason: r.reason ?? null,
      // ໃບລາທີ່ແນບ (ລາພັກ) — app ເປີດຜ່ານ GET /leave/me/file/:id (ຜູ້ມີສິດອະນຸມັດລາພັກເປີດໄດ້)
      files: (r.files ?? []).map((f: any) => ({ _uuid: f._uuid, original_name: f.original_name, mime_type: f.mime_type, file_size: f.file_size })),
      created_at: r.createdAt,
      reviewed_at: team ? r.lead_at ?? null : r.reviewedAt ?? null,
      review_note: team ? r.lead_note ?? null : r.review_note ?? null,
      reviewer: team ? (r.lead ? fullName(r.lead) : null) : reviewers.get(Number(r.reviewedbyid)) ?? null,
      person: approvalPerson(e, branchOf),
    };
  }));
};

/**
 * GET /approve/me — ສິດຂອງຂ້ອຍ + ຈຳນວນຄຳຂໍທີ່ລໍຖ້າ (ບໍ່ລວມຂອງຕົນເອງ); ບໍ່ມີສິດ = ທຸກອັນ false.
 * budget = ສະເໜີງົບຂອງຂ້ອຍ: ສະແດງເມນູບໍ (ສະເໜີໄດ້ ຫຼື ເຄີຍມີໃບ) + ຈຳນວນໃບທີ່ຕ້ອງສະຫຼຸບການໃຊ້ (ໜ້າຈໍຫຼັກຂອງ app ແລະ ເວັບ ອ່ານຈາກນີ້ ບໍ່ຕ້ອງຖາມແຍກ)
 */
export const getMyApprovals = async (req: Request, res: Response) => {
  try {
    const who = await approverOf(req);
    if ("code" in who) {
      res.status(who.code).json({ message: who.message });
      return;
    }
    const pending = Object.fromEntries(await Promise.all(KINDS.map(async (kind) => [
      kind,
      !who.rights[kind]
        ? 0
        : isChain(kind)
          ? await CHAINS[kind].count(who.chain)
          : kind === "team"
          ? await LeaveRequest.count({ where: { lead_id: who.me, status: PENDING, lead_status: LEAD_WAITING } })
          : await runInBranches(who.branches, () => modelOf(kind).count({ where: { status: waitingOf(kind), employee_id: { [Op.ne]: who.me }, ...(kind === "leave" ? notWaitingLead : {}) } })),
    ])));
    res.status(200).json({ rights: who.rights, pending, budget: await myBudgetMenu(who.me) });
  } catch (error) {
    sendError(res, error, "Error getting my approvals");
  }
};

/** GET /approve/me/:kind — ລໍຖ້າອະນຸມັດ (ເກົ່າສຸດກ່ອນ) + ທີ່ຕັດສິນແລ້ວໃນ 30 ມື້ (ໃໝ່ສຸດກ່ອນ) */
export const getMyApprovalList = async (req: Request<{ kind: string }>, res: Response) => {
  try {
    const kind = req.params.kind as Kind;
    if (!KINDS.includes(kind)) {
      res.status(404).json({ message: "ບໍ່ພົບປະເພດຄຳຂໍ" });
      return;
    }
    const who = await approverOf(req);
    if ("code" in who) {
      res.status(who.code).json({ message: who.message });
      return;
    }
    if (!who.rights[kind]) {
      res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍປະເພດນີ້" });
      return;
    }
    if (isChain(kind)) {
      res.status(200).json(await CHAINS[kind].list(who.chain));
      return;
    }
    const model = modelOf(kind);
    const leaveLike = kind === "leave" || kind === "team";
    const include = [personInclude, ...(leaveLike ? [{ model: LeaveType, as: "type", attributes: ["name"] }, leaveFileInclude, leadInclude] : []), ...(kind === "budget" ? partsInclude : [])];
    const notMine = { employee_id: { [Op.ne]: who.me } };
    const since = moment().subtract(HISTORY_DAYS, "days").toDate();
    // ລາພັກລູກທີມ: ລໍຕົນ / ທີ່ຕົນຕັດສິນແລ້ວໃນ 30 ມື້; ລາພັກ (HR): ທຸກຄຳຂໍ (ທີ່ລໍຫົວໜ້າທີມ = locked)
    const pendingWhere = kind === "team"
      ? { lead_id: who.me, status: PENDING, lead_status: LEAD_WAITING }
      : { ...notMine, status: waitingOf(kind) };
    const recentWhere = kind === "team"
      ? { lead_id: who.me, lead_status: { [Op.in]: [LEAD_APPROVED, LEAD_REJECTED] }, lead_at: { [Op.gte]: since } }
      : { ...notMine, status: decidedOf(kind), updatedAt: { [Op.gte]: since } };
    const [pending, recent] = await runInBranches(kind === "team" ? null : who.branches, () => Promise.all([
      model.findAll({ where: pendingWhere, include, order: [["createdAt", "ASC"], ["_uuid", "ASC"]] }),
      model.findAll({
        where: recentWhere,
        include,
        order: [[kind === "team" ? "lead_at" : "updatedAt", "DESC"], ["_uuid", "DESC"]],
        limit: HISTORY_LIMIT,
      }),
    ]));
    res.status(200).json({ pending: await itemsOf(kind, pending, who.me), recent: await itemsOf(kind, recent, who.me) });
  } catch (error) {
    sendError(res, error, "Error getting approval list");
  }
};

type Handler = (req: any, res: Response) => Promise<unknown>;
const HANDLERS: Record<SimpleKind, { approve: Handler; reject: Handler; return?: Handler }> = {
  leave: { approve: approveLeave, reject: rejectLeave },
  correction: { approve: approveCorrection, reject: rejectCorrection },
  advance: { approve: approveAdvance, reject: rejectAdvance },
  movement: { approve: approveMovement, reject: rejectMovement },
  resign: { approve: approveResignation, reject: rejectResignation },
  asset: { approve: approveAssetRequest, reject: rejectAssetRequest },
  budget: { approve: approveBudgetRequest, reject: rejectBudgetRequest, return: returnBudgetRequest },
};

/** PUT /approve/me/:kind/:id/:action (approve | reject | return ສະເພາະສະເໜີງົບ) { note? } — ຂັ້ນຕອນດຽວກັບເວັບ; app ສົ່ງແຕ່ໝາຍເຫດ (ປະເພດ / ຈຳນວນເງິນ ຕາມຄຳຂໍ) */
export const decideMyApproval = async (req: Request<{ kind: string; id: string; action: string }>, res: Response) => {
  try {
    const kind = req.params.kind as Kind;
    const action = req.params.action as "approve" | "reject" | "return";
    if (!KINDS.includes(kind) || !(["approve", "reject"].includes(action) || (action === "return" && kind === "budget"))) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳສັ່ງ" });
      return;
    }
    const who = await approverOf(req);
    if ("code" in who) {
      res.status(who.code).json({ message: who.message });
      return;
    }
    if (isChain(kind)) {
      if (!who.rights[kind]) {
        res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍປະເພດນີ້" });
        return;
      }
      const note = String(req.body?.note ?? "").trim().slice(0, 255) || null;
      const result = await CHAINS[kind].decide(Number(decodeId(req)) || 0, who.chain, action === "approve", note);
      res.status(result.code).json({ message: result.message });
      return;
    }
    // ຫົວໜ້າທີມ: ກວດວ່າຄຳຂໍລໍຕົນຢູ່ (ໃນ decideLeaveAsLead) — ບໍ່ຕ້ອງມີບັນຊີຜູ້ໃຊ້
    if (kind === "team") {
      // ຫົວໜ້າທີມທີ່ມີສິດອະນຸມັດລາພັກ (HR) ນຳ: ອະນຸມັດເທື່ອດຽວ = ທັງສອງຂັ້ນ (ຂັ້ນຕອນຂອງ HR)
      const row: any = action === "approve" && who.rights.leave && who.user
        ? await runInBranches(who.branches, () => LeaveRequest.findByPk(decodeId(req), { attributes: ["_uuid", "employee_id", "status", "lead_id", "lead_status"] }))
        : null;
      if (row && Number(row.lead_id) === who.me && Number(row.lead_status) === LEAD_WAITING && Number(row.status) === PENDING && Number(row.employee_id) !== who.me) {
        (req as any).user = { ...(req as any).user, sub: who.user!.user_uuid };
        (req as any).leadSelf = who.me;
        req.body = { note: req.body?.note };
        await HANDLERS.leave.approve(req, res);
        return;
      }
      const note = String(req.body?.note ?? "").trim().slice(0, 255) || null;
      await decideLeaveAsLead(Number(decodeId(req)) || 0, who.me, action === "approve", note, res);
      return;
    }
    if (!who.rights[kind] || !who.user) {
      res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍປະເພດນີ້" });
      return;
    }
    // ຄຳຂໍນອກສາຂາທີ່ຄຸມ = ບໍ່ພົບ
    const row: any = await runInBranches(who.branches, () => modelOf(kind).findByPk(decodeId(req), { attributes: ["_uuid", "employee_id"] }));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
      return;
    }
    if (Number(row.employee_id) === who.me) {
      res.status(403).json({ message: "ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນ ຫຼື HR ເປັນຜູ້ອະນຸມັດ" });
      return;
    }
    // ຜູ້ອະນຸມັດ = ບັນຊີຜູ້ໃຊ້ທີ່ຜູກ (reviewedbyid / ຜູ້ບັນທຶກເວລາ) ຄືກັບອະນຸມັດໃນເວັບ
    (req as any).user = { ...(req as any).user, sub: who.user.user_uuid };
    // ລາພັກທີ່ລໍຂ້ອຍເປັນຫົວໜ້າທີມ = ຜ່ານທັງສອງຂັ້ນ (ລໍຫົວໜ້າຄົນອື່ນ = ຍັງບລັອກ)
    (req as any).leadSelf = who.me;
    req.body = { note: req.body?.note };
    await HANDLERS[kind as SimpleKind][action]!(req, res);
  } catch (error) {
    sendError(res, error, "Error deciding approval");
  }
};
