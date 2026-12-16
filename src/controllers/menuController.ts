import { Request, Response } from "express";
import { menuIdOf, menuRows } from "../queries/menus";
import { activeAccount } from "../queries/session";
import { currentCompanyId } from "../utils/tenant";
import { blockedMenus, planOf } from "../utils/plans";

/**
 * ເມນູໜ້າ desktop ບັນຊີ (tbl_main_menu types 2) ແລະ ສິດເຂົ້າເມນູຂອງແຕ່ລະບັນຊີ (tbl_users.menu_access:
 * JSON array ຂອງ _uuid, NULL = ທຸກເມນູ). ບໍ່ສົ່ງ hash ລະຫັດເມນູອອກໄປ — ສົ່ງແຕ່ locked
 */

/** ເມນູທີ່ທຸກບັນຊີໄດ້ສະເໝີ ບໍ່ຢູ່ໃນການຕິກສິດ — ປະຕິທິນ (ວັນທີລາວ ບໍ່ມີຂໍ້ມູນຂອງບໍລິສັດ) */
export const ALWAYS_ON_PATHS = ["/calendar"];

/** ເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ — ມີໜ້າຜູ້ໃຊ້ລະບົບ, ຖອນອອກຈາກບັນຊີຂອງຕົນເອງບໍ່ໄດ້ (ກັນລັອກຕົວເອງອອກ) */
export const USER_ADMIN_MENU_PATH = "/hr";

/** ເມນູຂອງໂມດູນທີ່ບໍລິສັດນີ້ບໍ່ໄດ້ຊື້ (utils/plans) — ບໍ່ມີບໍລິສັດໃນ context = ບໍ່ປິດ */
export const menusBlockedForCompany = async () => {
  const companyId = currentCompanyId();
  return companyId ? blockedMenus(await planOf(companyId)) : new Set<string>();
};

/**
 * ເມນູທີ່ເປີດໃຊ້ ແລະ ຢູ່ໃນແພັກເກດຂອງບໍລິສັດ — path ດຽວກັນຫຼາຍແຖວ (seed ເຮັດພ້ອມກັນສອງ process) ເອົາແຖວທຳອິດ
 * (_uuid ນ້ອຍສຸດ) ບໍ່ໃຫ້ desktop ມີໄອຄອນຊ້ຳ ແລະ ຟອມສິດເຂົ້າເມນູ ມີຊ່ອງຊ້ຳ
 */
const activeMenus = async () => {
  const blocked = await menusBlockedForCompany();
  const seen = new Set<string>();
  return (await menuRows()).filter((menu) => {
    if (Number(menu.status) !== 1 || blocked.has(menu.path) || seen.has(menu.path)) return false;
    seen.add(menu.path);
    return true;
  });
};

/** ຄ່າໃນຖານຂໍ້ມູນ → ລາຍການ _uuid; NULL / ອ່ານບໍ່ໄດ້ = null (ທຸກເມນູ) */
export const readMenuAccess = (value: unknown): number[] | null => {
  if (value === null || value === undefined || value === "") return null;
  try {
    const list = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(list) ? list.map(Number).filter((id) => Number.isInteger(id) && id > 0) : null;
  } catch {
    return null;
  }
};

/**
 * ກວດ menu_access ຈາກຟອມ: null = ທຸກເມນູ; array = ສະເພາະ _uuid ທີ່ເປັນເມນູບັນຊີແທ້ (ອັນອື່ນຖືກຂ້າມ).
 * ຕິກຄົບທຸກເມນູ = ເກັບ NULL (ເມນູທີ່ເພີ່ມພາຍຫຼັງ ກໍ່ເຫັນ). ຄືນຄ່າທີ່ເກັບລົງຖັນ + ລາຍການ id (null = ທຸກເມນູ) ຫຼື error
 */
export const parseMenuAccess = async (
  input: unknown,
): Promise<{ value: string | null; ids: number[] | null } | { error: string }> => {
  if (input === null) return { value: null, ids: null };
  if (!Array.isArray(input)) return { error: "ຮູບແບບເມນູບໍ່ຖືກຕ້ອງ" };
  // ສະເພາະເມນູໃນແພັກເກດ ແລະ ບໍ່ນັບເມນູທີ່ໄດ້ສະເໝີ (ປະຕິທິນ) — ຕິກຄົບ = NULL ເພື່ອໃຫ້ເຫັນເມນູຂອງໂມດູນທີ່ຊື້ເພີ່ມພາຍຫຼັງນຳ
  const menus = (await activeMenus()).filter((m) => !ALWAYS_ON_PATHS.includes(m.path));
  const valid = new Set(menus.map((m) => Number(m._uuid)));
  const ids = [...new Set(input.map(Number))].filter((id) => valid.has(id)).sort((a, b) => a - b);
  if (!ids.length) return { error: "ກະລຸນາເລືອກຢ່າງໜ້ອຍ 1 ເມນູ" };
  if (ids.length === valid.size) return { value: null, ids: null };
  return { value: JSON.stringify(ids), ids };
};

/** _uuid ຂອງເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ (null = ບໍ່ມີແຖວນີ້) */
export const userAdminMenuId = () => menuIdOf(USER_ADMIN_MENU_PATH);

/**
 * ເມນູທີ່ບັນຊີນີ້ເປີດໄດ້ (tbl_users.menu_access + ແພັກເກດຂອງບໍລິສັດ) — GET /menu/main ແລະ ຜູ້ຊ່ວຍ AI ຂອງເວັບ (ອ່ານຂໍ້ມູນສະເພາະເມນູທີ່ມີສິດ).
 * ບັນຊີຖືກປິດ / ລຶບ (token ຍັງບໍ່ໝົດອາຍຸ) = ບໍ່ມີເມນູ; all = ບໍ່ໄດ້ຈຳກັດ (ທຸກເມນູ ລວມທັງເມນູທີ່ເພີ່ມພາຍຫຼັງ)
 */
export const allowedMenusOf = async (userId: unknown) => {
  const [user, menus] = await Promise.all([activeAccount(userId), activeMenus()]);
  if (!user) return { menus: [], all: false };
  const allowed = readMenuAccess(user.menu_access);
  if (!allowed) return { menus, all: true };
  return { menus: menus.filter((menu) => allowed.includes(Number(menu._uuid)) || ALWAYS_ON_PATHS.includes(menu.path)), all: false };
};

/**
 * GET /menu/main — ເມນູທີ່ຜູ້ໃຊ້ຄົນນີ້ເຂົ້າໄດ້ (ຕາມ menu_access) ພ້ອມສະຖານະລັອກ.
 * all = true → ໄດ້ທຸກເມນູ (DB ຍັງບໍ່ມີແຖວເມນູ → ໜ້າເວັບໃຊ້ທຸກໜ້າຂອງຕົນເອງ); false + data ວ່າງ = ບໍ່ມີເມນູໃດເລີຍ
 */
export const getMainMenus = async (req: Request, res: Response) => {
  try {
    const { menus, all } = await allowedMenusOf(req.user?.sub);
    res.status(200).json({ data: menus, all });
  } catch (error) {
    console.error("GET MAIN MENUS ERROR:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

/** GET /menu/all — ທຸກເມນູ (ຟອມຜູ້ໃຊ້ໃຊ້ຕິກສິດເຂົ້າເມນູ) */
export const getAllMainMenus = async (_req: Request, res: Response) => {
  try {
    res.status(200).json({ data: await activeMenus() });
  } catch (error) {
    console.error("GET ALL MAIN MENUS ERROR:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
