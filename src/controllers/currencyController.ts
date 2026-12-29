import { Request, Response } from "express";
import Currency from "../models/currencyModel";
import { latestRates } from "../queries/exchangeRates";
import { isBaseCurrency } from "./bansi/glCore";

/**
 * ລາຍຊື່ສະກຸນເງິນ (ຕາຕະລາງກາງ) + reate = ອັດຕາປັດຈຸບັນຂອງບໍລິສັດຜູ້ຖາມເອງ (ກີບ = 1, ຍັງບໍ່ໄດ້ຕັ້ງ = null).
 * ອັດຕາຕັ້ງທີ່ /exchange-rate/create
 */
export const getcurrency = async (req: Request, res: Response) => {
    try {
        const [currency, rates] = await Promise.all([Currency.findAll({ raw: true }), latestRates()]);
        res.status(200).json({ data: currency.map((c) => ({ ...c, reate: isBaseCurrency(c) ? 1 : rates.get(Number(c._id)) ?? null })) });
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch currency" });
    }
};

export const updateCurrency = async (req: Request<{ id: string }>, res: Response) => {
    try {
        const id = atob(req.params.id);
        req.body.updatedAt = new Date();
        const [updated] = await Currency.update(req.body, {
            where: { _id: id },
        });
        if (!updated) return res.status(404).json({ error: "Currency not found" });
        res.status(200).json({ message: "Currency updated successfully", data: updated });
    } catch (error) {
        res.status(500).json({ error: "Failed to update currency" });
    }
};
