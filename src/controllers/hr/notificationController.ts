import { EventEmitter } from "events";
import { Request, Response } from "express";
import moment from "moment";
import { Op, UniqueConstraintError, col, fn, where } from "sequelize";
import Notification from "../../models/notification";
import Employee from "../../models/employee";
import DeviceToken from "../../models/deviceToken";
import { sendPush, type Voice } from "../../utils/push";
import { openChatLine } from "../../utils/chatLine";
import { actorOf, decodeId, sendError } from "../bansi/bansiHelpers";
import { selfEmployee } from "./attendanceController";
import { loadWhoSees } from "./branchView";
import { WORKING, employedOn, nowLao, todayLao } from "./workCalendar";
import { forEachCompany } from "../../utils/tenantSchema";
import { EMPLOYEE_TOKEN } from "../../middleware/auth";

/**
 * ແຈ້ງເຕືອນ (ກະດິ່ງຢູ່ຫົວໜ້າຫຼັກຂອງ app ມືຖື):
 * - GET /notification/me — ແຈ້ງເຕືອນຂອງຕົນເອງ (ໃໝ່ສຸດກ່ອນ) + unread
 * - GET /notification/me/stream — Server-Sent Events: ສົ່ງແຈ້ງເຕືອນໃໝ່ໃຫ້ app ທັນທີທີ່ສ້າງ (ບໍ່ຕ້ອງລໍຖ້າ app ກວດເອງ)
 * - PUT /notification/me/read — ໝາຍວ່າອ່ານແລ້ວທັງໝົດ; PUT /notification/me/read/:id — ອ່ານແລ້ວອັນດຽວ
 * - POST /notification/announce { title, body } — HR ແຈ້ງການໃຫ້ພະນັກງານທຸກຄົນ (ເຊັ່ນ ແຈ້ງພັກແບບບໍ່ເປັນທາງການ)
 * - POST /app/device-token { token, platform } — ເຄື່ອງຮັບແຈ້ງເຕືອນເດັ້ງຂຶ້ນຈໍ (FCM); ອອກຈາກລະບົບ app ລຶບ token ໃນເຄື່ອງ
 *   → FCM ຕອບວ່າ token ໃຊ້ບໍ່ໄດ້ ແລ້ວ utils/push ລຶບອອກເອງ
 * ສ່ວນອື່ນຂອງລະບົບເອີ້ນ notify() / notifyAllWorking() ເມື່ອມີເຫດການ (ໂອນເງິນເດືອນ, ອະນຸມັດລາພັກ, ວັນພັກໃໝ່, ອວຍພອນ).
 * push: true = ສົ່ງເດັ້ງຂຶ້ນຈໍມືຖືນຳ (ແອັບປິດຢູ່ກໍ່ເຫັນ): ເງິນເດືອນ, ຜົນຄຳຂໍລາ, ພັກບໍ່ເປັນທາງການ, ວັນເກີດ, ຕາຕະລາງວຽກປ່ຽນ
 * ປະເພດໃນ WEB_ONLY_TYPES (ເຊັ່ນ arap ລູກໜີ້ / ເຈົ້າໜີ້ຄົບກຳນົດ) ສະເພາະໜ້າເວັບ: token ຂອງ app ພະນັກງານບໍ່ເຫັນ, ບໍ່ push
 */

/** ແຈ້ງເຕືອນສະເພາະໜ້າເວັບ (ກ່ອງ "ຂອງຂ້ອຍ") — app ພະນັກງານ: ບໍ່ຢູ່ໃນລາຍການ, ບໍ່ນັບ, ບໍ່ສົ່ງທາງ stream, ບໍ່ push */
export const WEB_ONLY_TYPES = ["arap"];
const webOnly = new Set(WEB_ONLY_TYPES);
const fromApp = (req: Request) => req.user?.typ === EMPLOYEE_TOKEN;
/** ເງື່ອນໄຂເພີ່ມສຳລັບ request ຈາກ app — ຕັດປະເພດສະເພາະເວັບອອກ */
const appFilter = (req: Request) => (fromApp(req) ? { type: { [Op.notIn]: WEB_ONLY_TYPES } } : {});

