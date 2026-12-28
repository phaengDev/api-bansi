import { createHmac } from "crypto";
import fs from "fs";
import path from "path";
import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { Op, UniqueConstraintError } from "sequelize";
import sequelize from "../../config/database";
import { adminJwtConfig } from "../../config/jwtConfig";
import { CHAT_DIRECT, CHAT_GROUP, Chat, ChatMember, ChatMessage } from "../../models/chat";
import { chatTo } from "../../utils/chatLine";
import { sendError } from "../bansi/bansiHelpers";
import { appraisalAiEnabled } from "./appraisalAi";
import { isReviewPair } from "./appraisalChat";
import { selfEmployee } from "./attendanceController";
import { peopleFor } from "./branchView";
import { notify } from "./notificationController";
import { CHAT_FILE_DIR, CHAT_IMAGE, CHAT_VOICE, originalNameOf, removeQuietly } from "./hrHelpers";
import {
  ChatError, Mine, advance, chatChanged, deliver, directKey, fullName, groupEvent, loadPersons, membersOf, myChat, presentChat,
  presentChats, presentMessages, pushAdded, saveMessage,
} from "./chatKit";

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
const fileLinkSecret = () => createHmac("sha256", adminJwtConfig.secret).update("chat-file-link").digest("hex");

/** ພະນັກງານທີ່ເອີ້ນ + ຈັບ ChatError ເປັນ 4xx */
const asMe = (label: string, run: (req: Request<any>, res: Response, me: number) => Promise<void>) => async (req: Request<any>, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) throw new ChatError(self.message, self.code);
    await run(req, res, Number(self.employee._uuid));
  } catch (error) {
    if (error instanceof ChatError) res.status(error.code).json({ message: error.message });
    else sendError(res, error, label);
  }
};

/** ID ໃນ URL (base64) → ເລກ; ຜິດຮູບແບບ = 0 (ຕອບ 404) */
const idOf = (value: string) => {
  try {
    const id = Number(atob(value));
    return Number.isInteger(id) && id > 0 ? id : 0;
  } catch {
    return 0;
  }
};

const idsOf = (value: unknown, me: number) =>
  [...new Set((Array.isArray(value) ? value : []).map(Number))].filter((id) => Number.isInteger(id) && id > 0 && id !== me);

const nameOf = (value: unknown) => {
  const name = String(value ?? "").trim();
  if (!name) throw new ChatError("ກະລຸນາໃສ່ຊື່ກຸ່ມ");
  if (name.length > MAX_NAME) throw new ChatError(`ຊື່ກຸ່ມຍາວໄດ້ບໍ່ເກີນ ${MAX_NAME} ຕົວອັກສອນ`);
  return name;
};

/** ຄົນທີ່ຂ້ອຍເລືອກລົມນຳໄດ້: ເຮັດວຽກຢູ່ ແລະ ເຫັນໃນໜ້າທີມງານ (ສາຂາໃຜສາຂາມັນ + ຫົວໜ້າສາຍງານ) — ມີຄົນໃດບໍ່ໄດ້ = error */
const reachable = async (me: number, ids: number[]) => {
  const [{ see }, persons] = await Promise.all([peopleFor(me), loadPersons(ids)]);
  if (ids.some((id) => !persons.get(id)?.working || (see && !see.has(id)))) throw new ChatError("ເລືອກພະນັກງານຄົນນີ້ບໍ່ໄດ້", 404);
  return persons;
};

const myGroup = async (chatId: number, me: number, needAdmin = true): Promise<Mine> => {
  const item = await myChat(chatId, me);
  if (item.chat.kind !== CHAT_GROUP) throw new ChatError("ໃຊ້ໄດ້ສະເພາະກຸ່ມ");
  if (needAdmin && Number(item.mine.admin) !== 1) throw new ChatError("ສະເພາະຜູ້ດູແລກຸ່ມ", 403);
  return item;
};

// ================= ຫ້ອງລົມ

