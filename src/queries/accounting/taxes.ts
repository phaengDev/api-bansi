import { QueryTypes, type Transaction } from "sequelize";
import sequelize from "../../config/database";
import { companySql } from "../../utils/tenant";

export type LaterPaid = { amount: number; output: number; input: number };

/**
 * ການນຳສົ່ງທີ່ຈ່າຍຫຼັງວັນທີ end ສຳລັບງວດທີ່ສິ້ນສຸດກ່ອນ/ໃນວັນທີ end (ປະເພດອາກອນ → ຍອດ) — ຍອດຂອງສະໝຸດບັນຊີຮອດ end ຍັງບໍ່ລວມ
 * (ລົງວັນທີຈ່າຍ) ຈຶ່ງຕ້ອງຫັກອອກ ບໍ່ດັ່ງນັ້ນງວດດຽວກັນຈະຈ່າຍຊ້ຳໄດ້ (ເຊັ່ນ ອາກອນເດືອນ 10 ຈ່າຍວັນທີ 12/11)
 */
export const taxPaidLater = async (end: string, t?: Transaction) => {
  const rows = await sequelize.query<any>(
    `SELECT tax_kind, SUM(amount) AS amount, SUM(vat_output) AS vat_output, SUM(vat_input) AS vat_input FROM tbl_tax_payment
     WHERE status = 1 AND period_end <= :end AND pay_date > :end AND ${companySql()} GROUP BY tax_kind`,
    { type: QueryTypes.SELECT, replacements: { end }, transaction: t }
  );
  return new Map<number, LaterPaid>(rows.map((r) => [
    Number(r.tax_kind), { amount: Number(r.amount) || 0, output: Number(r.vat_output) || 0, input: Number(r.vat_input) || 0 },
  ]));
};
