"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadPayTerms = exports.monthPayOf = exports.allowanceTotals = exports.welfareAt = exports.allowancesAt = exports.payKeyAt = exports.payCurrencyInfo = exports.payCurrencyInfos = exports.rowCurrencyAt = exports.endOtherCurrencyRows = exports.loadAllowanceContext = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const allowance_1 = require("../../models/allowance");
const welfare_1 = require("../../models/welfare");
const payCurrency_1 = require("./payCurrency");
const payrollRules_1 = require("./payrollRules");
const employeeMovement_1 = __importStar(require("../../models/employeeMovement"));
const movementTimeline_1 = require("./movementTimeline");
const byEmployee = (rows) => {
    const map = new Map();
    for (const row of rows) {
        const id = Number(row.employee_id);
        if (!map.has(id))
            map.set(id, []);
        map.get(id).push(row);
    }
    return map;
};
const loadAllowanceContext = async (employeeIds, start, end, t) => {
    // ແຖວລາຍຄົນທີ່ຄາບກັບຊ່ວງ start–end (object ໃໝ່ທຸກ query — hook ຂອງ tenant ແກ້ where ໄດ້)
    const inRange = () => ({
        ...(employeeIds ? { employee_id: { [sequelize_1.Op.in]: employeeIds } } : {}),
        start_date: { [sequelize_1.Op.lte]: end },
        [sequelize_1.Op.or]: [{ end_date: null }, { end_date: { [sequelize_1.Op.gte]: start } }],
    });
    const none = !!employeeIds && !employeeIds.length;
    const [types, positions, personal, welfareItems, welfare, setting] = await Promise.all([
        allowance_1.AllowanceType.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]], transaction: t }),
        allowance_1.PositionAllowance.findAll({ transaction: t }),
        none ? Promise.resolve([]) : allowance_1.EmployeeAllowance.findAll({ where: inRange(), transaction: t }),
        welfare_1.WelfareItem.findAll({ where: { status: 1 }, order: [["sort", "ASC"], ["_uuid", "ASC"]], transaction: t }),
        none ? Promise.resolve([]) : welfare_1.EmployeeWelfare.findAll({ where: inRange(), order: [["start_date", "ASC"]], transaction: t }),
        (0, payrollRules_1.payrollSetting)(t),
    ]);
    const byPosition = new Map();
    for (const p of positions) {
        if (!byPosition.has(Number(p.position_id)))
            byPosition.set(Number(p.position_id), new Map());
        byPosition.get(Number(p.position_id)).set(Number(p.type_id), Number(p.amount) || 0);
    }
    return {
        types: new Map(types.map((x) => [x._uuid, x])),
        byPosition,
        personal: byEmployee(personal),
        welfareItems: new Map(welfareItems.map((x) => [x._uuid, x])),
        welfare: byEmployee(welfare),
        currency: await (0, payCurrency_1.currencyKeys)(setting?.currency_id),
    };
};
exports.loadAllowanceContext = loadAllowanceContext;
/**
 * ສະກຸນເງິນເດືອນຂອງຄົນນີ້ປ່ຽນເປັນ newCurrencyId ຕັ້ງແຕ່ວັນ from: ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນທີ່ເປັນສະກຸນອື່ນ ສິ້ນສຸດກ່ອນມື້ນັ້ນ
 * (ແຖວທີ່ເລີ່ມແຕ່ມື້ນັ້ນເປັນຕົ້ນໄປ = ລຶບ — ບໍ່ມີມື້ໃດຈ່າຍໄດ້) — HR ຕັ້ງຍອດໃໝ່ເປັນສະກຸນໃໝ່. ຄືນຈຳນວນແຖວທີ່ປ່ຽນ
 */
