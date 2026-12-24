"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveExtraEntries = exports.overlayExtra = exports.parseExtraEntries = exports.extraPayByEmployee = exports.loadExtraItems = void 0;
const sequelize_1 = require("sequelize");
const extraPay_1 = require("../../models/extraPay");
const allowance_1 = require("../../models/allowance");
const payCurrency_1 = require("./payCurrency");
/**
 * ລາຍໄດ້ເພີ່ມ — ສ່ວນທີ່ໃບເງິນເດືອນ ແລະ ໜ້າປ້ອນຍອດ ໃຊ້ຮ່ວມກັນ (ແຍກຈາກ extraPayController ເພື່ອບໍ່ໃຫ້ import ວົນກັບ payrollController).
 * ແຕ່ລະລາຍການ (ລາຄາ × ຈຳນວນ) ເປັນ 1 ແຖວໃນ allowance_items ຂອງໃບ (extra_id) — ອາກອນ, ປກສ, ຍອດລວມ, ລົງບັນຊີ ແລະ ສະລິບ ຕາມທາງດຽວກັບເງິນອຸດໜູນ
 */
const MAX_AMOUNT = 1e12;
const MAX_QTY = 1e6;
/** ທຸກລາຍການຂອງບໍລິສັດ ຕາມລຳດັບ, ຫົວຂໍ້ດຽວກັນຢູ່ຕິດກັນ (ລວມທີ່ປິດ — ຍອດເກົ່າຍັງຕ້ອງມີຊື່) */
const loadExtraItems = async (t) => {
    const rows = await extraPay_1.ExtraPayItem.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]], transaction: t });
    const groups = [...new Set(rows.map((row) => row.grp ?? ""))];
    return groups.flatMap((grp) => rows.filter((row) => (row.grp ?? "") === grp));
};
exports.loadExtraItems = loadExtraItems;
const payItemOf = (item, { price, qty, amount }) => ({
    type_id: 0, extra_id: Number(item._uuid), name: item.name, ...(item.grp ? { grp: item.grp } : {}), basis: allowance_1.ALLOWANCE_MONTHLY, price, qty, amount, days: 0,
    taxable: Number(item.taxable), in_sso: Number(item.in_sso),
});
/** ຍອດຂອງຄົນເຫຼົ່ານີ້ໃນໃບເງິນເດືອນເດືອນ period ສະກຸນ currencyId (null = ກີບ): ພະນັກງານ → ລາຍການ ຕາມລຳດັບຂອງບໍລິສັດ */
const extraPayByEmployee = async (ids, period, currencyId, t) => {
    const result = new Map();
    if (!ids.length)
        return result;
    const rows = await extraPay_1.ExtraPay.findAll({
        where: { employee_id: { [sequelize_1.Op.in]: ids }, period, currency_id: currencyId ?? null, amount: { [sequelize_1.Op.gt]: 0 } }, transaction: t,
    });
    if (!rows.length)
        return result;
    const items = await (0, exports.loadExtraItems)(t);
    const order = new Map(items.map((item, index) => [Number(item._uuid), index]));
    for (const row of [...rows].sort((a, b) => (order.get(Number(a.item_id)) ?? 0) - (order.get(Number(b.item_id)) ?? 0))) {
        const index = order.get(Number(row.item_id));
        if (index === undefined)
            continue;
        const id = Number(row.employee_id);
        if (!result.has(id))
            result.set(id, []);
        result.get(id).push(payItemOf(items[index], { price: Number(row.price) || 0, qty: Number(row.qty) || 0, amount: Number(row.amount) || 0 }));
    }
    return result;
};
exports.extraPayByEmployee = extraPayByEmployee;
const numberOf = (value) => (value === null || value === undefined || value === "" ? 0 : Number(value));
/**
 * ກວດທີ່ສົ່ງມາ [{ item_id, price, qty }] ຂອງ 1 ຄົນ → ຍອດ = ລາຄາ × ຈຳນວນ (qty 0 / ວ່າງ = ເອົາອອກ). current = ລາຍການທີ່ຄົນນີ້ມີຍອດຢູ່ແລ້ວ — ລາຍການທີ່ປິດ ແກ້ / ເອົາອອກຍອດເກົ່າໄດ້
 * ແຕ່ເພີ່ມໃໝ່ບໍ່ໄດ້. decimals = ທົດສະນິຍົມຂອງສະກຸນເງິນເດືອນ (ກີບ 0)
 */
