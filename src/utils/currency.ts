/**
 * ສະກຸນເງິນຂອງການຂາຍລະບົບ (ລາຄາແພັກເກດ, ລາຄາທີ່ຕົກລົງ, ການຈ່າຍ) — ຊຸດດຽວກັບ esloffice src/utils/currency.ts
 * ບໍ່ມີອັດຕາແລກປ່ຽນ: ຍອດລວມແຍກຕາມສະກຸນ ບໍ່ບວກປົນກັນ. ຄົນລະເລື່ອງກັບ tbl_currency (ສະກຸນໃນບັນຊີຂອງແຕ່ລະບໍລິສັດ)
 */
export const CURRENCIES = ["LAK", "THB", "USD", "CNY"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const DEFAULT_CURRENCY: Currency = "LAK";

/** ຄ່າຈາກຟອມ: ບໍ່ສົ່ງ / ວ່າງ = ກີບ, ບໍ່ຮູ້ຈັກ = undefined */
export const parseCurrency = (value: unknown): Currency | undefined => {
  if (value === null || value === undefined || value === "") return DEFAULT_CURRENCY;
  return CURRENCIES.find((c) => c === String(value).trim().toUpperCase());
};

/** ຄ່າທີ່ເກັບໃນ DB → ສະກຸນ (ແຖວເກົ່າທີ່ຍັງບໍ່ມີ = ກີບ) */
export const currencyOf = (value: unknown): Currency => parseCurrency(value) ?? DEFAULT_CURRENCY;

export const CURRENCY_ERROR = `ສະກຸນເງິນຕ້ອງເປັນ ${CURRENCIES.join(", ")}`;
