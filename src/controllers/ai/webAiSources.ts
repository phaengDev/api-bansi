/**
 * ຂໍ້ມູນທີ່ຜູ້ຊ່ວຍ AI ຂອງເວັບອ່ານໄດ້ — ທຸກອັນເປັນ endpoint ອ່ານຢ່າງດຽວທີ່ໜ້າເວັບໃຊ້ຢູ່ແລ້ວ.
 * AI ເອີ້ນຜ່ານ HTTP ຂອງ server ເອງ ດ້ວຍ token ຂອງຄົນທີ່ຖາມ (webAiController.readSource) — ຜ່ານ verifyToken, ແພັກເກດ,
 * ສິດ ແລະ ການກັ່ນບໍລິສັດ (company_id) ຄືກັບໜ້າເວັບທຸກຢ່າງ; ບໍ່ມີທາງອ່ານຂໍ້ມູນຂອງບໍລິສັດອື່ນ.
 * module = ບໍລິສັດຕ້ອງຊື້ໂມດູນນັ້ນ (utils/plans) — ບໍ່ມີ = ອ່ານບໍ່ໄດ້ ເຖິງວ່າ API ຂອງມັນບໍ່ໄດ້ປິດຕາມໂມດູນ (ເຊັ່ນ /income).
 * menus = ຕ້ອງມີສິດເມນູຢ່າງໜ້ອຍໜຶ່ງອັນ (ຄືກັບທີ່ເຫັນໃນ desktop); null = ທຸກບັນຊີ.
 * ລາຍການນີ້ຄົງທີ່ (ລຽງຕາມທີ່ຂຽນ) — ຢູ່ໃນຄຳອະທິບາຍເຄື່ອງມື ທີ່ cache ຂ້າມຄຳຖາມ ແລະ ຂ້າມບໍລິສັດ
 */

import type { ModuleCode } from "../../utils/plans";

export type AiSource = {
  /** ຊື່ທີ່ AI ໃຊ້ເລືອກ */
  key: string;
  /** ຂໍ້ຄວາມສັ້ນທີ່ສະແດງຕອນກຳລັງອ່ານ ("ກຳລັງອ່ານ: …") */
  label: string;
  /** ໂມດູນທີ່ຕ້ອງມີໃນແພັກເກດຂອງບໍລິສັດ (ອັນໃດອັນໜຶ່ງ) — ບໍ່ມີ = ຂໍ້ມູນພື້ນຖານ ທຸກບໍລິສັດ */
  module?: ModuleCode | ModuleCode[];
  menus: string[] | null;
  method: "GET" | "POST";
  /** :id / :type ແທນດ້ວຍ params ຊື່ດຽວກັນ */
  path: string;
  /** :id ຂອງ endpoint ນີ້ເປັນ base64 (decodeId) */
  base64Id?: boolean;
  /** POST: params ເຫຼົ່ານີ້ໄປ query string (ນອກນັ້ນໄປ body) */
  queryKeys?: string[];
  /** ສຳລັບ AI: ສົ່ງຫຍັງຄືນ + params */
  about: string;
};

const ACCOUNTING = [
  "/account/journal", "/account/chart", "/account/ledger", "/account/cash-bank", "/account/receivable", "/account/payable",
  "/account/trial-balance", "/account/statements", "/account/budget", "/account/setting", "/account/fixed-assets",
  "/account/closing", "/account/loans",
];
const GL = ["/account/chart", "/account/ledger", "/account/trial-balance", "/account/statements", "/account/closing"];
const HR_BASE = ["/hr", "/hr/employees", "/hr/attendance", "/hr/payroll", "/hr/movements", "/hr/tasks"];
const DATES = "params: start_date, end_date (YYYY-MM-DD)";

