import { Op, type Transaction } from "sequelize";
import ExchangeRate from "../models/exchangeRate";
import { currentCompanyId } from "../utils/tenant";

/**
 * ອັດຕາແລກປ່ຽນ (1 ໜ່ວຍ = ? ກີບ) ຂອງບໍລິສັດຂອງ request ເທົ່ານັ້ນ — ບໍ່ມີອັດຕາກາງ ແລະ ບໍ່ຢືມອັດຕາຂອງບໍລິສັດອື່ນ
 * (ບໍ່ມີບໍລິສັດໃນ context = ບໍ່ມີອັດຕາ). ອັດຕາຂອງວັນທີໜຶ່ງ = ອັນຫຼ້າສຸດທີ່ rate_date ≤ ວັນທີ; ວັນທີກ່ອນອັດຕາທຳອິດ = ອັດຕາທຳອິດ;
 * ບໍ່ເຄີຍຕັ້ງອັດຕາ = null (ຜູ້ເອີ້ນຕ້ອງບອກໃຫ້ຕັ້ງກ່ອນ)
 */

type RateRow = { currencyId: number; rate: string; rate_date: string };

const ACTIVE = 1;

const valueOf = (row: { rate: unknown } | null | undefined) => (Number(row?.rate) > 0 ? Number(row!.rate) : null);

/** ອັດຕາຂອງສະກຸນໜຶ່ງ ຕາມວັນທີ (YYYY-MM-DD) */
export const companyRateOn = async (currencyId: number, date: string, t?: Transaction): Promise<number | null> => {
  if (!currentCompanyId()) return null;
  const find = (when: object, way: "ASC" | "DESC") => ExchangeRate.findOne({
    where: { currencyId, status: ACTIVE, rate_date: when },
    order: [["rate_date", way], ["createdAt", "DESC"]],
    attributes: ["rate"],
    transaction: t,
  });
  return valueOf((await find({ [Op.lte]: date }, "DESC")) ?? (await find({ [Op.gt]: date }, "ASC")));
};

/** ທຸກອັດຕາຂອງບໍລິສັດ (ໃໝ່ສຸດກ່ອນ) — ອ່ານເທື່ອດຽວ ແລ້ວໃຊ້ rateIn / latestRates ກັບຫຼາຍແຖວ */
export const companyRates = async (): Promise<RateRow[]> => (currentCompanyId()
  ? (await ExchangeRate.findAll({
      where: { status: ACTIVE },
      attributes: ["currencyId", "rate", "rate_date"],
      order: [["rate_date", "DESC"], ["createdAt", "DESC"]],
      raw: true,
    })) as unknown as RateRow[]
  : []);

/** ຄືກັບ companyRateOn ແຕ່ຊອກໃນແຖວທີ່ອ່ານແລ້ວ (companyRates) */
export const rateIn = (rows: RateRow[], currencyId: number, date: string): number | null => {
  const own = rows.filter((r) => Number(r.currencyId) === Number(currencyId));
  const first = own[own.length - 1]?.rate_date;
  return valueOf(own.find((r) => String(r.rate_date) <= date) ?? own.find((r) => r.rate_date === first));
};

/** ອັດຕາປັດຈຸບັນ (rate_date ຫຼ້າສຸດ) ຂອງແຕ່ລະສະກຸນ: currencyId → ອັດຕາ */
export const latestRates = async (): Promise<Map<number, number>> => {
  const latest = new Map<number, number>();
  for (const r of await companyRates()) if (!latest.has(Number(r.currencyId))) latest.set(Number(r.currencyId), Number(r.rate));
  return latest;
};
