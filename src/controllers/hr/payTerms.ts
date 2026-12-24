import moment from "moment";
import { Op, Transaction } from "sequelize";
import { ALLOWANCE_MONTHLY, ALLOWANCE_PER_DAY, AllowanceType, EmployeeAllowance, PositionAllowance } from "../../models/allowance";
import { EmployeeWelfare, WelfareItem } from "../../models/welfare";
import { currencyKeys, fxJson, roundMoney, type CurrencyKeys } from "./payCurrency";
import { payFxOfCompany, payrollSetting } from "./payrollRules";
import EmployeeMovement, { MOVEMENT_APPROVED } from "../../models/employeeMovement";
import { loadTimeline, valueAt, type Timeline } from "./movementTimeline";
import type { DayPlan } from "./workSchedule";
import type { DayState } from "./workCalendar";

/**
 * ເງິນເດືອນ + ເງິນອຸດໜູນຂອງ 1 ຄົນໃນ 1 ເດືອນ ແບ່ງຕາມມື້ (ການເຄື່ອນໄຫວທີ່ມີຜົນກາງເດືອນ / ເງິນອຸດໜູນລາຍຄົນທີ່ເລີ່ມ-ສິ້ນສຸດກາງເດືອນ):
 * - ເງິນເດືອນຂອງມື້ d = ເງິນເດືອນໃນວັນ d (movementTimeline); ເງິນເດືອນຕາມວັນ = Σ (ເງິນເດືອນ ÷ ມື້ເຮັດວຽກຂອງເດືອນ) ຂອງມື້ເຮັດວຽກທີ່ເປັນພະນັກງານ
 * - ເງິນອຸດໜູນຂອງມື້ d = ຂອງຕຳແໜ່ງໃນວັນ d, ທັບດ້ວຍຈຳນວນລາຍຄົນທີ່ໃຊ້ຢູ່ວັນ d;
 *   ລາຍເດືອນ: Σ ຈຳນວນ ÷ ມື້ເຮັດວຽກ ຂອງມື້ເຮັດວຽກທີ່ເປັນພະນັກງານ (ຂາດ/ລາ ບໍ່ຫັກ), ຕໍ່ມື້: ຈຳນວນ × ມື້ທີ່ມາວຽກແທ້ (ລວມມາວຽກວັນພັກ)
 * - ສະຫວັດດີການ (models/welfare.ts) = ຍອດລາຍເດືອນລາຍຄົນ ຄິດແບບດຽວກັບເງິນອຸດໜູນລາຍເດືອນ; ອາກອນ / ປກສ ຕາມລາຍການ
 * - ສະກຸນເງິນເດືອນເປັນລາຍຄົນ: ຈຳນວນຕາມຕຳແໜ່ງ (ແລະ ເງິນອຸດໜູນກະ) ເປັນສະກຸນຂອງບໍລິສັດ — ໃຫ້ສະເພາະຄົນທີ່ຮັບສະກຸນນັ້ນ;
 *   ແຖວລາຍຄົນ (ເງິນອຸດໜູນ / ສະຫວັດດີການ) ເກັບສະກຸນຂອງມັນ — ຈ່າຍສະເພາະເມື່ອກົງກັບສະກຸນຂອງໃບເງິນເດືອນ
 */

export type AllowanceContext = {
  /** ປະເພດທີ່ເປີດໃຊ້ຢູ່ */
  types: Map<number, AllowanceType>;
  /** position_id → (type_id → ຈຳນວນ) */
  byPosition: Map<number, Map<number, number>>;
  /** employee_id → ແຖວລາຍຄົນ */
  personal: Map<number, EmployeeAllowance[]>;
  /** ລາຍການສະຫວັດດີການທີ່ເປີດໃຊ້ຢູ່ (ທົ່ວລະບົບ) */
  welfareItems: Map<number, WelfareItem>;
  /** employee_id → ແຖວສະຫວັດດີການ */
  welfare: Map<number, EmployeeWelfare[]>;
  /** currency_id (ຂອງພະນັກງານ / ແຖວ) → ຄີສະກຸນ; companyKey = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ */
  currency: CurrencyKeys;
};

