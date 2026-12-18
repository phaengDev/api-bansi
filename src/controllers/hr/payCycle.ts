import moment from "moment";
import { Transaction } from "sequelize";
import Payroll, { PAYROLL_LOCKED } from "../../models/payroll";
import { payrollSetting } from "./payrollRules";
import { todayLao } from "./workCalendar";

/**
 * ຮອບເງິນເດືອນ (ວັນຕັດຮອບ — ຕັ້ງຢູ່ ຕັ້ງຄ່າເງິນເດືອນ, ຕໍ່ບໍລິສັດ):
 * ເງິນເດືອນເດືອນ M = ມື້ຖັດຈາກວັນຕັດຮອບຂອງເດືອນ M-1 ຫາ ວັນຕັດຮອບຂອງເດືອນ M (ຊື່ຕາມເດືອນທີ່ຮອບສິ້ນສຸດ).
 * ວັນຕັດຮອບ 0 (ຄ່າຕັ້ງຕົ້ນ) ຫຼື ເກີນຈຳນວນມື້ຂອງເດືອນ = ທ້າຍເດືອນ (ເດືອນປະຕິທິນ). ຕົວຢ່າງ ຕັດ 25: ເງິນເດືອນ 12/2026 =
 * 26/11–25/12 — ຂາດວຽກ 27/12 ຫັກໃນເງິນເດືອນ 01/2027.
 *
 * ໃບເງິນເດືອນເກັບ start_date / end_date ຂອງມັນ: ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ ໃຊ້ວັນທີທີ່ເກັບ (ປ່ຽນວັນຕັດຮອບພາຍຫຼັງບໍ່ກະທົບ),
 * ໃບຮ່າງ / ຍັງບໍ່ສ້າງ ໃຊ້ສູດປັດຈຸບັນ ແຕ່ເລີ່ມຖັດຈາກວັນສິ້ນຮອບຂອງໃບເດືອນກ່ອນທີ່ສົ່ງ/ຈ່າຍແລ້ວ — ບໍ່ຊ້ອນ ບໍ່ຂາດມື້.
 * ໃບເກົ່າທີ່ບໍ່ມີວັນທີ = ເດືອນປະຕິທິນ.
 * ໃບເງິນເດືອນແຍກຕາມສະກຸນ (ຫຼາຍໃບຕໍ່ເດືອນ) ໃຊ້ຮອບດຽວກັນ; ຮອບລັອກເມື່ອໃບໃດໜຶ່ງຂອງເດືອນສົ່ງ / ຈ່າຍແລ້ວ (ລັອກທັງຮອບ — ບໍ່ແຍກສະກຸນ)
 */

const DAY = "YYYY-MM-DD";
const monthStart = (period: string) => `${period}-01`;
const monthEnd = (period: string) => moment(`${period}-01`, DAY).endOf("month").format(DAY);
export const nextPeriod = (period: string) => moment(`${period}-01`, DAY).add(1, "month").format("YYYY-MM");
export const prevPeriod = (period: string) => moment(`${period}-01`, DAY).subtract(1, "month").format("YYYY-MM");
const addDays = (date: string, days: number) => moment(date, DAY).add(days, "day").format(DAY);

/** ວັນຕັດຮອບຂອງບໍລິສັດ (0 = ທ້າຍເດືອນ) */
export const loadCutoff = async (t?: Transaction) => Number((await payrollSetting(t))?.cutoff_day) || 0;

/** ວັນສິ້ນຮອບຂອງເດືອນ period ຕາມວັນຕັດຮອບ */
export const cycleEndOf = (period: string, cutoff: number) => {
  const first = moment(`${period}-01`, DAY);
  const days = first.daysInMonth();
  return first.date(cutoff > 0 && cutoff < days ? cutoff : days).format(DAY);
};

export const datesBetween = (start: string, end: string) => {
  const dates: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
  return dates;
};

export type Cycle = { start: string; end: string; dates: string[] };
type Range = { period: string; start: string; end: string };

const rangeOf = (row: any): Range => ({
  period: String(row.period),
  start: row.start_date ? String(row.start_date) : monthStart(String(row.period)),
  end: row.end_date ? String(row.end_date) : monthEnd(String(row.period)),
});

/** ໃບເງິນເດືອນທີ່ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍແລ້ວ ພ້ອມຮອບຂອງມັນ (ລັອກ: ແກ້ຂໍ້ມູນ HR ໃນຮອບນີ້ບໍ່ໄດ້) */
const lockedRanges = async (t?: Transaction) =>
  ((await Payroll.findAll({ where: { status: PAYROLL_LOCKED }, attributes: ["period", "start_date", "end_date"], raw: true, transaction: t })) as any[])
    .map(rangeOf);

