import { Request, Response } from "express";
import { maxid, codeType } from "../../utils";
import TypeTreasury from "../../models/typeTreasury";
import Currency from "../../models/currencyModel";
import TypeAcount from "../../models/typeAcount";
import TreasuryAccount from "../../models/treasuryAcount";
import TreasuryCategory from "../../models/treasuryCategory";
import { actorOf, decodeId, sendError } from "./bansiHelpers";
import { GlError, replyGlError } from "./glCore";
import { dropTreasuryGl, syncTreasuryGl } from "./treasuryGl";

const text = (value: unknown, max = 255) => String(value ?? "").trim().slice(0, max) || null;
interface QueryParams {
  limit?: string;
  skip?: string;
  orderBy?: string;
  order?: string;
}
/**
 * POST /type-treasury/create { categoryId, currencyId, treasury_name?, description?, status? } — ເພີ່ມສະກຸນເງິນໃຫ້ປະເພດ:
 * ລະຫັດ = ລະຫັດປະເພດ + ເລກລຳດັບ (1022 → 10221, 10222 …), ໝວດຕາມປະເພດ, ຊື່ຫວ່າງ = ຊື່ປະເພດ + ສະກຸນເງິນ.
 * ປະເພດໜຶ່ງມີສະກຸນເງິນໜຶ່ງໄດ້ເທື່ອດຽວ
 */
export const createTypeTreasury = async (req: Request, res: Response) => {
  try {
    const category = await TreasuryCategory.findByPk(Number(req.body?.categoryId));
    if (!category) throw new GlError("ກະລຸນາເລືອກປະເພດ");
    const currency: any = await Currency.findByPk(Number(req.body?.currencyId));
    if (!currency) throw new GlError("ກະລຸນາເລືອກສະກຸນເງິນ");
    const twin: any = await TypeTreasury.findOne({ where: { categoryId: category._uuid, currencyId: currency._id } });
    if (twin) throw new GlError(`ປະເພດ ${category.category_code} ມີສະກຸນເງິນ ${currency.name} ແລ້ວ (${twin.treasury_code})`);
    const t = await TypeTreasury.sequelize!.transaction();
    let typeTreasury;
    try {
      typeTreasury = await TypeTreasury.create({
        _uuid: await maxid(TypeTreasury, "_uuid"),
        typeId: category.typeId,
        categoryId: category._uuid,
        currencyId: currency._id,
        treasury_code: await codeType(TypeTreasury, "treasury_code", category.category_code),
        treasury_name: text(req.body?.treasury_name) ?? `${category.category_name} ${currency.laos || currency.name}`,
        description: text(req.body?.description),
        status: Number(req.body?.status ?? 1) === 0 ? 0 : 1,
        createdAt: new Date(),
      } as any, { transaction: t });
      // ບັນຊີຫົວຂອງສະກຸນເງິນໃນຜັງບັນຊີ (ລະຫັດດຽວກັນ)
      await syncTreasuryGl(t, Number(actorOf(req)) || null);
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    res.status(200).json({ message: "Successfully created typeTreasury", typeTreasury });
  } catch (error) {
    if (!replyGlError(res, error)) sendError(res, error, "Error creating typeTreasury");
  }
};

/**
 * PUT /type-treasury/:id { treasury_name, description, status, currencyId? } — ລະຫັດ ແລະ ປະເພດ ປ່ຽນບໍ່ໄດ້;
 * ປ່ຽນສະກຸນເງິນໄດ້ສະເພາະຕອນຍັງບໍ່ມີບັນຊີເງິນຄັງ (ຍອດເງິນຂອງບັນຊີເປັນສະກຸນເດີມ)
 */
export const updateTypeTreasury = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row: any = await TypeTreasury.findByPk(Number(decodeId(req)));
    if (!row) throw new GlError("ບໍ່ພົບປະເພດບັນຊີ");
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (req.body?.treasury_name !== undefined) {
      const name = text(req.body.treasury_name);
      if (!name) throw new GlError("ກະລຸນາປ້ອນຊື່");
      patch.treasury_name = name;
    }
    if (req.body?.description !== undefined) patch.description = text(req.body.description);
    if (req.body?.status !== undefined) patch.status = Number(req.body.status) === 0 ? 0 : 1;
    const currencyId = Number(req.body?.currencyId);
    if (currencyId && currencyId !== Number(row.currencyId)) {
      const used = await TreasuryAccount.count({ where: { type_treasuryid: row._uuid } });
      if (used) throw new GlError(`ປ່ຽນສະກຸນເງິນບໍ່ໄດ້ — ມີບັນຊີເງິນຄັງ ${used} ບັນຊີ ໃຊ້ຢູ່`);
      if (row.categoryId && (await TypeTreasury.count({ where: { categoryId: row.categoryId, currencyId } }))) {
        throw new GlError("ປະເພດນີ້ມີສະກຸນເງິນນີ້ແລ້ວ");
      }
      patch.currencyId = currencyId;
    }
    const t = await TypeTreasury.sequelize!.transaction();
    try {
      await row.update(patch, { transaction: t });
      await syncTreasuryGl(t, Number(actorOf(req)) || null);
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    res.status(200).json({ message: "Successfully updating typeTreasury", data: row });
  } catch (error) {
    if (!replyGlError(res, error)) sendError(res, error, "Error updating typeTreasury");
  }
};
// delete typeTreasury — ລຶບບໍ່ໄດ້ຖ້າຍັງມີບັນຊີເງິນຄັງ (tbl_treasury_account) ໃຊ້ປະເພດນີ້ຢູ່
export const deleteTypeTreasury = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const id = decodeId(req);
    const row = await TypeTreasury.findByPk(id);
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບປະເພດບັນຊີ" });
      return;
    }
    const used = await TreasuryAccount.count({ where: { type_treasuryid: id } });
    if (used) {
      res.status(400).json({ message: `ລຶບບໍ່ໄດ້ — ມີບັນຊີເງິນຄັງ ${used} ບັນຊີ ໃຊ້ປະເພດນີ້ຢູ່ (ປິດໃຊ້ງານແທນໄດ້)` });
      return;
    }
    const t = await TypeTreasury.sequelize!.transaction();
    try {
      await row.destroy({ transaction: t });
      // ບັນຊີຫົວຂອງສະກຸນເງິນນີ້ໃນຜັງບັນຊີ
      await dropTreasuryGl([String(row.treasury_code)], t);
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    res.status(200).json({ message: "Successfully deleted typeTreasury" });
  } catch (error) {
    sendError(res, error, "Error deleting typeTreasury");
  }
};

