"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.pushAdded = exports.chatChanged = exports.groupEvent = exports.saveMessage = exports.deliver = exports.advance = exports.directKey = exports.presentChat = exports.presentChats = exports.membersOf = exports.myChat = exports.presentMessages = exports.loadPersons = exports.fullName = exports.ChatError = void 0;
const sequelize_1 = require("sequelize");
const department_1 = __importDefault(require("../../models/department"));
const employee_1 = __importDefault(require("../../models/employee"));
const position_1 = __importDefault(require("../../models/position"));
const chat_1 = require("../../models/chat");
const chatLine_1 = require("../../utils/chatLine");
const push_1 = require("../../utils/push");
const hrHelpers_1 = require("./hrHelpers");
const workCalendar_1 = require("./workCalendar");
/** ຂໍ້ມູນ, ການສະແດງ ແລະ ການສົ່ງສົດ ຂອງແຊັດ — endpoint ຢູ່ chatController.ts */
class ChatError extends Error {
    constructor(message, code = 400) {
        super(message);
        this.code = code;
    }
}
exports.ChatError = ChatError;
/** ຄົນທີ່ເປີດແຊັດຢູ່ ອ່ານທັນທີ — ລໍເທົ່ານີ້ກ່ອນ ຈຶ່ງສົ່ງເດັ້ງຂຶ້ນຈໍ (ອ່ານແລ້ວ = ບໍ່ສົ່ງ) */
const PUSH_WAIT_MS = 2500;
const REPLY_CHARS = 200;
const PUSH_CHARS = 300;
const fullName = (p) => [p?.first_name, p?.last_name].filter(Boolean).join(" ");
exports.fullName = fullName;
const loadPersons = async (ids) => {
    const wanted = [...new Set([...ids].map(Number))].filter(Boolean);
    if (!wanted.length)
        return new Map();
    const rows = await employee_1.default.findAll({
        where: { _uuid: { [sequelize_1.Op.in]: wanted } },
        attributes: ["_uuid", "first_name", "last_name", "profile", "work_status"],
        include: [
            { model: department_1.default, as: "department", attributes: ["depart_name"] },
            { model: position_1.default, as: "position", attributes: ["position_name"] },
        ],
    });
    return new Map(rows.map((row) => {
        const e = row.get({ plain: true });
        return [Number(e._uuid), {
                _uuid: Number(e._uuid),
                first_name: e.first_name,
                last_name: e.last_name ?? null,
                profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
                position: e.position?.position_name ?? null,
                department: e.department?.depart_name ?? null,
                working: Number(e.work_status) === workCalendar_1.WORKING,
            }];
    }));
};
exports.loadPersons = loadPersons;
const brief = (persons, id) => {
    const p = persons.get(Number(id));
    return { _uuid: Number(id), first_name: p?.first_name ?? "", last_name: p?.last_name ?? null, profile_url: p?.profile_url ?? null };
};
// ================= ຂໍ້ຄວາມ
const fileOf = (m) => (m.file_name ? {
    name: m.original_name ?? "file",
    mime: m.mime_type,
    size: Number(m.file_size) || 0,
    width: m.width ?? null,
    height: m.height ?? null,
    duration: m.duration ?? null,
} : null);
/** ຂໍ້ຄວາມ → JSON ຂອງ app (ພ້ອມຊື່ຜູ້ສົ່ງ ແລະ ຂໍ້ຄວາມທີ່ຕອບກັບ) */
const presentMessages = async (rows) => {
    const replyIds = [...new Set(rows.map((m) => m.reply_to_id).filter((id) => !!id))];
    const replies = new Map((replyIds.length ? await chat_1.ChatMessage.findAll({ where: { _uuid: { [sequelize_1.Op.in]: replyIds } } }) : []).map((m) => [Number(m._uuid), m]));
    const persons = await (0, exports.loadPersons)([...rows, ...replies.values()].map((m) => m.employee_id));
    const replyOf = (m) => {
        const to = m.reply_to_id ? replies.get(Number(m.reply_to_id)) : undefined;
        if (!to || m.deleted_at)
            return null;
        return {
            _uuid: to._uuid,
            kind: to.kind,
            body: to.deleted_at ? null : to.body?.slice(0, REPLY_CHARS) ?? null,
            file_name: to.deleted_at ? null : to.original_name,
            deleted: !!to.deleted_at,
            sender: brief(persons, to.employee_id),
        };
    };
    return rows.map((m) => ({
        _uuid: m._uuid,
        chat_id: m.chat_id,
        kind: m.kind,
        body: m.deleted_at ? null : m.body,
        file: m.deleted_at ? null : fileOf(m),
        reply: replyOf(m),
        client_id: m.client_id,
        deleted: !!m.deleted_at,
        sender: brief(persons, m.employee_id),
        createdAt: m.createdAt,
    }));
};
exports.presentMessages = presentMessages;
/** ຫ້ອງລົມທີ່ຂ້ອຍຢູ່ — ບໍ່ມີ / ບໍ່ໄດ້ຢູ່ໃນຫ້ອງ / ອອກແລ້ວ = 404 ຄືກັນ (ບໍ່ບອກວ່າມີຫ້ອງນັ້ນຢູ່) */
const myChat = async (chatId, me) => {
    const [chat, mine] = chatId
        ? await Promise.all([chat_1.Chat.findByPk(chatId), chat_1.ChatMember.findOne({ where: { chat_id: chatId, employee_id: me, left_at: null } })])
        : [null, null];
    if (!chat || !mine)
        throw new ChatError("ບໍ່ພົບແຊັດນີ້", 404);
    return { chat, mine };
};
exports.myChat = myChat;
const membersOf = (chatId) => chat_1.ChatMember.findAll({ where: { chat_id: chatId, left_at: null }, order: [["_uuid", "ASC"]] });
exports.membersOf = membersOf;
const unreadOf = async (items, me) => {
    const open = items.filter(({ chat, mine }) => Number(chat.last_message_id) > Math.max(mine.last_read_id, mine.visible_from));
    if (!open.length)
        return new Map();
    const rows = await chat_1.ChatMessage.findAll({
        attributes: ["chat_id", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("_uuid")), "total"]],
        where: {
            employee_id: { [sequelize_1.Op.ne]: me },
            kind: { [sequelize_1.Op.ne]: "system" },
            deleted_at: null,
            [sequelize_1.Op.or]: open.map(({ chat, mine }) => ({ chat_id: chat._uuid, _uuid: { [sequelize_1.Op.gt]: Math.max(mine.last_read_id, mine.visible_from) } })),
        },
        group: ["chat_id"],
        raw: true,
    });
    return new Map(rows.map((r) => [Number(r.chat_id), Number(r.total)]));
};
/** ຫ້ອງລົມ → JSON ຂອງ app: ສະມາຊິກ (ອ່ານ / ໄດ້ຮັບ ຮອດໃສ, ອອນໄລນ໌), ຂໍ້ຄວາມລ່າສຸດ, ຈຳນວນຍັງບໍ່ອ່ານ */
const presentChats = async (items, me) => {
    if (!items.length)
        return [];
    const ids = items.map(({ chat }) => chat._uuid);
    const lastIds = items.filter(({ chat, mine }) => Number(chat.last_message_id) > Number(mine.visible_from)).map(({ chat }) => chat.last_message_id);
    const [members, lasts, unread] = await Promise.all([
        chat_1.ChatMember.findAll({ where: { chat_id: { [sequelize_1.Op.in]: ids }, left_at: null }, order: [["_uuid", "ASC"]] }),
        lastIds.length ? chat_1.ChatMessage.findAll({ where: { _uuid: { [sequelize_1.Op.in]: lastIds } } }).then(exports.presentMessages) : Promise.resolve([]),
        unreadOf(items, me),
    ]);
    const persons = await (0, exports.loadPersons)(members.map((m) => m.employee_id));
    const lastOf = new Map(lasts.map((m) => [Number(m.chat_id), m]));
    return items.map(({ chat, mine }) => {
        const people = members.filter((m) => Number(m.chat_id) === Number(chat._uuid)).map((m) => {
            const p = persons.get(Number(m.employee_id));
            return {
                ...brief(persons, m.employee_id),
                position: p?.position ?? null,
                department: p?.department ?? null,
                working: p?.working ?? false,
                admin: Number(m.admin) === 1,
                read: Number(m.last_read_id),
                delivered: Number(m.last_delivered_id),
                online: (0, chatLine_1.isOnline)(m.employee_id),
            };
        });
        const last = lastOf.get(Number(chat._uuid)) ?? null;
        return {
            _uuid: chat._uuid,
            kind: chat.kind,
            /** AI ອ່ານຫ້ອງນີ້ປະກອບການປະເມີນ — app / ເວັບ ບອກໄວ້ເທິງຂໍ້ຄວາມ */
            ai: chat.ai_after != null,
            name: chat.name,
            members: people,
            last,
            unread: unread.get(Number(chat._uuid)) ?? 0,
            muted: Number(mine.muted) === 1,
            pinned: Number(mine.pinned) === 1,
            admin: Number(mine.admin) === 1,
            // ລົມ 2 ຄົນ ແລ້ວອີກຝ່າຍລາອອກ = ອ່ານໄດ້ ແຕ່ສົ່ງບໍ່ໄດ້
            can_send: chat.kind === chat_1.CHAT_GROUP || people.some((p) => p._uuid !== me && p.working),
            at: last?.createdAt ?? chat.createdAt,
        };
    });
};
exports.presentChats = presentChats;
const presentChat = async (item, me) => (await (0, exports.presentChats)([item], me))[0];
exports.presentChat = presentChat;
/** ຫ້ອງຂອງ 2 ຄົນ (ຄູ່ດຽວກັນມີຫ້ອງດຽວ) */
const directKey = (a, b) => [a, b].sort((x, y) => x - y).join(":");
exports.directKey = directKey;
// ================= ສົ່ງສົດ
/** ໝາຍວ່າໄດ້ຮັບ / ອ່ານຮອດ [id] ແລ້ວ (ບໍ່ຖອຍຫຼັງ) + ບອກຄົນອື່ນໃນຫ້ອງ (✓✓) */
const advance = async (chatId, employeeId, id, read) => {
    const where = { chat_id: chatId, employee_id: employeeId };
    const [[delivered], [seen]] = await Promise.all([
        chat_1.ChatMember.update({ last_delivered_id: id }, { where: { ...where, last_delivered_id: { [sequelize_1.Op.lt]: id } } }),
        read ? chat_1.ChatMember.update({ last_read_id: id }, { where: { ...where, last_read_id: { [sequelize_1.Op.lt]: id } } }) : Promise.resolve([0]),
    ]);
    if (!delivered && !seen)
        return;
    for (const m of await (0, exports.membersOf)(chatId)) {
        (0, chatLine_1.chatTo)(m.employee_id, { type: "receipt", chat_id: chatId, employee_id: employeeId, delivered: id, ...(read ? { read: id } : {}) });
    }
};
exports.advance = advance;
const clock = (seconds) => `${Math.floor((seconds ?? 0) / 60)}:${String((seconds ?? 0) % 60).padStart(2, "0")}`;
/** ຂໍ້ຄວາມສັ້ນໃນແຈ້ງເຕືອນ */
const pushText = (m) => {
    if (m.kind === "image")
        return m.body ? `📷 ${m.body}` : "📷 ຮູບ";
    if (m.kind === "voice")
        return `🎤 ຂໍ້ຄວາມສຽງ (${clock(m.duration)})`;
    if (m.kind === "file")
        return `📎 ${m.original_name ?? "ໄຟລ໌"}`;
    return m.body ?? "";
};
const push = (chat, ids, title, body, messageId) => (0, push_1.sendPush)(ids.map((employee_id) => ({
    employee_id,
    title: title.slice(0, 150),
    body: body.slice(0, PUSH_CHARS),
    data: { id: String(messageId), type: "chat", ref: `chat:${chat._uuid}` },
    tag: `chat:${chat._uuid}`,
})));
/**
 * ຂໍ້ຄວາມໃໝ່ → ທຸກຄົນໃນຫ້ອງ: ສົດທັນທີ (ແອັບເປີດຢູ່) ແລະ ເດັ້ງຂຶ້ນຈໍ (ບໍ່ໄດ້ປິດສຽງ). ຄົນທີ່ອອນໄລນ໌ ລໍ PUSH_WAIT_MS ກ່ອນ —
 * ເປີດຫ້ອງນີ້ຢູ່ ແລະ ອ່ານແລ້ວ = ບໍ່ເດັ້ງ. ບໍ່ throw — ຂໍ້ຄວາມບັນທຶກແລ້ວ
 */
