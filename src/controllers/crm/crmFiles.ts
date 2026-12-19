import { QueryTypes, Transaction } from "sequelize";
import multer from "multer";
import path from "path";
import fs from "fs";
import sequelize from "../../config/database";
import { CrmQuoteFile } from "../../models/crm";
import { companySql } from "../../utils/tenant";
import { asJson, originalNameOf, removeQuietly, storageIn } from "../hr/hrHelpers";

/**
 * ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ (tbl_crm_quote_file) — ເອກະສານເຮັດຢູ່ນອກລະບົບ (Excel, Word, PDF…) ແລ້ວອັບໂຫຼດອັນທີ່ສົ່ງແທ້ມາໄວ້ໃນໃບ.
 * 1 ໃບມີໄດ້ຫຼາຍໄຟລ໌ (ສົ່ງລາຄາໃໝ່ = ອັບຕື່ມ, ອັນເກົ່າຍັງຢູ່ເປັນປະຫວັດ). ໄຟລ໌ນອກ uploads — ເປີດຜ່ານ API ທີ່ກວດສິດເຫັນ (crmFileController)
 */

export const CRM_FILE_DIR = path.join(__dirname, "..", "..", "private", "crm-files");
/** ໃບສະເໜີທີ່ມີຮູບສິນຄ້າມັກໃຫຍ່ — ຫຼາຍກວ່າເອກະສານຂອງໂມດູນອື່ນ (5MB) */
const MAX_FILE = 20 * 1024 * 1024;
const MAX_PER_UPLOAD = 5;
export const MAX_FILES_PER_QUOTE = 30;

/** field "files" ສູງສຸດ 5 ໄຟລ໌ຕໍ່ເທື່ອ; request ທີ່ບໍ່ແມ່ນ multipart ຜ່ານໄປຄືເກົ່າ */
export const crmFilesUpload = asJson(
  multer({
    storage: storageIn(CRM_FILE_DIR),
    limits: { fileSize: MAX_FILE, files: MAX_PER_UPLOAD },
    fileFilter: (_req, file, cb) =>
      /\.(jpe?g|png|webp|pdf|docx?|xlsx?|pptx?)$/i.test(file.originalname) ? cb(null, true) : cb(new Error("ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel, PowerPoint")),
  }).array("files", MAX_PER_UPLOAD),
  "ໄຟລ໌ໃຫຍ່ເກີນ 20MB",
);

/** ທີ່ຢູ່ໄຟລ໌ໃນເຄື່ອງ — null = ບໍ່ມີຊື່ ຫຼື server ນີ້ບໍ່ມີໄຟລ໌ນັ້ນ */
export const crmFilePath = (name: string | null | undefined) => {
  const full = name ? path.join(CRM_FILE_DIR, path.basename(name)) : null;
  return full && fs.existsSync(full) ? full : null;
};
export const removeCrmFiles = (names: (string | null | undefined)[]) => {
  for (const name of names) if (name) removeQuietly(path.join(CRM_FILE_DIR, path.basename(name)));
};

/** ບັນທຶກໄຟລ໌ທີ່ອັບມາເທື່ອດຽວກັນ (createdAt ດຽວກັນ — ໜ້າເວັບລວມເປັນລາຍການດຽວໃນປະຫວັດ) */
export const addCrmFiles = (quoteId: number, files: Express.Multer.File[], userId: number, t: Transaction) => {
  const at = new Date();
  return CrmQuoteFile.bulkCreate(files.map((f) => ({
    quote_id: quoteId,
    file_name: f.filename,
    original_name: originalNameOf(f).slice(0, 255),
    mime_type: f.mimetype?.slice(0, 100) ?? null,
    file_size: f.size,
    user_id: userId,
    createdAt: at,
    updatedAt: at,
  })) as any, { transaction: t });
};

/** ໄຟລ໌ຂອງໃບ ໃໝ່ → ເກົ່າ + ຜູ້ອັບໂຫຼດ (ບໍ່ສົ່ງ file_name = ຊື່ໃນເຄື່ອງ server) */
export const filesInclude: any = {
  model: CrmQuoteFile, as: "files", separate: true, order: [["createdAt", "DESC"], ["_uuid", "DESC"]],
  attributes: ["_uuid", "quote_id", "original_name", "mime_type", "file_size", "user_id", "createdAt"],
  include: [{ association: "user", attributes: ["user_uuid", "user_name"] }],
};

/** ຈຳນວນໄຟລ໌ຂອງແຕ່ລະໃບ (ລາຍການ) */
export const crmFileCounts = async (quoteIds: number[]) => {
  if (!quoteIds.length) return new Map<number, number>();
  const rows = await sequelize.query<{ quote_id: number; n: number }>(
    `SELECT quote_id, COUNT(*) AS n FROM tbl_crm_quote_file WHERE ${companySql()} AND quote_id IN (:ids) GROUP BY quote_id`,
    { type: QueryTypes.SELECT, replacements: { ids: quoteIds } },
  );
  return new Map(rows.map((r) => [Number(r.quote_id), Number(r.n)]));
};

/** ໄຟລ໌ຫຼ້າສຸດຂອງໃບ (app ພະນັກງານເປີດອັນນີ້) */
export const latestCrmFile = (quoteId: number) =>
  CrmQuoteFile.findOne({ where: { quote_id: quoteId }, order: [["createdAt", "DESC"], ["_uuid", "DESC"]] });

/**
 * ໃບເກົ່າທີ່ຂຽນເນື້ອໃນເປັນ Excel ໃນລະບົບ (tbl_crm_quote.file_name) → 1 ແຖວໃນລາຍການໄຟລ໌ ຊີ້ໄຟລ໌ເກົ່າໂດຍບໍ່ຍ້າຍ.
 * ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany; ມີແຖວຂອງໄຟລ໌ນັ້ນແລ້ວ = ຂ້າມ (ລຶບໄຟລ໌ = ລ້າງ file_name ຂອງໃບນຳ ຈຶ່ງບໍ່ກັບມາອີກ)
 */
export const backfillCrmFiles = async () => {
  const rows = await sequelize.query<any>(
    `SELECT q._uuid, q.quote_no, q.title, q.file_name, q.file_size, q.file_at, q.file_by, q.createdAt
       FROM tbl_crm_quote q
      WHERE ${companySql("q")} AND q.file_name IS NOT NULL AND q.file_name <> ''
        AND NOT EXISTS (SELECT 1 FROM tbl_crm_quote_file f WHERE f.quote_id = q._uuid AND f.file_name = q.file_name)`,
    { type: QueryTypes.SELECT },
  );
  if (!rows.length) return 0;
  await CrmQuoteFile.bulkCreate(rows.map((q) => {
    const at = q.file_at ?? q.createdAt;
    const ext = path.extname(q.file_name) || ".xlsx";
    return {
      quote_id: Number(q._uuid),
      file_name: q.file_name,
      original_name: `${`${q.quote_no} ${q.title}`.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 120)}${ext}`,
      mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      file_size: Number(q.file_size) || 0,
      user_id: q.file_by ?? null,
      createdAt: at,
      updatedAt: at,
    };
  }) as any);
  return rows.length;
};
