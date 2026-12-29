"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateCurrency = exports.getcurrency = void 0;
const currencyModel_1 = __importDefault(require("../models/currencyModel"));
const exchangeRates_1 = require("../queries/exchangeRates");
const glCore_1 = require("./bansi/glCore");
/**
 * ລາຍຊື່ສະກຸນເງິນ (ຕາຕະລາງກາງ) + reate = ອັດຕາປັດຈຸບັນຂອງບໍລິສັດຜູ້ຖາມເອງ (ກີບ = 1, ຍັງບໍ່ໄດ້ຕັ້ງ = null).
 * ອັດຕາຕັ້ງທີ່ /exchange-rate/create
 */
const getcurrency = async (req, res) => {
    try {
        const [currency, rates] = await Promise.all([currencyModel_1.default.findAll({ raw: true }), (0, exchangeRates_1.latestRates)()]);
        res.status(200).json({ data: currency.map((c) => ({ ...c, reate: (0, glCore_1.isBaseCurrency)(c) ? 1 : rates.get(Number(c._id)) ?? null })) });
    }
    catch (error) {
        res.status(500).json({ error: "Failed to fetch currency" });
    }
};
exports.getcurrency = getcurrency;
const updateCurrency = async (req, res) => {
    try {
        const id = atob(req.params.id);
        req.body.updatedAt = new Date();
        const [updated] = await currencyModel_1.default.update(req.body, {
            where: { _id: id },
        });
        if (!updated)
            return res.status(404).json({ error: "Currency not found" });
        res.status(200).json({ message: "Currency updated successfully", data: updated });
    }
    catch (error) {
        res.status(500).json({ error: "Failed to update currency" });
    }
};
exports.updateCurrency = updateCurrency;