export const getMyChats = asMe("Error getting chats", async (_req, res, me) => {
  const members = await ChatMember.findAll({ where: { employee_id: me, left_at: null } });
  const chats = new Map((members.length ? await Chat.findAll({ where: { _uuid: { [Op.in]: members.map((m) => m.chat_id) } } }) : []).map((c) => [Number(c._uuid), c]));
  const items = members.flatMap((mine) => {
    const chat = chats.get(Number(mine.chat_id));
    // ລົມ 2 ຄົນ ທີ່ຍັງບໍ່ມີຂໍ້ຄວາມ / ລຶບໄປແລ້ວ = ບໍ່ຂຶ້ນລາຍການ ຈົນກວ່າມີຂໍ້ຄວາມໃໝ່
    return chat && (chat.kind === CHAT_GROUP || Number(chat.last_message_id) > Number(mine.visible_from)) ? [{ chat, mine }] : [];
  });
  const data = (await presentChats(items, me)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || +new Date(b.at) - +new Date(a.at));
  res.status(200).json({ data, unread: data.reduce((sum, c) => sum + c.unread, 0) });
  // ເປີດແອັບແລ້ວ = ໄດ້ຮັບຂໍ້ຄວາມທັງໝົດແລ້ວ (✓✓ ຂອງຜູ້ສົ່ງ)
  for (const { chat, mine } of items) {
    if (Number(mine.last_delivered_id) < Number(chat.last_message_id)) {
      advance(chat._uuid, me, chat.last_message_id, false).catch((error) => console.error("❌ chat delivered:", error));
    }
  }
});

export const getMyChat = asMe("Error getting chat", async (req, res, me) => {
  res.status(200).json({ data: await presentChat(await myChat(idOf(req.params.id), me), me) });
});

export const openDirectChat = asMe("Error opening chat", async (req, res, me) => {
  const other = Number(req.body?.employee_id);
  if (!Number.isInteger(other) || other <= 0 || other === me) throw new ChatError("ກະລຸນາເລືອກຄົນທີ່ຈະລົມນຳ");
  const direct_key = directKey(me, other);
  let chat = await Chat.findOne({ where: { direct_key } });
  if (!chat) {
    await reachable(me, [other]);
    try {
      chat = await sequelize.transaction(async (transaction) => {
        const created = await Chat.create({ kind: CHAT_DIRECT, direct_key, created_by: me }, { transaction });
        await ChatMember.bulkCreate([me, other].map((employee_id) => ({ chat_id: created._uuid, employee_id })), { transaction });
        return created;
      });
    } catch (error) {
      // ທັງສອງຝ່າຍກົດພ້ອມກັນ — ໃຊ້ຫ້ອງທີ່ອີກຝ່າຍສ້າງ
      if (!(error instanceof UniqueConstraintError)) throw error;
      chat = await Chat.findOne({ where: { direct_key } });
    }
  }
  res.status(200).json({ data: await presentChat(await myChat(chat?._uuid ?? 0, me), me) });
});

export const createGroupChat = asMe("Error creating group", async (req, res, me) => {
  const name = nameOf(req.body?.name);
  const ids = idsOf(req.body?.member_ids, me);
  if (!ids.length) throw new ChatError("ກະລຸນາເລືອກສະມາຊິກຢ່າງໜ້ອຍ 1 ຄົນ");
  if (ids.length + 1 > MAX_MEMBERS) throw new ChatError(`ກຸ່ມມີໄດ້ບໍ່ເກີນ ${MAX_MEMBERS} ຄົນ`);
  await reachable(me, ids);
  const chat = await sequelize.transaction(async (transaction) => {
    const created = await Chat.create({ kind: CHAT_GROUP, name, created_by: me }, { transaction });
    await ChatMember.bulkCreate([me, ...ids].map((employee_id) => ({ chat_id: created._uuid, employee_id, admin: employee_id === me ? 1 : 0 })), { transaction });
    return created;
  });
  await groupEvent(chat, me, { e: "created", name });
  const item = await myChat(chat._uuid, me);
  const by = fullName((await loadPersons([me])).get(me));
  void pushAdded(item.chat, by, ids);
  res.status(201).json({ data: await presentChat(item, me) });
});

