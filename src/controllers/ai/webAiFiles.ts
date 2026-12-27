import Anthropic from "@anthropic-ai/sdk";
import { NextFunction, Request, Response } from "express";
import multer from "multer";

/**
 * ໄຟລ໌ທີ່ຜູ້ໃຊ້ແນບໃນຊ່ອງຖາມ AI (ຮູບໃບບິນ, PDF, ຕາຕະລາງ) — ຢູ່ໃນໜ່ວຍຄວາມຈຳເທົ່ານັ້ນ ບໍ່ບັນທຶກລົງດິສ, ສົ່ງໃຫ້ Claude ອ່ານ.
 * ໜ້າເວັບຫຍໍ້ຮູບ ແລະ ແປງ Excel / CSV ເປັນຂໍ້ຄວາມກ່ອນສົ່ງ (bansi pages/ai/aiFiles.ts).
 * multipart: payload = JSON { messages: [{ role, content, files?: [{ id, name }] }], lang, voice }, files = ໄຟລ໌ (ຊື່ໄຟລ໌ = id).
 * ບໍ່ມີໄຟລ໌ = JSON ທຳມະດາຄືເກົ່າ. ບໍ່ເຊື່ອປະເພດທີ່ browser ບອກ — ກວດຈາກເນື້ອໄຟລ໌
 */

type Block = Anthropic.Beta.BetaContentBlockParam;

export type ChatFile = {
  id: string;
  name: string;
  /** ແນບໃສ່ລາຍຮັບ / ລາຍຈ່າຍ ໄດ້ (ຮູບ / PDF ≤ 5MB — ຄືກັບ createUploadFile) */
  attachable: boolean;
  blocks: Block[];
};

const MB = 1024 * 1024;
const MAX_FILE = 10 * MB;
const MAX_FILES = 10;
/** ລວມທຸກໄຟລ໌ຂອງບົດສົນທະນາ — Claude ຮັບ request ≤ 32MB (base64 ໃຫຍ່ຂຶ້ນ 1/3) */
const MAX_TOTAL = 20 * MB;
const MAX_ATTACH = 5 * MB;
const MAX_TEXT = 150_000;
/** ຂະໜາດທີ່ AI ອ່ານຕໍ່ຄຳຖາມ (token) — ກັນຄ່າໃຊ້ຈ່າຍຂອງ PDF ຫຼາຍຮ້ອຍໜ້າ */
export const MAX_FILE_TOKENS = Number(process.env.AI_MAX_FILE_TOKENS) || 150_000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE, files: MAX_FILES, fields: 5, fieldSize: 2 * MB },
}).array("files", MAX_FILES);

/** POST /ai/chat ທີ່ມີໄຟລ໌ → req.body = payload; JSON ທຳມະດາ = ຜ່ານ */
export const webAiUpload = (req: Request, res: Response, next: NextFunction) => {
  if (!req.is("multipart/form-data")) return next();
  upload(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const message =
        error.code === "LIMIT_FILE_SIZE" ? "ໄຟລ໌ໃຫຍ່ເກີນ 10MB"
        : error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE" ? `ແນບໄດ້ບໍ່ເກີນ ${MAX_FILES} ໄຟລ໌`
        : "ອັບໂຫຼດໄຟລ໌ບໍ່ສຳເລັດ — ລອງໃໝ່";
      res.status(413).json({ message });
      return;
    }
    if (error) return next(error);
    try {
      req.body = JSON.parse(String(req.body?.payload ?? ""));
    } catch {
      res.status(400).json({ message: "ກະລຸນາພິມຄຳຖາມ" });
      return;
    }
    next();
  });
};

/** ໄຟລ໌ທີ່ AI ອ່ານບໍ່ໄດ້ → ຂໍ້ຄວາມໃຫ້ຜູ້ໃຊ້ */
export class FileError extends Error {}

type ImageType = "image/png" | "image/jpeg" | "image/webp" | "image/gif";
const imageTypeOf = (b: Buffer): ImageType | null => {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (/^GIF8[79]a/.test(b.toString("latin1", 0, 6))) return "image/gif";
  return null;
};
const isPdf = (b: Buffer) => b.toString("latin1", 0, 1024).includes("%PDF-");

