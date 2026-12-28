import { Op, col, fn } from "sequelize";
import Department from "../../models/department";
import Employee from "../../models/employee";
import Position from "../../models/position";
import { CHAT_DIRECT, CHAT_GROUP, Chat, ChatMember, ChatMessage } from "../../models/chat";
import { chatTo, isOnline, onPresence } from "../../utils/chatLine";
import { sendPush } from "../../utils/push";
import { profileUrl } from "./hrHelpers";
import { WORKING } from "./workCalendar";

/** ຂໍ້ມູນ, ການສະແດງ ແລະ ການສົ່ງສົດ ຂອງແຊັດ — endpoint ຢູ່ chatController.ts */

export class ChatError extends Error {
  constructor(message: string, public code = 400) {
    super(message);
  }
}

/** ຄົນທີ່ເປີດແຊັດຢູ່ ອ່ານທັນທີ — ລໍເທົ່ານີ້ກ່ອນ ຈຶ່ງສົ່ງເດັ້ງຂຶ້ນຈໍ (ອ່ານແລ້ວ = ບໍ່ສົ່ງ) */
const PUSH_WAIT_MS = 2_500;
const REPLY_CHARS = 200;
const PUSH_CHARS = 300;

// ================= ຄົນ

export type Person = {
  _uuid: number;
  first_name: string;
  last_name: string | null;
  profile_url: string | null;
  position: string | null;
  department: string | null;
  working: boolean;
};

export const fullName = (p: Pick<Person, "first_name" | "last_name"> | undefined) => [p?.first_name, p?.last_name].filter(Boolean).join(" ");

export const loadPersons = async (ids: Iterable<number>) => {
  const wanted = [...new Set([...ids].map(Number))].filter(Boolean);
  if (!wanted.length) return new Map<number, Person>();
  const rows = await Employee.findAll({
    where: { _uuid: { [Op.in]: wanted } },
    attributes: ["_uuid", "first_name", "last_name", "profile", "work_status"],
    include: [
      { model: Department, as: "department", attributes: ["depart_name"] },
      { model: Position, as: "position", attributes: ["position_name"] },
    ],
  });
  return new Map(rows.map((row) => {
    const e: any = row.get({ plain: true });
    return [Number(e._uuid), {
      _uuid: Number(e._uuid),
      first_name: e.first_name,
      last_name: e.last_name ?? null,
      profile_url: profileUrl(e.profile),
      position: e.position?.position_name ?? null,
      department: e.department?.depart_name ?? null,
      working: Number(e.work_status) === WORKING,
    }];
  }));
};
type Persons = Map<number, Person>;

const brief = (persons: Persons, id: number) => {
  const p = persons.get(Number(id));
  return { _uuid: Number(id), first_name: p?.first_name ?? "", last_name: p?.last_name ?? null, profile_url: p?.profile_url ?? null };
};

// ================= ຂໍ້ຄວາມ

const fileOf = (m: ChatMessage) => (m.file_name ? {
  name: m.original_name ?? "file",
  mime: m.mime_type,
  size: Number(m.file_size) || 0,
  width: m.width ?? null,
  height: m.height ?? null,
  duration: m.duration ?? null,
} : null);

