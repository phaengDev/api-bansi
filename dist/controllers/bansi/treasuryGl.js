"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.dropTreasuryGl = exports.syncTreasuryGl = exports.TREASURY_MANAGED = void 0;
const chartAccount_1 = __importDefault(require("../../models/chartAccount"));
const glMapping_1 = __importDefault(require("../../models/glMapping"));
const journalLine_1 = __importDefault(require("../../models/journalLine"));
const typeAcount_1 = __importDefault(require("../../models/typeAcount"));
const treasuryCategory_1 = __importDefault(require("../../models/treasuryCategory"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const glCore_1 = require("./glCore");
const journalHelpers_1 = require("./journalHelpers");
/** ບັນຊີໃນຜັງທີ່ສ້າງຕາມເງິນຄັງ — ໃຊ້ຮູ້ວ່າອັນໃດລະບົບຈັດການຊື່ໃຫ້ (ບໍ່ແຕະບັນຊີທີ່ຜູ້ໃຊ້ສ້າງເອງ) */
exports.TREASURY_MANAGED = "ສ້າງຕາມໂຄງສ້າງເງິນຄັງ";
const MANAGED = exports.TREASURY_MANAGED;
const SOURCE = "TREASURY_RECLASS";
/**
 * ຜັງບັນຊີຕາມໂຄງສ້າງເງິນຄັງ — ລະຫັດໃນຜັງ = ລະຫັດເງິນຄັງທຸກຊັ້ນ:
 *   ໝວດ 102 → ປະເພດ 1022 → ສະກຸນເງິນ 10221 (USD) → ບັນຊີແທ້ 102211 (ລົງລາຍການໄດ້, ຜູກ TREASURY_ACCOUNT)
 * ໝວດຢູ່ໃຕ້ບັນຊີຫົວທີ່ລະຫັດເປັນຕົ້ນຂອງມັນ (101 → 10 ຂອງຜັງມາດຕະຖານ); ບໍ່ມີ = ໃຕ້ບັນຊີແມ່ຂອງ DEFAULT_CASH (ເຊັ່ນ 1100).
 * ສາມຊັ້ນເທິງເປັນບັນຊີຫົວ (ລົງລາຍການບໍ່ໄດ້) ແລະ ສ້າງຕອນມີບັນຊີແທ້ອັນທຳອິດຢູ່ລຸ່ມມັນ — ປະເພດ/ສະກຸນເງິນທີ່ຍັງບໍ່ໄດ້ໃຊ້ ບໍ່ຂຶ້ນໃນຜັງ.
 * ບັນຊີມາດຕະຖານທີ່ລົງລາຍການໄດ້ (1011, 1021 …) ກາຍເປັນບັນຊີຫົວຕອນນັ້ນ: ບົດບາດທີ່ຜູກຢູ່ (DEFAULT_CASH / DEFAULT_BANK) ຍ້າຍໄປ
 * ບັນຊີແທ້ອັນທຳອິດຂອງມັນ. ຖ້າມັນມີລາຍການແລ້ວ ປ່ຽນບໍ່ໄດ້ — ບັນຊີລູກໄປຢູ່ໃຕ້ບັນຊີຫົວທີ່ໃກ້ສຸດແທນ (ບັນຊີລົງລາຍການມີລູກ = ງົບທົດລອງນັບຊ້ຳ).
 * ບັນຊີທີ່ສ້າງເປັນບັນຊີຂອງລະບົບ (is_system) — ລະຫັດປ່ຽນບໍ່ໄດ້ ແລະ ລຶບຈາກໜ້າຜັງບັນຊີບໍ່ໄດ້; ຊື່ຕາມເງິນຄັງສະເໝີ.
 *
 * ສ້າງອັນທີ່ຍັງບໍ່ມີ, ອັບເດດຊື່/ສະກຸນເງິນຂອງອັນທີ່ລະບົບສ້າງ, ຜູກບັນຊີເງິນຄັງທີ່ຍັງບໍ່ໄດ້ຜູກ. ບັນຊີເງິນຄັງທີ່ຫາກໍ່ຜູກ ແຕ່ມີຍອດ
 * ຢູ່ບັນຊີອື່ນແລ້ວ (ເຊັ່ນ 1110 / 1120 ຕອນຍັງບໍ່ຜູກ) — ຍ້າຍຍອດນັ້ນມາບັນຊີໃໝ່ດ້ວຍໃບດຽວ ລົງວັນທີມື້ນີ້; ແຖວທັງສອງຝັ່ງມີ
 * treasury_account_id ເດີມ ຍອດຂອງບັນຊີເງິນຄັງໃນສະໝຸດຈຶ່ງບໍ່ປ່ຽນ. ບັນຊີທີ່ຜູ້ໃຊ້ຜູກເອງແລ້ວ ບໍ່ແຕະ.
 * ເອີ້ນໃນ transaction ຂອງການສ້າງ/ແກ້ ປະເພດ, ສະກຸນເງິນ, ບັນຊີເງິນຄັງ; ບໍລິສັດທີ່ຍັງບໍ່ເປີດບັນຊີຄູ່ = ບໍ່ເຮັດຫຍັງ
 */
const syncTreasuryGl = async (t, actorId) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return { created: 0, mapped: 0, reclassEntry: null };
    const [groups, categories, currencies, accounts, banks, currencyRows, chart, mappings, cashRole] = await Promise.all([
        typeAcount_1.default.findAll({ transaction: t, raw: true }),
        treasuryCategory_1.default.findAll({ transaction: t, raw: true }),
        typeTreasury_1.default.findAll({ transaction: t, raw: true }),
        treasuryAcount_1.default.findAll({ transaction: t, raw: true }),
        bankModel_1.default.findAll({ attributes: ["_uuid", "abbr"], raw: true, transaction: t }),
        currencyModel_1.default.findAll({ raw: true, transaction: t }),
        chartAccount_1.default.findAll({ transaction: t }),
        glMapping_1.default.findAll({ where: { source_type: "TREASURY_ACCOUNT" }, transaction: t, raw: true }),
        glMapping_1.default.findOne({ where: { source_type: "ROLE", source_key: "DEFAULT_CASH" }, transaction: t, raw: true }),
    ]);
    const byCode = new Map(chart.map((a) => [String(a.account_code), a]));
    const cashParent = cashRole ? chart.find((a) => Number(a._uuid) === Number(cashRole.account_id))?.parent_id ?? null : null;
    /** ບັນຊີແມ່ຂອງໝວດ (101/102…): ບັນຊີຫົວທີ່ລະຫັດຍາວສຸດ ທີ່ເປັນຕົ້ນຂອງລະຫັດໝວດ (10), ບໍ່ມີ = ບັນຊີແມ່ຂອງ DEFAULT_CASH */
    const rootParentOf = (code) => {
        for (let n = code.length - 1; n > 0; n--) {
            const head = byCode.get(code.slice(0, n));
            if (head && Number(head.is_postable) === 0 && Number(head.account_group) === 1)
                return head._uuid;
        }
        return cashParent;
    };
    // ---- ໂຄງສ້າງທີ່ຕ້ອງມີ (ລຽງຈາກຊັ້ນເທິງລົງລຸ່ມ ໃຫ້ບັນຊີແມ່ມີກ່ອນ) ----
    const nodes = [];
    const usedGroups = new Set();
    for (const c of categories)
        usedGroups.add(Number(c.typeId));
    for (const g of groups) {
        if (!usedGroups.has(Number(g._uuid)))
            continue;
        nodes.push({ code: String(g.type_code), name: g.type_name, parentCode: null, postable: false, currencyId: null });
    }
    for (const c of categories) {
        const g = groups.find((x) => Number(x._uuid) === Number(c.typeId));
        if (g)
            nodes.push({ code: String(c.category_code), name: c.category_name, parentCode: String(g.type_code), postable: false, currencyId: null });
    }
    for (const leaf of currencies) {
        const c = categories.find((x) => Number(x._uuid) === Number(leaf.categoryId));
        if (c && leaf.treasury_code)
            nodes.push({ code: String(leaf.treasury_code), name: leaf.treasury_name, parentCode: String(c.category_code), postable: false, currencyId: Number(leaf.currencyId) || null });
    }
    const mappedIds = new Set(mappings.map((m) => Number(m.source_key)));
    const fresh = [];
    /** ລະຫັດຂອງທຸກຊັ້ນທີ່ມີບັນຊີແທ້ຢູ່ລຸ່ມ */
    const inUse = new Set();
    for (const a of accounts) {
        const leaf = currencies.find((x) => Number(x._uuid) === Number(a.type_treasuryid));
        if (!leaf?.categoryId || !a.account_code)
            continue;
        const bank = banks.find((b) => Number(b._uuid) === Number(a.bankId));
        const name = [bank?.abbr, a.acountName, a.acount_number].filter(Boolean).join(" · ");
        nodes.push({ code: String(a.account_code), name, parentCode: String(leaf.treasury_code), postable: true, currencyId: Number(leaf.currencyId) || null });
        if (!mappedIds.has(Number(a._uuid)))
            fresh.push(a);
        const c = categories.find((x) => Number(x._uuid) === Number(leaf.categoryId));
        const g = groups.find((x) => Number(x._uuid) === Number(c?.typeId));
        for (const code of [leaf.treasury_code, c?.category_code, g?.type_code])
            if (code)
                inUse.add(String(code));
    }
    /** ບັນຊີແມ່ໃນຜັງ — ຕ້ອງເປັນບັນຊີຫົວ: ບັນຊີລົງລາຍການທີ່ຍັງບໍ່ມີລາຍການ ປ່ຽນເປັນບັນຊີຫົວ, ມີລາຍການແລ້ວ = ໃຊ້ບັນຊີຫົວທີ່ໃກ້ສຸດແທນ */
    const newHeaders = [];
    const parentIdOf = async (code) => {
        const parent = byCode.get(code);
        if (!parent)
            return rootParentOf(code);
        if (Number(parent.is_postable) === 0)
            return parent._uuid;
        if (await journalLine_1.default.count({ where: { account_id: parent._uuid }, transaction: t }))
            return rootParentOf(code);
        await parent.update({ is_postable: 0, updatedAt: new Date() }, { transaction: t });
        newHeaders.push(parent);
        return parent._uuid;
    };
    let created = 0;
    for (const node of nodes) {
        const existing = byCode.get(node.code);
        if (!existing) {
            if (!node.postable && !inUse.has(node.code))
                continue;
            const parentId = node.parentCode ? await parentIdOf(node.parentCode) : rootParentOf(node.code);
            const row = await chartAccount_1.default.create({
                account_code: node.code, name_la: node.name, parent_id: parentId, account_group: 1, account_type: "CASH", normal_side: glCore_1.DEBIT,
                is_postable: node.postable ? 1 : 0, currency_id: node.currencyId, is_system: 1, description: MANAGED, status: 1,
            }, { transaction: t });
            byCode.set(node.code, row);
            created++;
        }
        else if (existing.description === MANAGED
            && (existing.name_la !== node.name || Number(existing.currency_id ?? 0) !== Number(node.currencyId ?? 0) || Number(existing.is_system) !== 1)) {
            await existing.update({ name_la: node.name, currency_id: node.currencyId, is_system: 1, updatedAt: new Date() }, { transaction: t });
        }
    }
    // ---- ບັນຊີທີ່ຫາກໍ່ກາຍເປັນບັນຊີຫົວ ລົງລາຍການບໍ່ໄດ້ແລ້ວ: ການຜູກຂອງມັນ → ບັນຊີແທ້ອັນທຳອິດຢູ່ລຸ່ມ ----
    const realCodes = nodes.filter((n) => n.postable).map((n) => n.code).sort();
    for (const header of newHeaders) {
        const target = byCode.get(realCodes.find((code) => code.startsWith(String(header.account_code))) ?? "");
        if (target)
            await glMapping_1.default.update({ account_id: target._uuid, updatedAt: new Date() }, { where: { account_id: header._uuid }, transaction: t });
    }
    // ---- ຜູກບັນຊີເງິນຄັງທີ່ຍັງບໍ່ໄດ້ຜູກ + ຍ້າຍຍອດເກົ່າ ----
    const reclass = [];
    for (const a of fresh) {
        const target = byCode.get(String(a.account_code));
        if (!target || Number(target.is_postable) !== 1)
            continue;
        await glMapping_1.default.create({ source_type: "TREASURY_ACCOUNT", source_key: String(a._uuid), account_id: target._uuid }, { transaction: t });
        const lines = await journalLine_1.default.findAll({ where: { treasury_account_id: a._uuid }, attributes: ["account_id", "debit", "credit", "amount_currency", "currency_id"], raw: true, transaction: t });
        const byOld = new Map();
        for (const l of lines) {
            if (Number(l.account_id) === Number(target._uuid))
                continue;
            const row = byOld.get(Number(l.account_id)) ?? { lak: 0, amount: 0, currencyId: Number(l.currency_id) || null };
            row.lak += Number(l.debit) - Number(l.credit);
            row.amount += Number(l.amount_currency);
            byOld.set(Number(l.account_id), row);
        }
        const code = (id) => currencyRows.find((c) => Number(c._id) === Number(id))?.name ?? "";
        for (const [oldId, b] of byOld) {
            const lak = (0, glCore_1.round2)(b.lak);
            const amount = (0, glCore_1.round2)(b.amount);
            if (!lak && !amount)
                continue;
            const common = { currencyId: b.currencyId, treasuryAccountId: Number(a._uuid), description: `${a.account_code} ${a.acountName} ${code(b.currencyId)}`.trim() };
            if (amount) {
                const rate = Math.abs(lak / amount) || 1;
                reclass.push({ ...common, accountId: Number(target._uuid), side: glCore_1.DEBIT, amount, rate });
                reclass.push({ ...common, accountId: oldId, side: glCore_1.CREDIT, amount, rate });
            }
            else {
                reclass.push({ ...common, accountId: Number(target._uuid), side: glCore_1.DEBIT, amount: lak, lakOnly: true });
                reclass.push({ ...common, accountId: oldId, side: glCore_1.CREDIT, amount: lak, lakOnly: true });
            }
        }
    }
    let reclassEntry = null;
    if (reclass.length) {
        const entry = await (0, glCore_1.postEntry)({
            date: (0, journalHelpers_1.todayLao)(), sourceType: SOURCE, reference: "RECLASS-TREASURY",
            description: "ຍ້າຍຍອດເງິນສົດ ແລະ ເງິນຝາກ ໄປບັນຊີລະອຽດຕາມໂຄງສ້າງເງິນຄັງ", lines: reclass, actorId,
        }, t);
        reclassEntry = entry.entry_number;
    }
    return { created, mapped: fresh.length, reclassEntry };
};
exports.syncTreasuryGl = syncTreasuryGl;
/**
 * ລຶບປະເພດ / ສະກຸນເງິນ ແລ້ວ → ລຶບບັນຊີຫົວທີ່ລະບົບສ້າງໃຫ້ມັນໃນຜັງບັນຊີ ຖ້າບໍ່ມີລາຍການ ແລະ ບໍ່ມີບັນຊີລູກ
 * (ມີແລ້ວ = ເກັບໄວ້ເປັນປະຫວັດ). ໝວດ (101/102) ທີ່ບໍ່ມີປະເພດເຫຼືອ ກໍ່ລຶບຄືກັນ
 */
const dropTreasuryGl = async (codes, t) => {
    if (!(await (0, glCore_1.glReady)(t)))
        return;
    for (const code of codes) {
        const row = await chartAccount_1.default.findOne({ where: { account_code: code, description: MANAGED }, transaction: t });
        if (!row)
            continue;
        if (await chartAccount_1.default.count({ where: { parent_id: row._uuid }, transaction: t }))
            continue;
        if (await journalLine_1.default.count({ where: { account_id: row._uuid }, transaction: t }))
            continue;
        await glMapping_1.default.destroy({ where: { account_id: row._uuid }, transaction: t });
        await row.destroy({ transaction: t });
    }
};
exports.dropTreasuryGl = dropTreasuryGl;
