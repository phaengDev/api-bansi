"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.missingRateOf = exports.moneyText = exports.payFxResolver = exports.currencyKeys = exports.fxOfKey = exports.keyOfFx = exports.roundMoney = exports.fxJson = exports.payrollFxOf = exports.draftFxOf = exports.currencyFx = exports.isBaseFx = exports.BASE_FX = void 0;
const currencies_1 = require("../../queries/currencies");
const loanSchedule_1 = require("../../utils/loanSchedule");
const glCore_1 = require("../bansi/glCore");
exports.BASE_FX = { currency_id: null, code: "LAK", symbol: "₭", name_la: "ກີບ", decimals: 0, rate: 1 };
const isBaseFx = (fx) => fx.currency_id === null;
exports.isBaseFx = isBaseFx;
/** ສະກຸນ (ບໍ່ມີອັດຕາ) ຂອງແຖວໃນ tbl_currency — ບໍ່ພົບ / LAK = ກີບ */
const fxOfRow = (id, row) => {
    if (!row || String(row.name ?? "").toUpperCase() === exports.BASE_FX.code)
        return exports.BASE_FX;
    return {
        currency_id: id,
        code: String(row.name),
        symbol: String(row.genus || row.name),
        name_la: String(row.laos || row.name),
        decimals: (0, loanSchedule_1.decimalsOf)(row.name),
        rate: null,
    };
};
/** ສະກຸນ (ບໍ່ມີອັດຕາ) ຈາກ _id — ບໍ່ລະບຸ / ບໍ່ພົບ / LAK = ກີບ */
const currencyFx = async (currencyId) => {
    const id = Number(currencyId) || 0;
    return id ? fxOfRow(id, (await (0, currencies_1.currencyMap)()).get(id)) : exports.BASE_FX;
};
exports.currencyFx = currencyFx;
/** ອັດຕາຂອງວັນທີ ຈາກຕາຕະລາງອັດຕາແລກປ່ຽນ — ຍັງບໍ່ມີ = null */
const rateOn = async (currencyId, date, t) => {
    try {
        return await (0, glCore_1.rateOf)(currencyId, date, t);
    }
    catch (error) {
        if (error instanceof glCore_1.GlError)
            return null;
        throw error;
    }
};
/**
 * ສະກຸນ + ອັດຕາ ຂອງໃບຮ່າງ: ສະກຸນໃນຕັ້ງຄ່າ; ອັດຕາ = ທີ່ HR ແກ້ເອງ (fx_rate_manual, ສະກຸນດຽວກັນ) ຫຼື ຂອງວັນສິ້ນຮອບ
 */
