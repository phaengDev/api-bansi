"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.decideMyApproval = exports.getMyApprovalList = exports.getMyApprovals = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const leaveRequest_1 = __importDefault(require("../../models/leaveRequest"));
const leaveType_1 = __importDefault(require("../../models/leaveType"));
const attendanceRequest_1 = __importDefault(require("../../models/attendanceRequest"));
const attendance_1 = __importDefault(require("../../models/attendance"));
const salaryAdvance_1 = __importDefault(require("../../models/salaryAdvance"));
const employeeMovement_1 = __importDefault(require("../../models/employeeMovement"));
const movementController_1 = require("./movementController");
const resignation_1 = __importDefault(require("../../models/resignation"));
const resignationController_1 = require("./resignationController");
const asset_1 = require("../../models/asset");
const assetController_1 = require("./assetController");
const assetCategories_1 = require("./assetCategories");
const budgetRequest_1 = require("../../models/budgetRequest");
const budgetRequestController_1 = require("./budgetRequestController");
const budgetRequestKit_1 = require("./budgetRequestKit");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const attendanceController_1 = require("./attendanceController");
const leaveController_1 = require("./leaveController");
const correctionController_1 = require("./correctionController");
const advanceController_1 = require("./advanceController");
const approvers_1 = require("./approvers");
const workCalendar_1 = require("./workCalendar");
const dayParts_1 = require("./dayParts");
const session_1 = require("../../queries/session");
const payCurrency_1 = require("./payCurrency");
const otRequestController_1 = require("./otRequestController");
const shiftSwapController_1 = require("./shiftSwapController");
const payrollRules_1 = require("./payrollRules");
const workSchedule_1 = require("./workSchedule");
const requestChain_1 = require("./requestChain");
const branchView_1 = require("./branchView");
const branchScope_1 = require("../../utils/branchScope");
const tenant_1 = require("../../utils/tenant");
/**
 * ອະນຸມັດຄຳຂໍຜ່ານ app — ສະເພາະພະນັກງານທີ່ຜູກກັບບັນຊີຜູ້ໃຊ້ ແລະ HR ຕິກສິດແຕ່ລະປະເພດໃນຟອມຜູ້ໃຊ້ (ເວັບ).
 * ຫົວໜ້າສາຂາ (branch_scope): ສິດຂອງ HR ໃຊ້ໄດ້ສະເພາະຄຳຂໍຂອງສາຂາທີ່ຄຸມ (runInBranches); ຂັ້ນຫົວໜ້າທີມ ບໍ່ຂຶ້ນກັບສາຂາ.
 * ເຫັນຄຳຂໍຂອງທຸກຄົນ (ຄືໃນເວັບ) ຍົກເວັ້ນຂອງຕົນເອງ — ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້.
 * ອະນຸມັດ / ປະຕິເສດ ໃຊ້ຂັ້ນຕອນດຽວກັບເວັບ (ບັນທຶກມື້ລາ / ເວລາເຂົ້າວຽກ, ແຈ້ງຜູ້ຂໍ, ອັບເດດເງິນເດືອນຮ່າງ) ໂດຍຜູ້ອະນຸມັດ = ບັນຊີຜູ້ໃຊ້ທີ່ຜູກ.
 * ເບີກເງິນລ່ວງໜ້າ: ອະນຸມັດ / ປະຕິເສດ ຕາມຈຳນວນທີ່ຂໍ — ການຈ່າຍເງິນຍັງເຮັດຢູ່ເວັບ.
 * - GET /approve/me — ສິດ + ຈຳນວນທີ່ລໍຖ້າ (app ສະແດງເມນູສະເພາະຄົນທີ່ມີສິດ)
 * - GET /approve/me/:kind — ລໍຖ້າອະນຸມັດ (ເກົ່າສຸດກ່ອນ) + ທີ່ຕັດສິນແລ້ວໃນ 30 ມື້
 * - PUT /approve/me/:kind/:id/approve { note? }, PUT /approve/me/:kind/:id/reject { note? }
 * ສະເໜີງົບ (kind "budget"): ມີ PUT …/return { note } ສົ່ງກັບໃຫ້ແກ້ ນຳ; ລໍ = ໃບໃໝ່ ຫຼື ສ່ວນເກີນຕອນສະຫຼຸບ (budgetRequestController.budgetApproval)
 * ລາພັກລູກທີມ (kind "team"): ຫົວໜ້າທີມອະນຸມັດຂັ້ນທຳອິດ — ບໍ່ຕ້ອງມີສິດຈາກ HR, ເຫັນສະເພາະຄຳຂໍທີ່ລໍຕົນ (lead_id).
 * ລາພັກ (kind "leave", HR): ເຫັນທຸກຄຳຂໍ — ທີ່ຍັງລໍຫົວໜ້າທີມ = locked (ຕັດສິນບໍ່ໄດ້ຈົນກວ່າຫົວໜ້າອະນຸມັດ, ບໍ່ນັບໃນຈຳນວນ),
 * ຍົກເວັ້ນຜູ້ອະນຸມັດເປັນຫົວໜ້າທີມຂອງຄຳຂໍນັ້ນເອງ = ກົດເທື່ອດຽວໄດ້ທັງສອງຂັ້ນ (ຜ່ານ kind leave ຫຼື team)
 * OT (kind "overtime") ແລະ ແລກກະ (kind "swap"): ຂັ້ນຫົວໜ້າທີມ ແລະ ຂັ້ນສຸດທ້າຍ (approve_overtime) ຢູ່ໃນລາຍການດຽວ —
 * ລາຍການ / ການຕັດສິນ ຢູ່ otRequestController.otApproval / shiftSwapController.swapApproval (requestChain)
 */
