"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.actionTools = void 0;
const json_schema_1 = require("@anthropic-ai/sdk/helpers/beta/json-schema");
const crypto_1 = require("crypto");
const moment_1 = __importDefault(require("moment"));
const webAiHttp_1 = require("./webAiHttp");
const webAiWindows_1 = require("./webAiWindows");
/** ບັດຕໍ່ຄຳຕອບ / ການເປີດໜ້າຕ່າງຕໍ່ຄຳຕອບ */
const MAX_DRAFTS = 5;
const MAX_OPENS = 3;
const MAX_ITEMS = 20;
const JOURNAL = "/account/journal";
const CASH_BANK = "/account/cash-bank";
class DraftError extends Error {
}
/** ຂໍ້ຄວາມສັ້ນ ຫຼື ບໍ່ມີ */
const textOf = (value, max) => {
    const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
    return text || undefined;
};
const idOf = (value, label) => {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0)
        throw new DraftError(`${label} is required (the _uuid from the matching read_data source)`);
    return id;
};
const amountOf = (value, label) => {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0)
        throw new DraftError(`${label} must be a number above 0`);
    return amount;
};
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
const money = (amount, currency) => `${currency.symbol} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`.trim();
const dmy = (date) => (0, moment_1.default)(date, "YYYY-MM-DD").format("DD/MM/YYYY");
/** ອ່ານຜ່ານ API ດ້ວຍ token ຂອງຜູ້ໃຊ້ — ບໍ່ໄດ້ = ບອກ AI */
const load = async (ctx, method, path) => {
    const loaded = await (0, webAiHttp_1.loopback)(ctx.req, method, path, {}, [], ctx.signal);
    if (!loaded.ok)
        throw new DraftError(`could not check the data (${loaded.status}): ${loaded.message}`);
    return loaded.data;
};
const accountsOf = async (ctx) => {
    const rows = (await load(ctx, "POST", "/treasury-account/fetch"))?.data ?? [];
    return new Map(rows.map((row) => [Number(row._uuid), row]));
};
/** ບັນຊີເງິນສົດ / ທະນາຄານ ທີ່ໃຊ້ງານ */
const accountOf = (accounts, raw, label) => {
    const row = accounts.get(idOf(raw, label));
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
/** ລາຍການຍ່ອຍຂອງ ລາຍຮັບ (1) / ລາຍຈ່າຍ (2) ທີ່ໃຊ້ງານ */
const subItemOf = async (ctx, kind, raw) => {
    const id = idOf(raw, "sub_item_id");
    const categories = (await load(ctx, "GET", `/finance-category/fetch/${kind}?limit=1000`))?.data ?? [];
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
/** ລູກຄ້າ / ຜູ້ສະໜອງ (ບໍ່ສົ່ງ = ບໍ່ລະບຸ) */
const partnerOf = async (ctx, raw, types) => {
    if (raw === undefined || raw === null || raw === "" || Number(raw) === 0)
        return null;
    const id = idOf(raw, "partner_id");
    const rows = (await load(ctx, "GET", "/partner/fetch"))?.data ?? [];
    const row = rows.find((partner) => Number(partner._uuid) === id);
    if (!row)
        throw new DraftError("partner_id: no such customer or supplier — read partners and use its _uuid");
    if (Number(row.status) === 0)
        throw new DraftError(`the partner "${row.name}" is turned off`);
    if (!types.includes(Number(row.partner_type)))
        throw new DraftError(`"${row.name}" cannot be used here (wrong partner type)`);
    return { id, name: String(row.name) };
};
/** ອາກອນ (ບໍ່ສົ່ງ = ບໍ່ມີ) — ຄິດຄືກັບ journalHelpers.computeTax */
const taxOf = async (ctx, raw, amount) => {
    if (raw === undefined || raw === null || raw === "" || Number(raw) === 0)
        return { tax: 0, total: amount, label: null, id: null };
    const id = idOf(raw, "tax_id");
    const rows = (await load(ctx, "GET", "/tax/option"))?.data ?? [];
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
/** ສົ່ງບັດໃຫ້ໜ້າເວັບ + ຂໍ້ຄວາມສຳລັບ AI */
const showDraft = (ctx, kind, endpoint, lines, total, payload, summary) => {
    ctx.emit({ type: "action", action: { id: (0, crypto_1.randomUUID)(), kind, endpoint, lines, total, payload } });
    return `Draft card shown to the user: ${summary}. It is NOT saved yet — the user checks the card and presses "ບັນທຶກ" (save) or "ຍົກເລີກ" (cancel) on it. Tell them briefly what you prepared and to check and press ບັນທຶກ; never say it is saved.`;
};
const guard = (ctx, menu, windowName) => {
    const off = ctx.offPackage(menu);
    if (off)
        return off;
    if (!ctx.canCreate)
        return "Not allowed: this user has no right to create records in the web (view only). Tell them to ask their administrator.";
    if (!ctx.canUse(menu))
        return `Not allowed: this user cannot use the window ${windowName} (no menu access, or it is locked with a password). Tell them which window it needs.`;
    return null;
};
const ITEM_SCHEMA = {
    type: "object",
    properties: {
        name: { type: "string", description: "What was bought or paid for." },
        quantity: { type: "number", description: "Default 1." },
        unit: { type: "string", description: "Optional unit, e.g. ອັນ, ກິໂລ." },
        unit_price: { type: "number", description: "Price per unit in the account's currency." },
        discount: { type: "number", description: "Optional discount amount for this line." },
    },
    required: ["name", "unit_price"],
    additionalProperties: false,
};
/** ເຄື່ອງມື ເປີດໜ້າຕ່າງ + ກະກຽມລາຍການ (ລາຍການຄົງທີ່ — cache ຂ້າມຄຳຖາມ) */
const actionTools = (ctx) => {
    let drafts = 0;
    let opens = 0;
    const run = async (build) => {
        if (drafts >= MAX_DRAFTS)
            return `Limit: at most ${MAX_DRAFTS} draft cards per answer. Ask the user to save these first.`;
        try {
            const result = await build();
            if (result.startsWith("Draft card"))
                drafts += 1;
            return result;
        }
        catch (error) {
            if (error instanceof DraftError)
                return `Cannot prepare this entry: ${error.message}`;
            if (ctx.signal.aborted)
                throw error;
            console.error("❌ web ai draft:", error);
            return "Error: the entry could not be checked right now.";
        }
    };
    return [
        (0, json_schema_1.betaTool)({
            name: "open_window",
            description: `Open a window on the user's desktop (it comes to the front if already open), optionally at one of its tabs. Use it when the user asks to open, show or go to a page, or when showing them the place helps. Windows:
${webAiWindows_1.WINDOW_DOCS}`,
            inputSchema: {
                type: "object",
                properties: {
                    window: { type: "string", enum: webAiWindows_1.AI_WINDOWS.map((window) => window.id) },
                    tab: { type: "string", description: "Optional tab key of that window (from the list)." },
                },
                required: ["window"],
                additionalProperties: false,
            },
            run: async (args) => {
                const window = (0, webAiWindows_1.windowOf)(args?.window);
                if (!window)
                    return "Unknown window.";
                if (opens >= MAX_OPENS)
                    return `Limit: at most ${MAX_OPENS} windows per answer.`;
                const off = ctx.offPackage(window.path);
                if (off)
                    return off;
                if (window.path.startsWith("/me/") && !ctx.hasEmployee)
                    return "Not possible: this account is not linked to an employee, so it has no ຂອງຂ້ອຍ windows.";
                if (!ctx.hasMenu(window.path))
                    return `Not allowed: this user has no access to ${window.name}. Tell them an administrator can give access.`;
                const tab = typeof args?.tab === "string" && args.tab ? args.tab : "";
                if (tab && !window.tabs?.[tab]) {
                    return `Unknown tab for ${window.id}. Tabs: ${window.tabs ? Object.keys(window.tabs).join(", ") : "(this window has no tabs)"}`;
                }
                opens += 1;
                const label = tab ? `${window.name} → ${window.tabs[tab]}` : window.name;
                ctx.emit({ type: "open", window: window.id, rail: window.rail ?? window.id, tab, label });
                const locked = !ctx.canUse(window.path) ? " It is locked with a password: the user types the password to open it." : "";
                return `Opened ${label} on the user's screen.${locked} (Some modules such as credit or fixed assets only open when the company has turned them on.)`;
            },
        }),
        (0, json_schema_1.betaTool)({
            name: "draft_income",
            description: `Prepare an income entry (money received into a cash or bank account) as a card for the user to check and save. Look up the ids first with read_data: sub_item_id from income_categories (a sub-item _uuid inside subs), account_id from cash_bank_accounts, partner_id from partners (customers), tax_id from taxes. The amount is in the account's currency.`,
            inputSchema: {
                type: "object",
                properties: {
                    sub_item_id: { type: "integer" },
                    account_id: { type: "integer", description: "Receiving cash/bank account." },
                    amount: { type: "number" },
                    date: { type: "string", description: "YYYY-MM-DD, not after today. Default today." },
                    title: { type: "string", description: "Optional short title; default is the sub-item name." },
                    description: { type: "string" },
                    partner_id: { type: "integer", description: "Optional customer." },
                    payer_name: { type: "string", description: "Optional name of who paid, when not a saved customer." },
                    tax_id: { type: "integer", description: "Optional tax, only when the user asks for tax/VAT." },
                },
                required: ["sub_item_id", "account_id", "amount"],
                additionalProperties: false,
            },
            run: (args) => run(async () => {
                const blocked = guard(ctx, JOURNAL, "ບັນທຶກບັນຊີປະຈຳວັນ");
                if (blocked)
                    return blocked;
                const amount = Math.round(amountOf(args?.amount, "amount"));
                if (amount <= 0)
                    throw new DraftError("amount must be at least 1");
                const date = dateOf(args?.date, ctx.today);
                const [sub, accounts, partner] = await Promise.all([
                    subItemOf(ctx, 1, args?.sub_item_id),
                    accountsOf(ctx),
                    partnerOf(ctx, args?.partner_id, [1, 3]),
                ]);
                const account = accountOf(accounts, args?.account_id, "account_id");
                const taxed = await taxOf(ctx, args?.tax_id, amount);
                const title = textOf(args?.title, 200);
                const description = textOf(args?.description, 500);
                const payer = textOf(args?.payer_name, 150);
                const lines = [
                    { key: "date", value: dmy(date) },
                    { key: "category", value: [sub.category, sub.name].filter(Boolean).join(" → ") },
                    ...(title ? [{ key: "title", value: title }] : []),
                    { key: "into", value: `${account.label} · ${account.currency.code}` },
                    ...(partner || payer ? [{ key: "payer", value: partner?.name ?? payer }] : []),
                    { key: "amount", value: money(amount, account.currency) },
                    ...(taxed.label ? [{ key: "tax", label: taxed.label, value: money(taxed.tax, account.currency) }] : []),
                    ...(description ? [{ key: "note", value: description }] : []),
                ];
                const payload = {
                    income_date: date,
                    sub_category_id: sub.id,
                    ...(title ? { incom_title: title } : {}),
                    acount_id_fk: account.id,
                    balances: amount,
                    ...(taxed.id ? { tax_id: taxed.id } : {}),
                    ...(description ? { description } : {}),
                    ...(partner ? { partner_id: partner.id } : {}),
                    ...(payer ? { payer_name: payer } : {}),
                };
                const total = money(taxed.total, account.currency);
                return showDraft(ctx, "income", "/income/create", lines, total, payload, `income ${total} into ${account.label} on ${dmy(date)} (${sub.name})`);
            }),
        }),
        (0, json_schema_1.betaTool)({
            name: "draft_expense",
            description: `Prepare an expense entry (money paid out of a cash or bank account) as a card for the user to check and save. Look up the ids first with read_data: sub_item_id from expense_categories (a sub-item _uuid inside subs), account_id from cash_bank_accounts (it must have enough balance), partner_id from partners, tax_id from taxes. Give one or more items; for a single amount use one item with that unit_price.`,
            inputSchema: {
                type: "object",
                properties: {
                    sub_item_id: { type: "integer" },
                    account_id: { type: "integer", description: "Paying cash/bank account." },
                    items: { type: "array", items: ITEM_SCHEMA, minItems: 1, maxItems: MAX_ITEMS },
                    date: { type: "string", description: "YYYY-MM-DD, not after today. Default today." },
                    title: { type: "string", description: "Optional short title; default is the sub-item name." },
                    payee_name: { type: "string", description: "Optional name of who was paid." },
                    bill_no: { type: "string", description: "Optional bill / receipt number." },
                    description: { type: "string" },
                    partner_id: { type: "integer", description: "Optional customer or supplier." },
                    tax_id: { type: "integer", description: "Optional tax, only when the user asks for tax/VAT." },
                },
                required: ["sub_item_id", "account_id", "items"],
                additionalProperties: false,
            },
            run: (args) => run(async () => {
                const blocked = guard(ctx, JOURNAL, "ບັນທຶກບັນຊີປະຈຳວັນ");
                if (blocked)
                    return blocked;
                const raw = Array.isArray(args?.items) ? args.items : [];
                if (!raw.length)
                    throw new DraftError("items: give at least one item");
                if (raw.length > MAX_ITEMS)
                    throw new DraftError(`items: at most ${MAX_ITEMS}`);
                const items = raw.map((row, index) => {
                    const name = textOf(row?.name, 255);
                    if (!name)
                        throw new DraftError(`item ${index + 1}: name is required`);
                    const quantity = row?.quantity === undefined || row?.quantity === null ? 1 : amountOf(row.quantity, `item ${index + 1} quantity`);
                    const price = Number(row?.unit_price);
                    if (!Number.isFinite(price) || price < 0)
                        throw new DraftError(`item ${index + 1}: unit_price is not valid`);
                    const discount = Number(row?.discount ?? 0) || 0;
                    const gross = quantity * price;
                    if (discount < 0 || discount > gross)
                        throw new DraftError(`item ${index + 1}: discount must be between 0 and the line total`);
                    return {
                        item_name: name,
                        quantity: Math.round(quantity * 1000) / 1000,
                        unit: textOf(row?.unit, 50),
                        unit_price: Math.round(price * 100) / 100,
                        discount: Math.round(discount * 100) / 100,
                        amount: Math.round(gross - discount),
                    };
                });
                const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
                if (subtotal <= 0)
                    throw new DraftError("the items total must be above 0");
                const date = dateOf(args?.date, ctx.today);
                const [sub, accounts, partner] = await Promise.all([
                    subItemOf(ctx, 2, args?.sub_item_id),
                    accountsOf(ctx),
                    partnerOf(ctx, args?.partner_id, [1, 2, 3]),
                ]);
                const account = accountOf(accounts, args?.account_id, "account_id");
                const taxed = await taxOf(ctx, args?.tax_id, subtotal);
                if (account.balance < taxed.total) {
                    throw new DraftError(`the account ${account.label} has only ${money(account.balance, account.currency)}, not enough to pay ${money(taxed.total, account.currency)}`);
                }
                const title = textOf(args?.title, 200);
                const payee = textOf(args?.payee_name, 150);
                const bill = textOf(args?.bill_no, 50);
                const description = textOf(args?.description, 500);
                const lines = [
                    { key: "date", value: dmy(date) },
                    { key: "category", value: [sub.category, sub.name].filter(Boolean).join(" → ") },
                    ...(title ? [{ key: "title", value: title }] : []),
                    { key: "from", value: `${account.label} · ${account.currency.code} (${money(account.balance, account.currency)})` },
                    ...(partner || payee ? [{ key: "payee", value: partner?.name ?? payee }] : []),
                    ...(bill ? [{ key: "bill", value: bill }] : []),
                    ...items.map((item) => ({
                        key: "item",
                        label: item.item_name,
                        value: `${item.quantity}${item.unit ? ` ${item.unit}` : ""} × ${money(item.unit_price, account.currency)}${item.discount ? ` − ${money(item.discount, account.currency)}` : ""} = ${money(item.amount, account.currency)}`,
                    })),
                    ...(taxed.label ? [{ key: "tax", label: taxed.label, value: money(taxed.tax, account.currency) }] : []),
                    ...(description ? [{ key: "note", value: description }] : []),
                ];
                const payload = {
                    expense_date: date,
                    sub_category_id: sub.id,
                    ...(title ? { expense_title: title } : {}),
                    acount_id_fk: account.id,
                    items: JSON.stringify(items.map(({ amount: _amount, unit, ...item }) => ({ ...item, ...(unit ? { unit } : {}) }))),
                    ...(taxed.id ? { tax_id: taxed.id } : {}),
                    ...(payee ? { payee_name: payee } : {}),
                    ...(bill ? { bill_no: bill } : {}),
                    ...(description ? { description } : {}),
                    ...(partner ? { partner_id: partner.id } : {}),
                };
                const total = money(taxed.total, account.currency);
                return showDraft(ctx, "expense", "/expense/create", lines, total, payload, `expense ${total} from ${account.label} on ${dmy(date)} (${sub.name})`);
            }),
        }),
        (0, json_schema_1.betaTool)({
            name: "draft_transfer",
            description: "Prepare a transfer between two of the company's cash/bank accounts of the same currency (dated today) as a card for the user to check and save. Look up both account ids with read_data cash_bank_accounts; the source account must have enough balance.",
            inputSchema: {
                type: "object",
                properties: {
                    from_account_id: { type: "integer" },
                    to_account_id: { type: "integer" },
                    amount: { type: "number" },
                    description: { type: "string" },
                },
                required: ["from_account_id", "to_account_id", "amount"],
                additionalProperties: false,
            },
            run: (args) => run(async () => {
                const blocked = guard(ctx, CASH_BANK, "ເງິນສົດ ແລະ ທະນາຄານ");
                if (blocked)
                    return blocked;
                const amount = Math.round(amountOf(args?.amount, "amount") * 100) / 100;
                const accounts = await accountsOf(ctx);
                const from = accountOf(accounts, args?.from_account_id, "from_account_id");
                const to = accountOf(accounts, args?.to_account_id, "to_account_id");
                if (from.id === to.id)
                    throw new DraftError("the two accounts must be different");
                if (from.currency.code !== to.currency.code)
                    throw new DraftError(`transfers only work between accounts of the same currency (${from.currency.code} → ${to.currency.code})`);
                if (from.balance < amount)
                    throw new DraftError(`the account ${from.label} has only ${money(from.balance, from.currency)}`);
                const description = textOf(args?.description, 500);
                const lines = [
                    { key: "date", value: dmy(ctx.today) },
                    { key: "from", value: `${from.label} · ${from.currency.code} (${money(from.balance, from.currency)})` },
                    { key: "into", value: `${to.label} · ${to.currency.code}` },
                    ...(description ? [{ key: "note", value: description }] : []),
                ];
                const payload = { account_outid: from.id, account_inid: to.id, balance_transfer: amount, ...(description ? { description } : {}) };
                const total = money(amount, from.currency);
                return showDraft(ctx, "transfer", "/transfer-money/create", lines, total, payload, `transfer ${total} from ${from.label} to ${to.label}`);
            }),
        }),
    ];
};
exports.actionTools = actionTools;
