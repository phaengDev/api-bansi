"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveAssetCategories = exports.assetCategories = exports.categoryKey = exports.DEFAULT_CATEGORY_ICON = void 0;
const sequelize_1 = require("sequelize");
const asset_1 = require("../../models/asset");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
/**
 * ປະເພດຊັບສິນຂອງບໍລິສັດ (tbl_asset_category) — ເລີ່ມຕົ້ນ 8 ປະເພດ, HR ເພີ່ມ / ປ່ຽນຊື່ / ໄອຄອນ / ລຳດັບ / ລຶບເອງ.
 * key (ທີ່ເກັບໃນ item.category, request.category) = code ຂອງປະເພດເລີ່ມຕົ້ນ ຫຼື "c<_uuid>" ຂອງປະເພດທີ່ເພີ່ມເອງ
 */
exports.DEFAULT_CATEGORY_ICON = "fa-box";
const MAX_CATEGORIES = 50;
const ICON = /^fa-[a-z0-9-]{1,40}$/;
const categoryKey = (row) => row.code || `c${row._uuid}`;
exports.categoryKey = categoryKey;
const viewOf = (row) => ({
    key: (0, exports.categoryKey)(row),
    code: row.code ?? null,
    name: row.name,
    icon: row.icon || exports.DEFAULT_CATEGORY_ICON,
    removed: Number(row.removed) === 1,
});
/** ທຸກແຖວ (ລວມທີ່ລຶບແລ້ວ) ຕາມລຳດັບ — ບໍລິສັດທີ່ຍັງບໍ່ມີເລີຍ = ໃສ່ 8 ປະເພດເລີ່ມຕົ້ນໃຫ້ */
const allRows = async (t) => {
    const list = () => asset_1.AssetCategoryRow.findAll({ order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t });
    const rows = await list();
    if (rows.length)
        return rows;
    await asset_1.AssetCategoryRow.bulkCreate(asset_1.ASSET_CATEGORIES.map((code, i) => ({ code, name: asset_1.ASSET_CATEGORY_NAMES[code], icon: asset_1.ASSET_CATEGORY_ICONS[code], sort_order: i + 1, removed: 0 })), { transaction: t });
    // ສອງຄຳຂໍມາພ້ອມກັນ ອາດໃສ່ຊ້ຳ — ເກັບແຖວທຳອິດຂອງແຕ່ລະ code
    const seeded = await list();
    const extra = seeded.filter((r, i) => r.code && seeded.findIndex((x) => x.code === r.code) !== i);
    if (!extra.length)
        return seeded;
    await asset_1.AssetCategoryRow.destroy({ where: { _uuid: extra.map((r) => r._uuid) }, transaction: t });
    return seeded.filter((r) => !extra.includes(r));
};
/**
 * ປະເພດຂອງບໍລິສັດ: active = ທີ່ໃຊ້ຢູ່ ຕາມລຳດັບ (ຟອມເລືອກ); ຊື່ / ໄອຄອນ ຊອກໄດ້ທັງທີ່ລຶບແລ້ວ (ລາຍການເກົ່າຍັງມີຊື່);
 * pick = ຄ່າທີ່ສົ່ງມາ → key ທີ່ໃຊ້ໄດ້ ([keep] = ປະເພດເດີມຂອງລາຍການ ເຖິງຈະຖືກລຶບແລ້ວ ກໍ່ເກັບໄວ້ໄດ້)
 */
const assetCategories = async (t) => {
    const rows = (await allRows(t)).map(viewOf);
    const active = rows.filter((r) => !r.removed);
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const fallback = active.find((r) => r.key === "other")?.key ?? active[0]?.key ?? "other";
    return {
        active,
        pick: (value, keep) => {
            const v = String(value ?? "");
            if (active.some((r) => r.key === v))
                return v;
            return keep && v === keep ? keep : fallback;
        },
        nameOf: (key) => byKey.get(String(key))?.name ?? asset_1.ASSET_CATEGORY_NAMES[String(key)] ?? "ອື່ນໆ",
        iconOf: (key) => byKey.get(String(key))?.icon ?? asset_1.ASSET_CATEGORY_ICONS[String(key)] ?? exports.DEFAULT_CATEGORY_ICON,
    };
};
exports.assetCategories = assetCategories;
class CategoryError extends Error {
}
/**
 * PUT /asset/category/save { items: [{ key?, name, icon? }], removed?: [key] } — items ຕາມລຳດັບທີ່ຢາກໄດ້:
 * ມີ key = ແກ້, ບໍ່ມີ = ເພີ່ມ (ຊື່ຄືກັບອັນທີ່ເຄີຍລຶບ = ເອົາອັນເກົ່າກັບມາ). ອັນທີ່ບໍ່ໄດ້ສົ່ງມາ ຢູ່ຕໍ່ທ້າຍ.
 * ລຶບບໍ່ໄດ້ຖ້າຍັງມີລາຍການທີ່ໃຊ້ງານຢູ່ ຫຼື ຄຳຂໍທີ່ຍັງບໍ່ຈົບ ໃຊ້ປະເພດນັ້ນ (ລາຍການເຊົາໃຊ້ / ຄຳຂໍເກົ່າ ຍັງສະແດງຊື່ເດີມ)
 */
