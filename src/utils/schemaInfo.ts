import { QueryTypes } from "sequelize";
import sequelize from "../config/database";

/**
 * ໂຄງສ້າງ DB ທີ່ມີຢູ່ ສຳລັບການກວດຕອນເປີດ server (autoSync, tenantSchema, glSeed) — ອ່ານທັງ DB ໃນ query ດຽວ
 * ແທນການຖາມທີລະຕາຕະລາງ / ທີລະ index (ຫຼາຍຮ້ອຍ query ຕໍ່ກັນ = ເປີດ server ຊ້າ ເມື່ອ DB ຢູ່ໄກ).
 * ຊື່ຕາຕະລາງເກັບເປັນຕົວພິມນ້ອຍ (ຄື MySQL ທີ່ບໍ່ແຍກຕົວພິມໃນຊື່ຕາຕະລາງ); ບ່ອນທີ່ສ້າງ / ລຶບ index ຕ້ອງອັບເດດ map ເອງ
 */

/** ຕາຕະລາງທັງໝົດ → ປະເພດ ("BASE TABLE" / "VIEW") */
export const tablesInDb = async () => {
  const rows = await sequelize.query<{ name: string; type: string }>(
    "SELECT table_name AS name, table_type AS type FROM information_schema.tables WHERE table_schema = DATABASE()",
    { type: QueryTypes.SELECT }
  );
  return new Map(rows.map((r) => [String(r.name).toLowerCase(), String(r.type)]));
};

export type IndexInfo = { unique: boolean; columns: string[] };

/** index ຂອງທຸກຕາຕະລາງ: ຕາຕະລາງ → (ຊື່ index → { unique, ຖັນຕາມລຳດັບ }) */
export const indexesInDb = async () => {
  const rows = await sequelize.query<{ t: string; i: string; nu: number; c: string }>(
    `SELECT table_name AS t, index_name AS i, non_unique AS nu, column_name AS c
     FROM information_schema.statistics WHERE table_schema = DATABASE() ORDER BY table_name, index_name, seq_in_index`,
    { type: QueryTypes.SELECT }
  );
  const all = new Map<string, Map<string, IndexInfo>>();
  for (const r of rows) {
    const table = String(r.t).toLowerCase();
    if (!all.has(table)) all.set(table, new Map());
    const map = all.get(table)!;
    const entry = map.get(r.i) ?? { unique: Number(r.nu) === 0, columns: [] };
    entry.columns.push(r.c);
    map.set(r.i, entry);
  }
  return all;
};

/** index ຂອງຕາຕະລາງໜຶ່ງຈາກ indexesInDb (ຍັງບໍ່ມີ = ສ້າງ map ຫວ່າງໄວ້ໃຫ້ອັບເດດໄດ້) */
export const indexesOfTable = (all: Map<string, Map<string, IndexInfo>>, table: string) => {
  const key = table.toLowerCase();
  if (!all.has(key)) all.set(key, new Map());
  return all.get(key)!;
};

/** ເຮັດວຽກແບບ async ພ້ອມກັນບໍ່ເກີນ limit ອັນ (ບໍ່ໃຫ້ pool ເຕັມຕອນເປີດ server) */
export const limiter = (limit: number) => {
  let active = 0;
  const queue: (() => void)[] = [];
  return <T>(task: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        active++;
        task().then(resolve, reject).finally(() => {
          active--;
          queue.shift()?.();
        });
      };
      if (active < limit) run();
      else queue.push(run);
    });
};