/** ຮອບຂອງໃບເງິນເດືອນ period — ເບິ່ງຄຳອະທິບາຍເທິງສຸດ */
export const cycleOf = async (period: string, t?: Transaction, cutoff?: number): Promise<Cycle> => {
  // ໃບທີ່ລັອກຂອງເດືອນ (ສະກຸນໃດກໍ່ໄດ້), ວັນຕັດຮອບ ແລະ ໃບເດືອນກ່ອນທີ່ລັອກ ອ່ານພ້ອມກັນ (ມີໃບລັອກ = ບໍ່ໃຊ້ສອງອັນຫຼັງ)
  const [row, cut, prev]: [any, number, any] = await Promise.all([
    Payroll.findOne({ where: { period, status: PAYROLL_LOCKED }, attributes: ["period", "status", "start_date", "end_date"], raw: true, transaction: t }),
    cutoff ?? loadCutoff(t),
    Payroll.findOne({
      where: { period: prevPeriod(period), status: PAYROLL_LOCKED }, attributes: ["period", "start_date", "end_date"], raw: true, transaction: t,
    }),
  ]);
  if (row) {
    const { start, end } = rangeOf(row);
    return { start, end, dates: datesBetween(start, end) };
  }
  const end = cycleEndOf(period, cut);
  const formulaStart = addDays(cycleEndOf(prevPeriod(period), cut), 1);
  const start = prev ? addDays(rangeOf(prev).end, 1) : formulaStart;
  // ກັນກໍລະນີແປກ (ຮອບກ່ອນສິ້ນສຸດຫຼັງວັນສິ້ນຮອບນີ້) — ຢ່າງໜ້ອຍ 1 ມື້
  const safeStart = start > end ? end : start;
  return { start: safeStart, end, dates: datesBetween(safeStart, end) };
};

/**
 * ຕົວແປງ ວັນທີ → ເງິນເດືອນເດືອນໃດ (ໂຫຼດວັນຕັດຮອບ ແລະ ໃບທີ່ລັອກເທື່ອດຽວ ໃຊ້ຫຼາຍວັນທີ):
 * ຢູ່ໃນຮອບຂອງໃບທີ່ສົ່ງ/ຈ່າຍແລ້ວ = ໃບນັ້ນ; ບໍ່ດັ່ງນັ້ນ ຕາມສູດ (ຫຼັງວັນຕັດຮອບ = ເດືອນຖັດໄປ); ເດືອນນັ້ນລັອກແລ້ວ ແຕ່ຮອບຂອງມັນ
 * ຈົບກ່ອນວັນທີນີ້ (ປ່ຽນວັນຕັດຮອບພາຍຫຼັງ) = ເດືອນຖັດໄປ
 */
export const payrollPeriodResolver = async (t?: Transaction) => {
  const [cutoff, locked] = await Promise.all([loadCutoff(t), lockedRanges(t)]);
  return (date: string) => {
    const hit = locked.find((r) => r.start <= date && date <= r.end);
    if (hit) return hit.period;
    const month = date.slice(0, 7);
    let period = date > cycleEndOf(month, cutoff) ? nextPeriod(month) : month;
    for (let i = 0; i < 24 && locked.some((r) => r.period === period && r.end < date); i++) period = nextPeriod(period);
    return period;
  };
};

/** ເງິນເດືອນເດືອນໃດ ທີ່ວັນທີນີ້ຢູ່ໃນຮອບ */
export const payrollPeriodOf = async (date: string, t?: Transaction) => (await payrollPeriodResolver(t))(date);

/** ເງິນເດືອນເດືອນຂອງມື້ນີ້ (ເດືອນທີ່ສ້າງໃບໄດ້ຫຼ້າສຸດ) */
export const currentPayrollPeriod = (t?: Transaction) => payrollPeriodOf(todayLao(), t);

/** ຫຼາຍວັນທີ → ເດືອນເງິນເດືອນ (ບໍ່ຊ້ຳ) */
export const payrollPeriodsOf = async (dates: string[], t?: Transaction) => {
  const of = await payrollPeriodResolver(t);
  return [...new Set(dates.map(of))];
};

/** ຕົວກວດ ວັນທີ → ເດືອນເງິນເດືອນທີ່ລັອກ (ສົ່ງໃຫ້ບັນຊີ / ຈ່າຍແລ້ວ) ທີ່ຄຸມວັນທີນັ້ນ, ບໍ່ລັອກ = null */
export const lockedDateChecker = async (t?: Transaction) => {
  const locked = await lockedRanges(t);
  return (date: string) => locked.find((r) => r.start <= date && date <= r.end)?.period ?? null;
};

/** ວັນທີນີ້ຢູ່ໃນຮອບເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວບໍ່ — ຄືນເດືອນເງິນເດືອນນັ້ນ ຫຼື null */
export const lockedPeriodOn = async (date: string, t?: Transaction) => (await lockedDateChecker(t))(date);

/** ວັນສຸດທ້າຍຂອງຮອບທີ່ລັອກຫຼ້າສຸດ (ວັນທີມີຜົນຂອງເງິນເດືອນ / ເງິນອຸດໜູນ ຕ້ອງຫຼັງວັນນີ້) — ບໍ່ມີ = null */
export const lastLockedCycle = async (t?: Transaction) => {
  const locked = await lockedRanges(t);
  return locked.reduce<Range | null>((last, r) => (!last || r.end > last.end ? r : last), null);
};

/** "26/11/2026 – 25/12/2026" */
export const cycleText = (start: string, end: string) => `${moment(start).format("DD/MM/YYYY")} – ${moment(end).format("DD/MM/YYYY")}`;
