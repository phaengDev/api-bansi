"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.lastReconciliations = exports.unclearedCounts = exports.bookBalances = exports.treasuriesAndBanks = exports.treasuryAccounts = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const journalHelpers_1 = require("../../controllers/bansi/journalHelpers");
const money_1 = require("../../utils/money");
const tenant_1 = require("../../utils/tenant");
/** ບັນຊີເງິນຄັງທີ່ໃຊ້ງານ ພ້ອມສະກຸນ ແລະ ທະນາຄານ */
const treasuryAccounts = async () => {
    const rows = await database_1.default.query(`SELECT a._uuid AS id, a.account_code AS code, a.acountName AS name, a.acount_number AS number, b.abbr AS bank, c.name AS currency, ta.type_code
     FROM tbl_treasury_account a
     LEFT JOIN tbl_type_treasury tt ON tt._uuid = a.type_treasuryid
     LEFT JOIN tbl_currency c ON c._id = tt.currencyId
     LEFT JOIN tbl_type_account ta ON ta._uuid = tt.typeId
     LEFT JOIN tbl_banks b ON b._uuid = a.bankId
     WHERE a.status = 1 AND ${(0, tenant_1.companySql)("a")}
     ORDER BY a.sort ASC, a._uuid ASC`, { type: sequelize_1.QueryTypes.SELECT });
    return rows.map((r) => ({
        id: Number(r.id), code: r.code ?? null, name: r.name, number: r.number ?? null, bank: r.bank ?? null, currency: r.currency ?? null,
        is_cash: String(r.type_code ?? "") === journalHelpers_1.CASH_CLASS_CODE,
    }));
};
exports.treasuryAccounts = treasuryAccounts;
/** ບັນຊີເງິນຄັງທີ່ມີລາຍການໃນສະໝຸດບັນຊີແລ້ວ */
const usedTreasuryIds = async () => {
    const rows = await database_1.default.query(`SELECT DISTINCT treasury_account_id AS id FROM tbl_journal_line WHERE treasury_account_id IS NOT NULL AND ${(0, tenant_1.companySql)()}`, { type: sequelize_1.QueryTypes.SELECT });
    return new Set(rows.map((r) => Number(r.id)));
};
/** ບັນຊີເງິນຄັງທັງໝົດ + ສ່ວນທີ່ຕ້ອງກະທົບຍອດ (ບໍ່ແມ່ນເງິນສົດ ແລະ ມີລາຍການແລ້ວ) */
const treasuriesAndBanks = async () => {
    const [accounts, used] = await Promise.all([(0, exports.treasuryAccounts)(), usedTreasuryIds()]);
    return { accounts, banks: accounts.filter((a) => !a.is_cash && used.has(a.id)) };
};
exports.treasuriesAndBanks = treasuriesAndBanks;
/** ຍອດສະກຸນຂອງບັນຊີເງິນຄັງ ນ ວັນທີ (ໜີ້ + / ມີ −) — id → ຍອດ (ບໍ່ມີລາຍການ = ບໍ່ມີໃນ Map) */
const bookBalances = async (ids, date, t) => {
    if (!ids.length)
        return new Map();
    const rows = await database_1.default.query(`SELECT l.treasury_account_id AS id, SUM(l.amount_currency) AS total
     FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
     WHERE l.treasury_account_id IN (:ids) AND e.entry_date <= :date AND ${(0, tenant_1.companySql)("e")}
     GROUP BY l.treasury_account_id`, { type: sequelize_1.QueryTypes.SELECT, replacements: { ids, date }, transaction: t });
    return new Map(rows.map((r) => [Number(r.id), (0, money_1.round2)(Number(r.total))]));
};
exports.bookBalances = bookBalances;
/** ແຖວທີ່ຍັງບໍ່ໄດ້ກະທົບຍອດ ຕໍ່ບັນຊີ */
const unclearedCounts = async () => {
    const rows = await database_1.default.query(`SELECT treasury_account_id AS id, COUNT(*) AS n FROM tbl_journal_line
     WHERE treasury_account_id IS NOT NULL AND reconciliation_id IS NULL AND amount_currency <> 0 AND ${(0, tenant_1.companySql)()} GROUP BY treasury_account_id`, { type: sequelize_1.QueryTypes.SELECT });
    return new Map(rows.map((r) => [Number(r.id), Number(r.n)]));
};
exports.unclearedCounts = unclearedCounts;
/** ການກະທົບຍອດຄັ້ງລ່າສຸດ ຂອງແຕ່ລະບັນຊີ */
const lastReconciliations = async () => {
    const rows = await database_1.default.query(`SELECT treasury_account_id, _uuid, statement_date, statement_balance FROM (
       SELECT treasury_account_id, _uuid, statement_date, statement_balance,
              ROW_NUMBER() OVER (PARTITION BY treasury_account_id ORDER BY statement_date DESC, _uuid DESC) AS latest
       FROM tbl_bank_reconciliation WHERE ${(0, tenant_1.companySql)()}
     ) r WHERE latest = 1`, { type: sequelize_1.QueryTypes.SELECT });
    return new Map(rows.map((r) => [
        Number(r.treasury_account_id), { id: Number(r._uuid), statement_date: r.statement_date, statement_balance: Number(r.statement_balance) },
    ]));
};
exports.lastReconciliations = lastReconciliations;