/** ຂໍ້ຄວາມ → JSON ຂອງ app (ພ້ອມຊື່ຜູ້ສົ່ງ ແລະ ຂໍ້ຄວາມທີ່ຕອບກັບ) */
export const presentMessages = async (rows: ChatMessage[]) => {
  const replyIds = [...new Set(rows.map((m) => m.reply_to_id).filter((id): id is number => !!id))];
  const replies = new Map((replyIds.length ? await ChatMessage.findAll({ where: { _uuid: { [Op.in]: replyIds } } }) : []).map((m) => [Number(m._uuid), m]));
  const persons = await loadPersons([...rows, ...replies.values()].map((m) => m.employee_id));
  const replyOf = (m: ChatMessage) => {
    const to = m.reply_to_id ? replies.get(Number(m.reply_to_id)) : undefined;
    if (!to || m.deleted_at) return null;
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

// ================= ຫ້ອງລົມ

export type Mine = { chat: Chat; mine: ChatMember };

/** ຫ້ອງລົມທີ່ຂ້ອຍຢູ່ — ບໍ່ມີ / ບໍ່ໄດ້ຢູ່ໃນຫ້ອງ / ອອກແລ້ວ = 404 ຄືກັນ (ບໍ່ບອກວ່າມີຫ້ອງນັ້ນຢູ່) */
export const myChat = async (chatId: number, me: number): Promise<Mine> => {
  const [chat, mine] = chatId
    ? await Promise.all([Chat.findByPk(chatId), ChatMember.findOne({ where: { chat_id: chatId, employee_id: me, left_at: null } })])
    : [null, null];
  if (!chat || !mine) throw new ChatError("ບໍ່ພົບແຊັດນີ້", 404);
  return { chat, mine };
};

export const membersOf = (chatId: number) => ChatMember.findAll({ where: { chat_id: chatId, left_at: null }, order: [["_uuid", "ASC"]] });

const unreadOf = async (items: Mine[], me: number) => {
  const open = items.filter(({ chat, mine }) => Number(chat.last_message_id) > Math.max(mine.last_read_id, mine.visible_from));
  if (!open.length) return new Map<number, number>();
  const rows: any[] = await ChatMessage.findAll({
    attributes: ["chat_id", [fn("COUNT", col("_uuid")), "total"]],
    where: {
      employee_id: { [Op.ne]: me },
      kind: { [Op.ne]: "system" },
      deleted_at: null,
      [Op.or]: open.map(({ chat, mine }) => ({ chat_id: chat._uuid, _uuid: { [Op.gt]: Math.max(mine.last_read_id, mine.visible_from) } })),
    },
    group: ["chat_id"],
    raw: true,
  });
  return new Map(rows.map((r) => [Number(r.chat_id), Number(r.total)]));
};

/** ຫ້ອງລົມ → JSON ຂອງ app: ສະມາຊິກ (ອ່ານ / ໄດ້ຮັບ ຮອດໃສ, ອອນໄລນ໌), ຂໍ້ຄວາມລ່າສຸດ, ຈຳນວນຍັງບໍ່ອ່ານ */
export const presentChats = async (items: Mine[], me: number) => {
  if (!items.length) return [];
  const ids = items.map(({ chat }) => chat._uuid);
  const lastIds = items.filter(({ chat, mine }) => Number(chat.last_message_id) > Number(mine.visible_from)).map(({ chat }) => chat.last_message_id);
  const [members, lasts, unread] = await Promise.all([
    ChatMember.findAll({ where: { chat_id: { [Op.in]: ids }, left_at: null }, order: [["_uuid", "ASC"]] }),
    lastIds.length ? ChatMessage.findAll({ where: { _uuid: { [Op.in]: lastIds } } }).then(presentMessages) : Promise.resolve([]),
    unreadOf(items, me),
  ]);
  const persons = await loadPersons(members.map((m) => m.employee_id));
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
        online: isOnline(m.employee_id),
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
      can_send: chat.kind === CHAT_GROUP || people.some((p) => p._uuid !== me && p.working),
      at: last?.createdAt ?? chat.createdAt,
    };
  });
};

export const presentChat = async (item: Mine, me: number) => (await presentChats([item], me))[0];

/** ຫ້ອງຂອງ 2 ຄົນ (ຄູ່ດຽວກັນມີຫ້ອງດຽວ) */
export const directKey = (a: number, b: number) => [a, b].sort((x, y) => x - y).join(":");

// ================= ສົ່ງສົດ

/** ໝາຍວ່າໄດ້ຮັບ / ອ່ານຮອດ [id] ແລ້ວ (ບໍ່ຖອຍຫຼັງ) + ບອກຄົນອື່ນໃນຫ້ອງ (✓✓) */
export const advance = async (chatId: number, employeeId: number, id: number, read: boolean) => {
  const where = { chat_id: chatId, employee_id: employeeId };
  const [[delivered], [seen]] = await Promise.all([
    ChatMember.update({ last_delivered_id: id }, { where: { ...where, last_delivered_id: { [Op.lt]: id } } }),
    read ? ChatMember.update({ last_read_id: id }, { where: { ...where, last_read_id: { [Op.lt]: id } } }) : Promise.resolve([0]),
  ]);
  if (!delivered && !seen) return;
  for (const m of await membersOf(chatId)) {
    chatTo(m.employee_id, { type: "receipt", chat_id: chatId, employee_id: employeeId, delivered: id, ...(read ? { read: id } : {}) });
  }
};

const clock = (seconds: number | null) => `${Math.floor((seconds ?? 0) / 60)}:${String((seconds ?? 0) % 60).padStart(2, "0")}`;

/** ຂໍ້ຄວາມສັ້ນໃນແຈ້ງເຕືອນ */
const pushText = (m: ChatMessage) => {
  if (m.kind === "image") return m.body ? `📷 ${m.body}` : "📷 ຮູບ";
  if (m.kind === "voice") return `🎤 ຂໍ້ຄວາມສຽງ (${clock(m.duration)})`;
  if (m.kind === "file") return `📎 ${m.original_name ?? "ໄຟລ໌"}`;
  return m.body ?? "";
};

