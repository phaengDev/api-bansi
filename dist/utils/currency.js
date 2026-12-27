"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CURRENCY_ERROR = exports.currencyOf = exports.parseCurrency = exports.DEFAULT_CURRENCY = exports.CURRENCIES = void 0;
/**
 * ສະກຸນເງິນຂອງການຂາຍລະບົບ (ລາຄາແພັກເກດ, ລາຄາທີ່ຕົກລົງ, ການຈ່າຍ) — ຊຸດດຽວກັບ esloffice src/utils/currency.ts
 * ບໍ່ມີອັດຕາແລກປ່ຽນ: ຍອດລວມແຍກຕາມສະກຸນ ບໍ່ບວກປົນກັນ. ຄົນລະເລື່ອງກັບ tbl_currency (ສະກຸນໃນບັນຊີຂອງແຕ່ລະບໍລິສັດ)
 */
exports.CURRENCIES = ["LAK", "THB", "USD", "CNY"];
exports.DEFAULT_CURRENCY = "LAK";
/** ຄ່າຈາກຟອມ: ບໍ່ສົ່ງ / ວ່າງ = ກີບ, ບໍ່ຮູ້ຈັກ = undefined */
const parseCurrency = (value) => {
    if (value === null || value === undefined || value === "")
        return exports.DEFAULT_CURRENCY;
    return exports.CURRENCIES.find((c) => c === String(value).trim().toUpperCase());
};
exports.parseCurrency = parseCurrency;
/** ຄ່າທີ່ເກັບໃນ DB → ສະກຸນ (ແຖວເກົ່າທີ່ຍັງບໍ່ມີ = ກີບ) */
const currencyOf = (value) => (0, exports.parseCurrency)(value) ?? exports.DEFAULT_CURRENCY;
exports.currencyOf = currencyOf;
exports.CURRENCY_ERROR = `ສະກຸນເງິນຕ້ອງເປັນ ${exports.CURRENCIES.join(", ")}`;
