"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rowsById = exports.firstBy = exports.rowsBy = exports.groupBy = void 0;
/** ຈັດແຖວເປັນກຸ່ມຕາມ key ໃນຮອບດຽວ — ແທນການ filter ທຸກແຖວຊ້ຳໆ ຕໍ່ 1 ລາຍການ */
const groupBy = (rows, keyOf) => {
    const groups = new Map();
    for (const row of rows) {
        const key = keyOf(row);
        const group = groups.get(key);
        if (group)
            group.push(row);
        else
            groups.set(key, [row]);
    }
    return groups;
};
exports.groupBy = groupBy;
/** ຄື groupBy ແຕ່ຄືນຟັງຊັນ key → ແຖວ (ບໍ່ມີ = []) */
const rowsBy = (rows, keyOf) => {
    const groups = (0, exports.groupBy)(rows, keyOf);
    return (key) => groups.get(key) ?? [];
};
exports.rowsBy = rowsBy;
/** ແຖວທຳອິດຂອງແຕ່ລະ key (ແທນ find ທຸກແຖວຊ້ຳໆ) — ຄືນຟັງຊັນ key → ແຖວ ຫຼື undefined */
const firstBy = (rows, keyOf) => {
    const first = new Map();
    for (const row of rows)
        if (!first.has(keyOf(row)))
            first.set(keyOf(row), row);
    return (key) => first.get(key);
};
exports.firstBy = firstBy;
/**
 * ແຖວຂອງຫຼາຍ id ໃນ query ດຽວ (ສະເພາະຖັນທີ່ໃຊ້) — ຄືນຟັງຊັນ id → ແຖວ ຫຼື null.
 * id ຊ້ຳ / null ບໍ່ເປັນຫຍັງ; ບໍ່ມີ id ເລີຍ = ບໍ່ query
 */
const rowsById = async (model, ids, attributes, { key = "_uuid", t } = {}) => {
    const wanted = [...new Set(ids.map(Number).filter(Boolean))];
    const rows = wanted.length
        ? (await model.findAll({ where: { [key]: wanted }, attributes: [...new Set([key, ...attributes])], raw: true, transaction: t }))
        : [];
    const map = new Map(rows.map((row) => [Number(row[key]), row]));
    return (id) => map.get(Number(id)) ?? null;
};
exports.rowsById = rowsById;