const byEmployee = <T extends { employee_id: number }>(rows: T[]) => {
  const map = new Map<number, T[]>();
  for (const row of rows) {
    const id = Number(row.employee_id);
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(row);
  }
  return map;
};

export const loadAllowanceContext = async (employeeIds: number[] | null, start: string, end: string, t?: Transaction): Promise<AllowanceContext> => {
  // ແຖວລາຍຄົນທີ່ຄາບກັບຊ່ວງ start–end (object ໃໝ່ທຸກ query — hook ຂອງ tenant ແກ້ where ໄດ້)
  const inRange = () => ({
    ...(employeeIds ? { employee_id: { [Op.in]: employeeIds } } : {}),
    start_date: { [Op.lte]: end },
    [Op.or]: [{ end_date: null }, { end_date: { [Op.gte]: start } }],
  });
  const none = !!employeeIds && !employeeIds.length;
  const [types, positions, personal, welfareItems, welfare, setting] = await Promise.all([
    AllowanceType.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]], transaction: t }),
    PositionAllowance.findAll({ transaction: t }),
    none ? Promise.resolve([] as EmployeeAllowance[]) : EmployeeAllowance.findAll({ where: inRange(), transaction: t }),
    WelfareItem.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]], transaction: t }),
    none ? Promise.resolve([] as EmployeeWelfare[]) : EmployeeWelfare.findAll({ where: inRange(), order: [["start_date", "ASC"]], transaction: t }),
    payrollSetting(t),
  ]);
  const byPosition = new Map<number, Map<number, number>>();
  for (const p of positions) {
    if (!byPosition.has(Number(p.position_id))) byPosition.set(Number(p.position_id), new Map());
    byPosition.get(Number(p.position_id))!.set(Number(p.type_id), Number(p.amount) || 0);
  }
  return {
    types: new Map(types.map((x) => [x._uuid, x])),
    byPosition,
    personal: byEmployee(personal),
    welfareItems: new Map(welfareItems.map((x) => [x._uuid, x])),
    welfare: byEmployee(welfare),
    currency: await currencyKeys(setting?.currency_id),
  };
};

/**
 * ສະກຸນເງິນເດືອນຂອງຄົນນີ້ປ່ຽນເປັນ newCurrencyId ຕັ້ງແຕ່ວັນ from: ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນທີ່ເປັນສະກຸນອື່ນ ສິ້ນສຸດກ່ອນມື້ນັ້ນ
 * (ແຖວທີ່ເລີ່ມແຕ່ມື້ນັ້ນເປັນຕົ້ນໄປ = ລຶບ — ບໍ່ມີມື້ໃດຈ່າຍໄດ້) — HR ຕັ້ງຍອດໃໝ່ເປັນສະກຸນໃໝ່. ຄືນຈຳນວນແຖວທີ່ປ່ຽນ
 */
export const endOtherCurrencyRows = async (employeeId: number, newCurrencyId: unknown, from: string, t?: Transaction) => {
  const setting = await payrollSetting(t);
  const keys = await currencyKeys(setting?.currency_id);
  const key = keys.keyOf(newCurrencyId);
  const until = moment(from).subtract(1, "day").format("YYYY-MM-DD");
  let changed = 0;
  for (const model of [EmployeeAllowance, EmployeeWelfare] as const) {
    const rows: (EmployeeAllowance | EmployeeWelfare)[] = await (model as any).findAll({
      where: { employee_id: employeeId, [Op.or]: [{ end_date: null }, { end_date: { [Op.gte]: from } }] }, transaction: t,
    });
    for (const row of rows) {
      if (keys.keyOf(row.currency_id) === key) continue;
      if (String(row.start_date) >= from) await row.destroy({ transaction: t });
      else await row.update({ end_date: until, updatedAt: new Date() }, { transaction: t });
      changed++;
    }
  }
  return changed;
};

