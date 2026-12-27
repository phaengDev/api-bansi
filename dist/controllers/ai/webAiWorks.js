"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareWork = exports.WORK_DOCS = exports.WORK_KEYS = void 0;
const moment_1 = __importDefault(require("moment"));
const webAiDraft_1 = require("./webAiDraft");
const webAiWindows_1 = require("./webAiWindows");
const join = (...parts) => parts.filter(Boolean).join(" · ");
const fullName = (e) => (e ? [e.emp_code, e.first_name, e.last_name].filter(Boolean).join(" ") : "-");
const day = (value) => (value ? (0, webAiDraft_1.dmy)(String(value).slice(0, 10)) : "");
const span = (start, end) => (end && String(end).slice(0, 10) !== String(start).slice(0, 10) ? `${day(start)} – ${day(end)}` : day(start));
const amountText = (value) => (Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const off = (row) => Number(row.status) === 0 && "it is turned off";
/** ຄຳຂໍທີ່ຍັງຕັດສິນໄດ້: ລໍຖ້າ (1) ແລະ ຫົວໜ້າທີມຜ່ານແລ້ວ */
const waiting = (row) => Number(row.status) !== 1 ? "it is not waiting for approval any more" : Number(row.lead_status) === 1 && "the team leader must approve it first";
const docRef = (kind) => ({
    source: `invoices_bills (kind ${kind}, open_only 1)`, method: "POST", path: "/partner-doc/fetch", params: { kind, open_only: 1 },
    name: (r) => `${r.doc_number} · ${r.partner?.name ?? ""}`,
});
const REFS = {
    person: {
        source: "people", method: "GET", path: "/employee/fetch", name: fullName,
        problem: (r) => Number(r.work_status) !== 1 && "this employee has resigned",
    },
    department: { source: "departments", method: "GET", path: "/department/fetch", name: (r) => r.depart_name, problem: off },
    position: { source: "positions", method: "GET", path: "/position/fetch", name: (r) => r.position_name, problem: off },
    branch: { source: "branches", method: "GET", path: "/branch/fetch", name: (r) => r.name, problem: off },
    shift: { source: "shifts", method: "GET", path: "/shift/fetch", name: (r) => r.name, problem: off },
    leaveType: { source: "leave_types", method: "GET", path: "/leave-type/fetch", name: (r) => r.name, problem: off },
    room: { source: "meeting_rooms", method: "GET", path: "/meeting/room", name: (r) => r.name, problem: off },
    currency: { source: "currencies", method: "GET", path: "/currency", rows: (data) => (Array.isArray(data) ? data : data?.data ?? []), name: (r) => r.name },
    partner: { source: "partners", method: "GET", path: "/partner/fetch", name: (r) => r.name, problem: off },
    task: {
        source: "tasks", method: "POST", path: "/task/fetch", name: (r) => r.title,
        problem: (r) => Number(r.archived) === 1 && "it is archived",
    },
    myTask: { source: "my_tasks", method: "GET", path: "/task/me", name: (r) => r.title },
    leave: {
        source: "leave_requests", method: "POST", path: "/leave/fetch", params: { status: 1 }, problem: waiting,
        name: (r) => join(fullName(r.employee), r.type?.name, span(r.start_date, r.end_date), `${r.days} ມື້`, r.reason),
    },
    missedScan: {
        source: "missed_scans", method: "POST", path: "/correction/fetch", params: { status: 1 }, problem: waiting,
        name: (r) => join(fullName(r.employee), day(r.work_date), r.check_in && `ເຂົ້າ ${r.check_in}`, r.check_out && `ອອກ ${r.check_out}`, r.reason),
    },
    otRequest: {
        source: "ot_requests", method: "POST", path: "/overtime/request/fetch", params: { status: 1 }, problem: waiting,
        name: (r) => join(fullName(r.employee), day(r.work_date), `${r.start_time ?? ""}–${r.end_time ?? ""}`, `${r.hours} ຊົ່ວໂມງ`, r.reason),
    },
    advance: {
        source: "salary_advances", method: "POST", path: "/advance/fetch", params: { status: 1 }, problem: waiting,
        name: (r) => join(fullName(r.employee), amountText(r.amount), `ຜ່ອນ ${r.installments} ເດືອນ`, r.reason),
    },
    movement: {
        source: "movements (status 1)", method: "GET", path: "/movement/fetch", params: { status: 1 }, problem: waiting,
        name: (r) => join(fullName(r.employee), r.kind_name, `ມີຜົນ ${day(r.effective_date)}`, ...(r.changes ?? []).map((c) => `${c.label}: ${c.from ?? "-"} → ${c.to ?? "-"}`)),
    },
    quote: { source: "crm_quotes", method: "GET", path: "/crm/quote/fetch", params: {}, name: (r) => join(r.quote_no, r.title, r.partner?.name) },
    creditContract: {
        source: "credit_contracts", method: "GET", path: "/credit/contract",
        name: (r) => join(r.loan_number ?? r.contract_no ?? r.loan_no ?? `#${r._uuid}`, r.customer?.full_name ?? r.name),
    },
    invoice: docRef(1),
    bill: docRef(2),
};
/** ຊ່ອງສັ້ນໆ */
const text = (key, label, max, more = {}) => ({ key, label, type: "text", max, ...more });
const date = (key, label, more = {}) => ({ key, label, type: "date", ...more });
const id = (key, label, ref, more = {}) => ({ key, label, type: "id", ref, ...more });
const choice = (key, label, choices, more = {}) => ({ key, label, type: "choice", choices, ...more });
const amount = (key, label, more = {}) => ({ key, label, type: "number", money: true, ...more });
const must = { required: true };
const NOTE = text("note", "ໝາຍເຫດ", 255);
const HALF = choice("half_day", "ລາເຄິ່ງມື້", { 1: "ລາເຄິ່ງເຊົ້າ", 2: "ລາເຄິ່ງບ່າຍ" }, { about: "only for a one-day leave" });
/** ອະນຸມັດ / ບໍ່ອະນຸມັດ ຄຳຂໍຂອງພະນັກງານ */
const decision = (key, name, ref, path, menus, view, more = {}) => [
    { key: `${key}_approve`, title: `ອະນຸມັດ: ${name}`, icon: "fa-circle-check", menus, right: "update", method: "PUT", path: `${path}/approve/:id`, verb: "approve", target: { ref, label: "ຄຳຂໍ" }, fields: [NOTE], view, ...more },
    { key: `${key}_reject`, title: `ບໍ່ອະນຸມັດ: ${name}`, icon: "fa-circle-xmark", menus, right: "update", method: "PUT", path: `${path}/reject/:id`, verb: "reject", target: { ref, label: "ຄຳຂໍ" }, fields: [text("note", "ເຫດຜົນ", 255, must)], view },
];
/** ເລກຖັດໄປຂອງລະຫັດຄູ່ຄ້າ (C001 ລູກຄ້າ, S001 ຜູ້ສະໜອງ) — ຫຼາຍບັດໃນຄຳຕອບດຽວ ບໍ່ໃຫ້ຊ້ຳ */
const givenCodes = new WeakMap();
const nextPartnerCode = async (ctx, type) => {
    const prefix = type === 2 ? "S" : "C";
    let given = givenCodes.get(ctx);
    if (!given)
        givenCodes.set(ctx, (given = new Set()));
    const rows = (await (0, webAiDraft_1.load)(ctx, "GET", "/partner/fetch"))?.data ?? [];
    const numbers = [...rows.map((r) => String(r.partner_code)), ...given].map((code) => Number(new RegExp(`^${prefix}-?(\\d+)$`, "i").exec(code)?.[1]) || 0);
    const code = `${prefix}${String(Math.max(0, ...numbers) + 1).padStart(3, "0")}`;
    given.add(code);
    return code;
};
const currencyOf = (row) => (row ? { code: String(row.name ?? "").toUpperCase(), symbol: String(row.genus || row.name || "") } : { code: "LAK", symbol: "₭" });
/** ໃບແຈ້ງໜີ້ (ລູກໜີ້) / ໃບບິນຜູ້ສະໜອງ (ເຈົ້າໜີ້) */
const partnerDoc = (kind) => ({
    key: kind === 1 ? "invoice" : "bill",
    title: kind === 1 ? "ໃບແຈ້ງໜີ້ລູກຄ້າ" : "ໃບບິນຜູ້ສະໜອງ",
    icon: kind === 1 ? "fa-file-invoice-dollar" : "fa-file-invoice",
    menus: [kind === 1 ? "/account/receivable" : "/account/payable"],
    right: "create",
    path: "/partner-doc/create",
    view: [kind === 1 ? "receivables" : "payables", "docs"],
    about: kind === 1 ? "sale on credit (customer pays later)" : "purchase on credit (we pay later); posts to the ledger by itself, never add a voucher or an expense for it",
    fields: [
        id("partner_id", kind === 1 ? "ລູກຄ້າ" : "ຜູ້ສະໜອງ", "partner", must),
        date("doc_date", "ວັນທີ", { required: true, when: "past" }),
        date("due_date", "ຄົບກຳນົດ", { about: "default = partner's credit days" }),
        text("reference", "ເລກທີອ້າງອີງ", 100),
        text("description", "ລາຍລະອຽດ", 500),
        id("currency_id", "ສະກຸນເງິນ", "currency", { about: "default LAK" }),
        { key: "tax_id", label: "", type: "number", about: "taxes _uuid, only if the document has tax" },
        {
            key: "lines", label: "", type: "rows", required: true, max: 40, fields: [
                text("account_code", "", 30, { required: true, about: `posting_accounts code: ${kind === 1 ? "revenue" : "expense or asset"}` }),
                text("description", "", 255, must), { key: "quantity", label: "", type: "number" }, text("unit", "", 30), amount("unit_price", "", must),
            ],
        },
    ],
    extra: async ({ values, rows }, ctx) => {
        const wanted = kind === 1 ? [1, 3] : [2, 3];
        if (!wanted.includes(Number(rows.partner_id.partner_type)))
            throw new webAiDraft_1.DraftError(`partner_id: "${rows.partner_id.name}" is not a ${kind === 1 ? "customer" : "supplier"}`);
        if (values.due_date && values.due_date < values.doc_date)
            throw new webAiDraft_1.DraftError("due_date is before doc_date");
        const chart = (await (0, webAiDraft_1.load)(ctx, "GET", "/chart-account/fetch"))?.data ?? [];
        const byCode = new Map(chart.map((a) => [String(a.account_code), a]));
        const currency = currencyOf(rows.currency_id);
        const lines = values.lines.map((line, index) => {
            const account = byCode.get(line.account_code);
            if (!account || Number(account.status) !== 1 || Number(account.is_postable) !== 1)
                throw new webAiDraft_1.DraftError(`lines ${index + 1}: account ${line.account_code} is not a posting account — read posting_accounts`);
            const quantity = line.quantity > 0 ? line.quantity : 1;
            return { account, quantity, unit: line.unit, unit_price: line.unit_price, description: line.description, amount: Math.round(quantity * line.unit_price * 100) / 100 };
        });
        const subtotal = Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
        const taxed = await (0, webAiDraft_1.taxOf)(ctx, values.tax_id, subtotal);
        return {
            payload: {
                kind,
                tax_id: taxed.id ?? undefined,
                lines: lines.map((line) => ({ account_id: Number(line.account._uuid), description: line.description, quantity: line.quantity, unit: line.unit, unit_price: line.unit_price })),
            },
            lines: [
                ...lines.map((line) => ({ key: "item", label: `${line.description} (${line.account.account_code} ${line.account.name_la})`, value: `${line.quantity} ${line.unit ?? ""} × ${amountText(line.unit_price)} = ${(0, webAiDraft_1.money)(line.amount, currency)}`.replace(/ {2,}/g, " ") })),
                ...(taxed.label ? [{ key: "tax", value: `${taxed.label}: ${(0, webAiDraft_1.money)(taxed.tax, currency)}` }] : []),
            ],
            amount: taxed.total,
            currency,
        };
    },
});
/** ຮັບຊຳລະຈາກລູກຄ້າ / ຈ່າຍຊຳລະໃຫ້ຜູ້ສະໜອງ — ຕັດໃບທີ່ຄ້າງ */
const partnerPayment = (kind) => ({
    key: kind === 1 ? "customer_payment" : "supplier_payment",
    title: kind === 1 ? "ຮັບຊຳລະຈາກລູກຄ້າ" : "ຈ່າຍຊຳລະຜູ້ສະໜອງ",
    icon: "fa-money-check-dollar",
    menus: [kind === 1 ? "/account/receivable" : "/account/payable"],
    right: "create",
    path: "/partner-payment/create",
    view: [kind === 1 ? "receivables" : "payables", "payments"],
    changes: ["treasury"],
    about: kind === 1 ? "money received for open invoices" : "money paid for open bills",
    fields: [
        id("partner_id", kind === 1 ? "ລູກຄ້າ" : "ຜູ້ສະໜອງ", "partner", must),
        date("pay_date", "ວັນທີ", { required: true, when: "past" }),
        { key: "treasury_account_id", label: "", type: "number", required: true, about: "cash_bank_accounts _uuid, same currency as the documents" },
        { key: "allocations", label: "", type: "rows", required: true, max: 50, fields: [id("doc_id", "", kind === 1 ? "invoice" : "bill", must), amount("amount", "", must)] },
        text("reference", "ເລກທີອ້າງອີງ", 100),
        text("description", "ລາຍລະອຽດ", 500),
    ],
    extra: async ({ values, rows }, ctx) => {
        const account = (0, webAiDraft_1.accountOf)(await (0, webAiDraft_1.accountsOf)(ctx), values.treasury_account_id, "treasury_account_id");
        const docs = (await (0, webAiDraft_1.load)(ctx, "POST", "/partner-doc/fetch", { kind, open_only: 1 }))?.data ?? [];
        const seen = new Set();
        const paid = values.allocations.map((line, index) => {
            const doc = docs.find((d) => Number(d._uuid) === line.doc_id);
            if (seen.has(line.doc_id))
                throw new webAiDraft_1.DraftError(`allocations ${index + 1}: the same document twice`);
            seen.add(line.doc_id);
            if (Number(doc.partner_id) !== Number(rows.partner_id._uuid))
                throw new webAiDraft_1.DraftError(`allocations ${index + 1}: ${doc.doc_number} belongs to another partner`);
            if (line.amount > Number(doc.open) + 0.001)
                throw new webAiDraft_1.DraftError(`allocations ${index + 1}: only ${amountText(doc.open)} is still open on ${doc.doc_number}`);
            const code = String(doc.currency?.name ?? "LAK").toUpperCase();
            if (code !== account.currency.code.toUpperCase())
                throw new webAiDraft_1.DraftError(`allocations ${index + 1}: ${doc.doc_number} is in ${code} but the account ${account.label} is in ${account.currency.code}`);
            return { doc, amount: line.amount };
        });
        const total = Math.round(paid.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
        if (!(total > 0))
            throw new webAiDraft_1.DraftError("allocations: amounts must be above 0");
        if (kind === 2)
            (0, webAiDraft_1.assertEnough)(ctx, account, total);
        (0, webAiDraft_1.move)(ctx, account, kind === 1 ? total : -total);
        return {
            payload: { kind },
            lines: [
                { key: kind === 1 ? "into" : "from", value: account.label },
                ...paid.map((line) => ({ key: "item", label: String(line.doc.doc_number), value: `${(0, webAiDraft_1.money)(line.amount, account.currency)} / ຄ້າງ ${amountText(line.doc.open)}` })),
            ],
            amount: total,
            currency: account.currency,
        };
    },
});
const PERSON_FIELDS = [
    text("first_name", "ຊື່", 100), text("last_name", "ນາມສະກຸນ", 100), choice("gender", "ເພດ", { 1: "ຊາຍ", 2: "ຍິງ" }), date("birthday", "ວັນເກີດ", { when: "past" }),
    text("phone", "ເບີໂທ", 20, { about: "20 + 8 digits, e.g. 2052160011" }), text("email", "ອີເມວ", 150),
    text("nationality", "ສັນຊາດ", 60), text("id_card_no", "ເລກບັດປະຈຳຕົວ", 50), date("id_card_expiry", "ບັດໝົດອາຍຸ"), text("passport_no", "ເລກໜັງສືຜ່ານແດນ", 50), date("passport_expiry", "ໜັງສືຜ່ານແດນໝົດອາຍຸ"),
    text("sso_no", "ເລກປະກັນສັງຄົມ", 50), text("contract_no", "ເລກສັນຍາ", 50), date("probation_end", "ໝົດທົດລອງວຽກ"), date("contract_end", "ໝົດສັນຍາ"),
    text("education_school", "ສະຖານສຶກສາ", 150), text("education_field", "ສາຂາທີ່ຮຽນ", 150),
    text("emergency_name", "ຜູ້ຕິດຕໍ່ສຸກເສີນ", 150), text("emergency_relation", "ຄວາມສຳພັນ", 60), text("emergency_phone", "ເບີສຸກເສີນ", 30),
];
const requiredIn = (fields, keys) => fields.map((field) => (keys.includes(field.key) ? { ...field, required: true } : field));
const checkPhone = (phone) => {
    if (phone !== undefined && !/^20\d{8}$/.test(String(phone).replace(/\D/g, "")))
        throw new webAiDraft_1.DraftError("phone must be 20 followed by 8 digits (e.g. 2052160011) — ask the user for the right number");
};
const LEAVE_FIELDS = [
    id("leave_type_id", "ປະເພດການລາ", "leaveType", must), date("start_date", "ແຕ່ວັນທີ", must), date("end_date", "ຫາວັນທີ", { about: "default start_date" }), HALF,
    text("reason", "ເຫດຜົນ", 255, must),
];
const checkLeave = ({ values }) => {
    const end = values.end_date ?? values.start_date;
    if (end < values.start_date)
        throw new webAiDraft_1.DraftError("end_date is before start_date");
    if (values.half_day && end !== values.start_date)
        throw new webAiDraft_1.DraftError("half_day is only for a one-day leave");
    return { payload: { end_date: end } };
};
const TIMES = [{ key: "check_in", label: "ເວລາເຂົ້າ", type: "time" }, { key: "check_out", label: "ເວລາອອກ", type: "time" }];
const flags = (values) => ({ important: values.important ? 1 : 0, urgent: values.urgent ? 1 : 0 });
const IMPORTANT = [{ key: "important", label: "ສຳຄັນ", type: "flag" }, { key: "urgent", label: "ດ່ວນ", type: "flag" }];
const HR_SETUP = ["/hr"];
const TASKS = ["/hr/tasks"];
const ATTENDANCE = ["/hr/attendance"];
const PAYROLL = ["/hr/payroll"];
const EMPLOYEES = ["/hr/employees"];
const MOVEMENTS = ["/hr/movements"];
const CRM = ["/crm/quotations"];
const WORKS = [
    // ---------------- ວຽກທີ່ມອບໝາຍ
    {
        key: "task", title: "ມອບໝາຍວຽກ", icon: "fa-list-check", menus: TASKS, right: "create", path: "/task/create", view: ["tasks", ""], verb: "send",
        about: "assign a task; the people are notified in the staff app",
        fields: [
            text("title", "ຊື່ວຽກ", 255, must), text("detail", "ລາຍລະອຽດ", 5000),
            { key: "assignee_ids", label: "ຜູ້ຮັບຜິດຊອບ", type: "ids", ref: "person", required: true, max: 30 },
            id("lead_id", "ຜູ້ຮັບຜິດຊອບຫຼັກ", "person", { about: "one of assignee_ids; default the first" }),
            date("start_date", "ວັນທີເລີ່ມ"), date("due_date", "ກຳນົດສົ່ງ"), ...IMPORTANT,
            { key: "items", label: "ລາຍການຍ່ອຍ", type: "texts", max: 50, about: "checklist steps" },
        ],
        extra: ({ values }) => {
            if (values.lead_id && !values.assignee_ids.includes(values.lead_id))
                throw new webAiDraft_1.DraftError("lead_id must be one of assignee_ids");
            if (values.start_date && values.due_date && values.due_date < values.start_date)
                throw new webAiDraft_1.DraftError("due_date is before start_date");
            return { payload: { ...flags(values), items: (values.items ?? []).map((title) => ({ title })) } };
        },
    },
    {
        key: "task_status", title: "ປ່ຽນສະຖານະວຽກ", icon: "fa-arrows-rotate", menus: TASKS, right: "update", method: "PUT", path: "/task/status/:id", view: ["tasks", ""],
        target: { ref: "task", label: "ວຽກ" }, fields: [choice("status", "ສະຖານະ", { 1: "ລໍຖ້າ", 2: "ກຳລັງເຮັດ", 3: "ສຳເລັດ" }, must)],
    },
    {
        key: "task_comment", title: "ຂໍ້ຄວາມໃນວຽກ", icon: "fa-comment", menus: TASKS, path: "/task/comment/:id", view: ["tasks", ""], verb: "send",
        about: "write to the people of a task (follow-up, reminder)", target: { ref: "task", label: "ວຽກ" }, fields: [text("body", "ຂໍ້ຄວາມ", 1000, must)],
    },
    // ---------------- ການເຂົ້າວຽກ / ລາພັກ / OT
    {
        key: "leave", title: "ບັນທຶກການລາພັກ", icon: "fa-umbrella-beach", menus: ATTENDANCE, right: "create", path: "/leave/create", view: ["attendance", "leaves"],
        about: "HR records an approved leave for someone (e.g. from a paper form)",
        fields: [id("employee_id", "ພະນັກງານ", "person", must), ...LEAVE_FIELDS, NOTE],
        extra: checkLeave,
    },
    ...decision("leave", "ລາພັກ", "leave", "/leave", ATTENDANCE, ["attendance", "leaves"]),
    ...decision("missed_scan", "ລືມສະແກນ", "missedScan", "/correction", ATTENDANCE, ["attendance", "corrections"]),
    ...decision("ot", "OT", "otRequest", "/overtime/request", ATTENDANCE, ["attendance", "overtime"]),
    {
        key: "attendance", title: "ບັນທຶກການເຂົ້າວຽກ", icon: "fa-user-clock", menus: ATTENDANCE, right: "update", path: "/attendance/save", view: ["attendance", "daily"],
        about: "set or correct one person's day; check_in required when present; replaces what is recorded for that day",
        fields: [
            id("employee_id", "ພະນັກງານ", "person", must), date("work_date", "ວັນທີ", { required: true, when: "past" }),
            choice("status", "ສະຖານະ", { 1: "ມາວຽກ", 2: "ລາພັກໄດ້ເງິນ", 3: "ລາພັກບໍ່ໄດ້ເງິນ" }, must), ...TIMES, NOTE,
        ],
        extra: ({ values }) => {
            if (Number(values.status) === 1 && !values.check_in)
                throw new webAiDraft_1.DraftError("check_in is required when the person was present");
            return {};
        },
    },
    {
        key: "overtime", title: "ບັນທຶກ OT", icon: "fa-business-time", menus: ATTENDANCE, right: "create", path: "/overtime/create", view: ["attendance", "overtime"],
        about: "give start_time + end_time, or hours",
        fields: [
            { key: "employee_ids", label: "ພະນັກງານ", type: "ids", ref: "person", required: true, max: 100 }, date("work_date", "ວັນທີ", must),
            choice("kind", "ປະເພດ OT", { 1: "ມື້ເຮັດວຽກ", 2: "ມື້ເຮັດວຽກ · ກາງຄືນ", 3: "ວັນພັກ", 4: "ວັນພັກ · ກາງຄືນ" }, must),
            { key: "start_time", label: "ເລີ່ມ", type: "time" }, { key: "end_time", label: "ເລີກ", type: "time" }, { key: "hours", label: "ຈຳນວນຊົ່ວໂມງ", type: "number" },
            choice("pay_type", "ວິທີຈ່າຍ", { 1: "ຕາມອັດຕາ OT", 2: "ກຳນົດເງິນຕໍ່ຊົ່ວໂມງ", 3: "ເໝົາຈ່າຍ" }, { about: "default 1" }), amount("amount", "ຈຳນວນເງິນ", { about: "for pay_type 2 / 3" }), NOTE,
        ],
        extra: ({ values }) => {
            if (!(values.start_time && values.end_time) && !(values.hours > 0))
                throw new webAiDraft_1.DraftError("give start_time and end_time, or hours");
            if (Number(values.pay_type ?? 1) !== 1 && !(values.amount > 0))
                throw new webAiDraft_1.DraftError("amount is required for this pay_type");
            return {};
        },
    },
    {
        key: "holiday", title: "ເພີ່ມວັນພັກ", icon: "fa-calendar-day", menus: ATTENDANCE, right: "create", path: "/holiday/create", view: ["attendance", "holidays"],
        about: "company-wide days off",
        fields: [{ key: "items", label: "", type: "rows", required: true, max: 60, fields: [date("holiday_date", "", must), text("name", "", 150, must), choice("kind", "", { 1: "ທາງການ", 2: "ບໍລິສັດປະກາດ" }, { about: "default 1" })] }],
        extra: ({ values }) => ({ lines: values.items.map((item) => ({ key: "item", label: day(item.holiday_date), value: join(item.name, Number(item.kind) === 2 && "ບໍລິສັດປະກາດ") })) }),
    },
    // ---------------- ພະນັກງານ
    {
        key: "employee", title: "ເພີ່ມພະນັກງານໃໝ່", icon: "fa-user-plus", menus: EMPLOYEES, right: "create", path: "/employee/create", view: ["employees", ""],
        about: "never invent a phone number",
        fields: [
            ...requiredIn(PERSON_FIELDS, ["first_name", "gender", "phone"]), id("department_id", "ພະແນກ", "department", must), id("position_id", "ຕຳແໜ່ງ", "position"), id("branch_id", "ສາຂາ", "branch"),
            id("shift_id", "ກະ", "shift"), id("reports_to_id", "ຫົວໜ້າ", "person"), date("start_date", "ວັນເຂົ້າວຽກ", must),
            amount("basic_salary", "ເງິນເດືອນພື້ນຖານ", { about: "only kept when the user may see payroll" }), id("currency_id", "ສະກຸນເງິນເດືອນ", "currency"),
        ],
        extra: ({ values }) => { checkPhone(values.phone); return {}; },
    },
    {
        key: "employee_update", title: "ແກ້ຂໍ້ມູນພະນັກງານ", icon: "fa-user-pen", menus: EMPLOYEES, right: "update", method: "PUT", path: "/employee/:id", view: ["employees", ""],
        about: "send only what changes; department, position, branch and salary change through movement", target: { ref: "person", label: "ພະນັກງານ" }, fields: PERSON_FIELDS,
        extra: ({ values }) => {
            if (!Object.keys(values).length)
                throw new webAiDraft_1.DraftError("nothing to change was given");
            checkPhone(values.phone);
            return {};
        },
    },
    {
        key: "movement", title: "ສະເໜີການເຄື່ອນໄຫວພະນັກງານ", icon: "fa-people-arrows", menus: MOVEMENTS, right: "create", path: "/movement/create", view: ["movements", ""], verb: "send",
        about: "promotion, transfer, salary change, contract renewal: sent for approval, applied on the effective date; give only what changes",
        fields: [
            id("employee_id", "ພະນັກງານ", "person", must),
            choice("kind", "ປະເພດ", { 1: "ເລື່ອນຕຳແໜ່ງ", 2: "ຫຼຸດຕຳແໜ່ງ", 3: "ຍ້າຍ", 4: "ປັບເງິນເດືອນ", 5: "ຜ່ານທົດລອງວຽກ", 6: "ຕໍ່ສັນຍາ", 7: "ອື່ນໆ" }, must),
            date("effective_date", "ວັນທີມີຜົນ", must), id("department_id", "ພະແນກໃໝ່", "department"), id("position_id", "ຕຳແໜ່ງໃໝ່", "position"), id("branch_id", "ສາຂາໃໝ່", "branch"),
            amount("basic_salary", "ເງິນເດືອນໃໝ່"), date("contract_end", "ໝົດສັນຍາໃໝ່"), text("decision_no", "ເລກທີຂໍ້ຕົກລົງ", 60), text("reason", "ເຫດຜົນ", 500),
        ],
        extra: ({ values }) => {
            const changed = ["department_id", "position_id", "branch_id", "basic_salary", "contract_end"].some((key) => values[key] !== undefined);
            if (!changed && ![5, 7].includes(Number(values.kind)))
                throw new webAiDraft_1.DraftError("say what changes (department, position, branch, salary or contract end)");
            return {};
        },
    },
    ...decision("movement", "ການເຄື່ອນໄຫວພະນັກງານ", "movement", "/movement", MOVEMENTS, ["movements", ""], { right: undefined }).map((work) => ({ ...work, right: undefined })),
    {
        key: "department", title: "ເພີ່ມພະແນກ", icon: "fa-sitemap", menus: HR_SETUP, right: "create", path: "/department/create", view: ["hr", "departments"],
        fields: [text("depart_code", "ລະຫັດ", 30, { required: true, about: "short code, e.g. ACC" }), text("depart_name", "ຊື່ພະແນກ", 150, must), text("description", "ລາຍລະອຽດ", 255)],
    },
    {
        key: "position", title: "ເພີ່ມຕຳແໜ່ງ", icon: "fa-id-badge", menus: HR_SETUP, right: "create", path: "/position/create", view: ["hr", "positions"],
        fields: [text("position_name", "ຊື່ຕຳແໜ່ງ", 150, must), { key: "level", label: "ລະດັບ", type: "number", about: "1 = top" }],
    },
    {
        key: "announcement", title: "ແຈ້ງການຫາພະນັກງານທຸກຄົນ", icon: "fa-bullhorn", menus: HR_SETUP, right: "create", path: "/notification/announce", verb: "send",
        about: "a push notice to every working employee's phone, cannot be taken back; write it ready to send",
        fields: [text("title", "ຫົວຂໍ້", 150, must), text("body", "ເນື້ອໃນ", 1000)],
    },
    // ---------------- ເງິນເດືອນ
    {
        key: "advance", title: "ບັນທຶກເງິນເບີກລ່ວງໜ້າ", icon: "fa-hand-holding-dollar", menus: PAYROLL, right: "create", path: "/advance/create", view: ["payroll", "advances"],
        about: "approved at once by HR, in the person's salary currency, then waits for payment",
        fields: [
            id("employee_id", "ພະນັກງານ", "person", must), amount("amount", "ຈຳນວນເງິນ", must), { key: "installments", label: "ຜ່ອນຄືນ (ເດືອນ)", type: "number", about: "default 1" },
            { key: "start_period", label: "ເລີ່ມຫັກເດືອນ", type: "month" }, text("reason", "ເຫດຜົນ", 255, must),
        ],
    },
    ...decision("advance", "ເງິນເບີກລ່ວງໜ້າ", "advance", "/advance", PAYROLL, ["payroll", "advances"]),
    // ---------------- ປະຊຸມ
    {
        key: "meeting", title: "ນັດປະຊຸມ", icon: "fa-people-group", menus: ["/hr/meetings"], right: "create", path: "/meeting/create", view: ["meetings", ""], verb: "send",
        about: "invited people are notified in the staff app",
        fields: [
            text("title", "ຫົວຂໍ້", 200, must), date("meeting_date", "ວັນທີ", must), { key: "start_time", label: "ເວລາເລີ່ມ", type: "time", required: true }, { key: "end_time", label: "ເວລາສິ້ນສຸດ", type: "time", required: true },
            choice("kind", "ປະເພດ", { general: "ທົ່ວໄປ", team: "ປະຊຸມທີມ", urgent: "ດ່ວນ", board: "ຄະນະບໍລິຫານ", training: "ຝຶກອົບຮົມ", client: "ພົບລູກຄ້າ", other: "ອື່ນໆ" }),
            choice("format", "ຮູບແບບ", { 1: "ໃນຫ້ອງປະຊຸມ", 2: "ອອນລາຍ", 3: "ນອກສະຖານທີ່" }, { about: "default 1" }),
            id("room_id", "ຫ້ອງປະຊຸມ", "room"), text("place", "ສະຖານທີ່", 255, { about: "format 1 without room_id, or format 3" }), text("link", "ລິ້ງ", 500, { about: "https://… for format 2" }),
            id("chair_id", "ປະທານ", "person", must), id("secretary_id", "ເລຂາ", "person"), { key: "people_ids", label: "ຜູ້ເຂົ້າຮ່ວມ", type: "ids", ref: "person", max: 200 },
            { key: "agenda", label: "ວາລະ", type: "texts", max: 30 },
            choice("repeat_rule", "ນັດຊ້ຳ", { daily: "ທຸກມື້", weekly: "ທຸກອາທິດ", monthly: "ທຸກເດືອນ" }), date("repeat_until", "ຊ້ຳຮອດວັນທີ"),
        ],
        extra: ({ values }) => {
            if (values.end_time <= values.start_time)
                throw new webAiDraft_1.DraftError("end_time must be after start_time");
            const format = Number(values.format ?? 1);
            if (format === 1 && !values.room_id && !values.place)
                throw new webAiDraft_1.DraftError("room_id (meeting_rooms) or place is required");
            if (format === 3 && !values.place)
                throw new webAiDraft_1.DraftError("place is required for a meeting outside");
            if (values.repeat_rule && !values.repeat_until)
                throw new webAiDraft_1.DraftError("repeat_until is required with repeat_rule");
            const people = new Set([values.chair_id, values.secretary_id, ...(values.people_ids ?? [])].filter(Boolean));
            if (people.size < 2)
                throw new webAiDraft_1.DraftError("people_ids: at least one person besides the chair");
            return { payload: { format, people_ids: undefined, people: (values.people_ids ?? []).map((employee_id) => ({ employee_id, required: 1 })), agenda: (values.agenda ?? []).map((title) => ({ title })) } };
        },
    },
    // ---------------- ລູກໜີ້ / ເຈົ້າໜີ້ / ບັນຊີ
    {
        key: "partner", title: "ເພີ່ມລູກຄ້າ / ຜູ້ສະໜອງ", icon: "fa-address-book", menus: ["/account/receivable", "/account/payable", "/account/journal", "/crm/quotations"], right: "create", path: "/partner/create",
        about: "check partners first so nobody is added twice; the code is given automatically",
        fields: [
            choice("partner_type", "ປະເພດ", { 1: "ລູກຄ້າ", 2: "ຜູ້ສະໜອງ", 3: "ທັງສອງ" }, must), text("name", "ຊື່", 255, must), text("phone", "ເບີໂທ", 50), text("email", "ອີເມວ", 150), text("address", "ທີ່ຢູ່", 255),
            text("tax_number", "ເລກປະຈຳຕົວຜູ້ເສຍອາກອນ", 50), { key: "credit_days", label: "ໃຫ້ຕິດໜີ້ (ມື້)", type: "number" }, text("contact_name", "ຜູ້ຕິດຕໍ່", 150), text("contact_position", "ຕຳແໜ່ງຜູ້ຕິດຕໍ່", 150), text("description", "ໝາຍເຫດ", 255),
        ],
        extra: async ({ values }, ctx) => {
            const rows = (await (0, webAiDraft_1.load)(ctx, "GET", "/partner/fetch"))?.data ?? [];
            const same = rows.find((r) => String(r.name).trim().toLowerCase() === values.name.toLowerCase());
            if (same)
                throw new webAiDraft_1.DraftError(`"${same.name}" already exists (_uuid ${same._uuid}, code ${same.partner_code}) — use it`);
            const { contact_name: name, contact_position: position } = values;
            return {
                payload: {
                    partner_code: await nextPartnerCode(ctx, Number(values.partner_type)), contact_name: undefined, contact_position: undefined,
                    contacts: name ? [{ name, position, phone: values.phone, email: values.email }] : [],
                },
            };
        },
    },
    partnerDoc(1),
    partnerDoc(2),
    partnerPayment(1),
    partnerPayment(2),
    {
        key: "finance_sub_item", title: "ເພີ່ມລາຍການຍ່ອຍ ລາຍຮັບ-ລາຍຈ່າຍ", icon: "fa-tags", menus: ["/account/journal"], path: "/finance-category/sub/:id",
        about: "only when no existing sub-item fits and the user agrees",
        fields: [choice("kind", "ຂອງ", { 1: "ລາຍຮັບ", 2: "ລາຍຈ່າຍ" }, must), { key: "category_id", label: "", type: "number", required: true, about: "category _uuid from income_categories / expense_categories" }, text("name", "ຊື່ລາຍການຍ່ອຍ", 150, must)],
        extra: async ({ values }, ctx) => {
            const rows = (await (0, webAiDraft_1.load)(ctx, "GET", `/finance-category/fetch/${values.kind}?limit=1000`))?.data ?? [];
            const category = rows.find((r) => Number(r._uuid) === values.category_id);
            if (!category)
                throw new webAiDraft_1.DraftError("category_id: no such category");
            const same = (category.subs ?? []).find((s) => String(s.name).trim().toLowerCase() === values.name.toLowerCase() && Number(s.status) === 1);
            if (same)
                throw new webAiDraft_1.DraftError(`this sub-item already exists (_uuid ${same._uuid}) — use it`);
            return { payload: { path_id: values.category_id, kind: undefined, category_id: undefined }, lines: [{ key: "category", value: String(category.type_name ?? "") }] };
        },
    },
    {
        key: "exchange_rate", title: "ອັດຕາແລກປ່ຽນ", icon: "fa-money-bill-transfer", menus: ["/account/setting"], right: "create", path: "/exchange-rate/create", view: ["settings", "currency"],
        about: "kip for 1 unit of the currency",
        fields: [id("currencyId", "ສະກຸນເງິນ", "currency", must), amount("rate", "1 ໜ່ວຍ = ກີບ", must), date("rate_date", "ວັນທີ", { required: true, when: "past" }), text("description", "ໝາຍເຫດ", 255)],
        extra: ({ values }) => {
            if (!(values.rate > 0))
                throw new webAiDraft_1.DraftError("rate must be above 0");
            return {};
        },
    },
    // ---------------- CRM
    {
        key: "quote", title: "ໃບສະເໜີລາຄາ (ຮ່າງ)", icon: "fa-file-signature", menus: CRM, right: "create", path: "/crm/quote/create", view: ["crmQuotes", ""],
        about: "a draft in the sales pipeline; the user opens it to attach the document",
        fields: [
            id("partner_id", "ລູກຄ້າ", "partner", must), text("title", "ຫົວຂໍ້", 255, must), date("quote_date", "ວັນທີ"), date("valid_until", "ໃຊ້ໄດ້ຮອດ"), id("currency_id", "ສະກຸນເງິນ", "currency"),
            amount("total", "ມູນຄ່າ", must), text("note", "ລາຍລະອຽດ", 5000),
        ],
        extra: ({ values, rows }) => ({ amount: values.total, currency: currencyOf(rows.currency_id) }),
    },
    {
        key: "quote_followup", title: "ບັນທຶກການຕິດຕາມລູກຄ້າ", icon: "fa-phone-volume", menus: CRM, path: "/crm/quote/:id/activity", view: ["crmQuotes", ""],
        target: { ref: "quote", label: "ໃບສະເໜີລາຄາ" },
        fields: [
            choice("kind", "ວິທີ", { call: "ໂທ", meeting: "ນັດພົບ", visit: "ໄປຢ້ຽມ", message: "ຂໍ້ຄວາມ", email: "ອີເມວ", note: "ບັນທຶກ" }, must),
            choice("outcome", "ຜົນ", { 1: "ສົນໃຈ", 2: "ລໍຖ້າຄຳຕອບ", 3: "ບໍ່ສົນໃຈ", 4: "ບໍ່ຮັບສາຍ" }), text("note", "ລາຍລະອຽດ", 2000, must), date("next_follow_up", "ນັດຕິດຕາມເທື່ອໜ້າ", { when: "future" }),
        ],
    },
    {
        key: "quote_status", title: "ປ່ຽນສະຖານະໃບສະເໜີລາຄາ", icon: "fa-flag-checkered", menus: CRM, right: "update", method: "PUT", path: "/crm/quote/:id/status", view: ["crmQuotes", ""],
        target: { ref: "quote", label: "ໃບສະເໜີລາຄາ" },
        fields: [
            choice("action", "ປ່ຽນເປັນ", { send: "ສົ່ງໃຫ້ລູກຄ້າແລ້ວ", won: "ປິດໄດ້", lost: "ຍົກເລີກ", hold: "ພັກຕິດຕາມ", reopen: "ຕິດຕາມຄືນ" }, must),
            text("reason", "ເຫດຜົນ", 500, { about: "required for lost" }), date("next_follow_up", "ນັດຕິດຕາມ", { when: "future", about: "required for send / reopen" }),
        ],
        extra: ({ values }) => {
            if (values.action === "lost" && !values.reason)
                throw new webAiDraft_1.DraftError("reason is required for lost");
            if (["send", "reopen"].includes(values.action) && !values.next_follow_up)
                throw new webAiDraft_1.DraftError("next_follow_up is required for send / reopen");
            return {};
        },
    },
    // ---------------- ສິນເຊື່ອ
    {
        key: "credit_customer", title: "ເພີ່ມລູກຄ້າສິນເຊື່ອ", icon: "fa-user-plus", menus: ["/credit/customers"], right: "create", path: "/credit/customer", view: ["creditCustomers", ""],
        fields: [
            choice("customer_type", "ປະເພດ", { 1: "ບຸກຄົນ", 2: "ນິຕິບຸກຄົນ" }), text("full_name", "ຊື່", 200, must), text("phone", "ເບີໂທ", 50, must), choice("gender", "ເພດ", { 1: "ຊາຍ", 2: "ຍິງ" }), date("birth_date", "ວັນເກີດ", { when: "past" }),
            choice("id_type", "ປະເພດເອກະສານ", { 1: "ບັດປະຈຳຕົວ", 2: "ສຳມະໂນຄົວ", 3: "ໜັງສືຜ່ານແດນ", 4: "ທະບຽນວິສາຫະກິດ" }), text("id_no", "ເລກທີເອກະສານ", 50), date("id_expiry_date", "ເອກະສານໝົດອາຍຸ"),
            text("village", "ບ້ານ", 150), text("address", "ທີ່ຢູ່", 255), text("occupation", "ອາຊີບ", 150), text("workplace", "ບ່ອນເຮັດວຽກ", 200), amount("monthly_income", "ລາຍຮັບຕໍ່ເດືອນ"), amount("monthly_expense", "ລາຍຈ່າຍຕໍ່ເດືອນ"), NOTE,
        ],
    },
    {
        key: "credit_followup", title: "ບັນທຶກການຕິດຕາມໜີ້", icon: "fa-phone-volume", menus: ["/credit/collections"], right: "create", path: "/credit/collection", view: ["creditCollections", ""],
        fields: [
            id("loan_id", "ສັນຍາ", "creditContract", must), choice("method", "ວິທີຕິດຕໍ່", { 1: "ໂທ", 2: "SMS / ຂໍ້ຄວາມ", 3: "ລົງຢ້ຽມ", 4: "ໜັງສືທວງໜີ້", 5: "ດຳເນີນຄະດີ" }, must), choice("result", "ຜົນ", { 1: "ນັດຈ່າຍ", 2: "ຕິດຕໍ່ບໍ່ໄດ້", 3: "ປະຕິເສດ", 4: "ຈ່າຍແລ້ວ" }, must),
            date("promise_date", "ວັນທີນັດຈ່າຍ", { when: "future", about: "required for result 1" }), amount("promise_amount", "ຈຳນວນທີ່ນັດຈ່າຍ"), text("note", "ລາຍລະອຽດ", 500),
        ],
        extra: ({ values }) => {
            if (Number(values.result) === 1 && !values.promise_date)
                throw new webAiDraft_1.DraftError("promise_date is required when the customer promised to pay");
            return {};
        },
    },
    // ---------------- ຂອງຂ້ອຍ (ບັນຊີທີ່ຜູກກັບພະນັກງານ)
    {
        key: "my_leave", title: "ຂໍລາພັກ (ຂອງຂ້ອຍ)", icon: "fa-umbrella-beach", menus: "me", path: "/leave/me", view: ["myWork", "leaves"], verb: "send",
        about: "the user's own leave request, sent for approval", fields: LEAVE_FIELDS, extra: checkLeave,
    },
    {
        key: "my_missed_scan", title: "ແຈ້ງລືມສະແກນ (ຂອງຂ້ອຍ)", icon: "fa-user-clock", menus: "me", path: "/correction/me", view: ["myWork", "corrections"], verb: "send",
        fields: [date("work_date", "ວັນທີ", { required: true, when: "past" }), ...TIMES, text("reason", "ເຫດຜົນ", 255, must)],
        extra: ({ values }) => {
            if (!values.check_in && !values.check_out)
                throw new webAiDraft_1.DraftError("check_in or check_out is required");
            return {};
        },
    },
    {
        key: "my_advance", title: "ຂໍເບີກເງິນລ່ວງໜ້າ (ຂອງຂ້ອຍ)", icon: "fa-hand-holding-dollar", menus: "me", path: "/advance/me", view: ["myPay", "advances"], verb: "send",
        fields: [amount("amount", "ຈຳນວນເງິນ", must), { key: "installments", label: "ຜ່ອນຄືນ (ເດືອນ)", type: "number", about: "default 1" }, text("reason", "ເຫດຜົນ", 255, must)],
    },
    {
        key: "my_task_progress", title: "ອັບເດດວຽກຂອງຂ້ອຍ", icon: "fa-bars-progress", menus: "me", method: "PUT", path: "/task/me/progress/:id", view: ["myTasks", "tasks"], target: { ref: "myTask", label: "ວຽກ" },
        fields: [choice("status", "ສະຖານະ", { 1: "ຍັງບໍ່ໄດ້ເຮັດ", 2: "ກຳລັງເຮັດ", 3: "ສຳເລັດ" }, must), { key: "progress", label: "ຄືບໜ້າ %", type: "number", about: "1–99 for status 2" }, text("note", "ລາຍງານ", 1000)],
    },
    {
        key: "my_plan", title: "ແຜນວຽກຂອງຂ້ອຍ", icon: "fa-calendar-check", menus: "me", path: "/employee/me/workplan", view: ["calendar", ""],
        about: "personal plan / reminder shown on the calendar", fields: [text("title", "ສິ່ງທີ່ຈະເຮັດ", 200, must), text("note", "ລາຍລະອຽດ", 1000), date("start_date", "ແຕ່ວັນທີ", must), date("end_date", "ຫາວັນທີ"), ...IMPORTANT],
        extra: ({ values }) => ({ payload: flags(values) }),
    },
    {
        key: "my_note", title: "ໂນດຂອງຂ້ອຍ", icon: "fa-note-sticky", menus: "me", path: "/note/me",
        about: "personal note in the staff app", fields: [text("title", "ຫົວຂໍ້", 150), text("body", "ເນື້ອໃນ", 5000, must)],
    },
];
const BY_KEY = new Map(WORKS.map((work) => [work.key, work]));
exports.WORK_KEYS = WORKS.map((work) => work.key);
/* ---------------- ຄຳອະທິບາຍສຳລັບ AI (ສ້າງຈາກຊ່ອງ) ---------------- */
const fieldDoc = (field) => {
    const kind = field.type === "choice" ? Object.entries(field.choices).map(([value, name]) => `${value}=${name}`).join(" ")
        : field.type === "id" ? `${REFS[field.ref].source} _uuid`
            : field.type === "ids" ? `list of ${REFS[field.ref].source} _uuid`
                : field.type === "texts" ? "list of texts"
                    : field.type === "date" ? "YYYY-MM-DD"
                        : field.type === "month" ? "YYYY-MM"
                            : field.type === "time" ? "HH:mm"
                                : field.type === "flag" ? "true/false"
                                    : field.type === "rows" ? `list of {${field.fields.map(fieldDoc).join(", ")}}`
                                        : field.type === "number" ? "number" : "";
    const notes = [kind, field.about].filter(Boolean).join("; ");
    return `${field.key}${field.required ? "*" : ""}${notes ? ` (${notes})` : ""}`;
};
exports.WORK_DOCS = WORKS.map((work) => {
    const fields = [work.target ? `id* (${REFS[work.target.ref].source} _uuid)` : "", ...work.fields.map(fieldDoc)].filter(Boolean).join(", ");
    return `- ${work.key} = ${work.title}${work.about ? ` — ${work.about}` : ""}. ${fields}`;
}).join("\n");
/* ---------------- ກວດຄ່າ → ບັດ ---------------- */
const empty = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
const rowOf = async (ctx, key, raw, label) => {
    const ref = REFS[key];
    const wanted = (0, webAiDraft_1.idOf)(raw, label);
    const params = ref.params ?? {};
    const data = await (0, webAiDraft_1.load)(ctx, ref.method, ref.path, params);
    const rows = (ref.rows ? ref.rows(data) : data?.data) ?? [];
    const row = rows.find((item) => Number(item._uuid ?? item.value) === wanted);
    if (!row)
        throw new webAiDraft_1.DraftError(`${label}: nothing found with _uuid ${wanted} — read ${ref.source}`);
    const problem = ref.problem?.(row, ctx.today);
    if (problem)
        throw new webAiDraft_1.DraftError(`${label}: ${ref.name(row)} — ${problem}`);
    return { id: wanted, row, name: ref.name(row) };
};
const readField = async (ctx, field, raw, label) => {
    switch (field.type) {
        case "text": {
            const value = String(raw).trim();
            if (value.length > (field.max ?? 255))
                throw new webAiDraft_1.DraftError(`${label}: at most ${field.max} characters`);
            return { value, shown: value };
        }
        case "number": {
            const value = typeof raw === "string" ? Number(raw.replace(/,/g, "")) : Number(raw);
            if (!Number.isFinite(value) || value < 0)
                throw new webAiDraft_1.DraftError(`${label} must be a number, 0 or more`);
            return { value, shown: value.toLocaleString("en-US", { maximumFractionDigits: 4 }) };
        }
        case "date": {
            const value = String(raw);
            if (!(0, moment_1.default)(value, "YYYY-MM-DD", true).isValid())
                throw new webAiDraft_1.DraftError(`${label} must be YYYY-MM-DD`);
            if (field.when === "past" && value > ctx.today)
                throw new webAiDraft_1.DraftError(`${label} cannot be after today (${ctx.today})`);
            if (field.when === "future" && value < ctx.today)
                throw new webAiDraft_1.DraftError(`${label} cannot be before today (${ctx.today})`);
            return { value, shown: (0, webAiDraft_1.dmy)(value) };
        }
        case "month": {
            const value = String(raw);
            if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))
                throw new webAiDraft_1.DraftError(`${label} must be YYYY-MM`);
            return { value, shown: (0, moment_1.default)(`${value}-01`).format("MM/YYYY") };
        }
        case "time": {
            const value = String(raw).slice(0, 5);
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
                throw new webAiDraft_1.DraftError(`${label} must be HH:mm (24 hours)`);
            return { value, shown: value };
        }
        case "flag": {
            const value = raw === true || raw === 1 || raw === "true" || raw === "1";
            return { value, shown: value ? "✓" : "" };
        }
        case "choice": {
            const key = String(raw);
            const name = field.choices[key];
            if (!name)
                throw new webAiDraft_1.DraftError(`${label} must be one of ${Object.keys(field.choices).join(", ")}`);
            return { value: /^\d+$/.test(key) ? Number(key) : key, shown: name };
        }
        case "id": {
            const found = await rowOf(ctx, field.ref, raw, label);
            return { value: found.id, shown: found.name, row: found.row };
        }
        case "ids": {
            const list = [...new Set((Array.isArray(raw) ? raw : [raw]).map(Number))];
            if (list.length > (field.max ?? 50))
                throw new webAiDraft_1.DraftError(`${label}: at most ${field.max}`);
            const found = [];
            for (const item of list)
                found.push(await rowOf(ctx, field.ref, item, label));
            return { value: list, shown: found.map((item) => item.name).join(", ") };
        }
        case "texts": {
            const list = (Array.isArray(raw) ? raw : [raw]).map((item) => String(item ?? "").trim().slice(0, 255)).filter(Boolean);
            if (list.length > (field.max ?? 50))
                throw new webAiDraft_1.DraftError(`${label}: at most ${field.max}`);
            return { value: list, shown: list.map((item, index) => `${index + 1}. ${item}`).join("\n") };
        }
        case "rows": {
            const list = Array.isArray(raw) ? raw : [];
            if (list.length > (field.max ?? 50))
                throw new webAiDraft_1.DraftError(`${label}: at most ${field.max}`);
            const rows = [];
            for (const [index, item] of list.entries())
                rows.push((await readFields(ctx, field.fields, item, `${label} ${index + 1}: `)).values);
            return { value: rows, shown: "" };
        }
    }
};
const readFields = async (ctx, fields, raw, prefix = "") => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
        throw new webAiDraft_1.DraftError(`${prefix || "values "}must be an object`);
    const given = raw;
    const unknown = Object.keys(given).filter((key) => key !== "id" && !fields.some((field) => field.key === key));
    if (unknown.length)
        throw new webAiDraft_1.DraftError(`${prefix}unknown field ${unknown.join(", ")} — fields: ${fields.map((field) => field.key).join(", ")}`);
    const values = {};
    const rows = {};
    const lines = [];
    for (const field of fields) {
        const value = given[field.key];
        if (empty(value) || (typeof value === "string" && !value.trim())) {
            if (field.required)
                throw new webAiDraft_1.DraftError(`${prefix}${field.key} is required — ask the user if you don't know it`);
            continue;
        }
        const read = await readField(ctx, field, value, `${prefix}${field.key}`);
        values[field.key] = read.value;
        if (read.row)
            rows[field.key] = read.row;
        if (field.label && read.shown)
            lines.push({ key: field.key, label: field.label, value: read.shown });
    }
    return { values, rows, lines };
};
const blockedReason = (ctx, work) => {
    // ໂມດູນທີ່ບໍລິສັດບໍ່ໄດ້ຊື້: ທຸກເມນູຂອງວຽກນີ້ຢູ່ນອກແພັກເກດ
    const off = (work.menus === "me" ? HR_SETUP : work.menus).map(ctx.offPackage);
    if (off.every(Boolean))
        return off[0];
    if (work.menus === "me") {
        return ctx.hasEmployee ? null : "Not possible: this account is not linked to an employee, so it has no personal requests.";
    }
    if (!work.menus.some((menu) => ctx.canUse(menu)))
        return `Not allowed: this user cannot use the window this work belongs to (${work.title}) — no menu access, or it is locked with a password.`;
    if (work.right === "create" && !ctx.canCreate)
        return "Not allowed: this user has no right to create records in the web. Tell them to ask their administrator.";
    if (work.right === "update" && !ctx.canUpdate)
        return "Not allowed: this user has no right to edit or approve in the web. Tell them to ask their administrator.";
    return null;
};
/** draft_work: ກວດສິດ + ຄ່າ → ສົ່ງບັດໃຫ້ໜ້າເວັບ, ຄືນຂໍ້ຄວາມສຳລັບ AI */
const prepareWork = async (ctx, key, raw) => {
    const work = BY_KEY.get(String(key));
    if (!work)
        return `Unknown work. Works: ${exports.WORK_KEYS.join(", ")}`;
    const blocked = blockedReason(ctx, work);
    if (blocked)
        return blocked;
    const target = work.target ? await rowOf(ctx, work.target.ref, raw?.id, "id") : null;
    const { values, rows, lines } = await readFields(ctx, work.fields, raw);
    const extra = (await work.extra?.({ values, rows }, ctx)) ?? {};
    const { path_id: pathId, ...payload } = { ...values, ...extra.payload };
    // :id ຂອງ API ເປັນ base64 (decodeId)
    const targetId = target?.id ?? pathId;
    const endpoint = work.path.replace(":id", () => encodeURIComponent(Buffer.from(String(targetId)).toString("base64")));
    const shown = [
        ...(target ? [{ key: "target", label: work.target.label, value: target.name }] : []),
        ...lines,
        ...(extra.lines ?? []),
    ];
    const total = extra.amount !== undefined && extra.currency ? (0, webAiDraft_1.money)(extra.amount, extra.currency) : undefined;
    const summary = [work.title, ...shown.slice(0, 6).map((line) => `${line.label ?? line.key}: ${line.value.replace(/\s+/g, " ").slice(0, 120)}`), total].filter(Boolean).join("; ");
    return (0, webAiDraft_1.showDraft)(ctx, {
        kind: "work",
        title: work.title,
        icon: work.icon,
        endpoint,
        method: work.method ?? "POST",
        ...(work.verb ? { verb: work.verb } : {}),
        ...(work.view ? { view: { window: work.view[0], rail: (0, webAiWindows_1.windowOf)(work.view[0])?.rail ?? work.view[0], tab: work.view[1] } } : {}),
        ...(work.changes ? { changes: work.changes } : {}),
        lines: shown,
        ...(total !== undefined ? { total, amount: extra.amount, currency: extra.currency.code } : {}),
        payload,
    }, summary);
};
exports.prepareWork = prepareWork;
