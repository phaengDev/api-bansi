"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMyWeather = exports.getPublicWeather = void 0;
const workCalendar_1 = require("./workCalendar");
/**
 * ອາກາດຕອນນີ້ ທີ່ຕັ້ງບໍລິສັດ (ຫົວໜ້າຫຼັກຂອງແອັບ ປ່ຽນຕາມອາກາດແທ້: ຮ້ອນ / ເຢັນ / ໜາວ / ຝົນ / ເມກ / ໝອກ)
 *
 * - GET /weather/me → { temperature, feels_like, symbol, humidity, precipitation, updated_at, source }
 * - GET /public/weather (ໜ້າເຂົ້າສູ່ລະບົບຂອງເວັບ — ບໍ່ຕ້ອງ login) → ອາກາດນະຄອນຫຼວງວຽງຈັນ + days = 3 ມື້ຂ້າງໜ້າ { date, min, max, symbol }
 * - symbol = ສັນຍາລັກຄາດຄະເນ 1 ຊົ່ວໂມງຂ້າງໜ້າຂອງ MET, ແຕ່ຝົນປອຍໆ (< RAIN_MM ມມ) ບໍ່ນັບວ່າຝົນຕົກ — ໃຊ້ເມກຕອນນີ້ແທນ
 *   (MET ມັກຄາດຄະເນ "lightrain" 0.1–0.4 ມມ ທີ່ຄົນບໍ່ຮູ້ສຶກ → ແອັບບອກວ່າຝົນຕົກ ທັງທີ່ແດດອອກ)
 * - feels_like = ອຸນຫະພູມທີ່ຮູ້ສຶກ (Apparent Temperature ຂອງ BOM: ອຸນຫະພູມ + ຄວາມຊຸ່ມ + ລົມ) — ລາວຊຸ່ມ ຮູ້ສຶກຮ້ອນກວ່າບາຫຼອດ
 * - ຂໍ້ມູນຈາກ MET Norway Locationforecast 2.0 (ໃຊ້ຟຣີ ລວມທັງບໍລິສັດ, ໃບອະນຸຍາດ CC BY 4.0 — ແອັບສະແດງ "ຂໍ້ມູນ: MET Norway")
 * - ເກັບໄວ້ໃນໜ່ວຍຄວາມຈຳ 30 ນາທີ (ພະນັກງານທຸກຄົນໃຊ້ຊຸດດຽວກັນ — ບໍ່ຍິງ MET ທຸກເທື່ອທີ່ເປີດແອັບ);
 *   MET ຜິດພາດ = ສົ່ງຂອງເກົ່າ (ບໍ່ເກີນ 6 ຊົ່ວໂມງ)
 * - MET ຂໍໃຫ້ລະບຸຊື່ແອັບໃນ User-Agent: ຕັ້ງ WEATHER_USER_AGENT ໃນ .env (ເຊັ່ນ "oac-hr/1.0 ເວັບໄຊ ຫຼື ອີເມວຕິດຕໍ່")
 */
