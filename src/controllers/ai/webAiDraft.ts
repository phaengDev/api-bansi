import { randomUUID } from "crypto";
import { Request } from "express";
import moment from "moment";
import type { ChatFile } from "./webAiFiles";
import { loopback, type Params } from "./webAiHttp";

/**
 * ສ່ວນກາງຂອງບັດທີ່ຜູ້ຊ່ວຍ AI ກະກຽມ (webAiActions = ເງິນ ແລະ ບັນຊີ, webAiWorks = ວຽກອື່ນໆ): ກວດຄ່າທີ່ AI ສົ່ງມາ,
 * ອ່ານຂໍ້ມູນອ້າງອີງຜ່ານ API ດ້ວຍ token ຂອງຜູ້ໃຊ້ ແລະ ສົ່ງບັດໃຫ້ໜ້າເວັບ. ບໍ່ມີອັນໃດບັນທຶກຢູ່ນີ້
 */

type Emit = (event: Record<string, unknown>) => void;

export type ActionContext = {
  req: Request;
  signal: AbortSignal;
  emit: Emit;
  today: string;
  /** ສິດ "ສ້າງ" ໃນເວັບ (tbl_users.creates) */
  canCreate: boolean;
  /** ສິດ "ແກ້ໄຂ" ໃນເວັບ (tbl_users.updates) — ອະນຸມັດ ແລະ ປ່ຽນຂໍ້ມູນ */
  canUpdate: boolean;
  /** ບັນຊີຜູກກັບພະນັກງານ (ມີໜ້າຕ່າງຂອງຂ້ອຍ) */
  hasEmployee: boolean;
  /** ເມນູນີ້ຢູ່ໃນລາຍການຂອງຜູ້ໃຊ້ (ລັອກກໍ່ນັບ — ເປີດແລ້ວຖາມລະຫັດ) */
  hasMenu: (path: string) => boolean;
  /** ເມນູນີ້ໃຊ້ໄດ້ເລີຍ (ມີສິດ ແລະ ບໍ່ລັອກ) */
  canUse: (path: string) => boolean;
  /** ເມນູຂອງໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້ → ຂໍ້ຄວາມບອກ AI; ຢູ່ໃນແພັກເກດ = null */
  offPackage: (path: string) => string | null;
  /** ໄຟລ໌ທີ່ຜູ້ໃຊ້ແນບໃນບົດສົນທະນານີ້ — ແນບຕໍ່ໃສ່ລາຍຮັບ / ລາຍຈ່າຍ ໄດ້ */
  files: Map<string, ChatFile>;
};

export class DraftError extends Error {}

/** ຂໍ້ຄວາມສັ້ນ ຫຼື ບໍ່ມີ */
export const textOf = (value: unknown, max: number) => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
  return text || undefined;
};

export const idOf = (value: unknown, label: string) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new DraftError(`${label} is required (the _uuid from the matching read_data source)`);
  return id;
};

export const amountOf = (value: unknown, label: string) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new DraftError(`${label} must be a number above 0`);
  return amount;
};

export const dateOf = (value: unknown, today: string) => {
  if (value === undefined || value === null || value === "") return today;
  const date = moment(String(value), "YYYY-MM-DD", true);
  if (!date.isValid()) throw new DraftError("date must be YYYY-MM-DD");
  const day = date.format("YYYY-MM-DD");
  if (day > today) throw new DraftError("date cannot be after today");
  return day;
};

export const money = (amount: number, currency: Currency) =>
  `${currency.symbol} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`.trim();

export const dmy = (date: string) => moment(date, "YYYY-MM-DD").format("DD/MM/YYYY");

export type Currency = { code: string; symbol: string };
export type Account = { id: number; label: string; currency: Currency; balance: number };

/** ຂໍ້ມູນອ້າງອີງທີ່ອ່ານແລ້ວໃນຄຳຕອບນີ້ — 30 ບັດໃຊ້ຮ່ວມກັນ ບໍ່ອ່ານຊ້ຳທຸກບັດ */
const loads = new WeakMap<ActionContext, Map<string, Promise<any>>>();

