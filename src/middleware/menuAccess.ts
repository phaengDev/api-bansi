import { Request, Response, NextFunction } from "express";
import { USER_ADMIN_MENU_PATH, menuOpenTo, menusBlockedForCompany } from "../controllers/menuController";
import { menuIdOf } from "../queries/menus";
import { activeAccount } from "../queries/session";
import { EMPLOYEE_TOKEN } from "./auth";
import { managesUsers } from "./branchAccess";

/**
 * ຜູ້ໃຊ້ລະບົບຄົນນີ້ມີສິດເຂົ້າເມນູ `path` ບໍ (menuOpenTo). token ພະນັກງານ / ບັນຊີປິດ / ເມນູຂອງໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີ
 */
export const hasMenu = async (req: Request, path: string) => {
  if (req.user?.typ === EMPLOYEE_TOKEN) return false;
  // ໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = ບໍ່ມີໃຜມີສິດ (ເຊັ່ນ ບໍ່ມີເງິນເດືອນ → ບໍ່ເຫັນເງິນເດືອນ)
  if ((await menusBlockedForCompany()).has(path)) return false;
  const user = await activeAccount(req.user?.sub);
  return !!user && menuOpenTo(user, path, await menuIdOf(path));
};

/** ຈັດການບັນຊີຜູ້ໃຊ້ໄດ້ບໍ: ປະເພດຜູ້ໃຊ້ (managesUsers) ແລະ ມີເມນູທີ່ມີໜ້າຜູ້ໃຊ້ລະບົບ */
export const isUserAdmin = async (req: Request) => managesUsers(await activeAccount(req.user?.sub)) && hasMenu(req, USER_ADMIN_MENU_PATH);

const guard = (allowed: (req: Request) => Promise<boolean>, message: string) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!(await allowed(req))) {
      res.status(403).json({ message });
      return;
    }
    next();
  } catch (error) {
    console.error("menuAccess", error);
    res.status(500).json({ message: "Error checking menu access" });
  }
};

/** route ທີ່ໃຊ້ໄດ້ສະເພາະຜູ້ມີສິດເມນູ `path` — ບໍ່ມີ = 403 `message` */
export const requireMenu = (path: string, message: string) => guard((req) => hasMenu(req, path), message);

/** route ທີ່ໃຊ້ໄດ້ສະເພາະຜູ້ທີ່ຈັດການບັນຊີຜູ້ໃຊ້ໄດ້ */
export const requireUserAdmin = guard(isUserAdmin, "ສະເພາະຜູ້ດູແລລະບົບ ຫຼື ຫົວໜ້າສາຂາ ຈຶ່ງຈັດການຜູ້ໃຊ້ໄດ້");
