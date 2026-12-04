import type { ModelStatic, Transaction } from "sequelize";

/** ຈັດແຖວເປັນກຸ່ມຕາມ key ໃນຮອບດຽວ — ແທນການ filter ທຸກແຖວຊ້ຳໆ ຕໍ່ 1 ລາຍການ */
export const groupBy = <T, K>(rows: readonly T[], keyOf: (row: T) => K) => {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
};

/** ຄື groupBy ແຕ່ຄືນຟັງຊັນ key → ແຖວ (ບໍ່ມີ = []) */
export const rowsBy = <T, K>(rows: readonly T[], keyOf: (row: T) => K) => {
  const groups = groupBy(rows, keyOf);
  return (key: K): T[] => groups.get(key) ?? [];
};

/** ແຖວທຳອິດຂອງແຕ່ລະ key (ແທນ find ທຸກແຖວຊ້ຳໆ) — ຄືນຟັງຊັນ key → ແຖວ ຫຼື undefined */
export const firstBy = <T, K>(rows: readonly T[], keyOf: (row: T) => K) => {
  const first = new Map<K, T>();
  for (const row of rows) if (!first.has(keyOf(row))) first.set(keyOf(row), row);
  return (key: K) => first.get(key);
};

/**
 * ແຖວຂອງຫຼາຍ id ໃນ query ດຽວ (ສະເພາະຖັນທີ່ໃຊ້) — ຄືນຟັງຊັນ id → ແຖວ ຫຼື null.
 * id ຊ້ຳ / null ບໍ່ເປັນຫຍັງ; ບໍ່ມີ id ເລີຍ = ບໍ່ query
 */
export const rowsById = async <R extends object>(
  model: ModelStatic<any>, ids: unknown[], attributes: (keyof R & string)[], { key = "_uuid", t }: { key?: string; t?: Transaction } = {}
) => {
  const wanted = [...new Set(ids.map(Number).filter(Boolean))];
  const rows = wanted.length
    ? (await model.findAll({ where: { [key]: wanted }, attributes: [...new Set([key, ...attributes])], raw: true, transaction: t })) as unknown as R[]
    : [];
  const map = new Map(rows.map((row) => [Number((row as any)[key]), row]));
  return (id: unknown): R | null => map.get(Number(id)) ?? null;
};
