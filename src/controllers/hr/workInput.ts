import { minutesOf, windowOf } from "./workCalendar";

/**
 * ກວດຂໍ້ມູນເວລາເຮັດວຽກ ແລະ ຈຸດສະແກນ ທີ່ HR ປ້ອນ — ບ່ອນດຽວທີ່ ຂໍ້ມູນບໍລິສັດ, ສາຂາ ແລະ ກະ ໃຊ້ຮ່ວມກັນ.
 * ທຸກຟັງຊັນສົ່ງຄືນຄ່າທີ່ໃຊ້ໄດ້ ຫຼື { error } ເປັນຂໍ້ຄວາມພາສາລາວ
 */

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MIN_RADIUS = 10;
export const MAX_RADIUS = 1000;

type Fail = { error: string };
export const failed = (value: unknown): value is Fail => !!value && typeof value === "object" && "error" in (value as object);

/** ພິກັດ — ຫວ່າງ = null, ນອກຂອບເຂດ = NaN */
export const coordinate = (value: unknown, limit: number) => {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e7) / 1e7 : NaN;
};

/** ພິກັດຈຸດສະແກນ — ຫວ່າງທັງສອງ = ຍັງບໍ່ໄດ້ປັກໝຸດ */
export const parseLocation = (body: any): { latitude: number | null; longitude: number | null } | Fail => {
  const latitude = coordinate(body.latitude, 90);
  const longitude = coordinate(body.longitude, 180);
  if (Number.isNaN(latitude) || Number.isNaN(longitude)) return { error: "ພິກັດບໍ່ຖືກຕ້ອງ" };
  if ((latitude === null) !== (longitude === null)) return { error: "ກະລຸນາປ້ອນພິກັດໃຫ້ຄົບທັງ latitude ແລະ longitude" };
  return { latitude, longitude };
};

/** ໄລຍະສະແກນ (ແມັດ) */
export const parseRadius = (value: unknown): number | Fail => {
  const radius = Math.round(Number(value));
  if (!Number.isFinite(radius) || radius < MIN_RADIUS || radius > MAX_RADIUS) {
    return { error: `ໄລຍະສະແກນຕ້ອງຢູ່ລະຫວ່າງ ${MIN_RADIUS}–${MAX_RADIUS} ແມັດ` };
  }
  return radius;
};

/**
 * ເວລາເຂົ້າ-ອອກ "HH:mm" — overnight = ອະນຸຍາດໃຫ້ເລີກວຽກມື້ຖັດໄປ (ກະ: ເວລາອອກກ່ອນເວລາເຂົ້າ, ເທົ່າກັນ = 24 ຊົ່ວໂມງ)
 */
export const parseHours = (body: any, overnight = false): { work_start: string; work_end: string } | Fail => {
  const start = String(body.work_start ?? "").trim();
  const end = String(body.work_end ?? "").trim();
  if (!TIME.test(start) || !TIME.test(end)) return { error: "ເວລາເຂົ້າ-ອອກວຽກບໍ່ຖືກຕ້ອງ (HH:mm)" };
  if (!overnight && end <= start) return { error: "ເວລາອອກວຽກຕ້ອງຫຼັງເວລາເຂົ້າວຽກ" };
  return { work_start: start, work_end: end };
};

/**
 * ເວລາພັກ (ບໍ່ບັງຄັບ) ພາຍໃນເວລາເຮັດວຽກ start–end: ວ່າງທັງສອງ = ບໍ່ມີເວລາພັກ; ບໍ່ສົ່ງມາເລີຍ = undefined (ບໍ່ແຕະຂອງເດີມ).
 * label = ຄຳເອີ້ນໃນຂໍ້ຄວາມ ("ພັກທ່ຽງ" ຫຼື "ພັກ"); ກະຂ້າມທ່ຽງຄືນ ພັກຫຼັງທ່ຽງຄືນໄດ້
 */
export const parseBreak = (
  body: any, start: string, end: string, label = "ພັກທ່ຽງ",
): { break_start: string | null; break_end: string | null } | Fail | undefined => {
  if (body.break_start === undefined && body.break_end === undefined) return undefined;
  const breakStart = String(body.break_start ?? "").trim();
  const breakEnd = String(body.break_end ?? "").trim();
  if (!breakStart && !breakEnd) return { break_start: null, break_end: null };
  if (!TIME.test(breakStart) || !TIME.test(breakEnd)) return { error: `ເວລາ${label}ບໍ່ຖືກຕ້ອງ (HH:mm) — ປ້ອນໃຫ້ຄົບທັງເວລາພັກ ແລະ ເວລາເຂົ້າວຽກຄືນ` };
  // ເວລາກາງເວັນ: ເຂົ້າວຽກຄືນຕ້ອງຫຼັງເວລາພັກ; ກະຂ້າມທ່ຽງຄືນ: ພັກຂ້າມທ່ຽງຄືນໄດ້ (ເຊັ່ນ 23:30–00:30)
  const overnight = minutesOf(end) <= minutesOf(start);
  if (breakEnd === breakStart || (!overnight && breakEnd < breakStart)) return { error: `ເວລາເຂົ້າວຽກຄືນຕ້ອງຫຼັງເວລາ${label}` };
  const { s, e, bs, be } = windowOf({ start, end, breakStart, breakEnd });
  if (!(s < bs! && be! < e)) return { error: `ເວລາ${label}ຕ້ອງຢູ່ລະຫວ່າງເວລາເຂົ້າ ແລະ ອອກວຽກ` };
  return { break_start: breakStart, break_end: breakEnd };
};

/** ວັນພັກປະຈຳອາທິດ "6,0" ຫຼື ["6","0"] — 0 ອາທິດ … 6 ເສົາ, ຕ້ອງເຫຼືອວັນເຮັດວຽກຢ່າງໜ້ອຍ 1 ວັນ */
export const parseDaysOff = (value: unknown): number[] | Fail => {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
  const days = [...new Set(raw.map((d: unknown) => String(d).trim()).filter((d: string) => d !== ""))].map(Number);
  if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return { error: "ວັນພັກບໍ່ຖືກຕ້ອງ" };
  if (days.length >= 7) return { error: "ຕ້ອງມີວັນເຮັດວຽກຢ່າງໜ້ອຍ 1 ວັນ" };
  return days;
};

/** ສີ "#rrggbb" — ຜິດ / ວ່າງ = null */
export const parseColor = (value: unknown) => {
  const color = String(value ?? "").trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(color) ? color : null;
};