/** currency_id ຂອງແຖວໃໝ່ (ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນ) ທີ່ເລີ່ມວັນ start = ສະກຸນເງິນເດືອນຂອງຄົນນີ້ໃນວັນນັ້ນ (ການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວ) */
export const rowCurrencyAt = async (employee: { _uuid: number; currency_id?: number | null }, start: string, t?: Transaction) => {
  const timeline = await loadTimeline([employee._uuid], "currency", t);
  return (valueAt(employee, timeline.get(employee._uuid), "currency", start) as number | null) ?? null;
};

type PayCurrencyInfo = {
  currency: ReturnType<typeof fxJson>;
  currency_change: { effective_date: string; currency: ReturnType<typeof fxJson> } | null;
};

/**
 * ສະກຸນເງິນເດືອນຂອງແຕ່ລະຄົນສຳລັບໜ້າ / ຟອມ (ເງິນອຸດໜູນ / ສະຫວັດດີການ) — ດຶງເທື່ອດຽວທັງລາຍການ:
 * currency = ປັດຈຸບັນ, currency_change = ການປ່ຽນສະກຸນທີ່ອະນຸມັດແລ້ວ ລໍວັນມີຜົນ (ຍອດທີ່ເລີ່ມແຕ່ວັນນັ້ນເປັນຕົ້ນໄປ ເປັນສະກຸນໃໝ່)
 */
export const payCurrencyInfos = async (employees: { _uuid: number; currency_id?: number | null }[]) => {
  const ids = employees.map((e) => e._uuid);
  const [fxOf, changes] = await Promise.all([
    payFxOfCompany(),
    ids.length
      ? EmployeeMovement.findAll({
        where: { employee_id: ids, status: MOVEMENT_APPROVED, fields: { [Op.like]: "%currency%" } },
        attributes: ["employee_id", "effective_date", "to_currency_id"],
        order: [["effective_date", "ASC"]],
      })
      : [],
  ]);
  const first = new Map<number, EmployeeMovement>();
  for (const m of changes) if (!first.has(Number(m.employee_id))) first.set(Number(m.employee_id), m);
  return new Map<number, PayCurrencyInfo>(employees.map((e) => {
    const change = first.get(e._uuid);
    return [e._uuid, {
      currency: fxJson(fxOf(e.currency_id)),
      currency_change: change ? { effective_date: String(change.effective_date), currency: fxJson(fxOf(change.to_currency_id)) } : null,
    }];
  }));
};

/** payCurrencyInfos ຂອງຄົນດຽວ (ລາຍລະອຽດພະນັກງານ) */
export const payCurrencyInfo = async (employee: { _uuid: number; currency_id?: number | null }) =>
  (await payCurrencyInfos([employee])).get(employee._uuid)!;

/** ຄີສະກຸນເງິນເດືອນຂອງພະນັກງານໃນວັນ date (ການເຄື່ອນໄຫວປ່ຽນສະກຸນ — ມີຜົນມື້ທຳອິດຂອງຮອບ) */
export const payKeyAt = (ctx: AllowanceContext, emp: Record<string, any>, timeline: Timeline, date: string) =>
  ctx.currency.keyOf(valueAt(emp, timeline.get(Number(emp._uuid)), "currency", date));

/**
 * ເງິນອຸດໜູນທີ່ໃຊ້ຢູ່ວັນ date: type_id → { ຈຳນວນ, ມາຈາກ "position" | "personal" } (ສະເພາະປະເພດທີ່ເປີດ ແລະ > 0).
 * payKey = ຄີສະກຸນເງິນເດືອນຂອງຄົນນີ້: ຈຳນວນຕາມຕຳແໜ່ງ ສະເພາະສະກຸນຂອງບໍລິສັດ, ແຖວລາຍຄົນ ສະເພາະສະກຸນດຽວກັນ (ບໍ່ສົ່ງ = ບໍ່ກວດ)
 */
