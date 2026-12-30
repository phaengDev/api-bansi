import path from "path";
import fs from "fs";
import multer from "multer";
import { Request, Response, NextFunction, RequestHandler } from "express";
import { url } from "../../utils";
import Province from "../../models/province";
import District from "../../models/district";
import { PARTNER_FOLDER } from "../../models/partner";

/** ຮູບພະນັກງານ — uploads/employee (ເປີດຜ່ານ /image ຄືໂລໂກ້ທະນາຄານ) */
export const PROFILE_FOLDER = "employee";
/** ໂລໂກ້ບໍລິສັດ — uploads/company */
export const COMPANY_FOLDER = "company";

/** ເອກະສານຄັດຕິດຂອງພະນັກງານ — ນອກ uploads (ບໍ່ມີ URL ສາທາລະນະ), ດາວໂຫຼດຜ່ານ API ທີ່ login ແລ້ວເທົ່ານັ້ນ */
export const DOCUMENT_DIR = path.join(__dirname, "..", "..", "private", "employee-docs");

/** ລະຫັດຜ່ານ app ພະນັກງານ ຕອນສ້າງພະນັກງານ / HR ຕັ້ງຄືນ — ເຂົ້າ app ຄັ້ງທຳອິດແລ້ວຄວນປ່ຽນ (must_change_password) */
export const DEFAULT_APP_PASSWORD = "123";
/** ເບີໂທພະນັກງານ = ຊື່ເຂົ້າ app ແລະ ເບີຮັບ OTP — ບັງຄັບ 20 + 8 ຕົວເລກ (ເຊັ່ນ 2052160011) */
export const APP_PHONE = /^20\d{8}$/;
/** ເອົາສະເພາະຕົວເລກ (ຕັດຍະຫວ່າງ, ຂີດ) */
export const phoneDigits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

/** ເມືອງ + ແຂວງຂອງເມືອງ — ບໍລິສັດ ແລະ ພະນັກງານເກັບແຕ່ district_id (ແຂວງມາກັບເມືອງ) */
export const districtInclude = {
  model: District,
  as: "district",
  attributes: ["_uuid", "district_name", "district_name_en", "district_name_cn", "province_id"],
  include: [{ model: Province, as: "province", attributes: ["_uuid", "province_name", "province_name_en", "province_name_cn"] }],
};

export const profileUrl = (file: string | null | undefined) => (file ? `${url()}/${PROFILE_FOLDER}/${file}` : null);
export const companyLogoUrl = (file: string | null | undefined) => (file ? `${url()}/${COMPANY_FOLDER}/${file}` : null);

export const MAX_FILE = 5 * 1024 * 1024;
const DOCUMENT_TYPES = /\.(jpe?g|png|webp|pdf|docx?|xlsx?)$/i;
const IMAGE_TYPES = /\.(jpe?g|png|webp)$/i;

const uniqueName = (original: string) =>
  `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(original).toLowerCase()}`;

export const storageIn = (dir: string) => {
  fs.mkdirSync(dir, { recursive: true });
  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, dir),
    filename: (_req, file, cb) => cb(null, uniqueName(file.originalname)),
  });
};

/** multer ທີ່ error ເປັນ JSON 400 (ໄຟລ໌ໃຫຍ່ເກີນ / ປະເພດບໍ່ອະນຸຍາດ) ແທນໜ້າ HTML 500 ຂອງ Express */
export const asJson = (handler: RequestHandler, tooLargeMessage = "ໄຟລ໌ໃຫຍ່ເກີນ 5MB"): RequestHandler => (req: Request, res: Response, next: NextFunction) =>
  handler(req, res, (error?: unknown) => {
    if (!error) return next();
    const tooLarge = (error as any)?.code === "LIMIT_FILE_SIZE";
    res.status(400).json({ message: tooLarge ? tooLargeMessage : (error as Error).message || "ອັບໂຫຼດໄຟລ໌ບໍ່ສຳເລັດ" });
  });

/** ຮູບ 1 ໄຟລ໌ (JPG, PNG, WEBP) ລົງ uploads/<folder> */
const imageUpload = (folder: string, field: string) => asJson(
  multer({
    storage: storageIn(path.join(__dirname, "..", "..", "uploads", folder)),
    limits: { fileSize: MAX_FILE },
    fileFilter: (_req, file, cb) =>
      IMAGE_TYPES.test(file.originalname) ? cb(null, true) : cb(new Error("ຮູບຕ້ອງເປັນ JPG, PNG ຫຼື WEBP")),
  }).single(field)
);

