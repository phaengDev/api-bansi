import { Request, Response } from "express";
import { Op, Transaction, col, fn, literal } from "sequelize";
import { maxid, url } from "../../utils";
import AccountMovement from "../../models/accountMovement";
import Banks from "../../models/bankModel";
import Currency from "../../models/currencyModel";
import FiscalYear from "../../models/fiscalYear";
import JournalEntry from "../../models/journalEntry";
import JournalLine from "../../models/journalLine";
import OpeningBalance from "../../models/openingBalance";
import TreasuryAccount from "../../models/treasuryAcount";
import TypeTreasury from "../../models/typeTreasury";
import { KIND_HELD, KIND_USABLE, MOVE_IN, MOVE_OUT, moveBalance } from "./accountMovement";
import { actorOf, sendError } from "./bansiHelpers";
import { rateOf, replyGlError, round2 } from "./glCore";
import { accountOpeningId, postAccountOpening } from "./glPosting";

/** ຍອດເລີ່ມຕົ້ນຂອງບັນຊີເງິນຄັງທີ່ຢູ່ໃນບັນຊີແທ້ (ປະຫວັດການເຄື່ອນໄຫວ + JV) */
type Start = {
  account_id: number;
  /** true = ບັນຊີເລີ່ມໃຊ້ໃນປີນີ້: ຍອດຍົກມາ = ຍອດເລີ່ມຕົ້ນແທ້ (ບັນທຶກແລ້ວປ່ຽນຍອດເງິນ + ລົງ JV) */
  real: boolean;
  /** ວັນທີຂອງ JV — ໃບເກົ່າຢູ່ວັນທີເດີມ, ຍັງບໍ່ມີ = ວັນເລີ່ມປີ */
  date: string;
  balance_usable: number;
  balance_held: number;
  entry_number: string | null;
};

/**
 * ບັນຊີໃດ "ເລີ່ມໃຊ້ໃນປີນີ້" — ຍອດຍົກມາຂອງມັນເປັນຍອດເລີ່ມຕົ້ນແທ້; ບັນຊີທີ່ໃຊ້ມາກ່ອນປີນີ້ ຍອດຢູ່ໃນບັນຊີແລ້ວ ຈຶ່ງເກັບເປັນພາບຖ່າຍ
 * ເທົ່ານັ້ນ (ລົງອີກ = ນັບຊ້ຳ). ເລີ່ມໃນປີນີ້ = ຍອດເລີ່ມຕົ້ນທີ່ລົງແລ້ວມີວັນທີຢູ່ໃນປີ, ຫຼື ຍັງບໍ່ມີ ແລະ ບໍ່ມີການເຄື່ອນໄຫວກ່ອນປີ.
 * ຍອດ ≠ ຜົນລວມປະຫວັດ ຫຼື ≠ JV (ຂໍ້ມູນເກົ່າກ່ອນມີປະຫວັດ) = ບໍ່ຮູ້ຍອດເລີ່ມຕົ້ນແນ່ນອນ → ພາບຖ່າຍ
 */
const startsOf = async (accounts: any[], fiscal: FiscalYear, t?: Transaction): Promise<Map<number, Start>> => {
  const ids = accounts.map((a) => Number(a._uuid));
  if (!ids.length) return new Map();
  const signed = `CASE WHEN direction = ${MOVE_IN} THEN amount ELSE -amount END`;
  const day = (condition: string) => literal(`DATE_FORMAT(MIN(CASE WHEN ${condition} THEN movement_date END), '%Y-%m-%d')`);
  const [moves, entries] = await Promise.all([
    AccountMovement.findAll({
      attributes: [
        "account_id", "balance_kind",
        [literal(`SUM(${signed})`), "total"],
        [literal(`SUM(CASE WHEN source_type = 'OPENING' THEN ${signed} ELSE 0 END)`), "opening"],
        [day("source_type = 'OPENING'"), "opened"],
        [day("source_type <> 'OPENING'"), "used"],
      ],
      where: { account_id: { [Op.in]: ids }, status: 1 },
      group: ["account_id", "balance_kind"],
      raw: true,
      transaction: t,
    }) as unknown as Promise<{ account_id: number; balance_kind: number; total: string; opening: string; opened: string | null; used: string | null }[]>,
    JournalEntry.findAll({
      where: { source_type: "OPENING", source_id: { [Op.in]: ids.map(accountOpeningId) }, reversal_of: null, reversed_by: null },
      attributes: ["_uuid", "source_id", "entry_date", "entry_number"],
      raw: true,
      transaction: t,
    }) as unknown as Promise<{ _uuid: number; source_id: string; entry_date: string; entry_number: string }[]>,
  ]);
  const lines = (entries.length
    ? await JournalLine.findAll({
        where: { entry_id: { [Op.in]: entries.map((e) => e._uuid) }, treasury_account_id: { [Op.in]: ids } },
        attributes: ["entry_id", "amount_currency"], raw: true, transaction: t,
      })
    : []) as unknown as { entry_id: number; amount_currency: string }[];

  const first = (dates: (string | null | undefined)[]) => dates.filter((d): d is string => !!d).sort()[0] ?? null;
  const from = String(fiscal.start_date);
  const until = String(fiscal.end_date);
  return new Map(accounts.map((a) => {
    const id = Number(a._uuid);
    const own = moves.filter((m) => Number(m.account_id) === id);
    const of = (kind: number, field: "total" | "opening") => round2(Number(own.find((m) => Number(m.balance_kind) === kind)?.[field]) || 0);
    const usable = of(KIND_USABLE, "opening");
    const held = of(KIND_HELD, "opening");
    const entry = entries.find((e) => e.source_id === accountOpeningId(id));
    const posted = entry ? round2(lines.filter((l) => Number(l.entry_id) === Number(entry._uuid)).reduce((n, l) => n + Number(l.amount_currency), 0)) : null;
    const known = of(KIND_USABLE, "total") === round2(Number(a.balance_treasury) || 0)
      && of(KIND_HELD, "total") === round2(Number(a.balance_unable) || 0)
      && (posted === null || posted === round2(usable + held));
    const opened = entry ? String(entry.entry_date) : usable || held ? first(own.map((m) => m.opened)) : null;
    const used = first(own.map((m) => m.used));
    const real = known && (opened ? opened >= from && opened <= until : !used || used >= from);
    return [id, { account_id: id, real, date: opened ?? from, balance_usable: usable, balance_held: held, entry_number: entry?.entry_number ?? null }];
  }));
};

