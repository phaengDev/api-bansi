"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.originalNameOf = exports.removeQuietly = exports.companyDocUpload = exports.COMPANY_DOC_DIR = exports.chatFileUpload = exports.CHAT_VOICE = exports.CHAT_IMAGE = exports.CHAT_FILE_DIR = exports.budgetFileUpload = exports.BUDGET_FILE_DIR = exports.MAX_BUDGET_FILES = exports.leaveFileUpload = exports.LEAVE_FILE_DIR = exports.meetingFileUpload = exports.MEETING_FILE_DIR = exports.taskFileUpload = exports.TASK_FILE_DIR = exports.creditDocUpload = exports.CREDIT_DOC_DIR = exports.documentUpload = exports.receiptUpload = exports.RECEIPT_DIR = exports.uniformPhotoUpload = exports.partnerLogoUpload = exports.companyLogoUpload = exports.profileUpload = exports.asJson = exports.storageIn = exports.MAX_FILE = exports.companyLogoUrl = exports.profileUrl = exports.districtInclude = exports.phoneDigits = exports.APP_PHONE = exports.DEFAULT_APP_PASSWORD = exports.DOCUMENT_DIR = exports.COMPANY_FOLDER = exports.PROFILE_FOLDER = void 0;
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const multer_1 = __importDefault(require("multer"));
const utils_1 = require("../../utils");
const province_1 = __importDefault(require("../../models/province"));
const district_1 = __importDefault(require("../../models/district"));
const partner_1 = require("../../models/partner");
/** ຮູບພະນັກງານ — uploads/employee (ເປີດຜ່ານ /image ຄືໂລໂກ້ທະນາຄານ) */
exports.PROFILE_FOLDER = "employee";
/** ໂລໂກ້ບໍລິສັດ — uploads/company */
exports.COMPANY_FOLDER = "company";
/** ເອກະສານຄັດຕິດຂອງພະນັກງານ — ນອກ uploads (ບໍ່ມີ URL ສາທາລະນະ), ດາວໂຫຼດຜ່ານ API ທີ່ login ແລ້ວເທົ່ານັ້ນ */
exports.DOCUMENT_DIR = path_1.default.join(__dirname, "..", "..", "private", "employee-docs");
/** ລະຫັດຜ່ານ app ພະນັກງານ ຕອນສ້າງພະນັກງານ / HR ຕັ້ງຄືນ — ເຂົ້າ app ຄັ້ງທຳອິດແລ້ວຄວນປ່ຽນ (must_change_password) */
exports.DEFAULT_APP_PASSWORD = "123";
/** ເບີໂທພະນັກງານ = ຊື່ເຂົ້າ app ແລະ ເບີຮັບ OTP — ບັງຄັບ 20 + 8 ຕົວເລກ (ເຊັ່ນ 2052160011) */
exports.APP_PHONE = /^20\d{8}$/;
/** ເອົາສະເພາະຕົວເລກ (ຕັດຍະຫວ່າງ, ຂີດ) */
const phoneDigits = (value) => String(value ?? "").replace(/\D/g, "");
exports.phoneDigits = phoneDigits;
/** ເມືອງ + ແຂວງຂອງເມືອງ — ບໍລິສັດ ແລະ ພະນັກງານເກັບແຕ່ district_id (ແຂວງມາກັບເມືອງ) */
exports.districtInclude = {
    model: district_1.default,
    as: "district",
    attributes: ["_uuid", "district_name", "district_name_en", "district_name_cn", "province_id"],
    include: [{ model: province_1.default, as: "province", attributes: ["_uuid", "province_name", "province_name_en", "province_name_cn"] }],
};
const profileUrl = (file) => (file ? `${(0, utils_1.url)()}/${exports.PROFILE_FOLDER}/${file}` : null);
exports.profileUrl = profileUrl;
const companyLogoUrl = (file) => (file ? `${(0, utils_1.url)()}/${exports.COMPANY_FOLDER}/${file}` : null);
exports.companyLogoUrl = companyLogoUrl;
exports.MAX_FILE = 5 * 1024 * 1024;
const DOCUMENT_TYPES = /\.(jpe?g|png|webp|pdf|docx?|xlsx?)$/i;
const IMAGE_TYPES = /\.(jpe?g|png|webp)$/i;
const uniqueName = (original) => `${Date.now()}-${Math.round(Math.random() * 1e9)}${path_1.default.extname(original).toLowerCase()}`;
const storageIn = (dir) => {
    fs_1.default.mkdirSync(dir, { recursive: true });
    return multer_1.default.diskStorage({
        destination: (_req, _file, cb) => cb(null, dir),
        filename: (_req, file, cb) => cb(null, uniqueName(file.originalname)),
    });
};
exports.storageIn = storageIn;
/** multer ທີ່ error ເປັນ JSON 400 (ໄຟລ໌ໃຫຍ່ເກີນ / ປະເພດບໍ່ອະນຸຍາດ) ແທນໜ້າ HTML 500 ຂອງ Express */
const asJson = (handler, tooLargeMessage = "ໄຟລ໌ໃຫຍ່ເກີນ 5MB") => (req, res, next) => handler(req, res, (error) => {
    if (!error)
        return next();
    const tooLarge = error?.code === "LIMIT_FILE_SIZE";
    res.status(400).json({ message: tooLarge ? tooLargeMessage : error.message || "ອັບໂຫຼດໄຟລ໌ບໍ່ສຳເລັດ" });
});
exports.asJson = asJson;
/** ຮູບ 1 ໄຟລ໌ (JPG, PNG, WEBP) ລົງ uploads/<folder> */
const imageUpload = (folder, field) => (0, exports.asJson)((0, multer_1.default)({
    storage: (0, exports.storageIn)(path_1.default.join(__dirname, "..", "..", "uploads", folder)),
    limits: { fileSize: exports.MAX_FILE },
    fileFilter: (_req, file, cb) => IMAGE_TYPES.test(file.originalname) ? cb(null, true) : cb(new Error("ຮູບຕ້ອງເປັນ JPG, PNG ຫຼື WEBP")),
}).single(field));
/** ຮູບພະນັກງານ field "profile" */
exports.profileUpload = imageUpload(exports.PROFILE_FOLDER, "profile");
/** ໂລໂກ້ບໍລິສັດ field "logo" */
exports.companyLogoUpload = imageUpload(exports.COMPANY_FOLDER, "logo");
/** ໂລໂກ້ຄູ່ຄ້າ (ລູກຄ້າ / ຜູ້ສະໜອງ) field "logo" */
exports.partnerLogoUpload = imageUpload(partner_1.PARTNER_FOLDER, "logo");
/** ຮູບເສື້ອເຄື່ອງແບບ field "photo" */
exports.uniformPhotoUpload = imageUpload(exports.COMPANY_FOLDER, "photo");
/** ຮູບໃບບິນຂອງລາຍຮັບ-ລາຍຈ່າຍສ່ວນຕົວ — ນອກ uploads ຄືເອກະສານ (ບໍ່ມີ URL ສາທາລະນະ), ເປີດຜ່ານ API ຂອງເຈົ້າຂອງເທົ່ານັ້ນ */
exports.RECEIPT_DIR = path_1.default.join(__dirname, "..", "..", "private", "money-receipts");
/** ຮູບໃບບິນ 1 ໄຟລ໌ field "photo" (JPG, PNG, WEBP) — ຟີວອື່ນຂອງ multipart ມາໃນ req.body */
exports.receiptUpload = (0, exports.asJson)((0, multer_1.default)({
    storage: (0, exports.storageIn)(exports.RECEIPT_DIR),
    limits: { fileSize: exports.MAX_FILE },
    fileFilter: (_req, file, cb) => IMAGE_TYPES.test(file.originalname) ? cb(null, true) : cb(new Error("ຮູບຕ້ອງເປັນ JPG, PNG ຫຼື WEBP")),
}).single("photo"));
/** ເອກະສານຫຼາຍໄຟລ໌ຕໍ່ເທື່ອ field "files" (ປົກກະຕິບໍ່ເກີນ 5) */
const documentsIn = (dir, types, typesMessage, max = 5) => (0, exports.asJson)((0, multer_1.default)({
    storage: (0, exports.storageIn)(dir),
    limits: { fileSize: exports.MAX_FILE, files: max },
    fileFilter: (_req, file, cb) => (types.test(file.originalname) ? cb(null, true) : cb(new Error(typesMessage))),
}).array("files", max));
exports.documentUpload = documentsIn(exports.DOCUMENT_DIR, DOCUMENT_TYPES, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel");
/** ເອກະສານຂອງລະບົບສິນເຊື່ອ (ບັດ, ສຳມະໂນຄົວ, ສັນຍາທີ່ເຊັນ, ໃບຕາດິນ, ຮູບຫຼັກຊັບ) — ບໍ່ຢູ່ໃຕ້ /image */
exports.CREDIT_DOC_DIR = path_1.default.join(__dirname, "..", "..", "private", "credit-docs");
exports.creditDocUpload = documentsIn(exports.CREDIT_DOC_DIR, DOCUMENT_TYPES, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel");
/** ເອກະສານຄັດຕິດຂອງວຽກ (ບໍ່ຢູ່ໃຕ້ /image) — ຄືກັບເອກະສານພະນັກງານ + PowerPoint */
exports.TASK_FILE_DIR = path_1.default.join(__dirname, "..", "..", "private", "task-files");
exports.taskFileUpload = documentsIn(exports.TASK_FILE_DIR, /\.(jpe?g|png|webp|pdf|docx?|xlsx?|pptx?)$/i, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel, PowerPoint");
/** ເອກະສານຂອງການປະຊຸມ (ບໍ່ຢູ່ໃຕ້ /image) — ຊະນິດດຽວກັບເອກະສານຂອງວຽກ */
exports.MEETING_FILE_DIR = path_1.default.join(__dirname, "..", "..", "private", "meeting-files");
exports.meetingFileUpload = documentsIn(exports.MEETING_FILE_DIR, /\.(jpe?g|png|webp|pdf|docx?|xlsx?|pptx?)$/i, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel, PowerPoint");
/** ໃບລາຂອງຄຳຂໍລາພັກ (ສະແກນ / ຖ່າຍຮູບ / PDF) — ນອກ uploads ຄືເອກະສານ; field "files" ສູງສຸດ 5 ໄຟລ໌.
 *  multer ຂ້າມ request ທີ່ບໍ່ແມ່ນ multipart (app ລຸ້ນເກົ່າສົ່ງ JSON ໄດ້ຄືເກົ່າ) */
exports.LEAVE_FILE_DIR = path_1.default.join(__dirname, "..", "..", "private", "leave-files");
exports.leaveFileUpload = documentsIn(exports.LEAVE_FILE_DIR, /\.(jpe?g|png|webp|pdf)$/i, "ໃບລາຕ້ອງເປັນຮູບ (JPG, PNG, WEBP) ຫຼື PDF");
/** ເອກະສານຂອງໃບສະເໜີງົບ (ໃບສະເໜີລາຄາ, ໃບບິນ) — ນອກ uploads; field "files" ໃບລະບໍ່ເກີນ 10 ໄຟລ໌ */
exports.MAX_BUDGET_FILES = 10;
exports.BUDGET_FILE_DIR = path_1.default.join(__dirname, "..", "..", "private", "budget-files");
exports.budgetFileUpload = documentsIn(exports.BUDGET_FILE_DIR, DOCUMENT_TYPES, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel", exports.MAX_BUDGET_FILES);
/** ໄຟລ໌ໃນແຊັດ (ຮູບ, ຂໍ້ຄວາມສຽງ, ເອກະສານ) — 1 ໄຟລ໌ field "file", ນອກ uploads: ເປີດໄດ້ສະເພາະຄົນໃນຫ້ອງລົມ.
 *  ບໍ່ຮັບໄຟລ໌ທີ່ browser / ມືຖືແລ່ນໄດ້ (html, svg, apk, exe…) */
exports.CHAT_FILE_DIR = path_1.default.join(__dirname, "..", "..", "private", "chat-files");
exports.CHAT_IMAGE = /\.(jpe?g|png|webp|gif)$/i;
exports.CHAT_VOICE = /\.(m4a|aac|mp3|wav|ogg)$/i;
const CHAT_FILE = /\.(jpe?g|png|webp|gif|heic|pdf|docx?|xlsx?|pptx?|csv|txt|zip|m4a|aac|mp3|wav|ogg|mp4|mov)$/i;
exports.chatFileUpload = (0, exports.asJson)((0, multer_1.default)({
    storage: (0, exports.storageIn)(exports.CHAT_FILE_DIR),
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => CHAT_FILE.test(file.originalname) ? cb(null, true) : cb(new Error("ສົ່ງໄດ້ສະເພາະຮູບ, ວິດີໂອ, ສຽງ, PDF, Word, Excel, PowerPoint, TXT ແລະ ZIP")),
}).single("file"), "ໄຟລ໌ໃຫຍ່ເກີນ 20MB");
/** ເອກະສານບໍລິສັດ (ໃບທະບຽນ, ໃບອະນຸຍາດ…) — 1 ໄຟລ໌ field "file" (ຮູບ / PDF), ນອກ uploads ດາວໂຫຼດຜ່ານ API */
exports.COMPANY_DOC_DIR = path_1.default.join(__dirname, "..", "..", "private", "company-documents");
exports.companyDocUpload = (0, exports.asJson)((0, multer_1.default)({
    storage: (0, exports.storageIn)(exports.COMPANY_DOC_DIR),
    limits: { fileSize: exports.MAX_FILE },
    fileFilter: (_req, file, cb) => /\.(jpe?g|png|webp|pdf)$/i.test(file.originalname) ? cb(null, true) : cb(new Error("ໄຟລ໌ຕ້ອງເປັນຮູບ (JPG, PNG, WEBP) ຫຼື PDF")),
}).single("file"));
/** ລຶບໄຟລ໌ໂດຍບໍ່ສົນວ່າມີຢູ່ຫຼືບໍ່ (ໃຊ້ຕອນ rollback / ລຶບຂໍ້ມູນ) */
const removeQuietly = (filePath) => {
    fs_1.default.promises.unlink(filePath).catch(() => undefined);
};
exports.removeQuietly = removeQuietly;
/** multer ເກັບຊື່ໄຟລ໌ເປັນ latin1 — ແປງຄືນເປັນ UTF-8 ໃຫ້ຊື່ພາສາລາວຖືກຕ້ອງ */
const originalNameOf = (file) => Buffer.from(file.originalname, "latin1").toString("utf8");
exports.originalNameOf = originalNameOf;
