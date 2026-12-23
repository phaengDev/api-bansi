import { Request, Response, NextFunction } from "express";
import Users from "../models/userModel";
import Employee from "../models/employee";
import { EXPIRED_MESSAGE, isExpired, moduleOfPath, planOf } from "../utils/plans";
import { EMPLOYEE_TOKEN } from "./auth";
import { acrossBranches } from "../utils/tenant";

/**
 * ກວດແພັກເກດຂອງບໍລິສັດ (utils/plans) ໃນທຸກ request ຫຼັງ verifyToken:
 * - moduleGate: API ຂອງໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ = 403 { code: "MODULE_OFF" }
 * - app ພະນັກງານ (ບໍ່ຜ່ານ requirePermission) ບັນທຶກບໍ່ໄດ້ເມື່ອໝົດອາຍຸ = 402 { code: "PLAN_EXPIRED" };
 *   ຜູ້ໃຊ້ເວັບ ກວດໃນ requirePermission (ທຸກ route ທີ່ຂຽນມີ)
 */

/** ສິ່ງທີ່ app ພະນັກງານຍັງເຮັດໄດ້ເມື່ອໝົດອາຍຸ — ປ່ຽນລະຫັດຜ່ານ, ລົງທະບຽນຮັບແຈ້ງເຕືອນ, ອ່ານແຈ້ງເຕືອນ */
const APP_WRITES_WHEN_EXPIRED = /^\/(?:app\/password|app\/device-token|notification\/me(?:\/|$))/;

export const moduleGate = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const mod = moduleOfPath(req.path);
    if (!mod || !req.companyId) return next();
    const plan = await planOf(req.companyId);
    if (!plan.modules.has(mod.code)) {
      res.status(403).json({ code: "MODULE_OFF", module: mod.code, message: `ບໍລິສັດຂອງທ່ານຍັງບໍ່ໄດ້ເປີດໃຊ້ "${mod.name_la}"` });
      return;
    }
    if (req.user?.typ === EMPLOYEE_TOKEN && req.method !== "GET" && isExpired(plan) && !APP_WRITES_WHEN_EXPIRED.test(req.path)) {
      res.status(402).json({ code: "PLAN_EXPIRED", message: EXPIRED_MESSAGE });
      return;
    }
    next();
  } catch (error) {
    console.error("moduleGate", error);
    res.status(500).json({ message: "Error checking company plan" });
  }
};

/** app ພະນັກງານ: route ທີ່ບໍ່ຂຶ້ນກັບໂມດູນ ແຕ່ບັນທຶກຂໍ້ມູນ (ເຊັ່ນ ອະນຸມັດ) — ໝົດອາຍຸ = 402 */
export const appExpiredGuard = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.user?.typ !== EMPLOYEE_TOKEN || req.method === "GET" || !req.companyId || APP_WRITES_WHEN_EXPIRED.test(req.path)) return next();
    if (isExpired(await planOf(req.companyId))) {
      res.status(402).json({ code: "PLAN_EXPIRED", message: EXPIRED_MESSAGE });
      return;
    }
    next();
  } catch (error) {
    console.error("appExpiredGuard", error);
    res.status(500).json({ message: "Error checking company plan" });
  }
};

/** ບໍລິສັດຂອງ request ໝົດອາຍຸແລ້ວບໍ (requirePermission ໃຊ້ປິດການຂຽນ) */
export const companyExpired = async (req: Request) => !!req.companyId && isExpired(await planOf(req.companyId));

/** route ທີ່ຂຽນຂໍ້ມູນແຕ່ບໍ່ຜ່ານ requirePermission (ພະນັກງານເຮັດເອງຜ່ານ /…/me ຢູ່ໜ້າເວັບ) — ໝົດອາຍຸ = 402 */
export const requireActivePlan = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (await companyExpired(req)) {
      res.status(402).json({ code: "PLAN_EXPIRED", message: EXPIRED_MESSAGE });
      return;
    }
    next();
  } catch (error) {
    console.error("requireActivePlan", error);
    res.status(500).json({ message: "Error checking company plan" });
  }
};

type Seat = "users" | "employees";

/** ບ່ອນທີ່ຍັງເຫຼືອຕາມແພັກເກດ — null = ບໍ່ຈຳກັດ (ນຳເຂົ້າພະນັກງານຈາກ Excel ກວດທັງໄຟລ໌ເທື່ອດຽວ) */
export const seatsLeft = async (req: Request, seat: Seat): Promise<{ max: number; used: number; left: number } | null> => {
  if (!req.companyId) return null;
  const plan = await planOf(req.companyId);
  const max = seat === "users" ? plan.maxUsers : plan.maxEmployees;
  if (max === null) return null;
  const used = seat === "users"
    ? await Users.count({ where: { status: 1 } })
    : await acrossBranches(() => Employee.count({ where: { status: 1, work_status: 1 } }));
  return { max, used, left: Math.max(0, max - used) };
};

/**
 * ເພີ່ມ / ເປີດຄືນ ບັນຊີຜູ້ໃຊ້ ຫຼື ພະນັກງານທີ່ເຮັດວຽກ ອີກ 1 ຄົນ ເກີນແພັກເກດບໍ — ເກີນ = ຂໍ້ຄວາມ, ບໍ່ເກີນ = null.
 * ນັບສະເພາະບັນຊີທີ່ເປີດໃຊ້ (status 1) / ພະນັກງານທີ່ຍັງເຮັດວຽກ (work_status 1) ຂອງບໍລິສັດນີ້
 */
export const seatLimitMessage = async (req: Request, seat: Seat): Promise<string | null> => {
  if (!req.companyId) return null;
  const plan = await planOf(req.companyId);
  const max = seat === "users" ? plan.maxUsers : plan.maxEmployees;
  if (max === null) return null;
  const used = seat === "users"
    ? await Users.count({ where: { status: 1 } })
    : await acrossBranches(() => Employee.count({ where: { status: 1, work_status: 1 } }));
  if (used < max) return null;
  return seat === "users"
    ? `ແພັກເກດຂອງທ່ານໃຊ້ບັນຊີຜູ້ໃຊ້ໄດ້ ${max} ບັນຊີ (ເປີດໃຊ້ຢູ່ ${used}) — ປິດບັນຊີທີ່ບໍ່ໃຊ້ ຫຼື ເພີ່ມແພັກເກດ`
    : `ແພັກເກດຂອງທ່ານມີພະນັກງານໄດ້ ${max} ຄົນ (ເຮັດວຽກຢູ່ ${used}) — ຕັ້ງຄົນທີ່ອອກແລ້ວເປັນລາອອກ ຫຼື ເພີ່ມແພັກເກດ`;
};
