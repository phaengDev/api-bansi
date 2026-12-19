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
exports.backfillStageLogs = exports.averageStageSeconds = exports.presentStages = exports.stagesInclude = exports.undoAutoMove = exports.moveStage = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const crm_1 = __importStar(require("../../models/crm"));
const tenant_1 = require("../../utils/tenant");
/** ຮ່າງ — ຊ່ວງທຳອິດຂອງທຸກໃບ (ກົງກັບ QUOTE_DRAFT ຂອງ crmController) */
const DRAFT = 1;
const FOLLOWING = 2;
/** ຊ່ວງທີ່ໃບຢູ່ປັດຈຸບັນ (ຍັງບໍ່ອອກ) */
const currentStage = (quoteId, t) => crm_1.CrmStageLog.findOne({ where: { quote_id: quoteId, left_at: null }, order: [["entered_at", "DESC"], ["_uuid", "DESC"]], transaction: t });
/**
 * ຍ້າຍໃບໄປຂັ້ນ `to` (from = ຂັ້ນກ່ອນຍ້າຍ — ສົ່ງມາເອງ ເພາະ row.update ປ່ຽນ row ໄປແລ້ວ).
 * ສ້າງໃບໃໝ່: from = null
 */
const moveStage = async (quoteId, from, to, author, t, opts = {}) => {
    const at = opts.at ?? new Date();
    const current = from === null ? null : await currentStage(quoteId, t);
    if (current)
        await current.update({ left_at: at, updatedAt: new Date() }, { transaction: t });
    return crm_1.CrmStageLog.create({
        quote_id: quoteId,
        status: to.status,
        from_status: from?.status ?? null,
        stage_id: to.stageId,
        from_stage_id: from?.stageId ?? null,
        entered_at: at,
        left_at: null,
        note: opts.note ?? null,
        activity_id: opts.activityId ?? null,
        user_id: author.userId ?? null,
        employee_id: author.employeeId ?? null,
    }, { transaction: t });
};
exports.moveStage = moveStage;
/**
 * ການຕິດຕາມ activityId ຖືກລຶບ / ລຶບມື້ນັດອອກ: ຖ້າມັນເປັນຜູ້ພາໃບຍ້າຍ ຮ່າງ → ກຳລັງຕິດຕາມ ໃຫ້ລຶບຊ່ວງນັ້ນແລ້ວເປີດຊ່ວງກ່ອນໜ້າຄືນ.
 * first = ການຕິດຕາມອັນທຳອິດຫຼັງສ້າງໃບ — ຊ່ວງທີ່ເຕີມໃຫ້ໃບເກົ່າ (activity_id ວ່າງ) ຖອນໄດ້ສະເພາະກໍລະນີນີ້.
 * ຄືນຂັ້ນທີ່ໃບກັບໄປຢູ່ (+ movedAt = ເວລາທີ່ເຄີຍຍ້າຍ); null = ບໍ່ໄດ້ຍ້າຍເພາະອັນນີ້ (ບໍ່ແຕະຫຍັງ)
 */
const undoAutoMove = async (quoteId, activityId, first, t) => {
    const current = await currentStage(quoteId, t);
    if (!current || Number(current.status) !== FOLLOWING || Number(current.from_status) !== DRAFT)
        return null;
    if (current.activity_id === null ? !first : Number(current.activity_id) !== activityId)
        return null;
    const back = { status: DRAFT, stageId: current.from_stage_id, movedAt: current.entered_at };
    await current.destroy({ transaction: t });
    const previous = await crm_1.CrmStageLog.findOne({ where: { quote_id: quoteId }, order: [["entered_at", "DESC"], ["_uuid", "DESC"]], transaction: t });
    if (previous)
        await previous.update({ left_at: null, updatedAt: new Date() }, { transaction: t });
    return { ...back, enteredAt: previous?.entered_at ?? null };
};
exports.undoAutoMove = undoAutoMove;
/** ຊ່ວງທີ່ໃບຢູ່ໃນແຕ່ລະສະຖານະ ເກົ່າ → ໃໝ່ + ຜູ້ຍ້າຍ (ລາຍລະອຽດຂອງໃບ) */
exports.stagesInclude = {
    model: crm_1.CrmStageLog, as: "stages", separate: true, order: [["entered_at", "ASC"], ["_uuid", "ASC"]],
    attributes: ["_uuid", "quote_id", "status", "from_status", "stage_id", "from_stage_id", "entered_at", "left_at", "note", "activity_id", "user_id", "employee_id"],
    include: [
        { association: "stage", attributes: ["_uuid", "name", "status", "color"] },
        { association: "from_stage", attributes: ["_uuid", "name", "status", "color"] },
        { association: "user", attributes: ["user_uuid", "user_name"] },
        { association: "employee", attributes: ["_uuid", "first_name", "last_name"] },
    ],
};
/** ສະແດງຜົນ: ເພີ່ມ seconds = ຢູ່ຂັ້ນນັ້ນດົນປານໃດ (ຊ່ວງປັດຈຸບັນ ນັບຮອດຕອນນີ້), current = ຊ່ວງປັດຈຸບັນ */
const presentStages = (stages, now = Date.now()) => (stages ?? []).map((s) => {
    const entered = new Date(s.entered_at).getTime();
    const left = s.left_at ? new Date(s.left_at).getTime() : now;
    return { ...s, seconds: Math.max(0, Math.round((left - entered) / 1000)), current: !s.left_at };
});
exports.presentStages = presentStages;
/**
 * ຂັ້ນສະເລ່ຍ (ວິນາທີ) ຂອງຊ່ວງທີ່ອອກແລ້ວ ຕັ້ງແຕ່ since — ໃບໃນ quoteIds ເທົ່ານັ້ນ (ພາບລວມ).
 * by = ແຍກຕາມສະຖານະຫຼັກ ຫຼື ຂັ້ນຕອນຂອງໂປຣເຈັກ. ຄືນ { [status | stage_id]: { avg_seconds, count } }
 */
