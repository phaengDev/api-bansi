import Users from "../models/userModel";
import { remember, type RowOf } from "./remember";

/**
 * ບັນຊີຜູ້ໃຊ້ທີ່ login — ທຸກ request ຕ້ອງກວດ (ຍັງເປີດໃຊ້ບໍ, ສິດ, ເມນູ, ພະນັກງານທີ່ຜູກ). ບໍ່ມີລະຫັດຜ່ານ: ບ່ອນທີ່ກວດລະຫັດ ອ່ານສົດເອງ
 */
const FIELDS = [
  "user_uuid", "user_name", "type_user", "status", "creates", "updates", "deletes", "employee_id", "menu_access", "branch_scope",
  "approve_leave", "approve_correction", "approve_advance", "approve_movement", "approve_asset", "approve_overtime", "approve_budget", "crm_director",
] as const;

export type Account = Pick<RowOf<Users>, (typeof FIELDS)[number]>;

const ACTIVE = 1;
const accountBy = (column: "user_uuid" | "employee_id") => remember([Users], (id: number) =>
  Users.findOne({ where: { [column]: id, status: ACTIVE }, attributes: [...FIELDS], raw: true }) as Promise<Account | null>);

const byUser = accountBy("user_uuid");
const byEmployee = accountBy("employee_id");
const find = (load: (id: number) => Promise<Account | null>) => async (id: unknown) => {
  const key = Number(id);
  return Number.isInteger(key) && key > 0 ? load(key) : null;
};

/** ບັນຊີຜູ້ໃຊ້ທີ່ຍັງເປີດໃຊ້ງານ — ບໍ່ພົບ / ຖືກປິດ = null */
export const activeAccount = find(byUser);

/** ບັນຊີຜູ້ໃຊ້ທີ່ເປີດໃຊ້ຢູ່ ທີ່ຜູກກັບພະນັກງານຄົນນີ້ — ບໍ່ມີ = null */
export const accountOfEmployee = find(byEmployee);
