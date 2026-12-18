import { Request, Response } from "express";
import { hasAccrualToPost } from "./loanController";
import { hasProvisionToPost, provisionPosted } from "../credit/riskController";
import { Op, QueryTypes } from "sequelize";
import moment from "moment";
import sequelize from "../../config/database";
import FiscalYear from "../../models/fiscalYear";
import JournalLine from "../../models/journalLine";
import BankReconciliation from "../../models/bankReconciliation";
import { GlError, glReady, lockDateOf, round2 } from "./glCore";
import { accountSetting, loadAccountSetting } from "./accountSettingController";
import { actorOf, sendError, toDateOnly } from "./bansiHelpers";
import { computeMonth } from "./fixedAssetController";
import { companySql } from "../../utils/tenant";
import Payroll, { PAYROLL_PAID, PAYROLL_SUBMITTED } from "../../models/payroll";
import { currentFiscalYear } from "../../queries/accounting/fiscal";
import { bookBalances, lastReconciliations, treasuriesAndBanks, unclearedCounts, type Treasury } from "../../queries/accounting/treasury";
import type { AccountSettingRow } from "../../queries/settings";

/**
 * ປິດງວດບັນຊີ (ກົດໝາຍບັນຊີ ມາດຕາ 22–23): ສະຖານະແຕ່ລະເດືອນຂອງປີການເງິນ + ລາຍການກວດກ່ອນປິດ,
 * ປິດ/ເປີດງວດຄືນ (tbl_account_setting.lock_date) ແລະ ກະທົບຍອດທະນາຄານ (tbl_bank_reconciliation)
 */

const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof GlError) {
    res.status(400).json({ message: error.message });
    return;
  }
  sendError(res, error, fallback);
};

const notReady = (res: Response) => res.status(503).json({ message: "ຍັງບໍ່ໄດ້ເປີດໃຊ້ລະບົບບັນຊີຄູ່", notReady: true });

const monthEnd = (month: string) => moment(month, "YYYY-MM").endOf("month").format("YYYY-MM-DD");
const parseMonth = (value: unknown) => {
  const m = moment(String(value ?? ""), "YYYY-MM", true);
  if (!m.isValid()) throw new GlError("ກະລຸນາເລືອກເດືອນ");
  return m.format("YYYY-MM");
};

const lastReconciliation = (treasuryId: number) =>
  BankReconciliation.findOne({ where: { treasury_account_id: treasuryId }, order: [["statement_date", "DESC"], ["_uuid", "DESC"]] });

/** ຍອດສະກຸນຂອງບັນຊີເງິນຄັງບັນຊີດຽວ ນ ວັນທີ */
const bookBalance = async (treasuryId: number, date: string) => (await bookBalances([treasuryId], date)).get(treasuryId) ?? 0;

// ================= ປິດງວດ

type Check = { key: string; ok: boolean; detail?: string };

/** ໃບບັນທຶກປະຈຳເດືອນ (source_id = ເດືອນ) ທີ່ລົງແລ້ວ ແລະ ຍັງມີຜົນ */
const postedSources = async (month: string) => {
  const rows = await sequelize.query<{ source_type: string }>(
    `SELECT DISTINCT source_type FROM tbl_journal_entry
     WHERE source_type IN ('DEPRECIATION', 'FX_REVAL', 'LOAN_ACCRUAL') AND source_id = :month AND reversed_by IS NULL AND reversal_of IS NULL AND ${companySql()}`,
    { type: QueryTypes.SELECT, replacements: { month } }
  );
  return new Set(rows.map((r) => r.source_type));
};

/**
 * ໃບເງິນເດືອນຂອງເດືອນ (ແຍກຕາມສະກຸນ — ສະຖານະທີ່ຍັງຄ້າງສຸດ: ຮ່າງ > ສົ່ງແລ້ວ > ຈ່າຍແລ້ວ) + ບໍລິສັດເຄີຍມີໃບເງິນເດືອນກ່ອນເດືອນນີ້ບໍ
 */
const payrollOfMonth = async (month: string) => {
  const [rows, used] = await Promise.all([
    Payroll.findAll({ where: { period: month }, attributes: ["period", "status"], raw: true }),
    Payroll.count({ where: { period: { [Op.lte]: month } } }),
  ]);
  const rank = (status: unknown) => (Number(status) === PAYROLL_PAID ? 0 : Number(status) === PAYROLL_SUBMITTED ? 1 : 2);
  const payroll = rows.reduce<any>((worst, r) => (!worst || rank(r.status) > rank(worst.status) ? r : worst), null);
  return { payroll, used: used > 0 };
};