export const AI_SOURCES: AiSource[] = [
  // ---------------- ບໍລິສັດ / ຕັ້ງຄ່າ
  { key: "company_info", label: "ຂໍ້ມູນບໍລິສັດ", module: "hr", menus: null, method: "GET", path: "/company",
    about: "Company profile: names, address, phone, tax id, work hours, weekly days off, modules on the plan, plan expired." },
  { key: "account_settings", label: "ຕັ້ງຄ່າບັນຊີ", module: "accounting", menus: ACCOUNTING, method: "GET", path: "/account-setting",
    about: "Accounting settings: accounting_mode (1 simple, 2 full standards), number_format, VAT / fixed assets / withholding / FX revaluation / bank reconciliation / credit switches, lock_date, profit_tax_rate, chief accountant, director." },
  { key: "fiscal_years", label: "ປີການເງິນ", module: "accounting", menus: ACCOUNTING, method: "GET", path: "/fiscal-year/fetch",
    about: "Fiscal years with start/end dates and which one is current. Use its _uuid as fiscal_id elsewhere." },
  { key: "currencies", label: "ສະກຸນເງິນ", module: "accounting", menus: null, method: "GET", path: "/currency",
    about: "Currencies: code, name, symbol and reate = this company's own current rate in kip for 1 unit (null = the company has not set one yet; never guess it). For a dated rate history use exchange_rates." },
  { key: "exchange_rates", label: "ອັດຕາແລກປ່ຽນ", module: "accounting", menus: ACCOUNTING, method: "POST", path: "/exchange-rate/fetch", queryKeys: ["limit"],
    about: "Exchange-rate history, newest first. params: currencyId?, limit? (default 200)." },
  { key: "taxes", label: "ອາກອນ", module: "accounting", menus: ACCOUNTING, method: "GET", path: "/tax/option",
    about: "Active taxes: name, rate %, tax_kind (1 VAT, 2 withholding, 3 income/profit, 4 other), calc_method (1 included in the price, 2 added on top), is_default." },
  { key: "income_categories", label: "ປະເພດລາຍຮັບ", module: "accounting", menus: ACCOUNTING, method: "GET", path: "/finance-category/fetch/1?limit=1000",
    about: "Income categories with their sub-items (every income entry is recorded against a sub-item)." },
  { key: "expense_categories", label: "ປະເພດລາຍຈ່າຍ", module: "accounting", menus: ACCOUNTING, method: "GET", path: "/finance-category/fetch/2?limit=1000",
    about: "Expense categories with their sub-items (every expense entry is recorded against a sub-item)." },

  // ---------------- ລາຍຮັບ-ລາຍຈ່າຍ / ເງິນຄັງ
  { key: "incomes", label: "ລາຍຮັບ", module: "accounting", menus: ["/account/journal", "/account/statements"], method: "POST", path: "/income/fetch",
    about: `Income entries by received date, newest first, with sub-item, account, partner, currency and amount, plus a summary of totals per currency (active entries only). ${DATES}, status?, partner_id?.` },
  { key: "expenses", label: "ລາຍຈ່າຍ", module: "accounting", menus: ["/account/journal", "/account/statements", "/account/budget"], method: "POST", path: "/expense/fetch",
    about: `Expense entries by paid date, newest first, with sub-item, line items, account, currency and amount, plus totals per currency. ${DATES}, status?.` },
  { key: "recurring_expenses", label: "ລາຍຈ່າຍປະຈຳ", module: "accounting", menus: ["/account/journal"], method: "GET", path: "/expense-recurring",
    about: "Recurring expense templates (rent, internet …) with their schedule and next due date." },
  { key: "cash_bank_accounts", label: "ບັນຊີເງິນສົດ ແລະ ທະນາຄານ", module: "accounting", menus: ["/account/cash-bank", "/account/journal", "/account/statements"], method: "POST", path: "/treasury-account/fetch",
    about: "Every cash and bank account with code, bank, currency and current balance. No params." },
  { key: "account_movements", label: "ການເຄື່ອນໄຫວຂອງບັນຊີເງິນ", module: "accounting", menus: ["/account/cash-bank"], method: "POST", path: "/account-movement/fetch",
    about: `Money in/out lines of one cash or bank account with balance before/after, and a summary opening / in / out / closing. params: account_id (cash_bank_accounts _uuid), start_date, end_date.` },
  { key: "transfers", label: "ການໂອນເງິນ", module: "accounting", menus: ["/account/cash-bank"], method: "POST", path: "/transfer-money/fetch", queryKeys: ["limit", "skip"],
    about: `Transfers between cash/bank accounts. ${DATES}, account_outid?, account_inid?, limit? (default 25 — send 200 for a whole month).` },

  // ---------------- ບັນຊີຄູ່ (GL)
  { key: "chart_of_accounts", label: "ຜັງບັນຊີ", module: "accounting", menus: GL, method: "GET", path: "/chart-account/fetch",
    about: "Chart of accounts ordered by code with all-time debit / credit totals and linked roles." },
  { key: "posting_accounts", label: "ບັນຊີທີ່ລົງລາຍການໄດ້", module: "accounting", menus: ["/account/journal", ...GL], method: "GET", path: "/chart-account/fetch",
    about: "The accounts a journal voucher can be posted to (active, not header accounts), one per line: code | name | group. Read this before draft_journal. params: code? (codes starting with this, e.g. 62), search? (a word in the name)." },
  { key: "gl_balances", label: "ຍອດບັນຊີ (ງົບທົດລອງ)", module: "accounting", menus: GL, method: "POST", path: "/gl/balances",
    about: `Double-entry balances in LAK per account (code, name, group asset / liability / equity / revenue / expense): opening (before start_date), debit and credit in the range, closing; plus revenue, expense and profit totals of the range. The basis of the trial balance, income statement and balance sheet. ${DATES}; leave out start_date for balances as at end_date.` },
  { key: "gl_ledger", label: "ປຶ້ມບັນຊີໃຫຍ່", module: "accounting", menus: ["/account/ledger"], method: "POST", path: "/gl/ledger",
    about: `General ledger of one account: balance brought forward and every line in the range with running balance. params: account_id (chart_of_accounts _uuid), start_date, end_date.` },
  { key: "journal_entries", label: "ໃບບັນທຶກບັນຊີ", module: "accounting", menus: ["/account/journal", "/account/ledger"], method: "POST", path: "/journal-entry/fetch",
    about: `Journal vouchers with their lines and accounts, newest first. ${DATES}, source_type?, account_id?, keyword?.` },
  { key: "gl_status", label: "ສະຖານະການລົງບັນຊີ", module: "accounting", menus: ACCOUNTING, method: "GET", path: "/gl/status",
    about: "Whether double-entry posting is ready and how many documents are not posted yet." },
  { key: "accounting_pending", label: "ວຽກທີ່ລໍຖ້າບັນຊີ", module: "accounting", menus: ["/account/journal"], method: "GET", path: "/accounting/pending",
    about: "Work waiting for accounting: payrolls sent by HR to pay, approved salary advances to pay out, repayments to confirm." },

  // ---------------- ລູກໜີ້ / ເຈົ້າໜີ້
  { key: "partners", label: "ລູກຄ້າ ແລະ ຜູ້ສະໜອງ", module: ["accounting", "hr"], menus: ["/account/receivable", "/account/payable", "/account/journal", "/crm/quotations"], method: "GET", path: "/partner/fetch",
    about: "Customers and suppliers (partner_type 1 customer, 2 supplier, 3 both) with their contact people (contacts: name, position, phone, email; the first is the main one), outstanding balance in LAK and number of open documents." },
  { key: "invoices_bills", label: "ໃບແຈ້ງໜີ້ / ໃບບິນ", module: "accounting", menus: ["/account/receivable", "/account/payable"], method: "POST", path: "/partner-doc/fetch",
    about: `Customer invoices (kind 1, receivables) or supplier bills (kind 2, payables) with lines, partner, payments applied, currency and remaining amount. params: kind (required: 1 or 2), partner_id?, open_only? (1 = unpaid only), status?, start_date?, end_date?.` },
  { key: "partner_payments", label: "ການຮັບ / ຈ່າຍຊຳລະ", module: "accounting", menus: ["/account/receivable", "/account/payable"], method: "POST", path: "/partner-payment/fetch",
    about: `Receipts from customers (kind 1) or payments to suppliers (kind 2). params: kind?, partner_id?, start_date?, end_date?, status?.` },

  // ---------------- ງົບ / ຊັບສົມບັດ / ເງິນກູ້ / ອາກອນ / ປິດງວດ
  { key: "budgets", label: "ງົບປະມານ", module: "accounting", menus: ["/account/budget"], method: "POST", path: "/budget/fetch",
    about: "Budgets of a fiscal year per expense category / sub-item with actual spending (year and monthly) and unbudgeted spending. params: fiscal_id? (default current year)." },
  { key: "fixed_assets", label: "ຊັບສົມບັດຄົງທີ່", module: "accounting", menus: ["/account/fixed-assets"], method: "GET", path: "/fixed-asset/fetch",
    about: "Fixed assets with cost, accumulated depreciation and net book value." },
  { key: "loans", label: "ເງິນກູ້", module: "credit", menus: ["/account/loans"], method: "GET", path: "/loan/fetch",
    about: "Loans borrowed (direction 1) and lent (direction 2) with outstanding balance and next instalment." },
  { key: "loan_detail", label: "ລາຍລະອຽດເງິນກູ້", module: "credit", menus: ["/account/loans"], method: "GET", path: "/loan/:id",
    about: "One loan with its repayment schedule (status per instalment) and payment history. params: id (loans _uuid)." },
  { key: "vat_report", label: "ລາຍງານອາກອນມູນຄ່າເພີ່ມ", module: "accounting", menus: ["/account/statements", "/account/closing"], method: "POST", path: "/tax/vat-report",
    about: `VAT report: sales (output VAT) and purchases (input VAT) documents and VAT payable = output − input. ${DATES}.` },
  { key: "profit_tax", label: "ອາກອນກຳໄລ", module: "accounting", menus: ["/account/closing"], method: "POST", path: "/tax/profit-tax",
    about: "Profit before tax of a fiscal year (to date) and the profit tax recorded. params: fiscal_id?." },
  { key: "withholding_tax", label: "ອາກອນຫັກ ນ ທີ່ຈ່າຍ", module: "accounting", menus: ["/account/closing"], method: "POST", path: "/wht/fetch",
    about: `Withholding tax lines and totals by income type. ${DATES}.` },
  { key: "tax_outstanding", label: "ອາກອນຄ້າງນຳສົ່ງ", module: "accounting", menus: ["/account/closing"], method: "POST", path: "/tax-payment/outstanding",
    about: "Outstanding taxes to remit (VAT, salary income tax, social security, profit tax, withholding) as at a date. params: date?." },
  { key: "period_close_status", label: "ສະຖານະປິດງວດ", module: "accounting", menus: ["/account/closing"], method: "GET", path: "/period-close/status",
    about: "Every month of the fiscal year: closed or not, number of vouchers, and the checklist for the next month to close. params: fiscal_id?." },

  // ---------------- HR
  { key: "employees", label: "ພະນັກງານ", module: "hr", menus: ["/hr/employees"], method: "GET", path: "/employee/fetch",
    about: "All employees with code, name, department, position, branch, work status (1 working), hire date, contact. Salaries are left out unless the user may see payroll." },
  { key: "people", label: "ລາຍຊື່ພະນັກງານ", module: "hr", menus: [...HR_BASE, "/hr/meetings", "/crm/quotations"], method: "GET", path: "/employee/fetch",
    about: "Short list of working employees, one per line: _uuid | code | name | department | position | branch. Use it to find a person's _uuid. params: search? (part of a name or code)." },
  { key: "employee_summary", label: "ສະຫຼຸບພະນັກງານ", module: "hr", menus: ["/hr/employees"], method: "GET", path: "/employee/summary/:id", base64Id: true,
    about: "One employee across modules: outstanding advance, leave days left this year, pending requests, latest paid salary. params: id (employees _uuid)." },
  { key: "expiring_documents", label: "ເອກະສານໃກ້ໝົດອາຍຸ", module: "hr", menus: ["/hr/employees"], method: "GET", path: "/employee/expiring",
    about: "Contracts, probation, ID cards and passports that are expiring soon." },
  { key: "departments", label: "ພະແນກ", module: "hr", menus: HR_BASE, method: "GET", path: "/department/fetch",
    about: "Departments with the number of working employees." },
  { key: "positions", label: "ຕຳແໜ່ງ", module: "hr", menus: HR_BASE, method: "GET", path: "/position/fetch",
    about: "Positions with their level (1 = top)." },
  { key: "branches", label: "ສາຂາ", module: "hr", menus: HR_BASE, method: "GET", path: "/branch/fetch",
    about: "Branches (only for companies that use branches) with location and work hours." },
  { key: "org_chart", label: "ໂຄງຮ່າງການຈັດຕັ້ງ", module: "hr", menus: ["/hr", "/hr/employees"], method: "GET", path: "/org/chart",
    about: "Org chart: every working employee with position level and line manager (reports_to)." },
  { key: "attendance_daily", label: "ການເຂົ້າວຽກລາຍວັນ", module: "hr", menus: ["/hr/attendance"], method: "POST", path: "/attendance/daily",
    about: "Attendance of one day for everyone: scan in/out times, state (present, late, absent, leave, holiday, exempt …), shift. Split shifts and extra shifts (a second shift the same day, paid by the hour — not overtime) are scanned per part: record.parts lists each part's in/out and late/early, plan.extra is the extra shift. params: date? (default today), branch_id?." },
  { key: "attendance_monthly", label: "ການເຂົ້າວຽກລາຍເດືອນ", module: "hr", menus: ["/hr/attendance"], method: "POST", path: "/attendance/monthly",
    about: "Monthly attendance grid: per employee counts (present, late, absent, leave days, extra_shifts / extra_minutes worked …) and the state of each day; extra_ids marks days with an extra shift. params: month? (YYYY-MM, payroll month), branch_id?." },
  { key: "leave_requests", label: "ຄຳຂໍລາພັກ", module: "hr", menus: ["/hr/attendance"], method: "POST", path: "/leave/fetch",
    about: "Leave requests of everyone (pending first) with type, dates, days, status, plus counts per status. params: status? (1 pending, 2 approved, 3 rejected), year?." },
  { key: "leave_types", label: "ປະເພດການລາພັກ", module: "hr", menus: ["/hr/attendance"], method: "GET", path: "/leave-type/fetch",
    about: "Leave types with paid flag and yearly / per-request limits." },
  { key: "missed_scans", label: "ແຈ້ງລືມສະແກນ", module: "hr", menus: ["/hr/attendance"], method: "POST", path: "/correction/fetch",
    about: "Forgotten-scan requests of the year with status. params: year?, status?." },
  { key: "ot_requests", label: "ຄຳຂໍ OT", module: "hr", menus: ["/hr/attendance"], method: "POST", path: "/overtime/request/fetch",
    about: "Overtime requests sent from the staff app with status and approval stage. params: status? (1 pending, 2 approved, 3 rejected), year?." },
  { key: "shifts", label: "ກະ", module: "hr", menus: ["/hr/attendance", "/hr/employees"], method: "GET", path: "/shift/fetch",
    about: "Work shifts with their times." },
  { key: "overtime", label: "ລ່ວງເວລາ (OT)", module: "hr", menus: ["/hr/attendance"], method: "POST", path: "/overtime/fetch",
    about: "Overtime of a month with hours by type and estimated pay, plus a per-person summary. params: period (YYYY-MM, required), employee_id?." },
  { key: "holidays", label: "ວັນພັກ", module: "hr", menus: null, method: "GET", path: "/holiday/fetch",
    about: "Company-wide holidays of a year: kind 1 official (government), kind 2 unofficial (announced by the company). params: year?." },
  { key: "payrolls", label: "ໃບເງິນເດືອນ", module: "hr", menus: ["/hr/payroll"], method: "POST", path: "/payroll/fetch",
    about: "Payroll runs (one per month) with status (1 draft, 3 sent to accounting, 2 paid), totals gross / deductions / net, no per-person lines. params: year?." },
  { key: "payroll_detail", label: "ລາຍລະອຽດເງິນເດືອນ", module: "hr", menus: ["/hr/payroll"], method: "GET", path: "/payroll/:id", base64Id: true,
    about: "One payroll run with a line per employee (basic, absence / late deductions, allowances, shift allowance, OT, extra shifts — extra_shift_pay for a second shift the same day: hourly wage × hours + that shift's allowance, not overtime —, bonus, social security, tax, other and advance deductions, net) and the paying account. Each line's allowance_items lists every allowance type (type_id) every welfare benefit (welfare_id, e.g. house rent, school fees) and every extra-pay item of the month (extra_id, e.g. surgery case fee, with an optional note) with its own amount; allowance_auto is their sum, allowance is the extra amount HR typed in. Always list these items one by one. params: id (payrolls _uuid)." },
  { key: "payroll_tax_report", label: "ລາຍງານອາກອນ ແລະ ປກສ", module: "hr", menus: ["/hr/payroll"], method: "POST", path: "/payroll/tax-report",
    about: "Salary income tax and social security per employee per month of a year (paid payrolls only). params: year." },
  { key: "payroll_settings", label: "ຕັ້ງຄ່າເງິນເດືອນ", module: "hr", menus: ["/hr/payroll"], method: "GET", path: "/payroll/setting",
    about: "Payroll settings: cut-off day, social security rates, income tax brackets, deductions for absence / lateness, advance limits." },
  { key: "salary_advances", label: "ເງິນເບີກລ່ວງໜ້າ", module: "hr", menus: ["/hr/payroll"], method: "POST", path: "/advance/fetch",
    about: "Salary advances (pending first) with status, amount, repaid and outstanding balance. params: status?, year?, employee_id?." },
  { key: "allowances", label: "ເງິນອຸດໜູນ", module: "hr", menus: ["/hr/payroll"], method: "GET", path: "/allowance/overview",
    about: "Allowance types and who receives what (by position and per person)." },
  { key: "welfare", label: "ສະຫວັດດີການ", module: "hr", menus: ["/hr/payroll"], method: "GET", path: "/welfare/overview",
    about: "Welfare benefits (house rent, children's school fees, spouse allowance, fuel, phone, meals…): the system-wide item list and each working employee's monthly amount per item (amounts keyed by item _uuid; missing = not received). Paid automatically in the monthly payroll." },
  { key: "extra_pay", label: "ລາຍໄດ້ເພີ່ມ", module: "hr", menus: ["/hr/payroll"], method: "GET", path: "/extra-pay/month",
    about: "Extra pay of one payroll month: items the company defined itself, optionally under a heading grp (e.g. ເງິນເຄສ: cases, packages, echo) with a usual unit price, and who got how many of each (entries keyed by item_id: price × qty = amount), entered by HR at month end. state per person: open, locked (payroll already submitted / paid), missing (not in the draft payroll). params: period? (YYYY-MM, default current)." },
  { key: "tasks", label: "ວຽກທີ່ມອບໝາຍ", module: "hr", menus: ["/hr/tasks"], method: "POST", path: "/task/fetch",
    about: "Assigned tasks with status (1 pending, 2 doing, 3 done), priority, assignees, due date, checklist progress, plus a summary (total, pending, doing, done, overdue). params: archived? (1 = archived only)." },
  { key: "meetings", label: "ການປະຊຸມ", module: "hr", menus: ["/hr/meetings"], method: "GET", path: "/meeting/fetch",
    about: "Every meeting of the company in a date range (default: last 30 to next 60 days, at most 1 year): title, date, time, room / place, chair, state (upcoming, due = planned time reached but nobody pressed open yet, live = opened and not closed, ended, cancelled), actual_start / actual_end (real times it was opened / closed; may be before or after the planned start_time / end_time), how many accepted / declined / have not answered, attended / late / absent / on leave, and minutes_status (1 draft, 2 waiting for the chair, 3 approved). Private meetings the user is not part of show only the time and attendance. The minutes text is not included: open the meetings window for it. params: from?, to? (YYYY-MM-DD)." },
  { key: "meeting_rooms", label: "ຫ້ອງປະຊຸມ", module: "hr", menus: ["/hr/meetings"], method: "GET", path: "/meeting/room",
    about: "Meeting rooms with branch and how many meetings are booked." },
  { key: "movements", label: "ການເຄື່ອນໄຫວພະນັກງານ", module: "hr", menus: ["/hr/movements"], method: "GET", path: "/movement/fetch",
    about: "Employee movements (promotion, transfer, salary change …) with status and effective date. params: status?, employee_id?." },
  { key: "system_users", label: "ຜູ້ໃຊ້ລະບົບ", module: "hr", menus: ["/hr"], method: "POST", path: "/user/fetch",
    about: "System user accounts (no passwords) with type, linked employee, active flag and create/update/delete rights." },

  // ---------------- ສິນເຊື່ອ
  { key: "credit_dashboard", label: "ພາບລວມສິນເຊື່ອ", module: "credit", menus: ["/credit/overview"], method: "GET", path: "/credit/dashboard",
    about: "Credit portfolio per currency: outstanding, contracts, customers, PAR 1/30/90, ageing, disbursed / collected / income in the range, 12 months, by product, most overdue. params: from?, to? (YYYY-MM-DD, default this month)." },
  { key: "credit_customers", label: "ລູກຄ້າສິນເຊື່ອ", module: "credit", menus: ["/credit/customers"], method: "GET", path: "/credit/customer",
    about: "Credit customers with active contracts, outstanding balance, overdue and pending applications." },
  { key: "credit_applications", label: "ຄຳຮ້ອງຂໍກູ້", module: "credit", menus: ["/credit/applications"], method: "GET", path: "/credit/application",
    about: "Loan applications with customer, product, amount and approval stage." },
  { key: "credit_contracts", label: "ສັນຍາສິນເຊື່ອ", module: "credit", menus: ["/credit/contracts"], method: "GET", path: "/credit/contract",
    about: "Credit contracts with balance, status and summary." },
  { key: "credit_contract_detail", label: "ລາຍລະອຽດສັນຍາ", module: "credit", menus: ["/credit/contracts"], method: "GET", path: "/credit/contract/:id",
    about: "One credit contract with schedule, payments and penalties. params: id (credit_contracts _uuid)." },
  { key: "credit_collections", label: "ຕິດຕາມໜີ້", module: "credit", menus: ["/credit/collections"], method: "GET", path: "/credit/collections",
    about: "Active contracts that are overdue (with days past due) or due today, unpaid penalties and latest follow-ups / promises to pay." },
  { key: "credit_calendar", label: "ປະຕິທິນນັດຊຳລະ", module: "credit", menus: ["/credit/collections"], method: "GET", path: "/credit/calendar",
    about: "Instalments due in a month with status paid / partial / overdue / upcoming. params: month? (YYYY-MM)." },
  { key: "credit_classification", label: "ຈັດຊັ້ນໜີ້", module: "credit", menus: ["/credit/classification"], method: "GET", path: "/credit/classification",
    about: "Loan classification A–E of a month, NPL ratio, provisions required / booked / to add. params: period? (YYYY-MM, default last month)." },
  { key: "credit_report", label: "ລາຍງານສິນເຊື່ອ", module: "credit", menus: ["/credit/reports"], method: "GET", path: "/credit/report/:type",
    about: "A credit report. params: type (portfolio, disbursements, collections, collaterals, officers, writeoffs, cancelled, waivers, restructures, income, due, autodebit, applications, followups, classes), from?, to? (YYYY-MM-DD)." },
  { key: "credit_products", label: "ຜະລິດຕະພັນສິນເຊື່ອ", module: "credit", menus: ["/credit/settings", "/credit/applications"], method: "GET", path: "/credit/product",
    about: "Credit products with rate, term, amount limits and rules." },

  // ---------------- CRM
  { key: "crm_summary", label: "ລາຍງານການຂາຍ CRM", module: "hr", menus: ["/crm/quotations"], method: "GET", path: "/crm/summary",
    about: "Quotation totals per status and currency, follow-ups due, 12-month win rate, per salesperson. params: scope? (mine | all)." },
  { key: "crm_quotes", label: "ໃບສະເໜີລາຄາ", module: "hr", menus: ["/crm/quotations"], method: "GET", path: "/crm/quote/fetch",
    about: "Quotations the user can see with status (1 draft, 2 following, 3 won, 4 lost, 5 on hold), customer, amount, next follow-up. params: scope? (mine | all), status?, partner_id?." },
  { key: "crm_quote_detail", label: "ລາຍລະອຽດໃບສະເໜີລາຄາ", module: "hr", menus: ["/crm/quotations"], method: "GET", path: "/crm/quote/:id", base64Id: true,
    about: "One quotation with lines, followers and the follow-up activity log. params: id (crm_quotes _uuid)." },

  // ---------------- ຂອງຂ້ອຍ (ບັນຊີທີ່ຜູກກັບພະນັກງານ)
  { key: "my_attendance", label: "ການເຂົ້າວຽກຂອງຂ້ອຍ", module: "hr", menus: null, method: "GET", path: "/attendance/me",
    about: "The user's own attendance of a month (only if the account is linked to an employee). params: month? (YYYY-MM)." },
  { key: "my_leaves", label: "ວັນລາຂອງຂ້ອຍ", module: "hr", menus: null, method: "GET", path: "/leave/me",
    about: "The user's own leave requests of a year, approved days, and days left per leave type (linked accounts only). params: year?." },
  { key: "my_payslips", label: "ເງິນເດືອນຂອງຂ້ອຍ", module: "hr", menus: null, method: "GET", path: "/payroll/me",
    about: "The user's own paid payslips, newest first (linked accounts only). Each payslip's allowance_items lists every allowance type, welfare benefit (welfare_id) and extra-pay item of the month (extra_id, heading grp, price × qty = amount) with its own amount: list them one by one. params: year?." },
  { key: "my_meetings", label: "ປະຊຸມຂອງຂ້ອຍ", module: "hr", menus: null, method: "GET", path: "/meeting/me",
    about: "Meetings the user chairs, takes minutes for, created or is invited to (linked accounts only), with needs = what is waiting for the user (rsvp answer the invitation, start open the meeting, minutes write the minutes, approve approve them, ack confirm having read them). params: from?, to? (YYYY-MM-DD)." },
  { key: "my_tasks", label: "ວຽກຂອງຂ້ອຍ", module: "hr", menus: null, method: "GET", path: "/task/me",
    about: "Tasks assigned to the user (open first) with checklist items (linked accounts only)." },
];

export const sourceOf = (key: unknown) => AI_SOURCES.find((source) => source.key === key) ?? null;

/** ລາຍການສຳລັບຄຳອະທິບາຍເຄື່ອງມື */
export const SOURCE_DOCS = AI_SOURCES.map((s) => `- ${s.key}: ${s.about}`).join("\n");
