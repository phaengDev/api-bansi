import { Op, Transaction } from "sequelize";
import { ALLOWANCE_PER_DAY, AllowanceType, EmployeeAllowance, PositionAllowance } from "../../models/allowance";
import { loadTimeline, valueAt, type Timeline } from "./movementTimeline";
import type { DayPlan } from "./workSchedule";
import type { DayState } from "./workCalendar";

/**
 * ເງິນເດືອນ + ເງິນອຸດໜູນຂອງ 1 ຄົນໃນ 1 ເດືອນ ແບ່ງຕາມມື້ (ການເຄື່ອນໄຫວທີ່ມີຜົນກາງເດືອນ / ເງິນອຸດໜູນລາຍຄົນທີ່ເລີ່ມ-ສິ້ນສຸດກາງເດືອນ):
 * - ເງິນເດືອນຂອງມື້ d = ເງິນເດືອນໃນວັນ d (movementTimeline); ເງິນເດືອນຕາມວັນ = Σ (ເງິນເດືອນ ÷ ມື້ເຮັດວຽກຂອງເດືອນ) ຂອງມື້ເຮັດວຽກທີ່ເປັນພະນັກງານ
 * - ເງິນອຸດໜູນຂອງມື້ d = ຂອງຕຳແໜ່ງໃນວັນ d, ທັບດ້ວຍຈຳນວນລາຍຄົນທີ່ໃຊ້ຢູ່ວັນ d;
 *   ລາຍເດືອນ: Σ ຈຳນວນ ÷ ມື້ເຮັດວຽກ ຂອງມື້ເຮັດວຽກທີ່ເປັນພະນັກງານ (ຂາດ/ລາ ບໍ່ຫັກ), ຕໍ່ມື້: ຈຳນວນ × ມື້ທີ່ມາວຽກແທ້ (ລວມມາວຽກວັນພັກ)
 */

export type AllowanceContext = {
  /** ປະເພດທີ່ເປີດໃຊ້ຢູ່ */
  types: Map<number, AllowanceType>;
  /** position_id → (type_id → ຈຳນວນ) */
  byPosition: Map<number, Map<number, number>>;
  /** employee_id → ແຖວລາຍຄົນ */
  personal: Map<number, EmployeeAllowance[]>;
};

export const loadAllowanceContext = async (employeeIds: number[] | null, start: string, end: string, t?: Transaction): Promise<AllowanceContext> => {
  const [types, positions, personal] = await Promise.all([
    AllowanceType.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]], transaction: t }),
    PositionAllowance.findAll({ transaction: t }),
    employeeIds && !employeeIds.length
      ? Promise.resolve([] as EmployeeAllowance[])
      : EmployeeAllowance.findAll({
        where: {
          ...(employeeIds ? { employee_id: { [Op.in]: employeeIds } } : {}),
          start_date: { [Op.lte]: end },
          [Op.or]: [{ end_date: null }, { end_date: { [Op.gte]: start } }],
        },
        transaction: t,
      }),
  ]);
  const byPosition = new Map<number, Map<number, number>>();
  for (const p of positions) {
    if (!byPosition.has(Number(p.position_id))) byPosition.set(Number(p.position_id), new Map());
    byPosition.get(Number(p.position_id))!.set(Number(p.type_id), Number(p.amount) || 0);
  }
  const personalMap = new Map<number, EmployeeAllowance[]>();
  for (const row of personal) {
    const id = Number(row.employee_id);
    if (!personalMap.has(id)) personalMap.set(id, []);
    personalMap.get(id)!.push(row);
  }
  return { types: new Map(types.map((x) => [x._uuid, x])), byPosition, personal: personalMap };
};

/** ເງິນອຸດໜູນທີ່ໃຊ້ຢູ່ວັນ date: type_id → { ຈຳນວນ, ມາຈາກ "position" | "personal" } (ສະເພາະປະເພດທີ່ເປີດ ແລະ > 0) */
export const allowancesAt = (ctx: AllowanceContext, employeeId: number, positionId: number | null, date: string) => {
  const result = new Map<number, { amount: number; source: "position" | "personal" }>();
  for (const [typeId, amount] of ctx.byPosition.get(Number(positionId)) ?? []) result.set(typeId, { amount, source: "position" });
  for (const row of ctx.personal.get(employeeId) ?? []) {
    if (String(row.start_date) > date || (row.end_date && String(row.end_date) < date)) continue;
    result.set(Number(row.type_id), { amount: Number(row.amount) || 0, source: "personal" });
  }
  for (const [typeId, item] of result) if (!ctx.types.has(typeId) || item.amount <= 0) result.delete(typeId);
  return result;
};

