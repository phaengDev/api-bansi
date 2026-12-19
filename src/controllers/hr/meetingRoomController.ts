import { Request, Response } from "express";
import { Op } from "sequelize";
import { MEETING_ACTIVE, Meeting, MeetingRoom, MeetingSetting } from "../../models/meeting";
import Branch from "../../models/branch";
import { sendError } from "../bansi/bansiHelpers";
import { lateMinutes, numberId, paramId, text } from "./meetingKit";
import { todayLao } from "./workCalendar";

/**
 * ຫ້ອງປະຊຸມ ແລະ ຕັ້ງຄ່າການປະຊຸມ (HR ທີ່ມີເມນູ "ການປະຊຸມ") — ຂອງແຕ່ລະບໍລິສັດ:
 * GET /meeting/room, POST /meeting/room, PUT / DELETE /meeting/room/:id; GET / PUT /meeting/setting { late_minutes }
 */

/** GET /meeting/room — ທຸກຫ້ອງ (ລວມທີ່ປິດ) + ຈຳນວນນັດທີ່ຈະມາ */
export const getMeetingRooms = async (_req: Request, res: Response) => {
  try {
    const [rooms, booked, late] = await Promise.all([
      MeetingRoom.findAll({ include: [{ model: Branch, as: "branch", attributes: ["_uuid", "name"] }], order: [["status", "DESC"], ["sort", "ASC"], ["name", "ASC"]] }),
      Meeting.count({ where: { room_id: { [Op.ne]: null }, status: MEETING_ACTIVE, meeting_date: { [Op.gte]: todayLao() } } as any, group: ["room_id"] }) as unknown as Promise<{ room_id: number; count: number }[]>,
      lateMinutes(),
    ]);
    const counts = new Map(booked.map((b) => [Number(b.room_id), Number(b.count)]));
    res.status(200).json({ data: rooms.map((r) => ({ ...(r.get({ plain: true }) as any), upcoming: counts.get(r._uuid) ?? 0 })), setting: { late_minutes: late } });
  } catch (error) {
    sendError(res, error, "Error getting meeting rooms");
  }
};

const readRoom = async (body: any, existing: MeetingRoom | null): Promise<Record<string, unknown> | { error: string }> => {
  const name = text(body.name, 120);
  if (!name) return { error: "ກະລຸນາປ້ອນຊື່ຫ້ອງ" };
  if (await MeetingRoom.count({ where: { name, ...(existing ? { _uuid: { [Op.ne]: existing._uuid } } : {}) } })) return { error: `ຫ້ອງ "${name}" ມີແລ້ວ` };
  const branchId = numberId(body.branch_id);
  if (branchId && !(await Branch.count({ where: { _uuid: branchId } }))) return { error: "ບໍ່ພົບສາຂາ" };
  const seats = body.seats === null || body.seats === undefined || body.seats === "" ? null : Number(body.seats);
  if (seats !== null && (!Number.isInteger(seats) || seats < 1 || seats > 5000)) return { error: "ຈຳນວນບ່ອນນັ່ງບໍ່ຖືກຕ້ອງ" };
  return { name, branch_id: branchId, seats, note: text(body.note, 255), status: Number(body.status ?? existing?.status ?? 1) === 0 ? 0 : 1 };
};

export const createMeetingRoom = async (req: Request, res: Response) => {
  try {
    const values = await readRoom(req.body || {}, null);
    if ("error" in values) {
      res.status(400).json({ message: values.error });
      return;
    }
    res.status(200).json({ message: "ເພີ່ມຫ້ອງປະຊຸມແລ້ວ", data: await MeetingRoom.create({ ...values, sort: await MeetingRoom.count() }) });
  } catch (error) {
    sendError(res, error, "Error creating meeting room");
  }
};

/** PUT /meeting/room/:id — ສົ່ງມາບາງຊ່ອງ (ເຊັ່ນ ສະວິດ ເປີດ / ປິດ) ກໍ່ໄດ້ */
export const updateMeetingRoom = async (req: Request, res: Response) => {
  try {
    const row = await MeetingRoom.findByPk(paramId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຫ້ອງປະຊຸມ" });
      return;
    }
    const values = await readRoom({ ...(row.get({ plain: true }) as any), ...(req.body || {}) }, row);
    if ("error" in values) {
      res.status(400).json({ message: values.error });
      return;
    }
    await row.update({ ...values, updatedAt: new Date() });
    res.status(200).json({ message: "ແກ້ໄຂຫ້ອງປະຊຸມແລ້ວ", data: row });
  } catch (error) {
    sendError(res, error, "Error updating meeting room");
  }
};

/** DELETE /meeting/room/:id — ມີປະຊຸມໃຊ້ແລ້ວ = ປິດແທນ (ນັດເກົ່າຍັງສະແດງຊື່ຫ້ອງ) */
export const deleteMeetingRoom = async (req: Request, res: Response) => {
  try {
    const row = await MeetingRoom.findByPk(paramId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຫ້ອງປະຊຸມ" });
      return;
    }
    if (await Meeting.count({ where: { room_id: row._uuid } })) {
      await row.update({ status: 0, updatedAt: new Date() });
      res.status(200).json({ message: "ມີປະຊຸມໃຊ້ຫ້ອງນີ້ແລ້ວ — ປິດໃຊ້ງານແທນການລຶບ" });
      return;
    }
    await row.destroy();
    res.status(200).json({ message: "ລຶບຫ້ອງປະຊຸມແລ້ວ" });
  } catch (error) {
    sendError(res, error, "Error deleting meeting room");
  }
};

/** PUT /meeting/setting { late_minutes } */
export const saveMeetingSetting = async (req: Request, res: Response) => {
  try {
    const late = Number(req.body?.late_minutes);
    if (!Number.isInteger(late) || late < 0 || late > 120) {
      res.status(400).json({ message: "ນາທີຜ່ອນຜັນ ຕ້ອງເປັນ 0–120" });
      return;
    }
    const row = await MeetingSetting.findOne({ order: [["_uuid", "ASC"]] });
    if (row) await row.update({ late_minutes: late, updatedAt: new Date() });
    else await MeetingSetting.create({ late_minutes: late });
    res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: { late_minutes: late } });
  } catch (error) {
    sendError(res, error, "Error saving meeting setting");
  }
};
