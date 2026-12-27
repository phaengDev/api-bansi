import { Request, Response } from "express";
import moment from "moment";
import { Op, QueryTypes, type WhereOptions } from "sequelize";
import sequelize from "../config/database";
import Company, { BILLING_CYCLES, type BillingCycle } from "../models/company";
import PlatformPayment from "../models/platformPayment";
import { runAsSystem } from "../utils/tenant";
import { CURRENCY_ERROR, currencyOf, parseCurrency, type Currency } from "../utils/currency";
import { forgetPlanCache } from "../utils/plans";
import { todayLao } from "./hr/workCalendar";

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
const MAX_PERIODS: Record<BillingCycle, number> = { month: 60, year: 10, once: 1 };

export const isCycle = (value: unknown): value is BillingCycle => BILLING_CYCLES.includes(value as BillingCycle);

/** ງວດທີ່ຈ່າຍ: from = ມື້ທຳອິດ, to = ໃຊ້ໄດ້ຮອດ (ລວມ) — ຊື້ຂາດ to = null (ບໍ່ໝົດອາຍຸ) */
export const nextPeriod = (expiresAt: string | null, cycle: BillingCycle, periods: number) => {
  const today = todayLao();
  if (cycle === "once") return { from: today, to: null };
  const base = expiresAt && expiresAt >= today ? moment(expiresAt, "YYYY-MM-DD") : moment(today, "YYYY-MM-DD").subtract(1, "day");
  return {
    from: base.clone().add(1, "day").format("YYYY-MM-DD"),
    to: base.add(periods, cycle === "month" ? "months" : "years").format("YYYY-MM-DD"),
  };
};

export type PaymentInput = { cycle: BillingCycle; periods: number; amount: number; currency: Currency; paid_at: string; method: string; note: string | null };

