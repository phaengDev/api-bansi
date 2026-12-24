import { Request, Response } from "express";
import moment from "moment";
import { Op } from "sequelize";
import Shift from "../../models/shift";
import ShiftRoster from "../../models/shiftRoster";
import ShiftExtra from "../../models/shiftExtra";
import Employee from "../../models/employee";
import Attendance from "../../models/attendance";
import Department from "../../models/department";
import Position from "../../models/position";
import { lockedDateChecker } from "./payCycle";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { profileUrl } from "./hrHelpers";
import { syncDraftPayrollForDates, syncDraftPayrolls } from "./payrollController";
import { PRESENT, clockText, employedOn } from "./workCalendar";
import { baseRulesOf, blocksOf, loadSchedule, overlapOf, planOf, shiftRefOf, shiftRulesOf } from "./workSchedule";
import { replanValues } from "./attendanceController";
import { lostExtraOf } from "./dayParts";
import { notifyRosterChange, rosterPlans } from "./mySchedule";
import { failed, parseBreak, parseColor, parseDaysOff, parseHours } from "./workInput";

/**
 * ກະເຮັດວຽກ (tbl_shift) ແລະ ຕາຕະລາງໝູນກະ (tbl_shift_roster) — ໃຊ້ເມື່ອບໍລິສັດເປີດ use_shifts.
 * ກະ: ລະຫັດສັ້ນ (ເຊັ່ນ A, B, N), ຊື່, ສີ, ເວລາ (ຂ້າມທ່ຽງຄືນໄດ້), ພັກ, ວັນພັກປະຈຳອາທິດ (ບໍ່ຕັ້ງ = ຕາມສາຂາ/ບໍລິສັດ)
 * ຫຼື ພັກໝູນ N ມື້/ອາທິດ ຕາມຕາຕະລາງ, ເງິນອຸດໜູນຕໍ່ມື້ທີ່ມາວຽກ, ກະແບ່ງ 2 ຊ່ວງ (split — ສະແກນແຍກ, ຕ້ອງມີເວລາພັກ).
 * ຕາຕະລາງ: ກະຂອງແຕ່ລະຄົນແຕ່ລະມື້ (ທັບກະປະຈຳ) ຫຼື ມື້ພັກ + ກະເພີ່ມ (tbl_shift_extra — ເຮັດ 2 ກະໃນມື້ດຽວ, ບໍ່ແມ່ນ OT)
 */

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
/** ຕາຕະລາງກະ: ເບິ່ງ / ບັນທຶກໄດ້ເທື່ອລະບໍ່ເກີນ */
const MAX_ROSTER_DAYS = 62;
const MAX_ROSTER_ITEMS = 5000;
/** ວັນພັກຂອງກະ (own_days_off): 0 ຕາມສາຂາ/ບໍລິສັດ, 1 ວັນພັກປະຈຳອາທິດຂອງກະເອງ, 2 ພັກໝູນ N ມື້/ອາທິດ ຕາມຕາຕະລາງ */
const DAYS_OFF_OWN = 1;
const DAYS_OFF_ROTATING = 2;

const present = (row: Shift, staff = 0) => {
  const r: any = row.get({ plain: true });
  return {
    ...r,
    allowance: Math.round(Number(r.allowance) || 0),
    days_off: r.days_off === null ? null : String(r.days_off).split(",").filter((d: string) => d !== "").map(Number),
    weekly_off: r.weekly_off === null || r.weekly_off === undefined ? null : Number(r.weekly_off),
    overnight: r.work_end <= r.work_start,
    split: Number(r.split) === 1 ? 1 : 0,
    /** ພະນັກງານທີ່ໃຊ້ກະນີ້ເປັນກະປະຈຳ */
    staff,
  };
};

/** GET /shift/fetch — ທຸກກະ (ລວມທີ່ປິດ) + ຈຳນວນຄົນທີ່ໃຊ້ເປັນກະປະຈຳ */
export const getShifts = async (_req: Request, res: Response) => {
  try {
    const [rows, staff] = await Promise.all([
      Shift.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] }),
      Employee.findAll({ where: { work_status: 1, shift_id: { [Op.ne]: null } }, attributes: ["shift_id"], raw: true }),
    ]);
    const counts = new Map<number, number>();
    for (const e of staff as any[]) counts.set(Number(e.shift_id), (counts.get(Number(e.shift_id)) ?? 0) + 1);
    res.status(200).json({ data: rows.map((r) => present(r, counts.get(r._uuid) ?? 0)) });
  } catch (error) {
    sendError(res, error, "Error getting shifts");
  }
};

