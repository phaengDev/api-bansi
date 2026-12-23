import type { Model, ModelStatic } from "sequelize";
import { acrossBranches, currentCompanyId } from "../utils/tenant";

/**
 * ຊັ້ນຈຳ — ຂໍ້ມູນນ້ອຍໆ ທີ່ເກືອບທຸກ request ຕ້ອງອ່ານ ແຕ່ນານໆປ່ຽນເທື່ອ (ບັນຊີຜູ້ໃຊ້, ເມນູ, ຕັ້ງຄ່າ) ອ່ານຈາກ DB ເທື່ອດຽວ ແລ້ວໃຊ້ຮ່ວມກັນ.
 *
 * - ແຍກຕາມບໍລິສັດ (company ຂອງ request) ແລະ ຄ່າທີ່ສົ່ງມາ; ຫຼາຍ request ພ້ອມກັນ = query ດຽວ
 * - ຕາຕະລາງ (models) ຖືກບັນທຶກ = ລືມທັນທີ ແລະ ລືມອີກເທື່ອຫຼັງ commit; `seconds` ແມ່ນຂອບເຂດສຳລັບການບັນທຶກຈາກ process ອື່ນ
 * - ບ່ອນທີ່ຈະແກ້ແຖວ ຫຼື ຢູ່ໃນ transaction ຕ້ອງອ່ານສົດ (ບໍ່ຜ່ານບ່ອນນີ້)
 */

/** ແຖວອ່ານຢ່າງດຽວຂອງ model (ບໍ່ມີ update / save) */
export type RowOf<M extends Model> = Readonly<Omit<M, keyof Model>>;

export const rowOf = <M extends Model>(instance: M | null) => instance?.get({ plain: true }) as RowOf<M> | undefined ?? null;

const CHANGES = [
  "afterCreate", "afterUpdate", "afterDestroy", "afterUpsert", "afterBulkCreate", "afterBulkUpdate", "afterBulkDestroy",
] as const;

/** ເກີນນີ້ = ລ້າງທັງໝົດ (ກັນ memory ໂຕ ເມື່ອມີຫຼາຍບໍລິສັດ / ຜູ້ໃຊ້) */
const MAX_KEPT = 5000;

export const remember = <A extends (string | number)[], T>(models: ModelStatic<any>[], load: (...args: A) => Promise<T>, seconds = 30) => {
  const kept = new Map<string, { value: Promise<T>; until: number }>();
  const forget = () => kept.clear();
  for (const model of models) {
    for (const change of CHANGES) {
      model.addHook(change as any, (...args: any[]) => {
        forget();
        args[args.length - 1]?.transaction?.afterCommit(forget);
      });
    }
  }
  return (...args: A): Promise<T> => {
    const key = `${currentCompanyId() ?? 0}:${args.join(":")}`;
    const hit = kept.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    if (kept.size >= MAX_KEPT) forget();
    // ຄ່າທີ່ຈຳໄວ້ໃຊ້ຮ່ວມກັນທັງບໍລິສັດ — ບໍ່ໃຫ້ຂອບເຂດສາຂາຂອງຜູ້ທີ່ອ່ານກ່ອນ ຕິດມານຳ
    const value = acrossBranches(() => load(...args));
    kept.set(key, { value, until: Date.now() + seconds * 1000 });
    // ອ່ານບໍ່ສຳເລັດ = ບໍ່ຈຳ (ເທື່ອຕໍ່ໄປອ່ານໃໝ່)
    value.catch(() => kept.get(key)?.value === value && kept.delete(key));
    return value;
  };
};
