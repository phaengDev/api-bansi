import type Attendance from "../../models/attendance";
import { atWorkDay, clockOf, clockText, minutesOf, minutesSince } from "./workCalendar";
import type { DayBlock } from "./workSchedule";

/**
 * ມື້ທີ່ສະແກນຫຼາຍຊ່ວງ (ກະແບ່ງ 2 ຊ່ວງ / ກະເພີ່ມ — workSchedule.blocksOf): ເກັບແຕ່ລະຊ່ວງໄວ້ໃນ tbl_attendance.parts (JSON)
 * ພ້ອມເວລາຂອງຊ່ວງຕອນສະແກນ (ປ່ຽນກະພາຍຫຼັງ ປະຫວັດບໍ່ປ່ຽນ — ຄືກັບນາທີມາຊ້າ). ຖັນຂອງແຖວ (check_in, check_out, late, early,
 * ພິກັດ) = ສະຫຼຸບຂອງທຸກຊ່ວງ ໃຫ້ໜ້າເກົ່າ, ລາຍງານ ແລະ app ລຸ້ນເກົ່າ ໃຊ້ໄດ້ຄືເດີມ.
 * ນາທີທັງໝົດນັບແຕ່ 00:00 ຂອງມື້ເຮັດວຽກ (ຫຼັງທ່ຽງຄືນ = +1440)
 */

export type DayPart = Omit<DayBlock, "extra"> & {
  extra: boolean;
  /** ເວລາສະແກນ (ISO) */
  in: string | null;
  out: string | null;
  late: number;
  early: number;
  in_branch_id: number | null;
  out_branch_id: number | null;
  in_distance: number | null;
  out_distance: number | null;
  in_latitude: number | null;
  in_longitude: number | null;
  out_latitude: number | null;
  out_longitude: number | null;
};

/** ຂໍ້ມູນຂອງການສະແກນ 1 ເທື່ອ (ພິກັດ, ໄລຍະຫ່າງ, ສາຂາ) — HR ບັນທຶກ = ຫວ່າງ */
export type ScanPlace = { latitude: number | null; longitude: number | null; distance: number | null; branch_id: number | null };
export const NO_PLACE: ScanPlace = { latitude: null, longitude: null, distance: null, branch_id: null };

const num = (value: unknown) => (value === null || value === undefined || value === "" ? null : Number(value));

const fresh = (block: DayBlock): DayPart => ({
  ...block,
  in: null, out: null, late: 0, early: 0,
  in_branch_id: null, out_branch_id: null, in_distance: null, out_distance: null,
  in_latitude: null, in_longitude: null, out_latitude: null, out_longitude: null,
});

/** ຊ່ວງທີ່ເກັບໄວ້ຂອງແຖວ — null = ມື້ປົກກະຕິ (1 ຊ່ວງ) */
export const partsOfRow = (row: Pick<Attendance, "parts"> | null | undefined): DayPart[] | null => {
  if (!row?.parts) return null;
  try {
    const list = JSON.parse(String(row.parts));
    if (!Array.isArray(list) || !list.length) return null;
    return list.map((p: any) => ({
      ...fresh({
        s: Number(p.s) || 0, e: Number(p.e) || 0, bs: num(p.bs), be: num(p.be), minutes: Number(p.minutes) || 0,
        shift_id: num(p.shift_id), code: p.code ?? null, extra: !!p.extra,
      }),
      in: p.in ?? null,
      out: p.out ?? null,
      late: Number(p.late) || 0,
      early: Number(p.early) || 0,
      in_branch_id: num(p.in_branch_id),
      out_branch_id: num(p.out_branch_id),
      in_distance: num(p.in_distance),
      out_distance: num(p.out_distance),
      in_latitude: num(p.in_latitude),
      in_longitude: num(p.in_longitude),
      out_latitude: num(p.out_latitude),
      out_longitude: num(p.out_longitude),
    }));
  } catch {
    return null;
  }
};