export const allowancesAt = (ctx: AllowanceContext, employeeId: number, positionId: number | null, date: string, payKey?: number) => {
  const result = new Map<number, { amount: number; source: "position" | "personal" }>();
  const check = payKey !== undefined;
  if (!check || payKey === ctx.currency.companyKey) {
    for (const [typeId, amount] of ctx.byPosition.get(Number(positionId)) ?? []) result.set(typeId, { amount, source: "position" });
  }
  for (const row of ctx.personal.get(employeeId) ?? []) {
    if (String(row.start_date) > date || (row.end_date && String(row.end_date) < date)) continue;
    if (check && ctx.currency.keyOf(row.currency_id) !== payKey) continue;
    result.set(Number(row.type_id), { amount: Number(row.amount) || 0, source: "personal" });
  }
  for (const [typeId, item] of result) if (!ctx.types.has(typeId) || item.amount <= 0) result.delete(typeId);
  return result;
};

export type WelfareNow = { amount: number; row_id: number; start_date: string; end_date: string | null; currency_key: number };

/**
 * ສະຫວັດດີການທີ່ໃຊ້ຢູ່ວັນ date: item_id → { ຍອດຕໍ່ເດືອນ, ແຖວ } (ສະເພາະລາຍການທີ່ເປີດ ແລະ > 0).
 * ກຸ່ມ (grp) ດຽວກັນໄດ້ອັນດຽວ — ຖ້າມີຫຼາຍແຖວຊ້ອນກັນ ໃຊ້ອັນທີ່ເລີ່ມຫຼ້າສຸດ. payKey = ສະເພາະແຖວສະກຸນນີ້ (ບໍ່ສົ່ງ = ທຸກສະກຸນ)
 */
export const welfareAt = (ctx: AllowanceContext, employeeId: number, date: string, payKey?: number) => {
  const result = new Map<number, WelfareNow>();
  const groupOwner = new Map<string, { itemId: number; start: string }>();
  for (const row of ctx.welfare.get(employeeId) ?? []) {
    const start = String(row.start_date);
    if (start > date || (row.end_date && String(row.end_date) < date)) continue;
    const currencyKey = ctx.currency.keyOf(row.currency_id);
    if (payKey !== undefined && currencyKey !== payKey) continue;
    const item = ctx.welfareItems.get(Number(row.item_id));
    const amount = Number(row.amount) || 0;
    if (!item || amount <= 0) continue;
    if (item.grp) {
      const owner = groupOwner.get(item.grp);
      if (owner && owner.start > start) continue;
      if (owner) result.delete(owner.itemId);
      groupOwner.set(item.grp, { itemId: item._uuid, start });
    }
    result.set(item._uuid, { amount, row_id: row._uuid, start_date: start, end_date: row.end_date ? String(row.end_date) : null, currency_key: currencyKey });
  }
  return result;
};

/**
 * ລາຍການໃນໃບເງິນເດືອນ: ເງິນອຸດໜູນ (type_id), ສະຫວັດດີການ (welfare_id, type_id = 0 — ມີຊື່ 3 ພາສາ)
 * ຫຼື ລາຍໄດ້ເພີ່ມທີ່ HR ປ້ອນປະຈຳເດືອນ (extra_id, type_id = 0 — extraPayRules; grp = ຫົວຂໍ້, amount = price × qty)
 */
export type AllowanceItem = {
  type_id: number; welfare_id?: number; extra_id?: number; name: string; name_la?: string; name_en?: string; name_cn?: string;
  grp?: string; basis: number; price?: number; qty?: number; amount: number; days: number; taxable: number; in_sso: number;
};