const PENDING = 1;
const HISTORY_DAYS = 30;
const HISTORY_LIMIT = 30;
const personInclude = {
    model: employee_1.default,
    as: "employee",
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "basic_salary"],
    include: [
        { model: department_1.default, as: "department", attributes: ["depart_name"] },
        { model: position_1.default, as: "position", attributes: ["position_name"] },
    ],
};
const KINDS = ["leave", "correction", "advance", "movement", "resign", "asset", "team", "overtime", "swap", "budget"];
const HR_KINDS = ["leave", "correction", "advance", "movement", "resign", "asset", "budget"];
/** ປະເພດທີ່ມີຂັ້ນຫົວໜ້າທີມ + ຂັ້ນສຸດທ້າຍໃນລາຍການດຽວ */
const CHAINS = { overtime: otRequestController_1.otApproval, swap: shiftSwapController_1.swapApproval };
const isChain = (kind) => kind === "overtime" || kind === "swap";
/** ລາພັກທີ່ HR ຕັດສິນໄດ້ = ບໍ່ໄດ້ລໍຫົວໜ້າທີມ */
const notWaitingLead = { [sequelize_1.Op.or]: [{ lead_status: null }, { lead_status: { [sequelize_1.Op.ne]: leaveController_1.LEAD_WAITING } }] };
/** ສະຖານະແບບດຽວກັນທຸກປະເພດ (ເບີກເງິນ: ອະນຸມັດ / ຈ່າຍແລ້ວ / ຫັກຄົບ = approved) */
const stateOf = (kind, status) => {
    if (status === PENDING)
        return "pending";
    // ການເຄື່ອນໄຫວ: 2 ລໍວັນມີຜົນ / 5 ມີຜົນແລ້ວ = approved, 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ
    // ການລາອອກ: 2 ລໍມື້ສຸດທ້າຍ / 5 ອອກແລ້ວ = approved
    if (kind === "movement" || kind === "resign")
        return status === 3 ? "rejected" : status === 4 ? "cancelled" : "approved";
    if (kind === "advance")
        return status === 5 ? "rejected" : status === 6 ? "cancelled" : "approved";
    // ເບີກຊັບສິນ: 2 ລໍ HR ເບີກໃຫ້ / 5 ເບີກໃຫ້ແລ້ວ = approved
    if (kind === "asset")
        return status === 3 ? "rejected" : status === 4 ? "cancelled" : "approved";
    return status === 2 ? "approved" : status === 3 ? "rejected" : "cancelled";
};
const ADVANCE_STATES = { 2: "ອະນຸມັດແລ້ວ — ລໍຖ້າຈ່າຍ", 3: "ຈ່າຍແລ້ວ — ກຳລັງຫັກຄືນ", 4: "ຫັກຄືນຄົບແລ້ວ" };
const day = (date) => (0, moment_1.default)(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const period = (value) => (0, moment_1.default)(`${value}-01`).format("MM/YYYY");
const clock = (value) => (value ? (0, moment_1.default)(value).utcOffset(7 * 60).format("HH:mm") : null);
const times = (inText, outText) => inText && outText ? `${inText} – ${outText}` : inText ? `ເຂົ້າ ${inText}` : outText ? `ອອກ ${outText}` : "—";
/** ສິດຂອງຄົນທີ່ເອີ້ນ (ພະນັກງານ + ບັນຊີຜູ້ໃຊ້ທີ່ຜູກ) — ພະນັກງານ ແລະ ທີມ ອ່ານພ້ອມກັນ (ລະຫັດພະນັກງານຮູ້ຈາກ token / ບັນຊີ) */
const approverOf = async (req) => {
    const known = await (0, attendanceController_1.selfEmployeeId)(req);
    // ຫົວໜ້າທີມ: ມີລູກທີມ ຫຼື ມີຄຳຂໍທີ່ເຄີຍລໍຕົນ (ປ່ຽນໂຄງຮ່າງພາຍຫຼັງກໍ່ຍັງເຫັນ)
    const [self, user, member, asked, askedOt, askedSwap, settings, features] = await Promise.all([
        (0, attendanceController_1.selfEmployee)(req),
        known ? (0, session_1.accountOfEmployee)(known) : null,
        known ? employee_1.default.findOne({ where: { reports_to_id: known, work_status: workCalendar_1.WORKING }, attributes: ["_uuid"] }) : null,
        known ? leaveRequest_1.default.findOne({ where: { lead_id: known }, attributes: ["_uuid"] }) : null,
        known ? otRequestController_1.otApproval.asked(known) : false,
        known ? shiftSwapController_1.swapApproval.asked(known) : false,
        (0, payrollRules_1.loadPayrollSettings)(),
        (0, workSchedule_1.hrFeatures)(),
    ]);
    if ("code" in self)
        return self;
    const me = Number(self.employee._uuid);
    const rights = Object.fromEntries(HR_KINDS.map((k) => [k, !!user && Number(user[approvers_1.APPROVAL_FLAGS[k]]) === 1]));
    rights.team = !!member || !!asked;
    // OT / ແລກກະ: ຜູ້ມີສິດຂັ້ນສຸດທ້າຍ ຫຼື ຫົວໜ້າທີມ — ສະເພາະບໍລິສັດທີ່ເປີດໃຫ້ຂໍ OT / ໃຊ້ກະ
    const finalRight = !!user && Number(user.approve_overtime) === 1;
    rights.overtime = (finalRight || !!member || askedOt) && settings.ot_request_enabled;
    rights.swap = (finalRight || !!member || askedSwap) && features.useShifts;
    const branches = user ? (0, branchScope_1.readBranchScope)(user.branch_scope) : null;
    const chain = { me, userId: user ? Number(user.user_uuid) : null, hr: finalRight, branches };
    return { me, user, rights, chain, branches };
};
const modelOf = (kind) => (kind === "leave" || kind === "team" ? leaveRequest_1.default : kind === "correction" ? attendanceRequest_1.default : kind === "movement" ? employeeMovement_1.default
    : kind === "resign" ? resignation_1.default : kind === "asset" ? asset_1.AssetRequest : kind === "budget" ? budgetRequest_1.BudgetRequest : salaryAdvance_1.default);
/** ສະຖານະທີ່ລໍຜູ້ອະນຸມັດ / ທີ່ຕັດສິນແລ້ວ (ສະເໜີງົບ: ລໍມີ 2 ແບບ, ຮ່າງບໍ່ສະແດງ) */
const waitingOf = (kind) => (kind === "budget" ? { [sequelize_1.Op.in]: budgetRequest_1.BR_WAITING } : PENDING);
const decidedOf = (kind) => (kind === "budget" ? budgetRequestController_1.DECIDED : { [sequelize_1.Op.ne]: PENDING });
/** ຂັ້ນຫົວໜ້າທີມ: "ລໍຖ້າ" = ລໍຕົນ; ອະນຸມັດແລ້ວ = ສົ່ງຕໍ່ HR */
const isPending = (kind, r) => (kind === "team" ? Number(r.status) === PENDING && Number(r.lead_status) === leaveController_1.LEAD_WAITING : Number(r.status) === PENDING);
/** ສະແກນຂອງມື້ທີ່ຂໍແກ້ (ພະນັກງານ|ວັນທີ → ແຖວ) — query ດຽວສຳລັບທຸກຄຳຂໍ */
const scansOf = async (rows) => {
    const scans = rows.length ? await attendance_1.default.findAll({
        where: { [sequelize_1.Op.or]: rows.map((r) => ({ employee_id: r.employee_id, work_date: r.work_date })) }, attributes: ["employee_id", "work_date", "check_in", "check_out", "parts"],
    }) : [];
    const byDay = new Map();
    for (const scan of scans)
        if (!byDay.has(`${scan.employee_id}|${scan.work_date}`))
            byDay.set(`${scan.employee_id}|${scan.work_date}`, scan);
    return (r) => byDay.get(`${r.employee_id}|${r.work_date}`) ?? null;
};
/**
 * ຄຳຂໍ → ຮູບແບບດຽວກັນສຳລັບ app: ຫົວຂໍ້, ລາຍລະອຽດ (lines), ຄຳເຕືອນ (warn), ເຫດຜົນ, ຜົນການຕັດສິນ.
 * ຂໍ້ມູນເສີມ (ສິດວັນລາ, ສະແກນ, ເບີກຄ້າງ, ຊື່ໃນການເຄື່ອນໄຫວ) ອ່ານເທື່ອດຽວສຳລັບທຸກແຖວ
 */
const itemsOf = async (kind, rows, me) => {
    if (kind === "budget") {
        const [cards, branchOf] = await Promise.all([(0, budgetRequestController_1.budgetApproval)(rows), (0, branchView_1.branchNamer)()]);
        return rows.map((row, index) => ({
            _uuid: row._uuid, kind, ...cards[index], locked: null, reason: row.reason ?? null, files: [...cards[index].budget.quotes ?? [], ...cards[index].budget.receipts ?? []],
            created_at: row.submittedAt ?? row.createdAt, reviewed_at: row.reviewedAt ?? null, review_note: row.review_note ?? null, reviewer: cards[index].budget.reviewer,
            person: (0, requestChain_1.approvalPerson)(row.employee?.get({ plain: true }) ?? {}, branchOf),
        }));
    }
    const waiting = rows.filter((row) => isPending(kind, row));
    const leaveLike = kind === "leave" || kind === "team";
    const asked = waiting.filter((r) => leaveLike && r.leave_type_id);
    const [reviewers, balances, scanOf, owedOf, names, assetCats, branchOf] = await Promise.all([
        (0, requestChain_1.reviewerNames)(rows.map((r) => Number(r.reviewedbyid) || 0)),
        asked.length ? (0, leaveController_1.leaveBalances)(asked.map((r) => ({ employeeId: r.employee_id, year: String(r.start_date).slice(0, 4) }))) : null,
        kind === "correction" ? scansOf(waiting) : null,
        kind === "advance" ? (0, advanceController_1.advanceBalances)(waiting.map((r) => r.employee_id)) : null,
        kind === "movement" ? (0, movementController_1.movementNames)(rows) : null,
        kind === "asset" ? (0, assetCategories_1.assetCategories)() : null,
        (0, branchView_1.branchNamer)(),
    ]);
    return Promise.all(rows.map(async (row) => {
        const r = row.get({ plain: true });
        /** ເງິນເບີກ / ເງິນເດືອນ ເປັນສະກຸນຂອງເງິນເບີກ (= ສະກຸນເງິນເດືອນຂອງຄົນນັ້ນ, null = ກີບ) */
        const pay = kind === "advance" ? await (0, payCurrency_1.currencyFx)(r.currency_id) : payCurrency_1.BASE_FX;
        const money = (value) => (0, payCurrency_1.moneyText)(value, pay);
        const e = r.employee ?? {};
        const pending = isPending(kind, r);
        const lines = [];
        const warn = [];
        /** ລາພັກທີ່ຍັງລໍຫົວໜ້າທີມຄົນອື່ນ — app ສະແດງແຕ່ບໍ່ມີປຸ່ມ */
        let locked = null;
        let title = "";
        if (kind === "leave" || kind === "team") {
            title = r.type?.name ?? "ລາພັກ";
            lines.push((0, leaveController_1.leaveSpanText)(r));
            if (pending && r.leave_type_id) {
                // ສິດທີ່ເຫຼືອຂອງປະເພດນີ້ (ບໍ່ນັບຄຳຂໍນີ້) — ໃຫ້ຜູ້ອະນຸມັດເຫັນກ່ອນຕັດສິນ
                const balance = (await balances(r.employee_id, String(r.start_date).slice(0, 4), r._uuid)).find((b) => b._uuid === r.leave_type_id);
                if (balance && balance.remaining !== null) {
                    lines.push(`ສິດ${balance.name}ເຫຼືອ ${balance.remaining} ມື້`);
                    if ((0, leaveController_1.leaveDaysOf)(r) > balance.remaining)
                        warn.push(`ເກີນສິດ ${(0, leaveController_1.leaveDaysOf)(r) - balance.remaining} ມື້ — ອະນຸມັດແລ້ວຈະເປັນ ${balance.paid ? "ໄດ້ເງິນເດືອນຕາມປະເພດ" : "ບໍ່ໄດ້ເງິນເດືອນ"}`);
                }
            }
            if (kind === "team") {
                if (Number(r.lead_status) === leaveController_1.LEAD_APPROVED) {
                    lines.push(Number(r.status) === PENDING ? "ສົ່ງຕໍ່ HR ແລ້ວ — ລໍ HR ອະນຸມັດ" : Number(r.status) === 2 ? "HR ອະນຸມັດແລ້ວ" : Number(r.status) === 3 ? "HR ບໍ່ອະນຸມັດ" : "ພະນັກງານຍົກເລີກ");
                }
            }
            else {
                if (pending && Number(r.lead_status) === leaveController_1.LEAD_WAITING) {
                    if (Number(r.lead_id) === me)
                        lines.push("ທ່ານເປັນຫົວໜ້າທີມຂອງຄົນນີ້ — ອະນຸມັດເທື່ອດຽວ ໄດ້ທັງຂັ້ນຫົວໜ້າ ແລະ HR");
                    else
                        locked = `ລໍຫົວໜ້າທີມ${r.lead ? ` (${(0, approvers_1.fullName)(r.lead)})` : ""} ອະນຸມັດກ່ອນ`;
                }
                if (Number(r.lead_status) === leaveController_1.LEAD_APPROVED)
                    lines.push(`✓ ຫົວໜ້າທີມ${r.lead ? ` (${(0, approvers_1.fullName)(r.lead)})` : ""} ອະນຸມັດແລ້ວ${r.lead_note ? `: ${r.lead_note}` : ""}`);
                if (Number(r.lead_status) === leaveController_1.LEAD_REJECTED)
                    lines.push(`ຫົວໜ້າທີມ${r.lead ? ` (${(0, approvers_1.fullName)(r.lead)})` : ""} ບໍ່ອະນຸມັດ`);
                if (!pending)
                    lines.push(Number(r.leave_type) === 2 ? "ໄດ້ເງິນເດືອນ" : "ບໍ່ໄດ້ເງິນເດືອນ");
            }
        }
        else if (kind === "correction") {
            title = `ລືມສະແກນ ${day(r.work_date)}`;
            // ມື້ຫຼາຍຊ່ວງ (ກະແບ່ງ / ກະເພີ່ມ): ຂໍແກ້ສະເພາະ 1 ຊ່ວງ — ບອກຊ່ວງ ແລະ ເວລາທີ່ສະແກນໄວ້ຂອງຊ່ວງນັ້ນ
            const part = r.part === null || r.part === undefined ? null : Number(r.part);
            const parts = part === null ? null : (0, dayParts_1.partsOfRow)(scanOf ? scanOf(r) : null);
            if (part !== null)
                lines.push(parts?.[part] ? (0, dayParts_1.partLabel)(parts, part) : `ຊ່ວງ ${part + 1}`);
            lines.push(`ຂໍ: ${times(r.check_in, r.check_out)}`);
            if (pending) {
                const scan = scanOf(r);
                const recorded = parts?.[part];
                lines.push(`ສະແກນໄວ້: ${recorded ? times(clock(recorded.in ? new Date(recorded.in) : null), clock(recorded.out ? new Date(recorded.out) : null)) : times(clock(scan?.check_in), clock(scan?.check_out))}`);
            }
        }
        else if (kind === "movement") {
            // ຜູ້ມີສິດອະນຸມັດເຫັນເງິນເດືອນທີ່ຈະປ່ຽນ (ຕ້ອງໃຊ້ຕັດສິນ)
            title = (0, movementController_1.movementTitle)(row);
            lines.push(...(await (0, movementController_1.movementLines)(row, true, names)));
            if (r.decision_no)
                lines.push(`ເລກທີ: ${r.decision_no}`);
            if (!pending && Number(r.status) === 2)
                lines.push("ອະນຸມັດແລ້ວ — ລໍວັນມີຜົນ");
        }
        else if (kind === "resign") {
            // ຜູ້ມີສິດອະນຸມັດເຫັນເງິນຊົດເຊີຍ (ຕ້ອງໃຊ້ຕັດສິນ)
            title = (0, resignationController_1.resignTitle)(r);
            lines.push(...(await (0, resignationController_1.resignLines)(row)));
            if (!pending && Number(r.status) === 2)
                lines.push("ອະນຸມັດແລ້ວ — ລໍມື້ສຸດທ້າຍ");
            if (!pending && Number(r.status) === 5)
                lines.push("ອອກແລ້ວ");
        }
        else if (kind === "asset") {
            title = (0, assetController_1.assetRequestTitle)(r);
            lines.push(...(0, assetController_1.assetRequestLines)(r, assetCats));
        }
        else {
            title = `ເບີກເງິນ ${money(r.amount)}`;
            lines.push(`ຜ່ອນ ${r.installments} ເດືອນ · ຫັກ ${money(r.monthly_deduction)}/ເດືອນ · ເລີ່ມ ${period(r.start_period)}`);
            if (pending) {
                lines.push(`ເງິນເດືອນພື້ນຖານ ${money(e.basic_salary)}`);
                const owed = owedOf(r.employee_id);
                if (owed > 0)
                    warn.push(`ຍັງຄ້າງເບີກເກົ່າ ${money(owed)}`);
            }
            else if (ADVANCE_STATES[Number(r.status)]) {
                lines.push(ADVANCE_STATES[Number(r.status)]);
            }
        }
        // ລາພັກລູກທີມ: ສະຖານະ / ໝາຍເຫດ / ເວລາ = ຂອງການຕັດສິນຂັ້ນຫົວໜ້າ
        const team = kind === "team";
        return {
            _uuid: r._uuid,
            kind,
            state: team
                ? (pending ? "pending" : Number(r.lead_status) === leaveController_1.LEAD_APPROVED ? "approved" : Number(r.lead_status) === leaveController_1.LEAD_REJECTED ? "rejected" : stateOf("leave", Number(r.status)))
                : stateOf(kind, Number(r.status)),
            title,
            lines,
            warn,
            locked,
            reason: r.reason ?? null,
            // ໃບລາທີ່ແນບ (ລາພັກ) — app ເປີດຜ່ານ GET /leave/me/file/:id (ຜູ້ມີສິດອະນຸມັດລາພັກເປີດໄດ້)
            files: (r.files ?? []).map((f) => ({ _uuid: f._uuid, original_name: f.original_name, mime_type: f.mime_type, file_size: f.file_size })),
            created_at: r.createdAt,
            reviewed_at: team ? r.lead_at ?? null : r.reviewedAt ?? null,
            review_note: team ? r.lead_note ?? null : r.review_note ?? null,
            reviewer: team ? (r.lead ? (0, approvers_1.fullName)(r.lead) : null) : reviewers.get(Number(r.reviewedbyid)) ?? null,
            person: (0, requestChain_1.approvalPerson)(e, branchOf),
        };
    }));
};
/**
 * GET /approve/me — ສິດຂອງຂ້ອຍ + ຈຳນວນຄຳຂໍທີ່ລໍຖ້າ (ບໍ່ລວມຂອງຕົນເອງ); ບໍ່ມີສິດ = ທຸກອັນ false.
 * budget = ສະເໜີງົບຂອງຂ້ອຍ: ສະແດງເມນູບໍ (ສະເໜີໄດ້ ຫຼື ເຄີຍມີໃບ) + ຈຳນວນໃບທີ່ຕ້ອງສະຫຼຸບການໃຊ້ (ໜ້າຈໍຫຼັກຂອງ app ແລະ ເວັບ ອ່ານຈາກນີ້ ບໍ່ຕ້ອງຖາມແຍກ)
 */
const getMyApprovals = async (req, res) => {
    try {
        const who = await approverOf(req);
        if ("code" in who) {
            res.status(who.code).json({ message: who.message });
            return;
        }
        const pending = Object.fromEntries(await Promise.all(KINDS.map(async (kind) => [
            kind,
            !who.rights[kind]
                ? 0
                : isChain(kind)
                    ? await CHAINS[kind].count(who.chain)
                    : kind === "team"
                        ? await leaveRequest_1.default.count({ where: { lead_id: who.me, status: PENDING, lead_status: leaveController_1.LEAD_WAITING } })
                        : await (0, tenant_1.runInBranches)(who.branches, () => modelOf(kind).count({ where: { status: waitingOf(kind), employee_id: { [sequelize_1.Op.ne]: who.me }, ...(kind === "leave" ? notWaitingLead : {}) } })),
        ])));
        res.status(200).json({ rights: who.rights, pending, budget: await (0, budgetRequestController_1.myBudgetMenu)(who.me) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my approvals");
    }
};
exports.getMyApprovals = getMyApprovals;
/** GET /approve/me/:kind — ລໍຖ້າອະນຸມັດ (ເກົ່າສຸດກ່ອນ) + ທີ່ຕັດສິນແລ້ວໃນ 30 ມື້ (ໃໝ່ສຸດກ່ອນ) */
const getMyApprovalList = async (req, res) => {
    try {
        const kind = req.params.kind;
        if (!KINDS.includes(kind)) {
            res.status(404).json({ message: "ບໍ່ພົບປະເພດຄຳຂໍ" });
            return;
        }
        const who = await approverOf(req);
        if ("code" in who) {
            res.status(who.code).json({ message: who.message });
            return;
        }
        if (!who.rights[kind]) {
            res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍປະເພດນີ້" });
            return;
        }
        if (isChain(kind)) {
            res.status(200).json(await CHAINS[kind].list(who.chain));
            return;
        }
        const model = modelOf(kind);
        const leaveLike = kind === "leave" || kind === "team";
        const include = [personInclude, ...(leaveLike ? [{ model: leaveType_1.default, as: "type", attributes: ["name"] }, leaveController_1.leaveFileInclude, leaveController_1.leadInclude] : []), ...(kind === "budget" ? budgetRequestKit_1.partsInclude : [])];
        const notMine = { employee_id: { [sequelize_1.Op.ne]: who.me } };
        const since = (0, moment_1.default)().subtract(HISTORY_DAYS, "days").toDate();
        // ລາພັກລູກທີມ: ລໍຕົນ / ທີ່ຕົນຕັດສິນແລ້ວໃນ 30 ມື້; ລາພັກ (HR): ທຸກຄຳຂໍ (ທີ່ລໍຫົວໜ້າທີມ = locked)
        const pendingWhere = kind === "team"
            ? { lead_id: who.me, status: PENDING, lead_status: leaveController_1.LEAD_WAITING }
            : { ...notMine, status: waitingOf(kind) };
        const recentWhere = kind === "team"
            ? { lead_id: who.me, lead_status: { [sequelize_1.Op.in]: [leaveController_1.LEAD_APPROVED, leaveController_1.LEAD_REJECTED] }, lead_at: { [sequelize_1.Op.gte]: since } }
            : { ...notMine, status: decidedOf(kind), updatedAt: { [sequelize_1.Op.gte]: since } };
        const [pending, recent] = await (0, tenant_1.runInBranches)(kind === "team" ? null : who.branches, () => Promise.all([
            model.findAll({ where: pendingWhere, include, order: [["createdAt", "ASC"], ["_uuid", "ASC"]] }),
            model.findAll({
                where: recentWhere,
                include,
                order: [[kind === "team" ? "lead_at" : "updatedAt", "DESC"], ["_uuid", "DESC"]],
                limit: HISTORY_LIMIT,
            }),
        ]));
        res.status(200).json({ pending: await itemsOf(kind, pending, who.me), recent: await itemsOf(kind, recent, who.me) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting approval list");
    }
};
exports.getMyApprovalList = getMyApprovalList;
const HANDLERS = {
    leave: { approve: leaveController_1.approveLeave, reject: leaveController_1.rejectLeave },
    correction: { approve: correctionController_1.approveCorrection, reject: correctionController_1.rejectCorrection },
    advance: { approve: advanceController_1.approveAdvance, reject: advanceController_1.rejectAdvance },
    movement: { approve: movementController_1.approveMovement, reject: movementController_1.rejectMovement },
    resign: { approve: resignationController_1.approveResignation, reject: resignationController_1.rejectResignation },
    asset: { approve: assetController_1.approveAssetRequest, reject: assetController_1.rejectAssetRequest },
    budget: { approve: budgetRequestController_1.approveBudgetRequest, reject: budgetRequestController_1.rejectBudgetRequest, return: budgetRequestController_1.returnBudgetRequest },
};
/** PUT /approve/me/:kind/:id/:action (approve | reject | return ສະເພາະສະເໜີງົບ) { note? } — ຂັ້ນຕອນດຽວກັບເວັບ; app ສົ່ງແຕ່ໝາຍເຫດ (ປະເພດ / ຈຳນວນເງິນ ຕາມຄຳຂໍ) */
const decideMyApproval = async (req, res) => {
    try {
        const kind = req.params.kind;
        const action = req.params.action;
        if (!KINDS.includes(kind) || !(["approve", "reject"].includes(action) || (action === "return" && kind === "budget"))) {
            res.status(404).json({ message: "ບໍ່ພົບຄຳສັ່ງ" });
            return;
        }
        const who = await approverOf(req);
        if ("code" in who) {
            res.status(who.code).json({ message: who.message });
            return;
        }
        if (isChain(kind)) {
            if (!who.rights[kind]) {
                res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍປະເພດນີ້" });
                return;
            }
            const note = String(req.body?.note ?? "").trim().slice(0, 255) || null;
            const result = await CHAINS[kind].decide(Number((0, bansiHelpers_1.decodeId)(req)) || 0, who.chain, action === "approve", note);
            res.status(result.code).json({ message: result.message });
            return;
        }
        // ຫົວໜ້າທີມ: ກວດວ່າຄຳຂໍລໍຕົນຢູ່ (ໃນ decideLeaveAsLead) — ບໍ່ຕ້ອງມີບັນຊີຜູ້ໃຊ້
        if (kind === "team") {
            // ຫົວໜ້າທີມທີ່ມີສິດອະນຸມັດລາພັກ (HR) ນຳ: ອະນຸມັດເທື່ອດຽວ = ທັງສອງຂັ້ນ (ຂັ້ນຕອນຂອງ HR)
            const row = action === "approve" && who.rights.leave && who.user
                ? await (0, tenant_1.runInBranches)(who.branches, () => leaveRequest_1.default.findByPk((0, bansiHelpers_1.decodeId)(req), { attributes: ["_uuid", "employee_id", "status", "lead_id", "lead_status"] }))
                : null;
            if (row && Number(row.lead_id) === who.me && Number(row.lead_status) === leaveController_1.LEAD_WAITING && Number(row.status) === PENDING && Number(row.employee_id) !== who.me) {
                req.user = { ...req.user, sub: who.user.user_uuid };
                req.leadSelf = who.me;
                req.body = { note: req.body?.note };
                await HANDLERS.leave.approve(req, res);
                return;
            }
            const note = String(req.body?.note ?? "").trim().slice(0, 255) || null;
            await (0, leaveController_1.decideLeaveAsLead)(Number((0, bansiHelpers_1.decodeId)(req)) || 0, who.me, action === "approve", note, res);
            return;
        }
        if (!who.rights[kind] || !who.user) {
            res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດຄຳຂໍປະເພດນີ້" });
            return;
        }
        // ຄຳຂໍນອກສາຂາທີ່ຄຸມ = ບໍ່ພົບ
        const row = await (0, tenant_1.runInBranches)(who.branches, () => modelOf(kind).findByPk((0, bansiHelpers_1.decodeId)(req), { attributes: ["_uuid", "employee_id"] }));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບຄຳຂໍ" });
            return;
        }
        if (Number(row.employee_id) === who.me) {
            res.status(403).json({ message: "ອະນຸມັດຄຳຂໍຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນ ຫຼື HR ເປັນຜູ້ອະນຸມັດ" });
            return;
        }
        // ຜູ້ອະນຸມັດ = ບັນຊີຜູ້ໃຊ້ທີ່ຜູກ (reviewedbyid / ຜູ້ບັນທຶກເວລາ) ຄືກັບອະນຸມັດໃນເວັບ
        req.user = { ...req.user, sub: who.user.user_uuid };
        // ລາພັກທີ່ລໍຂ້ອຍເປັນຫົວໜ້າທີມ = ຜ່ານທັງສອງຂັ້ນ (ລໍຫົວໜ້າຄົນອື່ນ = ຍັງບລັອກ)
        req.leadSelf = who.me;
        req.body = { note: req.body?.note };
        await HANDLERS[kind][action](req, res);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deciding approval");
    }
};
exports.decideMyApproval = decideMyApproval;