const parseInput = async (body: any, existing: Shift | null): Promise<Record<string, unknown> | { error: string }> => {
  const code = text(body.code, 10);
  if (!code) return { error: "ກະລຸນາປ້ອນລະຫັດກະ (ເຊັ່ນ A, B, N)" };
  const name = text(body.name, 100);
  if (!name) return { error: "ກະລຸນາປ້ອນຊື່ກະ" };
  const taken = await Shift.findOne({ where: { code, ...(existing ? { _uuid: { [Op.ne]: existing._uuid } } : {}) } });
  if (taken) return { error: `ລະຫັດກະ ${code} ມີແລ້ວ` };

  const hours = parseHours(body, true);
  if (failed(hours)) return hours;
  const rest = parseBreak(body, hours.work_start, hours.work_end, "ພັກ") ?? { break_start: null, break_end: null };
  if (failed(rest)) return rest;

  // ພັກໝູນ = ບໍ່ມີວັນພັກປະຈຳ ("") — ທຸກມື້ເປັນມື້ເຮັດວຽກ ຈົນກວ່າຈະໝາຍພັກໃນຕາຕະລາງ
  let daysOff: string | null = null;
  let weeklyOff: number | null = null;
  const mode = Number(body.own_days_off);
  if (mode === DAYS_OFF_ROTATING) {
    weeklyOff = Number(body.weekly_off);
    if (!Number.isInteger(weeklyOff) || weeklyOff < 1 || weeklyOff > 6) return { error: "ຈຳນວນມື້ພັກຕໍ່ອາທິດ ຕ້ອງແມ່ນ 1–6 ມື້" };
    daysOff = "";
  } else if (mode === DAYS_OFF_OWN) {
    const parsed = parseDaysOff(body.days_off);
    if (failed(parsed)) return parsed;
    daysOff = parsed.join(",");
  }
  const allowance = Math.round(Number(body.allowance) || 0);
  if (allowance < 0) return { error: "ເງິນອຸດໜູນກະຕ້ອງບໍ່ຕິດລົບ" };
  // ກະແບ່ງ 2 ຊ່ວງ: ເວລາພັກ = ເວລາລະຫວ່າງ 2 ຊ່ວງ (ບໍ່ຢູ່ບ່ອນເຮັດວຽກ — ສະແກນອອກ ແລະ ເຂົ້າໃໝ່)
  const split = Number(body.split) === 1 || body.split === true ? 1 : 0;
  if (split && !rest.break_start) return { error: "ກະແບ່ງ 2 ຊ່ວງ ຕ້ອງມີເວລາພັກ (ເວລາລະຫວ່າງ 2 ຊ່ວງ)" };

  return {
    code,
    name,
    color: parseColor(body.color),
    ...hours,
    ...rest,
    days_off: daysOff,
    weekly_off: weeklyOff,
    allowance,
    split,
    sort: Number.isInteger(Number(body.sort)) ? Number(body.sort) : existing?.sort ?? 0,
    status: body.status === undefined ? existing?.status ?? 1 : Number(body.status) === 0 ? 0 : 1,
  };
};

/** ແຖວເດີມໃນຮູບແບບດຽວກັບ body — PUT ທີ່ສົ່ງມາບາງຊ່ອງ (ເຊັ່ນ ສະວິດ ເປີດ/ປິດ ສົ່ງແຕ່ status) ບໍ່ແຕະຊ່ອງອື່ນ */
const bodyOf = (row: Shift) => ({
  code: row.code,
  name: row.name,
  color: row.color,
  work_start: row.work_start,
  work_end: row.work_end,
  break_start: row.break_start ?? "",
  break_end: row.break_end ?? "",
  own_days_off: row.weekly_off ? DAYS_OFF_ROTATING : row.days_off === null ? 0 : DAYS_OFF_OWN,
  days_off: row.days_off ?? "",
  weekly_off: row.weekly_off,
  allowance: row.allowance,
  split: row.split,
  sort: row.sort,
  status: row.status,
});

