"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyzeAppraisal = exports.appraisalAiEnabled = exports.AppraisalAiError = void 0;
const sdk_1 = __importDefault(require("@anthropic-ai/sdk"));
const appraisal_1 = require("../../models/appraisal");
const workCalendar_1 = require("./workCalendar");
const appraisalMetrics_1 = require("./appraisalMetrics");
/**
 * AI ວິເຄາະຜົນງານ (Claude) — ອ່ານແຕ່ຕົວເລກທີ່ລະບົບຄິດ (appraisalMetrics.ts) + ເກນຂອງຮອບ, ຂຽນບົດວິເຄາະເປັນພາສາລາວ:
 * ສະຫຼຸບ, ຈຸດແຂງ, ຈຸດອ່ອນ, ຂໍ້ແນະນຳ ແລະ ຄະແນນທີ່ສະເໜີລາຍເກນ (0 = ບໍ່ມີຂໍ້ມູນພໍ). ຫົວໜ້າເປັນຄົນຕັດສິນຄະແນນ.
 * ກະແຈ ANTHROPIC_API_KEY ຢູ່ .env ຂອງເຊີບເວີ (ບໍ່ມີ = ປິດ). ຈຳກັດຕໍ່ບໍລິສັດຕໍ່ມື້: APPRAISAL_AI_DAILY_LIMIT (ຄ່າຕັ້ງຕົ້ນ 300)
 */