const push = (chat: Chat, ids: number[], title: string, body: string, messageId: number) =>
  sendPush(ids.map((employee_id) => ({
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
export const deliver = async (chat: Chat, row: ChatMessage, data: object) => {
  try {
    const members = await membersOf(chat._uuid);
    const sender = Number(row.employee_id);
    const live = members.filter((m) => chatTo(m.employee_id, { type: "message", chat_id: chat._uuid, message: data }) && Number(m.employee_id) !== sender);
    await Promise.all(live.map((m) => advance(chat._uuid, Number(m.employee_id), row._uuid, false)));
    if (row.kind === "system") return;

    const persons = await loadPersons(members.map((m) => m.employee_id));
    const targets = members.filter((m) => Number(m.employee_id) !== sender && Number(m.muted) !== 1 && persons.get(Number(m.employee_id))?.working).map((m) => Number(m.employee_id));
    const name = fullName(persons.get(sender));
    const [title, body] = chat.kind === CHAT_DIRECT ? [name, pushText(row)] : [chat.name ?? "", `${name}: ${pushText(row)}`];
    const online = new Set(live.map((m) => Number(m.employee_id)));
    void push(chat, targets.filter((id) => !online.has(id)), title, body, row._uuid);
    const waiting = targets.filter((id) => online.has(id));
    if (!waiting.length) return;
    setTimeout(async () => {
      try {
        const [rows, still] = await Promise.all([
          ChatMember.findAll({ where: { chat_id: chat._uuid, employee_id: { [Op.in]: waiting }, last_read_id: { [Op.lt]: row._uuid }, left_at: null }, attributes: ["employee_id"], raw: true }),
          ChatMessage.count({ where: { _uuid: row._uuid, deleted_at: null } }),
        ]);
        if (still) await push(chat, rows.map((m) => Number(m.employee_id)), title, body, row._uuid);
      } catch (error) {
        console.error("❌ chat push:", error);
      }
    }, PUSH_WAIT_MS);
  } catch (error) {
    console.error("❌ chat deliver:", error);
  }
};

/** ບັນທຶກຂໍ້ຄວາມ + ໝາຍເປັນອັນລ່າສຸດຂອງຫ້ອງ (ຜູ້ສົ່ງ = ອ່ານແລ້ວ) */
export const saveMessage = async (chat: Chat, values: Partial<ChatMessage> & { employee_id: number; kind: string }) => {
  const row = await ChatMessage.create({ ...values, chat_id: chat._uuid } as any);
  await Promise.all([
    Chat.update({ last_message_id: row._uuid }, { where: { _uuid: chat._uuid, last_message_id: { [Op.lt]: row._uuid } } }),
    ChatMember.update(
      { last_read_id: row._uuid, last_delivered_id: row._uuid },
      { where: { chat_id: chat._uuid, employee_id: values.employee_id, last_read_id: { [Op.lt]: row._uuid } } },
    ),
  ]);
  return row;
};

export type GroupEvent = { e: "created" | "added" | "removed" | "left" | "renamed" | "admin"; name?: string; who?: { _uuid: number; first_name: string; last_name: string | null }[] };

/** ເຫດການໃນກຸ່ມ ເປັນແຖວກາງຈໍ ("ສົມໃຈ ເພີ່ມ ບຸນມີ") — app ແຕ່ງປະໂຫຍກຕາມພາສາ */
export const groupEvent = async (chat: Chat, by: number, event: GroupEvent) => {
  const row = await saveMessage(chat, { employee_id: by, kind: "system", body: JSON.stringify(event) });
  const [data] = await presentMessages([row]);
  await deliver(chat, row, data);
};

/** ສະມາຊິກ / ຊື່ກຸ່ມປ່ຽນ → app ໂຫຼດຫ້ອງນີ້ໃໝ່ */
export const chatChanged = async (chatId: number) => {
  for (const m of await membersOf(chatId)) chatTo(m.employee_id, { type: "chat", chat_id: chatId });
};

/** ຖືກເພີ່ມເຂົ້າກຸ່ມ → ເດັ້ງຂຶ້ນຈໍ (ເຫດການໃນກຸ່ມບໍ່ເດັ້ງ) */
export const pushAdded = (chat: Chat, by: string, ids: number[]) => push(chat, ids, chat.name ?? "", `${by} ເພີ່ມທ່ານເຂົ້າກຸ່ມ`, chat.last_message_id);

// ອອນໄລນ໌ / ອອຟລາຍ → ບອກຄົນທີ່ລົມ 2 ຄົນກັບເຂົາ ແລະ ເປີດແອັບຢູ່
onPresence(async (employeeId, online) => {
  try {
    const mine = await ChatMember.findAll({ where: { employee_id: employeeId, left_at: null }, attributes: ["chat_id"], raw: true });
    if (!mine.length) return;
    const direct = await Chat.findAll({ where: { _uuid: { [Op.in]: mine.map((m) => m.chat_id) }, kind: CHAT_DIRECT }, attributes: ["_uuid", "direct_key"], raw: true });
    for (const chat of direct) {
      const peer = String(chat.direct_key).split(":").map(Number).find((id) => id !== Number(employeeId));
      if (peer) chatTo(peer, { type: "presence", employee_id: Number(employeeId), online });
    }
  } catch (error) {
    console.error("❌ chat presence:", error);
  }
});