const sameBlock = (a: Pick<DayPart, "s" | "e" | "extra" | "shift_id">, b: Pick<DayBlock, "s" | "e" | "extra" | "shift_id">) =>
  a.s === b.s && a.e === b.e && a.extra === b.extra && a.shift_id === b.shift_id;

/** ຊ່ວງທີ່ທັບ / ໃກ້ເວລາ at (ນາທີ) ທີ່ສຸດ */
const nearest = <T extends Pick<DayBlock, "s" | "e">>(list: T[], at: number) =>
  list.reduce((best, b) => {
    const gap = at < b.s ? b.s - at : at > b.e ? at - b.e : 0;
    return !best || gap < best.gap ? { b, gap } : best;
  }, null as { b: T; gap: number } | null)?.b ?? null;

/**
 * ຊ່ວງຂອງມື້ຕາມແຜນປັດຈຸບັນ ລວມກັບທີ່ເກັບໄວ້: ຊ່ວງດຽວກັນ = ຮັກສາການສະແກນ; ຊ່ວງເກົ່າທີ່ສະແກນແລ້ວແຕ່ບໍ່ຢູ່ໃນແຜນ = ເກັບໄວ້ (ປະຫວັດ).
 * ແຖວເກົ່າທີ່ຍັງເປັນ 1 ຊ່ວງ (ສະແກນກ່ອນມີກະເພີ່ມ) = ເວລາເຂົ້າ-ອອກ ໄປຢູ່ຊ່ວງທີ່ໃກ້ເວລາເຂົ້າທີ່ສຸດ
 */
export const mergeParts = (
  blocks: DayBlock[], row: Pick<Attendance, "parts" | "work_date" | "check_in" | "check_out" | "late_minutes" | "early_minutes"> | null | undefined,
): DayPart[] => {
  const stored = partsOfRow(row);
  const result = blocks.map((b) => {
    const old = stored?.find((p) => sameBlock(p, b));
    return old ? { ...old, ...b, extra: b.extra } : fresh(b);
  });
  if (stored) {
    for (const p of stored) if ((p.in || p.out) && !result.some((r) => sameBlock(r, p))) result.push(p);
  } else if (row?.check_in) {
    const at = minutesSince(String(row.work_date), row.check_in) ?? 0;
    const target = nearest(result.filter((p) => !p.extra), at) ?? nearest(result, at);
    if (target) {
      target.in = new Date(row.check_in).toISOString();
      target.out = row.check_out ? new Date(row.check_out).toISOString() : null;
    }
  }
  return result.sort((a, b) => a.s - b.s);
};

/**
 * ກະເພີ່ມທີ່ສະແກນແລ້ວ ແຕ່ບໍ່ຢູ່ໃນແຜນໃໝ່ (ລຶບ / ປ່ຽນກະເພີ່ມ, ມື້ກາຍເປັນມື້ພັກ) — ຕາຕະລາງກະປ່ຽນບໍ່ໄດ້ຈົນກວ່າ HR ລຶບເວລາຂອງມັນ
 * (ບໍ່ດັ່ງນັ້ນເວລາຂອງກະເພີ່ມຈະໄປລວມກັບກະຫຼັກ ເຊັ່ນ 08:00–22:00)
 */
export const lostExtraOf = (blocks: DayBlock[], row: Pick<Attendance, "parts"> | null | undefined) =>
  partsOfRow(row)?.find((p) => p.extra && (p.in || p.out) && !blocks.some((b) => sameBlock(p, b))) ?? null;

/** ນາທີເຮັດວຽກໃນຊ່ວງ from–to ຂອງຊ່ວງ p (ບໍ່ນັບເວລາພັກພາຍໃນ) */
const workBetween = (p: Pick<DayPart, "bs" | "be">, from: number, to: number) => {
  const pause = p.bs !== null && p.be !== null ? Math.max(0, Math.min(to, p.be) - Math.max(from, p.bs)) : 0;
  return Math.max(0, to - from - pause);
};

