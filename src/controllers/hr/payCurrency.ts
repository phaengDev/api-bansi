import { Transaction } from "sequelize";
import { currencyMap } from "../../queries/currencies";
import { decimalsOf, roundTo } from "../../utils/loanSchedule";
import { GlError, rateOf } from "../bansi/glCore";

/**
 * ສະກຸນເງິນເດືອນ — ບໍລິສັດເລືອກສະກຸນດຽວໃນຕັ້ງຄ່າເງິນເດືອນ (tbl_payroll_setting.currency_id, null = ກີບ):
 * ເງິນເດືອນ, ເງິນອຸດໜູນ, OT, ໂບນັດ, ເງິນເບີກ ເປັນສະກຸນນັ້ນ ແລະ ຈ່າຍຈາກບັນຊີສະກຸນດຽວກັນ. ອາກອນ / ປກສ ຄິດເປັນກີບ
 * (ຂັ້ນອາກອນ ແລະ ເພດານ ປກສ ເປັນກີບຕາມກົດໝາຍລາວ) ດ້ວຍອັດຕາຂອງໃບເງິນເດືອນ (fx_rate: 1 ໜ່ວຍ = ? ກີບ) ແລ້ວແປງກັບມາຫັກ.
 * ໃບແຕ່ລະໃບເກັບສະກຸນ + ອັດຕາຂອງມັນ — ປ່ຽນຕັ້ງຄ່າ ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ ບໍ່ປ່ຽນ
 */

export type PayFx = {
  /** null = ກີບ (ສະກຸນຫຼັກ) */
  currency_id: number | null;
  code: string;
  symbol: string;
  name_la: string;
  /** ກີບ 0, ອື່ນໆ 2 */
  decimals: number;
  /** 1 ໜ່ວຍ = ? ກີບ — ກີບ = 1; ຍັງບໍ່ມີອັດຕາ = null (ສົ່ງ / ຈ່າຍບໍ່ໄດ້) */
  rate: number | null;
};

export const BASE_FX: PayFx = { currency_id: null, code: "LAK", symbol: "₭", name_la: "ກີບ", decimals: 0, rate: 1 };

export const isBaseFx = (fx: PayFx) => fx.currency_id === null;

/** ສະກຸນ (ບໍ່ມີອັດຕາ) ຂອງແຖວໃນ tbl_currency — ບໍ່ພົບ / LAK = ກີບ */
const fxOfRow = (id: number, row: any): PayFx => {
  if (!row || String(row.name ?? "").toUpperCase() === BASE_FX.code) return BASE_FX;
  return {
    currency_id: id,
    code: String(row.name),
    symbol: String(row.genus || row.name),
    name_la: String(row.laos || row.name),
    decimals: decimalsOf(row.name),
    rate: null,
  };
};

/** ສະກຸນ (ບໍ່ມີອັດຕາ) ຈາກ _id — ບໍ່ລະບຸ / ບໍ່ພົບ / LAK = ກີບ */
export const currencyFx = async (currencyId: unknown): Promise<PayFx> => {
  const id = Number(currencyId) || 0;
  return id ? fxOfRow(id, (await currencyMap()).get(id)) : BASE_FX;
};

/** ອັດຕາຂອງວັນທີ ຈາກຕາຕະລາງອັດຕາແລກປ່ຽນ — ຍັງບໍ່ມີ = null */
const rateOn = async (currencyId: number, date: string, t?: Transaction) => {
  try {
    return await rateOf(currencyId, date, t);
  } catch (error) {
    if (error instanceof GlError) return null;
    throw error;
  }
};

/**
 * ສະກຸນ + ອັດຕາ ຂອງໃບຮ່າງ: ສະກຸນໃນຕັ້ງຄ່າ; ອັດຕາ = ທີ່ HR ແກ້ເອງ (fx_rate_manual, ສະກຸນດຽວກັນ) ຫຼື ຂອງວັນສິ້ນຮອບ
 */
export const draftFxOf = async (
  settingsCurrencyId: unknown,
  payroll: { currency_id?: unknown; fx_rate?: unknown; fx_rate_manual?: unknown } | null | undefined,
  cycleEnd: string,
  t?: Transaction,
): Promise<PayFx> => {
  const fx = await currencyFx(settingsCurrencyId);
  if (isBaseFx(fx)) return fx;
  const manual = !!payroll && Number(payroll.fx_rate_manual) === 1 && Number(payroll.currency_id) === fx.currency_id && Number(payroll.fx_rate) > 0;
  return { ...fx, rate: manual ? Number(payroll!.fx_rate) : await rateOn(fx.currency_id!, cycleEnd, t) };
};