/** ອັດຕາແລກປ່ຽນ ວັນເລີ່ມປີ ຂອງແຕ່ລະສະກຸນ (ຄືກັບທີ່ JV ໃຊ້) — null = ຍັງບໍ່ມີອັດຕາ */
const startRates = async (fiscal: FiscalYear) => {
  const types: any[] = await TypeTreasury.findAll({ attributes: ["currencyId"], group: ["currencyId"], raw: true });
  const ids = types.map((r) => Number(r.currencyId)).filter(Boolean);
  const rates = await Promise.all(ids.map((id) => rateOf(id, String(fiscal.start_date)).catch(() => null)));
  return Object.fromEntries(ids.map((id, i) => [id, rates[i]]));
};

/**
 * ຍອດຍົກມາຂອງປີໜຶ່ງ — body { fiscal_id }; ຄືນແຖວທີ່ບັນທຶກໄວ້ (data), ຂໍ້ມູນປີ, ຍອດເລີ່ມຕົ້ນແທ້ຂອງແຕ່ລະບັນຊີ (starts) ແລະ
 * ອັດຕາແລກປ່ຽນວັນເລີ່ມປີ (rates)
 */
export const getOpeningBalances = async (req: Request, res: Response) => {
  try {
    const fiscal_id = Number((req.body || {}).fiscal_id);
    if (!fiscal_id) {
      res.status(400).json({ message: "ກະລຸນາເລືອກປີການເງິນ" });
      return;
    }
    const [fiscal, data] = await Promise.all([
      FiscalYear.findByPk(fiscal_id),
      OpeningBalance.findAll({
        where: { fiscal_id, status: 1 },
        include: [
          {
            model: TreasuryAccount,
            as: "account",
            include: [
              {
                model: Banks,
                as: "banks",
                attributes: { include: [[fn("CONCAT", literal(`'${url()}/logo/'`), col("account->banks.logo")), "url"]] },
              },
              { model: TypeTreasury, as: "treasury", include: [{ model: Currency, as: "currency" }] },
            ],
          },
        ],
      }),
    ]);
    if (!fiscal) {
      res.status(404).json({ message: "ບໍ່ພົບປີການເງິນ" });
      return;
    }
    const accounts = await TreasuryAccount.findAll({ attributes: ["_uuid", "balance_treasury", "balance_unable"], raw: true });
    const [starts, rates] = await Promise.all([startsOf(accounts, fiscal), startRates(fiscal)]);
    res.status(200).json({ fiscal, data, total: data.length, starts: [...starts.values()], rates });
  } catch (error) {
    sendError(res, error, "Error getting opening balances");
  }
};

/**
 * ບັນທຶກຍອດຍົກມາ — body { fiscal_id, items: [{ account_id, balance_usable, balance_held, description? }] } (ສົ່ງສະເພາະບັນຊີທີ່ແກ້).
 * ບັນຊີທີ່ເລີ່ມໃຊ້ໃນປີນີ້ (startsOf): ສ່ວນຕ່າງເຂົ້າ/ອອກ ຍອດເງິນຂອງບັນຊີ + ລົງ JV ຍອດເລີ່ມຕົ້ນ (ໜີ້ ເງິນ / ມີ ທຶນຍົກມາ) — ແກ້ຊ້ຳໄດ້
 * ເຖິງວ່າມີລາຍການແລ້ວ ເພາະປ່ຽນສະເພາະສ່ວນຕ່າງ. ບັນຊີອື່ນ: ເກັບພາບຖ່າຍເທົ່ານັ້ນ. ປີ ຫຼື ງວດທີ່ປິດແລ້ວແກ້ບໍ່ໄດ້
 */
