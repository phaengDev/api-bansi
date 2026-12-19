import { Request, Response } from "express";
import sequelize from "../../config/database";
import CrmQuote, { CrmQuoteFile } from "../../models/crm";
import { decodeId } from "../bansi/bansiHelpers";
import { CrmError, fail, loadVisible, loadVisibleById, OPEN_STATUSES, rollback, viewerOf } from "./crmController";
import { addCrmFiles, crmFilePath, MAX_FILES_PER_QUOTE, removeCrmFiles } from "./crmFiles";

/**
 * ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ (crmFiles.ts) — ສິດເຫັນຄືກັບໃບຂອງມັນ:
 * - POST   /crm/quote/:id/files   multipart field "files" (≤ 5 ໄຟລ໌ຕໍ່ເທື່ອ, ໄຟລ໌ລະ ≤ 20MB) — ສະເພາະໃບທີ່ຍັງເປີດ
 * - GET    /crm/file/:id          ເປີດ / ດາວໂຫຼດ
 * - DELETE /crm/file/:id          ລຶບອັນທີ່ຕົນເອງອັບ (ຫຼື ຜູ້ມີສິດລຶບ) — ສະເພາະໃບທີ່ຍັງເປີດ
 */

const CLOSED = "ໃບທີ່ປິດແລ້ວປ່ຽນໄຟລ໌ບໍ່ໄດ້ — ເປີດຕິດຕາມຄືນກ່ອນ";

export const addQuoteFiles = async (req: Request<{ id: string }>, res: Response) => {
  const files = ((req as any).files ?? []) as Express.Multer.File[];
  const t = await sequelize.transaction();
  try {
    const viewer = await viewerOf(req);
    const row = await loadVisible(req, viewer, t);
    if (!files.length) throw new CrmError("ກະລຸນາເລືອກໄຟລ໌");
    if (!OPEN_STATUSES.includes(Number(row.status))) throw new CrmError(CLOSED);
    const existing = await CrmQuoteFile.count({ where: { quote_id: row._uuid }, transaction: t });
    if (existing + files.length > MAX_FILES_PER_QUOTE) throw new CrmError(`ໃບໜຶ່ງເກັບໄດ້ບໍ່ເກີນ ${MAX_FILES_PER_QUOTE} ໄຟລ໌`);
    const added = await addCrmFiles(row._uuid, files, viewer.userId, t);
    await t.commit();
    res.status(201).json({ data: added.map((f) => ({ _uuid: f._uuid, original_name: f.original_name })) });
  } catch (error) {
    await rollback(t);
    removeCrmFiles(files.map((f) => f.filename));
    fail(res, error, "Error uploading quotation files");
  }
};

/** ໄຟລ໌ + ໃບຂອງມັນ (ບໍ່ເຫັນໃບ = 404 ຄືກັນ) */
const loadFile = async (req: Request<{ id: string }>, viewer: Awaited<ReturnType<typeof viewerOf>>) => {
  const id = Number(decodeId(req));
  const file = Number.isInteger(id) && id > 0 ? await CrmQuoteFile.findOne({ where: { _uuid: id } }) : null;
  if (!file) throw new CrmError("ບໍ່ພົບໄຟລ໌", 404);
  return { file, quote: await loadVisibleById(Number(file.quote_id), viewer) };
};

export const downloadCrmFile = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const { file } = await loadFile(req, await viewerOf(req));
    const filePath = crmFilePath(file.file_name);
    if (!filePath) throw new CrmError("ບໍ່ພົບໄຟລ໌ຢູ່ server ນີ້", 404);
    res.download(filePath, file.original_name);
  } catch (error) {
    fail(res, error, "Error downloading quotation file");
  }
};

export const deleteCrmFile = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const viewer = await viewerOf(req);
    const { file, quote } = await loadFile(req, viewer);
    if (!OPEN_STATUSES.includes(Number(quote.status))) throw new CrmError(CLOSED);
    if (Number(file.user_id) !== viewer.userId && !viewer.canDelete) throw new CrmError("ລຶບໄດ້ສະເພາະໄຟລ໌ທີ່ຕົນເອງອັບໂຫຼດ", 403);
    await sequelize.transaction(async (t) => {
      await file.destroy({ transaction: t });
      // ໄຟລ໌ທີ່ມາຈາກລະບົບເກົ່າ — ລ້າງຢູ່ໃບນຳ ບໍ່ດັ່ງນັ້ນ backfillCrmFiles ເພີ່ມຄືນ
      await CrmQuote.update({ file_name: null }, { where: { _uuid: quote._uuid, file_name: file.file_name }, transaction: t });
    });
    removeCrmFiles([file.file_name]);
    res.status(200).json({ message: "ok" });
  } catch (error) {
    fail(res, error, "Error deleting quotation file");
  }
};
