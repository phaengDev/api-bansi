"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.creditBalancesByCurrency = exports.creditBalances = exports.roleAccounts = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const glMapping_1 = __importDefault(require("../../models/glMapping"));
const money_1 = require("../../utils/money");
const tenant_1 = require("../../utils/tenant");
const currencies_1 = require("../currencies");
/** ບັນຊີຂອງຫຼາຍບົດບາດ (ຜັງບັນຊີ → ຜູກບັນຊີ) ໃນ query ດຽວ — ຍັງບໍ່ຜູກ = ບໍ່ມີໃນ Map */
const roleAccounts = async (roles, t) => {
    const rows = await glMapping_1.default.findAll({
        where: { source_type: "ROLE", source_key: roles }, attributes: ["source_key", "account_id"], raw: true, transaction: t,
    });
    return new Map(rows.filter((r) => Number(r.account_id)).map((r) => [String(r.source_key), Number(r.account_id)]));
};
exports.roleAccounts = roleAccounts;
/** ຍອດ (ມີ − ໜີ້) ຂອງຫຼາຍບັນຊີ ຮອດວັນທີ — ລາຍການທີ່ກັບແລ້ວ ຫັກກັນເອງໃນຍອດ; ບໍ່ມີລາຍການ = ບໍ່ມີໃນ Map */
const creditBalances = async (accountIds, end, t) => {
    if (!accountIds.length)
        return new Map();
    const rows = await database_1.default.query(`SELECT l.account_id AS id, SUM(l.credit - l.debit) AS total FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
     WHERE l.account_id IN (:accountIds) AND e.entry_date <= :end AND ${(0, tenant_1.companySql)("e")}
     GROUP BY l.account_id`, { type: sequelize_1.QueryTypes.SELECT, replacements: { accountIds, end }, transaction: t });
    return new Map(rows.map((r) => [Number(r.id), Number(r.total) || 0]));
};
exports.creditBalances = creditBalances;
/** ຍອດ (ມີ − ໜີ້) ຂອງບັນຊີ ແຍກຕາມສະກຸນຂອງລາຍການ (ເປັນສະກຸນນັ້ນ) ຮອດວັນທີ — ແຖວທີ່ບໍ່ບອກສະກຸນ = ສະກຸນຫຼັກ */
const creditBalancesByCurrency = async (accountId, end, t) => {
    const rows = await database_1.default.query(`SELECT l.currency_id, -SUM(l.amount_currency) AS total FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
     WHERE l.account_id = :accountId AND e.entry_date <= :end AND ${(0, tenant_1.companySql)("e")}
     GROUP BY l.currency_id`, { type: sequelize_1.QueryTypes.SELECT, replacements: { accountId, end }, transaction: t });
    const base = await (0, currencies_1.baseCurrencyId)();
    const totals = new Map();
    for (const row of rows) {
        const currency = Number(row.currency_id ?? base);
        totals.set(currency, (0, money_1.round2)((totals.get(currency) ?? 0) + (0, money_1.round2)(row.total)));
    }
    return totals;
};
exports.creditBalancesByCurrency = creditBalancesByCurrency;
