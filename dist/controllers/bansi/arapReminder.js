"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleArApReminders = exports.remindDueArAp = exports.summaryOf = exports.DUE_SOON_DAYS = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const partnerDoc_1 = __importDefault(require("../../models/partnerDoc"));
const partner_1 = __importDefault(require("../../models/partner"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const notification_1 = __importDefault(require("../../models/notification"));
const notificationController_1 = require("../hr/notificationController");
const accountingDesk_1 = require("../hr/accountingDesk");
const workCalendar_1 = require("../hr/workCalendar");
const tenantSchema_1 = require("../../utils/tenantSchema");
const tenant_1 = require("../../utils/tenant");
const plans_1 = require("../../utils/plans");
/**
 * ແຈ້ງເຕືອນ ລູກໜີ້ (ໃບແຈ້ງໜີ້) / ເຈົ້າໜີ້ (ໃບບິນ) ທີ່ຄົບກຳນົດ — ທຸກມື້ ຕັ້ງແຕ່ 08:00 ເວລາລາວ.
 * ສະເພາະໜ້າເວັບ (type "arap" ຢູ່ໃນ WEB_ONLY_TYPES): ຂຶ້ນໃນກ່ອງ "ຂອງຂ້ອຍ" ຂອງຜູ້ໃຊ້ເວັບ, app ພະນັກງານບໍ່ເຫັນ, ບໍ່ push.
 * ຜູ້ຮັບ: ພະນັກງານທີ່ຍັງເຮັດວຽກ ຜູກກັບບັນຊີຜູ້ໃຊ້ທີ່ມີເມນູ ລູກໜີ້ (kind 1) / ເຈົ້າໜີ້ (kind 2).
 * ໃບທີ່ນັບ: ຍັງຄ້າງ (status 1, total > paid) ທີ່ ເກີນກຳນົດ, ຄົບມື້ນີ້ ຫຼື ຄົບພາຍໃນ DUE_SOON_DAYS ມື້.
 * ສະຫຼຸບໜຶ່ງແຈ້ງເຕືອນ ຕໍ່ປະເພດ ຕໍ່ຄົນ ຕໍ່ມື້ (ref arap:<kind>:<ມື້>) — server ປິດຕອນ 8 ໂມງ ກໍ່ແຈ້ງຕອນເປີດຄືນ
 */
const REMINDER_HOUR = 8;
/** ໃກ້ຄົບກຳນົດ = ພາຍໃນຈັກມື້ຂ້າງໜ້າ */
exports.DUE_SOON_DAYS = 3;
const DOC_OPEN = 1;
/** ເມນູທີ່ຜູ້ຮັບຕ້ອງມີ + ຫົວຂໍ້ (ມີໃບເກີນກຳນົດ / ມີແຕ່ໃບໃກ້ຄົບ) */
const KINDS = {
    1: { menu: "/account/receivable", late: "ລູກໜີ້ເກີນກຳນົດ — ຕິດຕາມເກັບເງິນ ⏰", soon: "ລູກໜີ້ໃກ້ຄົບກຳນົດ — ຕິດຕາມເກັບເງິນ 💰" },
    2: { menu: "/account/payable", late: "ເຈົ້າໜີ້ເກີນກຳນົດ — ຕ້ອງຈ່າຍ ⏰", soon: "ເຈົ້າໜີ້ໃກ້ຄົບກຳນົດ — ກຽມຈ່າຍເງິນ 💸" },
};
const round = (value, decimals) => Math.round(value * 10 ** decimals) / 10 ** decimals;
const amountText = (value, decimals) => round(value, decimals).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
/** ຍອດຄ້າງແຍກສະກຸນ: "₭ 12,500,000 · $ 1,200.00" (ບໍ່ລວມສະກຸນຕ່າງກັນ) */
const totalsText = async (docs) => {
    const ids = [...new Set(docs.map((d) => d.currencyId).filter((id) => !!id))];
    const rows = ids.length ? (await currencyModel_1.default.findAll({ where: { _id: { [sequelize_1.Op.in]: ids } }, attributes: ["_id", "name", "genus"], raw: true })) : [];
    const byId = new Map(rows.map((c) => [Number(c._id), c]));
    const sums = new Map();
    for (const d of docs) {
        const c = d.currencyId ? byId.get(d.currencyId) : null;
        const code = String(c?.name ?? "LAK").toUpperCase();
        const entry = sums.get(code) ?? { symbol: c?.genus || (code === "LAK" ? "₭" : code), decimals: code === "LAK" ? 0 : 2, total: 0 };
        entry.total += d.open;
        sums.set(code, entry);
    }
    return [...sums.values()].map((s) => `${s.symbol} ${amountText(s.total, s.decimals)}`).join(" · ");
};
/** ໃບທີ່ຍັງຄ້າງ ແລະ ຄົບກຳນົດພາຍໃນ DUE_SOON_DAYS ມື້ (ລວມທີ່ກາຍແລ້ວ) — ເກີນດົນສຸດກ່ອນ */
const dueDocsOf = async (kind, today) => {
    const until = (0, moment_1.default)(today, "YYYY-MM-DD").add(exports.DUE_SOON_DAYS, "days").format("YYYY-MM-DD");
    const rows = (await partnerDoc_1.default.findAll({
        where: { doc_kind: kind, status: DOC_OPEN, due_date: { [sequelize_1.Op.lte]: until }, [sequelize_1.Op.and]: [(0, sequelize_1.where)((0, sequelize_1.col)("total"), sequelize_1.Op.gt, (0, sequelize_1.col)("paid"))] },
        attributes: ["doc_number", "due_date", "total", "paid", "currency_id"],
        include: [{ model: partner_1.default, as: "partner", attributes: ["name"] }],
        order: [["due_date", "ASC"], ["_uuid", "ASC"]],
    }));
    const day = (0, moment_1.default)(today, "YYYY-MM-DD");
    return rows.map((r) => ({
        number: String(r.doc_number ?? ""),
        partner: String(r.partner?.name ?? ""),
        due: String(r.due_date),
        // ບວກ = ເກີນກຳນົດມາແລ້ວຈັກມື້, 0 = ຄົບມື້ນີ້, ລົບ = ຍັງເຫຼືອຈັກມື້
        days: day.diff((0, moment_1.default)(String(r.due_date), "YYYY-MM-DD"), "days"),
        open: (Number(r.total) || 0) - (Number(r.paid) || 0),
        currencyId: Number(r.currency_id) || null,
    }));
};
/** ຫົວຂໍ້ + ຂໍ້ຄວາມສະຫຼຸບ (3 ແຖວ): ຈຳນວນໃບ, ຍອດຄ້າງແຍກສະກຸນ, ໃບທີ່ຕ້ອງເບິ່ງກ່ອນ */
const summaryOf = async (kind, docs) => {
    const late = docs.filter((d) => d.days > 0);
    const today = docs.filter((d) => d.days === 0);
    const soon = docs.filter((d) => d.days < 0);
    const counts = [
        late.length ? `ເກີນກຳນົດ ${late.length} ໃບ` : "",
        today.length ? `ຄົບມື້ນີ້ ${today.length} ໃບ` : "",
        soon.length ? `ໃກ້ຄົບ (${exports.DUE_SOON_DAYS} ມື້) ${soon.length} ໃບ` : "",
    ].filter(Boolean).join(" · ");
    const first = docs[0];
    const when = first.days > 0 ? `ເກີນ ${first.days} ມື້` : first.days === 0 ? "ຄົບມື້ນີ້" : `ຄົບ ${(0, moment_1.default)(first.due, "YYYY-MM-DD").format("DD/MM/YYYY")}`;
    const lead = [first.number, first.partner, when].filter(Boolean).join(" · ");
    return {
        title: late.length ? KINDS[kind].late : KINDS[kind].soon,
        body: `${counts}\nຍອດຄ້າງ ${await totalsText(docs)}\n${late.length ? "ເກີນດົນສຸດ" : "ໃກ້ສຸດ"}: ${lead}`,
    };
};
exports.summaryOf = summaryOf;
/** ແຈ້ງເຕືອນຂອງບໍລິສັດປັດຈຸບັນ (ເທື່ອດຽວຕໍ່ມື້ຕໍ່ຄົນຕໍ່ປະເພດ) — ຄືນຈຳນວນແຈ້ງເຕືອນທີ່ສ້າງ */
const remindDueArAp = async () => {
    const today = (0, workCalendar_1.todayLao)();
    let created = 0;
    for (const kind of [1, 2]) {
        const people = await (0, accountingDesk_1.menuEmployeeIds)(KINDS[kind].menu);
        if (!people.length)
            continue;
        const ref = `arap:${kind}:${today}`;
        const sent = new Set((await notification_1.default.findAll({ where: { ref }, attributes: ["employee_id"], raw: true })).map((n) => Number(n.employee_id)));
        const waiting = people.filter((id) => !sent.has(id));
        if (!waiting.length)
            continue;
        const docs = await dueDocsOf(kind, today);
        if (!docs.length)
            continue;
        const { title, body } = await (0, exports.summaryOf)(kind, docs);
        await (0, notificationController_1.notify)(waiting.map((employee_id) => ({ employee_id, type: "arap", ref, title, body })));
        created += waiting.length;
    }
    return created;
};
exports.remindDueArAp = remindDueArAp;
/** ກວດທຸກຊົ່ວໂມງ (ແລະ ຕອນເປີດ server) ຕັ້ງແຕ່ 08:00 — ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ ຫຼື ໝົດອາຍຸ = ບໍ່ເຕືອນ */
const scheduleArApReminders = () => {
    const run = () => {
        if ((0, workCalendar_1.nowLao)().hour() < REMINDER_HOUR)
            return;
        (0, tenantSchema_1.forEachCompany)(async () => {
            const companyId = (0, tenant_1.currentCompanyId)();
            if (!companyId || !(await (0, plans_1.companyUsesModule)(companyId, "accounting")))
                return;
            const sent = await (0, exports.remindDueArAp)();
            if (sent)
                console.log(`💰 ລູກໜີ້ / ເຈົ້າໜີ້: ເຕືອນຄົບກຳນົດ ${sent} ແຈ້ງເຕືອນ`);
        }, "arap reminders").catch((error) => console.error("❌ arap reminders:", error));
    };
    run();
    setInterval(run, 60 * 60 * 1000);
};
exports.scheduleArApReminders = scheduleArApReminders;
