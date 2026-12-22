import { Transaction } from "sequelize";
import ChartAccount from "../../models/chartAccount";
import { LAO_STANDARD_CHART } from "./laoStandardChart";
import { TREASURY_MANAGED } from "./treasuryGl";

/**
 * ນຳເຂົ້າຜັງບັນຊີມາດຕະຖານລາວ (laoStandardChart.ts) ໃສ່ຜັງຂອງບໍລິສັດ — ເພີ່ມສະເພາະອັນທີ່ຍັງບໍ່ມີ, ບໍ່ລຶບ ບໍ່ປ່ຽນຊື່/ກຸ່ມ/ຍອດ:
 * - ລະຫັດມາດຕະຖານທີ່ຍັງບໍ່ມີ → ສ້າງໃຕ້ບັນຊີແມ່ມາດຕະຖານ (ບໍ່ມີລູກ = ລົງລາຍການໄດ້)
 * - ລະຫັດມາດຕະຖານທີ່ມີແລ້ວ (ກຸ່ມດຽວກັນ) ແຕ່ຢູ່ໃຕ້ບັນຊີແມ່ອື່ນ (ເຊັ່ນ 11 ໃຕ້ 1000 ຂອງຜັງເກົ່າ) → ຍ້າຍໄປໃຕ້ບັນຊີແມ່ມາດຕະຖານ
 * - ບັນຊີເງິນຄັງທີ່ລະບົບສ້າງ (101/102/103…) ທີ່ຢູ່ໃຕ້ບັນຊີແມ່ຂອງຜັງເກົ່າ → ຍ້າຍໄປໃຕ້ລະຫັດມາດຕະຖານທີ່ຍາວສຸດ (10)
 * - ລະຫັດມາດຕະຖານທີ່ບໍລິສັດໃຊ້ໄປແລ້ວກັບບັນຊີຕ່າງກຸ່ມ → ຂໍ້ຂັດກັນ: ບໍ່ແຕະ ແລະ ບໍ່ສ້າງລູກຂອງມັນ
 * ບັນຊີອື່ນ (ຜັງເກົ່າ, ບັນຊີລູກທີ່ສ້າງເອງ) ຢູ່ຄືເດີມ. ແລ່ນຊ້ຳໄດ້ — ເທື່ອທີສອງບໍ່ມີຫຍັງໃຫ້ເຮັດ
 */

const ROWS = [...LAO_STANDARD_CHART].sort((a, b) => a[0].length - b[0].length || a[0].localeCompare(b[0]));
const CODES = new Set(ROWS.map((r) => r[0]));
/** ບັນຊີມາດຕະຖານທີ່ມີບັນຊີລູກ = ບັນຊີຫົວ */
const HEADERS = new Set(ROWS.map((r) => r[0].slice(0, -1)).filter(Boolean));

/** ບັນຊີແມ່ມາດຕະຖານ = ລະຫັດມາດຕະຖານທີ່ຍາວສຸດທີ່ເປັນຕົ້ນຂອງລະຫັດນີ້ */
const standardParentOf = (code: string) => {
  for (let n = code.length - 1; n > 0; n--) if (CODES.has(code.slice(0, n))) return code.slice(0, n);
  return null;
};

type Conflict = { code: string; name: string; reason: "group" | "parent" | "parentPostable" };

export type StandardPlan = {
  /** ລະຫັດມາດຕະຖານທີ່ມີຢູ່ແລ້ວ */
  existing: number;
  /** ບັນຊີທີ່ບໍ່ຢູ່ໃນຜັງມາດຕະຖານ (ຜັງເກົ່າ / ສ້າງເອງ) — ຢູ່ຄືເດີມ */
  outside: number;
  create: { code: string; name: string; en: string; group: number; type: string; side: number; postable: number; parentCode: string | null }[];
  reparent: { id: number; code: string; name: string; from: string | null; to: string }[];
  conflicts: Conflict[];
};