const endOtherCurrencyRows = async (employeeId, newCurrencyId, from, t) => {
    const setting = await (0, payrollRules_1.payrollSetting)(t);
    const keys = await (0, payCurrency_1.currencyKeys)(setting?.currency_id);
    const key = keys.keyOf(newCurrencyId);
    const until = (0, moment_1.default)(from).subtract(1, "day").format("YYYY-MM-DD");
    let changed = 0;
    for (const model of [allowance_1.EmployeeAllowance, welfare_1.EmployeeWelfare]) {
        const rows = await model.findAll({
            where: { employee_id: employeeId, [sequelize_1.Op.or]: [{ end_date: null }, { end_date: { [sequelize_1.Op.gte]: from } }] }, transaction: t,
        });
        for (const row of rows) {
            if (keys.keyOf(row.currency_id) === key)
                continue;
            if (String(row.start_date) >= from)
                await row.destroy({ transaction: t });
            else
                await row.update({ end_date: until, updatedAt: new Date() }, { transaction: t });
            changed++;
        }
    }
    return changed;
};
exports.endOtherCurrencyRows = endOtherCurrencyRows;
/** currency_id ຂອງແຖວໃໝ່ (ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນ) ທີ່ເລີ່ມວັນ start = ສະກຸນເງິນເດືອນຂອງຄົນນີ້ໃນວັນນັ້ນ (ການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວ) */
const rowCurrencyAt = async (employee, start, t) => {
    const timeline = await (0, movementTimeline_1.loadTimeline)([employee._uuid], "currency", t);
    return (0, movementTimeline_1.valueAt)(employee, timeline.get(employee._uuid), "currency", start) ?? null;
};
exports.rowCurrencyAt = rowCurrencyAt;
/**
 * ສະກຸນເງິນເດືອນຂອງແຕ່ລະຄົນສຳລັບໜ້າ / ຟອມ (ເງິນອຸດໜູນ / ສະຫວັດດີການ) — ດຶງເທື່ອດຽວທັງລາຍການ:
 * currency = ປັດຈຸບັນ, currency_change = ການປ່ຽນສະກຸນທີ່ອະນຸມັດແລ້ວ ລໍວັນມີຜົນ (ຍອດທີ່ເລີ່ມແຕ່ວັນນັ້ນເປັນຕົ້ນໄປ ເປັນສະກຸນໃໝ່)
 */
const payCurrencyInfos = async (employees) => {
    const ids = employees.map((e) => e._uuid);
    const [fxOf, changes] = await Promise.all([
        (0, payrollRules_1.payFxOfCompany)(),
        ids.length
            ? employeeMovement_1.default.findAll({
                where: { employee_id: ids, status: employeeMovement_1.MOVEMENT_APPROVED, fields: { [sequelize_1.Op.like]: "%currency%" } },
                attributes: ["employee_id", "effective_date", "to_currency_id"],
                order: [["effective_date", "ASC"]],
            })
            : [],
    ]);
    const first = new Map();
    for (const m of changes)
        if (!first.has(Number(m.employee_id)))
            first.set(Number(m.employee_id), m);
    return new Map(employees.map((e) => {
        const change = first.get(e._uuid);
        return [e._uuid, {
                currency: (0, payCurrency_1.fxJson)(fxOf(e.currency_id)),
                currency_change: change ? { effective_date: String(change.effective_date), currency: (0, payCurrency_1.fxJson)(fxOf(change.to_currency_id)) } : null,
            }];
    }));
};
exports.payCurrencyInfos = payCurrencyInfos;
/** payCurrencyInfos ຂອງຄົນດຽວ (ລາຍລະອຽດພະນັກງານ) */
const payCurrencyInfo = async (employee) => (await (0, exports.payCurrencyInfos)([employee])).get(employee._uuid);
exports.payCurrencyInfo = payCurrencyInfo;
/** ຄີສະກຸນເງິນເດືອນຂອງພະນັກງານໃນວັນ date (ການເຄື່ອນໄຫວປ່ຽນສະກຸນ — ມີຜົນມື້ທຳອິດຂອງຮອບ) */
const payKeyAt = (ctx, emp, timeline, date) => ctx.currency.keyOf((0, movementTimeline_1.valueAt)(emp, timeline.get(Number(emp._uuid)), "currency", date));
exports.payKeyAt = payKeyAt;
/**
 * ເງິນອຸດໜູນທີ່ໃຊ້ຢູ່ວັນ date: type_id → { ຈຳນວນ, ມາຈາກ "position" | "personal" } (ສະເພາະປະເພດທີ່ເປີດ ແລະ > 0).
 * payKey = ຄີສະກຸນເງິນເດືອນຂອງຄົນນີ້: ຈຳນວນຕາມຕຳແໜ່ງ ສະເພາະສະກຸນຂອງບໍລິສັດ, ແຖວລາຍຄົນ ສະເພາະສະກຸນດຽວກັນ (ບໍ່ສົ່ງ = ບໍ່ກວດ)
 */
const allowancesAt = (ctx, employeeId, positionId, date, payKey) => {
    const result = new Map();
    const check = payKey !== undefined;
    if (!check || payKey === ctx.currency.companyKey) {
        for (const [typeId, amount] of ctx.byPosition.get(Number(positionId)) ?? [])
            result.set(typeId, { amount, source: "position" });
    }
    for (const row of ctx.personal.get(employeeId) ?? []) {
        if (String(row.start_date) > date || (row.end_date && String(row.end_date) < date))
            continue;
        if (check && ctx.currency.keyOf(row.currency_id) !== payKey)
            continue;
        result.set(Number(row.type_id), { amount: Number(row.amount) || 0, source: "personal" });
    }
    for (const [typeId, item] of result)
        if (!ctx.types.has(typeId) || item.amount <= 0)
            result.delete(typeId);
    return result;
};
exports.allowancesAt = allowancesAt;
/**
 * ສະຫວັດດີການທີ່ໃຊ້ຢູ່ວັນ date: item_id → { ຍອດຕໍ່ເດືອນ, ແຖວ } (ສະເພາະລາຍການທີ່ເປີດ ແລະ > 0).
 * ກຸ່ມ (grp) ດຽວກັນໄດ້ອັນດຽວ — ຖ້າມີຫຼາຍແຖວຊ້ອນກັນ ໃຊ້ອັນທີ່ເລີ່ມຫຼ້າສຸດ. payKey = ສະເພາະແຖວສະກຸນນີ້ (ບໍ່ສົ່ງ = ທຸກສະກຸນ)
 */