const MAX_LIST = 100;
/** ສົ່ງ comment ທຸກ 25 ວິ ກັນ proxy / ເຄືອຂ່າຍມືຖືຕັດການເຊື່ອມຕໍ່ທີ່ງຽບ */
const PING_MS = 25_000;

/**
 * ຊ່ອງທາງແຈ້ງເຕືອນທັນທີ (ໃນ process ດຽວ) — event = employee_id. notify() ປ່ອຍ event ຫຼັງບັນທຶກລົງ DB,
 * /notification/me/stream ຂອງພະນັກງານຄົນນັ້ນ (ທຸກເຄື່ອງທີ່ເປີດແອັບຢູ່) ສົ່ງຕໍ່ໃຫ້ app
 */
const hub = new EventEmitter();
hub.setMaxListeners(0);

const presentOf = (row: any) => {
  const n = row?.get ? row.get({ plain: true }) : row;
  return { _uuid: n._uuid, type: n.type, title: n.title, body: n.body, ref: n.ref, is_new: !n.read_at, createdAt: n.createdAt };
};

export type NotifyInput = {
  employee_id: number;
  type: string;
  title: string;
  body?: string | null;
  ref?: string | null;
  createdbyid?: number | null;
  /** ສົ່ງເດັ້ງຂຶ້ນຈໍມືຖືນຳ (Firebase) — ບໍ່ໃສ່ = ສະເພາະໃນແອັບ */
  push?: boolean;
  /** push ດ້ວຍສຽງເວົ້າພາສາລາວ (utils/push VOICES) — ເຄື່ອງທີ່ປິດສຽງເວົ້າ ໄດ້ສຽງທຳມະດາ */
  voice?: Voice;
};

/** ສ້າງແຈ້ງເຕືອນ — ບໍ່ສຳເລັດ ແຄ່ບັນທຶກ log (ບໍ່ໃຫ້ວຽກຫຼັກ ເຊັ່ນ ຈ່າຍເງິນເດືອນ ລົ້ມເພາະແຈ້ງເຕືອນ) */
export const notify = async (items: NotifyInput[]) => {
  if (!items.length) return;
  try {
    const rows = await Notification.bulkCreate(
      items.map((x) => ({
        employee_id: x.employee_id,
        type: x.type,
        title: x.title.slice(0, 150),
        body: x.body ? x.body.slice(0, 1000) : null,
        ref: x.ref ? x.ref.slice(0, 100) : null,
        createdbyid: x.createdbyid ?? null,
      })),
    );
    // push: app ທີ່ເປີດຢູ່ສະແດງແຈ້ງເຕືອນນີ້ເດັ້ງຂຶ້ນຈໍແລ້ວ (Firebase) — ບໍ່ຕ້ອງ toast ຊ້ຳ
    rows.forEach((row, index) => hub.emit(String(row.employee_id), { ...presentOf(row), push: !!items[index].push }));
    // ບໍ່ await — ການສົ່ງຫາ Firebase ບໍ່ໃຫ້ວຽກຫຼັກ (ເຊັ່ນ ຈ່າຍເງິນເດືອນ) ລໍຖ້າ; bulkCreate ຄືນແຖວຕາມລຳດັບ items
    void sendPush(rows.flatMap((row, index) => (items[index].push && !webOnly.has(items[index].type) ? [{
      employee_id: Number(row.employee_id),
      title: row.title,
      body: row.body,
      data: { id: String(row._uuid), type: row.type, ref: row.ref ?? "" },
      voice: items[index].voice,
    }] : [])));
  } catch (error) {
    console.error("❌ notify:", error);
  }
};

/** ແຈ້ງພະນັກງານທຸກຄົນທີ່ຍັງເຮັດວຽກຢູ່ມື້ນີ້ */
export const notifyAllWorking = async (input: Omit<NotifyInput, "employee_id">) => {
  try {
    const today = todayLao();
    const people = await Employee.findAll({
      attributes: ["_uuid", "start_date", "end_date", "work_status"],
      where: { work_status: WORKING },
    });
    await notify(people.filter((e) => employedOn(e, today)).map((e) => ({ ...input, employee_id: e._uuid })));
  } catch (error) {
    console.error("❌ notifyAllWorking:", error);
  }
};

