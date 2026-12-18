import moment from "moment";
import { Op, Transaction } from "sequelize";
import Company from "../../models/company";
import Holiday from "../../models/holiday";
import Attendance from "../../models/attendance";
import { BUSINESS_OFFSET } from "../bansi/journalHelpers";
import { ownCompanyWhere } from "../../utils/tenant";
import { companyRow, type CompanyRow } from "../../queries/settings";

/**
 * ກົດຂອງວັນເຮັດວຽກ ທີ່ການເຂົ້າ-ອອກວຽກ (attendanceController) ແລະ ເງິນເດືອນ (payrollController) ໃຊ້ຮ່ວມກັນ:
 * ເວລາເຂົ້າ-ອອກ + ວັນພັກປະຈຳອາທິດ ຈາກຂໍ້ມູນບໍລິສັດ, ວັນພັກລັດຖະການ (tbl_holiday), ໄລຍະການເຮັດວຽກຂອງພະນັກງານ
 * ແລະ ສະຖານະຂອງແຕ່ລະມື້. ເວລາທັງໝົດຄິດເປັນເວລາລາວ (+07:00).
 * ເວລາຂອງແຕ່ລະຄົນແຕ່ລະມື້ (ສາຂາ / ກະ / ຕາຕະລາງກະ) ແລະ ສະຖິຕິຂອງເດືອນ ຢູ່ workSchedule.ts
 */

/** status ຂອງ tbl_attendance */
export const PRESENT = 1;
export const PAID_LEAVE = 2;
export const UNPAID_LEAVE = 3;
export const ATTENDANCE_STATUSES = [PRESENT, PAID_LEAVE, UNPAID_LEAVE];
/** source ຂອງ tbl_attendance */
export const BY_SCAN = 1;
export const BY_HR = 2;
/**
 * ລາເຄິ່ງມື້ (tbl_attendance.half_leave / tbl_leave_request.half_day): 1 ລາເຄິ່ງເຊົ້າ (ມາວຽກຕອນບ່າຍ), 2 ລາເຄິ່ງບ່າຍ (ມາວຽກຕອນເຊົ້າ);
 * null / 0 = ທັງມື້. ອີກເຄິ່ງຕ້ອງມາວຽກ ແລະ ສະແກນ — ບໍ່ສະແກນ = ຂາດວຽກເຄິ່ງມື້
 */
export const MORNING_OFF = 1;
export const AFTERNOON_OFF = 2;
export const HALF_LEAVES = [MORNING_OFF, AFTERNOON_OFF];
/** ເຄິ່ງມື້ຂອງແຖວ (1 | 2) ຫຼື 0 = ບໍ່ແມ່ນລາເຄິ່ງມື້ */
export const halfOf = (row: { half_leave?: unknown } | null | undefined) => {
  const half = Number(row?.half_leave) || 0;
  return HALF_LEAVES.includes(half) ? half : 0;
};
/** ຊື່ເຄິ່ງມື້ (ແຈ້ງເຕືອນ / ຂໍ້ຄວາມ) */
export const halfText = (half: number) => (half === MORNING_OFF ? "ລາເຄິ່ງເຊົ້າ" : half === AFTERNOON_OFF ? "ລາເຄິ່ງບ່າຍ" : "");

/** work_status ຂອງພະນັກງານ */
export const WORKING = 1;
export const RESIGNED = 2;

/** ເດືອນ "YYYY-MM" */
export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * ເວລາເຮັດວຽກຂອງ 1 ມື້ (ບໍລິສັດ, ສາຂາ ຫຼື ກະ): breakStart / breakEnd = ເວລາພັກ (null = ບໍ່ມີ);
 * minutesPerDay = ນາທີເຮັດວຽກແທ້ຕໍ່ມື້ (ບໍ່ລວມເວລາພັກ); overnight = ກະຂ້າມທ່ຽງຄືນ (end ≤ start — ເລີກວຽກມື້ຖັດໄປ)
 */
export type WorkRules = {
  start: string;
  end: string;
  breakStart: string | null;
  breakEnd: string | null;
  daysOff: number[];
  minutesPerDay: number;
  overnight: boolean;
};

export const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** ຂໍ້ມູນບໍລິສັດ (ອ່ານຢ່າງດຽວ) — ໃນ transaction ອ່ານສົດ, ນອກນັ້ນ queries/settings */
export const findCompany = (t?: Transaction): Promise<CompanyRow | null> =>
  (t ? Company.findOne({ where: ownCompanyWhere(), order: [["_uuid", "ASC"]], transaction: t }) : companyRow());