/** POST /shift/create */
export const createShift = async (req: Request, res: Response) => {
  try {
    const input = await parseInput(req.body || {}, null);
    if ("error" in input) {
      res.status(400).json({ message: input.error });
      return;
    }
    const row = await Shift.create({ ...input, createdbyid: Number(actorOf(req)) || null });
    res.status(200).json({ message: "Successfully created shift", data: present(row) });
  } catch (error) {
    sendError(res, error, "Error creating shift");
  }
};

/** PUT /shift/:id — ເວລາ / ວັນພັກ / ເງິນອຸດໜູນ ປ່ຽນ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ (ການເຂົ້າວຽກທີ່ບັນທຶກແລ້ວບໍ່ປ່ຽນ) */
export const updateShift = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await Shift.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບກະ" });
      return;
    }
    const input = await parseInput({ ...bodyOf(row), ...(req.body || {}) }, row);
    if ("error" in input) {
      res.status(400).json({ message: input.error });
      return;
    }
    const keys = ["work_start", "work_end", "break_start", "break_end", "days_off", "allowance", "split"];
    const changed = keys.some((k) => String((input as any)[k] ?? "") !== String(k === "allowance" ? Math.round(Number(row.allowance) || 0) : (row as any)[k] ?? ""));
    await row.update({ ...input, updatedAt: new Date() });
    if (changed) await syncDraftPayrolls();
    res.status(200).json({ message: "Successfully updated shift", data: present(row) });
  } catch (error) {
    sendError(res, error, "Error updating shift");
  }
};

/** DELETE /shift/:id — ລຶບໄດ້ສະເພາະກະທີ່ບໍ່ເຄີຍໃຊ້ (ບໍ່ມີຄົນໃຊ້ເປັນກະປະຈຳ, ບໍ່ຢູ່ໃນຕາຕະລາງ, ບໍ່ມີການເຂົ້າວຽກ) — ອື່ນ = ປິດແທນ */
export const deleteShift = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await Shift.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບກະ" });
      return;
    }
    const [staff, rostered, extra, worked] = await Promise.all([
      Employee.count({ where: { shift_id: row._uuid } }),
      ShiftRoster.count({ where: { shift_id: row._uuid } }),
      ShiftExtra.count({ where: { shift_id: row._uuid } }),
      Attendance.count({ where: { shift_id: row._uuid } }),
    ]);
    if (staff || rostered || extra || worked) {
      res.status(400).json({
        message: staff
          ? `ກະນີ້ເປັນກະປະຈຳຂອງພະນັກງານ ${staff} ຄົນ — ປ່ຽນກະຂອງເຂົາກ່ອນ ຫຼື ປິດກະແທນ`
          : "ກະນີ້ຖືກໃຊ້ໃນຕາຕະລາງ / ການເຂົ້າວຽກແລ້ວ — ລຶບບໍ່ໄດ້ (ປິດກະແທນ)",
      });
      return;
    }
    await row.destroy();
    res.status(200).json({ message: "Successfully deleted shift" });
  } catch (error) {
    sendError(res, error, "Error deleting shift");
  }
};

// ================= ຕາຕະລາງໝູນກະ

const datesBetween = (start: string, end: string) => {
  const dates: string[] = [];
  for (const d = moment(start, "YYYY-MM-DD"); d.format("YYYY-MM-DD") <= end; d.add(1, "day")) dates.push(d.format("YYYY-MM-DD"));
  return dates;
};

/** ວັນທີທີ່ຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວ (ວັນຕັດຮອບ — payCycle) — ຕາຕະລາງກະຂອງມື້ນັ້ນແກ້ບໍ່ໄດ້ */
const paidPeriods = async (dates: string[]) => {
  const lockedOn = await lockedDateChecker();
  return new Set(dates.filter((d) => !!lockedOn(d)));
};

