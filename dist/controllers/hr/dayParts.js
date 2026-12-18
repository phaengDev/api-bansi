"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.blockRef = exports.partRef = exports.atDayMinutes = exports.dayMinutesOf = exports.partLabel = exports.applyScan = exports.nextScanOf = exports.summaryOf = exports.withLateEarly = exports.partLateEarly = exports.lostExtraOf = exports.mergeParts = exports.partsOfRow = exports.NO_PLACE = void 0;
const workCalendar_1 = require("./workCalendar");
exports.NO_PLACE = { latitude: null, longitude: null, distance: null, branch_id: null };
const num = (value) => (value === null || value === undefined || value === "" ? null : Number(value));
const fresh = (block) => ({
    ...block,
    in: null, out: null, late: 0, early: 0,
    in_branch_id: null, out_branch_id: null, in_distance: null, out_distance: null,
    in_latitude: null, in_longitude: null, out_latitude: null, out_longitude: null,
});
/** ຊ່ວງທີ່ເກັບໄວ້ຂອງແຖວ — null = ມື້ປົກກະຕິ (1 ຊ່ວງ) */
const partsOfRow = (row) => {
    if (!row?.parts)
        return null;
    try {
        const list = JSON.parse(String(row.parts));
        if (!Array.isArray(list) || !list.length)
            return null;
        return list.map((p) => ({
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
    }
    catch {
        return null;
    }
};
exports.partsOfRow = partsOfRow;
const sameBlock = (a, b) => a.s === b.s && a.e === b.e && a.extra === b.extra && a.shift_id === b.shift_id;
/** ຊ່ວງທີ່ທັບ / ໃກ້ເວລາ at (ນາທີ) ທີ່ສຸດ */
const nearest = (list, at) => list.reduce((best, b) => {
    const gap = at < b.s ? b.s - at : at > b.e ? at - b.e : 0;
    return !best || gap < best.gap ? { b, gap } : best;
}, null)?.b ?? null;
/**
 * ຊ່ວງຂອງມື້ຕາມແຜນປັດຈຸບັນ ລວມກັບທີ່ເກັບໄວ້: ຊ່ວງດຽວກັນ = ຮັກສາການສະແກນ; ຊ່ວງເກົ່າທີ່ສະແກນແລ້ວແຕ່ບໍ່ຢູ່ໃນແຜນ = ເກັບໄວ້ (ປະຫວັດ).
 * ແຖວເກົ່າທີ່ຍັງເປັນ 1 ຊ່ວງ (ສະແກນກ່ອນມີກະເພີ່ມ) = ເວລາເຂົ້າ-ອອກ ໄປຢູ່ຊ່ວງທີ່ໃກ້ເວລາເຂົ້າທີ່ສຸດ
 */
const mergeParts = (blocks, row) => {
    const stored = (0, exports.partsOfRow)(row);
    const result = blocks.map((b) => {
        const old = stored?.find((p) => sameBlock(p, b));
        return old ? { ...old, ...b, extra: b.extra } : fresh(b);
    });
    if (stored) {
        for (const p of stored)
            if ((p.in || p.out) && !result.some((r) => sameBlock(r, p)))
                result.push(p);
    }
    else if (row?.check_in) {
        const at = (0, workCalendar_1.minutesSince)(String(row.work_date), row.check_in) ?? 0;
        const target = nearest(result.filter((p) => !p.extra), at) ?? nearest(result, at);
        if (target) {
            target.in = new Date(row.check_in).toISOString();
            target.out = row.check_out ? new Date(row.check_out).toISOString() : null;
        }
    }
    return result.sort((a, b) => a.s - b.s);
};
exports.mergeParts = mergeParts;
/**
 * ກະເພີ່ມທີ່ສະແກນແລ້ວ ແຕ່ບໍ່ຢູ່ໃນແຜນໃໝ່ (ລຶບ / ປ່ຽນກະເພີ່ມ, ມື້ກາຍເປັນມື້ພັກ) — ຕາຕະລາງກະປ່ຽນບໍ່ໄດ້ຈົນກວ່າ HR ລຶບເວລາຂອງມັນ
 * (ບໍ່ດັ່ງນັ້ນເວລາຂອງກະເພີ່ມຈະໄປລວມກັບກະຫຼັກ ເຊັ່ນ 08:00–22:00)
 */
const lostExtraOf = (blocks, row) => (0, exports.partsOfRow)(row)?.find((p) => p.extra && (p.in || p.out) && !blocks.some((b) => sameBlock(p, b))) ?? null;
exports.lostExtraOf = lostExtraOf;
/** ນາທີເຮັດວຽກໃນຊ່ວງ from–to ຂອງຊ່ວງ p (ບໍ່ນັບເວລາພັກພາຍໃນ) */
const workBetween = (p, from, to) => {
    const pause = p.bs !== null && p.be !== null ? Math.max(0, Math.min(to, p.be) - Math.max(from, p.bs)) : 0;
    return Math.max(0, to - from - pause);
};
/** ມາຊ້າ / ອອກກ່ອນ (ນາທີ) ຂອງ 1 ຊ່ວງ — ຄິດສະເພາະມື້ເຮັດວຽກ */
const partLateEarly = (p, date, workday) => {
    if (!workday)
        return { late: 0, early: 0 };
    const inAt = (0, workCalendar_1.minutesSince)(date, p.in);
    const outAt = (0, workCalendar_1.minutesSince)(date, p.out);
    return {
        late: inAt !== null ? workBetween(p, p.s, Math.min(inAt, p.e)) : 0,
        early: outAt !== null ? workBetween(p, Math.max(outAt, p.s), p.e) : 0,
    };
};
exports.partLateEarly = partLateEarly;
/** ຄິດມາຊ້າ / ອອກກ່ອນ ຂອງທຸກຊ່ວງໃໝ່ (ເວລາຂອງກະປ່ຽນ / HR ແກ້) */
const withLateEarly = (parts, date, workday) => parts.map((p) => ({ ...p, ...(0, exports.partLateEarly)(p, date, workday) }));
exports.withLateEarly = withLateEarly;
/**
 * ສະຫຼຸບລົງຖັນຂອງແຖວ: ເຂົ້າ = ເຂົ້າທຳອິດ, ອອກ = ອອກຂອງຊ່ວງລ່າສຸດທີ່ເຂົ້າແລ້ວ (ຍັງຢູ່ໃນຊ່ວງ = null — ເຕືອນສະແກນອອກໄດ້ຄືເກົ່າ),
 * ມາຊ້າ / ອອກກ່ອນ = ລວມທຸກຊ່ວງ, ພິກັດ = ຂອງການສະແກນເຂົ້າທຳອິດ / ອອກລ່າສຸດ
 */
const summaryOf = (parts) => {
    const scanned = parts.filter((p) => p.in);
    const first = scanned[0];
    const last = scanned[scanned.length - 1];
    const out = last?.out ? last : null;
    return {
        parts: JSON.stringify(parts),
        check_in: first ? new Date(first.in) : null,
        check_out: out ? new Date(out.out) : null,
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
exports.summaryOf = summaryOf;
const nextScanOf = (parts, now) => {
    const open = parts.findIndex((p) => p.in && !p.out);
    if (open >= 0)
        return { type: "out", index: open, again: false };
    const upcoming = parts.findIndex((p) => !p.in && now < p.e);
    if (upcoming >= 0)
        return { type: "in", index: upcoming, again: false };
    for (let i = parts.length - 1; i >= 0; i--)
        if (parts[i].out)
            return { type: "out", index: i, again: true };
    for (let i = parts.length - 1; i >= 0; i--)
        if (!parts[i].in)
            return { type: "in", index: i, again: false };
    return null;
};
exports.nextScanOf = nextScanOf;
/** ບັນທຶກການສະແກນລົງຊ່ວງ (ຄືນລາຍການໃໝ່) */
const applyScan = (parts, next, at, place, date, workday) => parts.map((p, i) => {
    if (i !== next.index)
        return p;
    const iso = at.toISOString();
    const scanned = next.type === "in"
        ? { ...p, in: iso, in_latitude: place.latitude, in_longitude: place.longitude, in_distance: place.distance, in_branch_id: place.branch_id }
        : { ...p, out: iso, out_latitude: place.latitude, out_longitude: place.longitude, out_distance: place.distance, out_branch_id: place.branch_id };
    return { ...scanned, ...(0, exports.partLateEarly)(scanned, date, workday) };
});
exports.applyScan = applyScan;
/** "ຊ່ວງ 2 (17:00–21:00)" / "ກະເພີ່ມ B (22:00–06:00)" / "ກະຫຼັກ (08:00–17:00)" (ກະປົກກະຕິ + ກະເພີ່ມ) — ຂໍ້ຄວາມຕອບກັບ ແລະ ແຈ້ງເຕືອນ */
const partLabel = (parts, index) => {
    const p = parts[index];
    const time = `${(0, workCalendar_1.clockText)(p.s)}–${(0, workCalendar_1.clockText)(p.e)}`;
    if (p.extra)
        return `ກະເພີ່ມ${p.code ? ` ${p.code}` : ""} (${time})`;
    const main = parts.filter((x) => !x.extra);
    if (main.length === 1)
        return `ກະຫຼັກ (${time})`;
    return `ຊ່ວງ ${main.indexOf(p) + 1} (${time})`;
};
exports.partLabel = partLabel;
/** "HH:mm" ຂອງຊ່ວງ → ນາທີຂອງມື້ເຮັດວຽກ: ເລືອກມື້ນີ້ ຫຼື ມື້ຖັດໄປ (+1440) ທີ່ໃກ້ຊ່ວງກວ່າ (ກະຂ້າມທ່ຽງຄືນ) */
const dayMinutesOf = (text, part) => {
    const m = (0, workCalendar_1.minutesOf)(text);
    const gap = (x) => (x < part.s ? part.s - x : x > part.e ? x - part.e : 0);
    return gap(m + 1440) < gap(m) ? m + 1440 : m;
};
exports.dayMinutesOf = dayMinutesOf;
/** ເວລາ (ນາທີຂອງມື້ເຮັດວຽກ) → Date */
const atDayMinutes = (date, minutes) => (0, workCalendar_1.atWorkDay)(date, (0, workCalendar_1.clockText)(minutes), minutes >= 1440);
exports.atDayMinutes = atDayMinutes;
/** ຊ່ວງ (ສົ່ງໃຫ້ໜ້າເວັບ / app): ເວລາຂອງຊ່ວງ, ກະ, ເວລາເຂົ້າ-ອອກ, ຊ້າ, ກ່ອນ */
const partRef = (p, index, date) => ({
    index,
    start: (0, workCalendar_1.clockText)(p.s),
    end: (0, workCalendar_1.clockText)(p.e),
    /** ຊ່ວງເລີກຫຼັງທ່ຽງຄືນ */
    end_next_day: p.e >= 1440,
    s: p.s,
    e: p.e,
    minutes: p.minutes,
    extra: p.extra,
    shift_id: p.shift_id,
    code: p.code,
    check_in_time: (0, workCalendar_1.clockOf)(p.in),
    check_out_time: (0, workCalendar_1.clockOf)(p.out),
    check_out_next_day: !!p.out && ((0, workCalendar_1.minutesSince)(date, p.out) ?? 0) >= 1440,
    late_minutes: p.late,
    early_minutes: p.early,
    in_distance: p.in_distance,
    out_distance: p.out_distance,
    in_branch_id: p.in_branch_id,
    out_branch_id: p.out_branch_id,
});
exports.partRef = partRef;
/** ຊ່ວງຂອງແຜນ (ຍັງບໍ່ສະແກນ) — ໜ້າເວັບ / app ສະແດງ ແລະ ຟອມ HR */
const blockRef = (b, index) => ({
    index,
    start: (0, workCalendar_1.clockText)(b.s),
    end: (0, workCalendar_1.clockText)(b.e),
    end_next_day: b.e >= 1440,
    s: b.s,
    e: b.e,
    minutes: b.minutes,
    extra: b.extra,
    shift_id: b.shift_id,
    code: b.code,
});
exports.blockRef = blockRef;
