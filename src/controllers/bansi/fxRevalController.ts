import { Request, Response } from "express";
import { QueryTypes, Transaction } from "sequelize";
import moment from "moment";
import sequelize from "../../config/database";
import JournalEntry from "../../models/journalEntry";
import {
  CREDIT, DEBIT, DraftLine, GlError, assertOpenPeriod, glReady, postEntry, rateOf, reverseEntry, roleAccountId, round2,
} from "./glCore";
import { actorOf, sendError } from "./bansiHelpers";
import { companySql } from "../../utils/tenant";

/**
 * ປັບມູນຄ່າເງິນຕາຕ່າງປະເທດທ້າຍເດືອນ (IFRS for SMEs ພາກ 30): ຍອດ USD/THB… ຂອງ ບັນຊີເງິນຄັງ, ລູກໜີ້ ແລະ ເຈົ້າໜີ້ ທີ່ຍັງຄ້າງ
 * ຄິດເປັນກີບຕາມອັດຕາທ້າຍເດືອນ — ສ່ວນຕ່າງກັບຍອດກີບໃນບັນຊີ = ກຳໄລ/ຂາດທຶນອັດຕາແລກປ່ຽນ (ທີ່ຍັງບໍ່ເກີດຂຶ້ນ).
 * ລົງແບບ "ສ່ວນຕ່າງ" (ໃບ FX_REVAL ລະເດືອນ, source_id = YYYY-MM, ວັນທີທ້າຍເດືອນ): ຍອດກີບໃນບັນຊີລວມການປັບຄັ້ງກ່ອນແລ້ວ ຈຶ່ງລົງສະເພາະສ່ວນທີ່ປ່ຽນ.
 * ແຖວປັບເປັນ "ກີບຢ່າງດຽວ" (lakOnly) — ຍອດສະກຸນເດີມບໍ່ປ່ຽນ (ການກະທົບຍອດທະນາຄານບໍ່ກະທົບ)
 */

const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof GlError) {
    res.status(400).json({ message: error.message });
    return;
  }
  sendError(res, error, fallback);
};

const monthEnd = (month: string) => moment(month, "YYYY-MM").endOf("month").format("YYYY-MM-DD");
const parseMonth = (value: unknown) => {
  const m = moment(String(value ?? ""), "YYYY-MM", true);
  if (!m.isValid()) throw new GlError("ກະລຸນາເລືອກເດືອນ");
  return m.format("YYYY-MM");
};

type Item = {
  kind: "treasury" | "ar" | "ap" | "loan";
  label: string;
  currency: string;
  currency_id: number;
  account_id: number;
  treasury_id: number | null;
  /** ຍອດສະກຸນເດີມ */
  foreign: number;
  /** ຍອດກີບໃນບັນຊີ (ຝັ່ງປົກກະຕິ: ຊັບສິນ = ໜີ້, ເຈົ້າໜີ້ = ມີ) */
  book: number;
  rate: number;
  target: number;
  /** target − book: ບວກ = ຊັບສິນເພີ່ມ/ໜີ້ສິນເພີ່ມ */
  diff: number;
};

