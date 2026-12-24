import moment from "moment";
import { Op } from "sequelize";
import Users from "../../models/userModel";
import Employee from "../../models/employee";
import Department from "../../models/department";
import Position from "../../models/position";
import { fullName } from "./approvers";
import { profileUrl } from "./hrHelpers";
import { inBranches, ofBranches } from "../../utils/branchScope";
import type { branchNamer } from "./branchView";

/**
 * ຂັ້ນຕອນຂອງຄຳຂໍ OT ແລະ ຄຳຂໍແລກກະ (ໃຊ້ຮ່ວມກັນ): [ເພື່ອນຕອບຮັບ — ແລກກະ] → ຫົວໜ້າທີມ (ຄືລາພັກ) → ຜູ້ມີສິດ approve_overtime (app) / HR (ເວັບ).
 * status: 1 ລໍຖ້າ, 2 ອະນຸມັດ, 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ. lead_status: 1 ລໍຫົວໜ້າ, 2 ຫົວໜ້າອະນຸມັດ, 3 ຫົວໜ້າບໍ່ອະນຸມັດ, null = HR ເລີຍ.
 * partner_status (ແລກກະ): 1 ລໍເພື່ອນ, 2 ເພື່ອນຮັບ, 3 ເພື່ອນບໍ່ຮັບ
 */
export const REQ_PENDING = 1;
export const REQ_APPROVED = 2;
export const REQ_REJECTED = 3;
export const REQ_CANCELLED = 4;
export const REQ_STATUSES = [REQ_PENDING, REQ_APPROVED, REQ_REJECTED, REQ_CANCELLED];

export const LEAD_WAITING = 1;
export const LEAD_APPROVED = 2;
export const LEAD_REJECTED = 3;

export const PARTNER_WAITING = 1;
export const PARTNER_ACCEPTED = 2;
export const PARTNER_DECLINED = 3;

export type ChainRow = {
  status: number;
  lead_id?: number | null;
  lead_status?: number | null;
  partner_status?: number | null;
  lead?: { first_name?: string | null; last_name?: string | null } | null;
};

/** ຂັ້ນທີ່ຄຳຂໍລໍຢູ່: partner ລໍເພື່ອນ, lead ລໍຫົວໜ້າທີມ, hr ລໍຜູ້ອະນຸມັດສຸດທ້າຍ, done ຕັດສິນແລ້ວ */
export type Stage = "partner" | "lead" | "hr" | "done";
export const stageOf = (row: ChainRow): Stage => {
  if (Number(row.status) !== REQ_PENDING) return "done";
  if (row.partner_status !== undefined && row.partner_status !== null && Number(row.partner_status) === PARTNER_WAITING) return "partner";
  if (Number(row.lead_status) === LEAD_WAITING) return "lead";
  return "hr";
};

/** ຂັ້ນທີ່ HR ຕັດສິນໄດ້ = ບໍ່ລໍຫົວໜ້າທີມ */
export const notWaitingLead = { [Op.or]: [{ lead_status: null }, { lead_status: { [Op.ne]: LEAD_WAITING } }] };

const leadName = (row: ChainRow) => (row.lead ? fullName(row.lead) : "");

/** ຂໍ້ຄວາມສະຖານະສັ້ນ (ຜູ້ຂໍ / ໜ້າ HR) — ຄຳຂໍທີ່ຕັດສິນແລ້ວ ໃຊ້ຊື່ສະຖານະ */
export const stageText = (row: ChainRow, partnerName?: string | null) => {
  const stage = stageOf(row);
  if (stage === "partner") return `ລໍ${partnerName ? ` ${partnerName}` : "ເພື່ອນ"} ຕອບຮັບ`;
  if (stage === "lead") return `ລໍຫົວໜ້າທີມ${leadName(row) ? ` (${leadName(row)})` : ""} ອະນຸມັດ`;
  if (stage === "hr") return Number(row.lead_status) === LEAD_APPROVED ? "ຫົວໜ້າທີມອະນຸມັດແລ້ວ — ລໍ HR ອະນຸມັດ" : "ລໍ HR ອະນຸມັດ";
  const status = Number(row.status);
  if (status === REQ_APPROVED) return "ອະນຸມັດແລ້ວ";
  if (status === REQ_CANCELLED) return "ຍົກເລີກແລ້ວ";
  if (row.partner_status !== undefined && Number(row.partner_status) === PARTNER_DECLINED) return `${partnerName ?? "ເພື່ອນ"} ບໍ່ຮັບ`;
  if (Number(row.lead_status) === LEAD_REJECTED) return "ຫົວໜ້າທີມບໍ່ອະນຸມັດ";
  return "ບໍ່ອະນຸມັດ";
};