/** body { billing_cycle?, periods, amount, currency?, paid_at?, method?, note? } → ຄ່າການຈ່າຍ ຫຼື error (billing_cycle ບໍ່ສົ່ງ = ຂອງບໍລິສັດ) */
export const parsePayment = (body: any, fallbackCycle: BillingCycle | null): PaymentInput | { error: string } => {
  const cycle = body?.billing_cycle ?? fallbackCycle;
  if (!isCycle(cycle)) return { error: "ກະລຸນາເລືອກແບບການຂາຍ: ລາຍເດືອນ, ລາຍປີ ຫຼື ຊື້ຂາດ" };
  const periods = cycle === "once" ? 1 : Math.floor(Number(body?.periods ?? 1));
  if (!Number.isFinite(periods) || periods < 1 || periods > MAX_PERIODS[cycle]) {
    return { error: cycle === "month" ? "ຈຳນວນເດືອນ: 1–60" : "ຈຳນວນປີ: 1–10" };
  }
  const amount = Number(String(body?.amount ?? 0).replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount < 0) return { error: "ຈຳນວນເງິນຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ" };
  const currency = parseCurrency(body?.currency);
  if (!currency) return { error: CURRENCY_ERROR };
  const paidAt = body?.paid_at ? String(body.paid_at).slice(0, 10) : todayLao();
  if (!DATE.test(paidAt)) return { error: "ວັນທີຈ່າຍບໍ່ຖືກຕ້ອງ (YYYY-MM-DD)" };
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

/** ບັນທຶກການຈ່າຍ + ຕໍ່ອາຍຸ + ຕັ້ງແບບການຂາຍ ແລະ ຢຸດທົດລອງ (transaction ດຽວ) */
export const applyPayment = async (company: Company, input: PaymentInput, adminId: number | null) => {
  const period = nextPeriod(company.plan_expires_at, input.cycle, input.periods);
  const cycleChanged = !!company.billing_cycle && company.billing_cycle !== input.cycle;
  const row = await sequelize.transaction(async (transaction) => {
    const payment = await PlatformPayment.create({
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
    } as any, { transaction });
    await company.update({
      plan_expires_at: period.to,
      plan_trial: 0,
      billing_cycle: input.cycle,
      ...(cycleChanged ? { billing_price: null, billing_currency: null } : {}),
      updatedAt: new Date(),
    } as any, { transaction });
    return payment;
  });
  forgetPlanCache();
  return row;
};

const presentPayment = (row: PlatformPayment, company?: { name_la: string } | null) => ({
  _uuid: row._uuid,
  company_id: row.company_id,
  company_name: company?.name_la ?? null,
  package_id: row.package_id,
  billing_cycle: row.billing_cycle,
  periods: row.periods,
  amount: Number(row.amount),
  currency: currencyOf(row.currency),
  paid_at: row.paid_at,
  method: row.method,
  note: row.note,
  period_from: row.period_from,
  period_to: row.period_to,
  createdAt: row.createdAt,
});

/** ການຈ່າຍລວມຂອງບໍລິສັດ 1 ແຫ່ງ — totals ແຍກຕາມສະກຸນ (ກີບ + ໂດລາ ບວກກັນບໍ່ໄດ້) */
export type PaymentTotals = { count: number; totals: Partial<Record<Currency, number>>; last_paid_at: string | null };
export const NO_PAYMENTS: PaymentTotals = { count: 0, totals: {}, last_paid_at: null };

/** company_id → ຍອດຈ່າຍ (ໜ້າລາຍຊື່ບໍລິສັດ) */
export const paymentTotals = async () => {
  const rows = await sequelize.query<{ company_id: number; currency: string; count: number; total: string; last_paid_at: string | null }>(
    `SELECT company_id, currency, COUNT(*) AS count, SUM(amount) AS total, MAX(paid_at) AS last_paid_at
       FROM tbl_platform_payment GROUP BY company_id, currency`,
    { type: QueryTypes.SELECT },
  );
  const out = new Map<number, PaymentTotals>();
  for (const row of rows) {
    const id = Number(row.company_id);
    const sum = out.get(id) ?? { count: 0, totals: {}, last_paid_at: null };
    const currency = currencyOf(row.currency);
    sum.count += Number(row.count);
    sum.totals[currency] = (sum.totals[currency] ?? 0) + Number(row.total);
    if (row.last_paid_at && (!sum.last_paid_at || row.last_paid_at > sum.last_paid_at)) sum.last_paid_at = row.last_paid_at;
    out.set(id, sum);
  }
  return out;
};

/** GET /platform/payments?company_id=&from=&to= — ລ່າສຸດກ່ອນ (ສູງສຸດ 1000 ແຖວ); last = ຍົກເລີກໄດ້ (ຄັ້ງຫຼ້າສຸດຂອງບໍລິສັດ) */
export const listPayments = async (req: Request, res: Response) => {
  try {
    const where: WhereOptions = {};
    const companyId = Number(req.query.company_id);
    if (companyId) Object.assign(where, { company_id: companyId });
    const from = String(req.query.from ?? "");
    const to = String(req.query.to ?? "");
    if (DATE.test(from) || DATE.test(to)) {
      Object.assign(where, { paid_at: { ...(DATE.test(from) ? { [Op.gte]: from } : {}), ...(DATE.test(to) ? { [Op.lte]: to } : {}) } });
    }
    const rows = await PlatformPayment.findAll({ where, order: [["paid_at", "DESC"], ["_uuid", "DESC"]], limit: 1000 });
    const ids = [...new Set(rows.map((r) => r.company_id))];
    const companies = ids.length
      ? await runAsSystem(() => Company.findAll({ where: { _uuid: ids }, attributes: ["_uuid", "name_la"], raw: true }))
      : [];
    const names = new Map((companies as Company[]).map((c) => [c._uuid, c]));
    const latest = await sequelize.query<{ id: number }>(
      `SELECT MAX(_uuid) AS id FROM tbl_platform_payment ${ids.length ? "WHERE company_id IN (:ids)" : ""} GROUP BY company_id`,
      { type: QueryTypes.SELECT, replacements: { ids } },
    );
    const last = new Set(latest.map((r) => Number(r.id)));
    res.status(200).json({ data: rows.map((r) => ({ ...presentPayment(r, names.get(r.company_id)), last: last.has(r._uuid) })) });
  } catch (error) {
    console.error("listPayments:", error);
    res.status(500).json({ message: "Error fetching payments" });
  }
};

/** POST /platform/company/:id/payment { billing_cycle?, periods, amount, currency?, paid_at?, method?, note? } — ຮັບເງິນ + ຕໍ່ອາຍຸ */
export const recordPayment = async (req: Request, res: Response) => {
  try {
    const company = await runAsSystem(() => Company.findByPk(Number(req.params.id)));
    if (!company) return void res.status(404).json({ message: "ບໍ່ພົບບໍລິສັດ" });
    const input = parsePayment(req.body ?? {}, company.billing_cycle);
    if ("error" in input) return void res.status(400).json({ message: input.error });
    const row = await applyPayment(company, input, req.platformAdmin?._uuid ?? null);
    res.status(201).json({
      message: input.cycle === "once" ? "ບັນທຶກການຊື້ຂາດແລ້ວ — ບໍ່ມີວັນໝົດອາຍຸ" : `ບັນທຶກແລ້ວ — ໃຊ້ໄດ້ຮອດ ${moment(row.period_to).format("DD/MM/YYYY")}`,
      data: presentPayment(row, company),
    });
  } catch (error) {
    console.error("recordPayment:", error);
    res.status(500).json({ message: "Error recording payment" });
  }
};

/** DELETE /platform/payment/:id — ຍົກເລີກການຈ່າຍຄັ້ງຫຼ້າສຸດຂອງບໍລິສັດ (ຄືນຄ່າກ່ອນບັນທຶກ) */
export const cancelPayment = async (req: Request, res: Response) => {
  try {
    const row = await PlatformPayment.findByPk(Number(req.params.id));
    if (!row) return void res.status(404).json({ message: "ບໍ່ພົບການຈ່າຍ" });
    const latest = await PlatformPayment.findOne({ where: { company_id: row.company_id }, order: [["_uuid", "DESC"]], attributes: ["_uuid"] });
    if (latest?._uuid !== row._uuid) return void res.status(400).json({ message: "ຍົກເລີກໄດ້ສະເພາະການຈ່າຍຄັ້ງຫຼ້າສຸດຂອງບໍລິສັດ" });
    const company = await runAsSystem(() => Company.findByPk(row.company_id));
    await sequelize.transaction(async (transaction) => {
      if (company) {
        await company.update({
          plan_expires_at: row.prev_expires_at,
          plan_trial: Number(row.prev_trial) === 1 ? 1 : 0,
          billing_cycle: isCycle(row.prev_cycle) ? row.prev_cycle : null,
          billing_price: row.prev_price,
          billing_currency: row.prev_currency,
          updatedAt: new Date(),
        } as any, { transaction });
      }
      await row.destroy({ transaction });
    });
    forgetPlanCache();
    res.status(200).json({ message: "ຍົກເລີກການຈ່າຍແລ້ວ — ວັນໝົດອາຍຸກັບຄືນຄືເກົ່າ", data: { _uuid: row._uuid, expires_at: row.prev_expires_at } });
  } catch (error) {
    console.error("cancelPayment:", error);
    res.status(500).json({ message: "Error cancelling payment" });
  }
};