/** ຍອດສະກຸນຕ່າງປະເທດໃນບັນຊີ ຮອດວັນທີ end — ບັນຊີເງິນຄັງ, ເງິນກູ້, ລູກໜີ້ / ເຈົ້າໜີ້ ແລະ ການປັບຄັ້ງກ່ອນ */
const foreignBalances = async (end: string, t?: Transaction) => {
  const select = (sql: string) => sequelize.query<any>(sql, { type: QueryTypes.SELECT, replacements: { end }, transaction: t });
  const [currencies, treasuries, loans, docs, previous] = await Promise.all([
    sequelize.query<{ id: number; name: string }>("SELECT _id AS id, name FROM tbl_currency", { type: QueryTypes.SELECT, transaction: t }),
    // ບັນຊີເງິນຄັງ: ຍອດສະກຸນ = Σ amount_currency, ກີບ = Σ ໜີ້ − ມີ (ລວມແຖວປັບຄັ້ງກ່ອນ)
    select(
      `SELECT l.treasury_account_id AS tid, l.account_id, l.currency_id, a.account_code AS code, a.acountName AS name,
              SUM(l.amount_currency) AS foreign_total, SUM(l.debit - l.credit) AS book
       FROM tbl_journal_line l
       JOIN tbl_journal_entry e ON e._uuid = l.entry_id
       LEFT JOIN tbl_treasury_account a ON a._uuid = l.treasury_account_id
       WHERE l.treasury_account_id IS NOT NULL AND l.currency_id IS NOT NULL AND e.entry_date <= :end AND ${companySql("e")}
       GROUP BY l.treasury_account_id, l.account_id, l.currency_id, a.account_code, a.acountName`,
    ),
    // ເງິນກູ້ສະກຸນຕ່າງປະເທດ: ຄືບັນຊີເງິນຄັງ — ຍອດສະກຸນ = Σ amount_currency ຂອງບັນຊີເງິນກູ້, ກີບ = Σ ໜີ້ − ມີ (ໜີ້ສິນເປັນລົບ).
    // diff ບວກ = ຍອດໜີ້ເພີ່ມ (ຊັບສິນເພີ່ມ / ໜີ້ສິນຫຼຸດ) = ກຳໄລ ຄືກັນທັງສອງທາງ
    select(
      `SELECT l.account_id, l.currency_id, a.account_code AS code, a.name_la AS name,
              SUM(l.amount_currency) AS foreign_total, SUM(l.debit - l.credit) AS book
       FROM tbl_journal_line l
       JOIN tbl_journal_entry e ON e._uuid = l.entry_id
       JOIN tbl_chart_account a ON a._uuid = l.account_id
       WHERE l.treasury_account_id IS NULL AND l.currency_id IS NOT NULL AND e.entry_date <= :end AND ${companySql("e")}
         AND l.account_id IN (SELECT DISTINCT loan_account_id FROM tbl_loan WHERE currency_id IS NOT NULL AND ${companySql()})
       GROUP BY l.account_id, l.currency_id, a.account_code, a.name_la`,
    ).catch(() => [] as any[]),
    // ລູກໜີ້/ເຈົ້າໜີ້: ຍອດຄ້າງ ນ ທ້າຍເດືອນ × ອັດຕາຂອງໃບ + ການປັບຄັ້ງກ່ອນ (ແຖວກີບຢ່າງດຽວຂອງບັນຊີຄຸມ ສະກຸນນັ້ນ)
    select(
      `SELECT d.doc_kind, d.control_account_id, d.currency_id,
              SUM(d.total - COALESCE(p.paid, 0)) AS outstanding,
              SUM((d.total - COALESCE(p.paid, 0)) * d.exchange_rate) AS historical
       FROM tbl_partner_doc d
       LEFT JOIN (
         SELECT a.doc_id, SUM(a.amount) AS paid FROM tbl_partner_allocation a
         JOIN tbl_partner_payment pp ON pp._uuid = a.payment_id
         WHERE pp.status = 1 AND pp.pay_date <= :end AND ${companySql("pp")} GROUP BY a.doc_id
       ) p ON p.doc_id = d._uuid
       WHERE d.status = 1 AND d.doc_date <= :end AND d.currency_id IS NOT NULL AND ${companySql("d")}
       GROUP BY d.doc_kind, d.control_account_id, d.currency_id`,
    ).catch(() => [] as any[]),
    select(
      `SELECT l.account_id, l.currency_id, SUM(l.debit - l.credit) AS net
       FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
       WHERE e.source_type = 'FX_REVAL' AND e.entry_date <= :end AND l.treasury_account_id IS NULL AND ${companySql("e")}
         AND l.currency_id IS NOT NULL AND l.amount_currency = 0
       GROUP BY l.account_id, l.currency_id`,
    ),
  ]);
  return { currencies, treasuries, loans, docs, previous };
};