/** ລາຍການກວດກ່ອນປິດເດືອນ — ສະເພາະຟັງຊັນທີ່ບໍລິສັດເປີດໃຊ້ */
const checksOf = async (month: string, setting: AccountSettingRow, banks: Treasury[], foreign: Treasury[]) => {
  const end = monthEnd(month);
  const on = (flag: "use_fixed_assets" | "use_bank_reconciliation" | "use_fx_revaluation" | "use_credit") => Number(setting[flag]) === 1;
  const [posted, reconciled, { payroll, used }, provisioned] = await Promise.all([
    postedSources(month),
    on("use_bank_reconciliation") && banks.length ? lastReconciliations() : null,
    payrollOfMonth(month),
    on("use_credit") ? provisionPosted(month) : false,
  ]);
  // ຍັງບໍ່ລົງ = ຖາມສະເພາະເມື່ອເດືອນນີ້ມີທີ່ຕ້ອງລົງ
  const [depreciation, accrual, provision] = await Promise.all([
    on("use_fixed_assets") && !posted.has("DEPRECIATION") ? computeMonth(month).then((rows) => rows.length > 0) : false,
    !posted.has("LOAN_ACCRUAL") ? hasAccrualToPost(month) : false,
    on("use_credit") && !provisioned ? hasProvisionToPost(month) : false,
  ]);
  const checks: Check[] = [];
  const ask = (key: string, done: boolean, needed: boolean) => {
    if (done || needed) checks.push({ key, ok: done });
  };
  if (on("use_fixed_assets")) ask("depreciation", posted.has("DEPRECIATION"), depreciation);
  if (reconciled) {
    const pending = banks.filter((bank) => String(reconciled.get(bank.id)?.statement_date ?? "") < end).map((bank) => bank.name);
    checks.push({ key: "bank", ok: !pending.length, detail: pending.join(", ") || undefined });
  }
  if (on("use_fx_revaluation") && foreign.length) checks.push({ key: "fx", ok: posted.has("FX_REVAL") });
  // ເງິນເດືອນຂອງເດືອນນີ້ຈ່າຍແລ້ວ (ລາຍຈ່າຍ + ໜີ້ ປກສ / ອາກອນ ຂຶ້ນໃນເດືອນນີ້) — ປິດກ່ອນຈ່າຍ = ລົງຄ້າງຈ່າຍໃນເດືອນນີ້ບໍ່ໄດ້ອີກ.
  // ຖາມສະເພາະບໍລິສັດທີ່ໃຊ້ເງິນເດືອນ (ມີໃບເງິນເດືອນ); detail: missing / draft / submitted
  if (used) {
    const status = Number(payroll?.status);
    checks.push({
      key: "payroll", ok: status === PAYROLL_PAID,
      detail: status === PAYROLL_PAID ? undefined : !payroll ? "missing" : status === PAYROLL_SUBMITTED ? "submitted" : "draft",
    });
  }
  // ດອກເບ້ຍຄ້າງຂອງເງິນກູ້ ແລະ ລະບົບສິນເຊື່ອ: ຈັດຊັ້ນໜີ້ + ເງິນແຮທ້າຍເດືອນ
  ask("loan_accrual", posted.has("LOAN_ACCRUAL"), accrual);
  if (on("use_credit")) ask("loan_provision", provisioned, provision);
  return checks;
};

/**
 * GET /period-close/status — ທຸກເດືອນຂອງປີການເງິນປັດຈຸບັນ (ຫຼື ?fiscal_id=): ປິດແລ້ວບໍ່, ຈຳນວນໃບບັນທຶກ,
 * ແລະ ລາຍການກວດຂອງເດືອນທີ່ຈະປິດຖັດໄປ
 */
