"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.heldCountsOf = exports.assetDuesByEmployee = exports.CONDITION_NAMES = void 0;
const sequelize_1 = require("sequelize");
const asset_1 = require("../../models/asset");
/**
 * ຊັບສິນທີ່ເບີກໃຫ້ພະນັກງານ — ສ່ວນທີ່ເງິນເດືອນ ແລະ ການລາອອກໃຊ້ (ແຍກຈາກ assetController ເພື່ອບໍ່ໃຫ້ import ວົນກັບ payrollController)
 */
exports.CONDITION_NAMES = { 1: "ສະພາບດີ", [asset_1.CONDITION_DAMAGED]: "ເສຍຫາຍ", [asset_1.CONDITION_LOST]: "ເສຍ / ຫາຍ" };
/**
 * ຄ່າຊັບສິນທີ່ຕ້ອງຫັກໃນໃບເງິນເດືອນເດືອນ period ສະກຸນ currencyId (null = ກີບ) — ພະນັກງານ → ຍອດ + ລາຍການ ("ໂນດບຸກ (ເສຍຫາຍ)")
 */
const assetDuesByEmployee = async (ids, period, currencyId, t) => {
    const result = new Map();
    if (!ids.length)
        return result;
    const rows = await asset_1.AssetIssue.findAll({
        where: {
            employee_id: { [sequelize_1.Op.in]: ids }, status: asset_1.ISSUE_RETURNED, deduct_period: period, deduction: { [sequelize_1.Op.gt]: 0 }, currency_id: currencyId ?? null,
        },
        attributes: ["employee_id", "deduction", "return_condition"],
        include: [{ model: asset_1.AssetItem, as: "item", attributes: ["name"] }],
        order: [["_uuid", "ASC"]],
        transaction: t,
    });
    const notes = new Map();
    for (const row of rows) {
        const id = Number(row.employee_id);
        const due = result.get(id) ?? { amount: 0, note: null };
        due.amount += Number(row.deduction) || 0;
        result.set(id, due);
        const list = notes.get(id) ?? [];
        list.push(`${row.item?.name ?? "ຊັບສິນ"} (${exports.CONDITION_NAMES[Number(row.return_condition)] ?? ""})`);
        notes.set(id, list);
    }
    for (const [id, due] of result)
        due.note = (notes.get(id) ?? []).join(", ").slice(0, 255) || null;
    return result;
};
exports.assetDuesByEmployee = assetDuesByEmployee;
/** ຈຳນວນລາຍການທີ່ແຕ່ລະຄົນຍັງຖືຢູ່ (ຍັງບໍ່ສົ່ງຄືນ) — ໜ້າລາອອກເຕືອນ */
const heldCountsOf = async (ids) => {
    const result = new Map();
    if (!ids.length)
        return result;
    const rows = await asset_1.AssetIssue.findAll({
        where: { employee_id: { [sequelize_1.Op.in]: [...new Set(ids)] }, status: asset_1.ISSUE_HOLDING },
        attributes: ["employee_id"],
        raw: true,
    });
    for (const row of rows)
        result.set(Number(row.employee_id), (result.get(Number(row.employee_id)) ?? 0) + 1);
    return result;
};
exports.heldCountsOf = heldCountsOf;
