"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseColor = exports.parseDaysOff = exports.parseBreak = exports.parseHours = exports.parseRadius = exports.parseLocation = exports.coordinate = exports.failed = exports.MAX_RADIUS = exports.MIN_RADIUS = exports.TIME = void 0;
const workCalendar_1 = require("./workCalendar");
/**
 * ກວດຂໍ້ມູນເວລາເຮັດວຽກ ແລະ ຈຸດສະແກນ ທີ່ HR ປ້ອນ — ບ່ອນດຽວທີ່ ຂໍ້ມູນບໍລິສັດ, ສາຂາ ແລະ ກະ ໃຊ້ຮ່ວມກັນ.
 * ທຸກຟັງຊັນສົ່ງຄືນຄ່າທີ່ໃຊ້ໄດ້ ຫຼື { error } ເປັນຂໍ້ຄວາມພາສາລາວ
 */
exports.TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
exports.MIN_RADIUS = 10;
exports.MAX_RADIUS = 1000;
const failed = (value) => !!value && typeof value === "object" && "error" in value;
exports.failed = failed;
/** ພິກັດ — ຫວ່າງ = null, ນອກຂອບເຂດ = NaN */
const coordinate = (value, limit) => {
    if (value === undefined || value === null || String(value).trim() === "")
        return null;
    const n = Number(value);
    return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e7) / 1e7 : NaN;
};
exports.coordinate = coordinate;
/** ພິກັດຈຸດສະແກນ — ຫວ່າງທັງສອງ = ຍັງບໍ່ໄດ້ປັກໝຸດ */
const parseLocation = (body) => {
    const latitude = (0, exports.coordinate)(body.latitude, 90);
    const longitude = (0, exports.coordinate)(body.longitude, 180);
    if (Number.isNaN(latitude) || Number.isNaN(longitude))
        return { error: "ພິກັດບໍ່ຖືກຕ້ອງ" };
    if ((latitude === null) !== (longitude === null))
        return { error: "ກະລຸນາປ້ອນພິກັດໃຫ້ຄົບທັງ latitude ແລະ longitude" };
    return { latitude, longitude };
};
exports.parseLocation = parseLocation;
/** ໄລຍະສະແກນ (ແມັດ) */
const parseRadius = (value) => {
    const radius = Math.round(Number(value));
    if (!Number.isFinite(radius) || radius < exports.MIN_RADIUS || radius > exports.MAX_RADIUS) {
        return { error: `ໄລຍະສະແກນຕ້ອງຢູ່ລະຫວ່າງ ${exports.MIN_RADIUS}–${exports.MAX_RADIUS} ແມັດ` };
    }
    return radius;
};
exports.parseRadius = parseRadius;
/**
 * ເວລາເຂົ້າ-ອອກ "HH:mm" — overnight = ອະນຸຍາດໃຫ້ເລີກວຽກມື້ຖັດໄປ (ກະ: ເວລາອອກກ່ອນເວລາເຂົ້າ, ເທົ່າກັນ = 24 ຊົ່ວໂມງ)
 */
const parseHours = (body, overnight = false) => {
    const start = String(body.work_start ?? "").trim();
    const end = String(body.work_end ?? "").trim();
    if (!exports.TIME.test(start) || !exports.TIME.test(end))
        return { error: "ເວລາເຂົ້າ-ອອກວຽກບໍ່ຖືກຕ້ອງ (HH:mm)" };
    if (!overnight && end <= start)
        return { error: "ເວລາອອກວຽກຕ້ອງຫຼັງເວລາເຂົ້າວຽກ" };
    return { work_start: start, work_end: end };
};
exports.parseHours = parseHours;
/**
 * ເວລາພັກ (ບໍ່ບັງຄັບ) ພາຍໃນເວລາເຮັດວຽກ start–end: ວ່າງທັງສອງ = ບໍ່ມີເວລາພັກ; ບໍ່ສົ່ງມາເລີຍ = undefined (ບໍ່ແຕະຂອງເດີມ).
 * label = ຄຳເອີ້ນໃນຂໍ້ຄວາມ ("ພັກທ່ຽງ" ຫຼື "ພັກ"); ກະຂ້າມທ່ຽງຄືນ ພັກຫຼັງທ່ຽງຄືນໄດ້
 */
const parseBreak = (body, start, end, label = "ພັກທ່ຽງ") => {
    if (body.break_start === undefined && body.break_end === undefined)
        return undefined;
    const breakStart = String(body.break_start ?? "").trim();
    const breakEnd = String(body.break_end ?? "").trim();
    if (!breakStart && !breakEnd)
        return { break_start: null, break_end: null };
    if (!exports.TIME.test(breakStart) || !exports.TIME.test(breakEnd))
        return { error: `ເວລາ${label}ບໍ່ຖືກຕ້ອງ (HH:mm) — ປ້ອນໃຫ້ຄົບທັງເວລາພັກ ແລະ ເວລາເຂົ້າວຽກຄືນ` };
    // ເວລາກາງເວັນ: ເຂົ້າວຽກຄືນຕ້ອງຫຼັງເວລາພັກ; ກະຂ້າມທ່ຽງຄືນ: ພັກຂ້າມທ່ຽງຄືນໄດ້ (ເຊັ່ນ 23:30–00:30)
    const overnight = (0, workCalendar_1.minutesOf)(end) <= (0, workCalendar_1.minutesOf)(start);
    if (breakEnd === breakStart || (!overnight && breakEnd < breakStart))
        return { error: `ເວລາເຂົ້າວຽກຄືນຕ້ອງຫຼັງເວລາ${label}` };
    const { s, e, bs, be } = (0, workCalendar_1.windowOf)({ start, end, breakStart, breakEnd });
    if (!(s < bs && be < e))
        return { error: `ເວລາ${label}ຕ້ອງຢູ່ລະຫວ່າງເວລາເຂົ້າ ແລະ ອອກວຽກ` };
    return { break_start: breakStart, break_end: breakEnd };
};
exports.parseBreak = parseBreak;
/** ວັນພັກປະຈຳອາທິດ "6,0" ຫຼື ["6","0"] — 0 ອາທິດ … 6 ເສົາ, ຕ້ອງເຫຼືອວັນເຮັດວຽກຢ່າງໜ້ອຍ 1 ວັນ */
const parseDaysOff = (value) => {
    const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
    const days = [...new Set(raw.map((d) => String(d).trim()).filter((d) => d !== ""))].map(Number);
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
        return { error: "ວັນພັກບໍ່ຖືກຕ້ອງ" };
    if (days.length >= 7)
        return { error: "ຕ້ອງມີວັນເຮັດວຽກຢ່າງໜ້ອຍ 1 ວັນ" };
    return days;
};
exports.parseDaysOff = parseDaysOff;
/** ສີ "#rrggbb" — ຜິດ / ວ່າງ = null */
const parseColor = (value) => {
    const color = String(value ?? "").trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(color) ? color : null;
};
exports.parseColor = parseColor;