/** ມາຊ້າ / ອອກກ່ອນ (ນາທີ) ຂອງ 1 ຊ່ວງ — ຄິດສະເພາະມື້ເຮັດວຽກ */
export const partLateEarly = (p: DayPart, date: string, workday: boolean) => {
  if (!workday) return { late: 0, early: 0 };
  const inAt = minutesSince(date, p.in);
  const outAt = minutesSince(date, p.out);
  return {
    late: inAt !== null ? workBetween(p, p.s, Math.min(inAt, p.e)) : 0,
    early: outAt !== null ? workBetween(p, Math.max(outAt, p.s), p.e) : 0,
  };
};

/** ຄິດມາຊ້າ / ອອກກ່ອນ ຂອງທຸກຊ່ວງໃໝ່ (ເວລາຂອງກະປ່ຽນ / HR ແກ້) */
export const withLateEarly = (parts: DayPart[], date: string, workday: boolean) =>
  parts.map((p) => ({ ...p, ...partLateEarly(p, date, workday) }));

/**
 * ສະຫຼຸບລົງຖັນຂອງແຖວ: ເຂົ້າ = ເຂົ້າທຳອິດ, ອອກ = ອອກຂອງຊ່ວງລ່າສຸດທີ່ເຂົ້າແລ້ວ (ຍັງຢູ່ໃນຊ່ວງ = null — ເຕືອນສະແກນອອກໄດ້ຄືເກົ່າ),
 * ມາຊ້າ / ອອກກ່ອນ = ລວມທຸກຊ່ວງ, ພິກັດ = ຂອງການສະແກນເຂົ້າທຳອິດ / ອອກລ່າສຸດ
 */
export const summaryOf = (parts: DayPart[]) => {
  const scanned = parts.filter((p) => p.in);
  const first = scanned[0];
  const last = scanned[scanned.length - 1];
  const out = last?.out ? last : null;
  return {
    parts: JSON.stringify(parts),
    check_in: first ? new Date(first.in!) : null,
    check_out: out ? new Date(out.out!) : null,
    late_minutes: parts.reduce((n, p) => n + p.late, 0),
    early_minutes: parts.reduce((n, p) => n + p.early, 0),
    in_latitude: first?.in_latitude ?? null,
    in_longitude: first?.in_longitude ?? null,
    in_distance: first?.in_distance ?? null,
    in_accuracy: null,
    in_branch_id: first?.in_branch_id ?? null,
    out_latitude: out?.out_latitude ?? null,
    out_longitude: out?.out_longitude ?? null,
    out_distance: out?.out_distance ?? null,
    out_accuracy: null,
    out_branch_id: out?.out_branch_id ?? null,
  };
};

/**
 * ການສະແກນຄັ້ງຕໍ່ໄປ ຕອນເວລາ now (ນາທີ): ຢູ່ໃນຊ່ວງ (ເຂົ້າແລ້ວ ຍັງບໍ່ອອກ) = ອອກ; ບໍ່ດັ່ງນັ້ນ = ເຂົ້າຊ່ວງທຳອິດທີ່ຍັງບໍ່ໄດ້ເຂົ້າ ແລະ ຍັງບໍ່ໝົດເວລາ;
 * ໝົດທຸກຊ່ວງແລ້ວ = ອອກຊ້ຳຊ່ວງລ່າສຸດ (again — ອັບເດດເວລາອອກ ຄືມື້ປົກກະຕິ), ບໍ່ເຄີຍເຂົ້າ = ເຂົ້າຊ່ວງສຸດທ້າຍ (ມາຊ້າ)
 */
export type NextScan = { type: "in" | "out"; index: number; again: boolean };
export const nextScanOf = (parts: DayPart[], now: number): NextScan | null => {
  const open = parts.findIndex((p) => p.in && !p.out);
  if (open >= 0) return { type: "out", index: open, again: false };
  const upcoming = parts.findIndex((p) => !p.in && now < p.e);
  if (upcoming >= 0) return { type: "in", index: upcoming, again: false };
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i].out) return { type: "out", index: i, again: true };
  for (let i = parts.length - 1; i >= 0; i--) if (!parts[i].in) return { type: "in", index: i, again: false };
  return null;
};

