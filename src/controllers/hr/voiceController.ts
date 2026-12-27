import { Request, Response } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { sendError } from "../bansi/bansiHelpers";
import { selfEmployee } from "./attendanceController";

/**
 * ສຽງເວົ້າພາສາລາວຂອງການເຂົ້າ-ອອກວຽກ (app) — Gemini TTS ສ້າງສຽງຕາມນາທີຈິງ ແລະ ເພດຂອງພະນັກງານ:
 * - GET /app/voice/attendance?kind=late|early&minutes= — "ທ່ານເຂົ້າວຽກຊ້າ … ນາທີ" / "ທ່ານອອກວຽກກ່ອນເວລາ … ຊົ່ວໂມງ … ນາທີ" (audio/wav)
 * ຍິງ (gender 2) = GEMINI_VOICE_FEMALE (Kore), ອື່ນໆ = GEMINI_VOICE_MALE (Charon) — ຄືກັບແອັບ (ໜ້າໂປຣໄຟລ໌).
 * ປະໂຫຍກທີ່ສ້າງແລ້ວເກັບໄວ້ private/voice-cache (ໃຊ້ຊ້ຳ ບໍ່ເອີ້ນ Gemini ອີກ — ໄວ ແລະ ບໍ່ເປືອງໂຄຕ້າ).
 * ບໍ່ຕັ້ງ GEMINI_API_KEY = ປິດ (503)
 */

const CACHE_DIR = path.join(__dirname, "..", "..", "private", "voice-cache");
const API = "https://generativelanguage.googleapis.com/v1beta/interactions";
/** ນາທີສູງສຸດທີ່ອ່ານ (12 ຊົ່ວໂມງ) */
const MAX_MINUTES = 12 * 60;
/** Gemini ສົ່ງ PCM ດິບ (ບໍ່ມີຫົວ WAV) = 24 kHz, 16-bit, mono */
const PCM_RATE = 24000;

const LEADS = { late: "ທ່ານເຂົ້າວຽກຊ້າ", early: "ທ່ານອອກວຽກກ່ອນເວລາ" } as const;
type Kind = keyof typeof LEADS;

const UNITS = ["", "ໜຶ່ງ", "ສອງ", "ສາມ", "ສີ່", "ຫ້າ", "ຫົກ", "ເຈັດ", "ແປດ", "ເກົ້າ"];

/** 1–99 ເປັນຄຳລາວ: 21 = ຊາວເອັດ, 35 = ສາມສິບຫ້າ (ອ່ານເປັນທຳມະຊາດກວ່າຕົວເລກ) */
const laoNumber = (n: number): string => {
  if (n < 10) return UNITS[n];
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  const head = tens === 1 ? "ສິບ" : tens === 2 ? "ຊາວ" : `${UNITS[tens]}ສິບ`;
  return head + (unit === 0 ? "" : unit === 1 ? "ເອັດ" : UNITS[unit]);
};