export const renameGroupChat = asMe("Error renaming group", async (req, res, me) => {
  const name = nameOf(req.body?.name);
  const { chat, mine } = await myGroup(idOf(req.params.id), me);
  if (name !== chat.name) {
    await chat.update({ name });
    await groupEvent(chat, me, { e: "renamed", name });
    await chatChanged(chat._uuid);
  }
  res.status(200).json({ data: await presentChat({ chat, mine }, me) });
});

export const setChatSettings = asMe("Error saving chat settings", async (req, res, me) => {
  const { chat, mine } = await myChat(idOf(req.params.id), me);
  const values = Object.fromEntries(["muted", "pinned"].filter((key) => typeof req.body?.[key] === "boolean").map((key) => [key, req.body[key] ? 1 : 0]));
  if (Object.keys(values).length) await mine.update(values);
  res.status(200).json({ data: await presentChat({ chat, mine }, me) });
});

/** ລຶບແຊັດຂອງຕົນເອງ — ຂໍ້ຄວາມເກົ່າບໍ່ເຫັນອີກ (ຄົນອື່ນຍັງເຫັນ); ກຸ່ມ = ຍັງຢູ່ໃນກຸ່ມ */
export const clearMyChat = asMe("Error clearing chat", async (req, res, me) => {
  const { chat, mine } = await myChat(idOf(req.params.id), me);
  const last = Number(chat.last_message_id);
  await mine.update({ visible_from: last, last_read_id: Math.max(last, mine.last_read_id), last_delivered_id: Math.max(last, mine.last_delivered_id), pinned: 0 });
  res.status(200).json({ message: "ລຶບແຊັດແລ້ວ" });
});

// ================= ສະມາຊິກກຸ່ມ

export const addChatMembers = asMe("Error adding members", async (req, res, me) => {
  const { chat, mine } = await myGroup(idOf(req.params.id), me);
  const rows = await ChatMember.findAll({ where: { chat_id: chat._uuid } });
  const inside = new Set(rows.filter((m) => !m.left_at).map((m) => Number(m.employee_id)));
  const ids = idsOf(req.body?.member_ids, me).filter((id) => !inside.has(id));
  if (!ids.length) throw new ChatError("ກະລຸນາເລືອກສະມາຊິກຢ່າງໜ້ອຍ 1 ຄົນ");
  if (inside.size + ids.length > MAX_MEMBERS) throw new ChatError(`ກຸ່ມມີໄດ້ບໍ່ເກີນ ${MAX_MEMBERS} ຄົນ`);
  const persons = await reachable(me, ids);
  // ຄົນໃໝ່ເຫັນສະເພາະຂໍ້ຄວາມຕັ້ງແຕ່ຕອນເຂົ້າ
  const last = Number(chat.last_message_id);
  const fresh = { visible_from: last, last_read_id: last, last_delivered_id: last, admin: 0, muted: 0, pinned: 0, left_at: null };
  const before = new Set(rows.map((m) => Number(m.employee_id)));
  await sequelize.transaction(async (transaction) => {
    await ChatMember.update(fresh, { where: { chat_id: chat._uuid, employee_id: { [Op.in]: ids } }, transaction });
    await ChatMember.bulkCreate(ids.filter((id) => !before.has(id)).map((employee_id) => ({ ...fresh, chat_id: chat._uuid, employee_id })), { transaction });
  });
  await groupEvent(chat, me, { e: "added", who: ids.map((id) => persons.get(id)!).map(({ _uuid, first_name, last_name }) => ({ _uuid, first_name, last_name })) });
  await chatChanged(chat._uuid);
  void pushAdded(chat, fullName((await loadPersons([me])).get(me)), ids);
  res.status(200).json({ data: await presentChat({ chat, mine }, me) });
});

const otherMember = async (chat: Chat, req: Request<any>, me: number) => {
  const id = idOf(req.params.employee);
  const row = id && id !== me ? await ChatMember.findOne({ where: { chat_id: chat._uuid, employee_id: id, left_at: null } }) : null;
  if (!row) throw new ChatError("ບໍ່ພົບສະມາຊິກຄົນນີ້ໃນກຸ່ມ", 404);
  const person = (await loadPersons([id])).get(id);
  return { row, who: [{ _uuid: id, first_name: person?.first_name ?? "", last_name: person?.last_name ?? null }] };
};

