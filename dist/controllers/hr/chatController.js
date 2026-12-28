"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.openChatFile = exports.getChatFileLink = exports.getChatFile = exports.deleteChatMessage = exports.typingInChat = exports.readMyChat = exports.sendChatMessage = exports.getChatMessages = exports.leaveGroupChat = exports.setChatAdmin = exports.removeChatMember = exports.addChatMembers = exports.clearMyChat = exports.setChatSettings = exports.renameGroupChat = exports.createGroupChat = exports.openDirectChat = exports.getMyChat = exports.getMyChats = void 0;
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const jwtConfig_1 = require("../../config/jwtConfig");
const chat_1 = require("../../models/chat");
const chatLine_1 = require("../../utils/chatLine");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const appraisalAi_1 = require("./appraisalAi");
const appraisalChat_1 = require("./appraisalChat");
const attendanceController_1 = require("./attendanceController");
const branchView_1 = require("./branchView");
const notificationController_1 = require("./notificationController");
const hrHelpers_1 = require("./hrHelpers");
const chatKit_1 = require("./chatKit");
/**
 * ແຊັດຂອງພະນັກງານ (app → ເມນູ "ແຊັດ", ເວັບ → ຂອງຂ້ອຍ "ແຊັດ" — ຫ້ອງ ແລະ ຂໍ້ຄວາມອັນດຽວກັນ) — ລົມ 2 ຄົນ ແລະ ກຸ່ມ. ທຸກ endpoint ເຫັນສະເພາະຫ້ອງທີ່ຕົນຢູ່; HR / ຜູ້ດູແລລະບົບ ບໍ່ມີໜ້າອ່ານແຊັດຂອງຄົນອື່ນ.
 * - GET /chat/me — ຫ້ອງຂອງຂ້ອຍ (ປັກໝຸດກ່ອນ, ລ່າສຸດກ່ອນ) + unread ລວມ; ນັບວ່າ "ໄດ້ຮັບແລ້ວ" ທຸກຂໍ້ຄວາມ
 * - POST /chat/me/direct { employee_id } — ເປີດຫ້ອງກັບຄົນນີ້ (ມີແລ້ວ = ອັນເກົ່າ)
 * - POST /chat/me/group { name, member_ids } — ສ້າງກຸ່ມ (ຜູ້ສ້າງ = ຜູ້ດູແລ)
 * - GET / PUT { name } / DELETE /chat/me/:id — ຫ້ອງ + ສະມາຊິກ / ປ່ຽນຊື່ກຸ່ມ / ລຶບແຊັດຂອງຕົນເອງ (ຄົນອື່ນຍັງເຫັນ)
 * - GET /chat/me/:id/messages?before=&limit= — ເກົ່າ → ໃໝ່; POST (JSON ຫຼື multipart field "file") — ສົ່ງ
 * - PUT /chat/me/:id/read { message_id }, POST /chat/me/:id/typing, PUT /chat/me/:id/settings { muted?, pinned? }
 * - POST /chat/me/:id/members { member_ids }, PUT /chat/me/:id/members/:employee { admin }, DELETE …/members/:employee, POST /chat/me/:id/leave
 * - DELETE /chat/me/message/:id — ລຶບໃຫ້ທຸກຄົນ (ຂອງຕົນເອງ ຫຼື ຜູ້ດູແລກຸ່ມ)
 * - GET /chat/me/file/:id (id ຂອງຂໍ້ຄວາມ), …/link → GET /chat/file/open/:token
 * ຄຳຕອບບໍ່ໃສ່ຂໍ້ຄວາມຂອງຄົນໃນຟີວ `message` (app ເອົາຟີວນັ້ນໄປແປພາສາ). ຂໍ້ຄວາມສົດ = `event: chat` ຂອງ /notification/me/stream
 */
