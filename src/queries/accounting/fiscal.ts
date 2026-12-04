import FiscalYear from "../../models/fiscalYear";

/** ປີການເງິນປັດຈຸບັນ (is_current 1) — ບໍ່ມີ = ປີຫຼ້າສຸດ; ຍັງບໍ່ມີປີການເງິນ = null */
export const currentFiscalYear = () => FiscalYear.findOne({ order: [["is_current", "DESC"], ["start_date", "DESC"]] });