/** ພະນັກງານທີ່ຕິດມາກັບຄຳຂໍ (ຊື່, ພະແນກ, ຕຳແໜ່ງ, ຮູບ) */
export const chainPersonInclude = (as: string) => ({
  model: Employee,
  as,
  attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id"],
  include: [
    { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
    { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
  ],
});
export const chainLeadInclude = { model: Employee, as: "lead", attributes: ["_uuid", "first_name", "last_name"] };

/** ພະນັກງານ → ຮູບແບບດຽວກັບໜ້າ HR ອື່ນ (EmployeeRef + ພະແນກ + ຕຳແໜ່ງ) */
export const chainPerson = (e: any) => (e ? {
  _uuid: e._uuid,
  emp_code: e.emp_code,
  first_name: e.first_name,
  last_name: e.last_name,
  profile_url: profileUrl(e.profile),
  department: e.department ? { _uuid: e.department._uuid, depart_name: e.department.depart_name } : null,
  position: e.position ? { _uuid: e.position._uuid, position_name: e.position.position_name } : null,
  branch_id: e.branch_id ?? null,
} : null);

/** ຜູ້ຂໍໃນລາຍການອະນຸມັດຂອງ app (ທຸກປະເພດຄຳຂໍ); branchOf = branchView.branchNamer */
export const approvalPerson = (e: any, branchOf: Awaited<ReturnType<typeof branchNamer>>) => ({
  _uuid: e._uuid,
  emp_code: e.emp_code,
  name: fullName(e),
  profile_url: profileUrl(e.profile),
  department: e.department?.depart_name ?? null,
  position: e.position?.position_name ?? null,
  branch: branchOf(e.branch_id)?.name ?? null,
});

/** ຊື່ຜູ້ອະນຸມັດ (ຊື່ພະນັກງານທີ່ຜູກ ຫຼື ຊື່ບັນຊີ) */
export const reviewerNames = async (ids: unknown[]) => {
  const unique = [...new Set(ids.map(Number).filter((id) => id > 0))];
  if (!unique.length) return new Map<number, string>();
  const users = await Users.findAll({
    where: { user_uuid: { [Op.in]: unique } },
    attributes: ["user_uuid", "user_name"],
    include: [{ model: Employee, as: "employee", attributes: ["first_name", "last_name"] }],
  });
  return new Map(users.map((u: any) => [Number(u.user_uuid), fullName(u.employee) || u.user_name]));
};

export const dayText = (date: unknown) => moment(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
export const textOf = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;

/** ຄົນທີ່ກຳລັງອະນຸມັດຜ່ານ app: ລະຫັດພະນັກງານ, ບັນຊີທີ່ຜູກ (null = ບໍ່ມີ), ມີສິດຂັ້ນສຸດທ້າຍ (approve_overtime) ບໍ່ */
export type ChainWho = {
  me: number;
  userId: number | null;
  hr: boolean;
  /** ສາຂາທີ່ສິດຂັ້ນສຸດທ້າຍຄຸມ (null = ທຸກສາຂາ) — ຂັ້ນຫົວໜ້າທີມ ບໍ່ຂຶ້ນກັບສາຂາ */
  branches: number[] | null;
};

/** ສິດຂັ້ນສຸດທ້າຍຂອງຄົນນີ້ ສຳລັບຄຳຂໍນີ້ — ຜູ້ຂໍຢູ່ນອກສາຂາທີ່ຄຸມ = ບໍ່ມີ (ເຫຼືອແຕ່ຂັ້ນຫົວໜ້າທີມ) */
export const whoFor = (who: ChainWho, row: { employee?: { branch_id?: number | null } | null }): ChainWho =>
  (who.hr && !inBranches(who.branches, row.employee?.branch_id) ? { ...who, hr: false } : who);

const HISTORY_DAYS = 30;
const HISTORY_LIMIT = 30;

/**
 * ລາຍການອະນຸມັດຂອງ app (ຂັ້ນຫົວໜ້າທີມ + ຂັ້ນສຸດທ້າຍ ໃນລາຍການດຽວ): ລໍຂ້ອຍເປັນຫົວໜ້າທີມ ຫຼື (ມີສິດ) ທຸກຄຳຂໍທີ່ບໍ່ແມ່ນຂອງຂ້ອຍ —
 * ທີ່ລໍເພື່ອນ / ລໍຫົວໜ້າທີມຄົນອື່ນ = locked. ແລກກະ: ເພື່ອນທີ່ເປັນຜູ້ອະນຸມັດ ບໍ່ເຫັນຄຳຂໍຂອງຕົນ (ຕອບຢູ່ໜ້າແລກກະ)
 */
export const chainQueries = (who: ChainWho, withPartner: boolean) => {
  const notMine = { employee_id: { [Op.ne]: who.me }, ...(withPartner ? { partner_id: { [Op.ne]: who.me } } : {}) };
  /** ຂັ້ນສຸດທ້າຍ: ຄຳຂໍຂອງຄົນອື່ນ ໃນສາຂາທີ່ຄຸມ (employee_id ມີສອງເງື່ອນໄຂ → [Op.and]) */
  const forHr = { [Op.and]: [notMine, ofBranches(who.branches)] };
  const ready = withPartner ? { partner_status: PARTNER_ACCEPTED } : {};
  const leadWaiting = { lead_id: who.me, status: REQ_PENDING, lead_status: LEAD_WAITING, ...ready };
  const since = moment().subtract(HISTORY_DAYS, "days").toDate();
  return {
    /** ຈຳນວນທີ່ຂ້ອຍຕັດສິນໄດ້ດຽວນີ້ */
    countWheres: [leadWaiting, ...(who.hr ? [{ ...forHr, status: REQ_PENDING, ...ready, ...notWaitingLead }] : [])],
    pendingWhere: who.hr ? { [Op.or]: [leadWaiting, { ...forHr, status: REQ_PENDING }] } : leadWaiting,
    recentWhere: {
      updatedAt: { [Op.gte]: since },
      [Op.or]: [
        { lead_id: who.me, lead_status: { [Op.in]: [LEAD_APPROVED, LEAD_REJECTED] } },
        ...(who.hr ? [{ ...forHr, status: { [Op.ne]: REQ_PENDING } }] : []),
      ],
    },
    limit: HISTORY_LIMIT,
  };
};

/** ຄຳຂໍນີ້ຂ້ອຍຕັດສິນໄດ້ບໍ່ (app) — ຂໍ້ຄວາມ = ເປັນຫຍັງບໍ່ໄດ້ (app ສະແດງແຕ່ບໍ່ມີປຸ່ມ) */
export const lockedFor = (row: ChainRow & { employee_id: number; partner_id?: number }, who: ChainWho, partnerName?: string | null) => {
  const stage = stageOf(row);
  if (stage === "done") return null;
  if (stage === "partner") return `ລໍ${partnerName ? ` ${partnerName}` : "ເພື່ອນ"} ຕອບຮັບກ່ອນ`;
  if (stage === "lead") return Number(row.lead_id) === who.me ? null : `ລໍຫົວໜ້າທີມ${leadName(row) ? ` (${leadName(row)})` : ""} ອະນຸມັດກ່ອນ`;
  return who.hr ? null : "ລໍ HR ອະນຸມັດ";
};

/** ສະຖານະສຳລັບ app: ຂັ້ນຫົວໜ້າທີມທີ່ຂ້ອຍຕັດສິນແລ້ວ ແຕ່ຍັງລໍ HR = approved (ສ່ວນຂອງຂ້ອຍແລ້ວ) */
export const chainState = (row: ChainRow, who: ChainWho) => {
  const status = Number(row.status);
  if (status === REQ_PENDING) {
    if (Number(row.lead_id) === who.me && Number(row.lead_status) === LEAD_APPROVED && !who.hr) return "approved";
    return "pending";
  }
  if (Number(row.lead_id) === who.me && Number(row.lead_status) === LEAD_REJECTED) return "rejected";
  return status === REQ_APPROVED ? "approved" : status === REQ_REJECTED ? "rejected" : "cancelled";
};