export const saveOpeningBalances = async (req: Request, res: Response) => {
  const t = await OpeningBalance.sequelize!.transaction();
  const fail = async (message: string) => {
    await t.rollback();
    res.status(400).json({ message });
  };
  try {
    const fiscal_id = Number(req.body?.fiscal_id);
    const items = (Array.isArray(req.body?.items) ? (req.body.items as any[]) : []).filter((item) => Number(item?.account_id));
    // ລັອກບັນຊີກ່ອນອ່ານຢ່າງອື່ນ — ຍອດ ແລະ ປະຫວັດທີ່ອ່ານຕໍ່ຈາກນີ້ແມ່ນຫຼ້າສຸດ (ຄົນອື່ນບັນທຶກເງິນພ້ອມກັນບໍ່ໄດ້)
    const accounts: any[] = await TreasuryAccount.findAll({
      where: { _uuid: { [Op.in]: items.map((item) => Number(item.account_id)) } }, order: [["_uuid", "ASC"]],
      transaction: t, lock: t.LOCK.UPDATE,
    });
    const fiscal = fiscal_id ? await FiscalYear.findByPk(fiscal_id, { transaction: t }) : null;
    if (!fiscal) return fail("ບໍ່ພົບປີການເງິນ");
    if (fiscal.status === 2) return fail(`ປີການເງິນ ${fiscal.fiscal_code} ປິດບັນຊີແລ້ວ — ແກ້ຍອດຍົກມາບໍ່ໄດ້`);
    const starts = await startsOf(accounts, fiscal, t);
    // maxid ອ່ານນອກ transaction ຈຶ່ງເຫັນແຕ່ແຖວທີ່ commit ແລ້ວ — ເອົາເລກເລີ່ມເທື່ອດຽວແລ້ວບວກເອງ
    let nextId = await maxid(OpeningBalance, "_uuid");
    const createby = actorOf(req);
    const actorId = Number(createby) || null;
    let saved = 0;
    let posted = 0;
    for (const item of items) {
      const account_id = Number(item.account_id);
      const account = accounts.find((a) => Number(a._uuid) === account_id);
      const start = starts.get(account_id);
      if (!account || !start) return fail("ບໍ່ພົບບັນຊີເງິນຄັງ");
      const usable = round2(Number(item.balance_usable) || 0);
      const held = round2(Number(item.balance_held) || 0);
      if (usable < 0 || held < 0) return fail(`ຍອດຍົກມາຂອງ ${account.account_code ?? ""} ${account.acountName} ຕ້ອງບໍ່ຕິດລົບ`);
      if (start.real) {
        const changes = [
          { kind: KIND_USABLE, diff: round2(usable - start.balance_usable), balance: Number(account.balance_treasury) || 0 },
          { kind: KIND_HELD, diff: round2(held - start.balance_held), balance: Number(account.balance_unable) || 0 },
        ].filter((c) => c.diff);
        if (changes.some((c) => round2(c.balance + c.diff) < 0)) {
          return fail(`ຫຼຸດຍອດຍົກມາຂອງ ${account.account_code ?? ""} ${account.acountName} ບໍ່ໄດ້ — ເງິນຖືກໃຊ້ໄປແລ້ວ ຍອດບັນຊີຈະຕິດລົບ`);
        }
        for (const { kind, diff } of changes) {
          await moveBalance(account, {
            direction: diff > 0 ? MOVE_IN : MOVE_OUT, amount: diff, kind: kind as typeof KIND_USABLE | typeof KIND_HELD, source: "OPENING", date: start.date,
            description: `${start.entry_number ? "ແກ້ຍອດຍົກມາ" : "ຍອດຍົກມາ"} ${fiscal.fiscal_code}`, actorId,
          }, t);
        }
        if (changes.length) {
          await postAccountOpening(account_id, round2(usable + held), start.date, t, actorId);
          posted++;
        }
      }
      const values = { balance_usable: usable, balance_held: held, description: item.description || null, status: 1, updatedAt: new Date() };
      const existing = await OpeningBalance.findOne({ where: { fiscal_id, account_id }, transaction: t });
      if (existing) await existing.update(values, { transaction: t });
      else await OpeningBalance.create({ ...values, _uuid: nextId++, fiscal_id, account_id, createby, createdAt: new Date() }, { transaction: t });
      saved++;
    }
    await t.commit();
    res.status(200).json({ message: "Successfully saved opening balances", saved, posted });
  } catch (error) {
    await t.rollback();
    if (replyGlError(res, error)) return;
    sendError(res, error, "Error saving opening balances");
  }
};