/** ຄິດຍອດທີ່ຕ້ອງປັບ ນ ທ້າຍເດືອນ */
const compute = async (month: string, t?: Transaction) => {
  const end = monthEnd(month);
  const { currencies, treasuries, loans, docs, previous } = await foreignBalances(end, t);
  const names = new Map(currencies.map((c) => [Number(c.id), c.name]));
  const balances: Omit<Item, "rate" | "target" | "diff">[] = [];
  /** ສະກຸນຕ່າງປະເທດເທົ່ານັ້ນ (ລຳດັບຊ່ອງໃນຄຳຕອບຄືເດີມ: ຊື່ ແລ້ວ ສະກຸນ ແລ້ວ ຍອດ) */
  const add = (currencyId: unknown, { kind, label, ...amounts }: Omit<Item, "rate" | "target" | "diff" | "currency" | "currency_id">) => {
    const currency = names.get(Number(currencyId));
    if (currency && currency.toUpperCase() !== "LAK") balances.push({ kind, label, currency, currency_id: Number(currencyId), ...amounts });
  };
  for (const r of treasuries) {
    add(r.currency_id, {
      kind: "treasury", label: [r.code, r.name ?? `#${r.tid}`].filter(Boolean).join(" "), account_id: Number(r.account_id),
      treasury_id: Number(r.tid), foreign: round2(Number(r.foreign_total)), book: round2(Number(r.book)),
    });
  }
  for (const r of loans) {
    add(r.currency_id, {
      kind: "loan", label: `ເງິນກູ້ ${[r.code, r.name].filter(Boolean).join(" ")}`, account_id: Number(r.account_id),
      treasury_id: null, foreign: round2(Number(r.foreign_total)), book: round2(Number(r.book)),
    });
  }
  for (const d of docs) {
    const isAr = Number(d.doc_kind) === 1;
    const prev = Number(previous.find((p) => Number(p.account_id) === Number(d.control_account_id) && Number(p.currency_id) === Number(d.currency_id))?.net ?? 0);
    add(d.currency_id, {
      kind: isAr ? "ar" : "ap", label: isAr ? "ລູກໜີ້" : "ເຈົ້າໜີ້", account_id: Number(d.control_account_id), treasury_id: null,
      foreign: round2(Number(d.outstanding)),
      // ຊັບສິນ (ລູກໜີ້) ນັບຝັ່ງໜີ້, ເຈົ້າໜີ້ ນັບຝັ່ງມີ
      book: round2(Number(d.historical) + (isAr ? prev : -prev)),
    });
  }
  // ອັດຕາທ້າຍເດືອນ — ຖາມເທື່ອດຽວຕໍ່ສະກຸນ
  const ids = [...new Set(balances.map((b) => b.currency_id))];
  const rates = new Map(await Promise.all(ids.map(async (id) => [id, await rateOf(id, end, t)] as const)));
  return balances.flatMap((b): Item[] => {
    const rate = rates.get(b.currency_id)!;
    const target = round2(b.foreign * rate);
    const diff = round2(target - b.book);
    return Math.abs(diff) >= 0.01 ? [{ ...b, rate, target, diff }] : [];
  });
};

/** ໃບປັບຂອງເດືອນທີ່ຍັງມີຜົນ / ເດືອນລ່າສຸດທີ່ລົງແລ້ວ */
const activeEntry = (month: string, t?: Transaction) =>
  JournalEntry.findOne({ where: { source_type: "FX_REVAL", source_id: month, reversal_of: null, reversed_by: null }, transaction: t });
const latestMonth = async (t?: Transaction) => {
  const [row] = await sequelize.query<{ month: string | null }>(
    `SELECT MAX(source_id) AS month FROM tbl_journal_entry WHERE source_type = 'FX_REVAL' AND reversal_of IS NULL AND reversed_by IS NULL AND ${companySql()}`,
    { type: QueryTypes.SELECT, transaction: t }
  );
  return row?.month ?? null;
};

/** POST /fx-reval/preview { month } — ລາຍການທີ່ຈະປັບ + ລົງແລ້ວບໍ່ */
export const previewFxReval = async (req: Request, res: Response) => {
  try {
    if (!(await glReady())) {
      res.status(503).json({ message: "ຍັງບໍ່ໄດ້ເປີດໃຊ້ລະບົບບັນຊີຄູ່", notReady: true });
      return;
    }
    const month = parseMonth(req.body?.month);
    const [posted, latest]: [any, string | null] = await Promise.all([activeEntry(month), latestMonth()]);
    // ລົງແລ້ວ = ຍອດໃນບັນຊີລວມການປັບນີ້ແລ້ວ — ສະແດງຍອດທີ່ຈະເປັນ ຖ້າລົງໃໝ່ ບໍ່ໄດ້ ຈຶ່ງສົ່ງສະເພາະຂໍ້ມູນໃບ
    const items = posted ? [] : await compute(month);
    res.status(200).json({
      month,
      posted: posted && { entry_number: posted.entry_number, entry_date: posted.entry_date, total: Number(posted.total_debit) },
      latest,
      items,
      // ຜົນກະທົບຕໍ່ກຳໄລ: ບວກ = ກຳໄລ (ຊັບສິນເພີ່ມ / ເຈົ້າໜີ້ຫຼຸດ), ລົບ = ຂາດທຶນ
      net: round2(items.reduce((n, i) => n + (i.kind === "ap" ? -i.diff : i.diff), 0)),
    });
  } catch (error) {
    fail(res, error, "Error previewing FX revaluation");
  }
};