/**
 * POST /shift/roster { start, end, branch_id?, department_id? } — ຕາຕະລາງກະຂອງພະນັກງານທີ່ເຮັດວຽກໃນຊ່ວງ:
 * ແຕ່ລະຄົນ: ກະປະຈຳ, ກະຂອງແຕ່ລະມື້ (shift_ids — null = ບໍ່ມີກະ/ພັກ), ເຮັດວຽກບໍ່ (workdays), ມາຈາກຕາຕະລາງບໍ່ (rostered),
 * ເວລາປົກກະຕິຂອງຄົນ ບໍ່ນັບກະ (employee.hours — ໜ້າເວັບກວດກະເພີ່ມທັບເວລາ),
 * ເຮັດວຽກບໍ່ຖ້າບໍ່ມີຕາຕະລາງ (base_workdays — ໜ້າເວັບນັບມື້ພັກຕອນທາສີ "ຕາມປົກກະຕິ"), ກະເພີ່ມຂອງແຕ່ລະມື້ (extra_ids).
 * shifts[].weekly_off = ເປົ້າໝາຍມື້ພັກຕໍ່ອາທິດ
 */
export const getRoster = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const start = toDateOnly(body.start);
    const end = toDateOnly(body.end);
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
      Employee.findAll({
        where: {
          ...(departmentId ? { department_id: departmentId } : {}),
          ...(branchId === null ? {} : { branch_id: branchId === 0 ? null : branchId }),
        },
        attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "department_id", "position_id", "branch_id", "shift_id", "start_date", "end_date", "work_status"],
        include: [
          { model: Department, as: "department", attributes: ["_uuid", "depart_name"] },
          { model: Position, as: "position", attributes: ["_uuid", "position_name"] },
        ],
        order: [["emp_code", "ASC"]],
      }),
      loadSchedule(start, end),
      Shift.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] }),
      paidPeriods(dates),
    ]);
    const staff = employees.filter((e) => dates.some((d) => employedOn(e as any, d)));
    const unrostered = { ...sched, roster: new Map(), extras: new Map() };
    res.status(200).json({
      start,
      end,
      use_shifts: sched.useShifts,
      shifts: shifts.map(shiftRefOf).map((s, i) => ({ ...s, status: shifts[i].status, weekly_off: shifts[i].weekly_off ?? null, break_start: shifts[i].break_start, break_end: shifts[i].break_end })),
      days: dates.map((date) => ({ date, holiday: sched.holidays.get(date) ?? null, locked: paid.has(date) })),
      data: staff.map((e) => {
        const plans = dates.map((d) => planOf(sched, e as any, d));
        const usual = baseRulesOf(sched, e as any);
        return {
          employee: {
            _uuid: e._uuid,
            emp_code: e.emp_code,
            first_name: e.first_name,
            last_name: e.last_name,
            profile_url: profileUrl(e.profile),
            department: (e as any).department ?? null,
            position: (e as any).position ?? null,
            branch_id: e.branch_id,
            shift_id: e.shift_id,
            hours: { work_start: usual.start, work_end: usual.end },
          },
          employed: dates.map((d) => employedOn(e as any, d)),
          shift_ids: plans.map((p) => p.shift?._uuid ?? null),
          workdays: plans.map((p) => p.workday),
          rostered: plans.map((p) => p.rostered),
          base_workdays: plans.map((p) => (p.rostered ? planOf(unrostered, e as any, p.date).workday : p.workday)),
          extra_ids: plans.map((p) => p.extra?._uuid ?? null),
        };
      }),
    });
  } catch (error) {
    sendError(res, error, "Error getting shift roster");
  }
};

