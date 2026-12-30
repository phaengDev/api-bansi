import { hasPermission, type PermissionFlag } from "../middleware/permission";
import { branchesOf } from "../middleware/branchAccess";
import { readBranchScope } from "../utils/branchScope";
import Employee from "../models/employee";
import { USER_TYPE } from "../models/typeUserModel";
import { accountOfEmployee, type Account } from "../queries/session";
import { allowedMenusOf, readMenuAccess } from "./menuController";

/**
 * ຫົວໜ້າສາຂາ ກັບບັນຊີຜູ້ໃຊ້: ສ້າງ / ແກ້ / ປິດ / ຕັ້ງລະຫັດ / ລຶບ ໄດ້ສະເພາະບັນຊີທີ່ຜູກກັບພະນັກງານຂອງສາຂາຕົນເອງ ແລະ
 * ໃຫ້ສິດໄດ້ບໍ່ເກີນສິດຂອງຕົນເອງ (ສາຂາ, ເພີ່ມ/ແກ້/ລຶບ, ອະນຸມັດຜ່ານແອັບ, ເມນູ) ແລະ ສະເພາະປະເພດ ຜູ້ໃຊ້ທົ່ວໄປ — ບໍ່ດັ່ງນັ້ນ ຈະສ້າງບັນຊີ ຫຼື
 * ຕັ້ງລະຫັດບັນຊີທີ່ໃຫຍ່ກວ່າຕົນເອງ ແລ້ວເຂົ້າໃຊ້ແທນໄດ້. ຜູ້ດູແລລະບົບ (branch_scope NULL) ບໍ່ຜ່ານກົດນີ້
 */
export const USER_FLAGS = ["creates", "updates", "deletes"] as const;
export const USER_APPROVALS = ["approve_leave", "approve_correction", "approve_advance", "approve_movement", "approve_asset", "approve_overtime", "approve_budget"] as const;

type Rights = Partial<Record<PermissionFlag, unknown> & Record<(typeof USER_APPROVALS)[number], unknown>> & {
  type_user?: unknown;
  branch_scope?: unknown;
  menu_access?: unknown;
  crm_director?: unknown;
};

/** ຜູ້ເອີ້ນທີ່ເປັນບັນຊີຂອງສາຂາ — ສາຂາ ແລະ ເມນູທີ່ໃຫ້ຕໍ່ໄດ້ */
export type BranchActor = { account: Account; branches: number[]; menuIds: number[] };

/** null = ບໍ່ແມ່ນບັນຊີຂອງສາຂາ (ບໍ່ຈຳກັດ) */
export const branchActor = async (account: Account | null): Promise<BranchActor | null> => {
  const branches = branchesOf(account);
  if (!account || !branches) return null;
  const { menus } = await allowedMenusOf(account.user_uuid);
  return { account, branches, menuIds: menus.map((menu) => Number(menu._uuid)) };
};

/** ສິດຊຸດນີ້ ບໍ່ເກີນສິດຂອງຫົວໜ້າສາຂາບໍ (ສາຂາ NULL = ທຸກສາຂາ → ເກີນ) */
const withinActor = (actor: BranchActor, rights: Rights) => {
  const scope = readBranchScope(rights.branch_scope);
  const menus = readMenuAccess(rights.menu_access);
  return !!scope && scope.every((id) => actor.branches.includes(id))
    // NULL ຂອງບັນຊີສາຂາ = ທຸກເມນູທີ່ຫົວໜ້າສາຂາເປີດໄດ້
    && (menus ? menus.every((id) => actor.menuIds.includes(id)) : readMenuAccess(actor.account.menu_access) === null)
    && USER_FLAGS.every((flag) => Number(rights[flag]) !== 1 || hasPermission(actor.account, flag))
    && USER_APPROVALS.every((flag) => Number(rights[flag]) !== 1 || Number(actor.account[flag]) === 1)
    // ຜູ້ອຳນວຍການຝ່າຍຂາຍ ເຫັນໃບທັງບໍລິສັດ = ໃຫຍ່ກວ່າສາຂາ
    && Number(rights.crm_director) !== 1
    // ຫົວໜ້າສາຂາຄົນອື່ນ ແລະ ຜູ້ດູແລລະບົບ = ໃຫຍ່ກວ່າ
    && Number(rights.type_user) === USER_TYPE.general;
};