/** ຮູບພະນັກງານ field "profile" */
export const profileUpload = imageUpload(PROFILE_FOLDER, "profile");
/** ໂລໂກ້ບໍລິສັດ field "logo" */
export const companyLogoUpload = imageUpload(COMPANY_FOLDER, "logo");
/** ໂລໂກ້ຄູ່ຄ້າ (ລູກຄ້າ / ຜູ້ສະໜອງ) field "logo" */
export const partnerLogoUpload = imageUpload(PARTNER_FOLDER, "logo");
/** ຮູບເສື້ອເຄື່ອງແບບ field "photo" */
export const uniformPhotoUpload = imageUpload(COMPANY_FOLDER, "photo");

/** ຮູບໃບບິນຂອງລາຍຮັບ-ລາຍຈ່າຍສ່ວນຕົວ — ນອກ uploads ຄືເອກະສານ (ບໍ່ມີ URL ສາທາລະນະ), ເປີດຜ່ານ API ຂອງເຈົ້າຂອງເທົ່ານັ້ນ */
export const RECEIPT_DIR = path.join(__dirname, "..", "..", "private", "money-receipts");

/** ຮູບໃບບິນ 1 ໄຟລ໌ field "photo" (JPG, PNG, WEBP) — ຟີວອື່ນຂອງ multipart ມາໃນ req.body */
export const receiptUpload = asJson(
  multer({
    storage: storageIn(RECEIPT_DIR),
    limits: { fileSize: MAX_FILE },
    fileFilter: (_req, file, cb) =>
      IMAGE_TYPES.test(file.originalname) ? cb(null, true) : cb(new Error("ຮູບຕ້ອງເປັນ JPG, PNG ຫຼື WEBP")),
  }).single("photo")
);

/** ເອກະສານຫຼາຍໄຟລ໌ຕໍ່ເທື່ອ field "files" (ປົກກະຕິບໍ່ເກີນ 5) */
const documentsIn = (dir: string, types: RegExp, typesMessage: string, max = 5) => asJson(
  multer({
    storage: storageIn(dir),
    limits: { fileSize: MAX_FILE, files: max },
    fileFilter: (_req, file, cb) => (types.test(file.originalname) ? cb(null, true) : cb(new Error(typesMessage))),
  }).array("files", max)
);