const MAX_TEXT = 4000;
const MAX_NAME = 100;
const MAX_MEMBERS = 256;
const PAGE = 40;
const MAX_PAGE = 100;
const FILE_LINK_TTL = "10m";
const fileLinkSecret = () => (0, crypto_1.createHmac)("sha256", jwtConfig_1.adminJwtConfig.secret).update("chat-file-link").digest("hex");
/** ພະນັກງານທີ່ເອີ້ນ + ຈັບ ChatError ເປັນ 4xx */
const asMe = (label, run) => async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self)
            throw new chatKit_1.ChatError(self.message, self.code);
        await run(req, res, Number(self.employee._uuid));
    }
    catch (error) {
        if (error instanceof chatKit_1.ChatError)
            res.status(error.code).json({ message: error.message });
        else
            (0, bansiHelpers_1.sendError)(res, error, label);
    }
};
/** ID ໃນ URL (base64) → ເລກ; ຜິດຮູບແບບ = 0 (ຕອບ 404) */
const idOf = (value) => {
    try {
        const id = Number(atob(value));
        return Number.isInteger(id) && id > 0 ? id : 0;
    }
    catch {
        return 0;
    }
};
const idsOf = (value, me) => [...new Set((Array.isArray(value) ? value : []).map(Number))].filter((id) => Number.isInteger(id) && id > 0 && id !== me);
const nameOf = (value) => {
    const name = String(value ?? "").trim();
    if (!name)
        throw new chatKit_1.ChatError("ກະລຸນາໃສ່ຊື່ກຸ່ມ");
    if (name.length > MAX_NAME)
        throw new chatKit_1.ChatError(`ຊື່ກຸ່ມຍາວໄດ້ບໍ່ເກີນ ${MAX_NAME} ຕົວອັກສອນ`);
    return name;
};
/** ຄົນທີ່ຂ້ອຍເລືອກລົມນຳໄດ້: ເຮັດວຽກຢູ່ ແລະ ເຫັນໃນໜ້າທີມງານ (ສາຂາໃຜສາຂາມັນ + ຫົວໜ້າສາຍງານ) — ມີຄົນໃດບໍ່ໄດ້ = error */
const reachable = async (me, ids) => {
    const [{ see }, persons] = await Promise.all([(0, branchView_1.peopleFor)(me), (0, chatKit_1.loadPersons)(ids)]);
    if (ids.some((id) => !persons.get(id)?.working || (see && !see.has(id))))
        throw new chatKit_1.ChatError("ເລືອກພະນັກງານຄົນນີ້ບໍ່ໄດ້", 404);
    return persons;
};
const myGroup = async (chatId, me, needAdmin = true) => {
    const item = await (0, chatKit_1.myChat)(chatId, me);
    if (item.chat.kind !== chat_1.CHAT_GROUP)
        throw new chatKit_1.ChatError("ໃຊ້ໄດ້ສະເພາະກຸ່ມ");
    if (needAdmin && Number(item.mine.admin) !== 1)
        throw new chatKit_1.ChatError("ສະເພາະຜູ້ດູແລກຸ່ມ", 403);
    return item;
};
// ================= ຫ້ອງລົມ
exports.getMyChats = asMe("Error getting chats", async (_req, res, me) => {
    const members = await chat_1.ChatMember.findAll({ where: { employee_id: me, left_at: null } });
    const chats = new Map((members.length ? await chat_1.Chat.findAll({ where: { _uuid: { [sequelize_1.Op.in]: members.map((m) => m.chat_id) } } }) : []).map((c) => [Number(c._uuid), c]));
    const items = members.flatMap((mine) => {
        const chat = chats.get(Number(mine.chat_id));
        // ລົມ 2 ຄົນ ທີ່ຍັງບໍ່ມີຂໍ້ຄວາມ / ລຶບໄປແລ້ວ = ບໍ່ຂຶ້ນລາຍການ ຈົນກວ່າມີຂໍ້ຄວາມໃໝ່
        return chat && (chat.kind === chat_1.CHAT_GROUP || Number(chat.last_message_id) > Number(mine.visible_from)) ? [{ chat, mine }] : [];
    });
    const data = (await (0, chatKit_1.presentChats)(items, me)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || +new Date(b.at) - +new Date(a.at));
    res.status(200).json({ data, unread: data.reduce((sum, c) => sum + c.unread, 0) });
    // ເປີດແອັບແລ້ວ = ໄດ້ຮັບຂໍ້ຄວາມທັງໝົດແລ້ວ (✓✓ ຂອງຜູ້ສົ່ງ)
    for (const { chat, mine } of items) {
        if (Number(mine.last_delivered_id) < Number(chat.last_message_id)) {
            (0, chatKit_1.advance)(chat._uuid, me, chat.last_message_id, false).catch((error) => console.error("❌ chat delivered:", error));
        }
    }
});
exports.getMyChat = asMe("Error getting chat", async (req, res, me) => {
    res.status(200).json({ data: await (0, chatKit_1.presentChat)(await (0, chatKit_1.myChat)(idOf(req.params.id), me), me) });
});
exports.openDirectChat = asMe("Error opening chat", async (req, res, me) => {
    const other = Number(req.body?.employee_id);
    if (!Number.isInteger(other) || other <= 0 || other === me)
        throw new chatKit_1.ChatError("ກະລຸນາເລືອກຄົນທີ່ຈະລົມນຳ");
    const direct_key = (0, chatKit_1.directKey)(me, other);
    let chat = await chat_1.Chat.findOne({ where: { direct_key } });
    if (!chat) {
        await reachable(me, [other]);
        try {
            chat = await database_1.default.transaction(async (transaction) => {
                const created = await chat_1.Chat.create({ kind: chat_1.CHAT_DIRECT, direct_key, created_by: me }, { transaction });
                await chat_1.ChatMember.bulkCreate([me, other].map((employee_id) => ({ chat_id: created._uuid, employee_id })), { transaction });
                return created;
            });
        }
        catch (error) {
            // ທັງສອງຝ່າຍກົດພ້ອມກັນ — ໃຊ້ຫ້ອງທີ່ອີກຝ່າຍສ້າງ
            if (!(error instanceof sequelize_1.UniqueConstraintError))
                throw error;
            chat = await chat_1.Chat.findOne({ where: { direct_key } });
        }
    }
    res.status(200).json({ data: await (0, chatKit_1.presentChat)(await (0, chatKit_1.myChat)(chat?._uuid ?? 0, me), me) });
});
exports.createGroupChat = asMe("Error creating group", async (req, res, me) => {
    const name = nameOf(req.body?.name);
    const ids = idsOf(req.body?.member_ids, me);
    if (!ids.length)
        throw new chatKit_1.ChatError("ກະລຸນາເລືອກສະມາຊິກຢ່າງໜ້ອຍ 1 ຄົນ");
    if (ids.length + 1 > MAX_MEMBERS)
        throw new chatKit_1.ChatError(`ກຸ່ມມີໄດ້ບໍ່ເກີນ ${MAX_MEMBERS} ຄົນ`);
    await reachable(me, ids);
    const chat = await database_1.default.transaction(async (transaction) => {
        const created = await chat_1.Chat.create({ kind: chat_1.CHAT_GROUP, name, created_by: me }, { transaction });
        await chat_1.ChatMember.bulkCreate([me, ...ids].map((employee_id) => ({ chat_id: created._uuid, employee_id, admin: employee_id === me ? 1 : 0 })), { transaction });
        return created;
    });
    await (0, chatKit_1.groupEvent)(chat, me, { e: "created", name });
    const item = await (0, chatKit_1.myChat)(chat._uuid, me);
    const by = (0, chatKit_1.fullName)((await (0, chatKit_1.loadPersons)([me])).get(me));
    void (0, chatKit_1.pushAdded)(item.chat, by, ids);
    res.status(201).json({ data: await (0, chatKit_1.presentChat)(item, me) });
});
exports.renameGroupChat = asMe("Error renaming group", async (req, res, me) => {
    const name = nameOf(req.body?.name);
    const { chat, mine } = await myGroup(idOf(req.params.id), me);
    if (name !== chat.name) {
        await chat.update({ name });
        await (0, chatKit_1.groupEvent)(chat, me, { e: "renamed", name });
        await (0, chatKit_1.chatChanged)(chat._uuid);
    }
    res.status(200).json({ data: await (0, chatKit_1.presentChat)({ chat, mine }, me) });
});
exports.setChatSettings = asMe("Error saving chat settings", async (req, res, me) => {
    const { chat, mine } = await (0, chatKit_1.myChat)(idOf(req.params.id), me);
    const values = Object.fromEntries(["muted", "pinned"].filter((key) => typeof req.body?.[key] === "boolean").map((key) => [key, req.body[key] ? 1 : 0]));
    if (Object.keys(values).length)
        await mine.update(values);
    res.status(200).json({ data: await (0, chatKit_1.presentChat)({ chat, mine }, me) });
});
/** ລຶບແຊັດຂອງຕົນເອງ — ຂໍ້ຄວາມເກົ່າບໍ່ເຫັນອີກ (ຄົນອື່ນຍັງເຫັນ); ກຸ່ມ = ຍັງຢູ່ໃນກຸ່ມ */
exports.clearMyChat = asMe("Error clearing chat", async (req, res, me) => {
    const { chat, mine } = await (0, chatKit_1.myChat)(idOf(req.params.id), me);
    const last = Number(chat.last_message_id);
    await mine.update({ visible_from: last, last_read_id: Math.max(last, mine.last_read_id), last_delivered_id: Math.max(last, mine.last_delivered_id), pinned: 0 });
    res.status(200).json({ message: "ລຶບແຊັດແລ້ວ" });
});
// ================= ສະມາຊິກກຸ່ມ
exports.addChatMembers = asMe("Error adding members", async (req, res, me) => {
    const { chat, mine } = await myGroup(idOf(req.params.id), me);
    const rows = await chat_1.ChatMember.findAll({ where: { chat_id: chat._uuid } });
    const inside = new Set(rows.filter((m) => !m.left_at).map((m) => Number(m.employee_id)));
    const ids = idsOf(req.body?.member_ids, me).filter((id) => !inside.has(id));
    if (!ids.length)
        throw new chatKit_1.ChatError("ກະລຸນາເລືອກສະມາຊິກຢ່າງໜ້ອຍ 1 ຄົນ");
    if (inside.size + ids.length > MAX_MEMBERS)
        throw new chatKit_1.ChatError(`ກຸ່ມມີໄດ້ບໍ່ເກີນ ${MAX_MEMBERS} ຄົນ`);
    const persons = await reachable(me, ids);
    // ຄົນໃໝ່ເຫັນສະເພາະຂໍ້ຄວາມຕັ້ງແຕ່ຕອນເຂົ້າ
    const last = Number(chat.last_message_id);
    const fresh = { visible_from: last, last_read_id: last, last_delivered_id: last, admin: 0, muted: 0, pinned: 0, left_at: null };
    const before = new Set(rows.map((m) => Number(m.employee_id)));
    await database_1.default.transaction(async (transaction) => {
        await chat_1.ChatMember.update(fresh, { where: { chat_id: chat._uuid, employee_id: { [sequelize_1.Op.in]: ids } }, transaction });
        await chat_1.ChatMember.bulkCreate(ids.filter((id) => !before.has(id)).map((employee_id) => ({ ...fresh, chat_id: chat._uuid, employee_id })), { transaction });
    });
    await (0, chatKit_1.groupEvent)(chat, me, { e: "added", who: ids.map((id) => persons.get(id)).map(({ _uuid, first_name, last_name }) => ({ _uuid, first_name, last_name })) });
    await (0, chatKit_1.chatChanged)(chat._uuid);
    void (0, chatKit_1.pushAdded)(chat, (0, chatKit_1.fullName)((await (0, chatKit_1.loadPersons)([me])).get(me)), ids);
    res.status(200).json({ data: await (0, chatKit_1.presentChat)({ chat, mine }, me) });
});
const otherMember = async (chat, req, me) => {
    const id = idOf(req.params.employee);
    const row = id && id !== me ? await chat_1.ChatMember.findOne({ where: { chat_id: chat._uuid, employee_id: id, left_at: null } }) : null;
    if (!row)
        throw new chatKit_1.ChatError("ບໍ່ພົບສະມາຊິກຄົນນີ້ໃນກຸ່ມ", 404);
    const person = (await (0, chatKit_1.loadPersons)([id])).get(id);
    return { row, who: [{ _uuid: id, first_name: person?.first_name ?? "", last_name: person?.last_name ?? null }] };
};
exports.removeChatMember = asMe("Error removing member", async (req, res, me) => {
    const { chat, mine } = await myGroup(idOf(req.params.id), me);
    const { row, who } = await otherMember(chat, req, me);
    await row.update({ left_at: new Date(), admin: 0 });
    (0, chatLine_1.chatTo)(row.employee_id, { type: "removed", chat_id: chat._uuid });
    await (0, chatKit_1.groupEvent)(chat, me, { e: "removed", who });
    await (0, chatKit_1.chatChanged)(chat._uuid);
    res.status(200).json({ data: await (0, chatKit_1.presentChat)({ chat, mine }, me) });
});
exports.setChatAdmin = asMe("Error changing group admin", async (req, res, me) => {
    const { chat, mine } = await myGroup(idOf(req.params.id), me);
    const { row, who } = await otherMember(chat, req, me);
    const admin = req.body?.admin === true ? 1 : 0;
    if (Number(row.admin) !== admin) {
        await row.update({ admin });
        if (admin)
            await (0, chatKit_1.groupEvent)(chat, me, { e: "admin", who });
        await (0, chatKit_1.chatChanged)(chat._uuid);
    }
    res.status(200).json({ data: await (0, chatKit_1.presentChat)({ chat, mine }, me) });
});
exports.leaveGroupChat = asMe("Error leaving group", async (req, res, me) => {
    const { chat, mine } = await myGroup(idOf(req.params.id), me, false);
    await mine.update({ left_at: new Date(), admin: 0 });
    await (0, chatKit_1.groupEvent)(chat, me, { e: "left" });
    const rest = await (0, chatKit_1.membersOf)(chat._uuid);
    // ຜູ້ດູແລຄົນສຸດທ້າຍອອກ = ຄົນທີ່ຢູ່ດົນສຸດ ເປັນຜູ້ດູແລແທນ
    if (rest.length && !rest.some((m) => Number(m.admin) === 1))
        await rest[0].update({ admin: 1 });
    await (0, chatKit_1.chatChanged)(chat._uuid);
    // ເຄື່ອງອື່ນຂອງຕົນເອງ
    (0, chatLine_1.chatTo)(me, { type: "removed", chat_id: chat._uuid });
    res.status(200).json({ message: "ອອກຈາກກຸ່ມແລ້ວ" });
});
// ================= ຂໍ້ຄວາມ
exports.getChatMessages = asMe("Error getting messages", async (req, res, me) => {
    const { chat, mine } = await (0, chatKit_1.myChat)(idOf(req.params.id), me);
    const before = Number(req.query.before) || 0;
    const limit = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(req.query.limit)) || PAGE));
    const rows = await chat_1.ChatMessage.findAll({
        where: { chat_id: chat._uuid, _uuid: { [sequelize_1.Op.gt]: mine.visible_from, ...(before > 0 ? { [sequelize_1.Op.lt]: before } : {}) } },
        order: [["_uuid", "DESC"]],
        limit: limit + 1,
    });
    const page = rows.slice(0, limit).reverse();
    res.status(200).json({ data: await (0, chatKit_1.presentMessages)(page), more: rows.length > limit });
});
const whole = (value, max) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n > 0 ? Math.min(n, max) : null;
};
/**
 * ຫ້ອງຂອງພະນັກງານກັບຜູ້ປະເມີນ: ຂໍ້ຄວາມທຳອິດ → ແຈ້ງທັງສອງຝ່າຍວ່າ AI ຈະອ່ານຫ້ອງນີ້ປະກອບການປະເມີນ ແລະ ເລີ່ມນັບຈາກນັ້ນ (ຂໍ້ຄວາມກ່ອນແຈ້ງ
 * ບໍ່ອ່ານ). app ລຸ້ນເກົ່າບໍ່ມີແຖບບອກໃນຫ້ອງ — ແຈ້ງເຕືອນໄປຮອດຄືກັນ. ບໍ່ throw — ຂໍ້ຄວາມສົ່ງແລ້ວ
 */
