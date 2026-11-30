"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadPayTerms = exports.monthPayOf = exports.allowancesAt = exports.loadAllowanceContext = void 0;
const sequelize_1 = require("sequelize");
const allowance_1 = require("../../models/allowance");
const movementTimeline_1 = require("./movementTimeline");
const loadAllowanceContext = async (employeeIds, start, end, t) => {
    const [types, positions, personal] = await Promise.all([
        allowance_1.AllowanceType.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]], transaction: t }),
        allowance_1.PositionAllowance.findAll({ transaction: t }),
        employeeIds && !employeeIds.length
            ? Promise.resolve([])
            : allowance_1.EmployeeAllowance.findAll({
                where: {
                    ...(employeeIds ? { employee_id: { [sequelize_1.Op.in]: employeeIds } } : {}),
                    start_date: { [sequelize_1.Op.lte]: end },
                    [sequelize_1.Op.or]: [{ end_date: null }, { end_date: { [sequelize_1.Op.gte]: start } }],
                },
                transaction: t,
            }),
    ]);
    const byPosition = new Map();
    for (const p of positions) {
        if (!byPosition.has(Number(p.position_id)))
            byPosition.set(Number(p.position_id), new Map());
        byPosition.get(Number(p.position_id)).set(Number(p.type_id), Number(p.amount) || 0);
    }
    const personalMap = new Map();
    for (const row of personal) {
        const id = Number(row.employee_id);
        if (!personalMap.has(id))
            personalMap.set(id, []);
        personalMap.get(id).push(row);
    }
    return { types: new Map(types.map((x) => [x._uuid, x])), byPosition, personal: personalMap };
};
exports.loadAllowanceContext = loadAllowanceContext;
/** ເງິນອຸດໜູນທີ່ໃຊ້ຢູ່ວັນ date: type_id → { ຈຳນວນ, ມາຈາກ "position" | "personal" } (ສະເພາະປະເພດທີ່ເປີດ ແລະ > 0) */
const allowancesAt = (ctx, employeeId, positionId, date) => {
    const result = new Map();
    for (const [typeId, amount] of ctx.byPosition.get(Number(positionId)) ?? [])
        result.set(typeId, { amount, source: "position" });
    for (const row of ctx.personal.get(employeeId) ?? []) {
        if (String(row.start_date) > date || (row.end_date && String(row.end_date) < date))
            continue;
        result.set(Number(row.type_id), { amount: Number(row.amount) || 0, source: "personal" });
    }
    for (const [typeId, item] of result)
        if (!ctx.types.has(typeId) || item.amount <= 0)
            result.delete(typeId);
    return result;
};
exports.allowancesAt = allowancesAt;
const WORKED = ["present", "late", "offwork"];
/**
 * ຄິດເງິນເດືອນ + ເງິນອຸດໜູນຂອງເດືອນ ຈາກແຜນ / ສະຖານະຂອງແຕ່ລະມື້ (workSchedule.monthStatsOf) — dates, plans, states ລຽງກັນ
 */
const monthPayOf = (emp, timeline, allowances, dates, plans, states, workdays) => {
    const moves = timeline.get(Number(emp._uuid));
    const per = Math.max(1, workdays);
    let base = 0;
    let average = 0;
    const segments = [];
    const items = new Map();
    dates.forEach((date, i) => {
        const salary = Number((0, movementTimeline_1.valueAt)(emp, moves, "salary", date)) || 0;
        const last = segments[segments.length - 1];
        if (last && last.salary === salary)
            last.to = date;
        else
            segments.push({ from: date, to: date, salary });
        const plan = plans[i];
        const state = states[i];
        const employed = state !== "none";
        if (plan.workday) {
            average += salary / per;
            if (employed)
                base += salary / per;
        }
        if (!employed)
            return;
        const position = (0, movementTimeline_1.valueAt)(emp, moves, "position", date);
        for (const [typeId, { amount }] of (0, exports.allowancesAt)(allowances, Number(emp._uuid), position, date)) {
            const type = allowances.types.get(typeId);
            const perDay = Number(type.basis) === allowance_1.ALLOWANCE_PER_DAY;
            if (perDay ? !WORKED.includes(state) : !plan.workday)
                continue;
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
    const sum = (pick) => list.filter(pick).reduce((n, item) => n + item.amount, 0);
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
exports.monthPayOf = monthPayOf;
/** ໂຫຼດທຸກຢ່າງທີ່ monthPayOf ຕ້ອງໃຊ້ຂອງເດືອນ */
const loadPayTerms = async (employeeIds, start, end, t) => {
    const [timeline, allowances] = await Promise.all([(0, movementTimeline_1.loadTimeline)(employeeIds, undefined, t), (0, exports.loadAllowanceContext)(employeeIds, start, end, t)]);
    return { timeline, allowances };
};
exports.loadPayTerms = loadPayTerms;
