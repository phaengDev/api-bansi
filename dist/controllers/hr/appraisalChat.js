"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.chatTranscript = exports.chatStats = exports.isReviewPair = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const employee_1 = __importDefault(require("../../models/employee"));
const appraisal_1 = require("../../models/appraisal");
const chat_1 = require("../../models/chat");
const tenant_1 = require("../../utils/tenant");
const chatKit_1 = require("./chatKit");
/** ຂໍ້ຄວາມທີ່ສົ່ງໃຫ້ AI ຕໍ່ການວິເຄາະ (ໃໝ່ສຸດກ່ອນ) ແລະ ຄວາມຍາວ */
const MAX_LINES = 300;
const MAX_CHARS = 12000;
const LINE_CHARS = 400;
const lao = (at) => (0, moment_1.default)(at).utcOffset(7 * 60);
/** ສອງຄົນນີ້ເປັນພະນັກງານກັບຜູ້ປະເມີນກັນບໍ່: ຫົວໜ້າໂດຍກົງ (reports_to = ຜູ້ປະເມີນຂອງຮອບໃໝ່) ຫຼື ມີແຜ່ນປະເມີນຂອງຄູ່ນີ້ແລ້ວ */
const isReviewPair = (a, b) => (0, tenant_1.acrossBranches)(async () => {
    const pair = (one, two) => ({ [sequelize_1.Op.or]: [{ [one]: a, [two]: b }, { [one]: b, [two]: a }] });
    const [line, sheets] = await Promise.all([
        employee_1.default.count({ where: pair("_uuid", "reports_to_id") }),
        appraisal_1.Appraisal.count({ where: pair("employee_id", "reviewer_employee_id") }),
    ]);
    return line + sheets > 0;
});
exports.isReviewPair = isReviewPair;
/** ຂໍ້ຄວາມໃນຫ້ອງຂອງພະນັກງານກັບຜູ້ປະເມີນ ທີ່ AI ອ່ານໄດ້ ໃນຊ່ວງວັນທີ (ເວລາລາວ) */
const readable = (rooms, start, until) => ({
    [sequelize_1.Op.or]: rooms.map((room) => ({ chat_id: room._uuid, _uuid: { [sequelize_1.Op.gt]: room.ai_after } })),
    createdAt: { [sequelize_1.Op.between]: [(0, moment_1.default)(`${start}T00:00:00+07:00`).toDate(), (0, moment_1.default)(`${until}T23:59:59.999+07:00`).toDate()] },
    deleted_at: null,
    kind: { [sequelize_1.Op.ne]: "system" },
});
const roomsOf = (keys) => chat_1.Chat.findAll({ where: { direct_key: { [sequelize_1.Op.in]: keys }, ai_after: { [sequelize_1.Op.ne]: null } }, attributes: ["_uuid", "direct_key", "ai_after"] });
const median = (values) => {
    if (!values.length)
        return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
};
/** ຕົວເລກຂອງແຕ່ລະຄົນໃນຮອບ — ບໍ່ມີຜູ້ປະເມີນ / ບໍ່ມີຂໍ້ຄວາມໃນຊ່ວງ = ບໍ່ຢູ່ໃນ Map */
const chatStats = async (roundId, employeeIds, start, until) => {
    const result = new Map();
    if (!employeeIds.length)
        return result;
    const sheets = await appraisal_1.Appraisal.findAll({
        where: { round_id: roundId, employee_id: { [sequelize_1.Op.in]: employeeIds }, reviewer_employee_id: { [sequelize_1.Op.ne]: null } },
        attributes: ["employee_id", "reviewer_employee_id"],
        raw: true,
    });
    const keyOf = new Map(sheets.map((s) => [Number(s.employee_id), (0, chatKit_1.directKey)(Number(s.employee_id), Number(s.reviewer_employee_id))]));
    const rooms = keyOf.size ? await roomsOf([...keyOf.values()]) : [];
    if (!rooms.length)
        return result;
    const rows = await chat_1.ChatMessage.findAll({ where: readable(rooms, start, until), attributes: ["chat_id", "employee_id", "createdAt"], order: [["_uuid", "ASC"]], raw: true });
    for (const [id, key] of keyOf) {
        const room = rooms.find((r) => r.direct_key === key);
        const messages = room ? rows.filter((m) => Number(m.chat_id) === Number(room._uuid)) : [];
        if (!messages.length)
            continue;
        const days = new Set();
        const replies = [];
        let sent = 0;
        let asked = null;
        for (const m of messages) {
            if (Number(m.employee_id) !== id) {
                asked ?? (asked = m.createdAt);
                continue;
            }
            sent++;
            const at = lao(m.createdAt);
            days.add(at.format("YYYY-MM-DD"));
            if (asked) {
                const from = lao(asked);
                if (from.hour() >= 8 && from.hour() < 17 && from.isSame(at, "day"))
                    replies.push(at.diff(from, "minutes"));
            }
            asked = null;
        }
        result.set(id, { sent, received: messages.length - sent, active_days: days.size, reply_minutes: median(replies) });
    }
    return result;
};
exports.chatStats = chatStats;
const lineOf = (m) => {
    const body = String(m.body ?? "").replace(/\s+/g, " ").trim();
    const text = body.length > LINE_CHARS ? `${body.slice(0, LINE_CHARS - 1)}…` : body;
    if (m.kind === "voice")
        return "[voice message]";
    if (m.kind === "image")
        return `[picture]${text ? ` ${text}` : ""}`;
    if (m.kind === "file")
        return `[file]${text ? ` ${text}` : ""}`;
    return text;
};
/** "DD/MM HH:mm employee: …" / "… reviewer: …" ເກົ່າ → ໃໝ່ — null = ບໍ່ມີ */
const chatTranscript = async (employeeId, reviewerId, start, until) => {
    const rooms = reviewerId ? await roomsOf([(0, chatKit_1.directKey)(employeeId, Number(reviewerId))]) : [];
    if (!rooms.length)
        return null;
    const rows = await chat_1.ChatMessage.findAll({
        where: readable(rooms, start, until),
        attributes: ["employee_id", "kind", "body", "createdAt"],
        order: [["_uuid", "DESC"]],
        limit: MAX_LINES,
    });
    const lines = [];
    let room = MAX_CHARS;
    for (const m of rows) {
        const line = `${lao(m.createdAt).format("DD/MM HH:mm")} ${Number(m.employee_id) === employeeId ? "employee" : "reviewer"}: ${lineOf(m)}`;
        room -= line.length;
        if (room < 0)
            break;
        lines.push(line);
    }
    return lines.length ? lines.reverse() : null;
};
exports.chatTranscript = chatTranscript;
