"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiTranscribe = exports.voiceQuestionUpload = exports.aiSpeak = exports.aiChat = void 0;
const sdk_1 = __importDefault(require("@anthropic-ai/sdk"));
const moment_1 = __importDefault(require("moment"));
const multer_1 = __importDefault(require("multer"));
const aiUsage_1 = __importDefault(require("../../models/aiUsage"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const aiTools_1 = require("./aiTools");
const attendanceController_1 = require("./attendanceController");
const voiceController_1 = require("./voiceController");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
/**
 * ຜູ້ຊ່ວຍ AI ຂອງແອັບພະນັກງານ (Claude) — ຖາມ-ຕອບທຸກຢ່າງທີ່ແອັບມີ ກ່ຽວກັບຕົນເອງ (ການເຂົ້າວຽກ, ວັນລາ, ເງິນເດືອນ,
 * ເບີກເງິນ, OT, ວັນພັກ, ບໍລິສັດ, ວຽກ / ແຜນວຽກ, ທີມ, ບັນຊີ, ໂນດ…) + ຊ່ວຍວາງແຜນວຽກ.
 * AI ອ່ານຂໍ້ມູນຜ່ານເຄື່ອງມື (aiTools.ts) ທີ່ເອີ້ນ endpoint "ຂອງຂ້ອຍ" ດ້ວຍ token ຂອງຄົນທີ່ຖາມ — ເຫັນສະເພາະຂໍ້ມູນຂອງຕົນເອງ.
 * ກະແຈ ANTHROPIC_API_KEY ຢູ່ .env ຂອງເຊີບເວີເທົ່ານັ້ນ (ບໍ່ມີ = ປິດ). ແອັບສົ່ງບົດສົນທະນາທັງໝົດມາທຸກເທື່ອ (ເຊີບເວີບໍ່ເກັບ);
 * ແຜນທີ່ AI ສະເໜີ ສົ່ງກັບໄປໃຫ້ແອັບສະແດງ — ພະນັກງານກົດບັນທຶກເອງຜ່ານ POST /employee/me/workplan
 */
const MODEL = "claude-opus-5-5";
/** ຈຳນວນຄຳຖາມຕໍ່ຄົນຕໍ່ມື້ — ກັນຄ່າໃຊ້ຈ່າຍບານປາຍ */
const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 30;
/** ບົດສົນທະນາທີ່ສົ່ງໃຫ້ AI (ຂໍ້ຄວາມຫຼ້າສຸດ) */
const MAX_TURNS = 12;
const MAX_USER_TEXT = 2000;
const MAX_ASSISTANT_TEXT = 4000;
/** ແຜນທີ່ສະເໜີໄດ້ຕໍ່ຄຳຕອບ */
const MAX_PLANS = 10;
/** ວັນພັກລ່ວງໜ້າ (ມື້) ທີ່ໃຊ້ເລື່ອນມື້ເລີ່ມຂອງແຜນທີ່ສະເໜີ */
const AHEAD_DAYS = 120;
/** ຮອບ AI ↔ ເຄື່ອງມື ຕໍ່ຄຳຖາມ — ກັນ loop ບໍ່ຈົບ / ຄ່າໃຊ້ຈ່າຍ */
const MAX_ROUNDS = 6;
const SYSTEM = `You are "ຜູ້ຊ່ວຍ AI", the assistant inside OAC HR, the staff app of OAC Insurance Broker (Laos). You answer one employee's questions about anything the app holds for them, and help them plan their work.

Use the tools to look up the employee's data before you answer: attendance, leave types and balances, salary and payslips, welfare benefits, salary advances, overtime, forgot-scan requests, public holidays, company working hours and uniforms, tasks and work plans, work history, colleagues and the org chart, birthdays, their personal money ledger and notes. Pick the tools that answer the question and call independent ones together. Never guess a number, date or name: if the data doesn't contain it, say so. Questions about "this month" or "this year" mean the dates below.

The tools return only this employee's own records, plus the colleague directory and org chart that every employee can see in the app. Never reveal or estimate another employee's salary, attendance or leave.

You can read data but you cannot change it. When the employee wants to act (request leave, scan in or out, report a forgotten scan, request an advance, update a plan), tell them where in the app: bottom bar ໜ້າຫຼັກ (the big round button on the left), ວັນພັກ, ວັນລາພັກ, ປະຕິທິນ, ໂປຣໄຟລ໌; home page icons ແຜນວຽກ, CRM, ຂໍລາພັກ, ຄຳຮ້ອງ, ເງິນເດືອນ, ບັນຊີ, ປະຫວັດເຂົ້າວຽກ, ການເຮັດວຽກ, ໂນດ, ທີມງານ (its third tab is ເຄື່ອງແບບ), ຜູ້ຊ່ວຍ AI; scanning is on ໜ້າຫຼັກ's today card; salary advances are in ໂປຣໄຟລ໌ and ເງິນເດືອນ; welfare benefits are in ໂປຣໄຟລ໌ under ສະຫວັດດີການ (HR sets them in the HR web). These are the Lao names; when the app language below is another language, use the names given there.

Planning: when the employee asks for help planning or wants to add work, check their plans and the calendar, then call propose_plans with concrete items (short title, one-line note, start_date / end_date as YYYY-MM-DD, from today on, on workdays, realistic durations) and explain them briefly. The app shows them with a save button, so don't say they are saved.

Summaries of work: group as done, in progress, overdue and upcoming, mention progress and overdue items, and end with one or two next steps.

Reply in Lao unless the context below names another app language, warm and concise: short paragraphs or "•" bullet lines, no Markdown headings, tables or bold. Write money as ₭ with thousands separators (₭ 1,500,000) and dates as day month year in the reply language.`;
let anthropic;
/** ເປີດເທື່ອດຽວ — ບໍ່ມີກະແຈ = null (ປິດຜູ້ຊ່ວຍ AI) */
const client = () => {
    if (anthropic === undefined)
        anthropic = process.env.ANTHROPIC_API_KEY ? new sdk_1.default({ timeout: 90 * 1000, maxRetries: 1 }) : null;
    return anthropic;
};
const WEEKDAYS = ["ອາທິດ", "ຈັນ", "ອັງຄານ", "ພຸດ", "ພະຫັດ", "ສຸກ", "ເສົາ"];
const dayLabel = (date) => `${date} (ວັນ${WEEKDAYS[(0, moment_1.default)(date, "YYYY-MM-DD").day()]})`;
const clip = (text, max) => {
    const value = String(text ?? "").replace(/\s+/g, " ").trim();
    return value.length > max ? `${value.slice(0, max)}…` : value;
};
/** ຂໍ້ມູນສັ້ນທີ່ປ່ຽນທຸກມື້ / ທຸກຄົນ (ຢູ່ຫຼັງ cache) — ສ່ວນທີ່ເຫຼືອ AI ອ່ານຜ່ານເຄື່ອງມື */
const contextOf = (employee, today) => {
    const name = [employee.first_name, employee.last_name].filter(Boolean).join(" ");
    const job = [employee.position?.position_name, employee.department?.depart_name].filter(Boolean).join(", ");
    return [
        `ມື້ນີ້: ${dayLabel(today)}; ເດືອນນີ້ ${today.slice(0, 7)}; ປີນີ້ ${today.slice(0, 4)}`,
        `ພະນັກງານທີ່ຖາມ: ${name} (${employee.emp_code ?? ""})${job ? ` — ${job}` : ""}`,
    ].join("\n");
};
/** ບົດສົນທະນາຈາກແອັບ — ສະລັບ user / assistant, ເລີ່ມ ແລະ ຈົບດ້ວຍ user */
const historyOf = (raw) => {
    if (!Array.isArray(raw) || !raw.length)
        return null;
    const turns = raw.slice(-MAX_TURNS).map((m) => ({
        role: m?.role === "assistant" ? "assistant" : "user",
        content: String(m?.content ?? "").trim().slice(0, m?.role === "assistant" ? MAX_ASSISTANT_TEXT : MAX_USER_TEXT),
    }));
    while (turns.length && turns[0].role !== "user")
        turns.shift();
    if (!turns.length || turns[turns.length - 1].role !== "user" || turns.some((t) => !t.content))
        return null;
    return turns;
};
/** ແຜນທີ່ AI ສະເໜີ — ຕັດອັນທີ່ວັນທີຜິດ / ກ່ອນມື້ນີ້ອອກ ແລະ ເລື່ອນໄປມື້ເຮັດວຽກ */
const plansOf = (raw, today, isWorkday) => {
    if (!Array.isArray(raw))
        return [];
    const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && (0, moment_1.default)(d, "YYYY-MM-DD", true).isValid();
    return raw
        .map((p) => ({
        title: clip(p?.title, 120),
        note: clip(p?.note, 500),
        start_date: String(p?.start_date ?? ""),
        end_date: String(p?.end_date ?? ""),
    }))
        .filter((p) => p.title && valid(p.start_date) && valid(p.end_date) && p.start_date >= today && p.end_date >= p.start_date)
        .map((p) => {
        // ມື້ເລີ່ມກົງວັນພັກ = ເລື່ອນໄປມື້ເຮັດວຽກຖັດໄປ (ບໍ່ເກີນມື້ສຸດທ້າຍ)
        let start = p.start_date;
        for (let i = 0; i < 14 && start < p.end_date && !isWorkday(start); i++)
            start = (0, moment_1.default)(start).add(1, "day").format("YYYY-MM-DD");
        return { ...p, start_date: start };
    })
        .slice(0, MAX_PLANS);
};
const ERROR_MESSAGE = "ຜູ້ຊ່ວຍ AI ຕອບບໍ່ໄດ້ຕອນນີ້ — ລອງໃໝ່ອີກຄັ້ງ";
const appLangOf = (raw) => (raw === "en" || raw === "zh" ? raw : "lo");
/** ຕອບເປັນພາສາທີ່ເລືອກ ແລະ ເອີ້ນຊື່ເມນູຕາມທີ່ແອັບສະແດງ (ຄືກັບ assets/i18n/strings.json ຂອງແອັບ) — ຢູ່ຫຼັງ cache */
const LANG_NOTE = {
    lo: "",
    en: "App language: English. Reply in English, also when the question or the data is in Lao: translate the data and write people's names in Latin letters. " +
        "Write dates like 16 December 2026. The app shows these names in English: bottom bar Home, Holiday, Leave, Calendar, Profile; " +
        "home page icons Work plan, CRM, Leave request, Requests, Salary, Ledger, Attendance, Work history, Note, Team (third tab Uniform), AI assistant; the Profile section Welfare.",
    zh: "App language: Simplified Chinese (简体中文). Reply in Simplified Chinese, also when the question or the data is in Lao: translate the data and write people's names in Latin letters. " +
        "Write dates like 2026年12月16日. The app shows these names in Chinese: bottom bar 首页, 假日, 请假, 日历, 我的; " +
        "home page icons 工作计划, CRM, 请假申请, 申请, 工资, 账本, 考勤记录, 工作经历, 笔记, 团队 (third tab 工服), AI 助手; the 我的 section 福利.",
};
/** ຄຳຕອບທີ່ເຊີບເວີຂຽນເອງ (AI ບໍ່ໄດ້ຕອບ) — ແອັບສະແດງຄຳຕອບຕາມທີ່ໄດ້ຮັບ ບໍ່ແປ */
const REPLY_TEXT = {
    lo: {
        refused: "ຂໍອະໄພ ຂ້ອຍຕອບຄຳຖາມນີ້ບໍ່ໄດ້ — ລອງຖາມແບບອື່ນ",
        tooMany: "ຄຳຖາມນີ້ຕ້ອງຊອກຂໍ້ມູນຫຼາຍເກີນ — ລອງຖາມໃຫ້ແຄບລົງ ເຊັ່ນ ລະບຸເດືອນ ຫຼື ເລື່ອງດຽວ",
        failed: ERROR_MESSAGE,
    },
    en: {
        refused: "Sorry, I can't answer this question — try asking another way",
        tooMany: "This question needs too much data — try narrowing it, for example to one month or one topic",
        failed: "The AI assistant can't answer right now — try again",
    },
    zh: {
        refused: "抱歉，我无法回答这个问题 — 请换个方式提问",
        tooMany: "这个问题需要查找的数据太多 — 请缩小范围，例如指定一个月份或一个主题",
        failed: "AI 助手暂时无法回答 — 请重试",
    },
};
/** ເງິນກີບ ເວລາອ່ານອອກສຽງ */
const KIP = { lo: "ກີບ", en: "kip", zh: "基普" };
/** ຄຳຖາມທີ່ເວົ້າ — ແອັບອ່ານຄຳຕອບເປັນສຽງ (ສ້າງສຽງ ~1 ວິ ຕໍ່ 15 ຕົວອັກສອນ) ຈຶ່ງຕ້ອງສັ້ນ */
const spokenNote = (lang) => "The employee asked this by voice and the app will read your reply aloud. Answer in at most three short sentences (under 300 characters), " +
    `natural to listen to: no bullet lists, symbols or emoji; say amounts as numbers followed by ${KIP[lang]}. Still use the tools to get the facts. ` +
    "If the full answer is long, give the key point and say the details are on screen.";
/**
 * ອ່ານຄຳຕອບເປັນສຽງພາສາລາວ — Azure AI Speech (ສຽງ lo-LA Neural): AZURE_SPEECH_KEY + AZURE_SPEECH_REGION ໃນ .env
 * (ບໍ່ມີ = ປິດ, ແອັບບໍ່ສະແດງປຸ່ມ 🔊). ໂທລະສັບບໍ່ມີສຽງອ່ານພາສາລາວໃນເຄື່ອງ ຈຶ່ງຕ້ອງອ່ານຢູ່ເຊີບເວີ
 */
const speech = () => {
    const key = process.env.AZURE_SPEECH_KEY;
    return key
        ? { key, region: process.env.AZURE_SPEECH_REGION || "southeastasia", voice: process.env.AZURE_SPEECH_VOICE || "lo-LA-KeomanyNeural" }
        : null;
};
/** ຕົວອັກສອນທີ່ອ່ານໄດ້ຕໍ່ເທື່ອ (Azure / Gemini — Gemini ຊ້າ: ~450 ຕົວ ≈ 30 ວິ) / ຕໍ່ຄົນຕໍ່ມື້ */
const MAX_SPEAK = 1500;
const MAX_GEMINI_SPEAK = 450;
/** ອ່ານເປັນສຽງໄດ້: Azure ຫຼື Gemini (ກະແຈດຽວກັບສຽງເຂົ້າ-ອອກວຽກ) */
const canSpeak = () => !!speech() || !!process.env.GEMINI_API_KEY?.trim();
/** ຂໍ້ຄວາມສຳລັບອ່ານ: ຕັດເຄື່ອງໝາຍລາຍການ / emoji, "₭ 1,500" → "1,500 ກີບ" (kip / 基普); ຍາວ = ຕັດທີ່ທ້າຍປະໂຫຍກ */
const speakable = (raw, max, lang) => {
    const text = raw
        .replace(/₭\s*([\d,.]+)/g, `$1 ${KIP[lang]}`)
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
const DAILY_SPEECH = Number(process.env.AI_DAILY_SPEECH_CHARS) || 20000;
const xmlEscape = (text) => text.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);
/**
 * POST /app/ai/chat { messages: [{ role: "user" | "assistant", content }], lang?: "lo" | "en" | "zh" } — ຄຳຕອບ { reply, plans, left }
 * (lang = ພາສາທີ່ເລືອກໃນແອັບ → AI ຕອບເປັນພາສານັ້ນ)
 * (left = ຖາມໄດ້ອີກຈັກເທື່ອມື້ນີ້). ພະນັກງານເຫັນສະເພາະຂໍ້ມູນຂອງຕົນເອງ
 */
const aiChat = async (req, res) => {
    try {
        const ai = client();
        if (!ai) {
            res.status(503).json({ message: "ຜູ້ຊ່ວຍ AI ຍັງບໍ່ໄດ້ເປີດໃຊ້ — ຕິດຕໍ່ HR" });
            return;
        }
        const self = await (0, attendanceController_1.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const messages = historyOf(req.body?.messages);
        // ຖາມດ້ວຍສຽງ (ປຸ່ມ 🎤) = ແອັບອ່ານຄຳຕອບໃຫ້ຟັງ → ໃຫ້ຕອບສັ້ນ ຟັງງ່າຍ
        const spoken = req.body?.voice === true;
        const lang = appLangOf(req.body?.lang);
        if (!messages) {
            res.status(400).json({ message: "ກະລຸນາພິມຄຳຖາມ" });
            return;
        }
        const today = (0, workCalendar_1.todayLao)();
        const [usage] = await aiUsage_1.default.findOrCreate({ where: { employee_id: self.employee._uuid, usage_date: today } });
        if (usage.requests >= DAILY_LIMIT) {
            res.status(429).json({ message: `ມື້ນີ້ຖາມຄົບ ${DAILY_LIMIT} ເທື່ອແລ້ວ — ຖາມໃໝ່ໄດ້ມື້ອື່ນ` });
            return;
        }
        // ມື້ເຮັດວຽກຂອງຄົນຖາມເອງ (ສາຂາ / ກະ / ຕາຕະລາງກະ)
        const sched = await (0, workSchedule_1.loadSchedule)(today, (0, moment_1.default)(today).add(AHEAD_DAYS, "days").format("YYYY-MM-DD"), [self.employee._uuid]);
        const isWorkday = (date) => (0, workSchedule_1.planOf)(sched, self.employee, date).workday;
        const proposed = [];
        const tools = (0, aiTools_1.aiTools)(req, self.employee._uuid, today, (raw) => {
            const valid = plansOf(raw, today, isWorkday).slice(0, MAX_PLANS - proposed.length);
            proposed.push(...valid);
            return valid.length;
        });
        // ຮອບ AI → ເຄື່ອງມື → AI … ຈົນຕອບ (ສູງສຸດ MAX_ROUNDS); ນັບ token ທຸກຮອບ
        let final;
        const spent = { input: 0, output: 0 };
        try {
            const runner = ai.beta.messages.toolRunner({
                model: MODEL,
                max_tokens: 16000,
                betas: ["server-side-fallback-2026-07-01"],
                fallbacks: "default",
                // ເຄື່ອງມື + ຄຳສັ່ງ ຄົງທີ່ (cache ຂ້າມຄຳຖາມ ແລະ ຂ້າມຄົນ); ມື້ນີ້ / ຊື່ ຢູ່ຫຼັງ
                system: [
                    { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
                    { type: "text", text: [contextOf(self.employee, today), LANG_NOTE[lang], spoken ? spokenNote(lang) : ""].filter(Boolean).join("\n\n") },
                ],
                // ຮອບຕໍ່ໄປອ່ານບົດສົນທະນາ + ຜົນເຄື່ອງມືຂອງຮອບກ່ອນຈາກ cache
                cache_control: { type: "ephemeral" },
                tools,
                messages,
                output_config: { effort: "low" },
                max_iterations: MAX_ROUNDS,
            });
            for await (const message of runner) {
                final = message;
                const used = message.usage;
                spent.input += (used.input_tokens ?? 0) + (used.cache_read_input_tokens ?? 0) + (used.cache_creation_input_tokens ?? 0);
                spent.output += used.output_tokens ?? 0;
            }
        }
        catch (error) {
            console.error("❌ ai chat:", error);
            if (spent.input || spent.output)
                await usage.increment({ input_tokens: spent.input, output_tokens: spent.output });
            if (error instanceof sdk_1.default.RateLimitError)
                res.status(429).json({ message: "ຜູ້ຊ່ວຍ AI ມີຄົນໃຊ້ຫຼາຍ — ລອງໃໝ່ໃນອີກບໍ່ເທົ່າໃດນາທີ" });
            else if (error instanceof sdk_1.default.AuthenticationError || error instanceof sdk_1.default.PermissionDeniedError)
                res.status(503).json({ message: "ກະແຈຂອງຜູ້ຊ່ວຍ AI ໃຊ້ບໍ່ໄດ້ — ຕິດຕໍ່ HR" });
            else if (error instanceof sdk_1.default.APIConnectionError)
                res.status(504).json({ message: "ເຊື່ອມຕໍ່ຜູ້ຊ່ວຍ AI ບໍ່ໄດ້ — ລອງໃໝ່" });
            else
                res.status(502).json({ message: ERROR_MESSAGE });
            return;
        }
        await usage.increment({ requests: 1, input_tokens: spent.input, output_tokens: spent.output });
        const left = Math.max(0, DAILY_LIMIT - usage.requests - 1);
        const plans = proposed.slice(0, MAX_PLANS);
        if (!final || final.stop_reason === "refusal") {
            res.status(200).json({ reply: REPLY_TEXT[lang].refused, plans: [], left });
            return;
        }
        const text = final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
        // ຮອບໝົດ ແຕ່ AI ຍັງຢາກໃຊ້ເຄື່ອງມື = ຍັງບໍ່ໄດ້ຕອບ
        const reply = text || (final.stop_reason === "tool_use" ? REPLY_TEXT[lang].tooMany : REPLY_TEXT[lang].failed);
        res.status(200).json({
            reply,
            plans,
            left,
            // ອ່ານເປັນສຽງໄດ້ (POST /app/ai/speak)
            speak: canSpeak(),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error in AI chat");
    }
};
exports.aiChat = aiChat;
/**
 * POST /app/ai/speak { text, lang? } — ຄຳຕອບຂອງຜູ້ຊ່ວຍ AI ເປັນສຽງ (audio/wav 24kHz mono — ແອັບຫຼິ້ນຜ່ານຊ່ອງ "oac/voice")
 */
const aiSpeak = async (req, res) => {
    try {
        const tts = speech();
        const geminiKey = process.env.GEMINI_API_KEY?.trim();
        if (!tts && !geminiKey) {
            res.status(503).json({ message: "ການອ່ານເປັນສຽງຍັງບໍ່ໄດ້ເປີດໃຊ້" });
            return;
        }
        const self = await (0, attendanceController_1.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        // Azure = ສຽງ lo-LA ອ່ານພາສາລາວເທົ່ານັ້ນ — ຄຳຕອບພາສາອື່ນໃຊ້ Gemini (ອ່ານໄດ້ທຸກພາສາ) ຖ້າມີກະແຈ
        const lang = appLangOf(req.body?.lang);
        const azure = tts && (lang === "lo" || !geminiKey) ? tts : null;
        const text = speakable(String(req.body?.text ?? ""), azure ? MAX_SPEAK : MAX_GEMINI_SPEAK, lang);
        if (!text) {
            res.status(400).json({ message: "ບໍ່ມີຂໍ້ຄວາມໃຫ້ອ່ານ" });
            return;
        }
        const [usage] = await aiUsage_1.default.findOrCreate({ where: { employee_id: self.employee._uuid, usage_date: (0, workCalendar_1.todayLao)() } });
        if (usage.speech_chars + text.length > DAILY_SPEECH) {
            res.status(429).json({ message: "ມື້ນີ້ຟັງສຽງຄົບແລ້ວ — ອ່ານເປັນຕົວໜັງສືໄດ້ຢູ່" });
            return;
        }
        let wav;
        if (!azure) {
            // Gemini — ສຽງຍິງ / ຊາຍ ຕາມເພດ ຄືສຽງເຂົ້າ-ອອກວຽກ
            try {
                wav = await (0, voiceController_1.synthesize)(text, (0, voiceController_1.voiceOf)(self.employee.gender), geminiKey);
            }
            catch (error) {
                if (!(error instanceof voiceController_1.VoiceError))
                    throw error;
                res.status(error.code).json({ message: error.message });
                return;
            }
        }
        else {
            const answer = await fetch(`https://${azure.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
                method: "POST",
                headers: {
                    "Ocp-Apim-Subscription-Key": azure.key,
                    "Content-Type": "application/ssml+xml",
                    "X-Microsoft-OutputFormat": "riff-24khz-16bit-mono-pcm",
                    "User-Agent": "oac-hr",
                },
                body: `<speak version="1.0" xml:lang="lo-LA"><voice name="${azure.voice}">${xmlEscape(text)}</voice></speak>`,
                signal: AbortSignal.timeout(30 * 1000),
            });
            if (!answer.ok) {
                console.error("❌ ai speak:", answer.status, (await answer.text()).slice(0, 200));
                res.status(502).json({ message: "ອ່ານເປັນສຽງບໍ່ໄດ້ຕອນນີ້ — ລອງໃໝ່" });
                return;
            }
            wav = Buffer.from(await answer.arrayBuffer());
        }
        await usage.increment({ speech_chars: text.length });
        res.status(200).type("audio/wav").send(wav);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error in AI speak");
    }
};
exports.aiSpeak = aiSpeak;
// ================= ຖາມດ້ວຍສຽງ (ປຸ່ມ 🎤 ໃນຊ່ອງພິມ)
/** ສຽງຄຳຖາມ — ຢູ່ໃນໜ່ວຍຄວາມຈຳເທົ່ານັ້ນ (ບໍ່ບັນທຶກລົງດິສ); WAV 16 kHz ຂອງແອັບ ~60 ວິ ≈ 2MB */
exports.voiceQuestionUpload = (0, multer_1.default)({ storage: multer_1.default.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } }).single("audio");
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
/**
 * POST /app/ai/transcribe (multipart: audio, lang?) — ສຽງຄຳຖາມ (ລາວ / ອັງກິດ / ຈີນ ຕາມພາສາຂອງແອັບ) → { text } ແລ້ວແອັບສົ່ງຕໍ່ໃຫ້ /app/ai/chat ເລີຍ.
 * ໃຊ້ GEMINI_API_KEY ດຽວກັບສຽງເວົ້າ (voiceController); ບໍ່ມີ = ປິດ (503)
 */
const aiTranscribe = async (req, res) => {
    try {
        const key = process.env.GEMINI_API_KEY?.trim();
        if (!key) {
            res.status(503).json({ message: "ການຖາມດ້ວຍສຽງຍັງບໍ່ໄດ້ເປີດໃຊ້ — ພິມແທນໄດ້" });
            return;
        }
        const self = await (0, attendanceController_1.selfEmployee)(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const file = req.file;
        if (!file?.buffer?.length) {
            res.status(400).json({ message: "ບໍ່ໄດ້ຍິນສຽງ — ລອງໃໝ່" });
            return;
        }
        // ພາສາຂອງແອັບ (ຟີວ lang ໃນຟອມ multipart)
        const lang = appLangOf(req.body?.lang);
        const mime = file.mimetype?.startsWith("audio/") ? file.mimetype : "audio/wav";
        const audio = file.buffer.toString("base64");
        let failed = 502;
        for (const model of STT_MODELS) {
            const answer = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
                method: "POST",
                headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
                body: JSON.stringify({
                    contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data: audio } }, { text: sttPrompt(lang) }] }],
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
            const data = await answer.json();
            const text = (data?.candidates?.[0]?.content?.parts ?? [])
                .filter((p) => !p?.thought)
                .map((p) => String(p?.text ?? ""))
                .join("");
            res.status(200).json({ text: tidyTranscript(text).slice(0, MAX_USER_TEXT) });
            return;
        }
        res.status(failed === 429 ? 429 : 502).json({ message: "ຟັງສຽງບໍ່ໄດ້ຕອນນີ້ — ລອງໃໝ່ ຫຼື ພິມແທນ" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error in AI transcribe");
    }
};
exports.aiTranscribe = aiTranscribe;
