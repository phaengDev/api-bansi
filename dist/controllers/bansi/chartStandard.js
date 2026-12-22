"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyStandardChart = exports.planStandardChart = void 0;
const chartAccount_1 = __importDefault(require("../../models/chartAccount"));
const laoStandardChart_1 = require("./laoStandardChart");
const treasuryGl_1 = require("./treasuryGl");
/**
 * ນຳເຂົ້າຜັງບັນຊີມາດຕະຖານລາວ (laoStandardChart.ts) ໃສ່ຜັງຂອງບໍລິສັດ — ເພີ່ມສະເພາະອັນທີ່ຍັງບໍ່ມີ, ບໍ່ລຶບ ບໍ່ປ່ຽນຊື່/ກຸ່ມ/ຍອດ:
 * - ລະຫັດມາດຕະຖານທີ່ຍັງບໍ່ມີ → ສ້າງໃຕ້ບັນຊີແມ່ມາດຕະຖານ (ບໍ່ມີລູກ = ລົງລາຍການໄດ້)
 * - ລະຫັດມາດຕະຖານທີ່ມີແລ້ວ (ກຸ່ມດຽວກັນ) ແຕ່ຢູ່ໃຕ້ບັນຊີແມ່ອື່ນ (ເຊັ່ນ 11 ໃຕ້ 1000 ຂອງຜັງເກົ່າ) → ຍ້າຍໄປໃຕ້ບັນຊີແມ່ມາດຕະຖານ
 * - ບັນຊີເງິນຄັງທີ່ລະບົບສ້າງ (101/102/103…) ທີ່ຢູ່ໃຕ້ບັນຊີແມ່ຂອງຜັງເກົ່າ → ຍ້າຍໄປໃຕ້ລະຫັດມາດຕະຖານທີ່ຍາວສຸດ (10)
 * - ລະຫັດມາດຕະຖານທີ່ບໍລິສັດໃຊ້ໄປແລ້ວກັບບັນຊີຕ່າງກຸ່ມ → ຂໍ້ຂັດກັນ: ບໍ່ແຕະ ແລະ ບໍ່ສ້າງລູກຂອງມັນ
 * ບັນຊີອື່ນ (ຜັງເກົ່າ, ບັນຊີລູກທີ່ສ້າງເອງ) ຢູ່ຄືເດີມ. ແລ່ນຊ້ຳໄດ້ — ເທື່ອທີສອງບໍ່ມີຫຍັງໃຫ້ເຮັດ
 */
const ROWS = [...laoStandardChart_1.LAO_STANDARD_CHART].sort((a, b) => a[0].length - b[0].length || a[0].localeCompare(b[0]));
const CODES = new Set(ROWS.map((r) => r[0]));
/** ບັນຊີມາດຕະຖານທີ່ມີບັນຊີລູກ = ບັນຊີຫົວ */
const HEADERS = new Set(ROWS.map((r) => r[0].slice(0, -1)).filter(Boolean));
/** ບັນຊີແມ່ມາດຕະຖານ = ລະຫັດມາດຕະຖານທີ່ຍາວສຸດທີ່ເປັນຕົ້ນຂອງລະຫັດນີ້ */
const standardParentOf = (code) => {
    for (let n = code.length - 1; n > 0; n--)
        if (CODES.has(code.slice(0, n)))
            return code.slice(0, n);
    return null;
};
const planStandardChart = async (t) => {
    const accounts = (await chartAccount_1.default.findAll({ transaction: t, raw: true }));
    const byCode = new Map(accounts.map((a) => [String(a.account_code), a]));
    const codeOfId = new Map(accounts.map((a) => [Number(a._uuid), String(a.account_code)]));
    const plan = { existing: 0, outside: 0, create: [], reparent: [], conflicts: [] };
    const blocked = new Set();
    /** ບັນຊີແມ່ທີ່ຈະຢູ່ (ມີແລ້ວ ຫຼື ຈະສ້າງ) — false = ລົງລາຍການໄດ້ (ເອົາລູກໃສ່ບໍ່ໄດ້) */
    const headerOk = (code) => {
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
            if (!parentCode || blocked.has(parentCode) || from === parentCode)
                continue;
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
        if (CODES.has(code))
            continue;
        plan.outside++;
        // ບັນຊີເງິນຄັງທີ່ລະບົບສ້າງ (ລະຫັດຕາມໂຄງສ້າງເງິນຄັງ) ທີ່ຍັງຢູ່ໃຕ້ບັນຊີແມ່ຂອງຜັງເກົ່າ
        if (a.description !== treasuryGl_1.TREASURY_MANAGED)
            continue;
        const from = a.parent_id ? codeOfId.get(Number(a.parent_id)) ?? null : null;
        const fromRow = from ? byCode.get(from) : null;
        if (from && (CODES.has(from) || fromRow?.description === treasuryGl_1.TREASURY_MANAGED))
            continue;
        const parentCode = standardParentOf(code);
        if (!parentCode || blocked.has(parentCode) || !headerOk(parentCode))
            continue;
        const target = byCode.get(parentCode) ?? plan.create.find((c) => c.code === parentCode);
        const targetGroup = Number(target?.account_group ?? target?.group);
        if (targetGroup !== Number(a.account_group))
            continue;
        plan.reparent.push({ id: Number(a._uuid), code, name: a.name_la, from, to: parentCode });
    }
    return plan;
};
exports.planStandardChart = planStandardChart;
/** ນຳເຂົ້າຕາມ plan (ເອີ້ນໃນ transaction) — ຄືນ plan ທີ່ເຮັດແລ້ວ */
const applyStandardChart = async (t) => {
    const plan = await (0, exports.planStandardChart)(t);
    const accounts = (await chartAccount_1.default.findAll({ attributes: ["_uuid", "account_code"], transaction: t, raw: true }));
    const idOf = new Map(accounts.map((a) => [String(a.account_code), Number(a._uuid)]));
    // plan.create ລຽງຈາກລະຫັດສັ້ນ → ຍາວ: ບັນຊີແມ່ຖືກສ້າງກ່ອນລູກສະເໝີ
    for (const c of plan.create) {
        const row = await chartAccount_1.default.create({
            account_code: c.code, name_la: c.name, name_en: c.en || null, name_cn: null,
            parent_id: c.parentCode ? idOf.get(c.parentCode) ?? null : null,
            account_group: c.group, account_type: c.type, normal_side: c.side, is_postable: c.postable, is_system: 0, status: 1,
        }, { transaction: t });
        idOf.set(c.code, Number(row._uuid));
    }
    for (const r of plan.reparent) {
        const parentId = idOf.get(r.to);
        if (!parentId)
            continue;
        await chartAccount_1.default.update({ parent_id: parentId, updatedAt: new Date() }, { where: { _uuid: r.id }, transaction: t });
    }
    return plan;
};
exports.applyStandardChart = applyStandardChart;