/** 85 → "ໜຶ່ງ ຊົ່ວໂມງ ຊາວຫ້າ ນາທີ" (ບໍ່ອ່ານສ່ວນທີ່ເປັນ 0) */
export const durationText = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${laoNumber(hours)} ຊົ່ວໂມງ` : "", rest ? `${laoNumber(rest)} ນາທີ` : ""].filter(Boolean).join(" ");
};

export const voiceOf = (gender: unknown) =>
  Number(gender) === 2 ? process.env.GEMINI_VOICE_FEMALE || "Kore" : process.env.GEMINI_VOICE_MALE || "Charon";

/** ຫົວ WAV ໃຫ້ PCM ດິບ */
const wavOf = (pcm: Buffer) => {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(PCM_RATE, 24);
  header.writeUInt32LE(PCM_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
};

/** error ຂອງ Gemini → ລະຫັດ + ຂໍ້ຄວາມທີ່ສະແດງໃນແອັບ */
export class VoiceError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

/**
 * ລຸ້ນສ້າງສຽງ — ລອງຕາມລຳດັບ: ໂຄຕ້າຕໍ່ນາທີນັບແຍກແຕ່ລະລຸ້ນ (ກະແຈຟຣີ = 3 ເທື່ອ / ນາທີ) ຈຶ່ງເຕັມ / ຄົນໃຊ້ຫຼາຍ = ໃຊ້ລຸ້ນຕໍ່ໄປ (ສຽງຊື່ດຽວກັນ)
 */
const TTS_MODELS = [
  process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts",
  ...(process.env.GEMINI_TTS_FALLBACKS ?? "gemini-3.8-flash-lite-tts,gemini-3.1-flash-tts-preview").split(","),
].map((model) => model.trim()).filter((model, at, all) => model && all.indexOf(model) === at);
const TRY_NEXT = [404, 429, 500, 503];

/** ຂໍສຽງຈາກ Gemini; stream = ສົ່ງມາເປັນທ່ອນ (SSE) — ສຽງເລີ່ມອອກກ່ອນສ້າງຈົບ */
const requestSpeech = async (text: string, voice: string, key: string, stream: boolean, signal: AbortSignal): Promise<globalThis.Response> => {
  for (const model of TTS_MODELS.slice(0, -1)) {
    const answer = await askSpeech(model, text, voice, key, stream, signal);
    if (!TRY_NEXT.includes(answer.status)) return checked(answer);
    await answer.body?.cancel();
  }
  return checked(await askSpeech(TTS_MODELS[TTS_MODELS.length - 1], text, voice, key, stream, signal));
};

const askSpeech = async (model: string, text: string, voice: string, key: string, stream: boolean, signal: AbortSignal): Promise<globalThis.Response> => {
  try {
    return await fetch(API, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        input: [{ type: "user_input", content: [{ type: "text", text }] }],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice }] },
        ...(stream ? { stream: true } : {}),
      }),
      signal,
    });
  } catch {
    throw new VoiceError(504, "ສ້າງສຽງບໍ່ທັນ — ລອງໃໝ່");
  }
};

const checked = async (answer: globalThis.Response) => {
  if (answer.status === 429) throw new VoiceError(429, "ໃຊ້ສຽງເວົ້າເຕັມໂຄຕ້າແລ້ວ — ລອງໃໝ່ພາຍຫຼັງ");
  if (answer.status === 400 || answer.status === 401 || answer.status === 403) {
    console.error("❌ Gemini TTS:", answer.status, (await answer.text()).slice(0, 300));
    throw new VoiceError(503, "ກະແຈສຽງເວົ້າໃຊ້ບໍ່ໄດ້ — ຕິດຕໍ່ HR");
  }
  if (!answer.ok) throw new VoiceError(502, "ສ້າງສຽງບໍ່ສຳເລັດ — ລອງໃໝ່");
  return answer;
};

export const synthesize = async (text: string, voice: string, key: string): Promise<Buffer> => {
  const answer = await requestSpeech(text, voice, key, false, AbortSignal.timeout(30 * 1000));
  const data: any = await answer.json();
  const audio = (data?.steps ?? [])
    .filter((s: any) => s?.type === "model_output")
    .flatMap((s: any) => s?.content ?? [])
    .filter((c: any) => c?.type === "audio" && c?.data)
    .pop();
  if (!audio) throw new VoiceError(502, "ສ້າງສຽງບໍ່ສຳເລັດ — ລອງໃໝ່");
  const bytes = Buffer.from(audio.data, "base64");
  return bytes.subarray(0, 4).toString() === "RIFF" ? bytes : wavOf(bytes);
};

/** ຄືກັບ synthesize ແຕ່ສົ່ງສຽງອອກເປັນທ່ອນ ທັນທີທີ່ໄດ້ (PCM 16-bit, 24 kHz, ຊ່ອງດຽວ — ບໍ່ມີຫົວ WAV) */
export async function* synthesizeStream(text: string, voice: string, key: string, signal: AbortSignal): AsyncGenerator<Buffer> {
  const answer = await requestSpeech(text, voice, key, true, signal);
  const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? "";
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = done ? "" : events.pop() ?? "";
    for (const event of events) {
      const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5)).join("").trim();
      if (!data || data === "[DONE]") continue;
      const delta = JSON.parse(data)?.delta;
      if (delta?.type === "audio" && delta.data) yield Buffer.from(delta.data, "base64");
    }
    if (done) return;
  }
}

/** ຄຳຂໍທີ່ກຳລັງສ້າງປະໂຫຍກດຽວກັນ — ລໍຖ້າອັນດຽວກັນ ບໍ່ເອີ້ນ Gemini ຊ້ຳ */
const pending = new Map<string, Promise<Buffer>>();

/** ສຽງຂອງປະໂຫຍກ — ມີໃນ cache = ອ່ານໄຟລ໌, ບໍ່ມີ = ສ້າງແລ້ວບັນທຶກ */
const speechOf = (text: string, voice: string, key: string) => {
  const model = TTS_MODELS[0];
  const name = `${voice}-${crypto.createHash("sha1").update(`${model}|${text}`).digest("hex").slice(0, 20)}.wav`;
  const file = path.join(CACHE_DIR, name);
  const running = pending.get(name);
  if (running) return running;
  const job = (async () => {
    try {
      return await fs.promises.readFile(file);
    } catch {
      const wav = await synthesize(text, voice, key);
      await fs.promises.mkdir(CACHE_DIR, { recursive: true });
      // ຂຽນໄຟລ໌ຊົ່ວຄາວກ່ອນ ແລ້ວປ່ຽນຊື່ — ບໍ່ມີໄຟລ໌ຂຽນບໍ່ຄົບຄ້າງໄວ້
      const temp = `${file}.${process.pid}.tmp`;
      await fs.promises.writeFile(temp, wav);
      await fs.promises.rename(temp, file);
      return wav;
    }
  })().finally(() => pending.delete(name));
  pending.set(name, job);
  return job;
};

/** GET /app/voice/attendance?kind=late|early&minutes= */
export const getAttendanceVoice = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) {
      res.status(503).json({ message: "ສຽງເວົ້າຍັງບໍ່ໄດ້ເປີດໃຊ້ — ຕິດຕໍ່ HR" });
      return;
    }
    const kind = String(req.query.kind ?? "") as Kind;
    const minutes = Number(req.query.minutes);
    if (!(kind in LEADS) || !Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) {
      res.status(400).json({ message: "ຂໍ້ມູນສຽງບໍ່ຖືກຕ້ອງ" });
      return;
    }
    const wav = await speechOf(`${LEADS[kind]} ${durationText(minutes)}`, voiceOf(self.employee.gender), key);
    res.setHeader("Cache-Control", "private, max-age=604800");
    res.type("audio/wav").send(wav);
  } catch (error) {
    if (error instanceof VoiceError) {
      res.status(error.code).json({ message: error.message });
      return;
    }
    sendError(res, error, "Error creating attendance voice");
  }
};
