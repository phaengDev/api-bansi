import { Request, Response } from "express";
import sequelize from "../../config/database";
import { CrmDocType } from "../../models/crm";
import { CrmError, fail, idList, managerOf, rollback, text, viewerOf } from "./crmController";
import { docTypes } from "./crmDocTypes";

/**
 * ປະເພດເອກະສານຂອງບໍລິສັດ (crmDocTypes.ts) — ຜູ້ມີເມນູ CRM ຕັ້ງເອງໄດ້:
 * - GET /crm/doc-type/fetch
 * - PUT /crm/doc-type/save { items: [{ _uuid?, name, icon? }], removed_ids? }   items ຕາມລຳດັບທີ່ຢາກໄດ້: ມີ _uuid = ແກ້, ບໍ່ມີ = ເພີ່ມ
 *   (ຊື່ຄືກັບອັນທີ່ເຄີຍລຶບ = ເອົາອັນເກົ່າກັບມາ — ໃບເກົ່າ ແລະ ໃບໃໝ່ຢູ່ປະເພດດຽວກັນ).
 *   ອັນທີ່ບໍ່ໄດ້ສົ່ງມາ (ຄົນອື່ນຫາກໍ່ເພີ່ມ) ຢູ່ຕໍ່. ລຶບປະເພດທີ່ມີໃບໃຊ້ຢູ່ໄດ້ — ໃບເກົ່າຍັງສະແດງຊື່ເດີມ ແຕ່ໃບໃໝ່ເລືອກບໍ່ໄດ້
 */

const MAX_TYPES = 30;
const DEFAULT_ICON = "fa-file-lines";

export const getDocTypes = async (req: Request, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    res.status(200).json({ data: await docTypes(), can_manage: viewer.manage });
  } catch (error) {
    fail(res, error, "Error getting CRM document types");
  }
};

export const saveDocTypes = async (req: Request, res: Response) => {
  const t = await sequelize.transaction();
  try {
    await managerOf(req);
    const existing = await docTypes(t);
    const removedIds = idList(req.body?.removed_ids);
    const kept = existing.filter((d) => !removedIds.includes(Number(d._uuid)));
    const items = (Array.isArray(req.body?.items) ? req.body.items : []).map((d: any) => {
      const name = text(d?.name, 100);
      if (!name) throw new CrmError("ກະລຸນາໃສ່ຊື່ປະເພດເອກະສານ");
      return { row: kept.find((k) => Number(k._uuid) === Number(d?._uuid)), isNew: !(Number(d?._uuid) > 0), name, icon: /^fa-[a-z0-9-]{1,40}$/.test(String(d?.icon)) ? String(d.icon) : DEFAULT_ICON };
    }).filter((d: any) => d.row || d.isNew) as { row?: CrmDocType; name: string; icon: string }[];
    for (const row of kept) if (!items.some((d) => d.row === row)) items.push({ row, name: row.name, icon: row.icon ?? DEFAULT_ICON });
    if (!items.length) throw new CrmError("ຕ້ອງມີຢ່າງໜ້ອຍ 1 ປະເພດ");
    if (items.length > MAX_TYPES) throw new CrmError(`ປະເພດເອກະສານມີໄດ້ບໍ່ເກີນ ${MAX_TYPES}`);
    const names = items.map((d) => d.name.toLowerCase());
    const twice = items.find((d, i) => names.indexOf(d.name.toLowerCase()) !== i);
    if (twice) throw new CrmError(`ມີປະເພດ "${twice.name}" ຊ້ຳກັນ`);

    const gone = [...existing.filter((d) => !kept.includes(d)), ...(await CrmDocType.findAll({ where: { removed: 1 }, order: [["_uuid", "DESC"]], transaction: t }))];
    for (const d of items) d.row ??= gone.find((g) => g.name.toLowerCase() === d.name.toLowerCase());
    for (const [i, d] of items.entries()) {
      const fields = { name: d.name, icon: d.icon, sort_order: i + 1, removed: 0 };
      if (d.row) await d.row.update({ ...fields, updatedAt: new Date() }, { transaction: t });
      else await CrmDocType.create(fields as any, { transaction: t });
    }
    for (const row of existing) if (!items.some((d) => d.row === row)) await row.update({ removed: 1, updatedAt: new Date() }, { transaction: t });
    await t.commit();
    res.status(200).json({ data: await docTypes() });
  } catch (error) {
    await rollback(t);
    fail(res, error, "Error saving CRM document types");
  }
};
