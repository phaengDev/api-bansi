"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveRoster = exports.getRoster = exports.deleteShift = exports.updateShift = exports.createShift = exports.getShifts = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const shift_1 = __importDefault(require("../../models/shift"));
const shiftRoster_1 = __importDefault(require("../../models/shiftRoster"));
const employee_1 = __importDefault(require("../../models/employee"));
const attendance_1 = __importDefault(require("../../models/attendance"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const payroll_1 = __importStar(require("../../models/payroll"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const hrHelpers_1 = require("./hrHelpers");
const payrollController_1 = require("./payrollController");
const workCalendar_1 = require("./workCalendar");
const workSchedule_1 = require("./workSchedule");
const workInput_1 = require("./workInput");
/**
 * ກະເຮັດວຽກ (tbl_shift) ແລະ ຕາຕະລາງໝູນກະ (tbl_shift_roster) — ໃຊ້ເມື່ອບໍລິສັດເປີດ use_shifts.
 * ກະ: ລະຫັດສັ້ນ (ເຊັ່ນ A, B, N), ຊື່, ສີ, ເວລາ (ຂ້າມທ່ຽງຄືນໄດ້), ພັກ, ວັນພັກປະຈຳອາທິດ (ບໍ່ຕັ້ງ = ຕາມສາຂາ/ບໍລິສັດ),
 * ເງິນອຸດໜູນຕໍ່ມື້ທີ່ມາວຽກ. ຕາຕະລາງ: ກະຂອງແຕ່ລະຄົນແຕ່ລະມື້ (ທັບກະປະຈຳ) ຫຼື ມື້ພັກ
 */
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
/** ຕາຕະລາງກະ: ເບິ່ງ / ບັນທຶກໄດ້ເທື່ອລະບໍ່ເກີນ */
const MAX_ROSTER_DAYS = 62;
const MAX_ROSTER_ITEMS = 5000;
const present = (row, staff = 0) => {
    const r = row.get({ plain: true });
    return {
        ...r,
        allowance: Math.round(Number(r.allowance) || 0),
        days_off: r.days_off === null ? null : String(r.days_off).split(",").filter((d) => d !== "").map(Number),
        overnight: r.work_end <= r.work_start,
        /** ພະນັກງານທີ່ໃຊ້ກະນີ້ເປັນກະປະຈຳ */
        staff,
    };
};
/** GET /shift/fetch — ທຸກກະ (ລວມທີ່ປິດ) + ຈຳນວນຄົນທີ່ໃຊ້ເປັນກະປະຈຳ */
const getShifts = async (_req, res) => {
    try {
        const [rows, staff] = await Promise.all([
            shift_1.default.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] }),
            employee_1.default.findAll({ where: { work_status: 1, shift_id: { [sequelize_1.Op.ne]: null } }, attributes: ["shift_id"], raw: true }),
        ]);
        const counts = new Map();
        for (const e of staff)
            counts.set(Number(e.shift_id), (counts.get(Number(e.shift_id)) ?? 0) + 1);
        res.status(200).json({ data: rows.map((r) => present(r, counts.get(r._uuid) ?? 0)) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting shifts");
    }
};
exports.getShifts = getShifts;
const parseInput = async (body, existing) => {
    const code = text(body.code, 10);
    if (!code)
        return { error: "ກະລຸນາປ້ອນລະຫັດກະ (ເຊັ່ນ A, B, N)" };
    const name = text(body.name, 100);
    if (!name)
        return { error: "ກະລຸນາປ້ອນຊື່ກະ" };
    const taken = await shift_1.default.findOne({ where: { code, ...(existing ? { _uuid: { [sequelize_1.Op.ne]: existing._uuid } } : {}) } });
    if (taken)
        return { error: `ລະຫັດກະ ${code} ມີແລ້ວ` };
    const hours = (0, workInput_1.parseHours)(body, true);
    if ((0, workInput_1.failed)(hours))
        return hours;
    const rest = (0, workInput_1.parseBreak)(body, hours.work_start, hours.work_end, "ພັກ") ?? { break_start: null, break_end: null };
    if ((0, workInput_1.failed)(rest))
        return rest;
    let daysOff = null;
    if (Number(body.own_days_off) === 1) {
        const parsed = (0, workInput_1.parseDaysOff)(body.days_off);
        if ((0, workInput_1.failed)(parsed))
            return parsed;
        daysOff = parsed.join(",");
    }
    const allowance = Math.round(Number(body.allowance) || 0);
    if (allowance < 0)
        return { error: "ເງິນອຸດໜູນກະຕ້ອງບໍ່ຕິດລົບ" };
    return {
        code,
        name,
        color: (0, workInput_1.parseColor)(body.color),
        ...hours,
        ...rest,
        days_off: daysOff,
        allowance,
        sort: Number.isInteger(Number(body.sort)) ? Number(body.sort) : existing?.sort ?? 0,
        status: body.status === undefined ? existing?.status ?? 1 : Number(body.status) === 0 ? 0 : 1,
    };
};
/** ແຖວເດີມໃນຮູບແບບດຽວກັບ body — PUT ທີ່ສົ່ງມາບາງຊ່ອງ (ເຊັ່ນ ສະວິດ ເປີດ/ປິດ ສົ່ງແຕ່ status) ບໍ່ແຕະຊ່ອງອື່ນ */
const bodyOf = (row) => ({
    code: row.code,
    name: row.name,
    color: row.color,
    work_start: row.work_start,
    work_end: row.work_end,
    break_start: row.break_start ?? "",
    break_end: row.break_end ?? "",
    own_days_off: row.days_off === null ? 0 : 1,
    days_off: row.days_off ?? "",
    allowance: row.allowance,
    sort: row.sort,
    status: row.status,
});
/** POST /shift/create */
const createShift = async (req, res) => {
    try {
        const input = await parseInput(req.body || {}, null);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        const row = await shift_1.default.create({ ...input, createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null });
        res.status(200).json({ message: "Successfully created shift", data: present(row) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating shift");
    }
};
exports.createShift = createShift;
/** PUT /shift/:id — ເວລາ / ວັນພັກ / ເງິນອຸດໜູນ ປ່ຽນ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ (ການເຂົ້າວຽກທີ່ບັນທຶກແລ້ວບໍ່ປ່ຽນ) */
const updateShift = async (req, res) => {
    try {
        const row = await shift_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບກະ" });
            return;
        }
        const input = await parseInput({ ...bodyOf(row), ...(req.body || {}) }, row);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        const keys = ["work_start", "work_end", "break_start", "break_end", "days_off", "allowance"];
        const changed = keys.some((k) => String(input[k] ?? "") !== String(k === "allowance" ? Math.round(Number(row.allowance) || 0) : row[k] ?? ""));
        await row.update({ ...input, updatedAt: new Date() });
        if (changed)
            await (0, payrollController_1.syncDraftPayrolls)();
        res.status(200).json({ message: "Successfully updated shift", data: present(row) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating shift");
    }
};
exports.updateShift = updateShift;
/** DELETE /shift/:id — ລຶບໄດ້ສະເພາະກະທີ່ບໍ່ເຄີຍໃຊ້ (ບໍ່ມີຄົນໃຊ້ເປັນກະປະຈຳ, ບໍ່ຢູ່ໃນຕາຕະລາງ, ບໍ່ມີການເຂົ້າວຽກ) — ອື່ນ = ປິດແທນ */
const deleteShift = async (req, res) => {
    try {
        const row = await shift_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບກະ" });
            return;
        }
        const [staff, rostered, worked] = await Promise.all([
            employee_1.default.count({ where: { shift_id: row._uuid } }),
            shiftRoster_1.default.count({ where: { shift_id: row._uuid } }),
            attendance_1.default.count({ where: { shift_id: row._uuid } }),
        ]);
        if (staff || rostered || worked) {
            res.status(400).json({
                message: staff
                    ? `ກະນີ້ເປັນກະປະຈຳຂອງພະນັກງານ ${staff} ຄົນ — ປ່ຽນກະຂອງເຂົາກ່ອນ ຫຼື ປິດກະແທນ`
                    : "ກະນີ້ຖືກໃຊ້ໃນຕາຕະລາງ / ການເຂົ້າວຽກແລ້ວ — ລຶບບໍ່ໄດ້ (ປິດກະແທນ)",
            });
            return;
        }
        await row.destroy();
        res.status(200).json({ message: "Successfully deleted shift" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting shift");
    }
};
exports.deleteShift = deleteShift;
// ================= ຕາຕະລາງໝູນກະ
const datesBetween = (start, end) => {
    const dates = [];
    for (const d = (0, moment_1.default)(start, "YYYY-MM-DD"); d.format("YYYY-MM-DD") <= end; d.add(1, "day"))
        dates.push(d.format("YYYY-MM-DD"));
    return dates;
};
/** ເດືອນທີ່ຈ່າຍເງິນເດືອນແລ້ວໃນລາຍການວັນທີ — ຕາຕະລາງຂອງເດືອນນັ້ນແກ້ບໍ່ໄດ້ */
const paidPeriods = async (dates) => {
    const periods = [...new Set(dates.map((d) => d.slice(0, 7)))];
    if (!periods.length)
        return new Set();
    const rows = await payroll_1.default.findAll({ where: { period: { [sequelize_1.Op.in]: periods }, status: payroll_1.PAYROLL_LOCKED }, attributes: ["period"], raw: true });
    return new Set(rows.map((r) => String(r.period)));
};
/**
 * POST /shift/roster { start, end, branch_id?, department_id? } — ຕາຕະລາງກະຂອງພະນັກງານທີ່ເຮັດວຽກໃນຊ່ວງ:
 * ແຕ່ລະຄົນ: ກະປະຈຳ, ກະຂອງແຕ່ລະມື້ (shift_ids — null = ບໍ່ມີກະ/ພັກ), ເຮັດວຽກບໍ່ (workdays), ມາຈາກຕາຕະລາງບໍ່ (rostered)
 */
const getRoster = async (req, res) => {
    try {
        const body = req.body || {};
        const start = (0, bansiHelpers_1.toDateOnly)(body.start);
        const end = (0, bansiHelpers_1.toDateOnly)(body.end);
        if (!start || !end || end < start) {
            res.status(400).json({ message: "ຊ່ວງວັນທີບໍ່ຖືກຕ້ອງ" });
            return;
        }
        const dates = datesBetween(start, end);
        if (dates.length > MAX_ROSTER_DAYS) {
            res.status(400).json({ message: `ເບິ່ງຕາຕະລາງໄດ້ເທື່ອລະບໍ່ເກີນ ${MAX_ROSTER_DAYS} ມື້` });
            return;
        }
        const branchRaw = body.branch_id;
        const branchId = branchRaw === undefined || branchRaw === null || String(branchRaw) === "" ? null : Number(branchRaw);
        const departmentId = Number(body.department_id) || null;
        const [employees, sched, shifts, paid] = await Promise.all([
            employee_1.default.findAll({
                where: {
                    ...(departmentId ? { department_id: departmentId } : {}),
                    ...(branchId === null ? {} : { branch_id: branchId === 0 ? null : branchId }),
                },
                attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "department_id", "position_id", "branch_id", "shift_id", "start_date", "end_date", "work_status"],
                include: [
                    { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
                    { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
                ],
                order: [["emp_code", "ASC"]],
            }),
            (0, workSchedule_1.loadSchedule)(start, end),
            shift_1.default.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] }),
            paidPeriods(dates),
        ]);
        const staff = employees.filter((e) => dates.some((d) => (0, workCalendar_1.employedOn)(e, d)));
        res.status(200).json({
            start,
            end,
            use_shifts: sched.useShifts,
            shifts: shifts.map(workSchedule_1.shiftRefOf).map((s, i) => ({ ...s, status: shifts[i].status })),
            days: dates.map((date) => ({ date, holiday: sched.holidays.get(date) ?? null, locked: paid.has(date.slice(0, 7)) })),
            data: staff.map((e) => {
                const plans = dates.map((d) => (0, workSchedule_1.planOf)(sched, e, d));
                return {
                    employee: {
                        _uuid: e._uuid,
                        emp_code: e.emp_code,
                        first_name: e.first_name,
                        last_name: e.last_name,
                        profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
                        department: e.department ?? null,
                        position: e.position ?? null,
                        branch_id: e.branch_id,
                        shift_id: e.shift_id,
                    },
                    employed: dates.map((d) => (0, workCalendar_1.employedOn)(e, d)),
                    shift_ids: plans.map((p) => p.shift?._uuid ?? null),
                    workdays: plans.map((p) => p.workday),
                    rostered: plans.map((p) => p.rostered),
                };
            }),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting shift roster");
    }
};
exports.getRoster = getRoster;
/**
 * POST /shift/roster/save { items: [{ employee_id, work_date, shift_id }] } — ຈັດກະຫຼາຍມື້ພ້ອມກັນ:
 * shift_id = ກະ, null = ມື້ພັກ, "default" = ລຶບອອກຈາກຕາຕະລາງ (ກັບໄປໃຊ້ກະປະຈຳ / ເວລາປົກກະຕິ).
 * ເດືອນທີ່ຈ່າຍເງິນເດືອນແລ້ວ ແກ້ບໍ່ໄດ້. ມື້ທີ່ມີການເຂົ້າວຽກແລ້ວ = ຄິດມາຊ້າ/ອອກກ່ອນ ໃໝ່ຕາມກະໃໝ່
 */
const saveRoster = async (req, res) => {
    try {
        const raw = Array.isArray(req.body?.items) ? req.body.items : [];
        const fail = (message) => res.status(400).json({ message });
        if (!raw.length)
            return fail("ບໍ່ມີລາຍການໃຫ້ບັນທຶກ");
        if (raw.length > MAX_ROSTER_ITEMS)
            return fail(`ບັນທຶກໄດ້ເທື່ອລະບໍ່ເກີນ ${MAX_ROSTER_ITEMS} ລາຍການ`);
        const shifts = new Map((await shift_1.default.findAll()).map((s) => [s._uuid, s]));
        const items = new Map();
        for (const item of raw) {
            const employeeId = Number(item?.employee_id);
            const date = (0, bansiHelpers_1.toDateOnly)(item?.work_date);
            if (!Number.isInteger(employeeId) || employeeId <= 0 || !date)
                return fail("ລາຍການບໍ່ຖືກຕ້ອງ");
            let shiftId;
            if (item?.shift_id === "default")
                shiftId = "default";
            else if (item?.shift_id === null || item?.shift_id === "" || item?.shift_id === undefined)
                shiftId = null;
            else {
                shiftId = Number(item.shift_id);
                const shift = shifts.get(shiftId);
                if (!shift)
                    return fail("ບໍ່ພົບກະທີ່ເລືອກ");
                if (Number(shift.status) !== 1)
                    return fail(`ກະ ${shift.code} ຖືກປິດແລ້ວ`);
            }
            items.set(`${employeeId}|${date}`, { employee_id: employeeId, work_date: date, shift_id: shiftId });
        }
        const list = [...items.values()];
        const dates = [...new Set(list.map((x) => x.work_date))];
        const paid = await paidPeriods(dates);
        const locked = dates.find((d) => paid.has(d.slice(0, 7)));
        if (locked)
            return fail(`ເດືອນ ${(0, moment_1.default)(locked).format("MM/YYYY")} ຈ່າຍເງິນເດືອນແລ້ວ — ແກ້ຕາຕະລາງກະບໍ່ໄດ້`);
        const employeeIds = [...new Set(list.map((x) => x.employee_id))];
        const found = await employee_1.default.count({ where: { _uuid: { [sequelize_1.Op.in]: employeeIds } } });
        if (found !== employeeIds.length)
            return fail("ບໍ່ພົບພະນັກງານບາງຄົນ");
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const t = await shiftRoster_1.default.sequelize.transaction();
        try {
            const existing = await shiftRoster_1.default.findAll({
                where: { employee_id: { [sequelize_1.Op.in]: employeeIds }, work_date: { [sequelize_1.Op.in]: dates } },
                transaction: t,
                lock: t.LOCK.UPDATE,
            });
            const byKey = new Map(existing.map((r) => [`${r.employee_id}|${r.work_date}`, r]));
            const removeIds = [];
            const create = [];
            for (const x of list) {
                const row = byKey.get(`${x.employee_id}|${x.work_date}`);
                if (x.shift_id === "default") {
                    if (row)
                        removeIds.push(row._uuid);
                }
                else if (row) {
                    if (row.shift_id !== x.shift_id)
                        await row.update({ shift_id: x.shift_id, updatedbyid: actor, updatedAt: new Date() }, { transaction: t });
                }
                else {
                    create.push({ employee_id: x.employee_id, work_date: x.work_date, shift_id: x.shift_id, updatedbyid: actor });
                }
            }
            if (removeIds.length)
                await shiftRoster_1.default.destroy({ where: { _uuid: { [sequelize_1.Op.in]: removeIds } }, transaction: t });
            if (create.length)
                await shiftRoster_1.default.bulkCreate(create, { transaction: t });
            // ມື້ທີ່ບັນທຶກການເຂົ້າວຽກແລ້ວ — ຄິດມາຊ້າ / ອອກກ່ອນ ໃໝ່ຕາມກະໃໝ່
            const worked = await attendance_1.default.findAll({
                where: { employee_id: { [sequelize_1.Op.in]: employeeIds }, work_date: { [sequelize_1.Op.in]: dates }, status: workCalendar_1.PRESENT },
                transaction: t,
            });
            if (worked.length) {
                const sorted = [...dates].sort();
                const sched = await (0, workSchedule_1.loadSchedule)(sorted[0], sorted[sorted.length - 1], employeeIds, t);
                const people = new Map((await employee_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: employeeIds } }, attributes: ["_uuid", "branch_id", "shift_id"], transaction: t })).map((e) => [e._uuid, e]));
                for (const row of worked) {
                    if (!items.has(`${row.employee_id}|${row.work_date}`))
                        continue;
                    const emp = people.get(Number(row.employee_id));
                    if (!emp)
                        continue;
                    const plan = (0, workSchedule_1.planOf)(sched, emp, String(row.work_date));
                    await row.update({
                        shift_id: plan.shift?._uuid ?? null,
                        ...(0, workCalendar_1.lateEarlyOf)(plan.rules, String(row.work_date), row.check_in, row.check_out, plan.workday),
                    }, { transaction: t });
                }
            }
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        await (0, payrollController_1.syncDraftPayrollForDates)(dates, employeeIds);
        res.status(200).json({ message: "Successfully saved shift roster", data: { saved: list.length } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving shift roster");
    }
};
exports.saveRoster = saveRoster;