/** POST /fx-reval/post { month } — ລົງໃບປັບ (ເດືອນລ່າສຸດທີ່ລົງແລ້ວ ລົງຊ້ຳໄດ້: ກັບໃບເກົ່າແລ້ວຄິດໃໝ່) */
export const postFxReval = async (req: Request, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const month = parseMonth(req.body?.month);
    const date = monthEnd(month);
    if (date > moment().utcOffset("+07:00").endOf("month").format("YYYY-MM-DD")) throw new GlError("ປັບເດືອນທີ່ຍັງບໍ່ເຖິງບໍ່ໄດ້");
    await assertOpenPeriod(date, t);
    const latest = await latestMonth(t);
    if (latest && month < latest) throw new GlError(`ປັບອັດຕາຮອດ ${moment(latest).format("MM/YYYY")} ແລ້ວ — ປັບເດືອນກ່ອນໜ້ານັ້ນບໍ່ໄດ້`);
    const actorId = Number(actorOf(req)) || null;
    const existing: any = await activeEntry(month, t);
    if (existing) await reverseEntry(existing, t, { actorId, description: `ຄິດໃໝ່ — ກັບລາຍການ ${existing.entry_number}` });

    const items = await compute(month, t);
    if (!items.length) throw new GlError("ບໍ່ມີຍອດເງິນຕາຕ່າງປະເທດທີ່ຕ້ອງປັບ");
    const gainAccount = await roleAccountId("FX_GAIN", t);
    const lossAccount = await roleAccountId("FX_LOSS", t);
    const lines: DraftLine[] = [];
    let gain = 0;
    for (const i of items) {
      // ຊັບສິນ (ເງິນຄັງ, ລູກໜີ້): diff ບວກ = ໜີ້ ບັນຊີ (ກຳໄລ); ເຈົ້າໜີ້: diff ບວກ = ມີ ບັນຊີ (ຂາດທຶນ)
      const assetSide = i.kind === "ap" ? (i.diff > 0 ? CREDIT : DEBIT) : i.diff > 0 ? DEBIT : CREDIT;
      lines.push({
        accountId: i.account_id, side: assetSide, amount: Math.abs(i.diff), currencyId: i.currency_id, lakOnly: true,
        treasuryAccountId: i.treasury_id, description: `${i.label} ${i.foreign.toLocaleString("en-US")} ${i.currency} × ${i.rate}`,
      });
      gain = round2(gain + (assetSide === DEBIT ? Math.abs(i.diff) : -Math.abs(i.diff)));
    }
    if (gain > 0) lines.push({ accountId: gainAccount, side: CREDIT, amount: gain, description: "ກຳໄລອັດຕາແລກປ່ຽນ (ຍັງບໍ່ເກີດຂຶ້ນ)" });
    if (gain < 0) lines.push({ accountId: lossAccount, side: DEBIT, amount: -gain, description: "ຂາດທຶນອັດຕາແລກປ່ຽນ (ຍັງບໍ່ເກີດຂຶ້ນ)" });
    const entry: any = await postEntry({
      date, sourceType: "FX_REVAL", sourceId: month, reference: `FXR-${month}`,
      description: `ປັບມູນຄ່າເງິນຕາຕ່າງປະເທດ ${moment(month).format("MM/YYYY")}`, lines, actorId,
    }, t);
    await t.commit();
    res.status(200).json({ message: "Successfully posted FX revaluation", data: { entry_number: entry.entry_number, net: gain } });
  } catch (error) {
    await t.rollback();
    fail(res, error, "Error posting FX revaluation");
  }
};

/** DELETE /fx-reval/:month — ຍົກເລີກໃບປັບຂອງເດືອນລ່າສຸດ */
export const undoFxReval = async (req: Request<{ month: string }>, res: Response) => {
  const t = await sequelize.transaction();
  try {
    const month = parseMonth(req.params.month);
    if ((await latestMonth(t)) !== month) throw new GlError("ຍົກເລີກໄດ້ສະເພາະເດືອນລ່າສຸດທີ່ປັບ");
    const entry: any = await activeEntry(month, t);
    if (!entry) throw new GlError("ບໍ່ພົບໃບປັບຂອງເດືອນນີ້");
    await reverseEntry(entry, t, { actorId: Number(actorOf(req)) || null, description: `ຍົກເລີກການປັບອັດຕາ ${moment(month).format("MM/YYYY")}` });
    await t.commit();
    res.status(200).json({ message: "Successfully removed FX revaluation" });
  } catch (error) {
    await t.rollback();
    fail(res, error, "Error removing FX revaluation");
  }
};