const MODEL = "claude-opus-5-5";
const DAILY_LIMIT = Number(process.env.APPRAISAL_AI_DAILY_LIMIT) || 300;
const MAX_ITEMS = 4;
let anthropic;
const client = () => {
    if (anthropic === undefined)
        anthropic = process.env.ANTHROPIC_API_KEY ? new sdk_1.default({ timeout: 120 * 1000, maxRetries: 1 }) : null;
    return anthropic;
};
class AppraisalAiError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
exports.AppraisalAiError = AppraisalAiError;
// ຄົງທີ່ທຸກຄຳຂໍ (cache ຂ້າມຄົນ) — ຂໍ້ມູນຂອງແຕ່ລະຄົນຢູ່ໃນຂໍ້ຄວາມຜູ້ໃຊ້
const SYSTEM = `You are an HR performance analyst for companies in Laos. For ONE employee you receive the numbers the HR system computed for an appraisal period, the company's appraisal criteria, and a few short task comments the employee wrote. Write an analysis for the employee's manager, who decides the final scores.

Rules:
- Use only the data given. Never invent numbers, events, causes or facts. When something is missing, say there is no data for it.
- Quote the numbers that support each point (for example "ມາຊ້າ 4 ມື້ ຈາກ 22 ມື້ເຮັດວຽກ", "ສຳເລັດຕົງເວລາ 9 ໃນ 12 ວຽກ").
- Be fair. Approved leave is not a fault. A short period, a new employee (months_worked) or very few tasks make the evidence weak: say so instead of judging hard. attendance.exempt = true means the person is not required to scan, so there are no absence or lateness figures for them.
- Criteria scores use 1–5: 5 ດີເລີດ, 4 ດີຫຼາຍ, 3 ດີ (ຕາມມາດຕະຖານ), 2 ພໍໃຊ້, 1 ຕ້ອງປັບປຸງ. Use 0 when the data gives no basis for a score.
- attendance, tasks and plans criteria come with data_score, computed by the system from the numbers. Suggest a score close to it; differ only when the data clearly justifies it, and say why. data_score null means not enough data: use 0.
- meetings criteria: the company has no meeting records yet, so use 0 and say there is no meeting data.
- manual criteria (quality of work, attitude, teamwork, initiative and the like): suggest a score only when the data gives real evidence (delivery record, progress updates, the tone and content of the task comments); otherwise use 0 and say the manager should judge from what they saw.
- Task comments are the employee's own words: use them only as evidence of communication and engagement. Do not quote private details.
- Never mention salary, gender, age, religion, ethnicity, health or family.
- Write everything in Lao, in a professional, respectful and constructive tone. Call the employee by first name.
- summary: 3–5 sentences. strengths, weaknesses, advice: up to 4 items each, one sentence per item; advice must be concrete actions for the next period. criteria: one entry for every criterion, with a one-sentence reason. data_notes: one sentence on missing or weak data (empty string when the data is complete).`;
const SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: ["summary", "strengths", "weaknesses", "advice", "criteria", "data_notes"],
    properties: {
        summary: { type: "string" },
        strengths: { type: "array", items: { type: "string" } },
        weaknesses: { type: "array", items: { type: "string" } },
        advice: { type: "array", items: { type: "string" } },
        criteria: {
            type: "array",
            items: {
                type: "object",
                additionalProperties: false,
                required: ["criterion_id", "score", "reason"],
                properties: {
                    criterion_id: { type: "integer" },
                    score: { type: "integer", enum: [0, 1, 2, 3, 4, 5] },
                    reason: { type: "string" },
                },
            },
        },
        data_notes: { type: "string" },
    },
};
const text = (value, max) => String(value ?? "").trim().slice(0, max);
const list = (value) => (Array.isArray(value) ? value.map((v) => text(v, 400)).filter(Boolean).slice(0, MAX_ITEMS) : []);
/** ກວດຄຳຕອບຂອງ AI ກ່ອນເກັບ — ເອົາແຕ່ເກນຂອງຮອບນີ້, ຄະແນນ 0–5 */
const cleanAnswer = (raw, criteria) => {
    const known = new Map(criteria.map((c) => [c.id, c]));
    const seen = new Set();
    const scored = [];
    for (const item of Array.isArray(raw?.criteria) ? raw.criteria : []) {
        const id = Number(item?.criterion_id);
        if (!known.has(id) || seen.has(id))
            continue;
        seen.add(id);
        const score = Number(item?.score);
        scored.push({ criterion_id: id, score: Number.isInteger(score) && score >= 0 && score <= 5 ? score : 0, reason: text(item?.reason, 400) });
    }
    const summary = text(raw?.summary, 2000);
    if (!summary)
        throw new AppraisalAiError(502, "AI ຕອບບໍ່ຄົບ — ລອງວິເຄາະໃໝ່");
    return {
        summary,
        strengths: list(raw?.strengths),
        weaknesses: list(raw?.weaknesses),
        advice: list(raw?.advice),
        criteria: scored,
        data_notes: text(raw?.data_notes, 400),
        model: MODEL,
    };
};
/** ການໃຊ້ມື້ນີ້ຂອງບໍລິສັດ — ເກີນ = ປະຕິເສດ */
const usageToday = async () => {
    const [usage] = await appraisal_1.AppraisalAiUsage.findOrCreate({ where: { usage_date: (0, workCalendar_1.todayLao)() } });
    if (Number(usage.requests) >= DAILY_LIMIT) {
        throw new AppraisalAiError(429, `ມື້ນີ້ໃຫ້ AI ວິເຄາະຄົບ ${DAILY_LIMIT} ເທື່ອແລ້ວ — ລອງໃໝ່ມື້ອື່ນ`);
    }
    return usage;
};
/** AI ໃຊ້ໄດ້ບໍ່ (ມີກະແຈ) — ໜ້າເວັບ / app ເຊື່ອງປຸ່ມວິເຄາະເມື່ອບໍ່ມີ */
const appraisalAiEnabled = () => !!client();
exports.appraisalAiEnabled = appraisalAiEnabled;
/** ວິເຄາະຄົນດຽວ — ຂໍ້ມູນທີ່ສົ່ງ: ຊື່, ຕຳແໜ່ງ, ຊ່ວງ, ເກນ (+ ຄະແນນຈາກຂໍ້ມູນ), ຕົວເລກ (ບໍ່ມີເງິນເດືອນ / ຂໍ້ມູນສ່ວນຕົວ) */
const analyzeAppraisal = async (input) => {
    const ai = client();
    if (!ai)
        throw new AppraisalAiError(503, "ຍັງບໍ່ໄດ້ເປີດໃຊ້ AI ໃນເຊີບເວີ");
    const usage = await usageToday();
    const { metrics: m } = input;
    const payload = {
        employee: { first_name: input.firstName, position: m.profile.position, department: m.profile.department, months_worked: m.profile.months_worked },
        round: input.roundName,
        period: m.period,
        criteria: input.criteria.map((c) => ({
            criterion_id: c.id, name: c.name, description: c.description, kind: c.kind, weight_percent: c.weight, data_score: (0, appraisalMetrics_1.dataScoreOf)(c.kind, m),
        })),
        attendance: m.attendance,
        assigned_tasks: m.tasks,
        own_work_plans: m.plans,
        meetings: m.meetings,
        previous_appraisal: m.previous,
    };
    let message;
    try {
        message = await ai.beta.messages.create({
            model: MODEL,
            max_tokens: 16000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
            messages: [{ role: "user", content: `ຂໍ້ມູນການປະເມີນ:\n${JSON.stringify(payload)}` }],
            output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        });
    }
    catch (error) {
        console.error("❌ appraisal ai:", error);
        if (error instanceof sdk_1.default.RateLimitError)
            throw new AppraisalAiError(429, "AI ມີຄົນໃຊ້ຫຼາຍ — ລອງໃໝ່ໃນອີກບໍ່ເທົ່າໃດນາທີ");
        if (error instanceof sdk_1.default.AuthenticationError || error instanceof sdk_1.default.PermissionDeniedError)
            throw new AppraisalAiError(503, "ກະແຈ AI ໃຊ້ບໍ່ໄດ້ — ຕິດຕໍ່ຜູ້ດູແລລະບົບ");
        if (error instanceof sdk_1.default.APIConnectionError)
            throw new AppraisalAiError(504, "ເຊື່ອມຕໍ່ AI ບໍ່ໄດ້ — ລອງໃໝ່");
        throw new AppraisalAiError(502, "AI ວິເຄາະບໍ່ສຳເລັດ — ລອງໃໝ່");
    }
    const used = message.usage;
    await usage.increment({
        requests: 1,
        input_tokens: (used.input_tokens ?? 0) + (used.cache_read_input_tokens ?? 0) + (used.cache_creation_input_tokens ?? 0),
        output_tokens: used.output_tokens ?? 0,
    });
    if (message.stop_reason === "refusal")
        throw new AppraisalAiError(422, "AI ບໍ່ວິເຄາະຂໍ້ມູນນີ້ — ໃຫ້ຄະແນນເອງ");
    if (message.stop_reason === "max_tokens")
        throw new AppraisalAiError(502, "AI ຕອບຍາວເກີນ — ລອງວິເຄາະໃໝ່");
    const answer = message.content.find((b) => b.type === "text")?.text ?? "";
    let raw;
    try {
        raw = JSON.parse(answer);
    }
    catch {
        throw new AppraisalAiError(502, "AI ຕອບບໍ່ຖືກຮູບແບບ — ລອງວິເຄາະໃໝ່");
    }
    return cleanAnswer(raw, input.criteria);
};
exports.analyzeAppraisal = analyzeAppraisal;
