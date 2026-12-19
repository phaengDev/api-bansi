import { Op, QueryTypes, Transaction } from "sequelize";
import sequelize from "../../config/database";
import CrmQuote, { CrmActivity, CrmStageLog } from "../../models/crm";
import { companySql } from "../../utils/tenant";

/**
 * ເສັ້ນທາງຂອງໃບສະເໜີລາຄາ (tbl_crm_stage_log) — ທຸກບ່ອນທີ່ປ່ຽນສະຖານະຂອງໃບ ຕ້ອງຜ່ານ moveStage:
 * ປິດຊ່ວງປັດຈຸບັນ (left_at) ແລ້ວເປີດຊ່ວງໃໝ່ → ຮູ້ວ່າໃບຢູ່ແຕ່ລະຂັ້ນດົນປານໃດ, ໃຜຍ້າຍ, ເພາະຫຍັງ ຈົນປິດ (ໄດ້ / ຍົກເລີກ).
 * ຂັ້ນ = ຂັ້ນຕອນຂອງໂປຣເຈັກ (stage_id — crmProjects.ts); status = ສະຖານະຫຼັກຂອງຂັ້ນນັ້ນ. ຍ້າຍລະຫວ່າງຂັ້ນທີ່ສະຖານະຫຼັກດຽວກັນ ກໍ່ບັນທຶກຄືກັນ.
 * ການຕິດຕາມທີ່ພາຍ້າຍເອງ (ຮ່າງ + ນັດມື້ = ກຳລັງຕິດຕາມ) ເກັບ activity_id — ລຶບ / ແກ້ການຕິດຕາມນັ້ນຈົນໃບກັບເປັນຮ່າງ = undoAutoMove
 */

/** ຜູ້ຍ້າຍ: ຜູ້ໃຊ້ເວັບ ແລະ/ຫຼື ພະນັກງານຈາກ app */
export type StageAuthor = { userId: number | null; employeeId?: number | null };

/** ຂັ້ນໜຶ່ງ: ສະຖານະຫຼັກ + ຂັ້ນຕອນຂອງໂປຣເຈັກ */
export type StagePoint = { status: number; stageId: number | null };

/** ຮ່າງ — ຊ່ວງທຳອິດຂອງທຸກໃບ (ກົງກັບ QUOTE_DRAFT ຂອງ crmController) */
const DRAFT = 1;
const FOLLOWING = 2;

/** ຊ່ວງທີ່ໃບຢູ່ປັດຈຸບັນ (ຍັງບໍ່ອອກ) */
const currentStage = (quoteId: number, t: Transaction) =>
  CrmStageLog.findOne({ where: { quote_id: quoteId, left_at: null }, order: [["entered_at", "DESC"], ["_uuid", "DESC"]], transaction: t });

/**
 * ຍ້າຍໃບໄປຂັ້ນ `to` (from = ຂັ້ນກ່ອນຍ້າຍ — ສົ່ງມາເອງ ເພາະ row.update ປ່ຽນ row ໄປແລ້ວ).
 * ສ້າງໃບໃໝ່: from = null
 */
export const moveStage = async (
  quoteId: number,
  from: StagePoint | null,
  to: StagePoint,
  author: StageAuthor,
  t: Transaction,
  opts: { at?: Date; note?: string | null; activityId?: number | null } = {},
) => {
  const at = opts.at ?? new Date();
  const current = from === null ? null : await currentStage(quoteId, t);
  if (current) await current.update({ left_at: at, updatedAt: new Date() }, { transaction: t });
  return CrmStageLog.create({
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
  } as any, { transaction: t });
};

/**
 * ການຕິດຕາມ activityId ຖືກລຶບ / ລຶບມື້ນັດອອກ: ຖ້າມັນເປັນຜູ້ພາໃບຍ້າຍ ຮ່າງ → ກຳລັງຕິດຕາມ ໃຫ້ລຶບຊ່ວງນັ້ນແລ້ວເປີດຊ່ວງກ່ອນໜ້າຄືນ.
 * first = ການຕິດຕາມອັນທຳອິດຫຼັງສ້າງໃບ — ຊ່ວງທີ່ເຕີມໃຫ້ໃບເກົ່າ (activity_id ວ່າງ) ຖອນໄດ້ສະເພາະກໍລະນີນີ້.
 * ຄືນຂັ້ນທີ່ໃບກັບໄປຢູ່ (+ movedAt = ເວລາທີ່ເຄີຍຍ້າຍ); null = ບໍ່ໄດ້ຍ້າຍເພາະອັນນີ້ (ບໍ່ແຕະຫຍັງ)
 */
export const undoAutoMove = async (quoteId: number, activityId: number, first: boolean, t: Transaction) => {
  const current = await currentStage(quoteId, t);
  if (!current || Number(current.status) !== FOLLOWING || Number(current.from_status) !== DRAFT) return null;
  if (current.activity_id === null ? !first : Number(current.activity_id) !== activityId) return null;
  const back = { status: DRAFT, stageId: current.from_stage_id, movedAt: current.entered_at };
  await current.destroy({ transaction: t });
  const previous = await CrmStageLog.findOne({ where: { quote_id: quoteId }, order: [["entered_at", "DESC"], ["_uuid", "DESC"]], transaction: t });
  if (previous) await previous.update({ left_at: null, updatedAt: new Date() }, { transaction: t });
  return { ...back, enteredAt: previous?.entered_at ?? null };
};

