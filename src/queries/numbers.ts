import { Op, cast, col, fn, where, type ModelStatic, type Transaction } from "sequelize";

/** ລະຫັດຖັດໄປແບບ PREFIX000001 = ເລກສູງສຸດທີ່ມີ + 1 (ລະຫັດທີ່ພິມເອງ ແລະ ບໍ່ແມ່ນຕົວເລກ ບໍ່ນັບ) */
export const nextNumber = async (model: ModelStatic<any>, field: string, prefix: string, digits = 6, t?: Transaction) => {
  const tail = fn("SUBSTRING", col(field), prefix.length + 1);
  const row: any = await model.findOne({
    attributes: [[fn("MAX", cast(tail, "UNSIGNED")), "last"]],
    where: { [Op.and]: [{ [field]: { [Op.like]: `${prefix}%` } }, where(tail, { [Op.regexp]: "^[0-9]+$" })] },
    raw: true, transaction: t,
  });
  return `${prefix}${String((Number(row?.last) || 0) + 1).padStart(digits, "0")}`;
};