/** ວັນພັກປະຈຳອາທິດ "6,0" → [6, 0] (0 ອາທິດ … 6 ເສົາ) */
export const parseDaysOff = (value: string | null | undefined) =>
  String(value ?? "").split(",").filter((d) => d !== "").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);

/**
 * ຊ່ວງເວລາເປັນນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ: s ເລີ່ມ, e ເລີກ (ຂ້າມທ່ຽງຄືນ = +1440), bs / be ພັກ (null = ບໍ່ມີ) —
 * ເວລາພັກກ່ອນເວລາເລີ່ມ = ຫຼັງທ່ຽງຄືນ (ກະກາງຄືນ)
 */
export const windowOf = (rules: Pick<WorkRules, "start" | "end" | "breakStart" | "breakEnd">) => {
  const s = minutesOf(rules.start);
  let e = minutesOf(rules.end);
  if (e <= s) e += 1440;
  let bs: number | null = null;
  let be: number | null = null;
  if (rules.breakStart && rules.breakEnd) {
    bs = minutesOf(rules.breakStart);
    if (bs < s) bs += 1440;
    be = minutesOf(rules.breakEnd);
    if (be < bs) be += 1440;
  }
  return { s, e, bs, be };
};

/**
 * ຊ່ວງທີ່ຕ້ອງເຮັດວຽກ (ນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ) — ທັງມື້ = ເລີ່ມ–ເລີກ. ລາເຄິ່ງມື້ແບ່ງທີ່ເວລາພັກ (ບໍລິສັດ / ສາຂາ / ກະ):
 * ລາເຄິ່ງເຊົ້າ = ເລີກພັກ–ເລີກວຽກ, ລາເຄິ່ງບ່າຍ = ເລີ່ມວຽກ–ເລີ່ມພັກ; ບໍ່ມີເວລາພັກ = ແບ່ງເຄິ່ງກາງ
 */
export const dutyWindowOf = (rules: Pick<WorkRules, "start" | "end" | "breakStart" | "breakEnd">, half?: number | null) => {
  const { s, e, bs, be } = windowOf(rules);
  if (half !== MORNING_OFF && half !== AFTERNOON_OFF) return { s, e };
  const mid = Math.round((s + e) / 2);
  const hasBreak = bs !== null && be !== null && s < bs && be < e;
  return half === MORNING_OFF ? { s: hasBreak ? be! : mid, e } : { s, e: hasBreak ? bs! : mid };
};

/** ນາທີນັບແຕ່ 00:00 → "HH:mm" (ຫຼັງທ່ຽງຄືນ = ເວລາຂອງມື້ຖັດໄປ) */
export const clockText = (minutes: number) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/**
 * ລາເຄິ່ງມື້ຂອງແຖວສຳລັບໜ້າເວັບ / app: half 1 ເຊົ້າ | 2 ບ່າຍ, paid, start–end = ເວລາທີ່ຕ້ອງມາວຽກ ("HH:mm") — ບໍ່ແມ່ນ = null
 */
export const halfRefOf = (rules: Pick<WorkRules, "start" | "end" | "breakStart" | "breakEnd">, row: { half_leave?: unknown; half_leave_status?: unknown } | null | undefined) => {
  const half = halfOf(row);
  if (!half) return null;
  const { s, e } = dutyWindowOf(rules, half);
  return { half, paid: Number(row!.half_leave_status) !== UNPAID_LEAVE, start: clockText(s), end: clockText(e) };
};

/** ນາທີທີ່ຊ່ວງ from–to (ນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ) ທັບກັບເວລາພັກ */
const breakOverlap = (rules: Pick<WorkRules, "start" | "end" | "breakStart" | "breakEnd">, from: number, to: number) => {
  const { bs, be } = windowOf(rules);
  return bs !== null && be !== null ? Math.max(0, Math.min(to, be) - Math.max(from, bs)) : 0;
};

/** ນາທີເຮັດວຽກໃນຊ່ວງ from–to (ນາທີນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ) ໂດຍບໍ່ນັບເວລາພັກ */
export const workMinutesBetween = (rules: Pick<WorkRules, "start" | "end" | "breakStart" | "breakEnd">, from: number, to: number) =>
  Math.max(0, to - from - breakOverlap(rules, from, to));

