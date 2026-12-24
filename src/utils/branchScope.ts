import { Op, literal, type ModelStatic, type Transaction, type WhereOptions } from "sequelize";
import { currentBranches, currentCompanyId, acrossBranches } from "./tenant";

/**
 * ຂອບເຂດສາຂາຂອງບັນຊີຜູ້ໃຊ້ (tbl_users.branch_scope) — admin ຫຼັກ = NULL (ທຸກສາຂາ), ຫົວໜ້າສາຂາ = JSON array ຂອງ
 * tbl_branch._uuid (0 = ສຳນັກງານໃຫຍ່: ພະນັກງານ branch_id NULL).
 *
 * ຄືກັບ companyScoped (utils/tenant): ຂອບເຂດຢູ່ໃນ context ຂອງ request (verifyToken → runInBranches) ແລ້ວ model ທີ່ເອີ້ນ
 * branchScoped() ຖືກກັ່ນເອງທຸກ query — controller ບໍ່ຕ້ອງກັ່ນສາຂາເອງ. ຂໍ້ມູນຂອງພະນັກງານ (ເຂົ້າວຽກ, ລາພັກ, OT …) ກັ່ນຕາມ
 * ສາຂາປັດຈຸບັນຂອງພະນັກງານ. ບ່ອນທີ່ຕ້ອງເຫັນທັງບໍລິສັດແທ້ໆ (ລະຫັດຖັດໄປ, ກວດຊ້ຳ, ຄິດເງິນເດືອນ) ຫໍ່ດ້ວຍ acrossBranches.
 */
export const HEAD_OFFICE = 0;

/** ຄ່າໃນ DB → ລາຍການສາຂາ; NULL = null (ທຸກສາຂາ); ອ່ານບໍ່ໄດ້ = [] (ບໍ່ເຫັນໃຜ — ບໍ່ເປີດໃຫ້ທຸກສາຂາໂດຍບໍ່ຕັ້ງໃຈ) */
export const readBranchScope = (value: unknown): number[] | null => {
  if (value === null || value === undefined) return null;
  try {
    const list = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(list) ? [...new Set(list.map(Number))].filter((id) => Number.isInteger(id) && id >= 0) : [];
  } catch {
    return [];
  }
};

/** ສາຂານີ້ຢູ່ໃນຂອບເຂດບໍ (branch_id NULL = ສຳນັກງານໃຫຍ່); scope null = ທຸກສາຂາ */
export const inBranches = (scope: number[] | null, branchId: unknown) => !scope || scope.includes(Number(branchId) || HEAD_OFFICE);

/** ເງື່ອນໄຂຂອງ tbl_employee */
const employeeWhere = (scope: number[]): WhereOptions => {
  const branches = scope.filter((id) => id !== HEAD_OFFICE);
  const any: WhereOptions[] = [{ branch_id: { [Op.in]: branches } }];
  if (scope.includes(HEAD_OFFICE)) any.push({ branch_id: null });
  return { [Op.or]: any };
};

/** (SELECT …) ຂອງພະນັກງານໃນສາຂາເຫຼົ່ານີ້ — ທຸກຄ່າເປັນເລກທີ່ກວດແລ້ວ */
export const employeesSql = (scope: number[]) => {
  const branches = scope.filter((id) => id !== HEAD_OFFICE).map(Number);
  const any = [branches.length ? `branch_id IN (${branches.join(",")})` : "1=0", ...(scope.includes(HEAD_OFFICE) ? ["branch_id IS NULL"] : [])];
  const company = currentCompanyId();
  return `(SELECT _uuid FROM tbl_employee WHERE (${any.join(" OR ")})${company ? ` AND company_id = ${Number(company)}` : ""})`;
};

/** ແຖວທີ່ employee_id ເປັນພະນັກງານຂອງສາຂາເຫຼົ່ານີ້ (scope null = ບໍ່ກັ່ນ) — ໃຊ້ໃນ where ທີ່ປະສົມກັບເງື່ອນໄຂອື່ນ */
export const ofBranches = (scope: number[] | null): WhereOptions => (scope ? { employee_id: { [Op.in]: literal(employeesSql(scope)) } } : {});

const viaEmployee = (scope: number[]) => ofBranches(scope);
/**
 * ແຖວທີ່ຖັນເຫຼົ່ານີ້ (ພະນັກງານ) ຫຼື ຜູ້ສ້າງ (creator = user_uuid) ເປັນຄົນຂອງສາຂາ — ວຽກ, ໃບສະເໜີລາຄາ: ບໍ່ມີ employee_id ດຽວ.
 * alias = ຊື່ຕາຕະລາງໃນ SQL ດິບ
 */
export const branchPeopleSql = (scope: number[], columns: string[], creator: string | null, alias = "") => {
  const people = employeesSql(scope);
  const at = alias ? `${alias}.` : "";
  return [
    ...columns.map((column) => `${at}${column} IN ${people}`),
    ...(creator ? [`${at}${creator} IN (SELECT user_uuid FROM tbl_users WHERE employee_id IN ${people})`] : []),
  ].join(" OR ");
};