/** ຍອດລວມຂອງລາຍການ → ຖັນ allowance_* ຂອງແຖວ (ທັງໝົດ, ສ່ວນທີ່ບໍ່ຄິດອາກອນ, ສ່ວນທີ່ບໍ່ນັບ ປກສ) */
export const allowanceTotals = (items: AllowanceItem[], decimals: number) => {
  const sum = (pick: (item: AllowanceItem) => boolean) => roundMoney(items.filter(pick).reduce((n, item) => n + item.amount, 0), decimals);
  return {
    allowance_auto: sum(() => true),
    allowance_untaxed: sum((item) => item.taxable !== 1),
    allowance_no_sso: sum((item) => item.in_sso !== 1),
  };
};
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
 * ຄິດເງິນເດືອນ + ເງິນອຸດໜູນ + ສະຫວັດດີການຂອງເດືອນ ຈາກແຜນ / ສະຖານະຂອງແຕ່ລະມື້ (workSchedule.monthStatsOf) — dates, plans, states ລຽງກັນ;
 * pay = ສະກຸນຂອງໃບເງິນເດືອນ: key (ເງິນອຸດໜູນ / ສະຫວັດດີການສະເພາະສະກຸນນີ້) ແລະ decimals (ກີບ 0)
 */
export const monthPayOf = (
  emp: Record<string, any>,
  timeline: Timeline,
  allowances: AllowanceContext,
  dates: string[],
  plans: DayPlan[],
  states: DayState[],
  workdays: number,
  pay: { key: number; decimals: number },
): MonthPay => {
  const { key, decimals } = pay;
  const moves = timeline.get(Number(emp._uuid));
  const per = Math.max(1, workdays);
  let base = 0;
  let average = 0;
  const segments: SalarySegment[] = [];
  const items = new Map<number, AllowanceItem>();
  const welfare = new Map<number, AllowanceItem>();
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
    for (const [typeId, { amount }] of allowancesAt(allowances, Number(emp._uuid), position, date, key)) {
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
    if (!plan.workday) return;
    for (const [itemId, { amount }] of welfareAt(allowances, Number(emp._uuid), date, key)) {
      const w = allowances.welfareItems.get(itemId)!;
      const item = welfare.get(itemId) ?? {
        type_id: 0, welfare_id: itemId, name: w.name_la, name_la: w.name_la, ...(w.name_en ? { name_en: w.name_en } : {}), ...(w.name_cn ? { name_cn: w.name_cn } : {}),
        basis: ALLOWANCE_MONTHLY, amount: 0, days: 0, taxable: Number(w.taxable), in_sso: Number(w.in_sso),
      };
      item.amount += amount / per;
      item.days++;
      welfare.set(itemId, item);
    }
  });
  // ເງິນອຸດໜູນກ່ອນ ແລ້ວສະຫວັດດີການຕາມລຳດັບຂອງລາຍການ
  const welfareOrder = [...allowances.welfareItems.keys()];
  const list = [
    ...items.values(),
    ...[...welfare.values()].sort((a, b) => welfareOrder.indexOf(a.welfare_id!) - welfareOrder.indexOf(b.welfare_id!)),
  ]
    .map((item) => ({ ...item, amount: roundMoney(item.amount, decimals) }))
    .filter((item) => item.amount > 0);
  const varying = segments.length > 1;
  return {
    basic_salary: varying ? roundMoney(average, decimals) : segments[0]?.salary ?? (Number(emp.basic_salary) || 0),
    prorated_base: varying ? roundMoney(base, decimals) : null,
    salary_segments: varying ? segments : null,
    ...allowanceTotals(list, decimals),
    allowance_items: list,
  };
};

/** ໂຫຼດທຸກຢ່າງທີ່ monthPayOf ຕ້ອງໃຊ້ຂອງເດືອນ */
export const loadPayTerms = async (employeeIds: number[] | null, start: string, end: string, t?: Transaction) => {
  const [timeline, allowances] = await Promise.all([loadTimeline(employeeIds, undefined, t), loadAllowanceContext(employeeIds, start, end, t)]);
  return { timeline, allowances };
};