/**
 * POST /shift/roster/save { items: [{ employee_id, work_date, shift_id?, extra_shift_id? }] } — ຈັດກະຫຼາຍມື້ພ້ອມກັນ:
 * shift_id = ກະ, null = ມື້ພັກ, "default" = ລຶບອອກຈາກຕາຕະລາງ (ກັບໄປໃຊ້ກະປະຈຳ / ເວລາປົກກະຕິ); ບໍ່ສົ່ງ = ບໍ່ປ່ຽນ.
 * extra_shift_id = ກະເພີ່ມຂອງມື້ (ເຮັດ 2 ກະ — ບໍ່ແມ່ນ OT), null = ລຶບກະເພີ່ມ; ບໍ່ສົ່ງ = ບໍ່ປ່ຽນ. ກະເພີ່ມໃສ່ໄດ້ສະເພາະມື້ເຮັດວຽກ
 * ແລະ ເວລາຕ້ອງບໍ່ທັບກະຫຼັກ; ມື້ທີ່ປ່ຽນເປັນມື້ພັກ = ລຶບກະເພີ່ມອອກ.
 * ເດືອນທີ່ຈ່າຍເງິນເດືອນແລ້ວ ແກ້ບໍ່ໄດ້. ມື້ທີ່ມີການເຂົ້າວຽກແລ້ວ = ຄິດມາຊ້າ/ອອກກ່ອນ ໃໝ່ຕາມກະໃໝ່ (ແຍກຊ່ວງ ຖ້າມີຫຼາຍຊ່ວງ)
 * ພະນັກງານທີ່ແຜນຂອງມື້ນີ້ເປັນຕົ້ນໄປປ່ຽນແທ້ ໄດ້ຮັບແຈ້ງເຕືອນໃນ app (mySchedule.notifyRosterChange) — notified = ຈຳນວນຄົນທີ່ແຈ້ງ
 */
export type RosterItem = { employee_id: number; work_date: string; shift_id?: number | null | "default"; extra_shift_id?: number | null };

export const saveRoster = async (req: Request, res: Response) => {
  try {
    const raw: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
    const fail = (message: string) => res.status(400).json({ message });
    if (!raw.length) return fail("ບໍ່ມີລາຍການໃຫ້ບັນທຶກ");
    if (raw.length > MAX_ROSTER_ITEMS) return fail(`ບັນທຶກໄດ້ເທື່ອລະບໍ່ເກີນ ${MAX_ROSTER_ITEMS} ລາຍການ`);

    const shifts = new Map((await Shift.findAll()).map((s) => [s._uuid, s]));
    const activeShift = (value: unknown): Shift | string => {
      const shift = shifts.get(Number(value));
      if (!shift) return "ບໍ່ພົບກະທີ່ເລືອກ";
      if (Number(shift.status) !== 1) return `ກະ ${shift.code} ຖືກປິດແລ້ວ`;
      return shift;
    };
    const items = new Map<string, RosterItem>();
    for (const item of raw) {
      const employeeId = Number(item?.employee_id);
      const date = toDateOnly(item?.work_date);
      if (!Number.isInteger(employeeId) || employeeId <= 0 || !date) return fail("ລາຍການບໍ່ຖືກຕ້ອງ");
      const key = `${employeeId}|${date}`;
      const x: RosterItem = { ...(items.get(key) ?? {}), employee_id: employeeId, work_date: date };
      if ("shift_id" in (item ?? {})) {
        if (item.shift_id === "default") x.shift_id = "default";
        else if (item.shift_id === null || item.shift_id === "" || item.shift_id === undefined) x.shift_id = null;
        else {
          const shift = activeShift(item.shift_id);
          if (typeof shift === "string") return fail(shift);
          x.shift_id = shift._uuid;
        }
      }
      if ("extra_shift_id" in (item ?? {})) {
        if (item.extra_shift_id === null || item.extra_shift_id === "" || item.extra_shift_id === undefined) x.extra_shift_id = null;
        else {
          const shift = activeShift(item.extra_shift_id);
          if (typeof shift === "string") return fail(shift);
          x.extra_shift_id = shift._uuid;
        }
      }
      if (!("shift_id" in x) && !("extra_shift_id" in x)) return fail("ລາຍການບໍ່ຖືກຕ້ອງ");
      items.set(key, x);
    }
    const list = [...items.values()];
    const actor = Number(actorOf(req)) || null;
    // ແຜນກ່ອນ / ຫຼັງ ໃຊ້ແຈ້ງພະນັກງານ — ມີບັນຫາ = ບໍ່ແຈ້ງ ແຕ່ການບັນທຶກຍັງສຳເລັດ
    const plansNow = () => rosterPlans(list).catch((error) => {
      console.error("❌ roster plans:", error);
      return null;
    });
    const before = await plansNow();
    const problem = await writeRoster(list, actor, shifts);
    if (problem) return fail(problem);
    const notified = before ? await notifyRosterChange(before, await plansNow(), actor) : 0;
    res.status(200).json({ message: "Successfully saved shift roster", data: { saved: list.length, notified } });
  } catch (error) {
    sendError(res, error, "Error saving shift roster");
  }
};

