import { Request, Response, NextFunction } from "express";
import { ALWAYS_ON_PATHS, menusBlockedForCompany, readMenuAccess } from "../controllers/menuController";
import { menuIdOf } from "../queries/menus";
import { activeAccount } from "../queries/session";
import { EMPLOYEE_TOKEN } from "./auth";
import { BRANCH_MENUS, branchesOf } from "./branchAccess";

/**
 * ຜູ້ໃຊ້ລະບົບຄົນນີ້ມີສິດເຂົ້າເມນູ `path` ບໍ (tbl_users.menu_access; NULL = ທຸກເມນູໃນແພັກເກດ). token ພະນັກງານ / ບັນຊີປິດ /
 * ເມນູຂອງໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີ.
 * ບໍ່ມີແຖວເມນູນັ້ນໃນ DB (ລຸ້ນເກົ່າ) = ຈຳກັດຕາມເມນູບໍ່ໄດ້ ຈຶ່ງບໍ່ປິດ
 */
export const hasMenu = async (req: Request, path: string) => {
  if (req.user?.typ === EMPLOYEE_TOKEN) return false;
  // ໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີໃຜມີສິດ (ເຊັ່ນ ບໍ່ມີເງິນເດືອນ → ບໍ່ເຫັນເງິນເດືອນ)
  if ((await menusBlockedForCompany()).has(path)) return false;
  const user = await activeAccount(req.user?.sub);
  if (!user) return false;
  // ຫົວໜ້າສາຂາ: ສະເພາະເມນູທີ່ແຍກຕາມສາຂາແລ້ວ
  if (branchesOf(user) && !BRANCH_MENUS.includes(path)) return false;
  const allowed = readMenuAccess(user.menu_access);
  if (!allowed || ALWAYS_ON_PATHS.includes(path)) return true;
  const menuId = await menuIdOf(path);
  return menuId === null || allowed.includes(menuId);
};

/** route ທີ່ໃຊ້ໄດ້ສະເພາະຜູ້ມີສິດເມນູ `path` — ບໍ່ມີ = 403 `message` */
export const requireMenu = (path: string, message: string) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!(await hasMenu(req, path))) {
      res.status(403).json({ message });
      return;
    }
    next();
  } catch (error) {
    console.error("requireMenu", error);
    res.status(500).json({ message: "Error checking menu access" });
  }
};