export const removeChatMember = asMe("Error removing member", async (req, res, me) => {
  const { chat, mine } = await myGroup(idOf(req.params.id), me);
  const { row, who } = await otherMember(chat, req, me);
  await row.update({ left_at: new Date(), admin: 0 });
  chatTo(row.employee_id, { type: "removed", chat_id: chat._uuid });
  await groupEvent(chat, me, { e: "removed", who });
  await chatChanged(chat._uuid);
  res.status(200).json({ data: await presentChat({ chat, mine }, me) });
});

export const setChatAdmin = asMe("Error changing group admin", async (req, res, me) => {
  const { chat, mine } = await myGroup(idOf(req.params.id), me);
  const { row, who } = await otherMember(chat, req, me);
  const admin = req.body?.admin === true ? 1 : 0;
  if (Number(row.admin) !== admin) {
    await row.update({ admin });
    if (admin) await groupEvent(chat, me, { e: "admin", who });
    await chatChanged(chat._uuid);
  }
  res.status(200).json({ data: await presentChat({ chat, mine }, me) });
});

export const leaveGroupChat = asMe("Error leaving group", async (req, res, me) => {
  const { chat, mine } = await myGroup(idOf(req.params.id), me, false);
  await mine.update({ left_at: new Date(), admin: 0 });
  await groupEvent(chat, me, { e: "left" });
  const rest = await membersOf(chat._uuid);
  // ຜູ້ດູແລຄົນສຸດທ້າຍອອກ = ຄົນທີ່ຢູ່ດົນສຸດ ເປັນຜູ້ດູແລແທນ
  if (rest.length && !rest.some((m) => Number(m.admin) === 1)) await rest[0].update({ admin: 1 });
  await chatChanged(chat._uuid);
  // ເຄື່ອງອື່ນຂອງຕົນເອງ
  chatTo(me, { type: "removed", chat_id: chat._uuid });
  res.status(200).json({ message: "ອອກຈາກກຸ່ມແລ້ວ" });
});

// ================= ຂໍ້ຄວາມ

export const getChatMessages = asMe("Error getting messages", async (req, res, me) => {
  const { chat, mine } = await myChat(idOf(req.params.id), me);
  const before = Number(req.query.before) || 0;
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(req.query.limit)) || PAGE));
  const rows = await ChatMessage.findAll({
    where: { chat_id: chat._uuid, _uuid: { [Op.gt]: mine.visible_from, ...(before > 0 ? { [Op.lt]: before } : {}) } },
    order: [["_uuid", "DESC"]],
    limit: limit + 1,
  });
  const page = rows.slice(0, limit).reverse();
  res.status(200).json({ data: await presentMessages(page), more: rows.length > limit });
});

const whole = (value: unknown, max: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : null;
};

/**
 * ຫ້ອງຂອງພະນັກງານກັບຜູ້ປະເມີນ: ຂໍ້ຄວາມທຳອິດ → ແຈ້ງທັງສອງຝ່າຍວ່າ AI ຈະອ່ານຫ້ອງນີ້ປະກອບການປະເມີນ ແລະ ເລີ່ມນັບຈາກນັ້ນ (ຂໍ້ຄວາມກ່ອນແຈ້ງ
 * ບໍ່ອ່ານ). app ລຸ້ນເກົ່າບໍ່ມີແຖບບອກໃນຫ້ອງ — ແຈ້ງເຕືອນໄປຮອດຄືກັນ. ບໍ່ throw — ຂໍ້ຄວາມສົ່ງແລ້ວ
 */
