import { Op } from "sequelize";
import Users from "../../models/userModel";
import Employee from "../../models/employee";
import { notify } from "./notificationController";
import { WORKING } from "./workCalendar";
import { inBranches, readBranchScope } from "../../utils/branchScope";
import { acrossBranches } from "../../utils/tenant";

/**
 * ຜູ້ອະນຸມັດຜ່ານ app — ພະນັກງານທີ່ຜູກກັບບັນຊີຜູ້ໃຊ້ (tbl_users.employee_id) ແລະ HR ຕິກໃຫ້ສິດແຕ່ລະປະເພດ.
 * ແຍກໄຟລ໌ຈາກ approvalController (ທີ່ເອີ້ນ leave / correction / advance controller) ເພື່ອບໍ່ໃຫ້ import ວົນກັນ
 */
export type ApprovalKind = "leave" | "correction" | "advance" | "movement" | "resign" | "asset" | "overtime" | "swap" | "budget";

/** ການລາອອກ (resign) ໃຊ້ສິດດຽວກັບການເຄື່ອນໄຫວພະນັກງານ; ຄຳຂໍ OT ແລະ ແລກກະ ໃຊ້ສິດດຽວກັນ */
export const APPROVAL_FLAGS: Record<ApprovalKind, "approve_leave" | "approve_correction" | "approve_advance" | "approve_movement" | "approve_asset" | "approve_overtime" | "approve_budget"> = {
  leave: "approve_leave",
  correction: "approve_correction",
  advance: "approve_advance",
  movement: "approve_movement",
  resign: "approve_movement",
  asset: "approve_asset",
  overtime: "approve_overtime",
  swap: "approve_overtime",
  budget: "approve_budget",
};

/** ພະນັກງານທີ່ອະນຸມັດປະເພດນີ້ໄດ້ (ບັນຊີໃຊ້ງານຢູ່ + ພະນັກງານຍັງເຮັດວຽກ) — ຫົວໜ້າສາຂາ ສະເພາະຄຳຂໍຂອງສາຂາທີ່ຄຸມ (branchId ຂອງຜູ້ຂໍ) */
export const approverIds = async (kind: ApprovalKind, branchId: number | null) => {
  const users = await Users.findAll({
    where: { [APPROVAL_FLAGS[kind]]: 1, status: 1, employee_id: { [Op.ne]: null } },
    attributes: ["employee_id", "branch_scope"],
    include: [{ model: Employee, as: "employee", attributes: ["_uuid"], where: { work_status: WORKING }, required: true }],
  });
  return [...new Set(users.filter((u) => inBranches(readBranchScope(u.branch_scope), branchId)).map((u) => Number(u.employee_id)))];
};

/**
 * ຄຳຂໍໃໝ່ຈາກ app → ແຈ້ງເຕືອນມືຖືຂອງຜູ້ມີສິດອະນຸມັດ (ບໍ່ລວມຜູ້ຂໍເອງ); ref "approve:<kind>:<id>" — app ເປີດໜ້າອະນຸມັດ.
 * ສົ່ງບໍ່ໄດ້ ບໍ່ໃຫ້ການສົ່ງຄຳຂໍລົ້ມ
 */
export const notifyApprovers = async (kind: ApprovalKind, requesterId: number, requestId: number, title: string, body: string) => {
  try {
    const requester = await acrossBranches(() => Employee.findByPk(requesterId, { attributes: ["_uuid", "branch_id"] }));
    const ids = (await approverIds(kind, requester?.branch_id ?? null)).filter((id) => id !== requesterId);
    if (!ids.length) return;
    await notify(ids.map((employee_id) => ({
      employee_id,
      type: "approval",
      title,
      body: body.slice(0, 500),
      ref: `approve:${kind}:${requestId}`,
      createdbyid: null,
      push: true,
    })));
  } catch (error) {
    console.error("notifyApprovers", error);
  }
};

/**
 * ຫົວໜ້າທີມທີ່ຕ້ອງອະນຸມັດຄຳຂໍຂອງ [employee] ກ່ອນ HR (ລາພັກ, OT, ແລກກະ): ຫົວໜ້າສາຍງານ (ຍັງເຮັດວຽກຢູ່) — ສະເພາະລູກທີມ.
 * ຜູ້ຂໍມີລູກທີມເອງ (ເປັນຫົວໜ້າທີມ) ຫຼື ບໍ່ມີຫົວໜ້າສາຍງານ = null (HR ເລີຍ)
 */
export const teamLeadOf = (employee: Pick<Employee, "_uuid" | "reports_to_id">) => acrossBranches(() => findTeamLead(employee));

const findTeamLead = async (employee: Pick<Employee, "_uuid" | "reports_to_id">) => {
  const bossId = Number(employee.reports_to_id) || 0;
  if (!bossId || bossId === Number(employee._uuid)) return null;
  const team = await Employee.count({ where: { reports_to_id: employee._uuid, work_status: WORKING } });
  if (team > 0) return null;
  return Employee.findOne({ where: { _uuid: bossId, work_status: WORKING }, attributes: ["_uuid", "first_name", "last_name"] });
};

/** "ຊື່ ນາມສະກຸນ" ຂອງພະນັກງານ */
export const fullName = (e: { first_name?: string | null; last_name?: string | null } | null | undefined) =>
  [e?.first_name, e?.last_name].filter(Boolean).join(" ");
