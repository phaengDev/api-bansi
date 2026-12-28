import Branch from "../../models/branch";
import Employee from "../../models/employee";
import Users from "../../models/userModel";
import { branchesOf } from "../../middleware/branchAccess";
import { HEAD_OFFICE, inBranches, readBranchScope } from "../../utils/branchScope";
import { currentBranches } from "../../utils/tenant";
import { remember } from "../../queries/remember";
import { accountOfEmployee } from "../../queries/session";
import { hrFeatures } from "./workSchedule";

/**
 * ສາຂາໃນໜ້າຂອງພະນັກງານເອງ (/…/me — app ແລະ "ຂອງຂ້ອຍ" ໃນເວັບ): ໃຜເຫັນໃຜ. ໜ້າຂອງ HR ໃນເວັບ = utils/branchScope.
 * - ບໍລິສັດບໍ່ໄດ້ເປີດໃຊ້ສາຂາ = ເຫັນກັນໝົດ
 * - ມີບັນຊີຜູ້ໃຊ້ທີ່ຜູກ = ຕາມຂອບເຂດຂອງບັນຊີ (ຜູ້ດູແລລະບົບ = ທຸກສາຂາ); ບໍ່ມີບັນຊີ = ສາຂາຂອງຕົນເອງ
 * - ຕາມໂຄງຮ່າງ: ລູກທີມຂອງຕົນ ນັບເປັນຄົນຂອງຕົນ ເຖິງຢູ່ສາຂາອື່ນ; ຫົວໜ້າສາຍງານຂອງຄົນເຫຼົ່ານີ້ ເຫັນໄດ້ແຕ່ເລືອກບໍ່ໄດ້
 */
type Person = { _uuid: number; branch_id: number | null; reports_to_id: number | null };
/** null = ທຸກຄົນ */
type People = Set<number> | null;

const loadPeople = remember([Employee], async () => {
  const rows = (await Employee.findAll({ attributes: ["_uuid", "branch_id", "reports_to_id"], raw: true })) as unknown as Person[];
  return new Map(rows.map((row) => [Number(row._uuid), row]));
});
type Staff = Awaited<ReturnType<typeof loadPeople>>;

/** ຫົວໜ້າສາຍງານທຸກຂັ້ນຂອງຄົນນີ້ (ໃກ້ສຸດກ່ອນ) */
const bossesOf = (staff: Staff, id: number) => {
  const chain: number[] = [];
  for (let at = Number(staff.get(id)?.reports_to_id) || 0; at && at !== id && !chain.includes(at); at = Number(staff.get(at)?.reports_to_id) || 0) chain.push(at);
  return chain;
};

/** ທຸກຄົນຂອງບໍລິສັດ (ທຸກສາຂາ, ລວມຄົນທີ່ລາອອກ) */
export const everyoneIds = async () => [...(await loadPeople()).keys()];

/** ສາຍງານຂອງຄົນນີ້ໃນໂຄງຮ່າງ: above = ຫົວໜ້າທຸກຂັ້ນ (ໃກ້ສຸດກ່ອນ), below = ຄົນໃຕ້ຕົນທຸກຂັ້ນ */
export const lineOf = async (employeeId: number) => {
  const staff = await loadPeople();
  return { above: bossesOf(staff, employeeId), below: [...staff.keys()].filter((id) => id !== employeeId && bossesOf(staff, id).includes(employeeId)) };
};

const branchPeople = (staff: Staff, branches: number[]) => new Set([...staff.values()].filter((p) => inBranches(branches, p.branch_id)).map((p) => Number(p._uuid)));
const withBosses = (staff: Staff, people: Set<number>) => new Set([...people, ...[...people].flatMap((id) => bossesOf(staff, id))]);

