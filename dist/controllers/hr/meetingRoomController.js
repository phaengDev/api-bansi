"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveMeetingSetting = exports.deleteMeetingRoom = exports.updateMeetingRoom = exports.createMeetingRoom = exports.getMeetingRooms = void 0;
const sequelize_1 = require("sequelize");
const meeting_1 = require("../../models/meeting");
const branch_1 = __importDefault(require("../../models/branch"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const meetingKit_1 = require("./meetingKit");
const workCalendar_1 = require("./workCalendar");
/**
 * ຫ້ອງປະຊຸມ ແລະ ຕັ້ງຄ່າການປະຊຸມ (HR ທີ່ມີເມນູ "ການປະຊຸມ") — ຂອງແຕ່ລະບໍລິສັດ:
 * GET /meeting/room, POST /meeting/room, PUT / DELETE /meeting/room/:id; GET / PUT /meeting/setting { late_minutes }
 */
/** GET /meeting/room — ທຸກຫ້ອງ (ລວມທີ່ປິດ) + ຈຳນວນນັດທີ່ຈະມາ */
const getMeetingRooms = async (_req, res) => {
    try {
        const [rooms, booked, late] = await Promise.all([
            meeting_1.MeetingRoom.findAll({ include: [{ model: branch_1.default, as: "branch", attributes: ["_uuid", "name"] }], order: [["status", "DESC"], ["sort", "ASC"], ["name", "ASC"]] }),
            meeting_1.Meeting.count({ where: { room_id: { [sequelize_1.Op.ne]: null }, status: meeting_1.MEETING_ACTIVE, meeting_date: { [sequelize_1.Op.gte]: (0, workCalendar_1.todayLao)() } }, group: ["room_id"] }),
            (0, meetingKit_1.lateMinutes)(),
        ]);
        const counts = new Map(booked.map((b) => [Number(b.room_id), Number(b.count)]));
        res.status(200).json({ data: rooms.map((r) => ({ ...r.get({ plain: true }), upcoming: counts.get(r._uuid) ?? 0 })), setting: { late_minutes: late } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting meeting rooms");
    }
};
exports.getMeetingRooms = getMeetingRooms;
const readRoom = async (body, existing) => {
    const name = (0, meetingKit_1.text)(body.name, 120);
    if (!name)
        return { error: "ກະລຸນາປ້ອນຊື່ຫ້ອງ" };
    if (await meeting_1.MeetingRoom.count({ where: { name, ...(existing ? { _uuid: { [sequelize_1.Op.ne]: existing._uuid } } : {}) } }))
        return { error: `ຫ້ອງ "${name}" ມີແລ້ວ` };
    const branchId = (0, meetingKit_1.numberId)(body.branch_id);
    if (branchId && !(await branch_1.default.count({ where: { _uuid: branchId } })))
        return { error: "ບໍ່ພົບສາຂາ" };
    const seats = body.seats === null || body.seats === undefined || body.seats === "" ? null : Number(body.seats);
    if (seats !== null && (!Number.isInteger(seats) || seats < 1 || seats > 5000))
        return { error: "ຈຳນວນບ່ອນນັ່ງບໍ່ຖືກຕ້ອງ" };
    return { name, branch_id: branchId, seats, note: (0, meetingKit_1.text)(body.note, 255), status: Number(body.status ?? existing?.status ?? 1) === 0 ? 0 : 1 };
};
const createMeetingRoom = async (req, res) => {
    try {
        const values = await readRoom(req.body || {}, null);
        if ("error" in values) {
            res.status(400).json({ message: values.error });
            return;
        }
        res.status(200).json({ message: "ເພີ່ມຫ້ອງປະຊຸມແລ້ວ", data: await meeting_1.MeetingRoom.create({ ...values, sort: await meeting_1.MeetingRoom.count() }) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating meeting room");
    }
};
exports.createMeetingRoom = createMeetingRoom;
/** PUT /meeting/room/:id — ສົ່ງມາບາງຊ່ອງ (ເຊັ່ນ ສະວິດ ເປີດ / ປິດ) ກໍ່ໄດ້ */
const updateMeetingRoom = async (req, res) => {
    try {
        const row = await meeting_1.MeetingRoom.findByPk((0, meetingKit_1.paramId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບຫ້ອງປະຊຸມ" });
            return;
        }
        const values = await readRoom({ ...row.get({ plain: true }), ...(req.body || {}) }, row);
        if ("error" in values) {
            res.status(400).json({ message: values.error });
            return;
        }
        await row.update({ ...values, updatedAt: new Date() });
        res.status(200).json({ message: "ແກ້ໄຂຫ້ອງປະຊຸມແລ້ວ", data: row });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating meeting room");
    }
};
exports.updateMeetingRoom = updateMeetingRoom;
/** DELETE /meeting/room/:id — ມີປະຊຸມໃຊ້ແລ້ວ = ປິດແທນ (ນັດເກົ່າຍັງສະແດງຊື່ຫ້ອງ) */
const deleteMeetingRoom = async (req, res) => {
    try {
        const row = await meeting_1.MeetingRoom.findByPk((0, meetingKit_1.paramId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບຫ້ອງປະຊຸມ" });
            return;
        }
        if (await meeting_1.Meeting.count({ where: { room_id: row._uuid } })) {
            await row.update({ status: 0, updatedAt: new Date() });
            res.status(200).json({ message: "ມີປະຊຸມໃຊ້ຫ້ອງນີ້ແລ້ວ — ປິດໃຊ້ງານແທນການລຶບ" });
            return;
        }
        await row.destroy();
        res.status(200).json({ message: "ລຶບຫ້ອງປະຊຸມແລ້ວ" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting meeting room");
    }
};
exports.deleteMeetingRoom = deleteMeetingRoom;
/** PUT /meeting/setting { late_minutes } */
const saveMeetingSetting = async (req, res) => {
    try {
        const late = Number(req.body?.late_minutes);
        if (!Number.isInteger(late) || late < 0 || late > 120) {
            res.status(400).json({ message: "ນາທີຜ່ອນຜັນ ຕ້ອງເປັນ 0–120" });
            return;
        }
        const row = await meeting_1.MeetingSetting.findOne({ order: [["_uuid", "ASC"]] });
        if (row)
            await row.update({ late_minutes: late, updatedAt: new Date() });
        else
            await meeting_1.MeetingSetting.create({ late_minutes: late });
        res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: { late_minutes: late } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving meeting setting");
    }
};
exports.saveMeetingSetting = saveMeetingSetting;