const welfareAt = (ctx, employeeId, date, payKey) => {
    const result = new Map();
    const groupOwner = new Map();
    for (const row of ctx.welfare.get(employeeId) ?? []) {
        const start = String(row.start_date);
        if (start > date || (row.end_date && String(row.end_date) < date))
            continue;
        const currencyKey = ctx.currency.keyOf(row.currency_id);
        if (payKey !== undefined && currencyKey !== payKey)
            continue;
        const item = ctx.welfareItems.get(Number(row.item_id));
        const amount = Number(row.amount) || 0;
        if (!item || amount <= 0)
            continue;
        if (item.grp) {
            const owner = groupOwner.get(item.grp);
            if (owner && owner.start > start)
                continue;
            if (owner)
                result.delete(owner.itemId);
            groupOwner.set(item.grp, { itemId: item._uuid, start });
        }
        result.set(item._uuid, { amount, row_id: row._uuid, start_date: start, end_date: row.end_date ? String(row.end_date) : null, currency_key: currencyKey });
    }
    return result;
};
exports.welfareAt = welfareAt;
/** ຍອດລວມຂອງລາຍການ → ຖັນ allowance_* ຂອງແຖວ (ທັງໝົດ, ສ່ວນທີ່ບໍ່ຄິດອາກອນ, ສ່ວນທີ່ບໍ່ນັບ ປກສ) */
const allowanceTotals = (items, decimals) => {
    const sum = (pick) => (0, payCurrency_1.roundMoney)(items.filter(pick).reduce((n, item) => n + item.amount, 0), decimals);
    return {
        allowance_auto: sum(() => true),
        allowance_untaxed: sum((item) => item.taxable !== 1),
        allowance_no_sso: sum((item) => item.in_sso !== 1),
    };
};
exports.allowanceTotals = allowanceTotals;
const WORKED = ["present", "late", "offwork"];
/**
 * ຄິດເງິນເດືອນ + ເງິນອຸດໜູນ + ສະຫວັດດີການຂອງເດືອນ ຈາກແຜນ / ສະຖານະຂອງແຕ່ລະມື້ (workSchedule.monthStatsOf) — dates, plans, states ລຽງກັນ;
 * pay = ສະກຸນຂອງໃບເງິນເດືອນ: key (ເງິນອຸດໜູນ / ສະຫວັດດີການສະເພາະສະກຸນນີ້) ແລະ decimals (ກີບ 0)
 */
const monthPayOf = (emp, timeline, allowances, dates, plans, states, workdays, pay) => {
    const { key, decimals } = pay;
    const moves = timeline.get(Number(emp._uuid));
    const per = Math.max(1, workdays);
    let base = 0;
    let average = 0;
    const segments = [];
    const items = new Map();
    const welfare = new Map();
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
        for (const [typeId, { amount }] of (0, exports.allowancesAt)(allowances, Number(emp._uuid), position, date, key)) {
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
        if (!plan.workday)
            return;
        for (const [itemId, { amount }] of (0, exports.welfareAt)(allowances, Number(emp._uuid), date, key)) {
            const w = allowances.welfareItems.get(itemId);
            const item = welfare.get(itemId) ?? {
                type_id: 0, welfare_id: itemId, name: w.name_la, name_la: w.name_la, ...(w.name_en ? { name_en: w.name_en } : {}), ...(w.name_cn ? { name_cn: w.name_cn } : {}),
                basis: allowance_1.ALLOWANCE_MONTHLY, amount: 0, days: 0, taxable: Number(w.taxable), in_sso: Number(w.in_sso),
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
        ...[...welfare.values()].sort((a, b) => welfareOrder.indexOf(a.welfare_id) - welfareOrder.indexOf(b.welfare_id)),
    ]
        .map((item) => ({ ...item, amount: (0, payCurrency_1.roundMoney)(item.amount, decimals) }))
        .filter((item) => item.amount > 0);
    const varying = segments.length > 1;
    return {
        basic_salary: varying ? (0, payCurrency_1.roundMoney)(average, decimals) : segments[0]?.salary ?? (Number(emp.basic_salary) || 0),
        prorated_base: varying ? (0, payCurrency_1.roundMoney)(base, decimals) : null,
        salary_segments: varying ? segments : null,
        ...(0, exports.allowanceTotals)(list, decimals),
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