/** ບັນທຶກການສະແກນລົງຊ່ວງ (ຄືນລາຍການໃໝ່) */
export const applyScan = (parts: DayPart[], next: NextScan, at: Date, place: ScanPlace, date: string, workday: boolean) =>
  parts.map((p, i) => {
    if (i !== next.index) return p;
    const iso = at.toISOString();
    const scanned = next.type === "in"
      ? { ...p, in: iso, in_latitude: place.latitude, in_longitude: place.longitude, in_distance: place.distance, in_branch_id: place.branch_id }
      : { ...p, out: iso, out_latitude: place.latitude, out_longitude: place.longitude, out_distance: place.distance, out_branch_id: place.branch_id };
    return { ...scanned, ...partLateEarly(scanned, date, workday) };
  });

/** "ຊ່ວງ 2 (17:00–21:00)" / "ກະເພີ່ມ B (22:00–06:00)" / "ກະຫຼັກ (08:00–17:00)" (ກະປົກກະຕິ + ກະເພີ່ມ) — ຂໍ້ຄວາມຕອບກັບ ແລະ ແຈ້ງເຕືອນ */
export const partLabel = (parts: DayPart[], index: number) => {
  const p = parts[index];
  const time = `${clockText(p.s)}–${clockText(p.e)}`;
  if (p.extra) return `ກະເພີ່ມ${p.code ? ` ${p.code}` : ""} (${time})`;
  const main = parts.filter((x) => !x.extra);
  if (main.length === 1) return `ກະຫຼັກ (${time})`;
  return `ຊ່ວງ ${main.indexOf(p) + 1} (${time})`;
};

/** "HH:mm" ຂອງຊ່ວງ → ນາທີຂອງມື້ເຮັດວຽກ: ເລືອກມື້ນີ້ ຫຼື ມື້ຖັດໄປ (+1440) ທີ່ໃກ້ຊ່ວງກວ່າ (ກະຂ້າມທ່ຽງຄືນ) */
export const dayMinutesOf = (text: string, part: Pick<DayBlock, "s" | "e">) => {
  const m = minutesOf(text);
  const gap = (x: number) => (x < part.s ? part.s - x : x > part.e ? x - part.e : 0);
  return gap(m + 1440) < gap(m) ? m + 1440 : m;
};

/** ເວລາ (ນາທີຂອງມື້ເຮັດວຽກ) → Date */
export const atDayMinutes = (date: string, minutes: number) => atWorkDay(date, clockText(minutes), minutes >= 1440);

/** ຊ່ວງ (ສົ່ງໃຫ້ໜ້າເວັບ / app): ເວລາຂອງຊ່ວງ, ກະ, ເວລາເຂົ້າ-ອອກ, ຊ້າ, ກ່ອນ */
export const partRef = (p: DayPart, index: number, date: string) => ({
  index,
  start: clockText(p.s),
  end: clockText(p.e),
  /** ຊ່ວງເລີກຫຼັງທ່ຽງຄືນ */
  end_next_day: p.e >= 1440,
  s: p.s,
  e: p.e,
  minutes: p.minutes,
  extra: p.extra,
  shift_id: p.shift_id,
  code: p.code,
  check_in_time: clockOf(p.in),
  check_out_time: clockOf(p.out),
  check_out_next_day: !!p.out && (minutesSince(date, p.out) ?? 0) >= 1440,
  late_minutes: p.late,
  early_minutes: p.early,
  in_distance: p.in_distance,
  out_distance: p.out_distance,
  in_branch_id: p.in_branch_id,
  out_branch_id: p.out_branch_id,
});

/** ຊ່ວງຂອງແຜນ (ຍັງບໍ່ສະແກນ) — ໜ້າເວັບ / app ສະແດງ ແລະ ຟອມ HR */
export const blockRef = (b: DayBlock, index: number) => ({
  index,
  start: clockText(b.s),
  end: clockText(b.e),
  end_next_day: b.e >= 1440,
  s: b.s,
  e: b.e,
  minutes: b.minutes,
  extra: b.extra,
  shift_id: b.shift_id,
  code: b.code,
});
