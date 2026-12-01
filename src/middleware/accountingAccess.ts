import { NextFunction, Request, Response } from "express";
import { hasMenu, requireMenu } from "./menuAccess";
import { canSeeSalary } from "./salaryAccess";

/**
 * "ບັນຊີ" = ຜູ້ໃຊ້ທີ່ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ (ທາງເລືອກຂອງຜູ້ໃຊ້ 2026-12-01) — ເປັນຜູ້ຈ່າຍເງິນແທ້: ຢືນຢັນຈ່າຍເງິນເດືອນ
 * ແລະ ເງິນເບີກ, ຢືນຢັນຮັບເງິນຄືນຈາກພະນັກງານ, ຍົກເລີກການຈ່າຍ. HR ຄິດໄລ່ / ອະນຸມັດ ແລ້ວສົ່ງມາ — ບໍ່ແຕະເງິນ
 */
export const ACCOUNTING_MENU_PATH = "/account/journal";

export const isAccounting = (req: Request) => hasMenu(req, ACCOUNTING_MENU_PATH);

export const requireAccounting = requireMenu(
  ACCOUNTING_MENU_PATH,
  "ສະເພາະຝ່າຍບັນຊີ (ຜູ້ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ) — HR ສົ່ງໃຫ້ບັນຊີເປັນຜູ້ຈ່າຍ",
);

/** HR (ເມນູເງິນເດືອນ) ຫຼື ບັນຊີ — ຂໍ້ມູນທີ່ທັງສອງຝ່າຍໃຊ້ (ເຊັ່ນ ລາຍການຍ່ອຍລາຍຈ່າຍເງິນເດືອນຄັ້ງກ່ອນ ໃນຟອມຈ່າຍ) */
export const requireSalaryOrAccounting = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if ((await canSeeSalary(req)) || (await isAccounting(req))) return next();
    res.status(403).json({ message: "ທ່ານບໍ່ມີສິດເບິ່ງຂໍ້ມູນເງິນເດືອນ" });
  } catch (error) {
    console.error("requireSalaryOrAccounting", error);
    res.status(500).json({ message: "Error checking access" });
  }
};
