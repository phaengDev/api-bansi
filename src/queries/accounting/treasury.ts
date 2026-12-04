import { QueryTypes, type Transaction } from "sequelize";
import sequelize from "../../config/database";
import { CASH_CLASS_CODE } from "../../controllers/bansi/journalHelpers";
import { round2 } from "../../controllers/bansi/glCore";
import { companySql } from "../../utils/tenant";

export type Treasury = {
  id: number; code: string | null; name: string; number: string | null; bank: string | null; currency: string | null; is_cash: boolean;
};

/** ບັນຊີເງິນຄັງທີ່ໃຊ້ງານ ພ້ອມສະກຸນ ແລະ ທະນາຄານ */
export const treasuryAccounts = async (): Promise<Treasury[]> => {
  const rows = await sequelize.query<any>(
    `SELECT a._uuid AS id, a.account_code AS code, a.acountName AS name, a.acount_number AS number, b.abbr AS bank, c.name AS currency, ta.type_code
     FROM tbl_treasury_account a
     LEFT JOIN tbl_type_treasury tt ON tt._uuid = a.type_treasuryid
     LEFT JOIN tbl_currency c ON c._id = tt.currencyId
     LEFT JOIN tbl_type_account ta ON ta._uuid = tt.typeId
     LEFT JOIN tbl_banks b ON b._uuid = a.bankId
     WHERE a.status = 1 AND ${companySql("a")}
     ORDER BY a.sort ASC, a._uuid ASC`,
    { type: QueryTypes.SELECT }
  );
  return rows.map((r) => ({
    id: Number(r.id), code: r.code ?? null, name: r.name, number: r.number ?? null, bank: r.bank ?? null, currency: r.currency ?? null,
    is_cash: String(r.type_code ?? "") === CASH_CLASS_CODE,
  }));
};

/** ບັນຊີເງິນຄັງທີ່ມີລາຍການໃນສະໝຸດບັນຊີແລ້ວ */
const usedTreasuryIds = async () => {
  const rows = await sequelize.query<{ id: number }>(
    `SELECT DISTINCT treasury_account_id AS id FROM tbl_journal_line WHERE treasury_account_id IS NOT NULL AND ${companySql()}`,
    { type: QueryTypes.SELECT }
  );
  return new Set(rows.map((r) => Number(r.id)));
};

/** ບັນຊີເງິນຄັງທັງໝົດ + ສ່ວນທີ່ຕ້ອງກະທົບຍອດ (ບໍ່ແມ່ນເງິນສົດ ແລະ ມີລາຍການແລ້ວ) */
export const treasuriesAndBanks = async () => {
  const [accounts, used] = await Promise.all([treasuryAccounts(), usedTreasuryIds()]);
  return { accounts, banks: accounts.filter((a) => !a.is_cash && used.has(a.id)) };
};

/** ຍອດສະກຸນຂອງບັນຊີເງິນຄັງ ນ ວັນທີ (ໜີ້ + / ມີ −) — id → ຍອດ (ບໍ່ມີລາຍການ = ບໍ່ມີໃນ Map) */
export const bookBalances = async (ids: number[], date: string, t?: Transaction) => {
  if (!ids.length) return new Map<number, number>();
  const rows = await sequelize.query<{ id: number; total: string }>(
    `SELECT l.treasury_account_id AS id, SUM(l.amount_currency) AS total
     FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
     WHERE l.treasury_account_id IN (:ids) AND e.entry_date <= :date AND ${companySql("e")}
     GROUP BY l.treasury_account_id`,
    { type: QueryTypes.SELECT, replacements: { ids, date }, transaction: t }
  );
  return new Map(rows.map((r) => [Number(r.id), round2(Number(r.total))]));
};

/** ແຖວທີ່ຍັງບໍ່ໄດ້ກະທົບຍອດ ຕໍ່ບັນຊີ */
export const unclearedCounts = async () => {
  const rows = await sequelize.query<{ id: number; n: number }>(
    `SELECT treasury_account_id AS id, COUNT(*) AS n FROM tbl_journal_line
     WHERE treasury_account_id IS NOT NULL AND reconciliation_id IS NULL AND amount_currency <> 0 AND ${companySql()} GROUP BY treasury_account_id`,
    { type: QueryTypes.SELECT }
  );
  return new Map(rows.map((r) => [Number(r.id), Number(r.n)]));
};

export type LastReconciliation = { id: number; statement_date: string; statement_balance: number };

/** ການກະທົບຍອດຄັ້ງລ່າສຸດ ຂອງແຕ່ລະບັນຊີ */
export const lastReconciliations = async () => {
  const rows = await sequelize.query<any>(
    `SELECT treasury_account_id, _uuid, statement_date, statement_balance FROM (
       SELECT treasury_account_id, _uuid, statement_date, statement_balance,
              ROW_NUMBER() OVER (PARTITION BY treasury_account_id ORDER BY statement_date DESC, _uuid DESC) AS latest
       FROM tbl_bank_reconciliation WHERE ${companySql()}
     ) r WHERE latest = 1`,
    { type: QueryTypes.SELECT }
  );
  return new Map<number, LastReconciliation>(rows.map((r) => [
    Number(r.treasury_account_id), { id: Number(r._uuid), statement_date: r.statement_date, statement_balance: Number(r.statement_balance) },
  ]));
};
