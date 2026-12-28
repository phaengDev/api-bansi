import moment from "moment";
import { Op } from "sequelize";
import Employee from "../../models/employee";
import { Appraisal } from "../../models/appraisal";
import { Chat, ChatMessage } from "../../models/chat";
import { acrossBranches } from "../../utils/tenant";
import { directKey } from "./chatKit";

/**
 * ແຊັດ → ຂໍ້ມູນປະກອບການປະເມີນຜົນງານ. AI ອ່ານສະເພາະຫ້ອງ 2 ຄົນ ລະຫວ່າງພະນັກງານກັບຜູ້ປະເມີນຂອງແຜ່ນນັ້ນ, ສະເພາະຂໍ້ຄວາມຫຼັງຈາກ
 * ທັງສອງຝ່າຍໄດ້ຮັບແຈ້ງແລ້ວ (Chat.ai_after — chatController ຕັ້ງ) ແລະ ຢູ່ໃນຊ່ວງຂອງຮອບ. ແຊັດກັບຄົນອື່ນ ແລະ ກຸ່ມ ບໍ່ຖືກອ່ານຈັກເທື່ອ.
 * ຂໍ້ຄວາມທີ່ຖືກລຶບ, ໄຟລ໌, ຮູບ ແລະ ສຽງ ບໍ່ສົ່ງເນື້ອໃນ.
 * - chatStats: ຕົວເລກ (ເກັບກັບການປະເມີນ, ສະແດງໃຫ້ຫົວໜ້າ / HR)
 * - chatTranscript: ຂໍ້ຄວາມຫຼ້າສຸດ ສົ່ງໃຫ້ AI ຕອນກົດວິເຄາະເທົ່ານັ້ນ — ບໍ່ເກັບໄວ້ໃນການປະເມີນ, ບໍ່ສົ່ງໃຫ້ໜ້າເວັບ / app
 */

export type ChatStats = {
  /** ຂໍ້ຄວາມທີ່ພະນັກງານຂຽນ / ໄດ້ຮັບ */
  sent: number;
  received: number;
  active_days: number;
  /** ນາທີກາງ (median) ກ່ອນຕອບ — ສະເພາະຂໍ້ຄວາມທີ່ມາ 08:00–17:00 ແລະ ຕອບໃນມື້ດຽວກັນ; null = ບໍ່ມີໃຫ້ຄິດ */
  reply_minutes: number | null;
};

/** ຂໍ້ຄວາມທີ່ສົ່ງໃຫ້ AI ຕໍ່ການວິເຄາະ (ໃໝ່ສຸດກ່ອນ) ແລະ ຄວາມຍາວ */
const MAX_LINES = 300;
const MAX_CHARS = 12_000;
const LINE_CHARS = 400;

const lao = (at: Date) => moment(at).utcOffset(7 * 60);

/** ສອງຄົນນີ້ເປັນພະນັກງານກັບຜູ້ປະເມີນກັນບໍ່: ຫົວໜ້າໂດຍກົງ (reports_to = ຜູ້ປະເມີນຂອງຮອບໃໝ່) ຫຼື ມີແຜ່ນປະເມີນຂອງຄູ່ນີ້ແລ້ວ */
export const isReviewPair = (a: number, b: number) => acrossBranches(async () => {
  const pair = (one: string, two: string) => ({ [Op.or]: [{ [one]: a, [two]: b }, { [one]: b, [two]: a }] });
  const [line, sheets] = await Promise.all([
    Employee.count({ where: pair("_uuid", "reports_to_id") }),
    Appraisal.count({ where: pair("employee_id", "reviewer_employee_id") }),
  ]);
  return line + sheets > 0;
});

/** ຂໍ້ຄວາມໃນຫ້ອງຂອງພະນັກງານກັບຜູ້ປະເມີນ ທີ່ AI ອ່ານໄດ້ ໃນຊ່ວງວັນທີ (ເວລາລາວ) */
const readable = (rooms: Chat[], start: string, until: string) => ({
  [Op.or]: rooms.map((room) => ({ chat_id: room._uuid, _uuid: { [Op.gt]: room.ai_after! } })),
  createdAt: { [Op.between]: [moment(`${start}T00:00:00+07:00`).toDate(), moment(`${until}T23:59:59.999+07:00`).toDate()] },
  deleted_at: null,
  kind: { [Op.ne]: "system" },
});
const roomsOf = (keys: string[]) => Chat.findAll({ where: { direct_key: { [Op.in]: keys }, ai_after: { [Op.ne]: null } }, attributes: ["_uuid", "direct_key", "ai_after"] });

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
};

