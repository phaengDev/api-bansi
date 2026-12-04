"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isBaseCurrencyId = exports.baseCurrencyId = exports.currencyDecimals = exports.currencyMap = void 0;
const currencyModel_1 = __importDefault(require("../models/currencyModel"));
const loanSchedule_1 = require("../utils/loanSchedule");
const remember_1 = require("./remember");
const BASE = "LAK";
/** ສະກຸນເງິນທັງໝົດ (_id → ແຖວ) — ຕາຕະລາງກາງ ບໍ່ເທົ່າໃດແຖວ ແຕ່ເກືອບທຸກໜ້າບັນຊີຕ້ອງໃຊ້ຊື່ / ສັນຍາລັກ */
exports.currencyMap = (0, remember_1.remember)([currencyModel_1.default], async () => new Map((await currencyModel_1.default.findAll({ raw: true })).map((c) => [Number(c._id), c])));
/** ທົດສະນິຍົມຂອງສະກຸນ (ກີບ = 0) */
const currencyDecimals = async (currencyId) => (0, loanSchedule_1.decimalsOf)(currencyId ? (await (0, exports.currencyMap)()).get(Number(currencyId))?.name : BASE);
exports.currencyDecimals = currencyDecimals;
/** _id ຂອງສະກຸນຫຼັກ (ກີບ) */
const baseCurrencyId = async () => [...(await (0, exports.currencyMap)()).values()].find((c) => String(c.name).toUpperCase() === BASE)?._id ?? null;
exports.baseCurrencyId = baseCurrencyId;
/** ສະກຸນຫຼັກ (ກີບ) ຫຼື ບໍ່ລະບຸ — ບໍ່ຕ້ອງຖາມອັດຕາ */
const isBaseCurrencyId = async (currencyId) => {
    if (!currencyId)
        return true;
    const row = (await (0, exports.currencyMap)()).get(Number(currencyId));
    return !row || String(row.name ?? "").toUpperCase() === BASE;
};
exports.isBaseCurrencyId = isBaseCurrencyId;
