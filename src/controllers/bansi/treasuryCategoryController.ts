import { Request, Response } from "express";
import { fn, col } from "sequelize";
import { codeType } from "../../utils";
import TreasuryCategory from "../../models/treasuryCategory";
import TypeTreasury from "../../models/typeTreasury";
import TypeAcount from "../../models/typeAcount";
import TreasuryAccount from "../../models/treasuryAcount";
import Currency from "../../models/currencyModel";
import { actorOf, decodeId, sendError } from "./bansiHelpers";
import { GlError, replyGlError } from "./glCore";
import { dropTreasuryGl, syncTreasuryGl } from "./treasuryGl";

/** ຂໍ້ຄວາມສັ້ນ (trim + ຕັດ) — ຫວ່າງ = null */
const text = (value: unknown, max = 255) => String(value ?? "").trim().slice(0, max) || null;

/**
 * GET /treasury-category/fetch — ທຸກຢ່າງທີ່ໜ້າ ປະເພດບັນຊີ ໃຊ້ (ທຸກສະຖານະ):
 * categories = ປະເພດ (1021, 1022 …) + ໝວດ, currencies = ຊັ້ນສະກຸນເງິນ (tbl_type_treasury 10211, 10221 …) + ສະກຸນເງິນ,
 * accounts = ຈຳນວນບັນຊີເງິນຄັງຕໍ່ຊັ້ນສະກຸນເງິນ. ຊັ້ນສະກຸນເງິນທີ່ categoryId = null = ຂໍ້ມູນເກົ່າທີ່ຍັງບໍ່ໄດ້ຈັດເຂົ້າປະເພດ
 */
export const getTreasuryCategories = async (_req: Request, res: Response) => {
  try {
    const [categories, currencies, counts] = await Promise.all([
      TreasuryCategory.findAll({ include: [{ model: TypeAcount, as: "types" }], order: [["category_code", "ASC"]] }),
      TypeTreasury.findAll({ include: [{ model: Currency, as: "currency" }, { model: TypeAcount, as: "types" }], order: [["treasury_code", "ASC"]] }),
      TreasuryAccount.findAll({ attributes: ["type_treasuryid", [fn("COUNT", col("_uuid")), "n"]], group: ["type_treasuryid"], raw: true }),
    ]);
    res.status(200).json({
      categories,
      currencies,
      accounts: Object.fromEntries((counts as any[]).map((c) => [Number(c.type_treasuryid), Number(c.n)])),
    });
  } catch (error) {
    sendError(res, error, "Error getting treasury categories");
  }
};

/** POST /treasury-category/create { typeId, category_name, description?, status? } — ລະຫັດ = ລະຫັດໝວດ + ເລກລຳດັບ (102 → 1021, 1022 …) */
export const createTreasuryCategory = async (req: Request, res: Response) => {
  try {
    const group: any = await TypeAcount.findByPk(Number(req.body?.typeId));
    if (!group) throw new GlError("ກະລຸນາເລືອກໝວດບັນຊີ");
    const name = text(req.body?.category_name);
    if (!name) throw new GlError("ກະລຸນາປ້ອນຊື່ປະເພດ");
    const t = await TreasuryCategory.sequelize!.transaction();
    try {
      const row = await TreasuryCategory.create({
        typeId: group._uuid,
        category_code: await codeType(TreasuryCategory, "category_code", group.type_code),
        category_name: name,
        description: text(req.body?.description),
        status: Number(req.body?.status ?? 1) === 0 ? 0 : 1,
      } as any, { transaction: t });
      // ບັນຊີຫົວໃນຜັງບັນຊີ (ລະຫັດດຽວກັນ)
      await syncTreasuryGl(t, Number(actorOf(req)) || null);
      await t.commit();
      res.status(200).json({ message: "Successfully created treasury category", data: row });
    } catch (error) {
      await t.rollback();
      throw error;
    }
  } catch (error) {
    if (!replyGlError(res, error)) sendError(res, error, "Error creating treasury category");
  }
};

/** PUT /treasury-category/:id { category_name, description, status } — ລະຫັດ ແລະ ໝວດ ປ່ຽນບໍ່ໄດ້ */
export const updateTreasuryCategory = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await TreasuryCategory.findByPk(Number(decodeId(req)));
    if (!row) throw new GlError("ບໍ່ພົບປະເພດ");
    const name = text(req.body?.category_name);
    if (!name) throw new GlError("ກະລຸນາປ້ອນຊື່ປະເພດ");
    const t = await TreasuryCategory.sequelize!.transaction();
    try {
      await row.update({
        category_name: name,
        description: text(req.body?.description),
        status: Number(req.body?.status ?? row.status) === 0 ? 0 : 1,
        updatedAt: new Date(),
      }, { transaction: t });
      // ຊື່ໃນຜັງບັນຊີຕາມ
      await syncTreasuryGl(t, Number(actorOf(req)) || null);
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    res.status(200).json({ message: "Successfully updated treasury category", data: row });
  } catch (error) {
    if (!replyGlError(res, error)) sendError(res, error, "Error updating treasury category");
  }
};

/** DELETE /treasury-category/:id — ລຶບໄດ້ສະເພາະປະເພດທີ່ບໍ່ມີຊັ້ນສະກຸນເງິນ (ລຶບສະກຸນເງິນ ຫຼື ປິດໃຊ້ແທນ) */
export const deleteTreasuryCategory = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await TreasuryCategory.findByPk(Number(decodeId(req)));
    if (!row) throw new GlError("ບໍ່ພົບປະເພດ");
    const used = await TypeTreasury.count({ where: { categoryId: row._uuid } });
    if (used) throw new GlError(`ລຶບບໍ່ໄດ້ — ຍັງມີ ${used} ສະກຸນເງິນ ຢູ່ໃນປະເພດນີ້ (ປິດໃຊ້ງານແທນໄດ້)`);
    const group: any = await TypeAcount.findByPk(row.typeId);
    const siblings = await TreasuryCategory.count({ where: { typeId: row.typeId } });
    const t = await TreasuryCategory.sequelize!.transaction();
    try {
      await row.destroy({ transaction: t });
      // ບັນຊີຫົວໃນຜັງບັນຊີ (ແລະ ຂອງໝວດ ຖ້າບໍ່ມີປະເພດເຫຼືອ)
      await dropTreasuryGl([row.category_code, ...(siblings === 1 && group ? [String(group.type_code)] : [])], t);
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    res.status(200).json({ message: "Successfully deleted treasury category" });
  } catch (error) {
    if (!replyGlError(res, error)) sendError(res, error, "Error deleting treasury category");
  }
};