const deliver = async (chat, row, data) => {
    try {
        const members = await (0, exports.membersOf)(chat._uuid);
        const sender = Number(row.employee_id);
        const live = members.filter((m) => (0, chatLine_1.chatTo)(m.employee_id, { type: "message", chat_id: chat._uuid, message: data }) && Number(m.employee_id) !== sender);
        await Promise.all(live.map((m) => (0, exports.advance)(chat._uuid, Number(m.employee_id), row._uuid, false)));
        if (row.kind === "system")
            return;
        const persons = await (0, exports.loadPersons)(members.map((m) => m.employee_id));
        const targets = members.filter((m) => Number(m.employee_id) !== sender && Number(m.muted) !== 1 && persons.get(Number(m.employee_id))?.working).map((m) => Number(m.employee_id));
        const name = (0, exports.fullName)(persons.get(sender));
        const [title, body] = chat.kind === chat_1.CHAT_DIRECT ? [name, pushText(row)] : [chat.name ?? "", `${name}: ${pushText(row)}`];
        const online = new Set(live.map((m) => Number(m.employee_id)));
        void push(chat, targets.filter((id) => !online.has(id)), title, body, row._uuid);
        const waiting = targets.filter((id) => online.has(id));
        if (!waiting.length)
            return;
        setTimeout(async () => {
            try {
                const [rows, still] = await Promise.all([
                    chat_1.ChatMember.findAll({ where: { chat_id: chat._uuid, employee_id: { [sequelize_1.Op.in]: waiting }, last_read_id: { [sequelize_1.Op.lt]: row._uuid }, left_at: null }, attributes: ["employee_id"], raw: true }),
                    chat_1.ChatMessage.count({ where: { _uuid: row._uuid, deleted_at: null } }),
                ]);
                if (still)
                    await push(chat, rows.map((m) => Number(m.employee_id)), title, body, row._uuid);
            }
            catch (error) {
                console.error("❌ chat push:", error);
            }
        }, PUSH_WAIT_MS);
    }
    catch (error) {
        console.error("❌ chat deliver:", error);
    }
};
exports.deliver = deliver;
/** ບັນທຶກຂໍ້ຄວາມ + ໝາຍເປັນອັນລ່າສຸດຂອງຫ້ອງ (ຜູ້ສົ່ງ = ອ່ານແລ້ວ) */
const saveMessage = async (chat, values) => {
    const row = await chat_1.ChatMessage.create({ ...values, chat_id: chat._uuid });
    await Promise.all([
        chat_1.Chat.update({ last_message_id: row._uuid }, { where: { _uuid: chat._uuid, last_message_id: { [sequelize_1.Op.lt]: row._uuid } } }),
        chat_1.ChatMember.update({ last_read_id: row._uuid, last_delivered_id: row._uuid }, { where: { chat_id: chat._uuid, employee_id: values.employee_id, last_read_id: { [sequelize_1.Op.lt]: row._uuid } } }),
    ]);
    return row;
};
exports.saveMessage = saveMessage;
/** ເຫດການໃນກຸ່ມ ເປັນແຖວກາງຈໍ ("ສົມໃຈ ເພີ່ມ ບຸນມີ") — app ແຕ່ງປະໂຫຍກຕາມພາສາ */
const groupEvent = async (chat, by, event) => {
    const row = await (0, exports.saveMessage)(chat, { employee_id: by, kind: "system", body: JSON.stringify(event) });
    const [data] = await (0, exports.presentMessages)([row]);
    await (0, exports.deliver)(chat, row, data);
};
exports.groupEvent = groupEvent;
/** ສະມາຊິກ / ຊື່ກຸ່ມປ່ຽນ → app ໂຫຼດຫ້ອງນີ້ໃໝ່ */
const chatChanged = async (chatId) => {
    for (const m of await (0, exports.membersOf)(chatId))
        (0, chatLine_1.chatTo)(m.employee_id, { type: "chat", chat_id: chatId });
};
exports.chatChanged = chatChanged;
/** ຖືກເພີ່ມເຂົ້າກຸ່ມ → ເດັ້ງຂຶ້ນຈໍ (ເຫດການໃນກຸ່ມບໍ່ເດັ້ງ) */
const pushAdded = (chat, by, ids) => push(chat, ids, chat.name ?? "", `${by} ເພີ່ມທ່ານເຂົ້າກຸ່ມ`, chat.last_message_id);
exports.pushAdded = pushAdded;
// ອອນໄລນ໌ / ອອຟລາຍ → ບອກຄົນທີ່ລົມ 2 ຄົນກັບເຂົາ ແລະ ເປີດແອັບຢູ່
(0, chatLine_1.onPresence)(async (employeeId, online) => {
    try {
        const mine = await chat_1.ChatMember.findAll({ where: { employee_id: employeeId, left_at: null }, attributes: ["chat_id"], raw: true });
        if (!mine.length)
            return;
        const direct = await chat_1.Chat.findAll({ where: { _uuid: { [sequelize_1.Op.in]: mine.map((m) => m.chat_id) }, kind: chat_1.CHAT_DIRECT }, attributes: ["_uuid", "direct_key"], raw: true });
        for (const chat of direct) {
            const peer = String(chat.direct_key).split(":").map(Number).find((id) => id !== Number(employeeId));
            if (peer)
                (0, chatLine_1.chatTo)(peer, { type: "presence", employee_id: Number(employeeId), online });
        }
    }
    catch (error) {
        console.error("❌ chat presence:", error);
    }
});