export const getPeriodCloseStatus = async (req: Request, res: Response) => {
  try {
    if (!(await glReady())) return notReady(res);
    const fiscalId = Number(req.query.fiscal_id) || null;
    const [fiscal, setting, lock, { accounts, banks }]: [any, AccountSettingRow, string | null, Awaited<ReturnType<typeof treasuriesAndBanks>>] = await Promise.all([
      fiscalId ? FiscalYear.findByPk(fiscalId) : currentFiscalYear(),
      accountSetting(),
      lockDateOf(),
      treasuriesAndBanks(),
    ]);
    if (!fiscal) throw new GlError("ຍັງບໍ່ມີປີການເງິນ — ສ້າງຢູ່ ຕັ້ງຄ່າບັນຊີ → ປີການເງິນ");
    const foreign = accounts.filter((a) => a.currency && a.currency.toUpperCase() !== "LAK");
    const months: any[] = [];
    for (const m = moment(fiscal.start_date).startOf("month"); m.isSameOrBefore(moment(fiscal.end_date), "month"); m.add(1, "month")) {
      const key = m.format("YYYY-MM");
      const end = monthEnd(key);
      months.push({ month: key, start: m.format("YYYY-MM-DD"), end, closed: Number(fiscal.status) === 2 || (!!lock && end <= lock) });
    }
    const next = months.find((m) => !m.closed);
    // ຈຳນວນໃບຂອງແຕ່ລະເດືອນ ແລະ ລາຍການກວດຂອງເດືອນຖັດໄປ ອ່ານພ້ອມກັນ
    const [counts, checks] = await Promise.all([
      sequelize.query<{ month: string; n: number }>(
        `SELECT DATE_FORMAT(entry_date, '%Y-%m') AS month, COUNT(*) AS n FROM tbl_journal_entry
         WHERE entry_date BETWEEN :start AND :end AND ${companySql()} GROUP BY DATE_FORMAT(entry_date, '%Y-%m')`,
        { type: QueryTypes.SELECT, replacements: { start: fiscal.start_date, end: fiscal.end_date } }
      ),
      next ? checksOf(next.month, setting, banks, foreign) : null,
    ]);
    for (const m of months) m.entries = Number(counts.find((c) => c.month === m.month)?.n ?? 0);
    if (next) next.checks = checks;
    res.status(200).json({ fiscal, lock_date: lock, months, next: next?.month ?? null });
  } catch (error) {
    fail(res, error, "Error getting period close status");
  }
};

/** PUT /period-close/close { month } — ປິດງວດຮອດທ້າຍເດືອນນັ້ນ (ລວມທຸກເດືອນກ່ອນໜ້າ) */
export const closePeriod = async (req: Request, res: Response) => {
  try {
    const month = parseMonth(req.body?.month);
    const end = monthEnd(month);
    const setting: any = await loadAccountSetting();
    const lock = setting.lock_date ? String(setting.lock_date) : null;
    if (lock && end <= lock) throw new GlError(`ເດືອນ ${moment(month).format("MM/YYYY")} ປິດແລ້ວ`);
    if (end > moment().utcOffset("+07:00").endOf("month").format("YYYY-MM-DD")) throw new GlError("ປິດງວດເດືອນທີ່ຍັງບໍ່ທັນເຖິງບໍ່ໄດ້");
    await setting.update({ lock_date: end, locked_by: actorOf(req) || null, updatedAt: new Date() });
    res.status(200).json({ message: "Successfully closed period", lock_date: end });
  } catch (error) {
    fail(res, error, "Error closing period");
  }
};

/** PUT /period-close/reopen { month } — ເປີດເດືອນນັ້ນ ແລະ ທຸກເດືອນຫຼັງຈາກນັ້ນຄືນ (ປີການເງິນທີ່ປິດແລ້ວ ຕ້ອງເປີດປີຄືນກ່ອນ) */
export const reopenPeriod = async (req: Request, res: Response) => {
  try {
    const month = parseMonth(req.body?.month);
    const start = moment(month, "YYYY-MM").startOf("month").format("YYYY-MM-DD");
    const closedYear: any = await FiscalYear.findOne({ where: { status: 2, end_date: { [Op.gte]: start }, start_date: { [Op.lte]: monthEnd(month) } } });
    if (closedYear) throw new GlError(`ປີການເງິນ ${closedYear.fiscal_code} ປິດບັນຊີແລ້ວ — ເປີດປີການເງິນຄືນກ່ອນ`);
    const setting: any = await loadAccountSetting();
    const lock = await lockDateOf();
    if (!lock || start > lock) throw new GlError(`ເດືອນ ${moment(month).format("MM/YYYY")} ຍັງບໍ່ໄດ້ປິດ`);
    const newLock = moment(start).subtract(1, "day").format("YYYY-MM-DD");
    await setting.update({ lock_date: newLock, locked_by: actorOf(req) || null, updatedAt: new Date() });
    res.status(200).json({ message: "Successfully reopened period", lock_date: newLock });
  } catch (error) {
    fail(res, error, "Error reopening period");
  }
};

// ================= ກະທົບຍອດທະນາຄານ

