import { NextFunction, Request, Response } from "express";
import { menusBlockedForCompany } from "../controllers/menuController";
import { hasMenu } from "./menuAccess";
import { canSeeSalary } from "./salaryAccess";

/**
 * "ບັນຊີ" = ຜູ້ໃຊ້ທີ່ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ (ທາງເລືອກຂອງຜູ້ໃຊ້ 2026-12-01) — ເປັນຜູ້ຈ່າຍເງິນແທ້: ຢືນຢັນຈ່າຍເງິນເດືອນ
 * ແລະ ເງິນເບີກ, ຢືນຢັນຮັບເງິນຄືນຈາກພະນັກງານ, ຍົກເລີກການຈ່າຍ. HR ຄິດໄລ່ / ອະນຸມັດ ແລ້ວສົ່ງມາ — ບໍ່ແຕະເງິນ
 */
export const ACCOUNTING_MENU_PATH = "/account/journal";

export const isAccounting = (req: Request) => hasMenu(req, ACCOUNTING_MENU_PATH);

/**
 * ບໍລິສັດມີໂມດູນບັນຊີບໍ (ແພັກເກດ — utils/plans). ບໍ່ມີ (ຊື້ສະເພາະ HR) = ການຈ່າຍເງິນເດືອນ / ເງິນເບີກ ຈົບຢູ່ HR:
 * ບໍ່ເລືອກບັນຊີເງິນຄັງ, ບໍ່ລົງບັນຊີ, ບໍ່ບັນທຶກລາຍຈ່າຍ — ເຫຼືອແຕ່ປະຫວັດການຈ່າຍ (account_id = null)
 */
export const companyHasAccounting = async () => !(await menusBlockedForCompany()).has(ACCOUNTING_MENU_PATH);

/** ຜູ້ຈ່າຍ / ຮັບເງິນຂອງ HR: ບໍລິສັດມີໂມດູນບັນຊີ = ຝ່າຍບັນຊີ; ບໍ່ມີ = HR (ຜູ້ມີສິດເມນູເງິນເດືອນ) */
export const canHandlePay = async (req: Request) => ((await companyHasAccounting()) ? isAccounting(req) : canSeeSalary(req));

const NOT_ACCOUNTING = "ສະເພາະຝ່າຍບັນຊີ (ຜູ້ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ) — HR ສົ່ງໃຫ້ບັນຊີເປັນຜູ້ຈ່າຍ";
const NO_SALARY = "ທ່ານບໍ່ມີສິດເບິ່ງຂໍ້ມູນເງິນເດືອນ";

const guard = (allowed: (req: Request) => Promise<boolean>, message: () => Promise<string> | string) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (await allowed(req)) return next();
      res.status(403).json({ message: await message() });
    } catch (error) {
      console.error("accountingAccess", error);
      res.status(500).json({ message: "Error checking access" });
    }
  };

/** ສະເພາະຝ່າຍບັນຊີ */
export const requireAccounting = guard(isAccounting, () => NOT_ACCOUNTING);

/** ຈ່າຍ / ຍົກເລີກການຈ່າຍ ເງິນເດືອນ ແລະ ເງິນເບີກ (canHandlePay) */
export const requirePayAccess = guard(canHandlePay, async () => ((await companyHasAccounting()) ? NOT_ACCOUNTING : NO_SALARY));

/** ຈ່າຍ / ຢືນຢັນ ເງິນຂອງໃບສະເໜີງົບ: ຝ່າຍບັນຊີ; ບໍລິສັດບໍ່ມີໂມດູນບັນຊີ = HR (ເມນູສະເໜີງົບ) */
export const requireBudgetPay = guard(
  async (req) => ((await companyHasAccounting()) ? isAccounting(req) : hasMenu(req, "/hr/budget-requests")),
  async () => ((await companyHasAccounting()) ? NOT_ACCOUNTING : "ທ່ານບໍ່ມີສິດເມນູ ສະເໜີງົບ"),
);

/** HR (ເມນູເງິນເດືອນ) ຫຼື ບັນຊີ — ຂໍ້ມູນທີ່ທັງສອງຝ່າຍໃຊ້ (ເຊັ່ນ ລາຍການຍ່ອຍລາຍຈ່າຍເງິນເດືອນຄັ້ງກ່ອນ ໃນຟອມຈ່າຍ) */
export const requireSalaryOrAccounting = guard(async (req) => (await canSeeSalary(req)) || (await isAccounting(req)), () => NO_SALARY);
