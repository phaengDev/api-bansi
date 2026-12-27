"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.showDraft = exports.attachmentOf = exports.assertEnough = exports.move = exports.taxOf = exports.partnerOf = exports.subItemOf = exports.accountOf = exports.accountsOf = exports.load = exports.dmy = exports.money = exports.dateOf = exports.amountOf = exports.idOf = exports.textOf = exports.DraftError = void 0;
const crypto_1 = require("crypto");
const moment_1 = __importDefault(require("moment"));
const webAiHttp_1 = require("./webAiHttp");
class DraftError extends Error {
}
exports.DraftError = DraftError;
/** ຂໍ້ຄວາມສັ້ນ ຫຼື ບໍ່ມີ */
const textOf = (value, max) => {
    const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
    return text || undefined;
};
exports.textOf = textOf;
const idOf = (value, label) => {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0)
        throw new DraftError(`${label} is required (the _uuid from the matching read_data source)`);
    return id;
};
exports.idOf = idOf;
const amountOf = (value, label) => {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0)
        throw new DraftError(`${label} must be a number above 0`);
    return amount;
};
exports.amountOf = amountOf;
const dateOf = (value, today) => {
    if (value === undefined || value === null || value === "")
        return today;
    const date = (0, moment_1.default)(String(value), "YYYY-MM-DD", true);
    if (!date.isValid())
        throw new DraftError("date must be YYYY-MM-DD");
    const day = date.format("YYYY-MM-DD");
    if (day > today)
        throw new DraftError("date cannot be after today");
    return day;
};
exports.dateOf = dateOf;
const money = (amount, currency) => `${currency.symbol} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`.trim();
exports.money = money;
const dmy = (date) => (0, moment_1.default)(date, "YYYY-MM-DD").format("DD/MM/YYYY");
exports.dmy = dmy;
/** ຂໍ້ມູນອ້າງອີງທີ່ອ່ານແລ້ວໃນຄຳຕອບນີ້ — 30 ບັດໃຊ້ຮ່ວມກັນ ບໍ່ອ່ານຊ້ຳທຸກບັດ */
const loads = new WeakMap();
/** ອ່ານຜ່ານ API ດ້ວຍ token ຂອງຜູ້ໃຊ້ — ບໍ່ໄດ້ = ບອກ AI */
const load = (ctx, method, path, params = {}) => {
    let seen = loads.get(ctx);
    if (!seen)
        loads.set(ctx, (seen = new Map()));
    const key = `${method} ${path} ${JSON.stringify(params)}`;
    const known = seen.get(key);
    if (known)
        return known;
    const job = (0, webAiHttp_1.loopback)(ctx.req, method, path, params, [], ctx.signal).then((loaded) => {
        if (!loaded.ok)
            throw new DraftError(`could not check the data (${loaded.status}): ${loaded.message}`);
        return loaded.data;
    });
    // ອ່ານບໍ່ໄດ້ = ບັດຕໍ່ໄປລອງໃໝ່
    job.catch(() => seen.delete(key));
    seen.set(key, job);
    return job;
};
exports.load = load;
const accountsOf = async (ctx) => {
    const rows = (await (0, exports.load)(ctx, "POST", "/treasury-account/fetch"))?.data ?? [];
    return new Map(rows.map((row) => [Number(row._uuid), row]));
};
exports.accountsOf = accountsOf;
/** ບັນຊີເງິນສົດ / ທະນາຄານ ທີ່ໃຊ້ງານ */
const accountOf = (accounts, raw, label) => {
    const row = accounts.get((0, exports.idOf)(raw, label));
    if (!row)
        throw new DraftError(`${label}: no such cash or bank account in this company — read cash_bank_accounts and use its _uuid`);
    if (Number(row.status) !== 1)
        throw new DraftError(`${label}: the account "${row.acountName}" is closed`);
    const currency = row.treasury?.currency ?? {};
    const bank = row.banks?.abbr || row.banks?.name_la;
    const name = [row.acountName, row.acount_number].filter(Boolean).join(" · ");
    return {
        id: Number(row._uuid),
        label: bank ? `${name} (${bank})` : name,
        currency: { code: String(currency.name ?? ""), symbol: String(currency.genus || currency.name || "") },
        balance: Number(row.balance_treasury) || 0,
    };
};
exports.accountOf = accountOf;
/** ລາຍການຍ່ອຍຂອງ ລາຍຮັບ (1) / ລາຍຈ່າຍ (2) ທີ່ໃຊ້ງານ */
const subItemOf = async (ctx, kind, raw) => {
    const id = (0, exports.idOf)(raw, "sub_item_id");
    const categories = (await (0, exports.load)(ctx, "GET", `/finance-category/fetch/${kind}?limit=1000`))?.data ?? [];
    for (const category of categories) {
        const sub = (category.subs ?? []).find((row) => Number(row._uuid) === id);
        if (!sub)
            continue;
        if (Number(sub.status) !== 1 || Number(category.status) !== 1)
            throw new DraftError(`the sub-item "${sub.name}" or its category is turned off`);
        return { id, name: String(sub.name), category: String(category.type_name ?? "") };
    }
    const source = kind === 1 ? "income_categories" : "expense_categories";
    throw new DraftError(`sub_item_id: no such ${kind === 1 ? "income" : "expense"} sub-item — read ${source} and use a sub-item _uuid (from subs)`);
};
exports.subItemOf = subItemOf;
/** ລູກຄ້າ / ຜູ້ສະໜອງ (ບໍ່ສົ່ງ = ບໍ່ລະບຸ) */
const partnerOf = async (ctx, raw, types) => {
    if (raw === undefined || raw === null || raw === "" || Number(raw) === 0)
        return null;
    const id = (0, exports.idOf)(raw, "partner_id");
    const rows = (await (0, exports.load)(ctx, "GET", "/partner/fetch"))?.data ?? [];
    const row = rows.find((partner) => Number(partner._uuid) === id);
    if (!row)
        throw new DraftError("partner_id: no such customer or supplier — read partners and use its _uuid");
    if (Number(row.status) === 0)
        throw new DraftError(`the partner "${row.name}" is turned off`);
    if (!types.includes(Number(row.partner_type)))
        throw new DraftError(`"${row.name}" cannot be used here (wrong partner type)`);
    return { id, name: String(row.name) };
};
exports.partnerOf = partnerOf;
/** ອາກອນ (ບໍ່ສົ່ງ = ບໍ່ມີ) — ຄິດຄືກັບ journalHelpers.computeTax */
const taxOf = async (ctx, raw, amount) => {
    if (raw === undefined || raw === null || raw === "" || Number(raw) === 0)
        return { tax: 0, total: amount, label: null, id: null };
    const id = (0, exports.idOf)(raw, "tax_id");
    const rows = (await (0, exports.load)(ctx, "GET", "/tax/option"))?.data ?? [];
    const row = rows.find((tax) => Number(tax._uuid) === id);
    if (!row || Number(row.status) === 0)
        throw new DraftError("tax_id: no such active tax — read taxes and use its _uuid");
    const rate = Number(row.rate) || 0;
    const included = Number(row.calc_method) === 1;
    const tax = Math.round(included ? amount - amount / (1 + rate / 100) : (amount * rate) / 100);
    return {
        id,
        tax,
        total: included ? amount : amount + tax,
        label: `${row.name} ${rate}% (${included ? "ລວມໃນລາຄາແລ້ວ" : "ບວກເພີ່ມ"})`,
    };
};
exports.taxOf = taxOf;
/** ເງິນເຂົ້າ / ອອກ ຂອງບັດໃນຄຳຕອບນີ້ (ຕໍ່ບັນຊີ) — ຫຼາຍບັດຈາກບັນຊີດຽວ ລວມກັນຕ້ອງບໍ່ເກີນຍອດ */
const purses = new WeakMap();
const move = (ctx, account, change) => {
    let purse = purses.get(ctx);
    if (!purse)
        purses.set(ctx, (purse = new Map()));
    purse.set(account.id, (purse.get(account.id) ?? 0) + change);
};
exports.move = move;
const assertEnough = (ctx, account, amount) => {
    const before = purses.get(ctx)?.get(account.id) ?? 0;
    if (account.balance + before >= amount)
        return;
    const left = (0, exports.money)(account.balance + before, account.currency);
    throw new DraftError(`the account ${account.label} has only ${left}${before ? " left after the cards already prepared in this answer" : ""}, not enough to pay ${(0, exports.money)(amount, account.currency)}`);
};
exports.assertEnough = assertEnough;
/** ໄຟລ໌ທີ່ແນບໄປກັບລາຍການ (ໜ້າເວັບສົ່ງໄຟລ໌ເອງຕອນບັນທຶກ) — ແນບບໍ່ໄດ້ = ບອກ AI */
const attachmentOf = (ctx, raw) => {
    if (raw === undefined || raw === null || raw === "")
        return null;
    const file = ctx.files.get(String(raw));
    if (!file)
        throw new DraftError("attach_file_id: no such file in this conversation — use the id in its [File …] line, or leave it out");
    if (!file.attachable)
        throw new DraftError(`attach_file_id: "${file.name}" cannot be kept with the entry (only photos and PDFs up to 5MB) — leave attach_file_id out`);
    return { id: file.id, name: file.name };
};
exports.attachmentOf = attachmentOf;
/** ສົ່ງບັດໃຫ້ໜ້າເວັບ + ຂໍ້ຄວາມສຳລັບ AI */
const showDraft = (ctx, { file, ...draft }, summary) => {
    ctx.emit({ type: "action", action: { id: (0, crypto_1.randomUUID)(), ...draft, ...(file ? { file } : {}) } });
    return `Draft card shown to the user: ${summary}. It is NOT saved yet — the user checks the card and presses "ບັນທຶກ" (save) or "ຍົກເລີກ" (cancel) on it. Tell them briefly what you prepared and to check and press ບັນທຶກ; never say it is saved.`;
};
exports.showDraft = showDraft;
