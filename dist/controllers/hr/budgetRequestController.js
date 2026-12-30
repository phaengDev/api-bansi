"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DECIDED = exports.pendingBudgets = exports.myBudgetMenu = exports.closeBudgetsOfResigned = exports.saveBudgetSetting = exports.getBudgetSetting = exports.budgetApproval = exports.settleBudgetFor = exports.updateBudgetFor = exports.createBudgetFor = exports.getBudgetOptions = exports.cancelBudgetRequest = exports.returnBudgetRequest = exports.rejectBudgetRequest = exports.approveBudgetRequest = exports.downloadBudgetFile = exports.getBudgetRequest = exports.getBudgetRequests = exports.replyDetail = exports.staffDetail = exports.openBudgetFile = exports.getMyBudgetFileLink = exports.getMyBudgetFile = exports.settleMyBudgetRequest = exports.deleteMyBudgetRequest = exports.cancelMyBudgetRequest = exports.recallMyBudgetRequest = exports.updateMyBudgetRequest = exports.createMyBudgetRequest = exports.getMyBudgetRequest = exports.getMyBudgetOptions = exports.getMyBudgetRequests = void 0;
const sequelize_1 = require("sequelize");
const budgetRequest_1 = require("../../models/budgetRequest");
const employee_1 = __importDefault(require("../../models/employee"));
const financeSubCategory_1 = __importDefault(require("../../models/financeSubCategory"));
const typeIncomeModel_1 = __importDefault(require("../../models/typeIncomeModel"));
const accountingAccess_1 = require("../../middleware/accountingAccess");
const session_1 = require("../../queries/session");
const currencies_1 = require("../../queries/currencies");
const branchScope_1 = require("../../utils/branchScope");
const tenant_1 = require("../../utils/tenant");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const glCore_1 = require("../bansi/glCore");
const approvers_1 = require("./approvers");
const attendanceController_1 = require("./attendanceController");
const budgetRequestKit_1 = require("./budgetRequestKit");
const payCurrency_1 = require("./payCurrency");
const workCalendar_1 = require("./workCalendar");
/**
 * ສະເໜີງົບ — ຫົວໜ້າວາງແຜນ + ລວມລາຍການ + ລວມເງິນ ແລ້ວສະເໜີໃຫ້ປະທານອະນຸມັດ (ຂັ້ນດຽວ) ກ່ອນໃຊ້ເງິນ:
 * ຮ່າງ → ລໍອະນຸມັດ → ອະນຸມັດແລ້ວ (ລໍຈ່າຍ) → ໄດ້ຮັບເງິນ (ລໍສະຫຼຸບ) → ລໍຢືນຢັນ → ຈົບ; ປະທານສົ່ງກັບໃຫ້ແກ້ໄດ້;
 * ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ = ປະທານອະນຸມັດສ່ວນເກີນກ່ອນ. ບັນຊີຈ່າຍ / ຢືນຢັນ ຢູ່ budgetRequestMoney.
 * - ຜູ້ສະເໜີ (app ແລະ ຂອງຂ້ອຍໃນເວັບ): /budget-request/me/…  - ຜູ້ອະນຸມັດ: /approve/me/budget (approvalController ເອີ້ນ handler ຢູ່ນີ້)
 * - HR / ບັນຊີ (ເວັບ): POST /budget-request/fetch, GET /budget-request/:id, ຕັ້ງຄ່າ; HR ສະເໜີແທນຫົວໜ້າ: /budget-request/create, /update/:id
 */