const averageStageSeconds = async (quoteIds, since, by = "status") => {
    if (!quoteIds.length)
        return {};
    const rows = await database_1.default.query(`SELECT ${by} AS k, AVG(TIMESTAMPDIFF(SECOND, entered_at, left_at)) AS avg_seconds, COUNT(*) AS n
       FROM tbl_crm_stage_log
      WHERE ${(0, tenant_1.companySql)()} AND quote_id IN (:ids) AND left_at IS NOT NULL AND left_at >= :since
      GROUP BY ${by}`, { type: sequelize_1.QueryTypes.SELECT, replacements: { ids: quoteIds, since } });
    return Object.fromEntries(rows.map((r) => [Number(r.k), { avg_seconds: Math.round(Number(r.avg_seconds) || 0), count: Number(r.n) || 0 }]));
};
exports.averageStageSeconds = averageStageSeconds;
/**
 * ໃບທີ່ຍັງບໍ່ມີເສັ້ນທາງ → ສ້າງຈາກປະຫວັດການຕິດຕາມ (create / send / status) — ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany.
 * ການຍ້າຍທີ່ບໍ່ໄດ້ບັນທຶກໃນປະຫວັດ (ຮ່າງ → ກຳລັງຕິດຕາມ ເພາະນັດມື້) ເອົາມື້ສົ່ງ (sent_at); ທ້າຍສຸດຍັງບໍ່ກົງສະຖານະປັດຈຸບັນ
 * = ເພີ່ມຊ່ວງຂອງສະຖານະປັດຈຸບັນ (status_at). ເຮັດເທື່ອດຽວຕໍ່ໃບ (ມີແຖວແລ້ວ = ຂ້າມ)
 */
const backfillStageLogs = async () => {
    const missing = await database_1.default.query(`SELECT q._uuid FROM tbl_crm_quote q
      WHERE ${(0, tenant_1.companySql)("q")}
        AND NOT EXISTS (SELECT 1 FROM tbl_crm_stage_log s WHERE s.quote_id = q._uuid)`, { type: sequelize_1.QueryTypes.SELECT });
    if (!missing.length)
        return 0;
    const ids = missing.map((m) => Number(m._uuid));
    const [quotes, activities] = await Promise.all([
        crm_1.default.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids } }, attributes: ["_uuid", "status", "status_at", "sent_at", "createdAt", "updatedAt", "createdbyid"], raw: true }),
        crm_1.CrmActivity.findAll({
            where: { quote_id: { [sequelize_1.Op.in]: ids }, kind: { [sequelize_1.Op.in]: ["create", "send", "status"] }, status: { [sequelize_1.Op.not]: null } },
            attributes: ["quote_id", "kind", "status", "note", "happened_at", "user_id", "employee_id", "_uuid"],
            order: [["happened_at", "ASC"], ["_uuid", "ASC"]],
            raw: true,
        }),
    ]);
    const byQuote = new Map();
    for (const a of activities) {
        const list = byQuote.get(Number(a.quote_id)) ?? [];
        list.push(a);
        byQuote.set(Number(a.quote_id), list);
    }
    const rows = [];
    for (const q of quotes) {
        const acts = byQuote.get(Number(q._uuid)) ?? [];
        const events = acts.map((a) => ({
            status: Number(a.status), at: new Date(a.happened_at), userId: a.user_id ?? null, employeeId: a.employee_id ?? null, note: a.note ?? null,
        }));
        if (!acts.length || acts[0].kind !== "create") {
            events.unshift({ status: DRAFT, at: new Date(q.createdAt), userId: q.createdbyid ?? null, employeeId: null, note: null });
        }
        if (q.sent_at && !acts.some((a) => a.kind === "send")) {
            events.push({ status: FOLLOWING, at: new Date(q.sent_at), userId: null, employeeId: null, note: null });
            events.sort((a, b) => a.at.getTime() - b.at.getTime());
        }
        if (events[events.length - 1].status !== Number(q.status)) {
            const at = new Date(q.status_at ?? q.updatedAt ?? q.createdAt);
            events.push({ status: Number(q.status), at: at < events[events.length - 1].at ? events[events.length - 1].at : at, userId: null, employeeId: null, note: null });
        }
        // ສະຖານະດຽວກັນຕິດກັນ (ເຊັ່ນ send ຊ້ຳກັບ sent_at) = ຊ່ວງດຽວ
        const merged = events.filter((e, i) => i === 0 || e.status !== events[i - 1].status);
        merged.forEach((e, i) => {
            const next = merged[i + 1];
            rows.push({
                quote_id: Number(q._uuid),
                status: e.status,
                from_status: i === 0 ? null : merged[i - 1].status,
                entered_at: e.at,
                left_at: next ? next.at : null,
                note: e.note,
                activity_id: null,
                user_id: e.userId,
                employee_id: e.employeeId,
            });
        });
    }
    await crm_1.CrmStageLog.bulkCreate(rows);
    return quotes.length;
};
exports.backfillStageLogs = backfillStageLogs;
