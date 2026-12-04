import Users from "../models/userModel";
import { rowsById } from "./group";

/**
 * ຊື່ຜູ້ໃຊ້ຂອງຫຼາຍ id ໃນ query ດຽວ (ສະເພາະ id ທີ່ມີ — ບໍ່ມີ = ບໍ່ query) — ຄືນຟັງຊັນ id → ຊື່ ຫຼື null.
 * ໃຊ້ແທນການ findByPk ທີລະແຖວ: ຜູ້ຈ່າຍ, ຜູ້ບັນທຶກ, ຜູ້ຢືນຢັນ …
 */
export const userNames = async (...ids: unknown[]) => {
  const userOf = await rowsById<{ user_name: string }>(Users, ids.flat(), ["user_name"], { key: "user_uuid" });
  return (id: unknown) => userOf(id)?.user_name ?? null;
};