const NOT_FOUND = "ບໍ່ພົບໃບສະເໜີງົບ";
/** ຫໍ່ transaction: fail() = rollback + ຕອບ; ໄຟລ໌ທີ່ອັບໂຫຼດມາແລ້ວຖືກລຶບເມື່ອບໍ່ສຳເລັດ */
const inTransaction = (label, work) => async (req, res) => {
    const t = await budgetRequest_1.BudgetRequest.sequelize.transaction();
    let open = true;
    const fail = async (code, message) => {
        open = false;
        await t.rollback();
        (0, budgetRequestKit_1.discardUploads)(req);
        res.status(code).json({ message });
    };
    try {
        await work(req, res, t, fail);
    }
    catch (error) {
        if (open && !t.finished) {
            await t.rollback();
            (0, budgetRequestKit_1.discardUploads)(req);
        }
        (0, bansiHelpers_1.sendError)(res, error, label);
    }
};
const selfOf = async (req) => {
    const self = await (0, attendanceController_1.selfEmployee)(req, []);
    if ("code" in self)
        return self;
    return { me: Number(self.employee._uuid), employee: self.employee, name: (0, approvers_1.fullName)(self.employee) };
};
/** ໃບຂອງຂ້ອຍ (ທຸກສາຂາ — ຂອງຕົນເອງ) */
const mineById = (id, me, t, include = []) => (0, tenant_1.acrossBranches)(() => budgetRequest_1.BudgetRequest.findOne({ where: { _uuid: id, employee_id: me }, include, transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}) }));
const myDetail = async (id, me) => {
    // ຂໍ້ມູນຜູ້ສະເໜີ ຕ້ອງມີໃນໃບພິມ
    const row = await mineById(id, me, undefined, [...budgetRequestKit_1.partsInclude, budgetRequestKit_1.personInclude]);
    if (!row)
        return null;
    return { ...(await (0, budgetRequestKit_1.presentRequests)([row]))[0], can: (0, budgetRequestKit_1.myActions)((0, budgetRequestKit_1.statusOf)(row)), logs: await (0, budgetRequestKit_1.logsOf)(id) };
};
/** ມີຜູ້ອະນຸມັດຄົນອື່ນ (ບໍ່ແມ່ນຜູ້ສະເໜີເອງ) ບໍ — ບໍ່ມີ = ສົ່ງບໍ່ໄດ້ (ບໍ່ອະນຸມັດໃຫ້ຕົນເອງ) */
const hasApprover = async (employee) => (await (0, approvers_1.approverIds)("budget", employee.branch_id ?? null)).some((id) => id !== Number(employee._uuid));
const NO_APPROVER = "ຍັງບໍ່ມີຜູ້ອະນຸມັດງົບ — ໃຫ້ HR ຕິກສິດ \"ອະນຸມັດງົບ\" ໃຫ້ປະທານ ໃນໜ້າຜູ້ໃຊ້ລະບົບ ກ່ອນ";
/** GET /budget-request/me — ໃບຂອງຂ້ອຍ (ໃໝ່ສຸດກ່ອນ) + ສະເໜີໄດ້ບໍ */
const getMyBudgetRequests = async (req, res) => {
    try {
        const self = await selfOf(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const [rows, allowed] = await Promise.all([
            (0, tenant_1.acrossBranches)(() => budgetRequest_1.BudgetRequest.findAll({ where: { employee_id: self.me }, order: [["_uuid", "DESC"]] })),
            (0, budgetRequestKit_1.canPropose)(self.me),
        ]);
        const data = (await (0, budgetRequestKit_1.presentRequests)(rows)).map((r, i) => ({ ...r, can: (0, budgetRequestKit_1.myActions)((0, budgetRequestKit_1.statusOf)(rows[i])) }));
        res.status(200).json({ data, can_propose: allowed, to_settle: data.filter((r) => r.state === "paid").length });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my budget requests");
    }
};
exports.getMyBudgetRequests = getMyBudgetRequests;
/** ຂໍ້ມູນສຳລັບຟອມ: ປະເພດ, ສະກຸນ, ລາຍການລາຍຈ່າຍ (ບໍລິສັດທີ່ມີໂມດູນບັນຊີ), ກຳນົດສະຫຼຸບ */
const formOptions = async () => {
    const [books, currencies, setting] = await Promise.all([(0, accountingAccess_1.companyHasAccounting)(), (0, currencies_1.currencyMap)(), (0, budgetRequestKit_1.readSetting)()]);
    const subs = books
        ? await financeSubCategory_1.default.findAll({
            where: { status: 1 }, attributes: ["_uuid", "name"],
            include: [{ model: typeIncomeModel_1.default, as: "category", attributes: ["type_code", "type_name"], where: { typestatus: 2, status: 1 }, required: true }],
            order: [[{ model: typeIncomeModel_1.default, as: "category" }, "type_code", "ASC"], ["sort", "ASC"], ["_uuid", "ASC"]],
        })
        : [];
    const foreign = await Promise.all([...currencies.keys()].map((id) => (0, payCurrency_1.currencyFx)(id)));
    return {
        kinds: budgetRequest_1.BUDGET_KINDS.map((code) => ({ code, name: budgetRequestKit_1.KIND_NAMES[code] })),
        currencies: [payCurrency_1.BASE_FX, ...foreign.filter((fx) => fx.currency_id !== null)].map((fx) => ({ ...(0, payCurrency_1.fxJson)(fx), amount_decimals: books ? 0 : fx.decimals })),
        subs: subs.map((s) => ({ _uuid: s._uuid, name: s.name, category: s.category.type_name })),
        settle_days: setting.settle_days,
    };
};
/** GET /budget-request/me/options — ຟອມຂອງຜູ້ສະເໜີ + ມີຜູ້ອະນຸມັດບໍ */
const getMyBudgetOptions = async (req, res) => {
    try {
        const self = await selfOf(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const [options, approver] = await Promise.all([formOptions(), hasApprover(self.employee)]);
        res.status(200).json({ data: { ...options, has_approver: approver } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budget request options");
    }
};
exports.getMyBudgetOptions = getMyBudgetOptions;
/** GET /budget-request/me/:id */
const getMyBudgetRequest = async (req, res) => {
    try {
        const self = await selfOf(req);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const data = await myDetail(Number((0, bansiHelpers_1.decodeId)(req)) || 0, self.me);
        if (!data) {
            res.status(404).json({ message: NOT_FOUND });
            return;
        }
        res.status(200).json({ data });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my budget request");
    }
};
exports.getMyBudgetRequest = getMyBudgetRequest;
/**
 * ບັນທຶກໃບຂອງ [owner] (multipart ຫຼື JSON): { kind, title, reason, needed_date, currency_id?, sub_category_id?,
 * items: [{ name, quantity, unit?, unit_price }], keep_files?: [id], files (ໃບສະເໜີລາຄາ) }.
 * submit false = ເກັບຮ່າງ (ໃສ່ບໍ່ຄົບໄດ້), true = ສົ່ງໃຫ້ປະທານ. done() ເອີ້ນຫຼັງ commit (ລຶບໄຟລ໌ເກົ່າ + ແຈ້ງເຕືອນ)
 */
const saveRequest = async (req, t, owner, existing, submit, by) => {
    const ownerId = Number(owner._uuid);
    // ໃບທີ່ຖືກສົ່ງກັບໃຫ້ແກ້ = ວຽກທີ່ດຳເນີນຢູ່ ແກ້ຕໍ່ໄດ້ ເຖິງຖືກປິດສິດພາຍຫຼັງ
    const underway = !!existing && (0, budgetRequestKit_1.statusOf)(existing) === budgetRequest_1.BR_RETURNED;
    if (!underway && !(await (0, budgetRequestKit_1.canPropose)(ownerId)))
        return { code: 403, error: "ບໍ່ມີສິດສະເໜີງົບ — HR ເປີດສິດໃຫ້ໄດ້ໃນ ສະເໜີງົບ → ຕັ້ງຄ່າ" };
    const body = req.body || {};
    const kind = budgetRequest_1.BUDGET_KINDS.includes(body.kind) ? body.kind : null;
    const title = (0, budgetRequestKit_1.textOf)(body.title, 200);
    const reason = (0, budgetRequestKit_1.textOf)(body.reason, 1000);
    const neededDate = body.needed_date ? (0, bansiHelpers_1.toDateOnly)(body.needed_date) : null;
    if (!title)
        return { error: "ກະລຸນາປ້ອນຊື່ງານ / ສິ່ງທີ່ຈະຊື້" };
    if (body.needed_date && !neededDate)
        return { error: "ວັນທີທີ່ຕ້ອງໃຊ້ເງິນບໍ່ຖືກຕ້ອງ" };
    const currencyId = Number(body.currency_id) || null;
    if (currencyId && !(await (0, currencies_1.currencyMap)()).has(currencyId))
        return { error: "ບໍ່ພົບສະກຸນເງິນ" };
    const fx = await (0, payCurrency_1.currencyFx)(currencyId);
    const plan = (0, budgetRequestKit_1.parsePlan)(body.items, await (0, budgetRequestKit_1.amountDecimals)(fx));
    if ("error" in plan)
        return plan;
    const subId = Number(body.sub_category_id) || null;
    if (subId) {
        const sub = await financeSubCategory_1.default.findOne({
            where: { _uuid: subId }, include: [{ model: typeIncomeModel_1.default, as: "category", where: { typestatus: 2 }, required: true }], transaction: t,
        });
        if (!sub)
            return { error: "ບໍ່ພົບລາຍການລາຍຈ່າຍ" };
    }
    if (submit) {
        if (!kind)
            return { error: "ກະລຸນາເລືອກປະເພດ" };
        if (!reason)
            return { error: "ກະລຸນາປ້ອນເຫດຜົນ / ລາຍລະອຽດຂອງແຜນ" };
        if (!neededDate)
            return { error: "ກະລຸນາເລືອກວັນທີທີ່ຕ້ອງໃຊ້ເງິນ" };
        if (!plan.items.length)
            return { error: "ກະລຸນາເພີ່ມລາຍການຢ່າງໜ້ອຍ 1 ລາຍການ" };
        if (plan.total <= 0)
            return { error: "ຍອດລວມຕ້ອງຫຼາຍກວ່າ 0" };
        if (!(await hasApprover(owner)))
            return { error: NO_APPROVER };
    }
    const values = {
        kind: kind ?? "other", title, reason, needed_date: neededDate, currency_id: fx.currency_id, sub_category_id: subId, amount: plan.total, updatedAt: new Date(),
        ...(submit ? { status: budgetRequest_1.BR_PENDING, submittedAt: new Date(), review_note: null, reviewedbyid: null, reviewedAt: null } : {}),
    };
    const row = existing ?? await (0, tenant_1.acrossBranches)(() => budgetRequest_1.BudgetRequest.create({ ...values, employee_id: ownerId, status: submit ? budgetRequest_1.BR_PENDING : budgetRequest_1.BR_DRAFT }, { transaction: t }));
    if (existing)
        await existing.update(values, { transaction: t });
    if (!row.number)
        await row.update({ number: (0, budgetRequestKit_1.numberOf)(row._uuid) }, { transaction: t });
    await budgetRequest_1.BudgetRequestItem.destroy({ where: { request_id: row._uuid }, transaction: t });
    if (plan.items.length) {
        await budgetRequest_1.BudgetRequestItem.bulkCreate(plan.items.map((item, index) => ({ ...item, request_id: row._uuid, line_no: index + 1 })), { transaction: t });
    }
    const files = await (0, budgetRequestKit_1.replaceFiles)(row._uuid, budgetRequest_1.FILE_QUOTE, body.keep_files, req, t);
    if ("error" in files)
        return files;
    const ownerName = (0, approvers_1.fullName)(owner);
    if (submit)
        await (0, budgetRequestKit_1.addLog)(row._uuid, "submit", by.name, by.forOther ? `ສະເໜີໃນນາມ ${ownerName}` : null, t);
    return {
        row,
        done: async () => {
            files.cleanup();
            if (!submit)
                return;
            const writer = by.forOther && by.name ? `ບັນທຶກແທນໂດຍ ${by.name}` : null;
            await announceToApprovers(row, ownerName, writer);
            // ເຈົ້າຂອງໃບຕ້ອງຮູ້ວ່າມີໃບໃນນາມຕົນ — ບໍ່ຖືກກໍຖອນຄືນ / ຍົກເລີກເອງໄດ້
            if (by.forOther)
                await (0, budgetRequestKit_1.notifyProposer)(row, "ມີໃບສະເໜີງົບໃນນາມທ່ານ 📋", [(0, budgetRequestKit_1.summaryLine)(row, fx), writer, "ບໍ່ຖືກຕ້ອງ = ເປີດໃບ ແລ້ວຖອນຄືນ ຫຼື ຍົກເລີກໄດ້"], by.userId);
        },
    };
};
/** POST /budget-request/me, PUT /budget-request/me/:id — + { submit: 0|1 } (0 = ເກັບຮ່າງ) */
const saveMine = (creating) => inTransaction("Error saving budget request", async (req, res, t, fail) => {
    const self = await selfOf(req);
    if ("code" in self)
        return fail(self.code, self.message);
    const existing = creating ? null : await mineById(Number((0, bansiHelpers_1.decodeId)(req)) || 0, self.me, t);
    if (!creating && !existing)
        return fail(404, NOT_FOUND);
    if (existing && !(0, budgetRequestKit_1.myActions)((0, budgetRequestKit_1.statusOf)(existing)).edit)
        return fail(400, "ແກ້ໄດ້ສະເພາະຮ່າງ ຫຼື ໃບທີ່ຖືກສົ່ງກັບໃຫ້ແກ້");
    const submit = Number(req.body?.submit) === 1;
    const saved = await saveRequest(req, t, self.employee, existing, submit, { name: self.name, userId: null, forOther: false });
    if ("error" in saved)
        return fail(saved.code ?? 400, saved.error);
    await t.commit();
    await saved.done();
    res.status(200).json({ message: submit ? "ສົ່ງໃຫ້ປະທານອະນຸມັດແລ້ວ" : "ເກັບຮ່າງໄວ້ແລ້ວ", data: await myDetail(saved.row._uuid, self.me) });
});
exports.createMyBudgetRequest = saveMine(true);
exports.updateMyBudgetRequest = saveMine(false);
const announceToApprovers = async (row, name, writer) => {
    const fx = await (0, budgetRequestKit_1.fxOf)(row);
    await (0, approvers_1.notifyApprovers)("budget", Number(row.employee_id), row._uuid, `📋 ${name} ສະເໜີງົບ${budgetRequestKit_1.KIND_NAMES[row.kind] ?? ""}`, [(0, budgetRequestKit_1.summaryLine)(row, fx), row.needed_date ? `ຕ້ອງໃຊ້ ${(0, budgetRequestKit_1.dayText)(row.needed_date)}` : null, writer].filter(Boolean).join("\n"));
};
/** ຂັ້ນຕອນນ້ອຍຂອງຜູ້ສະເໜີ: ຖອນຄືນມາແກ້ / ຍົກເລີກ */
const changeMine = (action, status, message, refused) => inTransaction("Error updating budget request", async (req, res, t, fail) => {
    const self = await selfOf(req);
    if ("code" in self)
        return fail(self.code, self.message);
    const row = await mineById(Number((0, bansiHelpers_1.decodeId)(req)) || 0, self.me, t);
    if (!row)
        return fail(404, NOT_FOUND);
    if (!(0, budgetRequestKit_1.myActions)((0, budgetRequestKit_1.statusOf)(row))[action])
        return fail(400, refused);
    const wasApproved = (0, budgetRequestKit_1.statusOf)(row) === budgetRequest_1.BR_APPROVED;
    await row.update({ status, updatedAt: new Date() }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, action, self.name, null, t);
    await t.commit();
    // ບັນຊີຖືກແຈ້ງໃຫ້ຈ່າຍແລ້ວ
    if (wasApproved)
        await (0, budgetRequestKit_1.notifyPayers)(row, "ໃບສະເໜີງົບຖືກຍົກເລີກ — ບໍ່ຕ້ອງຈ່າຍ", [(0, budgetRequestKit_1.summaryLine)(row, await (0, budgetRequestKit_1.fxOf)(row)), self.name], null);
    res.status(200).json({ message, data: await myDetail(row._uuid, self.me) });
});
/** PUT /budget-request/me/:id/recall — ຍັງລໍອະນຸມັດ: ຖອນຄືນມາເປັນຮ່າງ ເພື່ອແກ້ */
exports.recallMyBudgetRequest = changeMine("recall", budgetRequest_1.BR_DRAFT, "ຖອນຄືນມາແກ້ແລ້ວ — ແກ້ແລ້ວກົດສົ່ງໃໝ່", "ຖອນຄືນໄດ້ສະເພາະໃບທີ່ຍັງລໍອະນຸມັດ");
/** PUT /budget-request/me/:id/cancel — ຍັງບໍ່ໄດ້ຮັບເງິນ */
exports.cancelMyBudgetRequest = changeMine("cancel", budgetRequest_1.BR_CANCELLED, "ຍົກເລີກໃບສະເໜີງົບແລ້ວ", "ຍົກເລີກບໍ່ໄດ້ — ໃບນີ້ຈ່າຍເງິນແລ້ວ ຫຼື ຈົບແລ້ວ");
/** DELETE /budget-request/me/:id — ລຶບຮ່າງ */
exports.deleteMyBudgetRequest = inTransaction("Error deleting budget request", async (req, res, t, fail) => {
    const self = await selfOf(req);
    if ("code" in self)
        return fail(self.code, self.message);
    const row = await mineById(Number((0, bansiHelpers_1.decodeId)(req)) || 0, self.me, t);
    if (!row)
        return fail(404, NOT_FOUND);
    if (!(0, budgetRequestKit_1.myActions)((0, budgetRequestKit_1.statusOf)(row)).remove)
        return fail(400, "ລຶບໄດ້ສະເພາະຮ່າງ");
    const files = await (0, budgetRequestKit_1.replaceFiles)(row._uuid, budgetRequest_1.FILE_QUOTE, [], req, t);
    if ("error" in files)
        return fail(400, files.error);
    await budgetRequest_1.BudgetRequestItem.destroy({ where: { request_id: row._uuid }, transaction: t });
    // ຮ່າງທີ່ເຄີຍສົ່ງແລ້ວ (ຖອນຄືນມາ) ເກັບເປັນ "ຍົກເລີກ" ເພື່ອໃຫ້ຍັງເຫັນເສັ້ນທາງ
    if (row.submittedAt) {
        await row.update({ status: budgetRequest_1.BR_CANCELLED, updatedAt: new Date() }, { transaction: t });
        await (0, budgetRequestKit_1.addLog)(row._uuid, "cancel", self.name, null, t);
    }
    else {
        await (0, tenant_1.acrossBranches)(() => row.destroy({ transaction: t }));
    }
    await t.commit();
    files.cleanup();
    res.status(200).json({ message: "ລຶບຮ່າງແລ້ວ" });
});
/**
 * ສະຫຼຸບການໃຊ້ (multipart): { items: [{ _uuid, actual } | { name, actual }], note?, keep_files?, files (ໃບບິນ) } —
 * ບໍ່ເກີນເງິນທີ່ໄດ້ຮັບ = ລໍບັນຊີຢືນຢັນ; ເກີນ = ລໍປະທານອະນຸມັດສ່ວນເກີນກ່ອນ
 */
const settleRow = async (req, row, name, actorId, t) => {
    if ((0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_PAID)
        return { error: "ສະຫຼຸບໄດ້ສະເພາະໃບທີ່ໄດ້ຮັບເງິນແລ້ວ ແລະ ຍັງບໍ່ໄດ້ສະຫຼຸບ" };
    const body = req.body || {};
    const fx = await (0, budgetRequestKit_1.fxOf)(row);
    const items = await budgetRequest_1.BudgetRequestItem.findAll({ where: { request_id: row._uuid }, order: [["line_no", "ASC"]], transaction: t });
    const parsed = (0, budgetRequestKit_1.parseActual)(body.items, items, await (0, budgetRequestKit_1.amountDecimals)(fx));
    if ("error" in parsed)
        return { error: parsed.error };
    const paid = (0, budgetRequestKit_1.n)(row.paid_amount);
    const over = parsed.total > paid;
    const note = (0, budgetRequestKit_1.textOf)(body.note, 1000);
    if (over && !note)
        return { error: "ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ — ກະລຸນາບອກເຫດຜົນ ເພື່ອໃຫ້ປະທານພິຈາລະນາ" };
    await budgetRequest_1.BudgetRequestItem.destroy({ where: { request_id: row._uuid, extra: 1 }, transaction: t });
    for (const item of items)
        if (Number(item.extra) === 0)
            await item.update({ actual: parsed.actual.get(item._uuid) ?? 0 }, { transaction: t });
    if (parsed.extras.length) {
        await budgetRequest_1.BudgetRequestItem.bulkCreate(parsed.extras.map((extra, index) => ({
            request_id: row._uuid, line_no: items.length + index + 1, name: extra.name, quantity: 1, unit_price: 0, amount: 0, actual: extra.actual, extra: 1,
        })), { transaction: t });
    }
    const files = await (0, budgetRequestKit_1.replaceFiles)(row._uuid, budgetRequest_1.FILE_RECEIPT, body.keep_files, req, t);
    if ("error" in files)
        return { error: files.error };
    await row.update({ status: over ? budgetRequest_1.BR_OVER : budgetRequest_1.BR_SETTLING, actual: parsed.total, settle_note: note, settledAt: new Date(), updatedAt: new Date() }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, "settle", name, `ໃຊ້ຈິງ ${(0, payCurrency_1.moneyText)(parsed.total, fx)}`, t);
    return {
        done: async () => {
            files.cleanup();
            const left = (0, budgetRequestKit_1.leftOver)(row);
            const line = `ໄດ້ຮັບ ${(0, payCurrency_1.moneyText)(paid, fx)} · ໃຊ້ຈິງ ${(0, payCurrency_1.moneyText)(parsed.total, fx)}`;
            if (over) {
                await (0, approvers_1.notifyApprovers)("budget", Number(row.employee_id), row._uuid, `⚠️ ${name ?? ""} ໃຊ້ເກີນງົບທີ່ໄດ້ຮັບ ${(0, payCurrency_1.moneyText)(-left, fx)}`.trim(), `${row.title}\n${line}\n${note ?? ""}`.trim());
            }
            else {
                await (0, budgetRequestKit_1.notifyPayers)(row, "ສະຫຼຸບງົບແລ້ວ — ລໍຢືນຢັນ 🧾", [`${row.title} · ${name ?? ""}`, line, left > 0 ? `ສົ່ງເງິນຄືນ ${(0, payCurrency_1.moneyText)(left, fx)}` : null], actorId);
            }
        },
    };
};
/** PUT /budget-request/me/:id/settle */
exports.settleMyBudgetRequest = inTransaction("Error settling budget request", async (req, res, t, fail) => {
    const self = await selfOf(req);
    if ("code" in self)
        return fail(self.code, self.message);
    const row = await mineById(Number((0, bansiHelpers_1.decodeId)(req)) || 0, self.me, t);
    if (!row)
        return fail(404, NOT_FOUND);
    const result = await settleRow(req, row, self.name, null, t);
    if ("error" in result)
        return fail(400, result.error);
    await t.commit();
    await result.done();
    res.status(200).json({
        message: (0, budgetRequestKit_1.statusOf)(row) === budgetRequest_1.BR_OVER ? "ສົ່ງສະຫຼຸບແລ້ວ — ລໍປະທານອະນຸມັດສ່ວນເກີນ" : "ສົ່ງສະຫຼຸບແລ້ວ — ລໍຢືນຢັນ", data: await myDetail(row._uuid, self.me),
    });
});
/** ໄຟລ໌ທີ່ຂ້ອຍເປີດໄດ້: ຂອງໃບຕົນເອງ ຫຼື ມີສິດອະນຸມັດງົບ (ສາຂາທີ່ຄຸມ) */
const myFile = async (req) => {
    const self = await selfOf(req);
    if ("code" in self)
        return self;
    const file = await budgetRequest_1.BudgetRequestFile.findByPk(Number((0, bansiHelpers_1.decodeId)(req)) || 0);
    if (!file)
        return null;
    if (await mineById(file.request_id, self.me))
        return file;
    const user = await (0, session_1.accountOfEmployee)(self.me);
    if (!user || Number(user.approve_budget) !== 1)
        return null;
    const row = await (0, tenant_1.runInBranches)((0, branchScope_1.readBranchScope)(user.branch_scope), () => budgetRequest_1.BudgetRequest.findByPk(file.request_id, { attributes: ["_uuid", "status"] }));
    return row && (0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_DRAFT ? file : null;
};
const isFailure = (value) => !!value && typeof value === "object" && "code" in value;
/** GET /budget-request/me/file/:id */
const getMyBudgetFile = async (req, res) => {
    try {
        const file = await myFile(req);
        if (isFailure(file)) {
            res.status(file.code).json({ message: file.message });
            return;
        }
        (0, budgetRequestKit_1.sendBudgetFile)(res, file);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budget file");
    }
};
exports.getMyBudgetFile = getMyBudgetFile;
/** GET /budget-request/me/file/:id/link — ລິ້ງຊົ່ວຄາວເປີດໃນ browser ຂອງມືຖື */
const getMyBudgetFileLink = async (req, res) => {
    try {
        const file = await myFile(req);
        if (isFailure(file)) {
            res.status(file.code).json({ message: file.message });
            return;
        }
        if (!file) {
            res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
            return;
        }
        res.status(200).json({ url: (0, budgetRequestKit_1.fileLinkOf)(file._uuid) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating budget file link");
    }
};
exports.getMyBudgetFileLink = getMyBudgetFileLink;
/** GET /budget-request/file/open/:token — public (ຢູ່ເທິງ verifyToken) */
const openBudgetFile = async (req, res) => {
    try {
        const id = (0, budgetRequestKit_1.fileOfLink)(req.params.token);
        if (!id) {
            res.status(401).json({ message: "ລິ້ງໝົດອາຍຸແລ້ວ — ກົດເປີດໄຟລ໌ໃນແອັບອີກຄັ້ງ" });
            return;
        }
        (0, budgetRequestKit_1.sendBudgetFile)(res, await budgetRequest_1.BudgetRequestFile.findByPk(id));
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error opening budget file");
    }
};
exports.openBudgetFile = openBudgetFile;
// ================= HR / ບັນຊີ / ຜູ້ອະນຸມັດ (ເວັບ)
const NO_ACCESS = "ທ່ານບໍ່ມີສິດເບິ່ງໃບສະເໜີງົບ";
const staffDetail = async (req, id) => {
    const row = await budgetRequest_1.BudgetRequest.findOne({ where: { _uuid: id, status: { [sequelize_1.Op.ne]: budgetRequest_1.BR_DRAFT } }, include: [budgetRequestKit_1.personInclude, ...budgetRequestKit_1.partsInclude] });
    if (!row)
        return null;
    // ງົບປະມານທີ່ເຫຼືອ: ສະເພາະຜູ້ອະນຸມັດ ແລະ ບັນຊີ
    const seesBudget = !!(await (0, budgetRequestKit_1.budgetApprover)(req)) || (await (0, accountingAccess_1.isAccounting)(req));
    const [json, logs, budget, can] = await Promise.all([
        (0, budgetRequestKit_1.presentRequests)([row]), (0, budgetRequestKit_1.logsOf)(id), seesBudget && [budgetRequest_1.BR_PENDING, budgetRequest_1.BR_OVER, budgetRequest_1.BR_APPROVED].includes((0, budgetRequestKit_1.statusOf)(row)) ? (0, budgetRequestKit_1.budgetOf)(row) : null, (0, budgetRequestKit_1.staffActions)(req, row),
    ]);
    return { ...json[0], logs, budget, can };
};
exports.staffDetail = staffDetail;
const replyDetail = async (req, res, id, message) => {
    res.status(200).json({ message, data: await (0, exports.staffDetail)(req, id) });
};
exports.replyDetail = replyDetail;
/**
 * POST /budget-request/fetch { year? } — ທຸກໃບ (ບໍ່ລວມຮ່າງ): ທີ່ຍັງບໍ່ຈົບສະແດງທຸກປີ, ທີ່ຈົບແລ້ວ ຕາມປີທີ່ສົ່ງ
 */
const getBudgetRequests = async (req, res) => {
    try {
        if (!(await (0, budgetRequestKit_1.canOpenBudget)(req))) {
            res.status(403).json({ message: NO_ACCESS });
            return;
        }
        const year = /^\d{4}$/.test(String(req.body?.year ?? "")) ? Number(req.body.year) : (0, workCalendar_1.nowLao)().year();
        const [rows, books, pay, approver] = await Promise.all([
            budgetRequest_1.BudgetRequest.findAll({
                where: {
                    status: { [sequelize_1.Op.ne]: budgetRequest_1.BR_DRAFT },
                    [sequelize_1.Op.or]: [
                        { status: { [sequelize_1.Op.in]: [...budgetRequest_1.BR_WAITING, budgetRequest_1.BR_APPROVED, budgetRequest_1.BR_PAID, budgetRequest_1.BR_SETTLING, budgetRequest_1.BR_RETURNED] } },
                        { submittedAt: { [sequelize_1.Op.between]: [new Date(`${year}-01-01T00:00:00+07:00`), new Date(`${year}-12-31T23:59:59+07:00`)] } },
                    ],
                },
                include: [budgetRequestKit_1.personInclude],
                order: [["submittedAt", "DESC"], ["_uuid", "DESC"]],
            }),
            (0, accountingAccess_1.companyHasAccounting)(), (0, budgetRequestKit_1.canPayBudget)(req), (0, budgetRequestKit_1.budgetApprover)(req),
        ]);
        res.status(200).json({ data: await (0, budgetRequestKit_1.presentRequests)(rows), year, has_accounting: books, can: { pay, approve: !!approver } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budget requests");
    }
};
exports.getBudgetRequests = getBudgetRequests;
/** GET /budget-request/:id */
const getBudgetRequest = async (req, res) => {
    try {
        if (!(await (0, budgetRequestKit_1.canOpenBudget)(req))) {
            res.status(403).json({ message: NO_ACCESS });
            return;
        }
        const data = await (0, exports.staffDetail)(req, Number((0, bansiHelpers_1.decodeId)(req)) || 0);
        if (!data) {
            res.status(404).json({ message: NOT_FOUND });
            return;
        }
        res.status(200).json({ data });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budget request");
    }
};
exports.getBudgetRequest = getBudgetRequest;
/** GET /budget-request/file/download/:id */
const downloadBudgetFile = async (req, res) => {
    try {
        const file = (await (0, budgetRequestKit_1.canOpenBudget)(req)) ? await budgetRequest_1.BudgetRequestFile.findByPk(Number((0, bansiHelpers_1.decodeId)(req)) || 0) : null;
        // ໃບຂອງສາຂາອື່ນ (ບັນຊີທີ່ຈຳກັດສາຂາ) / ຮ່າງ = ບໍ່ພົບ
        const row = file && await budgetRequest_1.BudgetRequest.findByPk(file.request_id, { attributes: ["_uuid", "status"] });
        (0, budgetRequestKit_1.sendBudgetFile)(res, row && (0, budgetRequestKit_1.statusOf)(row) !== budgetRequest_1.BR_DRAFT ? file : null);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error downloading budget file");
    }
};
exports.downloadBudgetFile = downloadBudgetFile;
/** [ສະຖານະໃໝ່, ເສັ້ນທາງ, ຂໍ້ຄວາມ] ຕາມສະຖານະທີ່ລໍ: ໃບສະເໜີ (PENDING) / ສ່ວນເກີນຕອນສະຫຼຸບ (OVER) */
const OUTCOMES = {
    [budgetRequest_1.BR_PENDING]: {
        approve: [budgetRequest_1.BR_APPROVED, "approve", "ອະນຸມັດງົບແລ້ວ"],
        reject: [budgetRequest_1.BR_REJECTED, "reject", "ບໍ່ອະນຸມັດງົບແລ້ວ"],
        return: [budgetRequest_1.BR_RETURNED, "return", "ສົ່ງກັບໃຫ້ແກ້ແລ້ວ"],
    },
    [budgetRequest_1.BR_OVER]: {
        approve: [budgetRequest_1.BR_SETTLING, "over_ok", "ອະນຸມັດສ່ວນເກີນແລ້ວ"],
        reject: [budgetRequest_1.BR_PAID, "settle_return", "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ແລ້ວ"],
        return: [budgetRequest_1.BR_PAID, "settle_return", "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ແລ້ວ"],
    },
    // ບັນຊີເຫັນວ່າໃບບໍ່ຖືກ (ລາຄາປ່ຽນ, ລາຍການຜິດ) — ສົ່ງກັບກ່ອນຈ່າຍ ແລ້ວຂໍອະນຸມັດໃໝ່
    [budgetRequest_1.BR_APPROVED]: { return: [budgetRequest_1.BR_RETURNED, "return", "ສົ່ງກັບໃຫ້ແກ້ແລ້ວ"] },
};
const decide = (decision) => inTransaction("Error deciding budget request", async (req, res, t, fail) => {
    const row = await budgetRequest_1.BudgetRequest.findByPk(Number((0, bansiHelpers_1.decodeId)(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row || (0, budgetRequestKit_1.statusOf)(row) === budgetRequest_1.BR_DRAFT)
        return fail(404, NOT_FOUND);
    const before = (0, budgetRequestKit_1.statusOf)(row);
    const outcome = OUTCOMES[before]?.[decision];
    if (!outcome)
        return fail(400, "ໃບນີ້ບໍ່ໄດ້ລໍອະນຸມັດແລ້ວ");
    const approver = await (0, budgetRequestKit_1.budgetApprover)(req);
    if (before === budgetRequest_1.BR_APPROVED ? !approver && !(await (0, budgetRequestKit_1.canPayBudget)(req)) : !approver)
        return fail(403, "ທ່ານບໍ່ມີສິດອະນຸມັດງົບ");
    if (approver?.employee_id && Number(approver.employee_id) === Number(row.employee_id) && before !== budgetRequest_1.BR_APPROVED) {
        return fail(403, "ອະນຸມັດໃບຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ");
    }
    const note = (0, budgetRequestKit_1.textOf)(req.body?.note);
    if (decision === "return" && !note)
        return fail(400, "ກະລຸນາບອກວ່າໃຫ້ແກ້ຫຍັງ");
    const actorId = Number((0, bansiHelpers_1.actorOf)(req)) || null;
    const name = await (0, budgetRequestKit_1.actorName)(actorId);
    const [status, action, message] = outcome;
    await row.update({ status, review_note: note, reviewedbyid: actorId, reviewedAt: new Date(), updatedAt: new Date() }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, action, name, note, t);
    await t.commit();
    const fx = await (0, budgetRequestKit_1.fxOf)(row);
    const line = (0, budgetRequestKit_1.summaryLine)(row, fx);
    const by = name ? `ໂດຍ ${name}` : null;
    if (before === budgetRequest_1.BR_OVER) {
        const extra = (0, payCurrency_1.moneyText)(-(0, budgetRequestKit_1.leftOver)(row), fx);
        if (status === budgetRequest_1.BR_SETTLING) {
            await (0, budgetRequestKit_1.notifyProposer)(row, "ອະນຸມັດສ່ວນເກີນແລ້ວ ✅", [`${row.title} · ຈ່າຍເພີ່ມ ${extra}`, "ລໍຢືນຢັນ", note], actorId);
            await (0, budgetRequestKit_1.notifyPayers)(row, "ສະຫຼຸບງົບ — ລໍຢືນຢັນ ແລະ ຈ່າຍເພີ່ມ 🧾", [`${row.title} · ຈ່າຍເພີ່ມ ${extra}`], actorId);
        }
        else {
            await (0, budgetRequestKit_1.notifyProposer)(row, "ສົ່ງການສະຫຼຸບກັບໃຫ້ແກ້ ↩️", [row.title, note, by], actorId);
        }
    }
    else if (status === budgetRequest_1.BR_APPROVED) {
        await (0, budgetRequestKit_1.notifyProposer)(row, "ງົບຂອງທ່ານໄດ້ຮັບອະນຸມັດແລ້ວ ✅", [line, "ລໍຈ່າຍເງິນ", note], actorId);
        const proposer = await (0, tenant_1.acrossBranches)(() => employee_1.default.findByPk(row.employee_id, { attributes: ["emp_code", "first_name", "last_name"] }));
        await (0, budgetRequestKit_1.notifyPayers)(row, "ສະເໜີງົບ ລໍຈ່າຍເງິນ 💵", [line, `${proposer?.emp_code ?? ""} ${(0, approvers_1.fullName)(proposer)}`.trim(), row.needed_date ? `ຕ້ອງໃຊ້ ${(0, budgetRequestKit_1.dayText)(row.needed_date)}` : null], actorId);
    }
    else if (status === budgetRequest_1.BR_REJECTED) {
        await (0, budgetRequestKit_1.notifyProposer)(row, "ງົບຂອງທ່ານບໍ່ໄດ້ຮັບອະນຸມັດ ❌", [line, note, by], actorId);
    }
    else {
        await (0, budgetRequestKit_1.notifyProposer)(row, "ສົ່ງໃບສະເໜີງົບກັບໃຫ້ແກ້ ↩️", [line, note, by], actorId);
    }
    // app ຂອງຜູ້ອະນຸມັດ ອ່ານລາຍການໃໝ່ເອງ — ເວັບໃຊ້ data
    await (0, exports.replyDetail)(req, res, row._uuid, message);
});
/** PUT /budget-request/approve|reject|return/:id { note? } */
exports.approveBudgetRequest = decide("approve");
exports.rejectBudgetRequest = decide("reject");
exports.returnBudgetRequest = decide("return");
/** PUT /budget-request/cancel/:id { note } — HR ຍົກເລີກແທນ (ຍັງບໍ່ຈ່າຍເງິນ) */
exports.cancelBudgetRequest = inTransaction("Error cancelling budget request", async (req, res, t, fail) => {
    const row = await budgetRequest_1.BudgetRequest.findByPk(Number((0, bansiHelpers_1.decodeId)(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row)
        return fail(404, NOT_FOUND);
    if (![budgetRequest_1.BR_PENDING, budgetRequest_1.BR_RETURNED, budgetRequest_1.BR_APPROVED].includes((0, budgetRequestKit_1.statusOf)(row)))
        return fail(400, "ຍົກເລີກໄດ້ສະເພາະໃບທີ່ຍັງບໍ່ຈ່າຍເງິນ");
    const note = (0, budgetRequestKit_1.textOf)(req.body?.note);
    if (!note)
        return fail(400, "ກະລຸນາບອກເຫດຜົນທີ່ຍົກເລີກ");
    const actorId = Number((0, bansiHelpers_1.actorOf)(req)) || null;
    await row.update({ status: budgetRequest_1.BR_CANCELLED, review_note: note, updatedAt: new Date() }, { transaction: t });
    await (0, budgetRequestKit_1.addLog)(row._uuid, "cancel", await (0, budgetRequestKit_1.actorName)(actorId), note, t);
    await t.commit();
    await (0, budgetRequestKit_1.notifyProposer)(row, "ໃບສະເໜີງົບຖືກຍົກເລີກ", [(0, budgetRequestKit_1.summaryLine)(row, await (0, budgetRequestKit_1.fxOf)(row)), note], actorId);
    await (0, exports.replyDetail)(req, res, row._uuid, "ຍົກເລີກໃບສະເໜີງົບແລ້ວ");
});
/** ຄົນທີ່ສະເໜີງົບໄດ້ (ຍັງເຮັດວຽກຢູ່): ຫົວໜ້າທີ່ມີລູກທີມ + ຄົນທີ່ HR ເພີ່ມ − ຄົນທີ່ຖືກປິດສິດ (ຄືກັບ canPropose) — ບັນຊີສາຂາ ເຫັນສະເພາະຄົນຂອງສາຂາຕົນ */
const proposers = async () => {
    const attributes = ["_uuid", "branch_id"];
    const [team, setting, people] = await Promise.all([
        (0, tenant_1.acrossBranches)(() => employee_1.default.findAll({ where: { work_status: workCalendar_1.WORKING, reports_to_id: { [sequelize_1.Op.ne]: null } }, attributes: ["reports_to_id"], raw: true })),
        (0, budgetRequestKit_1.readSetting)(),
        employee_1.default.findAll({ where: { work_status: workCalendar_1.WORKING }, attributes, raw: true }),
    ]);
    const allowed = new Set([...team.map((e) => Number(e.reports_to_id)), ...setting.extra_ids]);
    setting.blocked_ids.forEach((id) => allowed.delete(id));
    return people.filter((p) => allowed.has(Number(p._uuid)));
};
/** GET /budget-request/options — ຟອມທີ່ HR ສະເໜີແທນ: ສະເໜີໃນນາມໃຜໄດ້ແດ່ + ແຕ່ລະຄົນມີຜູ້ອະນຸມັດບໍ (ບໍ່ນັບຕົນເອງ) */
const getBudgetOptions = async (_req, res) => {
    try {
        const [options, people] = await Promise.all([formOptions(), proposers()]);
        const branches = [...new Set(people.map((p) => Number(p.branch_id) || null))];
        const approvers = new Map(await Promise.all(branches.map(async (id) => [id, await (0, approvers_1.approverIds)("budget", id)])));
        const list = people.map((p) => ({
            _uuid: Number(p._uuid), has_approver: approvers.get(Number(p.branch_id) || null).some((id) => id !== Number(p._uuid)),
        }));
        res.status(200).json({ data: { ...options, has_approver: list.some((p) => p.has_approver), proposers: list } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budget request options");
    }
};
exports.getBudgetOptions = getBudgetOptions;
/**
 * POST /budget-request/create { employee_id, … }, PUT /budget-request/update/:id — HR ສະເໜີແທນຫົວໜ້າ / ແກ້ໃບທີ່ຖືກສົ່ງກັບ ແລ້ວສົ່ງໃໝ່.
 * ໃບເປັນຂອງຫົວໜ້າຄົນນັ້ນ (ຮັບເງິນ ແລະ ສະຫຼຸບເອງ), ເສັ້ນທາງບອກວ່າໃຜບັນທຶກແທນ. ບໍ່ມີຮ່າງ: HR ບໍ່ເຫັນຮ່າງ
 */
const saveFor = (creating) => inTransaction("Error saving budget request", async (req, res, t, fail) => {
    const existing = creating ? null : await budgetRequest_1.BudgetRequest.findByPk(Number((0, bansiHelpers_1.decodeId)(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
    if (!creating && (!existing || (0, budgetRequestKit_1.statusOf)(existing) === budgetRequest_1.BR_DRAFT))
        return fail(404, NOT_FOUND);
    if (existing && (0, budgetRequestKit_1.statusOf)(existing) !== budgetRequest_1.BR_RETURNED)
        return fail(400, "ແກ້ໄດ້ສະເພາະໃບທີ່ຖືກສົ່ງກັບໃຫ້ແກ້");
    const ownerId = Number(existing ? existing.employee_id : req.body?.employee_id) || 0;
    if (!ownerId)
        return fail(400, "ກະລຸນາເລືອກວ່າສະເໜີໃນນາມໃຜ");
    // ບັນຊີສາຂາ: Employee ຖືກກັ່ນຕາມສາຂາ — ຄົນຂອງສາຂາອື່ນ = ບໍ່ພົບ
    const owner = await employee_1.default.findOne({ where: { _uuid: ownerId, work_status: workCalendar_1.WORKING }, transaction: t });
    if (!owner)
        return fail(404, "ບໍ່ພົບພະນັກງານ ຫຼື ລາອອກແລ້ວ");
    const actorId = Number((0, bansiHelpers_1.actorOf)(req)) || null;
    const account = await (0, session_1.activeAccount)(actorId);
    const forOther = Number(account?.employee_id) !== ownerId;
    const saved = await saveRequest(req, t, owner, existing, true, { name: await (0, budgetRequestKit_1.actorName)(actorId), userId: actorId, forOther });
    if ("error" in saved)
        return fail(saved.code ?? 400, saved.error);
    await t.commit();
    await saved.done();
    await (0, exports.replyDetail)(req, res, saved.row._uuid, "ສົ່ງໃຫ້ປະທານອະນຸມັດແລ້ວ");
});
exports.createBudgetFor = saveFor(true);
exports.updateBudgetFor = saveFor(false);
/** PUT /budget-request/settle/:id — HR ສະຫຼຸບແທນ (ເຊັ່ນ ຜູ້ສະເໜີລາອອກແລ້ວ) */
exports.settleBudgetFor = inTransaction("Error settling budget request", async (req, res, t, fail) => {
    const row = await budgetRequest_1.BudgetRequest.findByPk(Number((0, bansiHelpers_1.decodeId)(req)) || 0, { transaction: t, lock: t.LOCK.UPDATE });
    if (!row)
        return fail(404, NOT_FOUND);
    const actorId = Number((0, bansiHelpers_1.actorOf)(req)) || null;
    const result = await settleRow(req, row, await (0, budgetRequestKit_1.actorName)(actorId), actorId, t);
    if ("error" in result)
        return fail(400, result.error);
    await t.commit();
    await result.done();
    await (0, exports.replyDetail)(req, res, row._uuid, "ບັນທຶກການສະຫຼຸບແລ້ວ");
});
// ================= ລາຍການອະນຸມັດ (app + ຂອງຂ້ອຍໃນເວັບ)
/** ໃບ → ລາຍການໃນໜ້າອະນຸມັດ: ຫົວຂໍ້, ລາຍລະອຽດ, ຄຳເຕືອນງົບ + budget (ລາຍການ, ໄຟລ໌, ຍອດງົບ) */
const budgetApproval = async (rows) => {
    const json = await (0, budgetRequestKit_1.presentRequests)(rows);
    const books = await (0, accountingAccess_1.companyHasAccounting)();
    return Promise.all(rows.map(async (row, index) => {
        const r = json[index];
        const fx = await (0, budgetRequestKit_1.fxOf)(row);
        const waiting = budgetRequest_1.BR_WAITING.includes((0, budgetRequestKit_1.statusOf)(row));
        const over = (0, budgetRequestKit_1.statusOf)(row) === budgetRequest_1.BR_OVER;
        const budget = waiting ? await (0, budgetRequestKit_1.budgetOf)(row) : null;
        const lines = [
            `${budgetRequestKit_1.KIND_NAMES[r.kind] ?? ""} · ລວມ ${(0, payCurrency_1.moneyText)(r.amount, fx)}`,
            ...(r.needed_date ? [`ຕ້ອງໃຊ້ ${(0, budgetRequestKit_1.dayText)(r.needed_date)}`] : []),
            ...(over ? [`ໄດ້ຮັບເງິນ ${(0, payCurrency_1.moneyText)(r.paid_amount, fx)} · ໃຊ້ຈິງ ${(0, payCurrency_1.moneyText)(row.actual, fx)}`] : []),
        ];
        const warn = [];
        if (over)
            warn.push(`ໃຊ້ເກີນເງິນທີ່ໄດ້ຮັບ ${(0, payCurrency_1.moneyText)(-(0, budgetRequestKit_1.leftOver)(row), fx)}${r.settle_note ? ` — ${r.settle_note}` : ""}`);
        if (waiting && books) {
            if (!r.sub)
                lines.push("ບໍ່ໄດ້ເລືອກລາຍການລາຍຈ່າຍ — ທຽບງົບປະມານບໍ່ໄດ້");
            else if (!budget?.has_budget)
                lines.push(`${r.sub.name}: ບໍ່ໄດ້ຕັ້ງງົບປະມານໄວ້`);
            else {
                lines.push(`ງົບ ${budget.sub_name ?? r.sub.category}: ເຫຼືອ ${(0, payCurrency_1.moneyText)((0, glCore_1.round2)(budget.after + (budget.amount_lak ?? 0)), payCurrency_1.BASE_FX)}`);
                if (budget.after < 0)
                    warn.push(`ເກີນງົບປະມານ ${(0, payCurrency_1.moneyText)(-budget.after, payCurrency_1.BASE_FX)}`);
            }
        }
        return {
            title: r.title, lines, warn, state: waiting ? "pending" : ["rejected", "cancelled", "returned"].includes(r.state) ? r.state : "approved",
            actions: !waiting ? [] : over ? ["approve", "return"] : ["approve", "return", "reject"],
            budget: { ...r, state: (0, budgetRequestKit_1.stateOf)(row.status), remaining: budget },
        };
    }));
};
exports.budgetApproval = budgetApproval;
// ================= ຕັ້ງຄ່າ
/** GET /budget-request/setting — ຜູ້ສະເໜີໄດ້ເອງ (ຫົວໜ້າທີ່ມີລູກທີມ) + ໃຜຖືກປິດສິດ, ຄົນທີ່ HR ເພີ່ມ, ກຳນົດສະຫຼຸບ, ມີຜູ້ອະນຸມັດຈັກຄົນ */
const getBudgetSetting = async (_req, res) => {
    try {
        const setting = await (0, budgetRequestKit_1.readSetting)();
        const attributes = ["_uuid", "emp_code", "first_name", "last_name", "reports_to_id"];
        const people = await (0, tenant_1.acrossBranches)(() => employee_1.default.findAll({ where: { work_status: workCalendar_1.WORKING }, attributes, raw: true }));
        const leaders = new Set(people.map((p) => Number(p.reports_to_id)).filter(Boolean));
        const brief = (p) => ({ _uuid: Number(p._uuid), name: `${p.emp_code ?? ""} ${(0, approvers_1.fullName)(p)}`.trim() });
        const approvers = await (0, approvers_1.approverIds)("budget", null);
        res.status(200).json({
            data: {
                settle_days: setting.settle_days,
                extra_ids: setting.extra_ids.filter((id) => people.some((p) => Number(p._uuid) === id)),
                blocked_ids: setting.blocked_ids.filter((id) => leaders.has(id)),
                heads: people.filter((p) => leaders.has(Number(p._uuid))).map(brief),
                approvers: people.filter((p) => approvers.includes(Number(p._uuid))).map(brief),
            },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting budget request setting");
    }
};
exports.getBudgetSetting = getBudgetSetting;
const idList = (raw) => (Array.isArray(raw) ? [...new Set(raw.map(Number).filter(Boolean))] : []);
/** PUT /budget-request/setting { extra_ids: number[], blocked_ids?: number[], settle_days } — blocked_ids: ສະເພາະຫົວໜ້າທີ່ມີລູກທີມ; ບໍ່ສົ່ງ = ຄືເກົ່າ */
const saveBudgetSetting = async (req, res) => {
    try {
        const body = req.body || {};
        const days = Number(body.settle_days);
        if (!Number.isInteger(days) || days < 1 || days > 90) {
            res.status(400).json({ message: "ກຳນົດສະຫຼຸບຕ້ອງຢູ່ລະຫວ່າງ 1–90 ມື້" });
            return;
        }
        const { row, blocked_ids: before } = await (0, budgetRequestKit_1.readSetting)();
        const toBlock = body.blocked_ids === undefined ? before : idList(body.blocked_ids);
        const leaders = toBlock.length
            ? await (0, tenant_1.acrossBranches)(() => employee_1.default.findAll({ where: { reports_to_id: toBlock, work_status: workCalendar_1.WORKING }, attributes: ["reports_to_id"], raw: true }))
            : [];
        const blocked = toBlock.filter((id) => leaders.some((e) => Number(e.reports_to_id) === id));
        const wanted = idList(body.extra_ids).filter((id) => !blocked.includes(id));
        const found = wanted.length ? await employee_1.default.findAll({ where: { _uuid: wanted }, attributes: ["_uuid"], raw: true }) : [];
        const values = {
            extra_ids: JSON.stringify(found.map((e) => Number(e._uuid))), blocked_ids: JSON.stringify(blocked), settle_days: days, updatedAt: new Date(),
        };
        if (row)
            await row.update(values);
        else
            await budgetRequest_1.BudgetRequestSetting.create(values);
        await (0, exports.getBudgetSetting)(req, res);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving budget request setting");
    }
};
exports.saveBudgetSetting = saveBudgetSetting;
// ================= ໃຊ້ໂດຍໂມດູນອື່ນ
/** ຜູ້ສະເໜີລາອອກ → ໃບທີ່ຍັງບໍ່ຈ່າຍເງິນ ຍົກເລີກ (ຈ່າຍແລ້ວ ຍັງຕ້ອງສະຫຼຸບ — HR ສະຫຼຸບແທນໄດ້) */
const closeBudgetsOfResigned = async (employeeId) => {
    const rows = await budgetRequest_1.BudgetRequest.findAll({ where: { employee_id: employeeId, status: [budgetRequest_1.BR_DRAFT, budgetRequest_1.BR_PENDING, budgetRequest_1.BR_RETURNED, budgetRequest_1.BR_APPROVED] } });
    for (const row of rows) {
        await row.update({ status: budgetRequest_1.BR_CANCELLED, review_note: "ພະນັກງານລາອອກ", updatedAt: new Date() });
        await (0, budgetRequestKit_1.addLog)(row._uuid, "cancel", null, "ພະນັກງານລາອອກ");
    }
};
exports.closeBudgetsOfResigned = closeBudgetsOfResigned;
/** ເມນູ "ສະເໜີງົບ" ຂອງພະນັກງານຄົນໜຶ່ງ (GET /approve/me) — ຄົນທີ່ສະເໜີບໍ່ໄດ້ ແລະ ບໍ່ເຄີຍມີໃບ = ບໍ່ສະແດງ */
const myBudgetMenu = async (employeeId) => {
    const [statuses, allowed] = await Promise.all([
        (0, tenant_1.acrossBranches)(() => budgetRequest_1.BudgetRequest.findAll({ where: { employee_id: employeeId }, attributes: ["status"], raw: true })),
        (0, budgetRequestKit_1.canPropose)(employeeId),
    ]);
    return {
        show: allowed || statuses.length > 0,
        can_propose: allowed,
        to_settle: statuses.filter((r) => Number(r.status) === budgetRequest_1.BR_PAID).length,
        returned: statuses.filter((r) => Number(r.status) === budgetRequest_1.BR_RETURNED).length,
    };
};
exports.myBudgetMenu = myBudgetMenu;
/** ຈຳນວນວຽກຂອງ HR: ລໍອະນຸມັດ + (ບໍລິສັດບໍ່ມີໂມດູນບັນຊີ) ລໍຈ່າຍ / ລໍຢືນຢັນ */
const pendingBudgets = async () => budgetRequest_1.BudgetRequest.count({
    where: { status: { [sequelize_1.Op.in]: (await (0, accountingAccess_1.companyHasAccounting)()) ? budgetRequest_1.BR_WAITING : [...budgetRequest_1.BR_WAITING, budgetRequest_1.BR_APPROVED, budgetRequest_1.BR_SETTLING] } },
});
exports.pendingBudgets = pendingBudgets;
/** ຢູ່ໃນລາຍການອະນຸມັດ "ທີ່ຕັດສິນແລ້ວ": ທຸກໃບທີ່ບໍ່ແມ່ນຮ່າງ ແລະ ບໍ່ໄດ້ລໍ */
exports.DECIDED = { [sequelize_1.Op.notIn]: [...budgetRequest_1.BR_WAITING, budgetRequest_1.BR_DRAFT] };