const saveAssetCategories = async (req, res) => {
    const t = await asset_1.AssetCategoryRow.sequelize.transaction();
    try {
        const rows = await allRows(t);
        const live = rows.filter((r) => Number(r.removed) !== 1);
        const removed = new Set((Array.isArray(req.body?.removed) ? req.body.removed : []).map(String));
        const kept = live.filter((r) => !removed.has((0, exports.categoryKey)(r)));
        const items = (Array.isArray(req.body?.items) ? req.body.items : []).map((d) => {
            const name = String(d?.name ?? "").trim().slice(0, 100);
            if (!name)
                throw new CategoryError("ກະລຸນາໃສ່ຊື່ປະເພດ");
            const row = d?.key ? kept.find((r) => (0, exports.categoryKey)(r) === String(d.key)) : undefined;
            return { row, isNew: !d?.key, name, icon: ICON.test(String(d?.icon)) ? String(d.icon) : row?.icon || exports.DEFAULT_CATEGORY_ICON };
        }).filter((d) => d.row || d.isNew);
        for (const row of kept)
            if (!items.some((d) => d.row === row))
                items.push({ row, name: row.name, icon: row.icon || exports.DEFAULT_CATEGORY_ICON });
        if (!items.length)
            throw new CategoryError("ຕ້ອງມີຢ່າງໜ້ອຍ 1 ປະເພດ");
        if (items.length > MAX_CATEGORIES)
            throw new CategoryError(`ປະເພດມີໄດ້ບໍ່ເກີນ ${MAX_CATEGORIES}`);
        const names = items.map((d) => d.name.toLowerCase());
        const twice = items.find((d, i) => names.indexOf(d.name.toLowerCase()) !== i);
        if (twice)
            throw new CategoryError(`ມີປະເພດ "${twice.name}" ຊ້ຳກັນ`);
        // ລຶບໄດ້ສະເພາະປະເພດທີ່ບໍ່ມີລາຍການໃຊ້ງານຢູ່ ແລະ ບໍ່ມີຄຳຂໍທີ່ຍັງບໍ່ຈົບ
        const gone = live.filter((r) => removed.has((0, exports.categoryKey)(r)));
        for (const row of gone) {
            const key = (0, exports.categoryKey)(row);
            const [inItems, inRequests] = await Promise.all([
                asset_1.AssetItem.count({ where: { category: key, status: asset_1.ITEM_ACTIVE }, transaction: t }),
                asset_1.AssetRequest.count({ where: { category: key, status: { [sequelize_1.Op.in]: [asset_1.REQUEST_PENDING, asset_1.REQUEST_APPROVED] } }, transaction: t }),
            ]);
            if (inItems || inRequests) {
                throw new CategoryError(`ປະເພດ "${row.name}" ຍັງມີ${inItems ? ` ${inItems} ລາຍການ` : ""}${inItems && inRequests ? " ແລະ" : ""}${inRequests ? ` ${inRequests} ຄຳຂໍ` : ""} ໃຊ້ຢູ່ — ຍ້າຍໄປປະເພດອື່ນກ່ອນ`);
            }
        }
        // ຊື່ຄືກັບອັນທີ່ເຄີຍລຶບ = ໃຊ້ແຖວເກົ່າ (key ເດີມ — ລາຍການເກົ່າກັບມາຢູ່ປະເພດດຽວກັນ)
        const restorable = [...gone, ...rows.filter((r) => Number(r.removed) === 1)];
        for (const d of items)
            d.row ?? (d.row = restorable.find((r) => r.name.toLowerCase() === d.name.toLowerCase() && !items.some((x) => x.row === r)));
        const now = new Date();
        for (const [i, d] of items.entries()) {
            const fields = { name: d.name, icon: d.icon, sort_order: i + 1, removed: 0, updatedAt: now };
            if (d.row)
                await d.row.update(fields, { transaction: t });
            else
                await asset_1.AssetCategoryRow.create({ ...fields, code: null, createdAt: now }, { transaction: t });
        }
        for (const row of live)
            if (!items.some((d) => d.row === row))
                await row.update({ removed: 1, updatedAt: now }, { transaction: t });
        await t.commit();
        res.status(200).json({ message: "ບັນທຶກປະເພດແລ້ວ", data: (await (0, exports.assetCategories)()).active });
    }
    catch (error) {
        await t.rollback().catch(() => undefined);
        if (error instanceof CategoryError) {
            res.status(400).json({ message: error.message });
            return;
        }
        (0, bansiHelpers_1.sendError)(res, error, "Error saving asset categories");
    }
};
exports.saveAssetCategories = saveAssetCategories;