const startAiReading = async (chat: Chat, row: ChatMessage) => {
  try {
    if (chat.kind !== CHAT_DIRECT || chat.ai_after !== null || !appraisalAiEnabled()) return;
    const ids = (await membersOf(chat._uuid)).map((m) => Number(m.employee_id));
    if (ids.length !== 2 || !(await isReviewPair(ids[0], ids[1]))) return;
    const [started] = await Chat.update({ ai_after: row._uuid }, { where: { _uuid: chat._uuid, ai_after: null } });
    if (!started) return;
    const persons = await loadPersons(ids);
    await notify(ids.map((employee_id) => ({
      employee_id,
      type: "chat",
      title: `ແຊັດກັບ ${fullName(persons.get(ids.find((id) => id !== employee_id)!))}`,
      body: "ນັບແຕ່ນີ້ ຂໍ້ຄວາມໃນຫ້ອງນີ້ AI ອ່ານໄດ້ ເພື່ອຊ່ວຍວິເຄາະການປະເມີນຜົນງານ. ແຊັດກັບຄົນອື່ນ ແລະ ກຸ່ມ AI ບໍ່ອ່ານ",
      ref: `chat:${chat._uuid}`,
      push: true,
    })));
    await chatChanged(chat._uuid);
  } catch (error) {
    console.error("❌ chat ai notice:", error);
  }
};