/**
 * ສ້າງເວລາເຮັດວຽກ — ເວລາພັກນັບສະເພາະເມື່ອຕັ້ງຄົບ ແລະ ຢູ່ພາຍໃນເວລາເຮັດວຽກ (ກະກາງຄືນ: ພັກຫຼັງທ່ຽງຄືນໄດ້)
 */
export const buildRules = (
  start: string, end: string, breakStart: string | null | undefined, breakEnd: string | null | undefined, daysOff: number[],
): WorkRules => {
  const plain = { start, end, breakStart: breakStart || null, breakEnd: breakEnd || null };
  const { s, e, bs, be } = windowOf(plain);
  const hasBreak = bs !== null && be !== null && s < bs && bs < be && be < e;
  const rules = { start, end, breakStart: hasBreak ? plain.breakStart : null, breakEnd: hasBreak ? plain.breakEnd : null };
  const minutesPerDay = Math.max(1, workMinutesBetween(rules, s, e));
  return { ...rules, daysOff, minutesPerDay, overnight: minutesOf(end) <= s };
};

/**
 * ເວລາເຮັດວຽກຂອງບໍລິສັດ — ຍັງບໍ່ໄດ້ຕັ້ງ = 08:00–17:00, ພັກ ເສົາ-ອາທິດ (ຄືຄ່າເລີ່ມຕົ້ນຂອງ tbl_company);
 * ພັກທ່ຽງນັບສະເພາະເມື່ອຕັ້ງຄົບ ແລະ ຢູ່ພາຍໃນເວລາເຮັດວຽກ
 */
export const workRulesOf = (company: CompanyRow | null): WorkRules =>
  buildRules(
    company?.work_start || "08:00",
    company?.work_end || "17:00",
    company?.break_start,
    company?.break_end,
    company ? parseDaysOff(company.days_off) : [6, 0],
  );

export const nowLao = () => moment().utcOffset(BUSINESS_OFFSET);
export const todayLao = () => nowLao().format("YYYY-MM-DD");
export const currentPeriod = () => nowLao().format("YYYY-MM");

/** ເວລາ "HH:mm" (ລາວ) ຂອງ DATETIME */
export const clockOf = (value: Date | string | null | undefined) =>
  value ? moment(value).utcOffset(BUSINESS_OFFSET).format("HH:mm") : null;

/** ວັນທີ + "HH:mm" ເວລາລາວ → Date */
export const atLao = (date: string, hhmm: string) => moment(`${date}T${hhmm}:00${BUSINESS_OFFSET}`).toDate();

/** ນາທີນັບແຕ່ 00:00 (ເວລາລາວ) ຂອງວັນທີ date ຫາເວລາ at (ຕັດວິນາທີ) — ຫຼັງທ່ຽງຄືນມື້ຖັດໄປ = 1440 ຂຶ້ນໄປ */
export const minutesSince = (date: string, at: Date | string | null | undefined) =>
  at ? Math.floor(moment(at).diff(moment(`${date}T00:00:00${BUSINESS_OFFSET}`), "seconds") / 60) : null;

/**
 * ມາຊ້າ / ອອກກ່ອນເວລາ (ນາທີ) ຂອງມື້ເຮັດວຽກ date — ຄິດສະເພາະມື້ເຮັດວຽກ; ນາທີທີ່ຢູ່ໃນເວລາພັກບໍ່ນັບ
 * (ເຊັ່ນ ພັກ 12:00–13:00: ເຂົ້າ 12:30 = ຊ້າເທົ່າກັບ 08:00–12:00, ອອກ 12:30 = ອອກກ່ອນເທົ່າກັບ 13:00–17:00).
 * ກະຂ້າມທ່ຽງຄືນ: ເວລາອອກມື້ຖັດໄປ ທຽບກັບເວລາເລີກ + 24 ຊົ່ວໂມງ.
 * half = ລາເຄິ່ງມື້ (halfOf ຂອງແຖວ): ທຽບກັບເຄິ່ງທີ່ຕ້ອງມາວຽກເທົ່ານັ້ນ (dutyWindowOf) — ເຊັ່ນ ລາເຄິ່ງເຊົ້າ ເຂົ້າ 13:00 ບໍ່ຊ້າ
 */
