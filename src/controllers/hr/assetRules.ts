import { Op, Transaction } from "sequelize";
import { AssetIssue, AssetItem, CONDITION_DAMAGED, CONDITION_LOST, ISSUE_HOLDING, ISSUE_RETURNED } from "../../models/asset";

/**
 * ຊັບສິນທີ່ເບີກໃຫ້ພະນັກງານ — ສ່ວນທີ່ເງິນເດືອນ ແລະ ການລາອອກໃຊ້ (ແຍກຈາກ assetController ເພື່ອບໍ່ໃຫ້ import ວົນກັບ payrollController)
 */

export const CONDITION_NAMES: Record<number, string> = { 1: "ສະພາບດີ", [CONDITION_DAMAGED]: "ເສຍຫາຍ", [CONDITION_LOST]: "ເສຍ / ຫາຍ" };

export type AssetDue = { amount: number; note: string | null };

/**
 * ຄ່າຊັບສິນທີ່ຕ້ອງຫັກໃນໃບເງິນເດືອນເດືອນ period ສະກຸນ currencyId (null = ກີບ) — ພະນັກງານ → ຍອດ + ລາຍການ ("ໂນດບຸກ (ເສຍຫາຍ)")
 */
export const assetDuesByEmployee = async (ids: number[], period: string, currencyId: number | null, t?: Transaction) => {
  const result = new Map<number, AssetDue>();
  if (!ids.length) return result;
  const rows = await AssetIssue.findAll({
    where: {
      employee_id: { [Op.in]: ids }, status: ISSUE_RETURNED, deduct_period: period, deduction: { [Op.gt]: 0 }, currency_id: currencyId ?? null,
    },
    attributes: ["employee_id", "deduction", "return_condition"],
    include: [{ model: AssetItem, as: "item", attributes: ["name"] }],
    order: [["_uuid", "ASC"]],
    transaction: t,
  });
  const notes = new Map<number, string[]>();
  for (const row of rows) {
    const id = Number(row.employee_id);
    const due = result.get(id) ?? { amount: 0, note: null };
    due.amount += Number(row.deduction) || 0;
    result.set(id, due);
    const list = notes.get(id) ?? [];
    list.push(`${row.item?.name ?? "ຊັບສິນ"} (${CONDITION_NAMES[Number(row.return_condition)] ?? ""})`);
    notes.set(id, list);
  }
  for (const [id, due] of result) due.note = (notes.get(id) ?? []).join(", ").slice(0, 255) || null;
  return result;
};

/** ຈຳນວນລາຍການທີ່ແຕ່ລະຄົນຍັງຖືຢູ່ (ຍັງບໍ່ສົ່ງຄືນ) — ໜ້າລາອອກເຕືອນ */
export const heldCountsOf = async (ids: number[]) => {
  const result = new Map<number, number>();
  if (!ids.length) return result;
  const rows = await AssetIssue.findAll({
    where: { employee_id: { [Op.in]: [...new Set(ids)] }, status: ISSUE_HOLDING },
    attributes: ["employee_id"],
    raw: true,
  });
  for (const row of rows as any[]) result.set(Number(row.employee_id), (result.get(Number(row.employee_id)) ?? 0) + 1);
  return result;
};
