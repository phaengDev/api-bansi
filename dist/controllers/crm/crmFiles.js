"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.backfillCrmFiles = exports.latestCrmFile = exports.crmFileCounts = exports.filesInclude = exports.addCrmFiles = exports.removeCrmFiles = exports.crmFilePath = exports.crmFilesUpload = exports.MAX_FILES_PER_QUOTE = exports.CRM_FILE_DIR = void 0;
const sequelize_1 = require("sequelize");
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const database_1 = __importDefault(require("../../config/database"));
const crm_1 = require("../../models/crm");
const tenant_1 = require("../../utils/tenant");
const hrHelpers_1 = require("../hr/hrHelpers");
/**
 * ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ (tbl_crm_quote_file) — ເອກະສານເຮັດຢູ່ນອກລະບົບ (Excel, Word, PDF…) ແລ້ວອັບໂຫຼດອັນທີ່ສົ່ງແທ້ມາໄວ້ໃນໃບ.
 * 1 ໃບມີໄດ້ຫຼາຍໄຟລ໌ (ສົ່ງລາຄາໃໝ່ = ອັບຕື່ມ, ອັນເກົ່າຍັງຢູ່ເປັນປະຫວັດ). ໄຟລ໌ນອກ uploads — ເປີດຜ່ານ API ທີ່ກວດສິດເຫັນ (crmFileController)
 */
exports.CRM_FILE_DIR = path_1.default.join(__dirname, "..", "..", "private", "crm-files");
/** ໃບສະເໜີທີ່ມີຮູບສິນຄ້າມັກໃຫຍ່ — ຫຼາຍກວ່າເອກະສານຂອງໂມດູນອື່ນ (5MB) */
const MAX_FILE = 20 * 1024 * 1024;
const MAX_PER_UPLOAD = 5;
exports.MAX_FILES_PER_QUOTE = 30;
/** field "files" ສູງສຸດ 5 ໄຟລ໌ຕໍ່ເທື່ອ; request ທີ່ບໍ່ແມ່ນ multipart ຜ່ານໄປຄືເກົ່າ */
exports.crmFilesUpload = (0, hrHelpers_1.asJson)((0, multer_1.default)({
    storage: (0, hrHelpers_1.storageIn)(exports.CRM_FILE_DIR),
    limits: { fileSize: MAX_FILE, files: MAX_PER_UPLOAD },
    fileFilter: (_req, file, cb) => /\.(jpe?g|png|webp|pdf|docx?|xlsx?|pptx?)$/i.test(file.originalname) ? cb(null, true) : cb(new Error("ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel, PowerPoint")),
}).array("files", MAX_PER_UPLOAD), "ໄຟລ໌ໃຫຍ່ເກີນ 20MB");
/** ທີ່ຢູ່ໄຟລ໌ໃນເຄື່ອງ — null = ບໍ່ມີຊື່ ຫຼື server ນີ້ບໍ່ມີໄຟລ໌ນັ້ນ */
const crmFilePath = (name) => {
    const full = name ? path_1.default.join(exports.CRM_FILE_DIR, path_1.default.basename(name)) : null;
    return full && fs_1.default.existsSync(full) ? full : null;
};
exports.crmFilePath = crmFilePath;
const removeCrmFiles = (names) => {
    for (const name of names)
        if (name)
            (0, hrHelpers_1.removeQuietly)(path_1.default.join(exports.CRM_FILE_DIR, path_1.default.basename(name)));
};
exports.removeCrmFiles = removeCrmFiles;
/** ບັນທຶກໄຟລ໌ທີ່ອັບມາເທື່ອດຽວກັນ (createdAt ດຽວກັນ — ໜ້າເວັບລວມເປັນລາຍການດຽວໃນປະຫວັດ) */
const addCrmFiles = (quoteId, files, userId, t) => {
    const at = new Date();
    return crm_1.CrmQuoteFile.bulkCreate(files.map((f) => ({
        quote_id: quoteId,
        file_name: f.filename,
        original_name: (0, hrHelpers_1.originalNameOf)(f).slice(0, 255),
        mime_type: f.mimetype?.slice(0, 100) ?? null,
        file_size: f.size,
        user_id: userId,
        createdAt: at,
        updatedAt: at,
    })), { transaction: t });
};
exports.addCrmFiles = addCrmFiles;
/** ໄຟລ໌ຂອງໃບ ໃໝ່ → ເກົ່າ + ຜູ້ອັບໂຫຼດ (ບໍ່ສົ່ງ file_name = ຊື່ໃນເຄື່ອງ server) */
exports.filesInclude = {
    model: crm_1.CrmQuoteFile, as: "files", separate: true, order: [["createdAt", "DESC"], ["_uuid", "DESC"]],
    attributes: ["_uuid", "quote_id", "original_name", "mime_type", "file_size", "user_id", "createdAt"],
    include: [{ association: "user", attributes: ["user_uuid", "user_name"] }],
};
/** ຈຳນວນໄຟລ໌ຂອງແຕ່ລະໃບ (ລາຍການ) */
const crmFileCounts = async (quoteIds) => {
    if (!quoteIds.length)
        return new Map();
    const rows = await database_1.default.query(`SELECT quote_id, COUNT(*) AS n FROM tbl_crm_quote_file WHERE ${(0, tenant_1.companySql)()} AND quote_id IN (:ids) GROUP BY quote_id`, { type: sequelize_1.QueryTypes.SELECT, replacements: { ids: quoteIds } });
    return new Map(rows.map((r) => [Number(r.quote_id), Number(r.n)]));
};
exports.crmFileCounts = crmFileCounts;
/** ໄຟລ໌ຫຼ້າສຸດຂອງໃບ (app ພະນັກງານເປີດອັນນີ້) */
const latestCrmFile = (quoteId) => crm_1.CrmQuoteFile.findOne({ where: { quote_id: quoteId }, order: [["createdAt", "DESC"], ["_uuid", "DESC"]] });
exports.latestCrmFile = latestCrmFile;
/**
 * ໃບເກົ່າທີ່ຂຽນເນື້ອໃນເປັນ Excel ໃນລະບົບ (tbl_crm_quote.file_name) → 1 ແຖວໃນລາຍການໄຟລ໌ ຊີ້ໄຟລ໌ເກົ່າໂດຍບໍ່ຍ້າຍ.
 * ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany; ມີແຖວຂອງໄຟລ໌ນັ້ນແລ້ວ = ຂ້າມ (ລຶບໄຟລ໌ = ລ້າງ file_name ຂອງໃບນຳ ຈຶ່ງບໍ່ກັບມາອີກ)
 */
const backfillCrmFiles = async () => {
    const rows = await database_1.default.query(`SELECT q._uuid, q.quote_no, q.title, q.file_name, q.file_size, q.file_at, q.file_by, q.createdAt
       FROM tbl_crm_quote q
      WHERE ${(0, tenant_1.companySql)("q")} AND q.file_name IS NOT NULL AND q.file_name <> ''
        AND NOT EXISTS (SELECT 1 FROM tbl_crm_quote_file f WHERE f.quote_id = q._uuid AND f.file_name = q.file_name)`, { type: sequelize_1.QueryTypes.SELECT });
    if (!rows.length)
        return 0;
    await crm_1.CrmQuoteFile.bulkCreate(rows.map((q) => {
        const at = q.file_at ?? q.createdAt;
        const ext = path_1.default.extname(q.file_name) || ".xlsx";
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
    }));
    return rows.length;
};
exports.backfillCrmFiles = backfillCrmFiles;