export const lateEarlyOf = (rules: WorkRules, date: string, checkIn: Date | null, checkOut: Date | null, workday: boolean, half?: number | null) => {
  if (!workday) return { late_minutes: 0, early_minutes: 0 };
  const inAt = minutesSince(date, checkIn);
  const outAt = minutesSince(date, checkOut);
  const { s, e } = dutyWindowOf(rules, half);
  return {
    late_minutes: inAt !== null ? workMinutesBetween(rules, s, Math.min(inAt, e)) : 0,
    early_minutes: outAt !== null ? workMinutesBetween(rules, Math.max(outAt, s), e) : 0,
  };
};

/** ເວລາ "HH:mm" ຂອງມື້ເຮັດວຽກ date → Date; nextDay = ມື້ຖັດໄປ (ອອກວຽກຂອງກະຂ້າມທ່ຽງຄືນ) */
export const atWorkDay = (date: string, hhmm: string, nextDay = false) =>
  atLao(nextDay ? moment(date, "YYYY-MM-DD").add(1, "day").format("YYYY-MM-DD") : date, hhmm);

/**
 * ເວລາອອກທີ່ HR / ຄຳຮ້ອງປ້ອນ ("HH:mm") ຢູ່ມື້ຖັດໄປບໍ່: ກະຂ້າມທ່ຽງຄືນ ແລະ ເວລາອອກບໍ່ຫຼັງເວລາເຂົ້າ (ເຊັ່ນ ເຂົ້າ 22:00 ອອກ 06:00)
 */
export const outIsNextDay = (rules: Pick<WorkRules, "overnight">, inText: string, outText: string) => rules.overnight && outText <= inText;

/** ໄລຍະຫ່າງ (ແມັດ) ລະຫວ່າງ 2 ພິກັດ — haversine */
export const distanceMeters = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
};

/** ວັນທຳອິດ / ສຸດທ້າຍ ແລະ ທຸກວັນທີຂອງເດືອນ */
export const monthOf = (period: string) => {
  const first = moment(`${period}-01`, "YYYY-MM-DD", true);
  const dates = Array.from({ length: first.daysInMonth() }, (_, i) => first.clone().add(i, "day").format("YYYY-MM-DD"));
  return { start: dates[0], end: dates[dates.length - 1], dates };
};

/** ວັນພັກລັດຖະການໃນຊ່ວງ → Map(ວັນທີ, ຊື່) */
export const holidaysBetween = async (start: string, end: string, t?: Transaction) => {
  const rows: any[] = await Holiday.findAll({
    where: { holiday_date: { [Op.between]: [start, end] } },
    attributes: ["holiday_date", "name"],
    raw: true,
    transaction: t,
  });
  return new Map(rows.map((r) => [String(r.holiday_date), String(r.name)]));
};

export const isWorkday = (date: string, rules: WorkRules, holidays: Map<string, string>) =>
  !rules.daysOff.includes(moment(date, "YYYY-MM-DD").day()) && !holidays.has(date);

export type EmploymentRef = { start_date: string | null; end_date: string | null; work_status: number };

/** ເປັນພະນັກງານໃນວັນນັ້ນບໍ່ — ກ່ອນວັນເຂົ້າວຽກ ຫຼື ຫຼັງວັນລາອອກ ບໍ່ນັບ (ລາອອກແຕ່ບໍ່ມີວັນທີ = ບໍ່ນັບເລີຍ) */
export const employedOn = (emp: EmploymentRef, date: string) =>
  (!emp.start_date || String(emp.start_date) <= date)
  && (Number(emp.work_status) !== RESIGNED || (!!emp.end_date && String(emp.end_date) >= date));