// get typeTreasury
export const getTypeTreasury = async (
  req: Request<{}, {}, {}, QueryParams>,
  res: Response
): Promise<void> => {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit, 10) : 100;
    const skip = req.query.skip ? parseInt(req.query.skip, 10) : 0;
    const orderBy = req.query.orderBy || "_uuid";
    const order = (req.query.order || "ASC").toUpperCase() as "ASC" | "DESC";
    const { currencyId, typeId } = req.body as any;
    const whereCondition: any = {
      status: 1
    };
    if (currencyId) {
      whereCondition.currencyId = currencyId;
    }
    if (typeId) {
      whereCondition.typeId = typeId;
    }
    const { rows, count } = await TypeTreasury.findAndCountAll({
      where: whereCondition,
      limit,
      offset: skip,
      order: [[orderBy, order]],
      include: [
        {
          model: Currency,
          as: 'currency',
        },
        {
          model: TypeAcount,
          as: 'types',
        },
        { model: TreasuryCategory, as: 'category' },
      ],
    });
    res.status(200).json({
      data: rows,
      total: count,
      limit,
      skip,
    });
  } catch (error) {
    res.status(500).json({ message: "Error getting typeTreasury", error });
  }
};
// get typeTreasury option
export const getTypeTreasurOption = async (
  req: Request<{}>,
  res: Response
): Promise<void> => {
  try {
    // ຮອງຮັບທັງ GET (query) ແລະ POST (body)
    const { typeId, currencyId } = { ...req.query, ...(req.body || {}) } as any;
    const whereCondition: any = { status: 1 };
    if (typeId) {
      whereCondition.typeId = typeId;
    }
    if (currencyId) {
      whereCondition.currencyId = currencyId;
    }
    const treasury = await TypeTreasury.findAll({
      where: whereCondition,
      include: [
        {
          model: Currency,
          as: 'currency',
        },
        {
          model: TypeAcount,
          as: 'types',
        },
      ],
    });
    res.json({
      data: treasury
    });
  } catch (error) {
    console.error("Error in getTypeTreasuryById:", error);
    res.status(500).json({ message: "Error fetching typeTreasury", error });
  }
};

export const getTreasurbytype = async (
  req: Request<{id: string}>,
  res: Response
): Promise<void> => {
  try {
    const typeId = parseInt(req.params.id, 10);
    const treasury = await TypeTreasury.findAll({
      where: { typeId: typeId  },
      include: [
        {
          model: Currency,
          as: 'currency',
        },
      ]
    });
    res.json({
      data: treasury
    });
  } catch (error) {
    console.error("Error in getTypeTreasuryById:", error);
    res.status(500).json({ message: "Error fetching typeTreasury", error });
  }
};