/** GET /bank-rec/accounts — ບັນຊີທະນາຄານ + ຍອດໃນລະບົບ + ການກະທົບຍອດຄັ້ງລ່າສຸດ + ຈຳນວນລາຍການທີ່ຍັງບໍ່ກະທົບ */
export const getBankRecAccounts = async (_req: Request, res: Response) => {
  try {
    if (!(await glReady())) return notReady(res);
    const today = moment().utcOffset("+07:00").format("YYYY-MM-DD");
    const [{ banks }, uncleared, last] = await Promise.all([treasuriesAndBanks(), unclearedCounts(), lastReconciliations()]);
    const balances = await bookBalances(banks.map((a) => a.id), today);
    res.status(200).json({
      data: banks.map((a) => ({
        ...a, book_balance: balances.get(a.id) ?? 0, uncleared: uncleared.get(a.id) ?? 0, last: last.get(a.id) ?? null,
      })),
    });
  } catch (error) {
    fail(res, error, "Error getting bank accounts");
  }
};

/** POST /bank-rec/history { treasury_account_id } — ການກະທົບຍອດທີ່ຜ່ານມາ (ໃໝ່ສຸດກ່ອນ) */
export const getBankRecHistory = async (req: Request, res: Response) => {
  try {
    const rows = await BankReconciliation.findAll({
      where: { treasury_account_id: Number(req.body?.treasury_account_id) || 0 },
      order: [["statement_date", "DESC"], ["_uuid", "DESC"]],
      limit: 60,
    });
    res.status(200).json({ data: rows });
  } catch (error) {
    fail(res, error, "Error getting reconciliation history");
  }
};

type OpenLine = { line_id: number; entry_id: number; pair_id: number; entry_number: string; entry_date: string; source_type: string; reference: string | null; description: string | null; amount: number };

/**
 * ແຖວທີ່ຍັງບໍ່ກະທົບຂອງບັນຊີ ຮອດວັນທີ — ແຍກຄູ່ "ໃບເດີມ + ໃບກັບລາຍການ" ທີ່ຫັກລ້າງກັນເປັນ 0 ອອກ
 * (ບໍ່ເຄີຍຜ່ານທະນາຄານ, ຕິກໃຫ້ເອງຕອນບັນທຶກ)
 */
const openLines = async (treasuryId: number, date: string) => {
  const rows = await sequelize.query<any>(
    `SELECT l._uuid AS line_id, e._uuid AS entry_id, COALESCE(e.reversal_of, e._uuid) AS pair_id, e.reversal_of, e.reversed_by,
            e.entry_number, e.entry_date, e.source_type, e.reference, COALESCE(l.description, e.description) AS description, l.amount_currency
     FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
     WHERE l.treasury_account_id = :treasuryId AND l.reconciliation_id IS NULL AND e.entry_date <= :date AND ${companySql("e")}
     ORDER BY e.entry_date ASC, e._uuid ASC, l.line_no ASC`,
    { type: QueryTypes.SELECT, replacements: { treasuryId, date } }
  );
  const lines: OpenLine[] = rows.map((r) => ({
    line_id: Number(r.line_id), entry_id: Number(r.entry_id), pair_id: Number(r.pair_id), entry_number: r.entry_number,
    entry_date: r.entry_date, source_type: r.source_type, reference: r.reference, description: r.description, amount: round2(Number(r.amount_currency)),
  }));
  const pairTotal = new Map<number, { total: number; count: number }>();
  rows.filter((r) => r.reversal_of || r.reversed_by).forEach((r) => {
    const cur = pairTotal.get(Number(r.pair_id)) ?? { total: 0, count: 0 };
    pairTotal.set(Number(r.pair_id), { total: cur.total + Number(r.amount_currency), count: cur.count + 1 });
  });
  // ແຖວປັບມູນຄ່າເປັນກີບ (ຍອດສະກຸນ 0) ແລະ ຄູ່ທີ່ຫັກລ້າງກັນ ບໍ່ເຄີຍຜ່ານທະນາຄານ — ຕິກໃຫ້ເອງ
  const netZero = (l: OpenLine) => {
    if (Math.abs(l.amount) < 0.005) return true;
    const p = pairTotal.get(l.pair_id);
    return !!p && p.count >= 2 && Math.abs(p.total) < 0.005;
  };
  return { visible: lines.filter((l) => !netZero(l)), auto: lines.filter(netZero).map((l) => l.line_id) };
};

