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
exports.cancelPayment = exports.recordPayment = exports.listPayments = exports.paymentTotals = exports.NO_PAYMENTS = exports.applyPayment = exports.parsePayment = exports.nextPeriod = exports.isCycle = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const company_1 = __importStar(require("../models/company"));
const platformPayment_1 = __importDefault(require("../models/platformPayment"));
const tenant_1 = require("../utils/tenant");
const currency_1 = require("../utils/currency");
const plans_1 = require("../utils/plans");
const workCalendar_1 = require("./hr/workCalendar");
/**
 * ການຂາຍ ແລະ ການຈ່າຍເງິນຂອງບໍລິສັດ (ເຈົ້າຂອງລະບົບ — Ensure Line Office):
 * - ແບບການຂາຍ (tbl_company.billing_cycle): ລາຍເດືອນ / ລາຍປີ → ຄົບກຳນົດຈ່າຍ = plan_expires_at; ຊື້ຂາດ → ບໍ່ມີວັນໝົດອາຍຸ
 * - ບັນທຶກການຈ່າຍ = ຕໍ່ອາຍຸໃຫ້ເອງ (ນັບຕໍ່ຈາກວັນໝົດອາຍຸເດີມ ຖ້າຍັງບໍ່ກາຍ, ບໍ່ດັ່ງນັ້ນນັບແຕ່ມື້ນີ້) ແລະ ຢຸດທົດລອງໃຊ້;
 *   ປ່ຽນແບບການຂາຍ (ເຊັ່ນ ລາຍເດືອນ → ຊື້ຂາດ) = ລາຄາທີ່ຕົກລົງໄວ້ຂອງແບບເກົ່າຖືກລ້າງ (ກັບໄປໃຊ້ລາຄາແພັກເກດ)
 * - ທຸກຈຳນວນເງິນມີສະກຸນຂອງມັນ (ບໍ່ສົ່ງ = ກີບ); ບໍ່ມີອັດຕາແລກປ່ຽນ → ຍອດລວມແຍກຕາມສະກຸນ
 * - ຍົກເລີກໄດ້ສະເພາະການຈ່າຍຄັ້ງຫຼ້າສຸດຂອງບໍລິສັດ (ບັນທຶກຜິດ) — ຄືນວັນໝົດອາຍຸ / ທົດລອງ / ແບບການຂາຍ ກ່ອນບັນທຶກ
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = ["cash", "transfer"];
const MAX_PERIODS = { month: 60, year: 10, once: 1 };
const isCycle = (value) => company_1.BILLING_CYCLES.includes(value);
exports.isCycle = isCycle;
/** ງວດທີ່ຈ່າຍ: from = ມື້ທຳອິດ, to = ໃຊ້ໄດ້ຮອດ (ລວມ) — ຊື້ຂາດ to = null (ບໍ່ໝົດອາຍຸ) */
const nextPeriod = (expiresAt, cycle, periods) => {
    const today = (0, workCalendar_1.todayLao)();
    if (cycle === "once")
        return { from: today, to: null };
    const base = expiresAt && expiresAt >= today ? (0, moment_1.default)(expiresAt, "YYYY-MM-DD") : (0, moment_1.default)(today, "YYYY-MM-DD").subtract(1, "day");
    return {
        from: base.clone().add(1, "day").format("YYYY-MM-DD"),
        to: base.add(periods, cycle === "month" ? "months" : "years").format("YYYY-MM-DD"),
    };
};
exports.nextPeriod = nextPeriod;
/** body { billing_cycle?, periods, amount, currency?, paid_at?, method?, note? } → ຄ່າການຈ່າຍ ຫຼື error (billing_cycle ບໍ່ສົ່ງ = ຂອງບໍລິສັດ) */
const parsePayment = (body, fallbackCycle) => {
    const cycle = body?.billing_cycle ?? fallbackCycle;
    if (!(0, exports.isCycle)(cycle))
        return { error: "ກະລຸນາເລືອກແບບການຂາຍ: ລາຍເດືອນ, ລາຍປີ ຫຼື ຊື້ຂາດ" };
    const periods = cycle === "once" ? 1 : Math.floor(Number(body?.periods ?? 1));
    if (!Number.isFinite(periods) || periods < 1 || periods > MAX_PERIODS[cycle]) {
        return { error: cycle === "month" ? "ຈຳນວນເດືອນ: 1–60" : "ຈຳນວນປີ: 1–10" };
    }
    const amount = Number(String(body?.amount ?? 0).replace(/,/g, ""));
    if (!Number.isFinite(amount) || amount < 0)
        return { error: "ຈຳນວນເງິນຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ" };
    const currency = (0, currency_1.parseCurrency)(body?.currency);
    if (!currency)
        return { error: currency_1.CURRENCY_ERROR };
    const paidAt = body?.paid_at ? String(body.paid_at).slice(0, 10) : (0, workCalendar_1.todayLao)();
    if (!DATE.test(paidAt))
        return { error: "ວັນທີຈ່າຍບໍ່ຖືກຕ້ອງ (YYYY-MM-DD)" };
    return {
        cycle,
        periods,
        amount: Math.round(amount * 100) / 100,
        currency,
        paid_at: paidAt,
        method: METHODS.includes(body?.method) ? body.method : "transfer",
        note: String(body?.note ?? "").trim().slice(0, 255) || null,
    };
};
exports.parsePayment = parsePayment;
/** ບັນທຶກການຈ່າຍ + ຕໍ່ອາຍຸ + ຕັ້ງແບບການຂາຍ ແລະ ຢຸດທົດລອງ (transaction ດຽວ) */
const applyPayment = async (company, input, adminId) => {
    const period = (0, exports.nextPeriod)(company.plan_expires_at, input.cycle, input.periods);
    const cycleChanged = !!company.billing_cycle && company.billing_cycle !== input.cycle;
    const row = await database_1.default.transaction(async (transaction) => {
        const payment = await platformPayment_1.default.create({
            company_id: company._uuid,
            package_id: company.package_id,
            billing_cycle: input.cycle,
            periods: input.periods,
            amount: input.amount,
            currency: input.currency,
            paid_at: input.paid_at,
            method: input.method,
            note: input.note,
            period_from: period.from,
            period_to: period.to,
            prev_expires_at: company.plan_expires_at,
            prev_trial: Number(company.plan_trial) === 1 ? 1 : 0,
            prev_cycle: company.billing_cycle,
            prev_price: company.billing_price,
            prev_currency: company.billing_currency,
            created_by: adminId,
            createdAt: new Date(),
        }, { transaction });
        await company.update({
            plan_expires_at: period.to,
            plan_trial: 0,
            billing_cycle: input.cycle,
            ...(cycleChanged ? { billing_price: null, billing_currency: null } : {}),
            updatedAt: new Date(),
        }, { transaction });
        return payment;
    });
    (0, plans_1.forgetPlanCache)();
    return row;
};
exports.applyPayment = applyPayment;
const presentPayment = (row, company) => ({
    _uuid: row._uuid,
    company_id: row.company_id,
    company_name: company?.name_la ?? null,
    package_id: row.package_id,
    billing_cycle: row.billing_cycle,
    periods: row.periods,
    amount: Number(row.amount),
    currency: (0, currency_1.currencyOf)(row.currency),
    paid_at: row.paid_at,
    method: row.method,
    note: row.note,
    period_from: row.period_from,
    period_to: row.period_to,
    createdAt: row.createdAt,
});
exports.NO_PAYMENTS = { count: 0, totals: {}, last_paid_at: null };
/** company_id → ຍອດຈ່າຍ (ໜ້າລາຍຊື່ບໍລິສັດ) */
const paymentTotals = async () => {
    const rows = await database_1.default.query(`SELECT company_id, currency, COUNT(*) AS count, SUM(amount) AS total, MAX(paid_at) AS last_paid_at
       FROM tbl_platform_payment GROUP BY company_id, currency`, { type: sequelize_1.QueryTypes.SELECT });
    const out = new Map();
    for (const row of rows) {
        const id = Number(row.company_id);
        const sum = out.get(id) ?? { count: 0, totals: {}, last_paid_at: null };
        const currency = (0, currency_1.currencyOf)(row.currency);
        sum.count += Number(row.count);
        sum.totals[currency] = (sum.totals[currency] ?? 0) + Number(row.total);
        if (row.last_paid_at && (!sum.last_paid_at || row.last_paid_at > sum.last_paid_at))
            sum.last_paid_at = row.last_paid_at;
        out.set(id, sum);
    }
    return out;
};
exports.paymentTotals = paymentTotals;
/** GET /platform/payments?company_id=&from=&to= — ລ່າສຸດກ່ອນ (ສູງສຸດ 1000 ແຖວ); last = ຍົກເລີກໄດ້ (ຄັ້ງຫຼ້າສຸດຂອງບໍລິສັດ) */
const listPayments = async (req, res) => {
    try {
        const where = {};
        const companyId = Number(req.query.company_id);
        if (companyId)
            Object.assign(where, { company_id: companyId });
        const from = String(req.query.from ?? "");
        const to = String(req.query.to ?? "");
        if (DATE.test(from) || DATE.test(to)) {
            Object.assign(where, { paid_at: { ...(DATE.test(from) ? { [sequelize_1.Op.gte]: from } : {}), ...(DATE.test(to) ? { [sequelize_1.Op.lte]: to } : {}) } });
        }
        const rows = await platformPayment_1.default.findAll({ where, order: [["paid_at", "DESC"], ["_uuid", "DESC"]], limit: 1000 });
        const ids = [...new Set(rows.map((r) => r.company_id))];
        const companies = ids.length
            ? await (0, tenant_1.runAsSystem)(() => company_1.default.findAll({ where: { _uuid: ids }, attributes: ["_uuid", "name_la"], raw: true }))
            : [];
        const names = new Map(companies.map((c) => [c._uuid, c]));
        const latest = await database_1.default.query(`SELECT MAX(_uuid) AS id FROM tbl_platform_payment ${ids.length ? "WHERE company_id IN (:ids)" : ""} GROUP BY company_id`, { type: sequelize_1.QueryTypes.SELECT, replacements: { ids } });
        const last = new Set(latest.map((r) => Number(r.id)));
        res.status(200).json({ data: rows.map((r) => ({ ...presentPayment(r, names.get(r.company_id)), last: last.has(r._uuid) })) });
    }
    catch (error) {
        console.error("listPayments:", error);
        res.status(500).json({ message: "Error fetching payments" });
    }
};
exports.listPayments = listPayments;
/** POST /platform/company/:id/payment { billing_cycle?, periods, amount, currency?, paid_at?, method?, note? } — ຮັບເງິນ + ຕໍ່ອາຍຸ */
const recordPayment = async (req, res) => {
    try {
        const company = await (0, tenant_1.runAsSystem)(() => company_1.default.findByPk(Number(req.params.id)));
        if (!company)
            return void res.status(404).json({ message: "ບໍ່ພົບບໍລິສັດ" });
        const input = (0, exports.parsePayment)(req.body ?? {}, company.billing_cycle);
        if ("error" in input)
            return void res.status(400).json({ message: input.error });
        const row = await (0, exports.applyPayment)(company, input, req.platformAdmin?._uuid ?? null);
        res.status(201).json({
            message: input.cycle === "once" ? "ບັນທຶກການຊື້ຂາດແລ້ວ — ບໍ່ມີວັນໝົດອາຍຸ" : `ບັນທຶກແລ້ວ — ໃຊ້ໄດ້ຮອດ ${(0, moment_1.default)(row.period_to).format("DD/MM/YYYY")}`,
            data: presentPayment(row, company),
        });
    }
    catch (error) {
        console.error("recordPayment:", error);
        res.status(500).json({ message: "Error recording payment" });
    }
};
exports.recordPayment = recordPayment;
/** DELETE /platform/payment/:id — ຍົກເລີກການຈ່າຍຄັ້ງຫຼ້າສຸດຂອງບໍລິສັດ (ຄືນຄ່າກ່ອນບັນທຶກ) */
const cancelPayment = async (req, res) => {
    try {
        const row = await platformPayment_1.default.findByPk(Number(req.params.id));
        if (!row)
            return void res.status(404).json({ message: "ບໍ່ພົບການຈ່າຍ" });
        const latest = await platformPayment_1.default.findOne({ where: { company_id: row.company_id }, order: [["_uuid", "DESC"]], attributes: ["_uuid"] });
        if (latest?._uuid !== row._uuid)
            return void res.status(400).json({ message: "ຍົກເລີກໄດ້ສະເພາະການຈ່າຍຄັ້ງຫຼ້າສຸດຂອງບໍລິສັດ" });
        const company = await (0, tenant_1.runAsSystem)(() => company_1.default.findByPk(row.company_id));
        await database_1.default.transaction(async (transaction) => {
            if (company) {
                await company.update({
                    plan_expires_at: row.prev_expires_at,
                    plan_trial: Number(row.prev_trial) === 1 ? 1 : 0,
                    billing_cycle: (0, exports.isCycle)(row.prev_cycle) ? row.prev_cycle : null,
                    billing_price: row.prev_price,
                    billing_currency: row.prev_currency,
                    updatedAt: new Date(),
                }, { transaction });
            }
            await row.destroy({ transaction });
        });
        (0, plans_1.forgetPlanCache)();
        res.status(200).json({ message: "ຍົກເລີກການຈ່າຍແລ້ວ — ວັນໝົດອາຍຸກັບຄືນຄືເກົ່າ", data: { _uuid: row._uuid, expires_at: row.prev_expires_at } });
    }
    catch (error) {
        console.error("cancelPayment:", error);
        res.status(500).json({ message: "Error cancelling payment" });
    }
};
exports.cancelPayment = cancelPayment;
