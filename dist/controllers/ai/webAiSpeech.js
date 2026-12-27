"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.webAiTranscribe = exports.webAiSpeak = exports.voiceStatus = void 0;
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const aiSpeech_1 = require("../hr/aiSpeech");
const voiceController_1 = require("../hr/voiceController");
const workCalendar_1 = require("../hr/workCalendar");
/**
 * ສຽງຂອງຜູ້ຊ່ວຍ AI ໃນເວັບ (ສັ່ງດ້ວຍສຽງ / ໂທລົມກັນ) — ຜູ້ໃຊ້ລະບົບທຸກບັນຊີ, ບໍ່ຕ້ອງຜູກພະນັກງານ (ຕ່າງຈາກ /app/ai/…).
 * ສຽງບໍ່ຖືກເກັບໄວ້. ໜ້າເວັບໃຊ້ສຽງຂອງ browser ກ່ອນ ຖ້າມັນຮອງຮັບພາສານັ້ນ — ມາບ່ອນນີ້ສະເພາະຕອນ browser ເຮັດບໍ່ໄດ້ (ເຊັ່ນ ອ່ານພາສາລາວໃນ Chrome)
 */
/** ຕໍ່ຄົນຕໍ່ມື້ — ກັນຄ່າໃຊ້ຈ່າຍບານປາຍ. ນັບໃນໜ່ວຍຄວາມຈຳ (restart = ເລີ່ມໃໝ່) */
const DAILY_CHARS = Number(process.env.AI_DAILY_SPEECH_CHARS) || 20000;
const DAILY_LISTENS = Number(process.env.AI_DAILY_LISTENS) || 200;
let day = "";
const used = new Map();
const usageOf = (user) => {
    const today = (0, workCalendar_1.todayLao)();
    if (day !== today) {
        day = today;
        used.clear();
    }
    let row = used.get(user);
    if (!row)
        used.set(user, (row = { chars: 0, listens: 0 }));
    return row;
};
/** ພາສາຂອງໜ້າເວັບ (la / en / cn) → ພາສາຂອງສຽງ */
const langOf = (raw) => (0, aiSpeech_1.appLangOf)(raw === "cn" ? "zh" : raw);
const voiceStatus = () => ({ listen: (0, aiSpeech_1.canListen)(), speak: (0, aiSpeech_1.canSpeak)() });
exports.voiceStatus = voiceStatus;
const failed = (res, error, where) => {
    if (error instanceof voiceController_1.VoiceError) {
        res.status(error.code).json({ message: error.message });
        return;
    }
    (0, bansiHelpers_1.sendError)(res, error, where);
};
/** ລໍສຽງທ່ອນທຳອິດ + ສົ່ງຈົນຈົບ */
const SPEAK_MS = 45 * 1000;
/** POST /ai/speak { text, lang? } → ສຽງເປັນສາຍ (PCM 16-bit 24 kHz mono) — ໜ້າເວັບຫຼິ້ນໄປພ້ອມຮັບ */
const webAiSpeak = async (req, res) => {
    try {
        if (!(0, aiSpeech_1.canSpeak)())
            throw new voiceController_1.VoiceError(503, "ການອ່ານເປັນສຽງຍັງບໍ່ໄດ້ເປີດໃຊ້");
        const lang = langOf(req.body?.lang);
        const text = (0, aiSpeech_1.speechText)(String(req.body?.text ?? ""), lang);
        if (!text)
            throw new voiceController_1.VoiceError(400, "ບໍ່ມີຂໍ້ຄວາມໃຫ້ອ່ານ");
        const usage = usageOf(String(req.user?.sub));
        if (usage.chars + text.length > DAILY_CHARS)
            throw new voiceController_1.VoiceError(429, "ມື້ນີ້ຟັງສຽງຄົບແລ້ວ — ອ່ານເປັນຕົວໜັງສືໄດ້ຢູ່");
        // ຜູ້ໃຊ້ຂັດ / ວາງສາຍ = ຢຸດສ້າງສຽງ
        const hangUp = new AbortController();
        res.on("close", () => {
            if (!res.writableFinished)
                hangUp.abort();
        });
        for await (const sound of (0, aiSpeech_1.speakStream)(text, lang, (0, voiceController_1.voiceOf)(2), AbortSignal.any([hangUp.signal, AbortSignal.timeout(SPEAK_MS)]))) {
            if (!res.headersSent) {
                usage.chars += text.length;
                res.status(200).setHeader("Content-Type", "audio/L16; rate=24000; channels=1");
                res.setHeader("Cache-Control", "no-store, no-transform");
                res.setHeader("X-Accel-Buffering", "no");
            }
            if (!res.destroyed)
                res.write(sound);
        }
        if (!res.headersSent)
            throw new voiceController_1.VoiceError(502, "ສ້າງສຽງບໍ່ສຳເລັດ — ລອງໃໝ່");
        res.end();
    }
    catch (error) {
        // ເລີ່ມສົ່ງແລ້ວຂາດ = ຈົບຢູ່ທ່ອນທີ່ໄດ້; ຜູ້ໃຊ້ວາງສາຍ = ບໍ່ມີໃຜລໍຄຳຕອບ
        if (res.headersSent || res.destroyed) {
            res.end();
            return;
        }
        failed(res, error, "Error in web AI speak");
    }
};
exports.webAiSpeak = webAiSpeak;
/** POST /ai/transcribe (multipart: audio, lang?) → { text } */
const webAiTranscribe = async (req, res) => {
    try {
        if (!(0, aiSpeech_1.canListen)())
            throw new voiceController_1.VoiceError(503, "ການຖາມດ້ວຍສຽງຍັງບໍ່ໄດ້ເປີດໃຊ້ — ພິມແທນໄດ້");
        const audio = req.file?.buffer;
        if (!audio?.length)
            throw new voiceController_1.VoiceError(400, "ບໍ່ໄດ້ຍິນສຽງ — ລອງໃໝ່");
        const usage = usageOf(String(req.user?.sub));
        if (usage.listens >= DAILY_LISTENS)
            throw new voiceController_1.VoiceError(429, "ມື້ນີ້ໃຊ້ສຽງຄົບແລ້ວ — ພິມແທນໄດ້");
        usage.listens += 1;
        const text = await (0, aiSpeech_1.transcribe)(audio, req.file?.mimetype, langOf(req.body?.lang));
        res.status(200).json({ text: text.slice(0, 4000) });
    }
    catch (error) {
        failed(res, error, "Error in web AI transcribe");
    }
};
exports.webAiTranscribe = webAiTranscribe;
