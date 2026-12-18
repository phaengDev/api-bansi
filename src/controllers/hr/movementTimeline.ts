import { Op, Transaction } from "sequelize";
import EmployeeMovement, { MOVEMENT_APPLIED, MOVEMENT_APPROVED } from "../../models/employeeMovement";

/**
 * ປະຫວັດການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວ → ຄ່າຂອງພະນັກງານໃນວັນໃດໜຶ່ງ (ເງິນເດືອນ, ຕຳແໜ່ງ, ສາຂາ …).
 * ໃຊ້ຮ່ວມກັນ: ເງິນເດືອນ (ແບ່ງຕາມມື້), ເງິນອຸດໜູນຕາມຕຳແໜ່ງ, ເວລາເຮັດວຽກຂອງສາຂາ (workSchedule), ສະກຸນເງິນເດືອນ (ໃບເງິນເດືອນຂອງສະກຸນໃດ).
 * ກົດ: ຄ່າຂອງວັນ d = to_* ຂອງການເຄື່ອນໄຫວລ່າສຸດທີ່ມີຜົນ ≤ d; ກ່ອນການເຄື່ອນໄຫວທຳອິດ = from_* ຂອງມັນ;
 * ບໍ່ມີການເຄື່ອນໄຫວເລີຍ = ຄ່າປັດຈຸບັນໃນຂໍ້ມູນພະນັກງານ
 */

export const MOVEMENT_FIELDS = ["department", "position", "branch", "salary", "employee_type", "contract_end", "currency"] as const;
export type MovementField = (typeof MOVEMENT_FIELDS)[number];

/** ຖັນຂອງແຕ່ລະຊ່ອງ: [ຄ່າເດີມ, ຄ່າໃໝ່, ຖັນໃນ tbl_employee] */
export const MOVEMENT_COLUMNS: Record<MovementField, [from: string, to: string, employee: string]> = {
  department: ["from_department_id", "to_department_id", "department_id"],
  position: ["from_position_id", "to_position_id", "position_id"],
  branch: ["from_branch_id", "to_branch_id", "branch_id"],
  salary: ["from_salary", "to_salary", "basic_salary"],
  employee_type: ["from_employee_type_id", "to_employee_type_id", "employee_type_id"],
  contract_end: ["from_contract_end", "to_contract_end", "contract_end"],
  /** ສະກຸນເງິນເດືອນ (null = ຕາມບໍລິສັດ) */
  currency: ["from_currency_id", "to_currency_id", "currency_id"],
};

/** ສະຖານະທີ່ນັບເປັນປະຫວັດແທ້ (ອະນຸມັດແລ້ວ — ລໍວັນມີຜົນ ຫຼື ມີຜົນແລ້ວ) */
export const COUNTED_STATUSES = [MOVEMENT_APPROVED, MOVEMENT_APPLIED];

export const fieldsOf = (m: { fields?: string | null }) =>
  String(m.fields ?? "").split(",").filter((f): f is MovementField => (MOVEMENT_FIELDS as readonly string[]).includes(f));

export type Timeline = Map<number, EmployeeMovement[]>;

/**
 * ການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວຂອງພະນັກງານ (ລຽງຕາມວັນມີຜົນ) — field = ສະເພາະທີ່ປ່ຽນຊ່ອງນັ້ນ; employeeIds null = ທຸກຄົນ
 */
export const loadTimeline = async (employeeIds: number[] | null, field?: MovementField, t?: Transaction): Promise<Timeline> => {
  const result: Timeline = new Map();
  if (employeeIds && !employeeIds.length) return result;
  const rows = await EmployeeMovement.findAll({
    where: {
      status: { [Op.in]: COUNTED_STATUSES },
      ...(employeeIds ? { employee_id: { [Op.in]: employeeIds } } : {}),
      ...(field ? { fields: { [Op.like]: `%${field}%` } } : {}),
    },
    order: [["effective_date", "ASC"], ["_uuid", "ASC"]],
    transaction: t,
  });
  for (const row of rows) {
    const id = Number(row.employee_id);
    if (!result.has(id)) result.set(id, []);
    result.get(id)!.push(row);
  }
  return result;
};

/** ຄ່າຂອງຊ່ອງໃນວັນທີ date (ເບິ່ງກົດຢູ່ຫົວໄຟລ໌) */
export const valueAt = (emp: Record<string, any>, moves: EmployeeMovement[] | undefined, field: MovementField, date: string) => {
  const [from, to, column] = MOVEMENT_COLUMNS[field];
  const list = (moves ?? []).filter((m) => fieldsOf(m).includes(field));
  if (!list.length) return emp[column] ?? null;
  let last: EmployeeMovement | null = null;
  for (const m of list) if (String(m.effective_date) <= date) last = m;
  return last ? (last as any)[to] ?? null : (list[0] as any)[from] ?? null;
};