const API = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const FRESH_MS = 30 * 60 * 1000;
const STALE_MS = 6 * 60 * 60 * 1000;
/** ດຶງບໍ່ໄດ້ = ລໍກ່ອນຈຶ່ງລອງໃໝ່ (ບໍ່ໃຫ້ທຸກຄົນທີ່ເປີດໜ້າ login ຍິງ MET ຊ້ຳໆ) */
const RETRY_MS = 60 * 1000;
/** ນະຄອນຫຼວງວຽງຈັນ — ກ່ອນ login ຍັງບໍ່ຮູ້ວ່າແມ່ນບໍລິສັດໃດ */
const VIENTIANE = { lat: 17.9757, lon: 102.6331 };
const FORECAST_DAYS = 3;
const LAO_OFFSET_MS = 7 * 60 * 60 * 1000;
/** ຝົນໃນ 1 ຊົ່ວໂມງ ຕ່ຳກວ່ານີ້ (ມມ) = ບໍ່ສະແດງວ່າຝົນຕົກ */
const RAIN_MM = 0.5;
/** ອຸນຫະພູມທີ່ຮູ້ສຶກ (°C) — Australian BOM: AT = T + 0.33e − 0.70·ລົມ(m/s) − 4, e = ຄວາມດັນໄອນ້ຳ (hPa) */
const apparent = (t, rh, wind) => {
    const e = (rh / 100) * 6.105 * Math.exp((17.27 * t) / (237.7 + t));
    return t + 0.33 * e - 0.7 * wind - 4;
};
/** ທ້ອງຟ້າຈາກເມກຕອນນີ້ (%) ໃນຮູບແບບສັນຍາລັກຂອງ MET — ໃຊ້ແທນສັນຍາລັກຝົນເມື່ອຝົນໜ້ອຍເກີນ */
const skyOf = (cloud, time) => {
    const hour = (new Date(time).getUTCHours() + 7) % 24; // ເວລາລາວ
    const part = hour >= 6 && hour < 18 ? "_day" : "_night";
    if (!Number.isFinite(cloud))
        return `partlycloudy${part}`;
    if (cloud < 15)
        return `clearsky${part}`;
    if (cloud < 45)
        return `fair${part}`;
    if (cloud < 85)
        return `partlycloudy${part}`;
    return "cloudy";
};
/** "lat,lon" → ຊຸດຫຼ້າສຸດ (ໜ້າ login ແລະ ແຕ່ລະບໍລິສັດ ຢູ່ຄົນລະບ່ອນ) */
const cache = new Map();
const loading = new Map();
const failedAt = new Map();
/** 3 ມື້ຂ້າງໜ້າ (ວັນທີລາວ): ຕ່ຳສຸດ / ສູງສຸດ ແລະ ທ້ອງຟ້າຕອນກາງເວັນ (07–19 ໂມງ) */
const daysOf = (series) => {
    const today = new Date(Date.now() + LAO_OFFSET_MS).toISOString().slice(0, 10);
    const byDate = new Map();
    for (const point of series) {
        const local = new Date(Date.parse(point?.time) + LAO_OFFSET_MS).toISOString();
        const date = local.slice(0, 10);
        if (date <= today)
            continue;
        const day = byDate.get(date) ?? { temps: [], symbol: "" };
        const temperature = Number(point?.data?.instant?.details?.air_temperature);
        if (Number.isFinite(temperature))
            day.temps.push(temperature);
        const hour = Number(local.slice(11, 13));
        if (hour === 7)
            day.symbol = String(point?.data?.next_12_hours?.summary?.symbol_code ?? "") || day.symbol;
        if (hour === 13 && !day.symbol)
            day.symbol = String(point?.data?.next_6_hours?.summary?.symbol_code ?? "");
        byDate.set(date, day);
    }
    return [...byDate]
        .filter(([, day]) => day.temps.length > 0 && day.symbol)
        .slice(0, FORECAST_DAYS)
        .map(([date, day]) => ({ date, min: Math.round(Math.min(...day.temps)), max: Math.round(Math.max(...day.temps)), symbol: day.symbol }));
};
/** ຈຸດເວລາທີ່ໃກ້ປັດຈຸບັນທີ່ສຸດ (ບໍ່ເກີນປັດຈຸບັນ) ຂອງ timeseries */
const currentOf = (series) => {
    const now = Date.now();
    let best = series[0];
    for (const point of series) {
        if (Date.parse(point?.time) <= now)
            best = point;
        else
            break;
    }
    return best;
};
const fetchWeather = async (lat, lon) => {
    // MET ຂໍໃຫ້ໃຊ້ທົດສະນິຍົມບໍ່ເກີນ 4 ຕຳແໜ່ງ (cache ຂອງເຂົາເຈົ້າ)
    const url = `${API}?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
    const answer = await fetch(url, {
        headers: { "User-Agent": process.env.WEATHER_USER_AGENT || "oac-hr-app/1.0", Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
    });
    if (!answer.ok)
        throw new Error(`MET ${answer.status}`);
    const body = await answer.json();
    const series = body?.properties?.timeseries;
    if (!Array.isArray(series) || series.length === 0)
        throw new Error("MET: no timeseries");
    const point = currentOf(series);
    const details = point?.data?.instant?.details ?? {};
    const next1 = point?.data?.next_1_hours;
    let symbol = String(next1?.summary?.symbol_code ?? point?.data?.next_6_hours?.summary?.symbol_code ?? "");
    const rain = Number(next1?.details?.precipitation_amount);
    // ຝົນປອຍໆ = ບໍ່ນັບ (ໃຊ້ເມກຕອນນີ້); ບໍ່ຮູ້ປະລິມານ = ເຊື່ອສັນຍາລັກ
    if (/rain|sleet|snow|thunder/.test(symbol) && Number.isFinite(rain) && rain < RAIN_MM) {
        symbol = skyOf(Number(details.cloud_area_fraction), String(point?.time ?? new Date().toISOString()));
    }
    const temperature = Number(details.air_temperature);
    if (!Number.isFinite(temperature))
        throw new Error("MET: no temperature");
    const humidity = Number(details.relative_humidity);
    const wind = Number(details.wind_speed);
    const feels = Number.isFinite(humidity) ? apparent(temperature, humidity, Number.isFinite(wind) ? wind : 0) : NaN;
    const data = {
        temperature: Math.round(temperature * 10) / 10,
        feels_like: Number.isFinite(feels) ? Math.round(feels * 10) / 10 : null,
        symbol,
        humidity: Number.isFinite(humidity) ? Math.round(humidity) : null,
        precipitation: Number.isFinite(rain) ? rain : null,
        updated_at: String(point?.time ?? new Date().toISOString()),
        source: "MET Norway",
    };
    return { at: Date.now(), data, days: daysOf(series) };
};
/** ອາກາດຂອງຈຸດໜຶ່ງ ຜ່ານໜ່ວຍຄວາມຈຳ — ຫຼາຍຄົນຂໍພ້ອມກັນ = ດຶງເທື່ອດຽວ; null = ດຶງບໍ່ໄດ້ ແລະ ບໍ່ມີຂອງເກົ່າ */
const weatherAt = async (lat, lon) => {
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    const saved = cache.get(key);
    if (saved && Date.now() - saved.at < FRESH_MS)
        return saved;
    // ຂອງເກົ່າຍັງໃຊ້ໄດ້ = ສົ່ງຂອງເກົ່າ (ອາກາດບໍ່ສຳຄັນພໍທີ່ຈະໃຫ້ແອັບຂຶ້ນ error)
    const stale = saved && Date.now() - saved.at < STALE_MS ? saved : null;
    if (Date.now() - (failedAt.get(key) ?? 0) < RETRY_MS)
        return stale;
    try {
        if (!loading.has(key))
            loading.set(key, fetchWeather(lat, lon).finally(() => loading.delete(key)));
        const entry = await loading.get(key);
        cache.set(key, entry);
        failedAt.delete(key);
        return entry;
    }
    catch (error) {
        failedAt.set(key, Date.now());
        console.error("weather:", error);
        return stale;
    }
};
const UNAVAILABLE = "ດຶງຂໍ້ມູນອາກາດບໍ່ໄດ້ຕອນນີ້";
/** GET /public/weather — ບໍ່ຕ້ອງ login (ຈຸດດຽວຄົງທີ່ ບໍ່ຮັບຄ່າຈາກຜູ້ເອີ້ນ) */
const getPublicWeather = async (_req, res) => {
    const entry = await weatherAt(VIENTIANE.lat, VIENTIANE.lon);
    if (entry)
        res.status(200).json({ ...entry.data, days: entry.days });
    else
        res.status(503).json({ message: UNAVAILABLE });
};
exports.getPublicWeather = getPublicWeather;
/** GET /weather/me */
const getMyWeather = async (_req, res) => {
    try {
        const company = await (0, workCalendar_1.findCompany)();
        const lat = Number(company?.latitude);
        const lon = Number(company?.longitude);
        if (!company || company.latitude == null || company.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
            res.status(404).json({ message: "ບໍລິສັດຍັງບໍ່ໄດ້ປັກໝຸດທີ່ຕັ້ງ — ບໍ່ມີຂໍ້ມູນອາກາດ" });
            return;
        }
        const entry = await weatherAt(lat, lon);
        if (entry)
            res.status(200).json(entry.data);
        else
            res.status(503).json({ message: UNAVAILABLE });
    }
    catch (error) {
        console.error("weather:", error);
        res.status(500).json({ message: "Error getting weather" });
    }
};
exports.getMyWeather = getMyWeather;