/** "MM-DD" ທີ່ນັບເປັນວັນເກີດມື້ນີ້ (ຄືກັບ birthdayController — ເກີດ 29 ກຸມພາ ປີທີ່ບໍ່ມີ ນັບວັນທີ 28) */
const birthdayKeys = (today: string) => {
  const day = moment(today, "YYYY-MM-DD");
  const key = day.format("MM-DD");
  return key === "02-28" && !day.isLeapYear() ? [key, "02-29"] : [key];
};

/**
 * ແຈ້ງເຕືອນວັນເກີດຂອງມື້ນີ້ໃຫ້ recipients — ເອີ້ນຈາກ scheduleBirthdayNotifications (ທຸກຄົນ ທຸກມື້ 08:00, ເດັ້ງຂຶ້ນຈໍ)
 * ແລະ ຕອນພະນັກງານເປີດເບິ່ງແຈ້ງເຕືອນ (ກໍລະນີເປີດກ່ອນ 08:00 / server ປິດຢູ່). ref ກັນສ້າງຊ້ຳ:
 * ວັນເກີດເພື່ອນ "birthday:<id>:<date>", ວັນເກີດຕົນເອງ "birthday:me:<date>"
 */
const notifyBirthdays = async (recipients: Pick<Employee, "_uuid">[]) => {
  if (!recipients.length) return;
  const today = todayLao();
  const people = await Employee.findAll({
    attributes: ["_uuid", "first_name", "last_name", "start_date", "end_date", "work_status"],
    where: {
      work_status: WORKING,
      [Op.and]: [where(fn("DATE_FORMAT", col("Employee.birthday"), "%m-%d"), { [Op.in]: birthdayKeys(today) })],
    },
  });
  const born = people.filter((e) => employedOn(e, today));
  if (!born.length) return;
  // ສາຂາໃຜສາຂາມັນ: ແຈ້ງສະເພາະຄົນທີ່ຜູ້ຮັບເຫັນໃນທີມງານ
  const sees = await loadWhoSees();
  const wanted = recipients.flatMap((me) => born.filter((e) => sees(me._uuid, e._uuid)).map((e) => ({
    employee_id: me._uuid,
    ...(e._uuid === me._uuid
      ? { ref: `birthday:me:${today}`, title: "ສຸກສັນວັນເກີດ 🎂", body: "ຂໍໃຫ້ມີສຸຂະພາບແຂງແຮງ ແລະ ມີຄວາມສຸກຫຼາຍໆໃນວັນພິເສດນີ້" }
      : {
          ref: `birthday:${e._uuid}:${today}`,
          title: `ມື້ນີ້ວັນເກີດຂອງ ${[e.first_name, e.last_name].filter(Boolean).join(" ")} 🎉`,
          body: "ສົ່ງຄຳອວຍພອນໃຫ້ເພື່ອນຮ່ວມງານໄດ້ທີ່ໜ້າຫຼັກ",
        }),
  })));
  const have = await Notification.findAll({
    where: { employee_id: { [Op.in]: recipients.map((r) => r._uuid) }, ref: { [Op.in]: [...new Set(wanted.map((w) => w.ref))] } },
    attributes: ["employee_id", "ref"],
    raw: true,
  });
  const exists = new Set(have.map((n: any) => `${n.employee_id}|${n.ref}`));
  await notify(wanted.filter((w) => !exists.has(`${w.employee_id}|${w.ref}`)).map((w) => ({ ...w, type: "birthday", push: true })));
};

/** ເວລາແຈ້ງວັນເກີດປະຈຳວັນ (ເວລາລາວ) */
const BIRTHDAY_HOUR = 8;

/** ແຈ້ງວັນເກີດຂອງມື້ນີ້ໃຫ້ພະນັກງານທຸກຄົນທີ່ຍັງເຮັດວຽກຢູ່ */
const notifyTodaysBirthdays = async () => {
  const today = todayLao();
  const people = await Employee.findAll({ attributes: ["_uuid", "start_date", "end_date", "work_status"], where: { work_status: WORKING } });
  await notifyBirthdays(people.filter((e) => employedOn(e, today)));
};

