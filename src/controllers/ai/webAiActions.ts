import { betaTool } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import {
  type ActionContext, type Currency, DraftError, type Line, accountOf, accountsOf, amountOf, assertEnough, attachmentOf, dateOf, dmy, idOf, load, money, move,
  partnerOf, showDraft, subItemOf, taxOf, textOf,
} from "./webAiDraft";
import { WORK_DOCS, WORK_KEYS, prepareWork } from "./webAiWorks";
import { AI_WINDOWS, WINDOW_DOCS, windowOf } from "./webAiWindows";

/**
 * ສິ່ງທີ່ຜູ້ຊ່ວຍ AI ເຮັດໃຫ້ໄດ້ ນອກຈາກອ່ານ:
 * - open_window: ເປີດໜ້າຕ່າງ (ແລະ ແຖບ) ໃນ desktop ຂອງຜູ້ໃຊ້ — ສະເພາະເມນູທີ່ມີສິດ ແລະ ຢູ່ໃນແພັກເກດ (ລັອກ = ໜ້າເວັບຖາມລະຫັດເອງ)
 * - draft_income / draft_expense / draft_transfer / draft_journal: ກະກຽມລາຍການເປັນບັດໃຫ້ຜູ້ໃຊ້ກວດ — AI ບໍ່ບັນທຶກເອງ;
 *   ຜູ້ໃຊ້ກົດ "ບັນທຶກ" ໃນບັດ → ໜ້າເວັບສົ່ງໄປ endpoint ປົກກະຕິ ດ້ວຍ token ຂອງຜູ້ໃຊ້ (ສິດ / ແພັກເກດ / ຍອດເງິນ / ງວດບັນຊີ
 *   ກວດອີກເທື່ອຕອນບັນທຶກ). ກ່ອນສ້າງບັດ ກວດ ລາຍການຍ່ອຍ, ບັນຊີ, ຄູ່ຄ້າ, ອາກອນ ຜ່ານ API ດ້ວຍ token ດຽວກັນ
 *   → id ຂອງບໍລິສັດອື່ນຫາບໍ່ພົບ
 */

/** ບັດຕໍ່ຄຳຕອບ (ໄຟລ໌ໜຶ່ງມັກມີຫຼາຍລາຍການ) / ການເປີດໜ້າຕ່າງຕໍ່ຄຳຕອບ */
export const MAX_DRAFTS = 30;
const MAX_OPENS = 3;
const MAX_ITEMS = 20;
const MAX_JOURNAL_LINES = 40;
const JOURNAL = "/account/journal";
const CASH_BANK = "/account/cash-bank";

/** ຈຳນວນຝັ່ງໜີ້ / ມີ ຂອງແຖວ — ບໍ່ສົ່ງ = 0 */
const sideOf = (value: unknown, label: string) => {
  if (value === undefined || value === null || value === "") return 0;
  const amount = Math.round(Number(value) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 0) throw new DraftError(`${label} is not a valid amount`);
  return amount;
};

/** ສະກຸນຂອງໃບບັນທຶກ — ບໍ່ສົ່ງ ຫຼື LAK = ກີບ (id null); ອັດຕາແລກປ່ຽນ server ຫາເອງຕາມວັນທີຕອນບັນທຶກ */
const journalCurrency = async (ctx: ActionContext, raw: unknown): Promise<Currency & { id: number | null }> => {
  const lak = { id: null, code: "LAK", symbol: "₭" };
  if (raw === undefined || raw === null || raw === "" || Number(raw) === 0) return lak;
  const id = idOf(raw, "currency_id");
  const data = await load(ctx, "GET", "/currency");
  const rows: any[] = Array.isArray(data) ? data : data?.data ?? [];
  const row = rows.find((currency) => Number(currency._uuid ?? currency.value) === id);
  if (!row) throw new DraftError("currency_id: no such currency — read currencies and use its _uuid");
  const code = String(row.name ?? "").toUpperCase();
  return code === "LAK" ? lak : { id, code, symbol: String(row.genus || code) };
};

const guard = (ctx: ActionContext, menu: string, windowName: string) => {
  const off = ctx.offPackage(menu);
  if (off) return off;
  if (!ctx.canCreate) return "Not allowed: this user has no right to create records in the web (view only). Tell them to ask their administrator.";
  if (!ctx.canUse(menu)) return `Not allowed: this user cannot use the window ${windowName} (no menu access, or it is locked with a password). Tell them which window it needs.`;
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
} as const;