const draftFxOf = async (settingsCurrencyId, payroll, cycleEnd, t) => {
    const fx = await (0, exports.currencyFx)(settingsCurrencyId);
    if ((0, exports.isBaseFx)(fx))
        return fx;
    const manual = !!payroll && Number(payroll.fx_rate_manual) === 1 && Number(payroll.currency_id) === fx.currency_id && Number(payroll.fx_rate) > 0;
    return { ...fx, rate: manual ? Number(payroll.fx_rate) : await rateOn(fx.currency_id, cycleEnd, t) };
};
exports.draftFxOf = draftFxOf;
/** ສະກຸນ + ອັດຕາ ທີ່ເກັບໄວ້ໃນໃບ (ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ, ລົງບັນຊີ, ລາຍງານ) */
const payrollFxOf = async (payroll) => {
    const fx = await (0, exports.currencyFx)(payroll.currency_id);
    return (0, exports.isBaseFx)(fx) ? fx : { ...fx, rate: Number(payroll.fx_rate) > 0 ? Number(payroll.fx_rate) : null };
};
exports.payrollFxOf = payrollFxOf;
/** ສະກຸນໃນ response (ໜ້າເວັບ / app ສະແດງສັນຍາລັກ ແລະ ທົດສະນິຍົມ) */
const fxJson = (fx) => ({
    currency_id: fx.currency_id, code: fx.code, symbol: fx.symbol, name_la: fx.name_la, decimals: fx.decimals, rate: fx.rate,
});
exports.fxJson = fxJson;
const roundMoney = (value, decimals) => (0, loanSchedule_1.roundTo)(Number(value) || 0, decimals);
exports.roundMoney = roundMoney;
/** ຄີຂອງສະກຸນ: 0 = ກີບ, ອື່ນໆ = _id ຂອງສະກຸນ (ໃບເງິນເດືອນ 1 ໃບ ຕໍ່ ເດືອນ ຕໍ່ ຄີ) */
const keyOfFx = (fx) => fx.currency_id ?? 0;
exports.keyOfFx = keyOfFx;
/** ຄີ → ສະກຸນ (ບໍ່ມີອັດຕາ) */
const fxOfKey = (key) => (0, exports.currencyFx)(key || null);
exports.fxOfKey = fxOfKey;
/** currency_id ຂອງພະນັກງານ / ແຖວເງິນອຸດໜູນ ທີ່ "ບໍ່ໄດ້ຕັ້ງ" = ໃຊ້ສະກຸນເງິນເດືອນຂອງບໍລິສັດ */
const unset = (id) => id === null || id === undefined || id === "" || !Number(id);
/**
 * ຕົວແປງ currency_id → ຄີສະກຸນ (ອ່ານລາຍຊື່ສະກຸນເທື່ອດຽວ ໃຊ້ຫຼາຍແຖວ). ສະກຸນເງິນເດືອນເປັນລາຍຄົນ (tbl_employee.currency_id):
 * ບໍ່ໄດ້ຕັ້ງ = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ (ຕັ້ງຄ່າເງິນເດືອນ) — companyKey. ສະກຸນທີ່ບໍ່ພົບ / LAK = 0
 */
const currencyKeys = async (companyCurrencyId) => {
    const map = await (0, currencies_1.currencyMap)();
    const exact = (id) => {
        const n = Number(id) || 0;
        const row = n ? map.get(n) : null;
        return !row || String(row.name ?? "").toUpperCase() === exports.BASE_FX.code ? 0 : n;
    };
    const companyKey = exact(companyCurrencyId);
    return { companyKey, keyOf: (id) => (unset(id) ? companyKey : exact(id)) };
};
exports.currencyKeys = currencyKeys;
/**
 * ຕົວແປງ currency_id → ສະກຸນ (ບໍ່ມີອັດຕາ) ແບບບໍ່ຕ້ອງລໍ (ຫຼາຍແຖວ): ບໍ່ໄດ້ຕັ້ງ = ສະກຸນເງິນເດືອນຂອງບໍລິສັດ — ເງິນເດືອນ / ເງິນອຸດໜູນ /
 * ສະຫວັດດີການ / ເງິນເບີກ ຂອງພະນັກງານແຕ່ລະຄົນ
 */
const payFxResolver = async (companyCurrencyId) => {
    const map = await (0, currencies_1.currencyMap)();
    const exact = (id) => {
        const n = Number(id) || 0;
        return n ? fxOfRow(n, map.get(n)) : exports.BASE_FX;
    };
    const company = exact(companyCurrencyId);
    return (id) => (unset(id) ? company : exact(id));
};
exports.payFxResolver = payFxResolver;
/** "$ 1,250.50" / "₭ 1,250,000" */
const moneyText = (value, fx) => `${fx.symbol} ${(0, exports.roundMoney)(value, fx.decimals).toLocaleString("en-US", { minimumFractionDigits: fx.decimals, maximumFractionDigits: fx.decimals })}`;
exports.moneyText = moneyText;
/** ຍັງບໍ່ມີອັດຕາແລກປ່ຽນຂອງໃບສະກຸນຕ່າງປະເທດ — ຂໍ້ຄວາມ ຫຼື null */
const missingRateOf = (fx) => !(0, exports.isBaseFx)(fx) && !(Number(fx.rate) > 0)
    ? `ຍັງບໍ່ມີອັດຕາແລກປ່ຽນ ${fx.code} ຂອງຮອບນີ້ — ໃສ່ອັດຕາໃນໃບເງິນເດືອນ ຫຼື ຕັ້ງຢູ່ໜ້າ ສະກຸນເງິນ ແລະ ອັດຕາແລກປ່ຽນ`
    : null;
exports.missingRateOf = missingRateOf;
