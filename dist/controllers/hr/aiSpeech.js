"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.transcribe = exports.speak = exports.speechText = exports.canListen = exports.canSpeak = exports.KIP = exports.appLangOf = void 0;
exports.speakStream = speakStream;
const voiceController_1 = require("./voiceController");
const appLangOf = (raw) => (raw === "en" || raw === "zh" ? raw : "lo");
exports.appLangOf = appLangOf;
/** ເງິນກີບ ເວລາອ່ານອອກສຽງ */
exports.KIP = { lo: "ກີບ", en: "kip", zh: "基普" };
const geminiKey = () => process.env.GEMINI_API_KEY?.trim() || null;
const azure = () => {
    const key = process.env.AZURE_SPEECH_KEY;
    return key
        ? { key, region: process.env.AZURE_SPEECH_REGION || "southeastasia", voice: process.env.AZURE_SPEECH_VOICE || "lo-LA-KeomanyNeural" }
        : null;
};
/** Azure = ສຽງ lo-LA ອ່ານພາສາລາວເທົ່ານັ້ນ — ຄຳຕອບພາສາອື່ນໃຊ້ Gemini (ອ່ານໄດ້ທຸກພາສາ) ຖ້າມີກະແຈ */
const azureFor = (lang) => (lang === "lo" || !geminiKey() ? azure() : null);
const canSpeak = () => !!azure() || !!geminiKey();
exports.canSpeak = canSpeak;
const canListen = () => !!geminiKey();
exports.canListen = canListen;
// ================= ອ່ານເປັນສຽງ
/** ຕົວອັກສອນທີ່ອ່ານໄດ້ຕໍ່ເທື່ອ (Gemini ຊ້າ: ~450 ຕົວ ≈ 30 ວິ) */
const MAX_AZURE_SPEAK = 1500;
const MAX_GEMINI_SPEAK = 450;
/** ຂໍ້ຄວາມສຳລັບອ່ານ: ຕັດເຄື່ອງໝາຍລາຍການ / emoji, "₭ 1,500" → "1,500 ກີບ" (kip / 基普); ຍາວ = ຕັດທີ່ທ້າຍປະໂຫຍກ */
const speechText = (raw, lang) => {
    const max = azureFor(lang) ? MAX_AZURE_SPEAK : MAX_GEMINI_SPEAK;
    const text = raw
        .replace(/₭\s*([\d,.]+)/g, `$1 ${exports.KIP[lang]}`)
        .replace(/\p{Extended_Pictographic}/gu, "")
        .replace(/[•*#_>|]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (text.length <= max)
        return text;
    const cut = text.slice(0, max);
    const end = Math.max(cut.lastIndexOf("."), cut.lastIndexOf("!"), cut.lastIndexOf("?"), cut.lastIndexOf(":"));
    return end > max * 0.5 ? cut.slice(0, end + 1) : cut;
};
exports.speechText = speechText;
const xmlEscape = (text) => text.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);
const azureSpeech = async (tts, text, format, signal) => {
    const answer = await fetch(`https://${tts.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: "POST",
        headers: {
            "Ocp-Apim-Subscription-Key": tts.key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": format,
            "User-Agent": "oac-hr",
        },
        body: `<speak version="1.0" xml:lang="lo-LA"><voice name="${tts.voice}">${xmlEscape(text)}</voice></speak>`,
        signal,
    });
    if (!answer.ok) {
        console.error("❌ ai speak:", answer.status, (await answer.text()).slice(0, 200));
        throw new voiceController_1.VoiceError(502, "ອ່ານເປັນສຽງບໍ່ໄດ້ຕອນນີ້ — ລອງໃໝ່");
    }
    return answer;
};
/** ຂໍ້ຄວາມ (ຜ່ານ speechText ແລ້ວ) → audio/wav 24 kHz mono. geminiVoice = ສຽງຂອງ Gemini (voiceOf) */
const speak = async (text, lang, geminiVoice) => {
    const tts = azureFor(lang);
    if (!tts)
        return (0, voiceController_1.synthesize)(text, geminiVoice, geminiKey() ?? "");
    const answer = await azureSpeech(tts, text, "riff-24khz-16bit-mono-pcm", AbortSignal.timeout(30 * 1000));
    return Buffer.from(await answer.arrayBuffer());
};
exports.speak = speak;
/** ຄືກັບ speak ແຕ່ສົ່ງສຽງອອກເປັນທ່ອນ ທັນທີທີ່ໄດ້ (ໂທລົມກັນ — ບໍ່ຕ້ອງລໍສ້າງຈົບ): PCM 16-bit 24 kHz mono, ບໍ່ມີຫົວ WAV */
async function* speakStream(text, lang, geminiVoice, signal) {
    const tts = azureFor(lang);
    if (!tts) {
        yield* (0, voiceController_1.synthesizeStream)(text, geminiVoice, geminiKey() ?? "", signal);
        return;
    }
    const answer = await azureSpeech(tts, text, "raw-24khz-16bit-mono-pcm", signal);
    const reader = answer.body.getReader();
    for (;;) {
        const { value, done } = await reader.read();
        if (done)
            return;
        yield Buffer.from(value);
    }
}
// ================= ຟັງສຽງເປັນຕົວໜັງສື
/** Gemini ທີ່ຟັງພາສາລາວໄດ້ — ລອງຕາມລຳດັບ (ຄົນໃຊ້ຫຼາຍ 503 / ໂຄຕ້າ 429 = ລອງອັນຕໍ່ໄປ); ປ່ຽນໄດ້ດ້ວຍ GEMINI_STT_MODELS */
const STT_MODELS = (process.env.GEMINI_STT_MODELS || "gemini-3.5-flash-lite,gemini-flash-lite-latest,gemini-3.8-flash")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
/** ບໍ່ບອກໃຫ້ຊັດ = Gemini ຂຽນສຽງລາວເປັນອັກສອນໄທ */
const STT_PROMPT = "ຖອດຄວາມສຽງນີ້ເປັນຕົວໜັງສື. The speaker speaks Lao (ພາສາລາວ). Write exactly what is said using the LAO alphabet " +
    "(Unicode block U+0E80–U+0EFF, e.g. ກ ຂ ຄ ງ ຈ ສ ຊ ຍ ດ ຕ ຖ ທ ນ ບ ປ ຜ ຝ ພ ຟ ມ ຢ ຣ ລ ວ ຫ ອ ຮ), like normal Lao writing without spaces between words. " +
    "English words or numbers may stay as spoken. Never use Thai letters (U+0E00–U+0E7F). " +
    "Output only the spoken words, no quotes or notes. If there is no speech, output nothing.";
/** ແອັບພາສາອື່ນ = ສ່ວນຫຼາຍເວົ້າພາສານັ້ນ (ແຕ່ອາດເວົ້າລາວ) */
const sttPrompt = (lang) => lang === "lo"
    ? STT_PROMPT
    : `Transcribe this audio. The speaker uses the app in ${lang === "en" ? "English" : "Simplified Chinese"} and most likely speaks ` +
        `${lang === "en" ? "English" : "Mandarin Chinese"}, but may speak Lao. Write exactly what is said: English in Latin letters, ` +
        "Chinese in simplified characters, Lao in the LAO alphabet (Unicode block U+0E80–U+0EFF, never Thai letters U+0E00–U+0E7F). " +
        "Output only the spoken words, no quotes or notes. If there is no speech, output nothing.";
/** ອັກສອນໄທທີ່ຫຼຸດມາ → ລາວ (ສ່ວນຫຼາຍຕຳແໜ່ງຂະໜານກັນ +0x80; ຕົວທີ່ລາວບໍ່ມີ = ຕົວທີ່ອອກສຽງຄືກັນ) */
const THAI_ONLY = {
    "ฃ": "ຂ", "ฅ": "ຄ", "ฆ": "ຄ", "ซ": "ຊ", "ฌ": "ຊ", "ฉ": "ສ", "ญ": "ຍ", "ฎ": "ດ", "ฏ": "ຕ", "ฐ": "ຖ", "ฑ": "ທ",
    "ฒ": "ທ", "ณ": "ນ", "ธ": "ທ", "ภ": "ພ", "ศ": "ສ", "ษ": "ສ", "ฬ": "ລ", "ฤ": "ລຶ", "ฦ": "ລື", "ฯ": "ຯ",
};
const LAO_ASSIGNED = /[\u0E81\u0E82\u0E84\u0E86-\u0E8A\u0E8C-\u0EA3\u0EA5\u0EA7-\u0EBD\u0EC0-\u0EC4\u0EC6\u0EC8-\u0ECE\u0ED0-\u0ED9]/;
const thaiToLao = (text) => text.replace(/[\u0E00-\u0E7F]/g, (c) => {
    if (THAI_ONLY[c])
        return THAI_ONLY[c];
    const lao = String.fromCharCode(c.charCodeAt(0) + 0x80);
    return LAO_ASSIGNED.test(lao) ? lao : c;
});
/** ຂໍ້ຄວາມທີ່ຟັງໄດ້ → ອັກສອນລາວ, ບໍ່ມີຍະຫວ່າງລະຫວ່າງຄຳລາວ (Gemini ມັກແຍກທຸກຄຳ ຫຼື ໃສ່ zero-width space) */
const tidyTranscript = (text) => thaiToLao(text)
    .replace(/["“”\u200B\u200C\uFEFF]/g, "")
    .replace(/([\u0E80-\u0EFF])[ \t]+(?=[\u0E80-\u0EFF])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
/** ສຽງ (WAV / WebM / MP4 …) → ຕົວໜັງສື; ບໍ່ມີຄຳເວົ້າ = "" */
const transcribe = async (audio, mimetype, lang) => {
    const mime = mimetype?.startsWith("audio/") ? mimetype : "audio/wav";
    const data = audio.toString("base64");
    let failed = 502;
    /** ຄຳຕອບທີ່ບໍ່ມີໂຕລາວເລີຍ — ອາດແມ່ນ Gemini ຂຽນສຽງລາວເປັນໂຕອັງກິດ ("Sabai di") */
    let doubtful = "";
    for (const model of STT_MODELS) {
        const answer = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            headers: { "x-goog-api-key": geminiKey() ?? "", "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data } }, { text: sttPrompt(lang) }] }],
                generationConfig: { temperature: 0 },
            }),
            signal: AbortSignal.timeout(30 * 1000),
        }).catch(() => null);
        if (!answer) {
            failed = 504;
            continue;
        }
        // ຄົນໃຊ້ຫຼາຍ / ໂຄຕ້າ / ລຸ້ນຖືກເອົາອອກ = ລອງລຸ້ນຕໍ່ໄປ
        if ([404, 429, 500, 503].includes(answer.status)) {
            failed = answer.status === 429 ? 429 : 502;
            continue;
        }
        if (!answer.ok) {
            console.error("❌ ai transcribe:", model, answer.status, (await answer.text()).slice(0, 300));
            break;
        }
        const heard = await answer.json();
        const text = (heard?.candidates?.[0]?.content?.parts ?? [])
            .filter((p) => !p?.thought)
            .map((p) => String(p?.text ?? ""))
            .join("");
        const tidy = tidyTranscript(text);
        // ລອງລຸ້ນຕໍ່ໄປເທື່ອໜຶ່ງ; ກໍ່ຍັງບໍ່ມີໂຕລາວ = ເວົ້າພາສາອື່ນແທ້
        if (lang !== "lo" || !tidy || doubtful || /[\u0E80-\u0EFF]/.test(tidy))
            return tidy;
        doubtful = tidy;
    }
    if (doubtful)
        return doubtful;
    throw new voiceController_1.VoiceError(failed === 429 ? 429 : 502, "ຟັງສຽງບໍ່ໄດ້ຕອນນີ້ — ລອງໃໝ່ ຫຼື ພິມແທນ");
};
exports.transcribe = transcribe;
