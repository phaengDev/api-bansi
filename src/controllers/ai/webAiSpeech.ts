import { Request, Response } from "express";
import { sendError } from "../bansi/bansiHelpers";
import { AppLang, appLangOf, canListen, canSpeak, sendSpeech, speechText, transcribe } from "../hr/aiSpeech";
import { VoiceError, voiceOf } from "../hr/voiceController";
import { todayLao } from "../hr/workCalendar";

/**
 * ສຽງຂອງຜູ້ຊ່ວຍ AI ໃນເວັບ (ສັ່ງດ້ວຍສຽງ / ໂທລົມກັນ) — ຜູ້ໃຊ້ລະບົບທຸກບັນຊີ, ບໍ່ຕ້ອງຜູກພະນັກງານ (ຕ່າງຈາກ /app/ai/…).
 * ສຽງບໍ່ຖືກເກັບໄວ້. ໜ້າເວັບໃຊ້ສຽງຂອງ browser ກ່ອນ ຖ້າມັນຮອງຮັບພາສານັ້ນ — ມາບ່ອນນີ້ສະເພາະຕອນ browser ເຮັດບໍ່ໄດ້ (ເຊັ່ນ ອ່ານພາສາລາວໃນ Chrome)
 */

/** ຕໍ່ຄົນຕໍ່ມື້ — ກັນຄ່າໃຊ້ຈ່າຍບານປາຍ. ນັບໃນໜ່ວຍຄວາມຈຳ (restart = ເລີ່ມໃໝ່) */
const DAILY_CHARS = Number(process.env.AI_DAILY_SPEECH_CHARS) || 20000;
const DAILY_LISTENS = Number(process.env.AI_DAILY_LISTENS) || 200;

let day = "";
const used = new Map<string, { chars: number; listens: number }>();
const usageOf = (user: string) => {
  const today = todayLao();
  if (day !== today) {
    day = today;
    used.clear();
  }
  let row = used.get(user);
  if (!row) used.set(user, (row = { chars: 0, listens: 0 }));
  return row;
};

/** ພາສາຂອງໜ້າເວັບ (la / en / cn) → ພາສາຂອງສຽງ */
const langOf = (raw: unknown): AppLang => appLangOf(raw === "cn" ? "zh" : raw);

export const voiceStatus = () => ({ listen: canListen(), speak: canSpeak() });

const failed = (res: Response, error: unknown, where: string) => {
  if (error instanceof VoiceError) {
    res.status(error.code).json({ message: error.message });
    return;
  }
  sendError(res, error, where);
};

/** POST /ai/speak { text, lang? } → ສຽງເປັນສາຍ (PCM 16-bit 24 kHz mono) — ໜ້າເວັບຫຼິ້ນໄປພ້ອມຮັບ */
export const webAiSpeak = async (req: Request, res: Response) => {
  try {
    if (!canSpeak()) throw new VoiceError(503, "ການອ່ານເປັນສຽງຍັງບໍ່ໄດ້ເປີດໃຊ້");
    const lang = langOf(req.body?.lang);
    const text = speechText(String(req.body?.text ?? ""), lang);
    if (!text) throw new VoiceError(400, "ບໍ່ມີຂໍ້ຄວາມໃຫ້ອ່ານ");
    const usage = usageOf(String(req.user?.sub));
    if (usage.chars + text.length > DAILY_CHARS) throw new VoiceError(429, "ມື້ນີ້ຟັງສຽງຄົບແລ້ວ — ອ່ານເປັນຕົວໜັງສືໄດ້ຢູ່");
    await sendSpeech(res, text, lang, voiceOf(2), () => {
      usage.chars += text.length;
    });
  } catch (error) {
    failed(res, error, "Error in web AI speak");
  }
};

/** POST /ai/transcribe (multipart: audio, lang?) → { text } */
export const webAiTranscribe = async (req: Request, res: Response) => {
  try {
    if (!canListen()) throw new VoiceError(503, "ການຖາມດ້ວຍສຽງຍັງບໍ່ໄດ້ເປີດໃຊ້ — ພິມແທນໄດ້");
    const audio = req.file?.buffer;
    if (!audio?.length) throw new VoiceError(400, "ບໍ່ໄດ້ຍິນສຽງ — ລອງໃໝ່");
    const usage = usageOf(String(req.user?.sub));
    if (usage.listens >= DAILY_LISTENS) throw new VoiceError(429, "ມື້ນີ້ໃຊ້ສຽງຄົບແລ້ວ — ພິມແທນໄດ້");
    usage.listens += 1;
    const text = await transcribe(audio, req.file?.mimetype, langOf(req.body?.lang));
    res.status(200).json({ text: text.slice(0, 4000) });
  } catch (error) {
    failed(res, error, "Error in web AI transcribe");
  }
};
