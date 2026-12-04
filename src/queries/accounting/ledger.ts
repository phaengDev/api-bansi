import { QueryTypes, type Transaction } from "sequelize";
import sequelize from "../../config/database";
import GlMapping from "../../models/glMapping";
import { companySql } from "../../utils/tenant";

/** ບັນຊີຂອງຫຼາຍບົດບາດ (ຜັງບັນຊີ → ຜູກບັນຊີ) ໃນ query ດຽວ — ຍັງບໍ່ຜູກ = ບໍ່ມີໃນ Map */
export const roleAccounts = async (roles: string[], t?: Transaction) => {
  const rows = await GlMapping.findAll({
    where: { source_type: "ROLE", source_key: roles }, attributes: ["source_key", "account_id"], raw: true, transaction: t,
  }) as any[];
  return new Map<string, number>(rows.filter((r) => Number(r.account_id)).map((r) => [String(r.source_key), Number(r.account_id)]));
};

/** ຍອດ (ມີ − ໜີ້) ຂອງຫຼາຍບັນຊີ ຮອດວັນທີ — ລາຍການທີ່ກັບແລ້ວ ຫັກກັນເອງໃນຍອດ; ບໍ່ມີລາຍການ = ບໍ່ມີໃນ Map */
export const creditBalances = async (accountIds: number[], end: string, t?: Transaction) => {
  if (!accountIds.length) return new Map<number, number>();
  const rows = await sequelize.query<{ id: number; total: string }>(
    `SELECT l.account_id AS id, SUM(l.credit - l.debit) AS total FROM tbl_journal_line l JOIN tbl_journal_entry e ON e._uuid = l.entry_id
     WHERE l.account_id IN (:accountIds) AND e.entry_date <= :end AND ${companySql("e")}
     GROUP BY l.account_id`,
    { type: QueryTypes.SELECT, replacements: { accountIds, end }, transaction: t }
  );
  return new Map(rows.map((r) => [Number(r.id), Number(r.total) || 0]));
};