/** ວຽກທີ່ກ່ຽວກັບຄົນຂອງສາຂາ: ຜູ້ຮັບຜິດຊອບ, ຜູ້ມອບໝາຍ, ຜູ້ຕິດຕາມ ຫຼື ຜູ້ສ້າງ */
const tasksSql = (scope: number[]) => {
  const company = currentCompanyId();
  return `(SELECT _uuid FROM (SELECT _uuid FROM tbl_task WHERE (${branchPeopleSql(scope, ["assigned_by_employee_id", "follower_employee_id"], "createdbyid")}`
    + ` OR _uuid IN (SELECT task_id FROM tbl_task_assignee WHERE employee_id IN ${employeesSql(scope)}))${company ? ` AND company_id = ${Number(company)}` : ""}) AS branch_task)`;
};
const viaTask = (scope: number[]): WhereOptions => ({ task_id: { [Op.in]: literal(tasksSql(scope)) } });
const taskWhere = (scope: number[]): WhereOptions => ({ _uuid: { [Op.in]: literal(tasksSql(scope)) } });

/** ແຖວຍ່ອຍຂອງຄຳຂໍລາພັກ (ໄຟລ໌ໃບລາ) */
export const viaLeave = (scope: number[]): WhereOptions => ({
  leave_id: { [Op.in]: literal(`(SELECT _uuid FROM tbl_leave_request WHERE employee_id IN ${employeesSql(scope)})`) },
});

export class BranchScopeError extends Error {
  constructor() {
    super("ທ່ານຈັດການໄດ້ສະເພາະພະນັກງານຂອງສາຂາຕົນເອງ");
    this.name = "BranchScopeError";
  }
}

const and = (where: WhereOptions | undefined, extra: WhereOptions): WhereOptions => (where ? { [Op.and]: [where, extra] } : extra);

/** ທຸກ employee_id ຕ້ອງຢູ່ໃນຂອບເຂດ (ກັນການສ້າງແຖວໃຫ້ພະນັກງານສາຂາອື່ນ) */
const assertEmployees = async (employee: ModelStatic<any>, scope: number[], ids: unknown[], transaction?: Transaction) => {
  const wanted = [...new Set(ids.map(Number))];
  const found = await acrossBranches(() => employee.count({ where: { [Op.and]: [{ _uuid: { [Op.in]: wanted } }, employeeWhere(scope)] }, transaction }));
  if (found !== wanted.length) throw new BranchScopeError();
};

type Kind = "employee" | "employee_id" | "leave_id" | "task" | "task_id";
const WHERE_OF: Record<Kind, (scope: number[]) => WhereOptions> = {
  employee: employeeWhere, employee_id: viaEmployee, leave_id: viaLeave, task: taskWhere, task_id: viaTask,
};

/**
 * ໝາຍ model ວ່າເປັນຂໍ້ມູນຂອງສາຂາ. "employee" = tbl_employee ເອງ, "employee_id" = ແຖວຂອງພະນັກງານ, "leave_id" = ໄຟລ໌ໃບລາ,
 * "task" = tbl_task (ກ່ຽວກັບຄົນຂອງສາຂາ), "task_id" = ແຖວຍ່ອຍຂອງວຽກ — 2 ອັນນີ້ກັ່ນການເຫັນ; ໃຜແກ້ໄດ້ = taskBranch.ts.
 * include ບໍ່ຖືກກັ່ນ (ຊື່ຫົວໜ້າ / ຜູ້ອະນຸມັດສາຂາອື່ນ ຍັງສະແດງໄດ້) — ແຖວຫຼັກຖືກກັ່ນແລ້ວ
 */
export const branchScoped = <M extends ModelStatic<any>>(model: M, kind: Kind = "employee_id"): M => {
  const whereOf = WHERE_OF[kind];
  const filter = (options: any) => {
    const scope = currentBranches();
    if (scope) options.where = and(options.where, whereOf(scope));
  };
  for (const hook of ["beforeFind", "beforeCount", "beforeBulkDestroy"] as const) model.addHook(hook, "branch", filter);
  model.addHook("beforeBulkUpdate", "branch", (options: any) => {
    const scope = currentBranches();
    if (!scope) return;
    if (kind === "employee" && options.attributes && "branch_id" in options.attributes && !inBranches(scope, options.attributes.branch_id)) throw new BranchScopeError();
    filter(options);
  });

  const check = async (rows: any[], transaction?: Transaction) => {
    const scope = currentBranches();
    if (!scope || !rows.length) return;
    if (kind === "employee") {
      if (rows.some((row) => !inBranches(scope, row.get("branch_id")))) throw new BranchScopeError();
    } else if (kind === "employee_id") {
      await assertEmployees(model.sequelize!.models.Employee as ModelStatic<any>, scope, rows.map((row) => row.get("employee_id")), transaction);
    }
  };
  model.addHook("beforeCreate", "branch", (row: any, options: any) => check([row], options?.transaction));
  model.addHook("beforeBulkCreate", "branch", (rows: any[], options: any) => check(rows, options?.transaction));
  // ຍ້າຍພະນັກງານອອກຈາກສາຂາຕົນເອງ (ຫຼື ຍ້າຍແຖວໄປຫາພະນັກງານສາຂາອື່ນ) ບໍ່ໄດ້
  model.addHook("beforeUpdate", "branch", (row: any, options: any) =>
    (row.changed(kind === "employee" ? "branch_id" : "employee_id") ? check([row], options?.transaction) : undefined));

  // sum / max / min ແລະ increment ບໍ່ຜ່ານ hook
  const aggregate = (model as any).aggregate.bind(model);
  (model as any).aggregate = (field: string, fn: string, options: any = {}) => {
    const scope = currentBranches();
    return aggregate(field, fn, scope ? { ...options, where: and(options.where, whereOf(scope)) } : options);
  };
  const increment = (model as any).increment.bind(model);
  (model as any).increment = (fields: any, options: any = {}) => {
    const scope = currentBranches();
    return increment(fields, scope ? { ...options, where: and(options.where, whereOf(scope)) } : options);
  };
  return model;
};