/**
 * ສະຖານະຂອງມື້: present ມາວຽກ, late ມາຊ້າ (ເກີນນາທີຜ່ອນຜັນ), absent ຂາດວຽກ, leave ລາພັກ, unpaid ລາພັກບໍ່ໄດ້ເງິນ,
 * off ວັນພັກ, offwork ມາເຮັດວຽກວັນພັກ, pending ມື້ນີ້ຍັງບໍ່ສະແກນ, future ຍັງບໍ່ຮອດ, none ຍັງບໍ່ໄດ້ເຂົ້າວຽກ/ລາອອກແລ້ວ.
 * ລາເຄິ່ງມື້ (record.half_leave) = ສະຖານະຂອງອີກເຄິ່ງທີ່ຕ້ອງມາວຽກ: ມາແລ້ວ present / late, ຍັງບໍ່ຮອດ leave / unpaid,
 * ມື້ນີ້ຍັງບໍ່ສະແກນ pending, ຜ່ານມາແລ້ວບໍ່ສະແກນ absent (ຂາດເຄິ່ງມື້) — ບໍ່ມີສະຖານະໃໝ່ ໃຫ້ app ລຸ້ນເກົ່າໃຊ້ໄດ້.
 * exempt = ຄົນທີ່ບໍ່ຕ້ອງສະແກນ (ATT_NO_SCAN): ມື້ເຮັດວຽກທີ່ບໍ່ໄດ້ສະແກນ (ຮອດແລ້ວ) — ບໍ່ແມ່ນຂາດ (app ລຸ້ນເກົ່າ = ຫວ່າງ)
 */
export type DayState = "present" | "late" | "absent" | "leave" | "unpaid" | "off" | "offwork" | "pending" | "future" | "none" | "exempt";

/**
 * ຮູບແບບການເຂົ້າວຽກຂອງແຕ່ລະຄົນ (tbl_employee.attendance_mode — HR ຕັ້ງ):
 * ATT_NORMAL ຕ້ອງສະແກນ, ຂາດ/ຊ້າ ຫັກຕາມນະໂຍບາຍ; ATT_NO_SCAN ບໍ່ຕ້ອງສະແກນ (ຫົວໜ້າ/ຜູ້ບໍລິຫານ) — ບໍ່ມີຂາດ/ຊ້າ, ບໍ່ເຕືອນສະແກນອອກ;
 * ATT_NO_DEDUCT ສະແກນຄືເກົ່າ (ເຫັນຂາດ/ຊ້າ) ແຕ່ເງິນເດືອນບໍ່ຫັກຂາດ/ຊ້າ. ລາບໍ່ໄດ້ເງິນ ຍັງຫັກທຸກແບບ
 */
export const ATT_NORMAL = 0;
export const ATT_NO_SCAN = 1;
export const ATT_NO_DEDUCT = 2;
export const ATT_MODES = [ATT_NORMAL, ATT_NO_SCAN, ATT_NO_DEDUCT];
export const noScanOf = (emp: { attendance_mode?: unknown } | null | undefined) => Number(emp?.attendance_mode) === ATT_NO_SCAN;

type DayRow = { status: number; late_minutes: number; half_leave?: unknown; half_leave_status?: unknown } | null | undefined;

/** noScan = ບໍ່ຕ້ອງສະແກນ: ບໍ່ສະແກນ = exempt (ບໍ່ແມ່ນຂາດ / ລໍຖ້າ), ສະແກນຊ້າ = ມາວຽກ (ບໍ່ນັບຊ້າ) */
export const dayStateOf = (date: string, workday: boolean, employed: boolean, row: DayRow, today: string, grace: number, noScan = false): DayState => {
  if (!employed) return "none";
  if (row) {
    const status = Number(row.status);
    if (halfOf(row) && status !== PRESENT) {
      if (date > today || !workday) return Number(row.half_leave_status) === UNPAID_LEAVE ? "unpaid" : "leave";
      if (noScan) return "exempt";
      return date === today ? "pending" : "absent";
    }
    if (status === PAID_LEAVE) return "leave";
    if (status === UNPAID_LEAVE) return "unpaid";
    if (!workday) return "offwork";
    return !noScan && Number(row.late_minutes) > grace ? "late" : "present";
  }
  if (!workday) return "off";
  if (date > today) return "future";
  if (noScan) return "exempt";
  return date === today ? "pending" : "absent";
};

/** ແຖວການເຂົ້າວຽກຂອງຫຼາຍຄົນໃນຊ່ວງ → Map(employee_id, Map(ວັນທີ, ແຖວ)) */
export const attendanceByEmployee = async (employeeIds: number[], start: string, end: string, t?: Transaction) => {
  const result = new Map<number, Map<string, Attendance>>();
  if (!employeeIds.length) return result;
  const rows = await Attendance.findAll({
    where: { employee_id: { [Op.in]: employeeIds }, work_date: { [Op.between]: [start, end] } },
    transaction: t,
  });
  for (const row of rows) {
    const id = Number(row.employee_id);
    if (!result.has(id)) result.set(id, new Map());
    result.get(id)!.set(String(row.work_date), row);
  }
  return result;
};