export const documentUpload = documentsIn(DOCUMENT_DIR, DOCUMENT_TYPES, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel");

/** ເອກະສານຂອງລະບົບສິນເຊື່ອ (ບັດ, ສຳມະໂນຄົວ, ສັນຍາທີ່ເຊັນ, ໃບຕາດິນ, ຮູບຫຼັກຊັບ) — ບໍ່ຢູ່ໃຕ້ /image */
export const CREDIT_DOC_DIR = path.join(__dirname, "..", "..", "private", "credit-docs");
export const creditDocUpload = documentsIn(CREDIT_DOC_DIR, DOCUMENT_TYPES, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel");

/** ເອກະສານຄັດຕິດຂອງວຽກ (ບໍ່ຢູ່ໃຕ້ /image) — ຄືກັບເອກະສານພະນັກງານ + PowerPoint */
export const TASK_FILE_DIR = path.join(__dirname, "..", "..", "private", "task-files");
export const taskFileUpload = documentsIn(TASK_FILE_DIR, /\.(jpe?g|png|webp|pdf|docx?|xlsx?|pptx?)$/i, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel, PowerPoint");

/** ເອກະສານຂອງການປະຊຸມ (ບໍ່ຢູ່ໃຕ້ /image) — ຊະນິດດຽວກັບເອກະສານຂອງວຽກ */
export const MEETING_FILE_DIR = path.join(__dirname, "..", "..", "private", "meeting-files");
export const meetingFileUpload = documentsIn(MEETING_FILE_DIR, /\.(jpe?g|png|webp|pdf|docx?|xlsx?|pptx?)$/i, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel, PowerPoint");

/** ໃບລາຂອງຄຳຂໍລາພັກ (ສະແກນ / ຖ່າຍຮູບ / PDF) — ນອກ uploads ຄືເອກະສານ; field "files" ສູງສຸດ 5 ໄຟລ໌.
 *  multer ຂ້າມ request ທີ່ບໍ່ແມ່ນ multipart (app ລຸ້ນເກົ່າສົ່ງ JSON ໄດ້ຄືເກົ່າ) */
export const LEAVE_FILE_DIR = path.join(__dirname, "..", "..", "private", "leave-files");
export const leaveFileUpload = documentsIn(LEAVE_FILE_DIR, /\.(jpe?g|png|webp|pdf)$/i, "ໃບລາຕ້ອງເປັນຮູບ (JPG, PNG, WEBP) ຫຼື PDF");

/** ເອກະສານຂອງໃບສະເໜີງົບ (ໃບສະເໜີລາຄາ, ໃບບິນ) — ນອກ uploads; field "files" ໃບລະບໍ່ເກີນ 10 ໄຟລ໌ */
export const MAX_BUDGET_FILES = 10;
export const BUDGET_FILE_DIR = path.join(__dirname, "..", "..", "private", "budget-files");
export const budgetFileUpload = documentsIn(BUDGET_FILE_DIR, DOCUMENT_TYPES, "ອະນຸຍາດສະເພາະຮູບ, PDF, Word, Excel", MAX_BUDGET_FILES);

/** ໄຟລ໌ໃນແຊັດ (ຮູບ, ຂໍ້ຄວາມສຽງ, ເອກະສານ) — 1 ໄຟລ໌ field "file", ນອກ uploads: ເປີດໄດ້ສະເພາະຄົນໃນຫ້ອງລົມ.
 *  ບໍ່ຮັບໄຟລ໌ທີ່ browser / ມືຖືແລ່ນໄດ້ (html, svg, apk, exe…) */
export const CHAT_FILE_DIR = path.join(__dirname, "..", "..", "private", "chat-files");
export const CHAT_IMAGE = /\.(jpe?g|png|webp|gif)$/i;
export const CHAT_VOICE = /\.(m4a|aac|mp3|wav|ogg)$/i;
const CHAT_FILE = /\.(jpe?g|png|webp|gif|heic|pdf|docx?|xlsx?|pptx?|csv|txt|zip|m4a|aac|mp3|wav|ogg|mp4|mov)$/i;
export const chatFileUpload = asJson(
  multer({
    storage: storageIn(CHAT_FILE_DIR),
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) =>
      CHAT_FILE.test(file.originalname) ? cb(null, true) : cb(new Error("ສົ່ງໄດ້ສະເພາະຮູບ, ວິດີໂອ, ສຽງ, PDF, Word, Excel, PowerPoint, TXT ແລະ ZIP")),
  }).single("file"),
  "ໄຟລ໌ໃຫຍ່ເກີນ 20MB"
);

/** ເອກະສານບໍລິສັດ (ໃບທະບຽນ, ໃບອະນຸຍາດ…) — 1 ໄຟລ໌ field "file" (ຮູບ / PDF), ນອກ uploads ດາວໂຫຼດຜ່ານ API */
export const COMPANY_DOC_DIR = path.join(__dirname, "..", "..", "private", "company-documents");
export const companyDocUpload = asJson(
  multer({
    storage: storageIn(COMPANY_DOC_DIR),
    limits: { fileSize: MAX_FILE },
    fileFilter: (_req, file, cb) =>
      /\.(jpe?g|png|webp|pdf)$/i.test(file.originalname) ? cb(null, true) : cb(new Error("ໄຟລ໌ຕ້ອງເປັນຮູບ (JPG, PNG, WEBP) ຫຼື PDF")),
  }).single("file")
);

/** ລຶບໄຟລ໌ໂດຍບໍ່ສົນວ່າມີຢູ່ຫຼືບໍ່ (ໃຊ້ຕອນ rollback / ລຶບຂໍ້ມູນ) */
export const removeQuietly = (filePath: string) => {
  fs.promises.unlink(filePath).catch(() => undefined);
};

/** multer ເກັບຊື່ໄຟລ໌ເປັນ latin1 — ແປງຄືນເປັນ UTF-8 ໃຫ້ຊື່ພາສາລາວຖືກຕ້ອງ */
export const originalNameOf = (file: Express.Multer.File) => Buffer.from(file.originalname, "latin1").toString("utf8");