/** ສາຂາທີ່ພະນັກງານຄົນນີ້ເຫັນ — null = ທຸກສາຂາ */
const scopeOf = async (employeeId: number, branchId: unknown) => {
  const account = await accountOfEmployee(employeeId);
  return account ? branchesOf(account) : [Number(branchId) || HEAD_OFFICE];
};

/** ຄົນຂອງຂ້ອຍ: pick = ເລືອກ / ເຊີນໄດ້, see = ເຫັນໃນລາຍຊື່ ແລະ ໂຄງຮ່າງ */
export const peopleFor = async (employeeId: number): Promise<{ pick: People; see: People }> => {
  if (!(await hrFeatures()).useBranches) return { pick: null, see: null };
  const staff = await loadPeople();
  const branches = await scopeOf(employeeId, staff.get(employeeId)?.branch_id);
  if (!branches) return { pick: null, see: null };
  const pick = branchPeople(staff, branches).add(employeeId);
  for (const id of staff.keys()) if (bossesOf(staff, id).includes(employeeId)) pick.add(id);
  return { pick, see: withBosses(staff, pick) };
};

/** ຄົນໃນໂຄງຮ່າງຂອງບັນຊີທີ່ຈຳກັດສາຂາ: ຄົນຂອງສາຂາ + ຫົວໜ້າສາຍງານຂອງເຂົາ (ອາດຢູ່ສາຂາອື່ນ) */
export const chartPeople = async (branches: number[] | null): Promise<People> => {
  if (!branches) return null;
  const staff = await loadPeople();
  return withBosses(staff, branchPeople(staff, branches));
};

/** ແຈ້ງເຕືອນຫຼາຍຄົນພ້ອມກັນ: (ຜູ້ຮັບ, ກ່ຽວກັບໃຜ) → ຜູ້ຮັບເຫັນຄົນນັ້ນບໍ (ກົດດຽວກັບ peopleFor.see) */
export const loadWhoSees = async (): Promise<(viewer: number, person: number) => boolean> => {
  if (!(await hrFeatures()).useBranches) return () => true;
  const [staff, accounts] = await Promise.all([
    loadPeople(),
    Users.findAll({ where: { status: 1 }, attributes: ["employee_id", "branch_scope"], raw: true }) as Promise<any[]>,
  ]);
  const scopes = new Map(accounts.filter((a) => a.employee_id).map((a) => [Number(a.employee_id), readBranchScope(a.branch_scope)]));
  const seen = new Map<string, Set<number>>();
  const seenIn = (branches: number[]) => {
    const key = branches.join(",");
    if (!seen.has(key)) seen.set(key, withBosses(staff, branchPeople(staff, branches)));
    return seen.get(key)!;
  };
  return (viewer, person) => {
    const branches = scopes.has(viewer) ? scopes.get(viewer)! : [Number(staff.get(viewer)?.branch_id) || HEAD_OFFICE];
    return !branches || viewer === person || seenIn(branches).has(person) || bossesOf(staff, person).includes(viewer) || bossesOf(staff, viewer).includes(person);
  };
};

/** ຊື່ສາຂາຂອງຄົນ (app ແລະ ຕົວເລືອກຄົນໃນເວັບ): branch_id → { _uuid, name } (ວ່າງ = ສຳນັກງານໃຫຍ່); ບໍ່ໄດ້ເປີດໃຊ້ສາຂາ ຫຼື ບັນຊີເຫັນແຫ່ງດຽວ = null ສະເໝີ */
export const branchNamer = async () => {
  if (currentBranches()?.length === 1 || !(await hrFeatures()).useBranches) return () => null;
  const rows = await Branch.findAll({ attributes: ["_uuid", "name"], raw: true });
  const names = new Map(rows.map((row) => [Number(row._uuid), row.name]));
  return (branchId: unknown) => {
    const id = Number(branchId) || HEAD_OFFICE;
    const name = id === HEAD_OFFICE ? "ສຳນັກງານໃຫຍ່" : names.get(id);
    return name ? { _uuid: id, name } : null;
  };
};
