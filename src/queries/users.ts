import Users from "../models/userModel";

/**
 * ຊື່ຜູ້ໃຊ້ຂອງຫຼາຍ id ໃນ query ດຽວ (ສະເພາະ id ທີ່ມີ — ບໍ່ມີ = ບໍ່ query) — ຄືນຟັງຊັນ id → ຊື່ ຫຼື null.
 * ໃຊ້ແທນການ findByPk ທີລະແຖວ: ຜູ້ຈ່າຍ, ຜູ້ບັນທຶກ, ຜູ້ຢືນຢັນ …
 */
export const userNames = async (...ids: unknown[]) => {
  const wanted = [...new Set(ids.flat().map(Number).filter(Boolean))];
  const rows = wanted.length
    ? (await Users.findAll({ where: { user_uuid: wanted }, attributes: ["user_uuid", "user_name"], raw: true })) as any[]
    : [];
  const names = new Map<number, string>(rows.map((u) => [Number(u.user_uuid), u.user_name]));
  return (id: unknown) => names.get(Number(id)) ?? null;
};