const parseExtraEntries = (raw, items, current, decimals) => {
    if (!Array.isArray(raw))
        return { error: "ລາຍໄດ້ເພີ່ມບໍ່ຖືກຕ້ອງ" };
    const byId = new Map(items.map((item) => [Number(item._uuid), item]));
    const entries = new Map();
    for (const x of raw) {
        const item = byId.get(Number(x?.item_id));
        if (!item)
            return { error: "ບໍ່ພົບລາຍການລາຍໄດ້ເພີ່ມ" };
        const id = Number(item._uuid);
        if (entries.has(id))
            return { error: `ມີ "${item.name}" ຊ້ຳກັນ` };
        const qty = (0, payCurrency_1.roundMoney)(numberOf(x?.qty), 2);
        if (!Number.isFinite(numberOf(x?.qty)) || qty < 0 || qty >= MAX_QTY)
            return { error: `ຈຳນວນບໍ່ຖືກຕ້ອງ: ${item.name}` };
        if (!qty) {
            entries.set(id, { item_id: id, price: 0, qty: 0, amount: 0 });
            continue;
        }
        const price = (0, payCurrency_1.roundMoney)(numberOf(x?.price), decimals);
        const amount = (0, payCurrency_1.roundMoney)(price * qty, decimals);
        if (!Number.isFinite(numberOf(x?.price)) || price <= 0 || amount <= 0 || amount >= MAX_AMOUNT)
            return { error: `ລາຄາບໍ່ຖືກຕ້ອງ: ${item.name}` };
        if (Number(item.status) !== 1 && !current.has(id))
            return { error: `"${item.name}" ປິດແລ້ວ — ເປີດລາຍການກ່ອນຈຶ່ງປ້ອນໄດ້` };
        entries.set(id, { item_id: id, price, qty, amount });
    }
    return [...entries.values()];
};
exports.parseExtraEntries = parseExtraEntries;
/** ຍອດປັດຈຸບັນ + ຍອດທີ່ກຳລັງແກ້ (ຍັງບໍ່ບັນທຶກ) — ຟອມແກ້ລາຍຄົນເບິ່ງຜົນກ່ອນ. ລາຍການທີ່ບໍ່ໄດ້ສົ່ງມາ = ຄືເກົ່າ */
const overlayExtra = (current, entries, items) => {
    const now = new Map(current.map((item) => [Number(item.extra_id), item]));
    const asked = new Map(entries.map((entry) => [entry.item_id, entry]));
    return items.flatMap((item) => {
        const id = Number(item._uuid);
        const entry = asked.get(id);
        if (!entry)
            return now.has(id) ? [now.get(id)] : [];
        return entry.amount > 0 ? [payItemOf(item, entry)] : [];
    });
};
exports.overlayExtra = overlayExtra;
/**
 * ບັນທຶກຍອດຂອງ 1 ຄົນໃນເດືອນ (ຢູ່ໃນ transaction ຂອງຜູ້ເອີ້ນ — ກວດໃບທີ່ລັອກແລ້ວ ກ່ອນເອີ້ນ): ມີແລ້ວ = ແກ້, 0 = ລຶບ.
 * ຍອດເປັນສະກຸນເງິນເດືອນປັດຈຸບັນຂອງຄົນ (ແຖວສະກຸນເກົ່າ ຖືກແທນ). ຄືນຈຳນວນແຖວທີ່ປ່ຽນແທ້
 */
const saveExtraEntries = async (period, employeeId, currencyId, entries, actor, t) => {
    if (!entries.length)
        return 0;
    const rows = await extraPay_1.ExtraPay.findAll({
        where: { period, employee_id: employeeId, item_id: { [sequelize_1.Op.in]: entries.map((entry) => entry.item_id) } }, transaction: t, lock: t.LOCK.UPDATE,
    });
    const byItem = new Map(rows.map((row) => [Number(row.item_id), row]));
    let changed = 0;
    for (const { item_id, price, qty, amount } of entries) {
        const row = byItem.get(item_id);
        if (!row) {
            if (!amount)
                continue;
            await extraPay_1.ExtraPay.create({ period, employee_id: employeeId, item_id, price, qty, amount, currency_id: currencyId, createdbyid: actor, updatedbyid: actor }, { transaction: t });
        }
        else if (!amount) {
            await row.destroy({ transaction: t });
        }
        else {
            if (Number(row.price) === price && Number(row.qty) === qty && Number(row.amount) === amount && (row.currency_id ?? null) === currencyId)
                continue;
            await row.update({ price, qty, amount, currency_id: currencyId, updatedbyid: actor, updatedAt: new Date() }, { transaction: t });
        }
        changed++;
    }
    return changed;
};
exports.saveExtraEntries = saveExtraEntries;