export type AllowanceItem = { type_id: number; name: string; basis: number; amount: number; days: number; taxable: number; in_sso: number };
export type SalarySegment = { from: string; to: string; salary: number };

export type MonthPay = {
  /** ເງິນເດືອນພື້ນຖານຂອງເດືອນ (ສະເລ່ຍຕາມມື້ເຮັດວຽກ ເມື່ອປ່ຽນກາງເດືອນ) */
  basic_salary: number;
  /** ເງິນເດືອນຕາມວັນທີ່ແບ່ງແລ້ວ — null = ເງິນເດືອນບໍ່ປ່ຽນໃນເດືອນ (ໃຊ້ສູດເດີມ) */
  prorated_base: number | null;
  /** ຊ່ວງເງິນເດືອນ (ສະເພາະເມື່ອປ່ຽນກາງເດືອນ) */
  salary_segments: SalarySegment[] | null;
  allowance_auto: number;
  allowance_untaxed: number;
  allowance_no_sso: number;
  allowance_items: AllowanceItem[];
};

const WORKED: DayState[] = ["present", "late", "offwork"];

/**
 * ຄິດເງິນເດືອນ + ເງິນອຸດໜູນຂອງເດືອນ ຈາກແຜນ / ສະຖານະຂອງແຕ່ລະມື້ (workSchedule.monthStatsOf) — dates, plans, states ລຽງກັນ
 */
export const monthPayOf = (
  emp: Record<string, any>,
  timeline: Timeline,
  allowances: AllowanceContext,
  dates: string[],
  plans: DayPlan[],
  states: DayState[],
  workdays: number,
): MonthPay => {
  const moves = timeline.get(Number(emp._uuid));
  const per = Math.max(1, workdays);
  let base = 0;
  let average = 0;
  const segments: SalarySegment[] = [];
  const items = new Map<number, AllowanceItem>();
  dates.forEach((date, i) => {
    const salary = Number(valueAt(emp, moves, "salary", date)) || 0;
    const last = segments[segments.length - 1];
    if (last && last.salary === salary) last.to = date;
    else segments.push({ from: date, to: date, salary });
    const plan = plans[i];
    const state = states[i];
    const employed = state !== "none";
    if (plan.workday) {
      average += salary / per;
      if (employed) base += salary / per;
    }
    if (!employed) return;
    const position = valueAt(emp, moves, "position", date);
    for (const [typeId, { amount }] of allowancesAt(allowances, Number(emp._uuid), position, date)) {
      const type = allowances.types.get(typeId)!;
      const perDay = Number(type.basis) === ALLOWANCE_PER_DAY;
      if (perDay ? !WORKED.includes(state) : !plan.workday) continue;
      const item = items.get(typeId) ?? {
        type_id: typeId, name: type.name, basis: Number(type.basis), amount: 0, days: 0, taxable: Number(type.taxable), in_sso: Number(type.in_sso),
      };
      item.amount += perDay ? amount : amount / per;
      item.days++;
      items.set(typeId, item);
    }
  });
  const list = [...items.values()]
    .map((item) => ({ ...item, amount: Math.round(item.amount) }))
    .filter((item) => item.amount > 0);
  const sum = (pick: (item: AllowanceItem) => boolean) => list.filter(pick).reduce((n, item) => n + item.amount, 0);
  const varying = segments.length > 1;
  return {
    basic_salary: varying ? Math.round(average) : segments[0]?.salary ?? (Number(emp.basic_salary) || 0),
    prorated_base: varying ? Math.round(base) : null,
    salary_segments: varying ? segments : null,
    allowance_auto: sum(() => true),
    allowance_untaxed: sum((item) => item.taxable !== 1),
    allowance_no_sso: sum((item) => item.in_sso !== 1),
    allowance_items: list,
  };
};

/** ໂຫຼດທຸກຢ່າງທີ່ monthPayOf ຕ້ອງໃຊ້ຂອງເດືອນ */
export const loadPayTerms = async (employeeIds: number[] | null, start: string, end: string, t?: Transaction) => {
  const [timeline, allowances] = await Promise.all([loadTimeline(employeeIds, undefined, t), loadAllowanceContext(employeeIds, start, end, t)]);
  return { timeline, allowances };
};