/** POST /bank-rec/open { treasury_account_id, statement_date } — ຂໍ້ມູນສຳລັບກະທົບຍອດຄັ້ງໃໝ່ */
export const openBankRec = async (req: Request, res: Response) => {
  try {
    if (!(await glReady())) return notReady(res);
    const treasuryId = Number(req.body?.treasury_account_id);
    const date = toDateOnly(req.body?.statement_date);
    if (!treasuryId || !date) throw new GlError("ກະລຸນາເລືອກບັນຊີ ແລະ ວັນທີໃນໃບແຈ້ງຍອດ");
    const [last, { visible }, balance]: [any, Awaited<ReturnType<typeof openLines>>, number] = await Promise.all([
      lastReconciliation(treasuryId), openLines(treasuryId, date), bookBalance(treasuryId, date),
    ]);
    res.status(200).json({
      last: last && { id: last._uuid, statement_date: last.statement_date, statement_balance: Number(last.statement_balance) },
      opening: last ? Number(last.statement_balance) : 0,
      book_balance: balance,
      lines: visible,
    });
  } catch (error) {
    fail(res, error, "Error opening bank reconciliation");
  }
};

/**
 * POST /bank-rec/save { treasury_account_id, statement_date, statement_balance, line_ids, note? } —
 * ຍອດຄັ້ງກ່ອນ + ລາຍການທີ່ຕິກ ຕ້ອງເທົ່າກັບຍອດໃນໃບແຈ້ງຍອດ
 */
export const saveBankRec = async (req: Request, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const treasuryId = Number(req.body?.treasury_account_id);
    const date = toDateOnly(req.body?.statement_date);
    const statementBalance = round2(Number(req.body?.statement_balance));
    if (!treasuryId || !date || !Number.isFinite(statementBalance)) throw new GlError("ຂໍ້ມູນການກະທົບຍອດບໍ່ຄົບ");
    const last: any = await lastReconciliation(treasuryId);
    if (last && String(last.statement_date) >= date) {
      throw new GlError(`ວັນທີຕ້ອງຫຼັງການກະທົບຍອດຄັ້ງລ່າສຸດ (${moment(last.statement_date).format("DD/MM/YYYY")})`);
    }
    const { visible, auto } = await openLines(treasuryId, date);
    const wanted = new Set((Array.isArray(req.body?.line_ids) ? req.body.line_ids : []).map(Number));
    const picked = visible.filter((l) => wanted.has(l.line_id));
    const opening = last ? Number(last.statement_balance) : 0;
    const diff = round2(opening + picked.reduce((n, l) => n + l.amount, 0) - statementBalance);
    if (Math.abs(diff) >= 0.005) throw new GlError(`ຍອດຍັງບໍ່ກົງກັບໃບແຈ້ງຍອດ — ຕ່າງ ${diff.toLocaleString("en-US")}`);
    const rec = await BankReconciliation.create(
      {
        treasury_account_id: treasuryId,
        statement_date: date,
        statement_balance: statementBalance,
        book_balance: await bookBalance(treasuryId, date),
        cleared_count: picked.length,
        note: String(req.body?.note ?? "").trim().slice(0, 255) || null,
        created_by: Number(actorOf(req)) || null,
      },
      { transaction: t }
    );
    const ids = [...picked.map((l) => l.line_id), ...auto];
    if (ids.length) await JournalLine.update({ reconciliation_id: rec._uuid }, { where: { _uuid: ids }, transaction: t });
    await t.commit();
    res.status(200).json({ message: "Successfully saved bank reconciliation", data: rec });
  } catch (error) {
    await t.rollback();
    fail(res, error, "Error saving bank reconciliation");
  }
};

/** DELETE /bank-rec/:id — ຍົກເລີກການກະທົບຍອດຄັ້ງລ່າສຸດຂອງບັນຊີນັ້ນເທົ່ານັ້ນ */
export const deleteBankRec = async (req: Request<{ id: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const rec: any = await BankReconciliation.findByPk(Number(req.params.id), { transaction: t });
    if (!rec) throw new GlError("ບໍ່ພົບການກະທົບຍອດ");
    const last: any = await lastReconciliation(rec.treasury_account_id);
    if (last && last._uuid !== rec._uuid) throw new GlError("ຍົກເລີກໄດ້ສະເພາະການກະທົບຍອດຄັ້ງລ່າສຸດ");
    await JournalLine.update({ reconciliation_id: null }, { where: { reconciliation_id: rec._uuid }, transaction: t });
    await rec.destroy({ transaction: t });
    await t.commit();
    res.status(200).json({ message: "Successfully deleted bank reconciliation" });
  } catch (error) {
    await t.rollback();
    fail(res, error, "Error deleting bank reconciliation");
  }
};