/**
 * ຕັ້ງເວລາແຈ້ງວັນເກີດທຸກມື້ 08:00 (ເວລາລາວ) — ເອີ້ນເທື່ອດຽວຕອນເປີດ server (App.ts). ເປີດ server ຫຼັງ 08:00
 * = ແຈ້ງຂອງມື້ນີ້ທັນທີ (ref ກັນຊ້ຳ ເປີດຄືນຫຼາຍເທື່ອກໍ່ບໍ່ສົ່ງຊ້ຳ)
 */
export const scheduleBirthdayNotifications = () => {
  // ທີລະບໍລິສັດ — ພະນັກງານ ແລະ ການແຈ້ງເຕືອນຂອງແຕ່ລະບໍລິສັດແຍກກັນ
  const run = () => forEachCompany(notifyTodaysBirthdays, "birthday notifications").catch((error) => console.error("❌ birthday notifications:", error));
  const next = () => {
    const now = nowLao();
    const at = now.clone().startOf("day").hour(BIRTHDAY_HOUR);
    if (!at.isAfter(now)) at.add(1, "day");
    setTimeout(() => {
      run();
      next();
    }, at.diff(now));
  };
  if (nowLao().hour() >= BIRTHDAY_HOUR) run();
  next();
};

/** GET /notification/me — data (ໃໝ່ສຸດກ່ອນ ບໍ່ເກີນ 100) + unread */
export const getMyNotifications = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const me = self.employee;
    await notifyBirthdays([me]);
    const [rows, unread] = await Promise.all([
      Notification.findAll({
        where: { employee_id: me._uuid, ...appFilter(req) },
        attributes: ["_uuid", "type", "title", "body", "ref", "read_at", "createdAt"],
        order: [["createdAt", "DESC"], ["_uuid", "DESC"]],
        limit: MAX_LIST,
      }),
      Notification.count({ where: { employee_id: me._uuid, read_at: null, ...appFilter(req) } }),
    ]);
    res.status(200).json({ data: rows.map(presentOf), unread });
  } catch (error) {
    sendError(res, error, "Error getting notifications");
  }
};

/**
 * GET /notification/me/stream — Server-Sent Events. ແຕ່ລະແຈ້ງເຕືອນໃໝ່ = `event: notification` + data ເປັນ JSON
 * (ໂຄງດຽວກັບແຖວຂອງ GET /notification/me + push = ສົ່ງເດັ້ງຂຶ້ນຈໍນຳ). app ເຊື່ອມຕໍ່ໃໝ່ເອງເມື່ອຫຼຸດ.
 * app ພະນັກງານໄດ້ `event: chat` ຂອງແຊັດນຳ (utils/chatLine) — ເວັບ ແລະ app ລຸ້ນເກົ່າ ຂ້າມ event ທີ່ບໍ່ຮູ້ຈັກ
 */
