import { Request, Response } from "express";
import { fn, col, Op } from "sequelize";
import { codeType } from "../../utils";
import TreasuryCategory from "../../models/treasuryCategory";
import TypeTreasury from "../../models/typeTreasury";
import TypeAcount from "../../models/typeAcount";
import TreasuryAccount from "../../models/treasuryAcount";
import Currency from "../../models/currencyModel";
import ChartAccount from "../../models/chartAccount";
import { actorOf, decodeId, sendError } from "./bansiHelpers";
import { GlError, replyGlError } from "./glCore";
import { dropTreasuryGl, syncTreasuryGl } from "./treasuryGl";

/** ຂໍ້ຄວາມສັ້ນ (trim + ຕັດ) — ຫວ່າງ = null */
const text = (value: unknown, max = 255) => String(value ?? "").trim().slice(0, max) || null;

/**
 * ລະຫັດທີ່ຜັງບັນຊີໃຊ້ຢູ່ແລ້ວພາຍໃຕ້ໝວດ ແຕ່ຍັງບໍ່ແມ່ນປະເພດຂອງເງິນຄັງ (1014 ເງິນສົດກຳລັງນຳຝາກ, 1017 ລ່ວງໜ້າເງິນສົດ, 1028 …) —
 * ປະເພດໃໝ່ຕ້ອງບໍ່ໄດ້ເລກເຫຼົ່ານີ້ ເພາະບັນຊີຂອງມັນຈະໄປຢູ່ໃຕ້ບັນຊີທີ່ມີຄວາມໝາຍອື່ນ
 */
const reservedCodes = async (groupCodes: string[], categoryCodes: string[]) => {
  if (!groupCodes.length) return [];
  const rows = (await ChartAccount.findAll({
    where: { [Op.or]: groupCodes.map((code) => ({ account_code: { [Op.like]: `${code}_%` } })) },
    attributes: ["account_code", "name_la"], order: [["account_code", "ASC"]], raw: true,
  })) as any[];
  return rows.map((r) => ({ code: String(r.account_code), name: String(r.name_la) }))
    .filter((r) => !categoryCodes.some((code) => r.code.startsWith(code)));
};

const sameName = (a: string, b: string) => a.replace(/\s+/g, "") === b.replace(/\s+/g, "");

/** ລະຫັດຂອງປະເພດໃໝ່ — ຊື່ກົງກັບບັນຊີໃນຜັງ = ລະຫັດຂອງບັນຊີນັ້ນ (ເພີ່ມປະເພດມາດຕະຖານຄືນ), ນອກນັ້ນ = ເລກທຳອິດທີ່ຍັງວ່າງ */
const nextCategoryCode = async (groupCode: string, name: string) => {
  const categories = (await TreasuryCategory.findAll({ attributes: ["category_code"], raw: true })) as any[];
  const reserved = await reservedCodes([groupCode], categories.map((c) => String(c.category_code)));
  const own = reserved.find((r) => r.code.length === groupCode.length + 1 && sameName(r.name, name));
  return own?.code ?? codeType(TreasuryCategory, "category_code", groupCode, reserved.map((r) => r.code));
};

/**
 * GET /treasury-category/fetch — ທຸກຢ່າງທີ່ໜ້າ ປະເພດບັນຊີ ໃຊ້ (ທຸກສະຖານະ):
 * categories = ປະເພດ (1021, 1022 …) + ໝວດ, currencies = ຊັ້ນສະກຸນເງິນ (tbl_type_treasury 10211, 10221 …) + ສະກຸນເງິນ,
 * accounts = ຈຳນວນບັນຊີເງິນຄັງຕໍ່ຊັ້ນສະກຸນເງິນ, reserved = ລະຫັດທີ່ປະເພດໃໝ່ໃຊ້ບໍ່ໄດ້ (ຟອມສະແດງລະຫັດທີ່ຈະໄດ້ລ່ວງໜ້າ). ຊັ້ນສະກຸນເງິນທີ່ categoryId = null = ຂໍ້ມູນເກົ່າທີ່ຍັງບໍ່ໄດ້ຈັດເຂົ້າປະເພດ
 */
export const getTreasuryCategories = async (_req: Request, res: Response) => {
  try {
    const [categories, currencies, counts, groups] = await Promise.all([
      TreasuryCategory.findAll({ include: [{ model: TypeAcount, as: "types" }], order: [["category_code", "ASC"]] }),
      TypeTreasury.findAll({ include: [{ model: Currency, as: "currency" }, { model: TypeAcount, as: "types" }], order: [["treasury_code", "ASC"]] }),
      TreasuryAccount.findAll({ attributes: ["type_treasuryid", [fn("COUNT", col("_uuid")), "n"]], group: ["type_treasuryid"], raw: true }),
      TypeAcount.findAll({ attributes: ["type_code"], raw: true }),
    ]);
    res.status(200).json({
      categories,
      currencies,
      accounts: Object.fromEntries((counts as any[]).map((c) => [Number(c.type_treasuryid), Number(c.n)])),
      reserved: await reservedCodes(
        (groups as any[]).map((g) => String(g.type_code ?? "")).filter(Boolean), categories.map((c) => String(c.category_code)),
      ),
    });
  } catch (error) {
    sendError(res, error, "Error getting treasury categories");
  }
};

/** POST /treasury-category/create { typeId, category_name, description?, status? } — ລະຫັດ = nextCategoryCode (102 → 1021, 1022 …) */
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
        category_code: await nextCategoryCode(String(group.type_code), name),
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
