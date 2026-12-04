import Currency from "../models/currencyModel";
import { decimalsOf } from "../utils/loanSchedule";
import { remember } from "./remember";

const BASE = "LAK";

/** ສະກຸນເງິນທັງໝົດ (_id → ແຖວ) — ຕາຕະລາງກາງ ບໍ່ເທົ່າໃດແຖວ ແຕ່ເກືອບທຸກໜ້າບັນຊີຕ້ອງໃຊ້ຊື່ / ສັນຍາລັກ */
export const currencyMap = remember([Currency], async () =>
  new Map(((await Currency.findAll({ raw: true })) as any[]).map((c) => [Number(c._id), c])));

/** ທົດສະນິຍົມຂອງສະກຸນ (ກີບ = 0) */
export const currencyDecimals = async (currencyId: number | null | undefined) =>
  decimalsOf(currencyId ? (await currencyMap()).get(Number(currencyId))?.name : BASE);

/** _id ຂອງສະກຸນຫຼັກ (ກີບ) */
export const baseCurrencyId = async (): Promise<number | null> =>
  [...(await currencyMap()).values()].find((c) => String(c.name).toUpperCase() === BASE)?._id ?? null;

/** ສະກຸນຫຼັກ (ກີບ) ຫຼື ບໍ່ລະບຸ — ບໍ່ຕ້ອງຖາມອັດຕາ */
export const isBaseCurrencyId = async (currencyId: number | null | undefined) => {
  if (!currencyId) return true;
  const row = (await currencyMap()).get(Number(currencyId));
  return !row || String(row.name ?? "").toUpperCase() === BASE;
};