/** ພະນັກງານຂອງສາຂາຕົນເອງ (Employee ຖືກກັ່ນຕາມ context ຂອງ request) */
const isOwnEmployee = async (employeeId: unknown) => !!Number(employeeId) && (await Employee.count({ where: { _uuid: Number(employeeId) } })) > 0;

export type ManagedUser = Rights & { user_uuid: number; employee_id?: number | null };

/** ຈັດການບັນຊີນີ້ໄດ້ບໍ: ບໍ່ແມ່ນຂອງຕົນເອງ, ຜູກກັບພະນັກງານຂອງສາຂາ ແລະ ສິດບໍ່ເກີນຕົນເອງ */
export const canManageUser = async (actor: BranchActor | null, user: ManagedUser) =>
  !actor || (Number(user.user_uuid) !== Number(actor.account.user_uuid) && withinActor(actor, user) && (await isOwnEmployee(user.employee_id)));

export const NOT_MANAGEABLE = "ທ່ານຈັດການໄດ້ສະເພາະບັນຊີຂອງພະນັກງານໃນສາຂາຕົນເອງ ທີ່ມີສິດບໍ່ເກີນທ່ານ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ແກ້";

/**
 * ຄ່າຫຼັງບັນທຶກຂອງບັນຊີ (ແຖວເກົ່າ + ທີ່ປ່ຽນ) ຕ້ອງຢູ່ໃນກົດ — ຄືນຂໍ້ຄວາມຜິດພາດ ຫຼື null.
 * ກວດຫຼັງ parseInput (ຄ່າຖືກແປງແລ້ວ)
 */
export const branchUserError = async (actor: BranchActor, next: Rights & { employee_id?: number | null }) => {
  if (!(await isOwnEmployee(next.employee_id))) return "ກະລຸນາເລືອກພະນັກງານຂອງສາຂາທ່ານ — ຫົວໜ້າສາຂາສ້າງບັນຊີໄດ້ສະເພາະພະນັກງານຂອງຕົນ";
  if (Number(next.type_user) !== USER_TYPE.general) return "ຫົວໜ້າສາຂາສ້າງໄດ້ສະເພາະ ຜູ້ໃຊ້ທົ່ວໄປ — ຫົວໜ້າສາຂາຄົນອື່ນ ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ຕັ້ງ";
  if (!withinActor(actor, next)) return "ໃຫ້ສິດໄດ້ບໍ່ເກີນສິດຂອງທ່ານ (ສາຂາ, ເມນູ, ເພີ່ມ/ແກ້ໄຂ/ລຶບ, ອະນຸມັດ)";
  return null;
};

/**
 * ຕັ້ງລະຫັດແອັບຄືນ ຫຼື ໝາຍລາອອກ (= ປິດບັນຊີ) ໃຫ້ພະນັກງານທີ່ມີບັນຊີໃຫຍ່ກວ່າຕົນ (ເຊັ່ນ ຜູ້ດູແລລະບົບ ທີ່ເປັນພະນັກງານສາຂານີ້) ບໍ່ໄດ້ —
 * ຄືນຂໍ້ຄວາມ ຫຼື null = ເຮັດໄດ້
 */
export const higherAccountError = async (account: Account | null, employeeId: number) => {
  const actor = await branchActor(account);
  const linked = actor && (await accountOfEmployee(employeeId));
  if (!actor || !linked || Number(linked.user_uuid) === Number(actor.account.user_uuid) || (await canManageUser(actor, linked))) return null;
  return "ພະນັກງານນີ້ມີບັນຊີຜູ້ໃຊ້ທີ່ມີສິດຫຼາຍກວ່າທ່ານ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ເຮັດ";
};