/** ອ່ານຜ່ານ API ດ້ວຍ token ຂອງຜູ້ໃຊ້ — ບໍ່ໄດ້ = ບອກ AI */
export const load = (ctx: ActionContext, method: "GET" | "POST", path: string, params: Params = {}): Promise<any> => {
  let seen = loads.get(ctx);
  if (!seen) loads.set(ctx, (seen = new Map()));
  const key = `${method} ${path} ${JSON.stringify(params)}`;
  const known = seen.get(key);
  if (known) return known;
  const job = loopback(ctx.req, method, path, params, [], ctx.signal).then((loaded) => {
    if (!loaded.ok) throw new DraftError(`could not check the data (${loaded.status}): ${loaded.message}`);
    return loaded.data;
  });
  // ອ່ານບໍ່ໄດ້ = ບັດຕໍ່ໄປລອງໃໝ່
  job.catch(() => seen!.delete(key));
  seen.set(key, job);
  return job;
};

export const accountsOf = async (ctx: ActionContext) => {
  const rows: any[] = (await load(ctx, "POST", "/treasury-account/fetch"))?.data ?? [];
  return new Map<number, any>(rows.map((row) => [Number(row._uuid), row]));
};

/** ບັນຊີເງິນສົດ / ທະນາຄານ ທີ່ໃຊ້ງານ */
export const accountOf = (accounts: Map<number, any>, raw: unknown, label: string): Account => {
  const row = accounts.get(idOf(raw, label));
  if (!row) throw new DraftError(`${label}: no such cash or bank account in this company — read cash_bank_accounts and use its _uuid`);
  if (Number(row.status) !== 1) throw new DraftError(`${label}: the account "${row.acountName}" is closed`);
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
export const subItemOf = async (ctx: ActionContext, kind: 1 | 2, raw: unknown) => {
  const id = idOf(raw, "sub_item_id");
  const categories: any[] = (await load(ctx, "GET", `/finance-category/fetch/${kind}?limit=1000`))?.data ?? [];
  for (const category of categories) {
    const sub = (category.subs ?? []).find((row: any) => Number(row._uuid) === id);
    if (!sub) continue;
    if (Number(sub.status) !== 1 || Number(category.status) !== 1) throw new DraftError(`the sub-item "${sub.name}" or its category is turned off`);
    return { id, name: String(sub.name), category: String(category.type_name ?? "") };
  }
  const source = kind === 1 ? "income_categories" : "expense_categories";
  throw new DraftError(`sub_item_id: no such ${kind === 1 ? "income" : "expense"} sub-item — read ${source} and use a sub-item _uuid (from subs)`);
};

/** ລູກຄ້າ / ຜູ້ສະໜອງ (ບໍ່ສົ່ງ = ບໍ່ລະບຸ) */
export const partnerOf = async (ctx: ActionContext, raw: unknown, types: number[]) => {
  if (raw === undefined || raw === null || raw === "" || Number(raw) === 0) return null;
  const id = idOf(raw, "partner_id");
  const rows: any[] = (await load(ctx, "GET", "/partner/fetch"))?.data ?? [];
  const row = rows.find((partner) => Number(partner._uuid) === id);
  if (!row) throw new DraftError("partner_id: no such customer or supplier — read partners and use its _uuid");
  if (Number(row.status) === 0) throw new DraftError(`the partner "${row.name}" is turned off`);
  if (!types.includes(Number(row.partner_type))) throw new DraftError(`"${row.name}" cannot be used here (wrong partner type)`);
  return { id, name: String(row.name) };
};

/** ອາກອນ (ບໍ່ສົ່ງ = ບໍ່ມີ) — ຄິດຄືກັບ journalHelpers.computeTax */
export const taxOf = async (ctx: ActionContext, raw: unknown, amount: number) => {
  if (raw === undefined || raw === null || raw === "" || Number(raw) === 0) return { tax: 0, total: amount, label: null as string | null, id: null as number | null };
  const id = idOf(raw, "tax_id");
  const rows: any[] = (await load(ctx, "GET", "/tax/option"))?.data ?? [];
  const row = rows.find((tax) => Number(tax._uuid) === id);
  if (!row || Number(row.status) === 0) throw new DraftError("tax_id: no such active tax — read taxes and use its _uuid");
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

/** ເງິນເຂົ້າ / ອອກ ຂອງບັດໃນຄຳຕອບນີ້ (ຕໍ່ບັນຊີ) — ຫຼາຍບັດຈາກບັນຊີດຽວ ລວມກັນຕ້ອງບໍ່ເກີນຍອດ */
const purses = new WeakMap<ActionContext, Map<number, number>>();

export const move = (ctx: ActionContext, account: Account, change: number) => {
  let purse = purses.get(ctx);
  if (!purse) purses.set(ctx, (purse = new Map()));
  purse.set(account.id, (purse.get(account.id) ?? 0) + change);
};

export const assertEnough = (ctx: ActionContext, account: Account, amount: number) => {
  const before = purses.get(ctx)?.get(account.id) ?? 0;
  if (account.balance + before >= amount) return;
  const left = money(account.balance + before, account.currency);
  throw new DraftError(`the account ${account.label} has only ${left}${before ? " left after the cards already prepared in this answer" : ""}, not enough to pay ${money(amount, account.currency)}`);
};

/** ໄຟລ໌ທີ່ແນບໄປກັບລາຍການ (ໜ້າເວັບສົ່ງໄຟລ໌ເອງຕອນບັນທຶກ) — ແນບບໍ່ໄດ້ = ບອກ AI */
export const attachmentOf = (ctx: ActionContext, raw: unknown) => {
  if (raw === undefined || raw === null || raw === "") return null;
  const file = ctx.files.get(String(raw));
  if (!file) throw new DraftError("attach_file_id: no such file in this conversation — use the id in its [File …] line, or leave it out");
  if (!file.attachable) throw new DraftError(`attach_file_id: "${file.name}" cannot be kept with the entry (only photos and PDFs up to 5MB) — leave attach_file_id out`);
  return { id: file.id, name: file.name };
};

export type Line = { key: string; label?: string; value: string };

export type Draft = {
  /** work = ວຽກອື່ນໆ ຈາກລາຍການ webAiWorks (ຊື່ຢູ່ໃນ title) */
  kind: "income" | "expense" | "transfer" | "journal" | "work";
  endpoint: string;
  method?: "POST" | "PUT";
  title?: string;
  icon?: string;
  /** ປຸ່ມຂອງບັດ: ບັນທຶກ (ບໍ່ສົ່ງ), ອະນຸມັດ, ບໍ່ອະນຸມັດ, ສົ່ງ */
  verb?: "approve" | "reject" | "send";
  /** ໜ້າຕ່າງທີ່ເບິ່ງຜົນໄດ້ */
  view?: { window: string; rail: string; tab: string };
  /** ຂໍ້ມູນທີ່ປ່ຽນ — ໜ້າທີ່ເປີດຢູ່ໂຫຼດຄືນ (useDataChanged ຂອງເວັບ) */
  changes?: string[];
  lines: Line[];
  /** ວຽກທີ່ບໍ່ແມ່ນເງິນ = ບໍ່ມີຍອດ */
  total?: string;
  /** ຍອດເປັນຕົວເລກ + ສະກຸນ — ໜ້າເວັບລວມຍອດຂອງຫຼາຍບັດ */
  amount?: number;
  currency?: string;
  payload: Record<string, unknown>;
  file?: { id: string; name: string } | null;
  /** ແຖວໜີ້ / ມີ ຂອງໃບບັນທຶກທົ່ວໄປ */
  entries?: { account: string; debit: string; credit: string; note?: string }[];
};

/** ສົ່ງບັດໃຫ້ໜ້າເວັບ + ຂໍ້ຄວາມສຳລັບ AI */
export const showDraft = (ctx: ActionContext, { file, ...draft }: Draft, summary: string) => {
  ctx.emit({ type: "action", action: { id: randomUUID(), ...draft, ...(file ? { file } : {}) } });
  return `Draft card shown to the user: ${summary}. It is NOT saved yet — the user checks the card and presses "ບັນທຶກ" (save) or "ຍົກເລີກ" (cancel) on it. Tell them briefly what you prepared and to check and press ບັນທຶກ; never say it is saved.`;
};