const FILE_ID = /^[a-z0-9]{2,20}$/;
/** ຊື່ໄຟລ໌ຢູ່ໃນຂໍ້ຄວາມຫາ AI — ແຖວດຽວ, ບໍ່ມີວົງຢືມ */
const cleanName = (raw: unknown) => String(raw ?? "").replace(/[\u0000-\u001f"\\[\]]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "file";

const blocksOf = (id: string, name: string, data: Buffer): ChatFile => {
  const label: Block = { type: "text", text: `[File ${id} "${name}"]` };
  const small = data.length <= MAX_ATTACH;
  const image = imageTypeOf(data);
  if (image) {
    return { id, name, attachable: small && image !== "image/gif", blocks: [label, { type: "image", source: { type: "base64", media_type: image, data: data.toString("base64") } }] };
  }
  if (isPdf(data)) {
    return { id, name, attachable: small, blocks: [label, { type: "document", title: name, source: { type: "base64", media_type: "application/pdf", data: data.toString("base64") } }] };
  }
  const text = data.toString("utf8").replace(/^\uFEFF/, "");
  if (text.includes("\u0000") || text.includes("\uFFFD")) throw new FileError(`ອ່ານໄຟລ໌ "${name}" ບໍ່ໄດ້ — ໃຊ້ຮູບ, PDF, Excel (.xlsx) ຫຼື CSV`);
  if (!text.trim()) throw new FileError(`ໄຟລ໌ "${name}" ບໍ່ມີຂໍ້ມູນ`);
  const cut = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…(cut: the file is longer than this)` : text;
  return { id, name, attachable: false, blocks: [label, { type: "document", title: name, source: { type: "text", media_type: "text/plain", data: cut } }] };
};

/** ໄຟລ໌ຂອງ request ນີ້ ຕາມ id ທີ່ອ້າງໃນຂໍ້ຄວາມ (ບໍ່ມີໄຟລ໌ = Map ວ່າງ) */
export const chatFilesOf = (req: Request): Map<string, ChatFile> => {
  const uploaded = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
  const out = new Map<string, ChatFile>();
  if (!uploaded.length) return out;
  if (uploaded.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL) throw new FileError("ໄຟລ໌ໃນບົດສົນທະນານີ້ລວມກັນໃຫຍ່ເກີນ 20MB — ເລີ່ມບົດສົນທະນາໃໝ່ ຫຼື ແນບໜ້ອຍລົງ");
  const names = new Map<string, string>();
  for (const message of Array.isArray(req.body?.messages) ? req.body.messages : []) {
    for (const file of Array.isArray(message?.files) ? message.files : []) names.set(String(file?.id), cleanName(file?.name));
  }
  for (const file of uploaded) {
    const id = file.originalname;
    const name = names.get(id);
    if (!FILE_ID.test(id) || !name) continue;
    out.set(id, blocksOf(id, name, file.buffer));
  }
  return out;
};

/**
 * ບົດສົນທະນາທີ່ໜ້າເວັບ / ແອັບສົ່ງມາ → ຂໍ້ຄວາມຂອງ Claude (ໄຟລ໌ຢູ່ກ່ອນຂໍ້ຄວາມຂອງຜູ້ໃຊ້): ເລີ່ມ ແລະ ຈົບດ້ວຍ user.
 * null = ບໍ່ມີຄຳຖາມ. limits = ຈຳນວນຂໍ້ຄວາມຫຼ້າສຸດ ແລະ ຕົວອັກສອນຕໍ່ຂໍ້ຄວາມ
 */
export const chatTurnsOf = (
  raw: unknown,
  files: Map<string, ChatFile>,
  limits: { turns: number; user: number; assistant: number },
): Anthropic.Beta.BetaMessageParam[] | null => {
  if (!Array.isArray(raw) || !raw.length) return null;
  const turns = raw.slice(-limits.turns).map((m: any) => ({
    role: m?.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: String(m?.content ?? "").trim().slice(0, m?.role === "assistant" ? limits.assistant : limits.user),
    files: m?.role === "assistant" || !Array.isArray(m?.files) ? [] : m.files.flatMap((file: any) => files.get(String(file?.id)) ?? []) as ChatFile[],
  }));
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user" || turns.some((t) => !t.content && !t.files.length)) return null;
  // ສອງຂໍ້ຄວາມຕິດກັນ ບົດບາດດຽວກັນ (ຄຳຕອບເກົ່າຜິດພາດ) — ລວມເປັນອັນດຽວ
  const merged = turns.reduce<{ role: "user" | "assistant"; content: Anthropic.Beta.BetaContentBlockParam[] }[]>((out, turn) => {
    const blocks: Anthropic.Beta.BetaContentBlockParam[] = [
      ...turn.files.flatMap((file) => file.blocks),
      { type: "text", text: turn.content || "(the user attached this without writing anything)" },
    ];
    const last = out[out.length - 1];
    if (last && last.role === turn.role) last.content.push(...blocks);
    else out.push({ role: turn.role, content: blocks });
    return out;
  }, []);
  // ໄຟລ໌ໃຫຍ່ — cache ໄວ້ທີ່ຄຳຖາມສຸດທ້າຍທີ່ມີໄຟລ໌: ຖາມຕໍ່ກ່ຽວກັບໄຟລ໌ເດີມ ບໍ່ຈ່າຍຄ່າອ່ານເຕັມອີກ
  const holder = merged.filter((turn) => turn.content.some((block) => block.type !== "text")).pop();
  const lastBlock = holder?.content[holder.content.length - 1];
  if (lastBlock?.type === "text") lastBlock.cache_control = { type: "ephemeral" };
  return merged;
};
