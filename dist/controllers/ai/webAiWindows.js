"use strict";
/**
 * ໜ້າຕ່າງ (ແລະ ແຖບຊ້າຍ) ທີ່ຜູ້ຊ່ວຍ AI ເປີດໃຫ້ໄດ້ — id ກົງກັບ ShortcutId ຂອງໜ້າເວັບ (bansi DesktopShared),
 * tabs ກົງກັບ key ຂອງ SidebarPopup.ts, ຊື່ເປັນພາສາລາວຈາກ lao-dict (ສ້າງຈາກໄຟລ໌ຂອງເວັບ — ເພີ່ມໜ້າຕ່າງ / ແຖບໃໝ່ ຕ້ອງເພີ່ມຢູ່ນີ້ນຳ).
 * path = ເມນູ (tbl_menu) ທີ່ຕ້ອງມີສິດເປີດ; rail = id ຂອງແຖບຊ້າຍ ເມື່ອບໍ່ຄືກັບ id ຂອງໜ້າຕ່າງ.
 * ລາຍການນີ້ຄົງທີ່ — ຢູ່ໃນຄຳອະທິບາຍເຄື່ອງມື (cache ຂ້າມຄຳຖາມ)
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.WINDOW_DOCS = exports.windowOf = exports.AI_WINDOWS = void 0;
exports.AI_WINDOWS = [
    { id: "journal", path: "/account/journal", name: "ບັນທຶກບັນຊີປະຈຳວັນ", tabs: { overview: "ພາບລວມລາຍຮັບ-ລາຍຈ່າຍ", income: "ລາຍຮັບ", expense: "ລາຍຈ່າຍ", recurring: "ລາຍຈ່າຍປະຈຳ", salaryPay: "ຈ່າຍເງິນເດືອນ", advancePay: "ເງິນເບີກ / ຮັບຄືນ", budgetPay: "ສະເໜີງົບ (ຈ່າຍ / ກວດໃບບິນ)", generalEntry: "ບັນທຶກທົ່ວໄປ", journalBook: "ສະໝຸດລາຍວັນ", incomeReport: "ລາຍງານລາຍຮັບ", expenseReport: "ລາຍງານລາຍຈ່າຍ" } },
    { id: "chartOfAccounts", path: "/account/chart", name: "ຜັງບັນຊີ", rail: "chart", tabs: { chart: "ຜັງບັນຊີ", mapping: "ຜູກບັນຊີ", setup: "ການເປີດໃຊ້" } },
    { id: "generalLedger", path: "/account/ledger", name: "ປຶ້ມບັນຊີໃຫຍ່" },
    { id: "cashBank", path: "/account/cash-bank", name: "ເງິນສົດ ແລະ ທະນາຄານ" },
    { id: "receivables", path: "/account/receivable", name: "ລູກໜີ້", rail: "arap-1", tabs: { overview: "ພາບລວມ", docs: "ໃບແຈ້ງໜີ້", payments: "ຮັບຊຳລະ", partners: "ລູກຄ້າ", aging: "ອາຍຸໜີ້" } },
    { id: "payables", path: "/account/payable", name: "ເຈົ້າໜີ້", rail: "arap-2", tabs: { overview: "ພາບລວມ", docs: "ໃບບິນຜູ້ສະໜອງ", payments: "ຈ່າຍຊຳລະ", partners: "ຜູ້ສະໜອງ", aging: "ອາຍຸໜີ້" } },
    { id: "trialBalance", path: "/account/trial-balance", name: "ງົບທົດລອງ" },
    { id: "financialStatements", path: "/account/statements", name: "ລາຍງານການເງິນ", rail: "statements", tabs: { profitLoss: "ໃບລາຍງານຜົນດຳເນີນງານ", cashFlow: "ໃບລາຍງານກະແສເງິນສົດ", balanceSheet: "ໃບສະຫຼຸບຊັບສົມບັດ", equity: "ໃບລາຍງານການປ່ຽນແປງທຶນ", notes: "ບົດອະທິບາຍງົບການເງິນ", vat: "ລາຍງານອາກອນມູນຄ່າເພີ່ມ" } },
    { id: "budget", path: "/account/budget", name: "ງົບປະມານ", tabs: { overview: "ຕິດຕາມງົບ", monthly: "ລາຍເດືອນ" } },
    { id: "fixedAssets", path: "/account/fixed-assets", name: "ຊັບສົມບັດຄົງທີ່", tabs: { register: "ທະບຽນຊັບສົມບັດ", depreciation: "ຄ່າຫຼຸ້ຍຫ້ຽນ", schedule: "ຕາຕະລາງຊັບສົມບັດຄົງທີ່" } },
    { id: "closing", path: "/account/closing", name: "ປິດງວດບັນຊີ", tabs: { periodClose: "ປິດງວດປະຈຳເດືອນ", bankRec: "ກະທົບຍອດທະນາຄານ", fxReval: "ປັບມູນຄ່າເງິນຕາຕ່າງປະເທດ", taxPayment: "ນຳສົ່ງອາກອນ", profitTax: "ອາກອນກຳໄລ", withholding: "ອາກອນຫັກ ນ ທີ່ຈ່າຍ" } },
    { id: "loans", path: "/account/loans", name: "ເງິນກູ້", tabs: { borrowed: "ເງິນກູ້ຢືມ", lent: "ເງິນໃຫ້ກູ້", accrual: "ດອກເບ້ຍຄ້າງ" } },
    { id: "creditOverview", path: "/credit/overview", name: "ພາບລວມສິນເຊື່ອ" },
    { id: "creditCustomers", path: "/credit/customers", name: "ລູກຄ້າສິນເຊື່ອ" },
    { id: "creditApplications", path: "/credit/applications", name: "ຄຳຮ້ອງຂໍກູ້" },
    { id: "creditContracts", path: "/credit/contracts", name: "ສັນຍາສິນເຊື່ອ" },
    { id: "creditCollections", path: "/credit/collections", name: "ຕິດຕາມໜີ້ ແລະ ຮັບຊຳລະ" },
    { id: "creditClassification", path: "/credit/classification", name: "ຈັດຊັ້ນໜີ້ ແລະ ເງິນແຮ" },
    { id: "creditReports", path: "/credit/reports", name: "ລາຍງານສິນເຊື່ອ", tabs: { portfolio: "ພອດໂຟລິໂອ", aging: "ຕາມອາຍຸໜີ້", byProduct: "ຕາມຜະລິດຕະພັນ", byOfficer: "ຕາມພະນັກງານສິນເຊື່ອ", officers: "ຜົນງານພະນັກງານສິນເຊື່ອ", byClass: "ຕາມຊັ້ນໜີ້", classes: "ປະຫວັດຈັດຊັ້ນໜີ້", disbursements: "ການປ່ອຍກູ້", collections: "ການຮັບຊຳລະ", due: "ກຳນົດເກັບເງິນ", autoDebit: "ລາຍການຕັດບັນຊີອັດຕະໂນມັດ", applications: "ຄຳຮ້ອງ ແລະ ການອະນຸມັດ", income: "ລາຍຮັບ ແລະ ກຳໄລ ລາຍເດືອນ", cancelled: "ລາຍການທີ່ຍົກເລີກ", waivers: "ການຍົກເວັ້ນຄ່າປັບ", restructures: "ການປັບໂຄງສ້າງ", writeoffs: "ໜີ້ສູນ", collaterals: "ທະບຽນຫຼັກຊັບ", followups: "ບັນທຶກການຕິດຕາມ" } },
    { id: "creditSettings", path: "/credit/settings", name: "ຕັ້ງຄ່າສິນເຊື່ອ", tabs: { products: "ຜະລິດຕະພັນສິນເຊື່ອ", rules: "ການຈັດຊັ້ນໜີ້" } },
    { id: "crmQuotes", path: "/crm/quotations", name: "ໃບສະເໜີລາຄາ" },
    { id: "employees", path: "/hr/employees", name: "ພະນັກງານ" },
    { id: "movements", path: "/hr/movements", name: "ການເຄື່ອນໄຫວພະນັກງານ" },
    { id: "budgetRequests", path: "/hr/budget-requests", name: "ສະເໜີງົບ" },
    { id: "tasks", path: "/hr/tasks", name: "ມອບໝາຍວຽກ" },
    { id: "meetings", path: "/hr/meetings", name: "ການປະຊຸມ" },
    { id: "hr", path: "/hr", name: "ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ", tabs: { users: "ຜູ້ໃຊ້ລະບົບ", appRelease: "ອັບເດດແອັບພະນັກງານ", auditLog: "ປະຫວັດການແກ້ໄຂ", company: "ຂໍ້ມູນບໍລິສັດ", branches: "ສາຂາ", shifts: "ກະເຮັດວຽກ", departments: "ພະແນກ", positions: "ຕຳແໜ່ງ", empOptions: "ຕົວເລືອກຂໍ້ມູນພະນັກງານ", skills: "ທັກສະ", orgChart: "ໂຄງຮ່າງການຈັດຕັ້ງ", currency: "ສະກຸນເງິນ ແລະ ອັດຕາແລກປ່ຽນ (ສະເພາະບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ)", bankAccount: "ທະນາຄານ (ສະເພາະບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ)", menuLock: "ລະຫັດຜ່ານເມນູ (ສະເພາະບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ)" } },
    { id: "attendance", path: "/hr/attendance", name: "ການເຂົ້າ-ອອກວຽກ", tabs: { daily: "ລາຍວັນ", monthly: "ລາຍເດືອນ", leaves: "ຄຳຂໍລາພັກ", corrections: "ແຈ້ງລືມສະແກນ", overtime: "ລ່ວງເວລາ (OT)", roster: "ຕາຕະລາງກະ", holidays: "ວັນພັກ", leaveTypes: "ປະເພດການລາພັກ", attendanceModes: "ຍົກເວັ້ນລາຍຄົນ" } },
    { id: "payroll", path: "/hr/payroll", name: "ເງິນເດືອນ", tabs: { runs: "ໃບເງິນເດືອນ", allowances: "ເງິນອຸດໜູນ", welfare: "ສະຫວັດດີການ", extraPay: "ລາຍໄດ້ເພີ່ມ", advances: "ເງິນເບີກລ່ວງໜ້າ", taxReport: "ລາຍງານອາກອນ ແລະ ປກສ", settings: "ຕັ້ງຄ່າເງິນເດືອນ" } },
    { id: "calendar", path: "/calendar", name: "ປະຕິທິນ" },
    { id: "myWork", path: "/me/work", name: "ການເຂົ້າວຽກຂອງຂ້ອຍ", tabs: { today: "ມື້ນີ້", attendance: "ເຂົ້າ-ອອກວຽກ", leaves: "ລາພັກ", corrections: "ແຈ້ງລືມສະແກນ" } },
    { id: "myPay", path: "/me/pay", name: "ເງິນເດືອນຂອງຂ້ອຍ", tabs: { pay: "ເງິນເດືອນ ແລະ ສະລິບ", advances: "ເບີກເງິນລ່ວງໜ້າ" } },
    { id: "myTasks", path: "/me/tasks", name: "ວຽກຂອງຂ້ອຍ", tabs: { tasks: "ວຽກທີ່ໄດ້ຮັບ", assigned: "ວຽກທີ່ຂ້ອຍມອບໝາຍ", meetings: "ປະຊຸມຂອງຂ້ອຍ", workplans: "ແຜນວຽກ", notes: "ໂນດ" } },
    { id: "myTeam", path: "/me/team", name: "ທີມ ແລະ ອະນຸມັດ", tabs: { approvals: "ອະນຸມັດຄຳຂໍ", team: "ທີມງານ" } },
    { id: "myChat", path: "/me/chat", name: "ແຊັດ" },
    { id: "myInbox", path: "/me/inbox", name: "ແຈ້ງເຕືອນຂອງຂ້ອຍ", tabs: { notifications: "ແຈ້ງເຕືອນ" } },
    { id: "settings", path: "/account/setting", name: "ຕັ້ງຄ່າບັນຊີ", tabs: { general: "ຕັ້ງຄ່າທົ່ວໄປ", fiscalYear: "ປີການເງິນ ແລະ ງວດບັນຊີ", currency: "ສະກຸນເງິນ ແລະ ອັດຕາແລກປ່ຽນ", accountClass: "ໝວດບັນຊີ", accountType: "ປະເພດບັນຊີ", openingBalance: "ຍອດຍົກມາ", incomeType: "ປະເພດລາຍຮັບ", expenseType: "ປະເພດລາຍຈ່າຍ", bankAccount: "ບັນຊີທະນາຄານ", paymentMethod: "ວິທີຊຳລະເງິນ", journalType: "ປະເພດປຶ້ມບັນຊີ", docNumbering: "ເລກທີເອກະສານ", tax: "ອາກອນ", menuLock: "ລະຫັດຜ່ານເມນູ" } },
];
const windowOf = (id) => exports.AI_WINDOWS.find((window) => window.id === id);
exports.windowOf = windowOf;
/** ສຳລັບຄຳອະທິບາຍເຄື່ອງມື open_window */
exports.WINDOW_DOCS = exports.AI_WINDOWS.map((window) => {
    const tabs = window.tabs ? ` — tabs: ${Object.entries(window.tabs).map(([key, name]) => `${key} (${name})`).join(", ")}` : "";
    return `- ${window.id}: ${window.name}${tabs}`;
}).join("\n");
