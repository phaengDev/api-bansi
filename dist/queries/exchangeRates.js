"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.latestRates = exports.rateIn = exports.companyRates = exports.companyRateOn = void 0;
const sequelize_1 = require("sequelize");
const exchangeRate_1 = __importDefault(require("../models/exchangeRate"));
const tenant_1 = require("../utils/tenant");
const ACTIVE = 1;
const valueOf = (row) => (Number(row?.rate) > 0 ? Number(row.rate) : null);
/** ອັດຕາຂອງສະກຸນໜຶ່ງ ຕາມວັນທີ (YYYY-MM-DD) */
const companyRateOn = async (currencyId, date, t) => {
    if (!(0, tenant_1.currentCompanyId)())
        return null;
    const find = (when, way) => exchangeRate_1.default.findOne({
        where: { currencyId, status: ACTIVE, rate_date: when },
        order: [["rate_date", way], ["createdAt", "DESC"]],
        attributes: ["rate"],
        transaction: t,
    });
    return valueOf((await find({ [sequelize_1.Op.lte]: date }, "DESC")) ?? (await find({ [sequelize_1.Op.gt]: date }, "ASC")));
};
exports.companyRateOn = companyRateOn;
/** ທຸກອັດຕາຂອງບໍລິສັດ (ໃໝ່ສຸດກ່ອນ) — ອ່ານເທື່ອດຽວ ແລ້ວໃຊ້ rateIn / latestRates ກັບຫຼາຍແຖວ */
const companyRates = async () => ((0, tenant_1.currentCompanyId)()
    ? (await exchangeRate_1.default.findAll({
        where: { status: ACTIVE },
        attributes: ["currencyId", "rate", "rate_date"],
        order: [["rate_date", "DESC"], ["createdAt", "DESC"]],
        raw: true,
    }))
    : []);
exports.companyRates = companyRates;
/** ຄືກັບ companyRateOn ແຕ່ຊອກໃນແຖວທີ່ອ່ານແລ້ວ (companyRates) */
const rateIn = (rows, currencyId, date) => {
    const own = rows.filter((r) => Number(r.currencyId) === Number(currencyId));
    const first = own[own.length - 1]?.rate_date;
    return valueOf(own.find((r) => String(r.rate_date) <= date) ?? own.find((r) => r.rate_date === first));
};
exports.rateIn = rateIn;
/** ອັດຕາປັດຈຸບັນ (rate_date ຫຼ້າສຸດ) ຂອງແຕ່ລະສະກຸນ: currencyId → ອັດຕາ */
const latestRates = async () => {
    const latest = new Map();
    for (const r of await (0, exports.companyRates)())
        if (!latest.has(Number(r.currencyId)))
            latest.set(Number(r.currencyId), Number(r.rate));
    return latest;
};
exports.latestRates = latestRates;