const ATTACH_SCHEMA = {
  type: "string",
  description: "Optional id of an attached photo or PDF that is the receipt / bill of this one entry; it is kept with the entry. Leave out for lists covering many entries.",
} as const;

/** ເຄື່ອງມື ເປີດໜ້າຕ່າງ + ກະກຽມລາຍການ (ລາຍການຄົງທີ່ — cache ຂ້າມຄຳຖາມ) */
export const actionTools = (ctx: ActionContext) => {
  let drafts = 0;
  let opens = 0;
  // AI ເອີ້ນຫຼາຍບັດພ້ອມກັນ — ເຮັດເທື່ອລະບັດ ໃຫ້ບັດຂຶ້ນຕາມລຳດັບຂອງເອກະສານ ແລະ ຍອດເງິນຄິດຕໍ່ກັນຖືກ
  let queue: Promise<unknown> = Promise.resolve();
  const run = (build: () => Promise<string>) => {
    const job = queue.then(() => prepare(build));
    queue = job.catch(() => undefined);
    return job;
  };
  const prepare = async (build: () => Promise<string>) => {
    if (drafts >= MAX_DRAFTS) return `Limit: at most ${MAX_DRAFTS} draft cards per answer. Ask the user to save these first.`;
    try {
      const result = await build();
      if (result.startsWith("Draft card")) drafts += 1;
      return result;
    } catch (error) {
      if (error instanceof DraftError) return `Cannot prepare this entry: ${error.message}`;
      if (ctx.signal.aborted) throw error;
      console.error("❌ web ai draft:", error);
      return "Error: the entry could not be checked right now.";
    }
  };

  return [
    betaTool({
      name: "open_window",
      description: `Open a window on the user's desktop (it comes to the front if already open), optionally at one of its tabs. Use it when the user asks to open, show or go to a page, or when showing them the place helps. Windows:
${WINDOW_DOCS}`,
      inputSchema: {
        type: "object",
        properties: {
          window: { type: "string", enum: AI_WINDOWS.map((window) => window.id) },
          tab: { type: "string", description: "Optional tab key of that window (from the list)." },
        },
        required: ["window"],
        additionalProperties: false,
      },
      run: async (args: any) => {
        const window = windowOf(args?.window);
        if (!window) return "Unknown window.";
        if (opens >= MAX_OPENS) return `Limit: at most ${MAX_OPENS} windows per answer.`;
        const off = ctx.offPackage(window.path);
        if (off) return off;
        if (window.path.startsWith("/me/") && !ctx.hasEmployee) return "Not possible: this account is not linked to an employee, so it has no ຂອງຂ້ອຍ windows.";
        if (!ctx.hasMenu(window.path)) return `Not allowed: this user has no access to ${window.name}. Tell them an administrator can give access.`;
        const tab = typeof args?.tab === "string" && args.tab ? args.tab : "";
        if (tab && !window.tabs?.[tab]) {
          return `Unknown tab for ${window.id}. Tabs: ${window.tabs ? Object.keys(window.tabs).join(", ") : "(this window has no tabs)"}`;
        }
        opens += 1;
        const label = tab ? `${window.name} → ${window.tabs![tab]}` : window.name;
        ctx.emit({ type: "open", window: window.id, rail: window.rail ?? window.id, tab, label });
        const locked = !ctx.canUse(window.path) ? " It is locked with a password: the user types the password to open it." : "";
        return `Opened ${label} on the user's screen.${locked} (Some modules such as credit or fixed assets only open when the company has turned them on.)`;
      },
    }),

    betaTool({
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
          attach_file_id: ATTACH_SCHEMA,
        },
        required: ["sub_item_id", "account_id", "amount"],
        additionalProperties: false,
      },
      run: (args: any) => run(async () => {
        const blocked = guard(ctx, JOURNAL, "ບັນທຶກບັນຊີປະຈຳວັນ");
        if (blocked) return blocked;
        const amount = Math.round(amountOf(args?.amount, "amount"));
        if (amount <= 0) throw new DraftError("amount must be at least 1");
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
        const file = attachmentOf(ctx, args?.attach_file_id);
        const lines: Line[] = [
          { key: "date", value: dmy(date) },
          { key: "category", value: [sub.category, sub.name].filter(Boolean).join(" → ") },
          ...(title ? [{ key: "title", value: title }] : []),
          { key: "into", value: `${account.label} · ${account.currency.code}` },
          ...(partner || payer ? [{ key: "payer", value: partner?.name ?? payer! }] : []),
          { key: "amount", value: money(amount, account.currency) },
          ...(taxed.label ? [{ key: "tax", label: taxed.label, value: money(taxed.tax, account.currency) }] : []),
          ...(description ? [{ key: "note", value: description }] : []),
          ...(file ? [{ key: "file", value: file.name }] : []),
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
        move(ctx, account, taxed.total);
        return showDraft(ctx, { kind: "income", endpoint: "/income/create", lines, total, amount: taxed.total, currency: account.currency.code, payload, file }, `income ${total} into ${account.label} on ${dmy(date)} (${sub.name})`);
      }),
    }),

    betaTool({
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
          attach_file_id: ATTACH_SCHEMA,
        },
        required: ["sub_item_id", "account_id", "items"],
        additionalProperties: false,
      },
      run: (args: any) => run(async () => {
        const blocked = guard(ctx, JOURNAL, "ບັນທຶກບັນຊີປະຈຳວັນ");
        if (blocked) return blocked;
        const raw = Array.isArray(args?.items) ? args.items : [];
        if (!raw.length) throw new DraftError("items: give at least one item");
        if (raw.length > MAX_ITEMS) throw new DraftError(`items: at most ${MAX_ITEMS}`);
        const items = raw.map((row: any, index: number) => {
          const name = textOf(row?.name, 255);
          if (!name) throw new DraftError(`item ${index + 1}: name is required`);
          const quantity = row?.quantity === undefined || row?.quantity === null ? 1 : amountOf(row.quantity, `item ${index + 1} quantity`);
          const price = Number(row?.unit_price);
          if (!Number.isFinite(price) || price < 0) throw new DraftError(`item ${index + 1}: unit_price is not valid`);
          const discount = Number(row?.discount ?? 0) || 0;
          const gross = quantity * price;
          if (discount < 0 || discount > gross) throw new DraftError(`item ${index + 1}: discount must be between 0 and the line total`);
          return {
            item_name: name,
            quantity: Math.round(quantity * 1000) / 1000,
            unit: textOf(row?.unit, 50),
            unit_price: Math.round(price * 100) / 100,
            discount: Math.round(discount * 100) / 100,
            amount: Math.round(gross - discount),
          };
        });
        const subtotal = items.reduce((sum: number, item: any) => sum + item.amount, 0);
        if (subtotal <= 0) throw new DraftError("the items total must be above 0");
        const date = dateOf(args?.date, ctx.today);
        const [sub, accounts, partner] = await Promise.all([
          subItemOf(ctx, 2, args?.sub_item_id),
          accountsOf(ctx),
          partnerOf(ctx, args?.partner_id, [1, 2, 3]),
        ]);
        const account = accountOf(accounts, args?.account_id, "account_id");
        const taxed = await taxOf(ctx, args?.tax_id, subtotal);
        assertEnough(ctx, account, taxed.total);
        const file = attachmentOf(ctx, args?.attach_file_id);
        const title = textOf(args?.title, 200);
        const payee = textOf(args?.payee_name, 150);
        const bill = textOf(args?.bill_no, 50);
        const description = textOf(args?.description, 500);
        const lines: Line[] = [
          { key: "date", value: dmy(date) },
          { key: "category", value: [sub.category, sub.name].filter(Boolean).join(" → ") },
          ...(title ? [{ key: "title", value: title }] : []),
          { key: "from", value: `${account.label} · ${account.currency.code} (${money(account.balance, account.currency)})` },
          ...(partner || payee ? [{ key: "payee", value: partner?.name ?? payee! }] : []),
          ...(bill ? [{ key: "bill", value: bill }] : []),
          ...items.map((item: any) => ({
            key: "item",
            label: item.item_name,
            value: `${item.quantity}${item.unit ? ` ${item.unit}` : ""} × ${money(item.unit_price, account.currency)}${item.discount ? ` − ${money(item.discount, account.currency)}` : ""} = ${money(item.amount, account.currency)}`,
          })),
          ...(taxed.label ? [{ key: "tax", label: taxed.label, value: money(taxed.tax, account.currency) }] : []),
          ...(description ? [{ key: "note", value: description }] : []),
          ...(file ? [{ key: "file", value: file.name }] : []),
        ];
        const payload = {
          expense_date: date,
          sub_category_id: sub.id,
          ...(title ? { expense_title: title } : {}),
          acount_id_fk: account.id,
          items: JSON.stringify(items.map(({ amount: _amount, unit, ...item }: any) => ({ ...item, ...(unit ? { unit } : {}) }))),
          ...(taxed.id ? { tax_id: taxed.id } : {}),
          ...(payee ? { payee_name: payee } : {}),
          ...(bill ? { bill_no: bill } : {}),
          ...(description ? { description } : {}),
          ...(partner ? { partner_id: partner.id } : {}),
        };
        const total = money(taxed.total, account.currency);
        move(ctx, account, -taxed.total);
        return showDraft(ctx, { kind: "expense", endpoint: "/expense/create", lines, total, amount: taxed.total, currency: account.currency.code, payload, file }, `expense ${total} from ${account.label} on ${dmy(date)} (${sub.name})`);
      }),
    }),

    betaTool({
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
      run: (args: any) => run(async () => {
        const blocked = guard(ctx, CASH_BANK, "ເງິນສົດ ແລະ ທະນາຄານ");
        if (blocked) return blocked;
        const amount = Math.round(amountOf(args?.amount, "amount") * 100) / 100;
        const accounts = await accountsOf(ctx);
        const from = accountOf(accounts, args?.from_account_id, "from_account_id");
        const to = accountOf(accounts, args?.to_account_id, "to_account_id");
        if (from.id === to.id) throw new DraftError("the two accounts must be different");
        if (from.currency.code !== to.currency.code) throw new DraftError(`transfers only work between accounts of the same currency (${from.currency.code} → ${to.currency.code})`);
        assertEnough(ctx, from, amount);
        const description = textOf(args?.description, 500);
        const lines: Line[] = [
          { key: "date", value: dmy(ctx.today) },
          { key: "from", value: `${from.label} · ${from.currency.code} (${money(from.balance, from.currency)})` },
          { key: "into", value: `${to.label} · ${to.currency.code}` },
          ...(description ? [{ key: "note", value: description }] : []),
        ];
        const payload = { account_outid: from.id, account_inid: to.id, balance_transfer: amount, ...(description ? { description } : {}) };
        const total = money(amount, from.currency);
        move(ctx, from, -amount);
        move(ctx, to, amount);
        return showDraft(ctx, { kind: "transfer", endpoint: "/transfer-money/create", lines, total, amount, currency: from.currency.code, payload }, `transfer ${total} from ${from.label} to ${to.label}`);
      }),
    }),

    betaTool({
      name: "draft_journal",
      description: `Prepare a general journal voucher (debit / credit lines) as a card for the user to check and save. Read posting_accounts first and use account codes from it. Use it for bookkeeping that is not money received or paid through a cash/bank account: accruals, adjustments, corrections, capital, purchases on credit… or when the user asks for debit/credit entries. Not for incomes, expenses and transfers: those post to the ledger by themselves, and a voucher does not change the balance shown for a cash/bank account. All lines are in one currency and total debit must equal total credit.`,
      inputSchema: {
        type: "object",
        properties: {
          date: { type: "string", description: "YYYY-MM-DD, not after today. Default today." },
          reference: { type: "string", description: "Optional document number the voucher is based on." },
          description: { type: "string", description: "What the voucher is for." },
          currency_id: { type: "integer", description: "Optional currency _uuid (currencies) when the amounts are not in LAK." },
          lines: {
            type: "array",
            minItems: 2,
            maxItems: MAX_JOURNAL_LINES,
            items: {
              type: "object",
              properties: {
                account_code: { type: "string", description: "Code from posting_accounts." },
                debit: { type: "number", description: "Debit amount, or leave out." },
                credit: { type: "number", description: "Credit amount, or leave out." },
                description: { type: "string", description: "Optional note for this line." },
              },
              required: ["account_code"],
              additionalProperties: false,
            },
          },
        },
        required: ["description", "lines"],
        additionalProperties: false,
      },
      run: (args: any) => run(async () => {
        const blocked = guard(ctx, JOURNAL, "ບັນທຶກບັນຊີປະຈຳວັນ");
        if (blocked) return blocked;
        const raw: any[] = Array.isArray(args?.lines) ? args.lines : [];
        if (raw.length < 2) throw new DraftError("lines: at least two are needed");
        if (raw.length > MAX_JOURNAL_LINES) throw new DraftError(`lines: at most ${MAX_JOURNAL_LINES}`);
        const description = textOf(args?.description, 500);
        if (!description) throw new DraftError("description is required");
        const date = dateOf(args?.date, ctx.today);
        const reference = textOf(args?.reference, 100);
        const currency = await journalCurrency(ctx, args?.currency_id);
        const chart: any[] = (await load(ctx, "GET", "/chart-account/fetch"))?.data ?? [];
        const byCode = new Map<string, any>(chart.map((row) => [String(row.account_code), row]));
        let debit = 0;
        let credit = 0;
        const rows = raw.map((line, index) => {
          const where = `line ${index + 1}`;
          const account = byCode.get(String(line?.account_code ?? "").trim());
          if (!account) throw new DraftError(`${where}: no account with code ${line?.account_code} — read posting_accounts`);
          if (Number(account.status) !== 1 || Number(account.is_postable) !== 1) throw new DraftError(`${where}: account ${account.account_code} ${account.name_la} is a header or turned off — pick another from posting_accounts`);
          const dr = sideOf(line?.debit, `${where} debit`);
          const cr = sideOf(line?.credit, `${where} credit`);
          if (!dr === !cr) throw new DraftError(`${where}: give either a debit or a credit`);
          debit += dr;
          credit += cr;
          return { account, dr, cr, note: textOf(line?.description, 255) };
        });
        debit = Math.round(debit * 100) / 100;
        credit = Math.round(credit * 100) / 100;
        if (debit !== credit) throw new DraftError(`total debit ${debit} is not equal to total credit ${credit}`);
        const amountText = (amount: number) => (amount ? amount.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "");
        const total = money(debit, currency);
        const lines: Line[] = [
          { key: "date", value: dmy(date) },
          ...(reference ? [{ key: "reference", value: reference }] : []),
          { key: "note", value: description },
        ];
        const payload = {
          entry_date: date,
          description,
          ...(reference ? { reference } : {}),
          ...(currency.id ? { currency_id: currency.id } : {}),
          lines: rows.map((row) => ({ account_id: Number(row.account._uuid), debit: row.dr, credit: row.cr, ...(row.note ? { description: row.note } : {}) })),
        };
        const entries = rows.map((row) => ({
          account: `${row.account.account_code} ${row.account.name_la}`,
          debit: amountText(row.dr),
          credit: amountText(row.cr),
          ...(row.note ? { note: row.note } : {}),
        }));
        const summary = `journal voucher ${total} on ${dmy(date)}: ${entries.map((row) => `${row.debit ? `Dr ${row.account} ${row.debit}` : `Cr ${row.account} ${row.credit}`}`).join("; ")}`;
        return showDraft(ctx, { kind: "journal", endpoint: "/journal-entry/create", lines, entries, total, amount: debit, currency: currency.code, payload }, summary);
      }),
    }),

    betaTool({
      name: "draft_work",
      description: `Prepare any other piece of office work as a card for the user to check and confirm with one click: records, requests, approvals. One call per card (call it several times in parallel for several). Look the ids up first with read_data (the source to use is named in each field); never invent an id. Works — "values" keys follow, * = required:
${WORK_DOCS}`,
      inputSchema: {
        type: "object",
        properties: {
          work: { type: "string", enum: WORK_KEYS },
          values: { type: "object", description: "The fields of that work." },
        },
        required: ["work", "values"],
        additionalProperties: false,
      },
      run: (args: any) => run(() => prepareWork(ctx, args?.work, args?.values)),
    }),

    betaTool({
      name: "plan_next_step",
      description: "Use together with cards when the job the user gave needs another step that can only be done after these cards are saved (e.g. create the supplier first, then its bill; the rest of a long file). When every card of this answer is saved, the web sends you the note back by itself and you go on. Call it once, only when there is a real next step the user already asked for.",
      inputSchema: {
        type: "object",
        properties: { next: { type: "string", description: "What to do next, in the user's language, one short sentence with the details you will need (names, amounts, dates, where in the file to continue)." } },
        required: ["next"],
        additionalProperties: false,
      },
      run: async (args: any) => {
        const next = textOf(args?.next, 500);
        if (!next) return "next is required.";
        if (!drafts) return "Prepare the cards of this step first, then call plan_next_step.";
        ctx.emit({ type: "next", note: next });
        return "Noted. After the user saves the cards you will be asked to go on. Tell the user in one short sentence that you will continue after they save.";
      },
    }),
  ];
};