export const planStandardChart = async (t?: Transaction): Promise<StandardPlan> => {
  const accounts = (await ChartAccount.findAll({ transaction: t, raw: true })) as any[];
  const byCode = new Map<string, any>(accounts.map((a) => [String(a.account_code), a]));
  const codeOfId = new Map<number, string>(accounts.map((a) => [Number(a._uuid), String(a.account_code)]));
  const plan: StandardPlan = { existing: 0, outside: 0, create: [], reparent: [], conflicts: [] };
  const blocked = new Set<string>();
  /** ບັນຊີແມ່ທີ່ຈະຢູ່ (ມີແລ້ວ ຫຼື ຈະສ້າງ) — false = ລົງລາຍການໄດ້ (ເອົາລູກໃສ່ບໍ່ໄດ້) */
  const headerOk = (code: string) => {
    const a = byCode.get(code);
    return a ? Number(a.is_postable) === 0 : plan.create.some((c) => c.code === code && c.postable === 0);
  };

  for (const [code, la, en, group, type, side] of ROWS) {
    const parentCode = standardParentOf(code);
    const own = byCode.get(code);
    if (own) {
      if (Number(own.account_group) !== group) {
        plan.conflicts.push({ code, name: own.name_la, reason: "group" });
        blocked.add(code);
        continue;
      }
      plan.existing++;
      const from = own.parent_id ? codeOfId.get(Number(own.parent_id)) ?? null : null;
      if (!parentCode || blocked.has(parentCode) || from === parentCode) continue;
      if (!headerOk(parentCode)) {
        plan.conflicts.push({ code, name: own.name_la, reason: "parentPostable" });
        continue;
      }
      plan.reparent.push({ id: Number(own._uuid), code, name: own.name_la, from, to: parentCode });
      continue;
    }
    if (parentCode && (blocked.has(parentCode) || !headerOk(parentCode))) {
      plan.conflicts.push({ code, name: la, reason: blocked.has(parentCode) ? "parent" : "parentPostable" });
      blocked.add(code);
      continue;
    }
    plan.create.push({ code, name: la, en, group, type, side, postable: HEADERS.has(code) ? 0 : 1, parentCode });
  }

  for (const a of accounts) {
    const code = String(a.account_code);
    if (CODES.has(code)) continue;
    plan.outside++;
    // ບັນຊີເງິນຄັງທີ່ລະບົບສ້າງ (ລະຫັດຕາມໂຄງສ້າງເງິນຄັງ) ທີ່ຍັງຢູ່ໃຕ້ບັນຊີແມ່ຂອງຜັງເກົ່າ
    if (a.description !== TREASURY_MANAGED) continue;
    const from = a.parent_id ? codeOfId.get(Number(a.parent_id)) ?? null : null;
    const fromRow = from ? byCode.get(from) : null;
    if (from && (CODES.has(from) || fromRow?.description === TREASURY_MANAGED)) continue;
    const parentCode = standardParentOf(code);
    if (!parentCode || blocked.has(parentCode) || !headerOk(parentCode)) continue;
    const target = byCode.get(parentCode) ?? plan.create.find((c) => c.code === parentCode);
    const targetGroup = Number(target?.account_group ?? target?.group);
    if (targetGroup !== Number(a.account_group)) continue;
    plan.reparent.push({ id: Number(a._uuid), code, name: a.name_la, from, to: parentCode });
  }
  return plan;
};

/** ນຳເຂົ້າຕາມ plan (ເອີ້ນໃນ transaction) — ຄືນ plan ທີ່ເຮັດແລ້ວ */
export const applyStandardChart = async (t: Transaction): Promise<StandardPlan> => {
  const plan = await planStandardChart(t);
  const accounts = (await ChartAccount.findAll({ attributes: ["_uuid", "account_code"], transaction: t, raw: true })) as any[];
  const idOf = new Map<string, number>(accounts.map((a) => [String(a.account_code), Number(a._uuid)]));
  // plan.create ລຽງຈາກລະຫັດສັ້ນ → ຍາວ: ບັນຊີແມ່ຖືກສ້າງກ່ອນລູກສະເໝີ
  for (const c of plan.create) {
    const row: any = await ChartAccount.create({
      account_code: c.code, name_la: c.name, name_en: c.en || null, name_cn: null,
      parent_id: c.parentCode ? idOf.get(c.parentCode) ?? null : null,
      account_group: c.group, account_type: c.type, normal_side: c.side, is_postable: c.postable, is_system: 0, status: 1,
    } as any, { transaction: t });
    idOf.set(c.code, Number(row._uuid));
  }
  for (const r of plan.reparent) {
    const parentId = idOf.get(r.to);
    if (!parentId) continue;
    await ChartAccount.update({ parent_id: parentId, updatedAt: new Date() } as any, { where: { _uuid: r.id }, transaction: t });
  }
  return plan;
};
