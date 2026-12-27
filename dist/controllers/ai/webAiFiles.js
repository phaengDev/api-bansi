"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.chatTurnsOf = exports.chatFilesOf = exports.FileError = exports.webAiUpload = exports.MAX_FILE_TOKENS = void 0;
const multer_1 = __importDefault(require("multer"));
const MB = 1024 * 1024;
const MAX_FILE = 10 * MB;
const MAX_FILES = 10;
/** ລວມທຸກໄຟລ໌ຂອງບົດສົນທະນາ — Claude ຮັບ request ≤ 32MB (base64 ໃຫຍ່ຂຶ້ນ 1/3) */
const MAX_TOTAL = 20 * MB;
const MAX_ATTACH = 5 * MB;
const MAX_TEXT = 150000;
/** ຂະໜາດທີ່ AI ອ່ານຕໍ່ຄຳຖາມ (token) — ກັນຄ່າໃຊ້ຈ່າຍຂອງ PDF ຫຼາຍຮ້ອຍໜ້າ */
exports.MAX_FILE_TOKENS = Number(process.env.AI_MAX_FILE_TOKENS) || 150000;
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: MAX_FILE, files: MAX_FILES, fields: 5, fieldSize: 2 * MB },
}).array("files", MAX_FILES);
/** POST /ai/chat ທີ່ມີໄຟລ໌ → req.body = payload; JSON ທຳມະດາ = ຜ່ານ */
const webAiUpload = (req, res, next) => {
    if (!req.is("multipart/form-data"))
        return next();
    upload(req, res, (error) => {
        if (error instanceof multer_1.default.MulterError) {
            const message = error.code === "LIMIT_FILE_SIZE" ? "ໄຟລ໌ໃຫຍ່ເກີນ 10MB"
                : error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE" ? `ແນບໄດ້ບໍ່ເກີນ ${MAX_FILES} ໄຟລ໌`
                    : "ອັບໂຫຼດໄຟລ໌ບໍ່ສຳເລັດ — ລອງໃໝ່";
            res.status(413).json({ message });
            return;
        }
        if (error)
            return next(error);
        try {
            req.body = JSON.parse(String(req.body?.payload ?? ""));
        }
        catch {
            res.status(400).json({ message: "ກະລຸນາພິມຄຳຖາມ" });
            return;
        }
        next();
    });
};
exports.webAiUpload = webAiUpload;
/** ໄຟລ໌ທີ່ AI ອ່ານບໍ່ໄດ້ → ຂໍ້ຄວາມໃຫ້ຜູ້ໃຊ້ */
class FileError extends Error {
}
exports.FileError = FileError;
const imageTypeOf = (b) => {
    if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
        return "image/png";
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
        return "image/jpeg";
    if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP")
        return "image/webp";
    if (/^GIF8[79]a/.test(b.toString("latin1", 0, 6)))
        return "image/gif";
    return null;
};
const isPdf = (b) => b.toString("latin1", 0, 1024).includes("%PDF-");
const FILE_ID = /^[a-z0-9]{2,20}$/;
/** ຊື່ໄຟລ໌ຢູ່ໃນຂໍ້ຄວາມຫາ AI — ແຖວດຽວ, ບໍ່ມີວົງຢືມ */
const cleanName = (raw) => String(raw ?? "").replace(/[\u0000-\u001f"\\[\]]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "file";
const blocksOf = (id, name, data) => {
    const label = { type: "text", text: `[File ${id} "${name}"]` };
    const small = data.length <= MAX_ATTACH;
    const image = imageTypeOf(data);
    if (image) {
        return { id, name, attachable: small && image !== "image/gif", blocks: [label, { type: "image", source: { type: "base64", media_type: image, data: data.toString("base64") } }] };
    }
    if (isPdf(data)) {
        return { id, name, attachable: small, blocks: [label, { type: "document", title: name, source: { type: "base64", media_type: "application/pdf", data: data.toString("base64") } }] };
    }
    const text = data.toString("utf8").replace(/^\uFEFF/, "");
    if (text.includes("\u0000") || text.includes("\uFFFD"))
        throw new FileError(`ອ່ານໄຟລ໌ "${name}" ບໍ່ໄດ້ — ໃຊ້ຮູບ, PDF, Excel (.xlsx) ຫຼື CSV`);
    if (!text.trim())
        throw new FileError(`ໄຟລ໌ "${name}" ບໍ່ມີຂໍ້ມູນ`);
    const cut = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…(cut: the file is longer than this)` : text;
    return { id, name, attachable: false, blocks: [label, { type: "document", title: name, source: { type: "text", media_type: "text/plain", data: cut } }] };
};
/** ໄຟລ໌ຂອງ request ນີ້ ຕາມ id ທີ່ອ້າງໃນຂໍ້ຄວາມ (ບໍ່ມີໄຟລ໌ = Map ວ່າງ) */
const chatFilesOf = (req) => {
    const uploaded = (Array.isArray(req.files) ? req.files : []);
    const out = new Map();
    if (!uploaded.length)
        return out;
    if (uploaded.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL)
        throw new FileError("ໄຟລ໌ໃນບົດສົນທະນານີ້ລວມກັນໃຫຍ່ເກີນ 20MB — ເລີ່ມບົດສົນທະນາໃໝ່ ຫຼື ແນບໜ້ອຍລົງ");
    const names = new Map();
    for (const message of Array.isArray(req.body?.messages) ? req.body.messages : []) {
        for (const file of Array.isArray(message?.files) ? message.files : [])
            names.set(String(file?.id), cleanName(file?.name));
    }
    for (const file of uploaded) {
        const id = file.originalname;
        const name = names.get(id);
        if (!FILE_ID.test(id) || !name)
            continue;
        out.set(id, blocksOf(id, name, file.buffer));
    }
    return out;
};
exports.chatFilesOf = chatFilesOf;
/**
 * ບົດສົນທະນາທີ່ໜ້າເວັບ / ແອັບສົ່ງມາ → ຂໍ້ຄວາມຂອງ Claude (ໄຟລ໌ຢູ່ກ່ອນຂໍ້ຄວາມຂອງຜູ້ໃຊ້): ເລີ່ມ ແລະ ຈົບດ້ວຍ user.
 * null = ບໍ່ມີຄຳຖາມ. limits = ຈຳນວນຂໍ້ຄວາມຫຼ້າສຸດ ແລະ ຕົວອັກສອນຕໍ່ຂໍ້ຄວາມ
 */
const chatTurnsOf = (raw, files, limits) => {
    if (!Array.isArray(raw) || !raw.length)
        return null;
    const turns = raw.slice(-limits.turns).map((m) => ({
        role: m?.role === "assistant" ? "assistant" : "user",
        content: String(m?.content ?? "").trim().slice(0, m?.role === "assistant" ? limits.assistant : limits.user),
        files: m?.role === "assistant" || !Array.isArray(m?.files) ? [] : m.files.flatMap((file) => files.get(String(file?.id)) ?? []),
    }));
    while (turns.length && turns[0].role !== "user")
        turns.shift();
    if (!turns.length || turns[turns.length - 1].role !== "user" || turns.some((t) => !t.content && !t.files.length))
        return null;
    // ສອງຂໍ້ຄວາມຕິດກັນ ບົດບາດດຽວກັນ (ຄຳຕອບເກົ່າຜິດພາດ) — ລວມເປັນອັນດຽວ
    const merged = turns.reduce((out, turn) => {
        const blocks = [
            ...turn.files.flatMap((file) => file.blocks),
            { type: "text", text: turn.content || "(the user attached this without writing anything)" },
        ];
        const last = out[out.length - 1];
        if (last && last.role === turn.role)
            last.content.push(...blocks);
        else
            out.push({ role: turn.role, content: blocks });
        return out;
    }, []);
    // ໄຟລ໌ໃຫຍ່ — cache ໄວ້ທີ່ຄຳຖາມສຸດທ້າຍທີ່ມີໄຟລ໌: ຖາມຕໍ່ກ່ຽວກັບໄຟລ໌ເດີມ ບໍ່ຈ່າຍຄ່າອ່ານເຕັມອີກ
    const holder = merged.filter((turn) => turn.content.some((block) => block.type !== "text")).pop();
    const lastBlock = holder?.content[holder.content.length - 1];
    if (lastBlock?.type === "text")
        lastBlock.cache_control = { type: "ephemeral" };
    return merged;
};
exports.chatTurnsOf = chatTurnsOf;
