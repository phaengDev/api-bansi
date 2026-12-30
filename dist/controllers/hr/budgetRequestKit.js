"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.staffActions = exports.myActions = exports.notifyPayers = exports.notifyProposer = exports.summaryLine = exports.addLog = exports.actorName = exports.fileOfLink = exports.fileLinkOf = exports.sendBudgetFile = exports.replaceFiles = exports.discardUploads = exports.uploadedFiles = exports.itemsForExpense = exports.parseActual = exports.parsePlan = exports.budgetOf = exports.logsOf = exports.presentRequests = exports.partsInclude = exports.personInclude = exports.canPropose = exports.readSetting = exports.canOpenBudget = exports.canPayBudget = exports.budgetApprover = exports.leftOver = exports.amountDecimals = exports.numberOf = exports.fxOf = exports.dayText = exports.textOf = exports.statusOf = exports.n = exports.stateOf = exports.KIND_NAMES = exports.BUDGET_MENU = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const crypto_1 = require("crypto");
const moment_1 = __importDefault(require("moment"));
const budgetRequest_1 = require("../../models/budgetRequest");
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const financeSubCategory_1 = __importDefault(require("../../models/financeSubCategory"));
const typeIncomeModel_1 = __importDefault(require("../../models/typeIncomeModel"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const jwtConfig_1 = require("../../config/jwtConfig");
const tenant_1 = require("../../utils/tenant");
const session_1 = require("../../queries/session");
const group_1 = require("../../queries/group");
const users_1 = require("../../queries/users");
const accountingAccess_1 = require("../../middleware/accountingAccess");
const menuAccess_1 = require("../../middleware/menuAccess");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const budgetController_1 = require("../bansi/budgetController");
const accountingDesk_1 = require("./accountingDesk");
const approvers_1 = require("./approvers");
const hrHelpers_1 = require("./hrHelpers");
const notificationController_1 = require("./notificationController");
const payCurrency_1 = require("./payCurrency");
const workCalendar_1 = require("./workCalendar");
/**
 * ສ່ວນກາງຂອງ ສະເໜີງົບ (budgetRequestController = ຜູ້ສະເໜີ + ຜູ້ອະນຸມັດ + HR, budgetRequestMoney = ບັນຊີ, budgetRequestDirect = ຈ່າຍໃຫ້ຮ້ານ):
 * ສິດ, ອ່ານ / ສະແດງໃບ, ລາຍການ, ໄຟລ໌, ເສັ້ນທາງ ແລະ ແຈ້ງເຕືອນ
 */
exports.BUDGET_MENU = "/hr/budget-requests";
exports.KIND_NAMES = { event: "ຈັດງານ", purchase: "ຈັດຊື້", other: "ອື່ນໆ" };
/** ສະຖານະເປັນຄຳ — ໜ້າເວັບ ແລະ app ໃຊ້ຄຳນີ້ (ບໍ່ໃຊ້ເລກ) */
const STATES = {
    [budgetRequest_1.BR_PENDING]: "pending", [budgetRequest_1.BR_APPROVED]: "approved", [budgetRequest_1.BR_REJECTED]: "rejected", [budgetRequest_1.BR_CANCELLED]: "cancelled", [budgetRequest_1.BR_PAID]: "paid",
    [budgetRequest_1.BR_SETTLING]: "settling", [budgetRequest_1.BR_DONE]: "done", [budgetRequest_1.BR_RETURNED]: "returned", [budgetRequest_1.BR_DRAFT]: "draft", [budgetRequest_1.BR_OVER]: "over",
};
const stateOf = (status) => STATES[Number(status)] ?? "cancelled";
exports.stateOf = stateOf;
const n = (value) => Number(value) || 0;
exports.n = n;
const statusOf = (row) => Number(row.status);
exports.statusOf = statusOf;
const textOf = (value, max = 255) => String(value ?? "").trim().slice(0, max) || null;
exports.textOf = textOf;
const dayText = (date) => (0, moment_1.default)(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
exports.dayText = dayText;
const fxOf = (row) => (0, payCurrency_1.currencyFx)(row.currency_id);
exports.fxOf = fxOf;
const numberOf = (id) => `BR-${String(id).padStart(5, "0")}`;
exports.numberOf = numberOf;
/** ທົດສະນິຍົມຂອງຍອດເງິນ: ຍອດບັນຊີເງິນຄັງເກັບເປັນຈຳນວນເຕັມທຸກສະກຸນ (ຄືກັບລາຍຈ່າຍ) — ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ ໃຊ້ຕາມສະກຸນ */
const amountDecimals = async (fx) => ((await (0, accountingAccess_1.companyHasAccounting)()) ? 0 : fx.decimals);
exports.amountDecimals = amountDecimals;
/** ເງິນເຫຼືອ (+) / ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ (−) */
const leftOver = (row) => (0, payCurrency_1.roundMoney)((0, exports.n)(row.paid_amount) - (0, exports.n)(row.actual), 2);
exports.leftOver = leftOver;
// ================= ສິດ
/** ບັນຊີຜູ້ໃຊ້ທີ່ login ມີສິດອະນຸມັດງົບບໍ (approve_budget) */
const budgetApprover = async (req) => {
    const user = await (0, session_1.activeAccount)((0, bansiHelpers_1.actorOf)(req));
    return user && Number(user.approve_budget) === 1 ? user : null;
};
exports.budgetApprover = budgetApprover;
/** ຜູ້ຈ່າຍເງິນ: ບໍລິສັດມີໂມດູນບັນຊີ = ຝ່າຍບັນຊີ, ບໍ່ມີ = HR (ເມນູສະເໜີງົບ) */
const canPayBudget = async (req) => ((await (0, accountingAccess_1.companyHasAccounting)()) ? (0, accountingAccess_1.isAccounting)(req) : (0, menuAccess_1.hasMenu)(req, exports.BUDGET_MENU));
exports.canPayBudget = canPayBudget;
/** ເປີດເບິ່ງໃບຂອງທຸກຄົນໄດ້: HR (ເມນູ), ບັນຊີ, ຜູ້ມີສິດອະນຸມັດ */
const canOpenBudget = async (req) => (await (0, menuAccess_1.hasMenu)(req, exports.BUDGET_MENU)) || (await (0, accountingAccess_1.isAccounting)(req)) || !!(await (0, exports.budgetApprover)(req));
exports.canOpenBudget = canOpenBudget;
/** ລາຍການລະຫັດພະນັກງານທີ່ເກັບເປັນ JSON */
const idsOf = (raw) => {
    try {
        const list = JSON.parse(raw ?? "[]");
        return Array.isArray(list) ? list.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [];
    }
    catch {
        return [];
    }
};
const readSetting = async () => {
    const row = await budgetRequest_1.BudgetRequestSetting.findOne({ order: [["_uuid", "ASC"]] });
    return { row, extra_ids: idsOf(row?.extra_ids), blocked_ids: idsOf(row?.blocked_ids), settle_days: row ? Number(row.settle_days) : 7 };
};
exports.readSetting = readSetting;
/** ສະເໜີງົບໄດ້: ຫົວໜ້າ (ມີລູກທີມໃນໂຄງຮ່າງ) ຫຼື ຄົນທີ່ HR ເພີ່ມ — ຍົກເວັ້ນຄົນທີ່ HR ປິດສິດ */
const canPropose = async (employeeId) => {
    const { extra_ids, blocked_ids } = await (0, exports.readSetting)();
    if (blocked_ids.includes(employeeId))
        return false;
    if (extra_ids.includes(employeeId))
        return true;
    return !!(await (0, tenant_1.acrossBranches)(() => employee_1.default.findOne({ where: { reports_to_id: employeeId, work_status: workCalendar_1.WORKING }, attributes: ["_uuid"] })));
};
exports.canPropose = canPropose;
// ================= ອ່ານ ແລະ ສະແດງ
exports.personInclude = {
    model: employee_1.default,
    as: "employee",
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status"],
    include: [
        { model: department_1.default, as: "department", attributes: ["depart_name"] },
        { model: position_1.default, as: "position", attributes: ["position_name"] },
    ],
};
exports.partsInclude = [{ model: budgetRequest_1.BudgetRequestItem, as: "items" }, { model: budgetRequest_1.BudgetRequestFile, as: "files" }];
const fileJson = (f) => ({ _uuid: f._uuid, original_name: f.original_name, mime_type: f.mime_type, file_size: Number(f.file_size) || 0 });
const itemJson = (item) => ({
    _uuid: item._uuid, name: item.name, quantity: (0, exports.n)(item.quantity), unit: item.unit, unit_price: (0, exports.n)(item.unit_price), amount: (0, exports.n)(item.amount),
    actual: item.actual === null || item.actual === undefined ? null : (0, exports.n)(item.actual), extra: Number(item.extra) === 1,
});
/** ລາຍການລາຍຈ່າຍ (+ ປະເພດ) ຂອງຫຼາຍໃບ ໃນ query ດຽວ */
const subsOf = async (rows) => {
    const ids = [...new Set(rows.map((r) => Number(r.sub_category_id)).filter(Boolean))];
    const subs = ids.length
        ? await financeSubCategory_1.default.findAll({ where: { _uuid: ids }, include: [{ model: typeIncomeModel_1.default, as: "category", attributes: ["_uuid", "type_name"] }] })
        : [];
    const byId = new Map(subs.map((s) => [Number(s._uuid), { _uuid: Number(s._uuid), name: s.name, category_id: Number(s.category_id), category: (s.category?.type_name ?? "") }]));
    return (id) => byId.get(Number(id)) ?? null;
};
/** ສະກຸນຂອງໃບ + ທົດສະນິຍົມທີ່ຍອດເງິນຖືກປັດ (ຟອມຄິດລວມໃຫ້ຕົງກັບ server) */
const moneyOf = async (row, books) => {
    const fx = await (0, exports.fxOf)(row);
    return { currency: (0, payCurrency_1.fxJson)(fx), amount_decimals: books ? 0 : fx.decimals };
};
/** ໃບ → ຂໍ້ມູນສຳລັບໜ້າຈໍ (ເວັບ ແລະ app ໃຊ້ຮູບແບບດຽວ) */
const presentRequests = async (rows) => {
    const plain = rows.map((row) => row.get({ plain: true }));
    const [subOf, reviewer, accountOf] = await Promise.all([
        subsOf(plain),
        reviewerNamesOf(plain),
        (0, group_1.rowsById)(treasuryAcount_1.default, plain.map((r) => r.account_id), ["acountName"]),
    ]);
    const today = (0, workCalendar_1.todayLao)();
    const books = await (0, accountingAccess_1.companyHasAccounting)();
    return Promise.all(plain.map(async (r) => {
        const e = r.employee;
        const status = Number(r.status);
        const paid = [budgetRequest_1.BR_PAID, budgetRequest_1.BR_SETTLING, budgetRequest_1.BR_OVER, budgetRequest_1.BR_DONE].includes(status);
        const settled = [budgetRequest_1.BR_SETTLING, budgetRequest_1.BR_OVER, budgetRequest_1.BR_DONE].includes(status);
        return {
            _uuid: r._uuid,
            number: r.number,
            state: (0, exports.stateOf)(status),
            kind: r.kind,
            title: r.title,
            reason: r.reason,
            needed_date: r.needed_date,
            ...(await moneyOf(r, books)),
            amount: (0, exports.n)(r.amount),
            sub: subOf(r.sub_category_id),
            submitted_at: r.submittedAt,
            created_at: r.createdAt,
            review_note: r.review_note,
            reviewer: reviewer(r.reviewedbyid),
            reviewed_at: r.reviewedAt,
            pay_mode: r.pay_mode === null ? null : Number(r.pay_mode),
            pay_date: r.pay_date,
            account_id: r.account_id,
            account: accountOf(r.account_id)?.acountName ?? null,
            paid_amount: paid ? (0, exports.n)(r.paid_amount) : null,
            settle_due: r.settle_due,
            overdue: status === budgetRequest_1.BR_PAID && !!r.settle_due && String(r.settle_due) < today,
            actual: settled ? (0, exports.n)(r.actual) : null,
            left: settled ? (0, exports.leftOver)(r) : null,
            settle_note: r.settle_note,
            settled_at: r.settledAt,
            confirm_date: r.confirm_date,
            expense_id: r.expense_id,
            ...(r.items ? { items: [...r.items].sort((a, b) => a.line_no - b.line_no || a._uuid - b._uuid).map(itemJson) } : {}),
            ...(r.files ? {
                quotes: r.files.filter((f) => Number(f.kind) === budgetRequest_1.FILE_QUOTE).map(fileJson),
                receipts: r.files.filter((f) => Number(f.kind) === budgetRequest_1.FILE_RECEIPT).map(fileJson),
            } : {}),
            ...(e ? {
                employee: {
                    _uuid: e._uuid, emp_code: e.emp_code, name: (0, approvers_1.fullName)(e), profile_url: (0, hrHelpers_1.profileUrl)(e.profile), working: Number(e.work_status) === workCalendar_1.WORKING,
                    department: e.department?.depart_name ?? null, position: e.position?.position_name ?? null, branch_id: e.branch_id ?? null,
                },
            } : {}),
        };
    }));
};
exports.presentRequests = presentRequests;
/** ຊື່ຜູ້ອະນຸມັດ: ພະນັກງານທີ່ຜູກ, ບໍ່ຜູກ = ຊື່ບັນຊີ */
const reviewerNamesOf = async (rows) => {
    const ids = [...new Set(rows.map((r) => Number(r.reviewedbyid)).filter(Boolean))];
    if (!ids.length)
        return () => null;
    const [users, nameOf] = await Promise.all([
        (0, tenant_1.acrossBranches)(() => userModel_1.default.findAll({
            where: { user_uuid: ids }, attributes: ["user_uuid"], include: [{ model: employee_1.default, as: "employee", attributes: ["first_name", "last_name"] }],
        })),
        (0, users_1.userNames)(ids),
    ]);
    const people = new Map(users.map((u) => [Number(u.user_uuid), (0, approvers_1.fullName)(u.employee)]));
    return (id) => (people.get(Number(id)) || nameOf(id));
};
const logsOf = async (requestId) => (await budgetRequest_1.BudgetRequestLog.findAll({ where: { request_id: requestId }, order: [["_uuid", "ASC"]], raw: true }))
    .map((l) => ({ _uuid: l._uuid, action: l.action, note: l.note, actor: l.actor_name, at: l.createdAt }));
exports.logsOf = logsOf;
/** ງົບປະມານຂອງລາຍການລາຍຈ່າຍໃນໃບ (ໃຊ້ແລ້ວ, ຈອງ, ເຫຼືອຫຼັງໃບນີ້) — ບໍລິສັດບໍ່ມີໂມດູນບັນຊີ ຫຼື ບໍ່ໄດ້ເລືອກລາຍການ = null */
const budgetOf = async (row) => {
    if (!row.sub_category_id || !(await (0, accountingAccess_1.companyHasAccounting)()))
        return null;
    const sub = await financeSubCategory_1.default.findByPk(row.sub_category_id, { attributes: ["_uuid", "category_id"], raw: true });
    if (!sub)
        return null;
    return (0, budgetController_1.budgetStateOf)({
        categoryId: Number(sub.category_id), subId: Number(sub._uuid), date: row.needed_date ?? (0, workCalendar_1.todayLao)(),
        amount: (0, exports.statusOf)(row) === budgetRequest_1.BR_OVER ? (0, exports.n)(row.actual) : (0, exports.n)(row.amount), currencyId: row.currency_id, excludeRequestId: row._uuid,
    });
};
exports.budgetOf = budgetOf;
// ================= ລາຍການ ແລະ ໄຟລ໌
const MAX_ITEMS = 100;
/** ຂອບເຂດຂອງ DECIMAL(16,2) */
const MAX_TOTAL = 9999999999999;
const jsonList = (raw) => {
    try {
        const list = typeof raw === "string" ? JSON.parse(raw) : raw ?? [];
        return Array.isArray(list) ? list : null;
    }
    catch {
        return null;
    }
};
/** ລາຍການແຜນ [{ name, quantity, unit?, unit_price }] — ລະບົບຄິດລວມເອງ */
const parsePlan = (raw, decimals) => {
    const list = jsonList(raw);
    if (!list)
        return { error: "ຂໍ້ມູນລາຍການບໍ່ຖືກຕ້ອງ" };
    if (list.length > MAX_ITEMS)
        return { error: `ລາຍການຫຼາຍເກີນ ${MAX_ITEMS} ແຖວ` };
    const items = [];
    for (const [index, row] of list.entries()) {
        const no = index + 1;
        const name = (0, exports.textOf)(row?.name);
        const quantity = Math.round(Number(row?.quantity) * 1000) / 1000;
        const price = (0, payCurrency_1.roundMoney)(row?.unit_price, 2);
        if (!name)
            return { error: `ລາຍການທີ ${no}: ກະລຸນາປ້ອນຊື່ລາຍການ` };
        if (!Number.isFinite(quantity) || quantity <= 0)
            return { error: `ລາຍການທີ ${no}: ຈຳນວນຕ້ອງຫຼາຍກວ່າ 0` };
        if (!Number.isFinite(Number(row?.unit_price)) || price < 0)
            return { error: `ລາຍການທີ ${no}: ລາຄາບໍ່ຖືກຕ້ອງ` };
        items.push({ name, quantity, unit: (0, exports.textOf)(row?.unit, 50), unit_price: price, amount: (0, payCurrency_1.roundMoney)(quantity * price, decimals) });
    }
    const total = (0, payCurrency_1.roundMoney)(items.reduce((sum, item) => sum + item.amount, 0), 2);
    if (total > MAX_TOTAL)
        return { error: "ຍອດລວມໃຫຍ່ເກີນກຳນົດ" };
    return { items, total };
};
exports.parsePlan = parsePlan;
/**
 * ລາຍການໃຊ້ຈິງຕອນສະຫຼຸບ: [{ _uuid, actual }] ຂອງລາຍການໃນແຜນ (ບໍ່ສົ່ງ = 0) + [{ name, actual }] ລາຍການທີ່ເພີ່ມ
 */
const parseActual = (raw, plan, decimals) => {
    const list = jsonList(raw);
    if (!list || !list.length)
        return { error: "ກະລຸນາປ້ອນຍອດທີ່ໃຊ້ຈິງ" };
    if (list.length > MAX_ITEMS)
        return { error: `ລາຍການຫຼາຍເກີນ ${MAX_ITEMS} ແຖວ` };
    const actual = new Map();
    const extras = [];
    for (const row of list) {
        const value = Number(row?.actual);
        if (!Number.isFinite(value) || value < 0)
            return { error: "ຍອດໃຊ້ຈິງບໍ່ຖືກຕ້ອງ" };
        const amount = (0, payCurrency_1.roundMoney)(value, decimals);
        const item = plan.find((p) => p._uuid === Number(row?._uuid) && Number(p.extra) === 0);
        if (item) {
            actual.set(item._uuid, amount);
            continue;
        }
        const name = (0, exports.textOf)(row?.name);
        if (!name && !amount)
            continue;
        if (!name)
            return { error: "ກະລຸນາປ້ອນຊື່ຂອງລາຍການທີ່ເພີ່ມ" };
        extras.push({ name, actual: amount });
    }
    const total = (0, payCurrency_1.roundMoney)([...actual.values(), ...extras.map((e) => e.actual)].reduce((sum, v) => sum + v, 0), 2);
    if (total > MAX_TOTAL)
        return { error: "ຍອດລວມໃຫຍ່ເກີນກຳນົດ" };
    return { actual, extras, total };
};
exports.parseActual = parseActual;
/** ລາຍການໃຊ້ຈິງ → ລາຍການຂອງລາຍຈ່າຍ (ຈຳນວນ × ລາຄາ ຫານບໍ່ລົງ = ໃສ່ຈຳນວນໄວ້ໃນຊື່); ທີ່ບໍ່ໄດ້ໃຊ້ (0) ບໍ່ເອົາ */
const itemsForExpense = (items) => items.filter((item) => (0, exports.n)(item.actual) > 0).map((item) => {
    const amount = (0, payCurrency_1.roundMoney)(item.actual, 2);
    const quantity = (0, exports.n)(item.quantity) || 1;
    const price = (0, payCurrency_1.roundMoney)(amount / quantity, 2);
    if ((0, payCurrency_1.roundMoney)(price * quantity, 2) === amount)
        return { item_name: item.name, quantity, unit: item.unit, unit_price: price, amount };
    return { item_name: `${item.name} × ${quantity}${item.unit ? ` ${item.unit}` : ""}`.slice(0, 255), quantity: 1, unit: null, unit_price: amount, amount };
});
exports.itemsForExpense = itemsForExpense;
const uploadedFiles = (req) => req.files ?? [];
exports.uploadedFiles = uploadedFiles;
/** ການບັນທຶກລົ້ມ — ລຶບໄຟລ໌ທີ່ multer ບັນທຶກໄວ້ແລ້ວ */
const discardUploads = (req) => (0, exports.uploadedFiles)(req).forEach((f) => (0, hrHelpers_1.removeQuietly)(f.path));
exports.discardUploads = discardUploads;
/**
 * ເອົາໄຟລ໌ໃໝ່ເຂົ້າ ແລະ ເອົາໄຟລ໌ເກົ່າທີ່ບໍ່ຢູ່ໃນ keep ອອກ (keep ບໍ່ສົ່ງ = ເກັບໝົດ) — ຄືນຟັງຊັນລຶບໄຟລ໌ໃນເຄື່ອງ (ເອີ້ນຫຼັງ commit)
 */
const replaceFiles = async (requestId, kind, keepRaw, req, t) => {
    const current = await budgetRequest_1.BudgetRequestFile.findAll({ where: { request_id: requestId, kind }, transaction: t });
    const keep = keepRaw === undefined ? null : jsonList(keepRaw)?.map(Number) ?? [];
    const removed = keep ? current.filter((f) => !keep.includes(f._uuid)) : [];
    const added = (0, exports.uploadedFiles)(req);
    if (current.length - removed.length + added.length > hrHelpers_1.MAX_BUDGET_FILES)
        return { error: `ແນບໄດ້ສູງສຸດ ${hrHelpers_1.MAX_BUDGET_FILES} ໄຟລ໌` };
    if (removed.length)
        await budgetRequest_1.BudgetRequestFile.destroy({ where: { _uuid: removed.map((f) => f._uuid) }, transaction: t });
    if (added.length) {
        await budgetRequest_1.BudgetRequestFile.bulkCreate(added.map((f) => ({
            request_id: requestId, kind, file_name: f.filename, original_name: (0, hrHelpers_1.originalNameOf)(f).slice(0, 255), mime_type: f.mimetype?.slice(0, 100) ?? null, file_size: f.size,
        })), { transaction: t });
    }
    return { cleanup: () => removed.forEach((f) => (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.BUDGET_FILE_DIR, path_1.default.basename(f.file_name)))) };
};
exports.replaceFiles = replaceFiles;
/** ເປີດໃນ browser / app ເລີຍ (inline) */
const sendBudgetFile = (res, file) => {
    const filePath = file && path_1.default.join(hrHelpers_1.BUDGET_FILE_DIR, path_1.default.basename(file.file_name));
    if (!file || !filePath || !fs_1.default.existsSync(filePath)) {
        res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
        return;
    }
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.original_name)}`);
    res.sendFile(filePath);
};
exports.sendBudgetFile = sendBudgetFile;
const FILE_LINK_TTL = "10m";
/** ກະແຈຂອງລິ້ງເປີດໄຟລ໌ — ແຍກຈາກ login ແລະ ລິ້ງອື່ນ */
const fileLinkSecret = () => (0, crypto_1.createHmac)("sha256", jwtConfig_1.adminJwtConfig.secret).update("budget-file-link").digest("hex");
const fileLinkOf = (fileId) => `/budget-request/file/open/${jsonwebtoken_1.default.sign({ file: fileId }, fileLinkSecret(), { algorithm: "HS256", expiresIn: FILE_LINK_TTL })}`;
exports.fileLinkOf = fileLinkOf;
/** ລິ້ງໝົດອາຍຸ / ບໍ່ຖືກ = null */
const fileOfLink = (token) => {
    try {
        return Number(jsonwebtoken_1.default.verify(token, fileLinkSecret(), { algorithms: ["HS256"] }).file) || null;
    }
    catch {
        return null;
    }
};
exports.fileOfLink = fileOfLink;
/** ຊື່ຜູ້ເຮັດ: ພະນັກງານທີ່ຜູກກັບບັນຊີ ຫຼື ຊື່ບັນຊີ */
const actorName = async (userId) => {
    if (!userId)
        return null;
    const user = await (0, tenant_1.acrossBranches)(() => userModel_1.default.findByPk(userId, {
        attributes: ["user_name"], include: [{ model: employee_1.default, as: "employee", attributes: ["first_name", "last_name"] }],
    }));
    return (0, approvers_1.fullName)(user?.employee) || user?.user_name || null;
};
exports.actorName = actorName;
const addLog = async (requestId, action, actor, note, t) => {
    await budgetRequest_1.BudgetRequestLog.create({ request_id: requestId, action, actor_name: actor?.slice(0, 150) ?? null, note: note ?? null }, { transaction: t });
};
exports.addLog = addLog;
const clean = (lines) => lines.filter(Boolean).join("\n").slice(0, 500);
const summaryLine = (row, fx, amount = row.amount) => `${row.title} · ${(0, payCurrency_1.moneyText)(amount, fx)}`;
exports.summaryLine = summaryLine;
/** ແຈ້ງຜູ້ສະເໜີ (ref budget:<id> → ເປີດໃບໃນ ສະເໜີງົບຂອງຂ້ອຍ) */
const notifyProposer = async (row, title, lines, actorId) => {
    try {
        await (0, notificationController_1.notify)([{
                employee_id: Number(row.employee_id), type: "budget", title, body: clean(lines) || null, ref: `budget:${row._uuid}`, createdbyid: actorId, push: true,
            }]);
    }
    catch (error) {
        console.error("notifyProposer", error);
    }
};
exports.notifyProposer = notifyProposer;
/** ມີວຽກໃຫ້ຜູ້ຈ່າຍເງິນ: ຝ່າຍບັນຊີ (ວຽກຈາກ HR) ຫຼື HR ເອງ ເມື່ອບໍລິສັດບໍ່ມີໂມດູນບັນຊີ */
const notifyPayers = async (row, title, lines, actorId) => {
    const body = clean(lines);
    if (await (0, accountingAccess_1.companyHasAccounting)()) {
        await (0, accountingDesk_1.notifyAccounting)({ title, body, ref: `acct:budget:${row._uuid}`, actorId });
        return;
    }
    try {
        const ids = (await (0, accountingDesk_1.menuEmployeeIds)(exports.BUDGET_MENU)).filter((id) => id !== Number(row.employee_id));
        if (ids.length)
            await (0, notificationController_1.notify)(ids.map((employee_id) => ({ employee_id, type: "budget", title, body, ref: `hr-budget:${row._uuid}`, createdbyid: actorId, push: true })));
    }
    catch (error) {
        console.error("notifyPayers", error);
    }
};
exports.notifyPayers = notifyPayers;
// ================= ສິ່ງທີ່ເຮັດໄດ້ກັບໃບ (ໜ້າຈໍສະແດງປຸ່ມຕາມນີ້)
/** ຜູ້ສະເໜີ */
const myActions = (status) => ({
    edit: status === budgetRequest_1.BR_DRAFT || status === budgetRequest_1.BR_RETURNED,
    recall: status === budgetRequest_1.BR_PENDING,
    cancel: [budgetRequest_1.BR_PENDING, budgetRequest_1.BR_RETURNED, budgetRequest_1.BR_APPROVED].includes(status),
    remove: status === budgetRequest_1.BR_DRAFT,
    settle: status === budgetRequest_1.BR_PAID,
});
exports.myActions = myActions;
/** HR / ບັນຊີ / ຜູ້ອະນຸມັດ ໃນໜ້າເວັບ */
const staffActions = async (req, row) => {
    const [approver, pay, manage] = await Promise.all([(0, exports.budgetApprover)(req), (0, exports.canPayBudget)(req), (0, menuAccess_1.hasMenu)(req, exports.BUDGET_MENU)]);
    const status = (0, exports.statusOf)(row);
    const mine = !!approver?.employee_id && Number(approver.employee_id) === Number(row.employee_id);
    const decide = !!approver && !mine && budgetRequest_1.BR_WAITING.includes(status);
    return {
        approve: decide,
        // ສ່ວນເກີນຂອງການສະຫຼຸບ: ອະນຸມັດ ຫຼື ສົ່ງກັບ (ເງິນຈ່າຍໄປແລ້ວ ຈຶ່ງບໍ່ມີ "ບໍ່ອະນຸມັດ")
        reject: decide && status === budgetRequest_1.BR_PENDING,
        return: decide || (pay && status === budgetRequest_1.BR_APPROVED),
        pay: pay && status === budgetRequest_1.BR_APPROVED,
        unpay: pay && (status === budgetRequest_1.BR_PAID || (status === budgetRequest_1.BR_DONE && Number(row.pay_mode) === budgetRequest_1.PAY_TO_SHOP && !row.expense_id)),
        confirm: pay && status === budgetRequest_1.BR_SETTLING,
        settle_return: pay && status === budgetRequest_1.BR_SETTLING,
        undo: pay && status === budgetRequest_1.BR_DONE && Number(row.pay_mode) !== budgetRequest_1.PAY_TO_SHOP,
        // HR ເຮັດແທນຜູ້ສະເໜີ: ແກ້ໃບທີ່ຖືກສົ່ງກັບ, ສະຫຼຸບ, ຍົກເລີກ
        edit: manage && status === budgetRequest_1.BR_RETURNED,
        settle: manage && status === budgetRequest_1.BR_PAID,
        cancel: manage && [budgetRequest_1.BR_PENDING, budgetRequest_1.BR_RETURNED, budgetRequest_1.BR_APPROVED].includes(status),
    };
};
exports.staffActions = staffActions;