/** ຊ່ວງທີ່ໃບຢູ່ໃນແຕ່ລະສະຖານະ ເກົ່າ → ໃໝ່ + ຜູ້ຍ້າຍ (ລາຍລະອຽດຂອງໃບ) */
export const stagesInclude: any = {
  model: CrmStageLog, as: "stages", separate: true, order: [["entered_at", "ASC"], ["_uuid", "ASC"]],
  attributes: ["_uuid", "quote_id", "status", "from_status", "stage_id", "from_stage_id", "entered_at", "left_at", "note", "activity_id", "user_id", "employee_id"],
  include: [
    { association: "stage", attributes: ["_uuid", "name", "status", "color"] },
    { association: "from_stage", attributes: ["_uuid", "name", "status", "color"] },
    { association: "user", attributes: ["user_uuid", "user_name"] },
    { association: "employee", attributes: ["_uuid", "first_name", "last_name"] },
  ],
};

/** ສະແດງຜົນ: ເພີ່ມ seconds = ຢູ່ຂັ້ນນັ້ນດົນປານໃດ (ຊ່ວງປັດຈຸບັນ ນັບຮອດຕອນນີ້), current = ຊ່ວງປັດຈຸບັນ */
export const presentStages = (stages: any[] | undefined, now = Date.now()) =>
  (stages ?? []).map((s) => {
    const entered = new Date(s.entered_at).getTime();
    const left = s.left_at ? new Date(s.left_at).getTime() : now;
    return { ...s, seconds: Math.max(0, Math.round((left - entered) / 1000)), current: !s.left_at };
  });

/**
 * ຂັ້ນສະເລ່ຍ (ວິນາທີ) ຂອງຊ່ວງທີ່ອອກແລ້ວ ຕັ້ງແຕ່ since — ໃບໃນ quoteIds ເທົ່ານັ້ນ (ພາບລວມ).
 * by = ແຍກຕາມສະຖານະຫຼັກ ຫຼື ຂັ້ນຕອນຂອງໂປຣເຈັກ. ຄືນ { [status | stage_id]: { avg_seconds, count } }
 */
export const averageStageSeconds = async (quoteIds: number[], since: Date, by: "status" | "stage_id" = "status"): Promise<Record<string, { avg_seconds: number; count: number }>> => {
  if (!quoteIds.length) return {};
  const rows = await sequelize.query<{ k: number; avg_seconds: number; n: number }>(
    `SELECT ${by} AS k, AVG(TIMESTAMPDIFF(SECOND, entered_at, left_at)) AS avg_seconds, COUNT(*) AS n
       FROM tbl_crm_stage_log
      WHERE ${companySql()} AND quote_id IN (:ids) AND left_at IS NOT NULL AND left_at >= :since
      GROUP BY ${by}`,
    { type: QueryTypes.SELECT, replacements: { ids: quoteIds, since } },
  );
  return Object.fromEntries(rows.map((r) => [Number(r.k), { avg_seconds: Math.round(Number(r.avg_seconds) || 0), count: Number(r.n) || 0 }]));
};

// ── ໃບເກົ່າທີ່ສ້າງກ່ອນມີເສັ້ນທາງ ───────────────────────────────────────────────────────

type Event = { status: number; at: Date; userId: number | null; employeeId: number | null; note: string | null };

/**
 * ໃບທີ່ຍັງບໍ່ມີເສັ້ນທາງ → ສ້າງຈາກປະຫວັດການຕິດຕາມ (create / send / status) — ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany.
 * ການຍ້າຍທີ່ບໍ່ໄດ້ບັນທຶກໃນປະຫວັດ (ຮ່າງ → ກຳລັງຕິດຕາມ ເພາະນັດມື້) ເອົາມື້ສົ່ງ (sent_at); ທ້າຍສຸດຍັງບໍ່ກົງສະຖານະປັດຈຸບັນ
 * = ເພີ່ມຊ່ວງຂອງສະຖານະປັດຈຸບັນ (status_at). ເຮັດເທື່ອດຽວຕໍ່ໃບ (ມີແຖວແລ້ວ = ຂ້າມ)
 */
export const backfillStageLogs = async () => {
  const missing = await sequelize.query<{ _uuid: number }>(
    `SELECT q._uuid FROM tbl_crm_quote q
      WHERE ${companySql("q")}
        AND NOT EXISTS (SELECT 1 FROM tbl_crm_stage_log s WHERE s.quote_id = q._uuid)`,
    { type: QueryTypes.SELECT },
  );
  if (!missing.length) return 0;
  const ids = missing.map((m) => Number(m._uuid));
  const [quotes, activities] = await Promise.all([
    CrmQuote.findAll({ where: { _uuid: { [Op.in]: ids } }, attributes: ["_uuid", "status", "status_at", "sent_at", "createdAt", "updatedAt", "createdbyid"], raw: true }),
    CrmActivity.findAll({
      where: { quote_id: { [Op.in]: ids }, kind: { [Op.in]: ["create", "send", "status"] }, status: { [Op.not]: null } },
      attributes: ["quote_id", "kind", "status", "note", "happened_at", "user_id", "employee_id", "_uuid"],
      order: [["happened_at", "ASC"], ["_uuid", "ASC"]],
      raw: true,
    }),
  ]);
  const byQuote = new Map<number, any[]>();
  for (const a of activities as any[]) {
    const list = byQuote.get(Number(a.quote_id)) ?? [];
    list.push(a);
    byQuote.set(Number(a.quote_id), list);
  }

  const rows: any[] = [];
  for (const q of quotes as any[]) {
    const acts = byQuote.get(Number(q._uuid)) ?? [];
    const events: Event[] = acts.map((a) => ({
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
  await CrmStageLog.bulkCreate(rows);
  return quotes.length;
};