const startAiReading = async (chat, row) => {
    try {
        if (chat.kind !== chat_1.CHAT_DIRECT || chat.ai_after !== null || !(0, appraisalAi_1.appraisalAiEnabled)())
            return;
        const ids = (await (0, chatKit_1.membersOf)(chat._uuid)).map((m) => Number(m.employee_id));
        if (ids.length !== 2 || !(await (0, appraisalChat_1.isReviewPair)(ids[0], ids[1])))
            return;
        const [started] = await chat_1.Chat.update({ ai_after: row._uuid }, { where: { _uuid: chat._uuid, ai_after: null } });
        if (!started)
            return;
        const persons = await (0, chatKit_1.loadPersons)(ids);
        await (0, notificationController_1.notify)(ids.map((employee_id) => ({
            employee_id,
            type: "chat",
            title: `ແຊັດກັບ ${(0, chatKit_1.fullName)(persons.get(ids.find((id) => id !== employee_id)))}`,
            body: "ນັບແຕ່ນີ້ ຂໍ້ຄວາມໃນຫ້ອງນີ້ AI ອ່ານໄດ້ ເພື່ອຊ່ວຍວິເຄາະການປະເມີນຜົນງານ. ແຊັດກັບຄົນອື່ນ ແລະ ກຸ່ມ AI ບໍ່ອ່ານ",
            ref: `chat:${chat._uuid}`,
            push: true,
        })));
        await (0, chatKit_1.chatChanged)(chat._uuid);
    }
    catch (error) {
        console.error("❌ chat ai notice:", error);
    }
};
exports.sendChatMessage = asMe("Error sending message", async (req, res, me) => {
    const file = req.file;
    let kept = false;
    try {
        const item = await (0, chatKit_1.myChat)(idOf(req.params.id), me);
        const { chat, mine } = item;
        const body = String(req.body?.body ?? "").trim();
        if (!file && !body)
            throw new chatKit_1.ChatError("ກະລຸນາພິມຂໍ້ຄວາມ");
        if (body.length > MAX_TEXT)
            throw new chatKit_1.ChatError(`ຂໍ້ຄວາມຍາວໄດ້ບໍ່ເກີນ ${MAX_TEXT} ຕົວອັກສອນ`);
        const members = await (0, chatKit_1.membersOf)(chat._uuid);
        if (chat.kind === chat_1.CHAT_DIRECT) {
            const other = members.find((m) => Number(m.employee_id) !== me);
            if (!other || !(await (0, chatKit_1.loadPersons)([other.employee_id])).get(Number(other.employee_id))?.working)
                throw new chatKit_1.ChatError("ພະນັກງານຄົນນີ້ບໍ່ໄດ້ເຮັດວຽກຢູ່ແລ້ວ — ສົ່ງຂໍ້ຄວາມບໍ່ໄດ້");
        }
        const client_id = String(req.body?.client_id ?? "").trim().slice(0, 40) || null;
        const replyId = Number(req.body?.reply_to_id) || 0;
        const reply = replyId > Number(mine.visible_from)
            ? await chat_1.ChatMessage.findOne({ where: { _uuid: replyId, chat_id: chat._uuid, kind: { [sequelize_1.Op.ne]: "system" } }, attributes: ["_uuid"] })
            : null;
        const name = file ? (0, hrHelpers_1.originalNameOf)(file) : "";
        const kind = !file ? "text"
            : req.body?.kind === "voice" && hrHelpers_1.CHAT_VOICE.test(name) ? "voice"
                : req.body?.kind === "image" && hrHelpers_1.CHAT_IMAGE.test(name) ? "image"
                    : "file";
        let row;
        try {
            row = await (0, chatKit_1.saveMessage)(chat, {
                employee_id: me,
                kind,
                body: body || null,
                client_id,
                reply_to_id: reply?._uuid ?? null,
                ...(file ? {
                    file_name: file.filename,
                    original_name: name.slice(-255),
                    mime_type: file.mimetype.slice(0, 100),
                    file_size: file.size,
                    width: kind === "image" ? whole(req.body?.width, 20000) : null,
                    height: kind === "image" ? whole(req.body?.height, 20000) : null,
                    duration: kind === "voice" ? whole(req.body?.duration, 3600) : null,
                } : {}),
            });
            kept = true;
        }
        catch (error) {
            // ສົ່ງຊ້ຳ (ເນັດຫຼຸດກ່ອນໄດ້ຄຳຕອບ) — ຄືນຂໍ້ຄວາມທີ່ບັນທຶກໄວ້ແລ້ວ
            if (!(error instanceof sequelize_1.UniqueConstraintError) || !client_id)
                throw error;
            const saved = await chat_1.ChatMessage.findOne({ where: { chat_id: chat._uuid, employee_id: me, client_id } });
            if (!saved)
                throw error;
            res.status(200).json({ data: (await (0, chatKit_1.presentMessages)([saved]))[0] });
            return;
        }
        const [data] = await (0, chatKit_1.presentMessages)([row]);
        res.status(201).json({ data });
        await (0, chatKit_1.deliver)(chat, row, data);
        await startAiReading(chat, row);
    }
    finally {
        if (file && !kept)
            (0, hrHelpers_1.removeQuietly)(file.path);
    }
});
exports.readMyChat = asMe("Error reading chat", async (req, res, me) => {
    const { chat } = await (0, chatKit_1.myChat)(idOf(req.params.id), me);
    const id = Math.min(Number(req.body?.message_id) || 0, Number(chat.last_message_id));
    if (id > 0)
        await (0, chatKit_1.advance)(chat._uuid, me, id, true);
    res.status(200).json({ message: "ອ່ານແລ້ວ" });
});
exports.typingInChat = asMe("Error sending typing", async (req, res, me) => {
    const { chat } = await (0, chatKit_1.myChat)(idOf(req.params.id), me);
    for (const m of await (0, chatKit_1.membersOf)(chat._uuid)) {
        if (Number(m.employee_id) !== me)
            (0, chatLine_1.chatTo)(m.employee_id, { type: "typing", chat_id: chat._uuid, employee_id: me });
    }
    res.status(200).json({});
});
exports.deleteChatMessage = asMe("Error deleting message", async (req, res, me) => {
    const row = await chat_1.ChatMessage.findByPk(idOf(req.params.id));
    if (!row || row.kind === "system")
        throw new chatKit_1.ChatError("ບໍ່ພົບຂໍ້ຄວາມນີ້", 404);
    const { mine } = await (0, chatKit_1.myChat)(row.chat_id, me);
    if (Number(row._uuid) <= Number(mine.visible_from))
        throw new chatKit_1.ChatError("ບໍ່ພົບຂໍ້ຄວາມນີ້", 404);
    if (Number(row.employee_id) !== me && Number(mine.admin) !== 1)
        throw new chatKit_1.ChatError("ລຶບໄດ້ສະເພາະຂໍ້ຄວາມຂອງຕົນເອງ", 403);
    if (!row.deleted_at) {
        const file = row.file_name;
        await row.update({ deleted_at: new Date(), body: null, file_name: null, original_name: null, mime_type: null, file_size: null, width: null, height: null, duration: null });
        if (file)
            (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.CHAT_FILE_DIR, path_1.default.basename(file)));
        for (const m of await (0, chatKit_1.membersOf)(row.chat_id))
            (0, chatLine_1.chatTo)(m.employee_id, { type: "deleted", chat_id: row.chat_id, message_id: row._uuid });
    }
    res.status(200).json({ data: (await (0, chatKit_1.presentMessages)([row]))[0] });
});
// ================= ໄຟລ໌
/** ໄຟລ໌ຂອງຂໍ້ຄວາມທີ່ຂ້ອຍເຫັນໄດ້ — ບໍ່ໄດ້ຢູ່ໃນຫ້ອງ / ລຶບແລ້ວ = 404 */
const myFile = async (req, me) => {
    const row = await chat_1.ChatMessage.findByPk(idOf(req.params.id));
    if (!row?.file_name)
        throw new chatKit_1.ChatError("ບໍ່ພົບໄຟລ໌", 404);
    const { mine } = await (0, chatKit_1.myChat)(row.chat_id, me);
    if (Number(row._uuid) <= Number(mine.visible_from))
        throw new chatKit_1.ChatError("ບໍ່ພົບໄຟລ໌", 404);
    return row;
};
const sendFile = (res, row) => {
    const filePath = row?.file_name && path_1.default.join(hrHelpers_1.CHAT_FILE_DIR, path_1.default.basename(row.file_name));
    if (!row || !filePath || !fs_1.default.existsSync(filePath))
        throw new chatKit_1.ChatError("ບໍ່ພົບໄຟລ໌", 404);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(row.original_name ?? "file")}`);
    res.sendFile(filePath);
};
exports.getChatFile = asMe("Error getting chat file", async (req, res, me) => sendFile(res, await myFile(req, me)));
/** ລິ້ງຊົ່ວຄາວເປີດໄຟລ໌ໃນ browser ຂອງມືຖື — path ຕໍ່ຈາກ /api */
exports.getChatFileLink = asMe("Error creating chat file link", async (req, res, me) => {
    const row = await myFile(req, me);
    const token = jsonwebtoken_1.default.sign({ file: row._uuid }, fileLinkSecret(), { algorithm: "HS256", expiresIn: FILE_LINK_TTL });
    res.status(200).json({ url: `/chat/file/open/${token}` });
});
/** GET /chat/file/open/:token — public (ຢູ່ເທິງ verifyToken), ໃຊ້ໄດ້ພາຍໃນ FILE_LINK_TTL */
const openChatFile = async (req, res) => {
    try {
        let id;
        try {
            id = Number(jsonwebtoken_1.default.verify(req.params.token, fileLinkSecret(), { algorithms: ["HS256"] }).file);
        }
        catch {
            throw new chatKit_1.ChatError("ລິ້ງໝົດອາຍຸແລ້ວ — ກົດເປີດໄຟລ໌ໃນແອັບອີກຄັ້ງ", 401);
        }
        sendFile(res, await chat_1.ChatMessage.findByPk(id));
    }
    catch (error) {
        if (error instanceof chatKit_1.ChatError)
            res.status(error.code).json({ message: error.message });
        else
            (0, bansiHelpers_1.sendError)(res, error, "Error opening chat file");
    }
};
exports.openChatFile = openChatFile;