export const streamMyNotifications = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const key = String(self.employee._uuid);
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // nginx: ບໍ່ເກັບ buffer
    });
    res.write(": connected\n\n");
    const app = fromApp(req);
    const send = (data: any) => {
      if (app && webOnly.has(data?.type)) return;
      res.write(`event: notification\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
    hub.on(key, send);
    const closeChat = app ? openChatLine(self.employee._uuid, (data) => res.write(`event: chat\ndata: ${JSON.stringify(data)}\n\n`)) : null;
    req.on("close", () => {
      clearInterval(ping);
      hub.off(key, send);
      closeChat?.();
    });
  } catch (error) {
    if (!res.headersSent) sendError(res, error, "Error streaming notifications");
  }
};

/** PUT /notification/me/read — ອ່ານແລ້ວທັງໝົດ */
export const readAllMyNotifications = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    await Notification.update({ read_at: new Date() }, { where: { employee_id: self.employee._uuid, read_at: null, ...appFilter(req) }, silent: true });
    res.status(200).json({ message: "ອ່ານແລ້ວທັງໝົດ" });
  } catch (error) {
    sendError(res, error, "Error reading notifications");
  }
};

/** PUT /notification/me/read/:id — ອ່ານແລ້ວອັນດຽວ (ສະເພາະຂອງຕົນເອງ) */
export const readMyNotification = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const id = Number(decodeId(req));
    if (Number.isInteger(id) && id > 0) {
      await Notification.update({ read_at: new Date() }, { where: { _uuid: id, employee_id: self.employee._uuid, read_at: null }, silent: true });
    }
    res.status(200).json({ message: "ອ່ານແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error reading notification");
  }
};

/** POST /notification/announce { title, body } — HR ແຈ້ງການໃຫ້ພະນັກງານທຸກຄົນທີ່ຍັງເຮັດວຽກຢູ່ */
export const announce = async (req: Request, res: Response) => {
  try {
    const title = String(req.body?.title ?? "").trim();
    const body = String(req.body?.body ?? "").trim();
    if (!title) {
      res.status(400).json({ message: "ກະລຸນາປ້ອນຫົວຂໍ້ແຈ້ງການ" });
      return;
    }
    if (title.length > 150) {
      res.status(400).json({ message: "ຫົວຂໍ້ຍາວໄດ້ບໍ່ເກີນ 150 ຕົວອັກສອນ" });
      return;
    }
    if (body.length > 1000) {
      res.status(400).json({ message: "ເນື້ອໃນຍາວໄດ້ບໍ່ເກີນ 1000 ຕົວອັກສອນ" });
      return;
    }
    await notifyAllWorking({ type: "announcement", title, body: body || null, createdbyid: Number(actorOf(req)) || null });
    res.status(200).json({ message: "ສົ່ງແຈ້ງການໃຫ້ພະນັກງານທຸກຄົນແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error sending announcement");
  }
};

/**
 * POST /app/device-token { token, platform: "android" | "ios", voice: 1 | 0 } — ລົງທະບຽນເຄື່ອງຮັບແຈ້ງເຕືອນເດັ້ງຂຶ້ນຈໍ (FCM token).
 * app ເອີ້ນທຸກເທື່ອທີ່ເຂົ້າລະບົບ / ເປີດແອັບ / token ປ່ຽນ / ເປີດ-ປິດສຽງເວົ້າ; token ຂອງຄົນອື່ນ (ເຄື່ອງດຽວກັນ ປ່ຽນຄົນເຂົ້າລະບົບ)
 * = ຍ້າຍມາຫາຄົນນີ້. ແອັບລຸ້ນເກົ່າບໍ່ສົ່ງ voice = ເປີດ
 */
export const registerDeviceToken = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const token = String(req.body?.token ?? "").trim();
    if (!token || token.length > 255) {
      res.status(400).json({ message: "token ບໍ່ຖືກຕ້ອງ" });
      return;
    }
    const platform = ["android", "ios"].includes(String(req.body?.platform)) ? String(req.body.platform) : null;
    const voice = ["0", "false"].includes(String(req.body?.voice)) ? 0 : 1;
    const values = { employee_id: self.employee._uuid, platform, voice, updatedAt: new Date() };
    // ແອັບສົ່ງ token ດຽວກັນພ້ອມກັນ 2 ເທື່ອໄດ້ (getToken + onTokenRefresh ຕອນໄດ້ token ໃໝ່) — ອັນທີ 2 ຊົນ UNIQUE = ອັບເດດແທນ.
    // ບໍ່ໃຊ້ findOrCreate: MySQL ຕັດຄ່າໃນຂໍ້ຄວາມ duplicate ເຫຼືອ 64 ຕົວ ຈົນ sequelize ໂຍນ error "value … was not equal"
    const [found] = await DeviceToken.update(values, { where: { token } });
    if (!found) {
      try {
        await DeviceToken.create({ token, ...values });
      } catch (error) {
        if (!(error instanceof UniqueConstraintError)) throw error;
        await DeviceToken.update(values, { where: { token } });
      }
    }
    res.status(200).json({ message: "ລົງທະບຽນເຄື່ອງຮັບແຈ້ງເຕືອນແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error registering device token");
  }
};