/** ສະກຸນ + ອັດຕາ ທີ່ເກັບໄວ້ໃນໃບ (ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ, ລົງບັນຊີ, ລາຍງານ) */
export const payrollFxOf = async (payroll: { currency_id?: unknown; fx_rate?: unknown }): Promise<PayFx> => {
  const fx = await currencyFx(payroll.currency_id);
  return isBaseFx(fx) ? fx : { ...fx, rate: Number(payroll.fx_rate) > 0 ? Number(payroll.fx_rate) : null };
};

/** ສະກຸນໃນ response (ໜ້າເວັບ / app ສະແດງສັນຍາລັກ ແລະ ທົດສະນິຍົມ) */
export const fxJson = (fx: PayFx) => ({
  currency_id: fx.currency_id, code: fx.code, symbol: fx.symbol, name_la: fx.name_la, decimals: fx.decimals, rate: fx.rate,
});

export const roundMoney = (value: unknown, decimals: number) => roundTo(Number(value) || 0, decimals);

/** ຄີຂອງສະກຸນ: 0 = ກີບ, ອື່ນໆ = _id ຂອງສະກຸນ (ໃບເງິນເດືອນ 1 ໃບ ຕໍ່ ເດືອນ ຕໍ່ ຄີ) */
export const keyOfFx = (fx: Pick<PayFx, "currency_id">) => fx.currency_id ?? 0;

/** ຄີ → ສະກຸນ (ບໍ່ມີອັດຕາ) */
export const fxOfKey = (key: number) => currencyFx(key || null);

/** currency_id ຂອງພະນັກງານ / ແຖວເງິນອຸດໜູນ ທີ່ "ບໍ່ໄດ້ຕັ້ງ" = ໃຊ້ສະກຸນເງິນເດືອນຂອງບໍລິສັດ */
const unset = (id: unknown) => id === null || id === undefined || id === "" || !Number(id);

/**
 * ຕົວແປງ currency_id → ຄີສະກຸນ (ອ່ານລາຍຊື່ສະກຸນເທື່ອດຽວ ໃຊ້ຫຼາຍແຖວ). ສະກຸນເງິນເດືອນເປັນລາຍຄົນ (tbl_employee.currency_id):
 * ບໍ່ໄດ້ຕັ້ງ = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ (ຕັ້ງຄ່າເງິນເດືອນ) — companyKey. ສະກຸນທີ່ບໍ່ພົບ / LAK = 0
 */
export const currencyKeys = async (companyCurrencyId: unknown) => {
  const map = await currencyMap();
  const exact = (id: unknown) => {
    const n = Number(id) || 0;
    const row: any = n ? map.get(n) : null;
    return !row || String(row.name ?? "").toUpperCase() === BASE_FX.code ? 0 : n;
  };
  const companyKey = exact(companyCurrencyId);
  return { companyKey, keyOf: (id: unknown) => (unset(id) ? companyKey : exact(id)) };
};
export type CurrencyKeys = Awaited<ReturnType<typeof currencyKeys>>;

/**
 * ຕົວແປງ currency_id → ສະກຸນ (ບໍ່ມີອັດຕາ) ແບບບໍ່ຕ້ອງລໍ (ຫຼາຍແຖວ): ບໍ່ໄດ້ຕັ້ງ = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ — ເງິນເດືອນ / ເງິນອຸດໜູນ /
 * ສະຫວັດດີການ / ເງິນເບີກ ຂອງພະນັກງານແຕ່ລະຄົນ
 */
export const payFxResolver = async (companyCurrencyId: unknown) => {
  const map = await currencyMap();
  const exact = (id: unknown) => {
    const n = Number(id) || 0;
    return n ? fxOfRow(n, map.get(n)) : BASE_FX;
  };
  const company = exact(companyCurrencyId);
  return (id: unknown) => (unset(id) ? company : exact(id));
};
export type PayFxOf = Awaited<ReturnType<typeof payFxResolver>>;

/** "$ 1,250.50" / "₭ 1,250,000" */
export const moneyText = (value: unknown, fx: Pick<PayFx, "symbol" | "decimals">) =>
  `${fx.symbol} ${roundMoney(value, fx.decimals).toLocaleString("en-US", { minimumFractionDigits: fx.decimals, maximumFractionDigits: fx.decimals })}`;

/** ຍັງບໍ່ມີອັດຕາແລກປ່ຽນຂອງໃບສະກຸນຕ່າງປະເທດ — ຂໍ້ຄວາມ ຫຼື null */
export const missingRateOf = (fx: PayFx) =>
  !isBaseFx(fx) && !(Number(fx.rate) > 0)
    ? `ຍັງບໍ່ມີອັດຕາແລກປ່ຽນ ${fx.code} ຂອງຮອບນີ້ — ໃສ່ອັດຕາໃນໃບເງິນເດືອນ ຫຼື ຕັ້ງຢູ່ໜ້າ ສະກຸນເງິນ ແລະ ອັດຕາແລກປ່ຽນ`
    : null;