export const sendChatMessage = asMe("Error sending message", async (req, res, me) => {
  const file = req.file;
  let kept = false;
  try {
    const item = await myChat(idOf(req.params.id), me);
    const { chat, mine } = item;
    const body = String(req.body?.body ?? "").trim();
    if (!file && !body) throw new ChatError("ກະລຸນາພິມຂໍ້ຄວາມ");
    if (body.length > MAX_TEXT) throw new ChatError(`ຂໍ້ຄວາມຍາວໄດ້ບໍ່ເກີນ ${MAX_TEXT} ຕົວອັກສອນ`);
    const members = await membersOf(chat._uuid);
    if (chat.kind === CHAT_DIRECT) {
      const other = members.find((m) => Number(m.employee_id) !== me);
      if (!other || !(await loadPersons([other.employee_id])).get(Number(other.employee_id))?.working) throw new ChatError("ພະນັກງານຄົນນີ້ບໍ່ໄດ້ເຮັດວຽກຢູ່ແລ້ວ — ສົ່ງຂໍ້ຄວາມບໍ່ໄດ້");
    }
    const client_id = String(req.body?.client_id ?? "").trim().slice(0, 40) || null;
    const replyId = Number(req.body?.reply_to_id) || 0;
    const reply = replyId > Number(mine.visible_from)
      ? await ChatMessage.findOne({ where: { _uuid: replyId, chat_id: chat._uuid, kind: { [Op.ne]: "system" } }, attributes: ["_uuid"] })
      : null;
    const name = file ? originalNameOf(file) : "";
    const kind = !file ? "text"
      : req.body?.kind === "voice" && CHAT_VOICE.test(name) ? "voice"
      : req.body?.kind === "image" && CHAT_IMAGE.test(name) ? "image"
      : "file";
    let row: ChatMessage;
    try {
      row = await saveMessage(chat, {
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
    } catch (error) {
      // ສົ່ງຊ້ຳ (ເນັດຫຼຸດກ່ອນໄດ້ຄຳຕອບ) — ຄືນຂໍ້ຄວາມທີ່ບັນທຶກໄວ້ແລ້ວ
      if (!(error instanceof UniqueConstraintError) || !client_id) throw error;
      const saved = await ChatMessage.findOne({ where: { chat_id: chat._uuid, employee_id: me, client_id } });
      if (!saved) throw error;
      res.status(200).json({ data: (await presentMessages([saved]))[0] });
      return;
    }
    const [data] = await presentMessages([row]);
    res.status(201).json({ data });
    await deliver(chat, row, data);
    await startAiReading(chat, row);
  } finally {
    if (file && !kept) removeQuietly(file.path);
  }
});

export const readMyChat = asMe("Error reading chat", async (req, res, me) => {
  const { chat } = await myChat(idOf(req.params.id), me);
  const id = Math.min(Number(req.body?.message_id) || 0, Number(chat.last_message_id));
  if (id > 0) await advance(chat._uuid, me, id, true);
  res.status(200).json({ message: "ອ່ານແລ້ວ" });
});

export const typingInChat = asMe("Error sending typing", async (req, res, me) => {
  const { chat } = await myChat(idOf(req.params.id), me);
  for (const m of await membersOf(chat._uuid)) {
    if (Number(m.employee_id) !== me) chatTo(m.employee_id, { type: "typing", chat_id: chat._uuid, employee_id: me });
  }
  res.status(200).json({});
});

export const deleteChatMessage = asMe("Error deleting message", async (req, res, me) => {
  const row = await ChatMessage.findByPk(idOf(req.params.id));
  if (!row || row.kind === "system") throw new ChatError("ບໍ່ພົບຂໍ້ຄວາມນີ້", 404);
  const { mine } = await myChat(row.chat_id, me);
  if (Number(row._uuid) <= Number(mine.visible_from)) throw new ChatError("ບໍ່ພົບຂໍ້ຄວາມນີ້", 404);
  if (Number(row.employee_id) !== me && Number(mine.admin) !== 1) throw new ChatError("ລຶບໄດ້ສະເພາະຂໍ້ຄວາມຂອງຕົນເອງ", 403);
  if (!row.deleted_at) {
    const file = row.file_name;
    await row.update({ deleted_at: new Date(), body: null, file_name: null, original_name: null, mime_type: null, file_size: null, width: null, height: null, duration: null });
    if (file) removeQuietly(path.join(CHAT_FILE_DIR, path.basename(file)));
    for (const m of await membersOf(row.chat_id)) chatTo(m.employee_id, { type: "deleted", chat_id: row.chat_id, message_id: row._uuid });
  }
  res.status(200).json({ data: (await presentMessages([row]))[0] });
});

// ================= ໄຟລ໌

/** ໄຟລ໌ຂອງຂໍ້ຄວາມທີ່ຂ້ອຍເຫັນໄດ້ — ບໍ່ໄດ້ຢູ່ໃນຫ້ອງ / ລຶບແລ້ວ = 404 */
const myFile = async (req: Request<any>, me: number) => {
  const row = await ChatMessage.findByPk(idOf(req.params.id));
  if (!row?.file_name) throw new ChatError("ບໍ່ພົບໄຟລ໌", 404);
  const { mine } = await myChat(row.chat_id, me);
  if (Number(row._uuid) <= Number(mine.visible_from)) throw new ChatError("ບໍ່ພົບໄຟລ໌", 404);
  return row;
};

const sendFile = (res: Response, row: ChatMessage | null) => {
  const filePath = row?.file_name && path.join(CHAT_FILE_DIR, path.basename(row.file_name));
  if (!row || !filePath || !fs.existsSync(filePath)) throw new ChatError("ບໍ່ພົບໄຟລ໌", 404);
  res.setHeader("Cache-Control", "private, max-age=86400");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(row.original_name ?? "file")}`);
  res.sendFile(filePath);
};

export const getChatFile = asMe("Error getting chat file", async (req, res, me) => sendFile(res, await myFile(req, me)));

/** ລິ້ງຊົ່ວຄາວເປີດໄຟລ໌ໃນ browser ຂອງມືຖື — path ຕໍ່ຈາກ /api */
export const getChatFileLink = asMe("Error creating chat file link", async (req, res, me) => {
  const row = await myFile(req, me);
  const token = jwt.sign({ file: row._uuid }, fileLinkSecret(), { algorithm: "HS256", expiresIn: FILE_LINK_TTL });
  res.status(200).json({ url: `/chat/file/open/${token}` });
});

/** GET /chat/file/open/:token — public (ຢູ່ເທິງ verifyToken), ໃຊ້ໄດ້ພາຍໃນ FILE_LINK_TTL */
export const openChatFile = async (req: Request<{ token: string }>, res: Response) => {
  try {
    let id: number;
    try {
      id = Number((jwt.verify(req.params.token, fileLinkSecret(), { algorithms: ["HS256"] }) as jwt.JwtPayload).file);
    } catch {
      throw new ChatError("ລິ້ງໝົດອາຍຸແລ້ວ — ກົດເປີດໄຟລ໌ໃນແອັບອີກຄັ້ງ", 401);
    }
    sendFile(res, await ChatMessage.findByPk(id));
  } catch (error) {
    if (error instanceof ChatError) res.status(error.code).json({ message: error.message });
    else sendError(res, error, "Error opening chat file");
  }
};