/** ຕົວເລກຂອງແຕ່ລະຄົນໃນຮອບ — ບໍ່ມີຜູ້ປະເມີນ / ບໍ່ມີຂໍ້ຄວາມໃນຊ່ວງ = ບໍ່ຢູ່ໃນ Map */
export const chatStats = async (roundId: number, employeeIds: number[], start: string, until: string) => {
  const result = new Map<number, ChatStats>();
  if (!employeeIds.length) return result;
  const sheets = await Appraisal.findAll({
    where: { round_id: roundId, employee_id: { [Op.in]: employeeIds }, reviewer_employee_id: { [Op.ne]: null } },
    attributes: ["employee_id", "reviewer_employee_id"],
    raw: true,
  });
  const keyOf = new Map(sheets.map((s) => [Number(s.employee_id), directKey(Number(s.employee_id), Number(s.reviewer_employee_id))]));
  const rooms = keyOf.size ? await roomsOf([...keyOf.values()]) : [];
  if (!rooms.length) return result;
  const rows = await ChatMessage.findAll({ where: readable(rooms, start, until), attributes: ["chat_id", "employee_id", "createdAt"], order: [["_uuid", "ASC"]], raw: true });
  for (const [id, key] of keyOf) {
    const room = rooms.find((r) => r.direct_key === key);
    const messages = room ? rows.filter((m) => Number(m.chat_id) === Number(room._uuid)) : [];
    if (!messages.length) continue;
    const days = new Set<string>();
    const replies: number[] = [];
    let sent = 0;
    let asked: Date | null = null;
    for (const m of messages) {
      if (Number(m.employee_id) !== id) {
        asked ??= m.createdAt;
        continue;
      }
      sent++;
      const at = lao(m.createdAt);
      days.add(at.format("YYYY-MM-DD"));
      if (asked) {
        const from = lao(asked);
        if (from.hour() >= 8 && from.hour() < 17 && from.isSame(at, "day")) replies.push(at.diff(from, "minutes"));
      }
      asked = null;
    }
    result.set(id, { sent, received: messages.length - sent, active_days: days.size, reply_minutes: median(replies) });
  }
  return result;
};

const lineOf = (m: ChatMessage) => {
  const body = String(m.body ?? "").replace(/\s+/g, " ").trim();
  const text = body.length > LINE_CHARS ? `${body.slice(0, LINE_CHARS - 1)}…` : body;
  if (m.kind === "voice") return "[voice message]";
  if (m.kind === "image") return `[picture]${text ? ` ${text}` : ""}`;
  if (m.kind === "file") return `[file]${text ? ` ${text}` : ""}`;
  return text;
};

/** "DD/MM HH:mm employee: …" / "… reviewer: …" ເກົ່າ → ໃໝ່ — null = ບໍ່ມີ */
export const chatTranscript = async (employeeId: number, reviewerId: number | null, start: string, until: string): Promise<string[] | null> => {
  const rooms = reviewerId ? await roomsOf([directKey(employeeId, Number(reviewerId))]) : [];
  if (!rooms.length) return null;
  const rows = await ChatMessage.findAll({
    where: readable(rooms, start, until),
    attributes: ["employee_id", "kind", "body", "createdAt"],
    order: [["_uuid", "DESC"]],
    limit: MAX_LINES,
  });
  const lines: string[] = [];
  let room = MAX_CHARS;
  for (const m of rows) {
    const line = `${lao(m.createdAt).format("DD/MM HH:mm")} ${Number(m.employee_id) === employeeId ? "employee" : "reviewer"}: ${lineOf(m)}`;
    room -= line.length;
    if (room < 0) break;
    lines.push(line);
  }
  return lines.length ? lines.reverse() : null;
};