/**
 * ຂຽນຕາຕະລາງກະ (ໜ້າຕາຕະລາງກະ ແລະ ຄຳຂໍແລກກະທີ່ອະນຸມັດແລ້ວ) — ລາຍການທີ່ກວດແລ້ວ (ກະທີ່ໃຊ້ງານຢູ່): ຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ = ບໍ່ໄດ້,
 * ກະເພີ່ມກວດກັບແຜນໃໝ່, ມື້ທີ່ສະແກນແລ້ວ ຄິດມາຊ້າ / ອອກກ່ອນ ໃໝ່, ເງິນເດືອນຮ່າງຄິດໃໝ່. ຄືນ null = ສຳເລັດ, ຂໍ້ຄວາມ = ບໍ່ໄດ້ບັນທຶກຫຍັງ
 */
export const writeRoster = async (list: RosterItem[], actor: number | null, shiftsById?: Map<number, Shift>): Promise<string | null> => {
  const shifts = shiftsById ?? new Map((await Shift.findAll()).map((s) => [s._uuid, s]));
  const items = new Map(list.map((x) => [`${x.employee_id}|${x.work_date}`, x]));
  const fail = (message: string) => message;
  const dates = [...new Set(list.map((x) => x.work_date))].sort();
  const paid = await paidPeriods(dates);
  const locked = dates.find((d) => paid.has(d));
  if (locked) return fail(`ວັນທີ ${moment(locked).format("DD/MM/YYYY")} ຢູ່ໃນຮອບເງິນເດືອນທີ່ຈ່າຍແລ້ວ — ແກ້ຕາຕະລາງກະບໍ່ໄດ້`);
  const employeeIds = [...new Set(list.map((x) => x.employee_id))];
  const people = new Map((await Employee.findAll({
    where: { _uuid: { [Op.in]: employeeIds } },
    attributes: ["_uuid", "first_name", "last_name", "branch_id", "shift_id", "start_date", "end_date", "work_status", "attendance_mode"],
  })).map((e) => [e._uuid, e]));
  if (people.size !== employeeIds.length) return fail("ບໍ່ພົບພະນັກງານບາງຄົນ");

  const t = await ShiftRoster.sequelize!.transaction();
  let problem: string | null = null;
  try {
    const where = { employee_id: { [Op.in]: employeeIds }, work_date: { [Op.in]: dates } };
    const [existing, extraRows] = await Promise.all([
      ShiftRoster.findAll({ where, transaction: t, lock: t.LOCK.UPDATE }),
      ShiftExtra.findAll({ where, transaction: t, lock: t.LOCK.UPDATE }),
    ]);
    const byKey = new Map(existing.map((r) => [`${r.employee_id}|${r.work_date}`, r]));
    const extraByKey = new Map(extraRows.map((r) => [`${r.employee_id}|${r.work_date}`, r]));
    const removeIds: number[] = [];
    const create: Record<string, unknown>[] = [];
    for (const x of list) {
      if (!("shift_id" in x)) continue;
      const row = byKey.get(`${x.employee_id}|${x.work_date}`);
      if (x.shift_id === "default") {
        if (row) removeIds.push(row._uuid);
      } else if (row) {
        if (row.shift_id !== x.shift_id) await row.update({ shift_id: x.shift_id, updatedbyid: actor, updatedAt: new Date() }, { transaction: t });
      } else {
        create.push({ employee_id: x.employee_id, work_date: x.work_date, shift_id: x.shift_id, updatedbyid: actor });
      }
    }
    if (removeIds.length) await ShiftRoster.destroy({ where: { _uuid: { [Op.in]: removeIds } }, transaction: t });
    if (create.length) await ShiftRoster.bulkCreate(create, { transaction: t });

    // ກະເພີ່ມ: ກວດກັບແຜນຫຼັກໃໝ່ (ຫຼັງປ່ຽນຕາຕະລາງ) — ມື້ເຮັດວຽກ ແລະ ບໍ່ທັບກັນ; ມື້ທີ່ກາຍເປັນມື້ພັກ = ລຶບກະເພີ່ມ
    const sched = await loadSchedule(dates[0], dates[dates.length - 1], employeeIds, t);
    const extraRemove: number[] = [];
    const extraCreate: Record<string, unknown>[] = [];
    for (const x of list) {
      const key = `${x.employee_id}|${x.work_date}`;
      const current = extraByKey.get(key);
      const wanted = "extra_shift_id" in x ? x.extra_shift_id ?? null : current?.shift_id ?? null;
      const emp = people.get(x.employee_id)!;
      const main = planOf({ ...sched, extras: new Map() }, emp as any, x.work_date);
      if (wanted !== null && !main.workday) {
        if ("extra_shift_id" in x) {
          problem = `${moment(x.work_date).format("DD/MM")} ${emp.first_name}: ມື້ພັກ — ໃສ່ກະເພີ່ມບໍ່ໄດ້ (ໃສ່ກະໃນຕາຕະລາງ ຫຼື ບັນທຶກ OT ແທນ)`;
          break;
        }
        if (current) extraRemove.push(current._uuid);
        continue;
      }
      if (wanted !== null && "extra_shift_id" in x) {
        if (!employedOn(emp as any, x.work_date)) {
          problem = `${moment(x.work_date).format("DD/MM")} ${emp.first_name}: ບໍ່ໄດ້ເປັນພະນັກງານໃນມື້ນີ້`;
          break;
        }
        const shift = shifts.get(wanted)!;
        const overlap = overlapOf(blocksOf({ ...main, extra: shiftRefOf(shift), extraRules: shiftRulesOf(shift, []) }));
        if (overlap) {
          problem = `${moment(x.work_date).format("DD/MM")} ${emp.first_name}: ກະເພີ່ມ ${shift.code} (${clockText(overlap[1].s)}–${clockText(overlap[1].e)}) ທັບເວລາຂອງ ${clockText(overlap[0].s)}–${clockText(overlap[0].e)}`;
          break;
        }
      }
      if (!("extra_shift_id" in x)) continue;
      if (wanted === null) {
        if (current) extraRemove.push(current._uuid);
      } else if (current) {
        if (current.shift_id !== wanted) await current.update({ shift_id: wanted, updatedbyid: actor, updatedAt: new Date() }, { transaction: t });
      } else {
        extraCreate.push({ employee_id: x.employee_id, work_date: x.work_date, shift_id: wanted, updatedbyid: actor });
      }
    }
    if (problem) {
      await t.rollback();
      return fail(problem);
    }
    if (extraRemove.length) await ShiftExtra.destroy({ where: { _uuid: { [Op.in]: extraRemove } }, transaction: t });
    if (extraCreate.length) await ShiftExtra.bulkCreate(extraCreate, { transaction: t });

    // ມື້ທີ່ບັນທຶກການເຂົ້າວຽກແລ້ວ — ຄິດມາຊ້າ / ອອກກ່ອນ ໃໝ່ຕາມກະໃໝ່ (ແຍກຊ່ວງ ຖ້າມີຫຼາຍຊ່ວງ)
    const worked = await Attendance.findAll({ where: { ...where, status: PRESENT }, transaction: t });
    if (worked.length) {
      const latest = await loadSchedule(dates[0], dates[dates.length - 1], employeeIds, t);
      for (const row of worked) {
        if (!items.has(`${row.employee_id}|${row.work_date}`)) continue;
        const emp = people.get(Number(row.employee_id));
        if (!emp) continue;
        const plan = planOf(latest, emp as any, String(row.work_date));
        const lost = lostExtraOf(blocksOf(plan), row);
        if (lost) {
          problem = `${moment(String(row.work_date)).format("DD/MM")} ${emp.first_name}: ສະແກນກະເພີ່ມ${lost.code ? ` ${lost.code}` : ""} (${clockText(lost.s)}–${clockText(lost.e)}) ແລ້ວ — ລຶບເວລາຂອງກະເພີ່ມໃນໜ້າການເຂົ້າວຽກກ່ອນ ຈຶ່ງລຶບ / ປ່ຽນໄດ້`;
          await t.rollback();
          return fail(problem);
        }
        await row.update(replanValues(row, plan), { transaction: t });
      }
    }
    await t.commit();
  } catch (error) {
    if (!problem) await t.rollback();
    throw error;
  }
  await syncDraftPayrollForDates(dates, employeeIds);
  return null;
};
