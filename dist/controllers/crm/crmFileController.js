"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteCrmFile = exports.downloadCrmFile = exports.addQuoteFiles = void 0;
const database_1 = __importDefault(require("../../config/database"));
const crm_1 = __importStar(require("../../models/crm"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const crmController_1 = require("./crmController");
const crmFiles_1 = require("./crmFiles");
/**
 * ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ (crmFiles.ts) — ສິດເຫັນຄືກັບໃບຂອງມັນ:
 * - POST   /crm/quote/:id/files   multipart field "files" (≤ 5 ໄຟລ໌ຕໍ່ເທື່ອ, ໄຟລ໌ລະ ≤ 20MB) — ສະເພາະໃບທີ່ຍັງເປີດ
 * - GET    /crm/file/:id          ເປີດ / ດາວໂຫຼດ
 * - DELETE /crm/file/:id          ລຶບອັນທີ່ຕົນເອງອັບ (ຫຼື ຜູ້ມີສິດລຶບ) — ສະເພາະໃບທີ່ຍັງເປີດ
 */
const CLOSED = "ໃບທີ່ປິດແລ້ວປ່ຽນໄຟລ໌ບໍ່ໄດ້ — ເປີດຕິດຕາມຄືນກ່ອນ";
const addQuoteFiles = async (req, res) => {
    const files = (req.files ?? []);
    const t = await database_1.default.transaction();
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        const row = await (0, crmController_1.loadVisible)(req, viewer, t);
        if (!files.length)
            throw new crmController_1.CrmError("ກະລຸນາເລືອກໄຟລ໌");
        if (!crmController_1.OPEN_STATUSES.includes(Number(row.status)))
            throw new crmController_1.CrmError(CLOSED);
        const existing = await crm_1.CrmQuoteFile.count({ where: { quote_id: row._uuid }, transaction: t });
        if (existing + files.length > crmFiles_1.MAX_FILES_PER_QUOTE)
            throw new crmController_1.CrmError(`ໃບໜຶ່ງເກັບໄດ້ບໍ່ເກີນ ${crmFiles_1.MAX_FILES_PER_QUOTE} ໄຟລ໌`);
        const added = await (0, crmFiles_1.addCrmFiles)(row._uuid, files, viewer.userId, t);
        await t.commit();
        res.status(201).json({ data: added.map((f) => ({ _uuid: f._uuid, original_name: f.original_name })) });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmFiles_1.removeCrmFiles)(files.map((f) => f.filename));
        (0, crmController_1.fail)(res, error, "Error uploading quotation files");
    }
};
exports.addQuoteFiles = addQuoteFiles;
/** ໄຟລ໌ + ໃບຂອງມັນ (ບໍ່ເຫັນໃບ = 404 ຄືກັນ) */
const loadFile = async (req, viewer) => {
    const id = Number((0, bansiHelpers_1.decodeId)(req));
    const file = Number.isInteger(id) && id > 0 ? await crm_1.CrmQuoteFile.findOne({ where: { _uuid: id } }) : null;
    if (!file)
        throw new crmController_1.CrmError("ບໍ່ພົບໄຟລ໌", 404);
    return { file, quote: await (0, crmController_1.loadVisibleById)(Number(file.quote_id), viewer) };
};
const downloadCrmFile = async (req, res) => {
    try {
        const { file } = await loadFile(req, await (0, crmController_1.viewerOf)(req));
        const filePath = (0, crmFiles_1.crmFilePath)(file.file_name);
        if (!filePath)
            throw new crmController_1.CrmError("ບໍ່ພົບໄຟລ໌ຢູ່ server ນີ້", 404);
        res.download(filePath, file.original_name);
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error downloading quotation file");
    }
};
exports.downloadCrmFile = downloadCrmFile;
const deleteCrmFile = async (req, res) => {
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        const { file, quote } = await loadFile(req, viewer);
        if (!crmController_1.OPEN_STATUSES.includes(Number(quote.status)))
            throw new crmController_1.CrmError(CLOSED);
        if (Number(file.user_id) !== viewer.userId && !viewer.canDelete)
            throw new crmController_1.CrmError("ລຶບໄດ້ສະເພາະໄຟລ໌ທີ່ຕົນເອງອັບໂຫຼດ", 403);
        await database_1.default.transaction(async (t) => {
            await file.destroy({ transaction: t });
            // ໄຟລ໌ທີ່ມາຈາກລະບົບເກົ່າ — ລ້າງຢູ່ໃບນຳ ບໍ່ດັ່ງນັ້ນ backfillCrmFiles ເພີ່ມຄືນ
            await crm_1.default.update({ file_name: null }, { where: { _uuid: quote._uuid, file_name: file.file_name }, transaction: t });
        });
        (0, crmFiles_1.removeCrmFiles)([file.file_name]);
        res.status(200).json({ message: "ok" });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error deleting quotation file");
    }
};
exports.deleteCrmFile = deleteCrmFile;
