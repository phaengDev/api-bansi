"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MOVEMENT_REJECTED = exports.MOVEMENT_PENDING = exports.MOVEMENT_CANCELLED = exports.MOVEMENT_APPROVED = exports.MOVEMENT_APPLIED = exports.pendingMovements = exports.downloadMovementFile = exports.cancelMovement = exports.rejectMovement = exports.approveMovement = exports.scheduleMovementApply = exports.applyDueMovements = exports.updateMovement = exports.createMovement = exports.getMovementCurrent = exports.getMovements = exports.approverUser = exports.movementTitle = exports.movementLines = exports.movementNames = exports.currencyChangeProblem = exports.LOCKED_EMPLOYEE_FIELDS = exports.MOVEMENT_KINDS = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const employeeMovement_1 = __importStar(require("../../models/employeeMovement"));
Object.defineProperty(exports, "MOVEMENT_APPLIED", { enumerable: true, get: function () { return employeeMovement_1.MOVEMENT_APPLIED; } });
Object.defineProperty(exports, "MOVEMENT_APPROVED", { enumerable: true, get: function () { return employeeMovement_1.MOVEMENT_APPROVED; } });
Object.defineProperty(exports, "MOVEMENT_CANCELLED", { enumerable: true, get: function () { return employeeMovement_1.MOVEMENT_CANCELLED; } });
Object.defineProperty(exports, "MOVEMENT_PENDING", { enumerable: true, get: function () { return employeeMovement_1.MOVEMENT_PENDING; } });
Object.defineProperty(exports, "MOVEMENT_REJECTED", { enumerable: true, get: function () { return employeeMovement_1.MOVEMENT_REJECTED; } });
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const branch_1 = __importDefault(require("../../models/branch"));
const hrOption_1 = __importDefault(require("../../models/hrOption"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const salaryAccess_1 = require("../../middleware/salaryAccess");
const hrHelpers_1 = require("./hrHelpers");
const notificationController_1 = require("./notificationController");
const approvers_1 = require("./approvers");
const payrollController_1 = require("./payrollController");
const payCycle_1 = require("./payCycle");
const movementTimeline_1 = require("./movementTimeline");
const workCalendar_1 = require("./workCalendar");
const tenantSchema_1 = require("../../utils/tenantSchema");
const session_1 = require("../../queries/session");
const branchScope_1 = require("../../utils/branchScope");
const tenant_1 = require("../../utils/tenant");
const payrollRules_1 = require("./payrollRules");
const payCurrency_1 = require("./payCurrency");
const currencies_1 = require("../../queries/currencies");
const payTerms_1 = require("./payTerms");
const salaryAdvance_1 = __importDefault(require("../../models/salaryAdvance"));
/**
 * ການເຄື່ອນໄຫວພະນັກງານ — HR ສະເໜີ (ເລື່ອນ/ຫຼຸດຕຳແໜ່ງ, ຍ້າຍພະແນກ/ສາຂາ, ປັບເງິນເດືອນ, ຜ່ານທົດລອງວຽກ, ຕໍ່ສັນຍາ …) →
 * ຜູ້ມີສິດ approve_movement ອະນຸມັດ (ເວັບ ຫຼື app) → ມີຜົນໃນວັນທີກຳນົດ: ຂໍ້ມູນພະນັກງານປ່ຽນ (ມື້ນີ້ ຫຼື ລະບົບປ່ຽນໃຫ້ເອງ
 * ເມື່ອຮອດວັນ). ເງິນເດືອນຂອງເດືອນທີ່ປ່ຽນແບ່ງຕາມມື້ (payTerms). ຫຼັງເຂົ້າວຽກແລ້ວ ພະແນກ / ຕຳແໜ່ງ / ສາຂາ / ເງິນເດືອນ ປ່ຽນໄດ້ຜ່ານນີ້ເທົ່ານັ້ນ.
 * ແຕ່ລະຄົນມີການເຄື່ອນໄຫວທີ່ຍັງບໍ່ມີຜົນໄດ້ເທື່ອລະອັນ (ລໍຖ້າອະນຸມັດ / ລໍວັນມີຜົນ).
 * ປ່ຽນສະກຸນເງິນເດືອນ (currency): ມີຜົນມື້ທຳອິດຂອງຮອບເງິນເດືອນ, ຕ້ອງໃສ່ເງິນເດືອນໃໝ່ເປັນສະກຸນໃໝ່, ບໍ່ມີເງິນເບີກຄ້າງ;
 * ມີຜົນແລ້ວ = ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນສະກຸນເກົ່າ ສິ້ນສຸດ (HR ຕັ້ງໃໝ່ເປັນສະກຸນໃໝ່)
 */
exports.MOVEMENT_KINDS = [1, 2, 3, 4, 5, 6, 7];
/** ປະເພດທີ່ບໍ່ຕ້ອງປ່ຽນຂໍ້ມູນກໍ່ໄດ້ (ບັນທຶກເປັນປະຫວັດ) */
const RECORD_ONLY_KINDS = [5, 7];
const KIND_NAMES = {
    1: "ເລື່ອນຕຳແໜ່ງ", 2: "ຫຼຸດຕຳແໜ່ງ", 3: "ຍ້າຍ", 4: "ປັບເງິນເດືອນ", 5: "ຜ່ານທົດລອງວຽກ", 6: "ຕໍ່ສັນຍາ", 7: "ອື່ນໆ",
};
/** ຊ່ອງທີ່ມີຜົນຕໍ່ເງິນເດືອນ — ວັນມີຜົນຕ້ອງບໍ່ຢູ່ໃນເດືອນທີ່ຈ່າຍແລ້ວ */
const MONEY_FIELDS = ["salary", "position", "currency"];
/** ພາຍຫຼັງເຂົ້າວຽກ ປ່ຽນໄດ້ຜ່ານການເຄື່ອນໄຫວ — ຍົກເວັ້ນຜູ້ມີສິດອະນຸມັດ (ຕັ້ງຂໍ້ມູນເລີ່ມຕົ້ນ ເຊັ່ນ ໃສ່ສາຂາໃຫ້ພະນັກງານເກົ່າ) — employeeController ກວດ */
exports.LOCKED_EMPLOYEE_FIELDS = ["department_id", "position_id", "branch_id", "basic_salary", "currency_id"];
/** ສະຖານະເງິນເບີກທີ່ຍັງບໍ່ຈົບ (ລໍຖ້າ / ອະນຸມັດ / ກຳລັງຫັກຄືນ) — ປ່ຽນສະກຸນເງິນເດືອນບໍ່ໄດ້ */
const OPEN_ADVANCE = [1, 2, 3];
/**
 * ປ່ຽນສະກຸນເງິນເດືອນຂອງຄົນນີ້ໄດ້ບໍ: ວັນມີຜົນຕ້ອງເປັນມື້ທຳອິດຂອງຮອບເງິນເດືອນ (ທັງຮອບເປັນສະກຸນດຽວ) ແລະ ບໍ່ມີເງິນເບີກທີ່ຍັງບໍ່ຈົບ
 * (ເງິນເບີກເປັນສະກຸນເກົ່າ ຫັກຈາກເງິນເດືອນສະກຸນໃໝ່ບໍ່ໄດ້) — ຄືນຂໍ້ຄວາມ ຫຼື null
 */
const currencyChangeProblem = async (employeeId, effective) => {
    if (await salaryAdvance_1.default.count({ where: { employee_id: employeeId, status: { [sequelize_1.Op.in]: OPEN_ADVANCE } } })) {
        return "ຍັງມີເງິນເບີກລ່ວງໜ້າທີ່ລໍຖ້າ / ຍັງຫັກບໍ່ໝົດ (ເປັນສະກຸນເກົ່າ) — ໃຫ້ຈົບກ່ອນ ຈຶ່ງປ່ຽນສະກຸນເງິນເດືອນໄດ້";
    }
    if (effective === null)
        return null;
    const period = await (0, payCycle_1.payrollPeriodOf)(effective);
    const [cycle, next] = await Promise.all([(0, payCycle_1.cycleOf)(period), (0, payCycle_1.cycleOf)((0, payCycle_1.nextPeriod)(period))]);
    if (effective === cycle.start)
        return null;
    return `ປ່ຽນສະກຸນເງິນເດືອນມີຜົນໄດ້ສະເພາະມື້ທຳອິດຂອງຮອບເງິນເດືອນ — ເລືອກວັນທີ ${day(next.start)} (ຮອບ ${day(next.start)} – ${day(next.end)})`;
};
exports.currencyChangeProblem = currencyChangeProblem;
const OPEN = [employeeMovement_1.MOVEMENT_PENDING, employeeMovement_1.MOVEMENT_APPROVED];
const MOVE_OUT = "ຍ້າຍພະນັກງານໄປສາຂາອື່ນ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ເຮັດ";
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
const day = (date) => (0, moment_1.default)(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
const same = (a, b) => (a === null || a === undefined || a === "" ? null : String(a)) === (b === null || b === undefined || b === "" ? null : String(b));
const uploadedFile = (req) => req.files?.[0] ?? req.file;
const discardFile = (req) => {
    const file = uploadedFile(req);
    if (file)
        (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.DOCUMENT_DIR, file.filename));
};
const employeeInclude = {
    model: employee_1.default,
    as: "employee",
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id", "work_status", "currency_id"],
    include: [
        { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
        { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
    ],
};
/** ຊື່ຂອງ id ທີ່ອ້າງເຖິງ (ພະແນກ, ຕຳແໜ່ງ, ສາຂາ, ປະເພດພະນັກງານ, ຜູ້ໃຊ້) */
const namesOf = async (rows) => {
    const ids = (from, to) => [...new Set(rows.flatMap((r) => [r[from], r[to]]).filter((v) => v !== null && v !== undefined).map(Number))];
    const users = [...new Set(rows.flatMap((r) => [r.createdbyid, r.reviewedbyid]).filter(Boolean).map(Number))];
    const [departments, positions, branches, types, people, fxOf] = await Promise.all([
        department_1.default.findAll({ where: { _uuid: ids("from_department_id", "to_department_id") }, attributes: ["_uuid", "depart_name"], raw: true }),
        position_1.default.findAll({ where: { _uuid: ids("from_position_id", "to_position_id") }, attributes: ["_uuid", "position_name"], raw: true }),
        branch_1.default.findAll({ where: { _uuid: ids("from_branch_id", "to_branch_id") }, attributes: ["_uuid", "name"], raw: true }),
        hrOption_1.default.findAll({ where: { _uuid: ids("from_employee_type_id", "to_employee_type_id") }, attributes: ["_uuid", "name"], raw: true }),
        users.length
            ? userModel_1.default.findAll({ where: { user_uuid: users }, attributes: ["user_uuid", "user_name"], include: [{ model: employee_1.default, as: "employee", attributes: ["first_name", "last_name"] }] })
            : Promise.resolve([]),
        (0, payrollRules_1.payFxOfCompany)(),
    ]);
    return {
        /** currency_id → ສະກຸນ (ບໍ່ໄດ້ຕັ້ງ = ຂອງບໍລິສັດ) — ເງິນເດືອນພື້ນຖານ ເກົ່າ → ໃໝ່ ເປັນສະກຸນຂອງແຕ່ລະຝັ່ງ */
        fxOf,
        department: new Map(departments.map((d) => [Number(d._uuid), String(d.depart_name)])),
        position: new Map(positions.map((p) => [Number(p._uuid), String(p.position_name)])),
        branch: new Map(branches.map((b) => [Number(b._uuid), String(b.name)])),
        employee_type: new Map(types.map((x) => [Number(x._uuid), String(x.name)])),
        user: new Map(people.map((u) => [Number(u.user_uuid), (0, approvers_1.fullName)(u.employee) || String(u.user_name)])),
    };
};
const movementNames = (rows) => namesOf(rows);
exports.movementNames = movementNames;
/** ຄ່າຂອງຊ່ອງເປັນຂໍ້ຄວາມ (ສາຂາ null = ສຳນັກງານໃຫຍ່); currencyId = ສະກຸນຂອງເງິນເດືອນຝັ່ງນັ້ນ */
const labelOf = (field, value, names, currencyId) => {
    if (field === "salary")
        return value === null || value === undefined ? "—" : (0, payCurrency_1.moneyText)(value, names.fxOf(currencyId));
    if (field === "currency") {
        const fx = names.fxOf(value);
        return `${fx.code} · ${fx.name_la}`;
    }
    if (field === "contract_end")
        return value ? day(value) : "ບໍ່ມີກຳນົດ";
    if (field === "branch" && !value)
        return "ສຳນັກງານໃຫຍ່";
    if (value === null || value === undefined)
        return "—";
    return names[field]?.get(Number(value)) ?? "—";
};
const FIELD_LABELS = {
    department: "ພະແນກ", position: "ຕຳແໜ່ງ", branch: "ສາຂາ", salary: "ເງິນເດືອນ", employee_type: "ປະເພດພະນັກງານ", contract_end: "ສັນຍາສິ້ນສຸດ",
    currency: "ສະກຸນເງິນເດືອນ",
};
/** ແຖວ → ຮູບແບບສົ່ງອອກ: changes = [{ field, label, from, to }] (ເງິນເດືອນເຊື່ອງ ເມື່ອບໍ່ມີສິດເງິນເດືອນ) */
const present = (row, names, showSalary) => {
    const r = row.get({ plain: true });
    const fields = (0, movementTimeline_1.fieldsOf)(r);
    // ສະກຸນຂອງເງິນເດືອນ: ປ່ຽນສະກຸນນຳ = ສະກຸນເກົ່າ → ໃໝ່, ບໍ່ດັ່ງນັ້ນ = ສະກຸນປັດຈຸບັນຂອງພະນັກງານ
    const moved = fields.includes("currency");
    const fromCurrency = moved ? r.from_currency_id : r.employee?.currency_id;
    const toCurrency = moved ? r.to_currency_id : r.employee?.currency_id;
    const changes = fields.map((field) => {
        const [from, to] = movementTimeline_1.MOVEMENT_COLUMNS[field];
        const hide = (field === "salary" || field === "currency") && !showSalary;
        return {
            field, label: FIELD_LABELS[field],
            from: hide ? null : labelOf(field, r[from], names, fromCurrency), to: hide ? null : labelOf(field, r[to], names, toCurrency),
        };
    });
    const { file_name: _file, ...rest } = r;
    return {
        ...rest,
        from_salary: showSalary && r.from_salary !== null ? Number(r.from_salary) : null,
        to_salary: showSalary && r.to_salary !== null ? Number(r.to_salary) : null,
        from_currency_id: showSalary ? r.from_currency_id ?? null : null,
        to_currency_id: showSalary ? r.to_currency_id ?? null : null,
        kind_name: KIND_NAMES[Number(r.kind)] ?? "",
        changes,
        has_file: !!r.file_name,
        created_by: names.user.get(Number(r.createdbyid)) ?? null,
        reviewed_by: names.user.get(Number(r.reviewedbyid)) ?? null,
        employee: r.employee && { ...r.employee, profile_url: (0, hrHelpers_1.profileUrl)(r.employee.profile) },
    };
};
/** ສະຫຼຸບການປ່ຽນເປັນແຖວຂໍ້ຄວາມ (ແຈ້ງເຕືອນ / app ອະນຸມັດ) */
const movementLines = async (row, showSalary = true, names) => {
    names ?? (names = await namesOf([row]));
    const changes = present(row, names, showSalary).changes;
    return changes.map((c) => `${c.label}: ${c.from ?? "•••"} → ${c.to ?? "•••"}`);
};
exports.movementLines = movementLines;
const movementTitle = (row) => `${KIND_NAMES[Number(row.kind)] ?? "ການເຄື່ອນໄຫວ"} · ມີຜົນ ${day(row.effective_date)}`;
exports.movementTitle = movementTitle;
/** ຜູ້ໃຊ້ທີ່ເອີ້ນ ມີສິດອະນຸມັດການເຄື່ອນໄຫວບໍ (ມີ = ແກ້ ພະແນກ/ຕຳແໜ່ງ/ສາຂາ/ເງິນເດືອນ ໃນຟອມພະນັກງານໂດຍກົງໄດ້ນຳ) */
const approverUser = async (req) => {
    const user = await (0, session_1.activeAccount)((0, bansiHelpers_1.actorOf)(req));
    return user && Number(user.approve_movement) === 1 ? user : null;
};
exports.approverUser = approverUser;
/** GET /movement/fetch?status=&employee_id= — ລາຍການ (ໃໝ່ສຸດກ່ອນ) + ສິດອະນຸມັດຂອງຂ້ອຍ + ຈຳນວນທີ່ລໍຖ້າ */
const getMovements = async (req, res) => {
    try {
        const status = Number(req.query.status) || null;
        const employeeId = Number(req.query.employee_id) || null;
        const [rows, approver, pending] = await Promise.all([
            employeeMovement_1.default.findAll({
                where: { ...(status ? { status } : {}), ...(employeeId ? { employee_id: employeeId } : {}) },
                include: [employeeInclude],
                order: [["effective_date", "DESC"], ["_uuid", "DESC"]],
                limit: 500,
            }),
            (0, exports.approverUser)(req),
            employeeMovement_1.default.count({ where: { status: employeeMovement_1.MOVEMENT_PENDING } }),
        ]);
        const names = await namesOf(rows);
        const show = await (0, salaryAccess_1.canSeeSalary)(req);
        res.status(200).json({
            data: rows.map((r) => present(r, names, show)),
            can_approve: !!approver,
            /** ພະນັກງານທີ່ຜູກກັບບັນຊີຂອງຂ້ອຍ — ອະນຸມັດການເຄື່ອນໄຫວຂອງຕົນເອງບໍ່ໄດ້ */
            my_employee_id: approver?.employee_id ?? null,
            pending,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting movements");
    }
};
exports.getMovements = getMovements;
/**
 * GET /movement/current/:id — ຂໍ້ມູນປັດຈຸບັນຂອງພະນັກງານສຳລັບຟອມສະເໜີ (ພະແນກ, ຕຳແໜ່ງ, ສາຂາ, ເງິນເດືອນ, ປະເພດ, ສັນຍາ)
 * + ການເຄື່ອນໄຫວທີ່ຍັງບໍ່ມີຜົນ (ມີ = ສະເໜີໃໝ່ບໍ່ໄດ້) ແລະ ເດືອນທີ່ຈ່າຍເງິນເດືອນແລ້ວຫຼ້າສຸດ;
 * ສະກຸນເງິນເດືອນ: currency (ຂອງຄົນນີ້) ແລະ next_cycle_start = ມື້ທຳອິດຂອງຮອບຖັດໄປ (ວັນມີຜົນທີ່ແນະນຳເມື່ອປ່ຽນສະກຸນ)
 */
const getMovementCurrent = async (req, res) => {
    try {
        const employee = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)), {
            attributes: ["_uuid", "emp_code", "first_name", "last_name", "department_id", "position_id", "branch_id", "basic_salary", "currency_id", "employee_type_id", "contract_end", "contract_fixed_term", "start_date", "work_status"],
        });
        if (!employee) {
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        const [open, paid, show, fxOf, current] = await Promise.all([
            employeeMovement_1.default.findOne({ where: { employee_id: employee._uuid, status: { [sequelize_1.Op.in]: OPEN } }, attributes: ["_uuid", "kind", "effective_date", "status"] }),
            lastPaidPeriod(),
            (0, salaryAccess_1.canSeeSalary)(req),
            (0, payrollRules_1.payFxOfCompany)(),
            (0, payCycle_1.payrollPeriodOf)((0, workCalendar_1.todayLao)()),
        ]);
        const next = await (0, payCycle_1.cycleOf)((0, payCycle_1.nextPeriod)(current));
        const e = employee.get({ plain: true });
        const fx = fxOf(e.currency_id);
        res.status(200).json({
            data: { ...e, basic_salary: show ? Number(e.basic_salary) || 0 : null },
            currency: { currency_id: fx.currency_id, code: fx.code, symbol: fx.symbol, name_la: fx.name_la, decimals: fx.decimals },
            next_cycle_start: next.start,
            open: open && { ...open.get({ plain: true }), kind_name: KIND_NAMES[Number(open.kind)] ?? "" },
            paid_period: paid?.period ?? null,
            paid_until: paid?.end ?? null,
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting current employee terms");
    }
};
exports.getMovementCurrent = getMovementCurrent;
/** ເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວຫຼ້າສຸດ (period + ວັນສິ້ນຮອບ — payCycle) — ວັນທີມີຜົນຂອງເງິນເດືອນ / ຕຳແໜ່ງ ຕ້ອງຫຼັງວັນສິ້ນຮອບ */
const lastPaidPeriod = () => (0, payCycle_1.lastLockedCycle)();
/** ກວດ body ຂອງການສະເໜີ — from_* = ຂໍ້ມູນປັດຈຸບັນຂອງພະນັກງານ, ສະເພາະຊ່ອງທີ່ປ່ຽນແທ້ */
const parseInput = async (req, existing) => {
    const body = req.body || {};
    const employeeId = existing ? Number(existing.employee_id) : Number(body.employee_id);
    const employee = Number.isInteger(employeeId) && employeeId > 0 ? await employee_1.default.findByPk(employeeId) : null;
    if (!employee)
        return { error: "ກະລຸນາເລືອກພະນັກງານ" };
    if (Number(employee.work_status) !== 1)
        return { error: "ພະນັກງານນີ້ລາອອກແລ້ວ" };
    const kind = Number(body.kind ?? existing?.kind);
    if (!exports.MOVEMENT_KINDS.includes(kind))
        return { error: "ກະລຸນາເລືອກປະເພດການເຄື່ອນໄຫວ" };
    const effective = (0, bansiHelpers_1.toDateOnly)(body.effective_date ?? existing?.effective_date);
    if (!effective)
        return { error: "ກະລຸນາເລືອກວັນທີມີຜົນ" };
    if (employee.start_date && effective < String(employee.start_date))
        return { error: `ວັນທີມີຜົນຕ້ອງບໍ່ກ່ອນວັນເຂົ້າວຽກ (${day(employee.start_date)})` };
    const open = await employeeMovement_1.default.findOne({
        where: { employee_id: employee._uuid, status: { [sequelize_1.Op.in]: OPEN }, ...(existing ? { _uuid: { [sequelize_1.Op.ne]: existing._uuid } } : {}) },
    });
    if (open)
        return { error: `${(0, approvers_1.fullName)(employee)} ມີການເຄື່ອນໄຫວທີ່ຍັງບໍ່ມີຜົນ (ມີຜົນ ${day(open.effective_date)}) — ອະນຸມັດ ຫຼື ຍົກເລີກອັນນັ້ນກ່ອນ` };
    const latest = await employeeMovement_1.default.findOne({ where: { employee_id: employee._uuid, status: employeeMovement_1.MOVEMENT_APPLIED }, order: [["effective_date", "DESC"]] });
    if (latest && effective < String(latest.effective_date))
        return { error: `ວັນທີມີຜົນຕ້ອງບໍ່ກ່ອນການເຄື່ອນໄຫວລ່າສຸດ (${day(latest.effective_date)})` };
    const values = {};
    const fields = [];
    const want = (field, raw, parse) => {
        if (raw === undefined)
            return;
        const [from, to, column] = movementTimeline_1.MOVEMENT_COLUMNS[field];
        const next = parse(raw);
        const current = employee[column] ?? null;
        if (same(next, current))
            return;
        values[from] = current;
        values[to] = next;
        fields.push(field);
    };
    const id = (v) => Number(v) || null;
    if (body.department_id !== undefined) {
        if (!(await department_1.default.findByPk(Number(body.department_id))))
            return { error: "ບໍ່ພົບພະແນກ" };
        want("department", body.department_id, id);
    }
    if (body.position_id !== undefined) {
        if (body.position_id && !(await position_1.default.findByPk(Number(body.position_id))))
            return { error: "ບໍ່ພົບຕຳແໜ່ງ" };
        want("position", body.position_id, id);
    }
    if (body.branch_id !== undefined) {
        if (body.branch_id && !(await branch_1.default.findByPk(Number(body.branch_id))))
            return { error: "ບໍ່ພົບສາຂາ" };
        if (!(0, branchScope_1.inBranches)((0, tenant_1.currentBranches)(), id(body.branch_id)))
            return { error: MOVE_OUT, code: 403 };
        want("branch", body.branch_id, id);
    }
    // ສະກຸນເງິນເດືອນ: ທຽບຕາມສະກຸນແທ້ (ບໍ່ໄດ້ຕັ້ງ = ຂອງບໍລິສັດ) — ເລືອກສະກຸນດຽວກັບປັດຈຸບັນ = ບໍ່ປ່ຽນ
    if (body.currency_id !== undefined && body.currency_id !== null && body.currency_id !== "") {
        if (!(await (0, salaryAccess_1.canSeeSalary)(req)))
            return { error: "ທ່ານບໍ່ມີສິດປ່ຽນເງິນເດືອນ", code: 403 };
        const wanted = Number(body.currency_id) || 0;
        if (!wanted || !(await (0, currencies_1.currencyMap)()).has(wanted))
            return { error: "ບໍ່ພົບສະກຸນເງິນທີ່ເລືອກ" };
        const keys = await (0, payCurrency_1.currencyKeys)((await (0, payrollRules_1.payrollSetting)())?.currency_id);
        if (keys.keyOf(wanted) !== keys.keyOf(employee.currency_id)) {
            values.from_currency_id = employee.currency_id ?? null;
            values.to_currency_id = wanted;
            fields.push("currency");
        }
    }
    let salaryInput = null;
    if (body.basic_salary !== undefined && body.basic_salary !== null && body.basic_salary !== "") {
        if (!(await (0, salaryAccess_1.canSeeSalary)(req)))
            return { error: "ທ່ານບໍ່ມີສິດປ່ຽນເງິນເດືອນ", code: 403 };
        const salary = Math.round((Number(body.basic_salary) || 0) * 100) / 100;
        if (salary < 0)
            return { error: "ເງິນເດືອນຕ້ອງບໍ່ຕິດລົບ" };
        salaryInput = salary;
        want("salary", salary, (v) => (Number(v) || 0).toFixed(2));
    }
    if (fields.includes("currency")) {
        // ເງິນເດືອນໃໝ່ເປັນສະກຸນໃໝ່ (ຕົວເລກເທົ່າເກົ່າກໍ່ບັນທຶກ — ສະກຸນປ່ຽນ)
        if (salaryInput === null || salaryInput <= 0)
            return { error: "ປ່ຽນສະກຸນເງິນເດືອນ: ກະລຸນາປ້ອນເງິນເດືອນໃໝ່ເປັນສະກຸນໃໝ່" };
        if (!fields.includes("salary")) {
            values.from_salary = employee.basic_salary ?? null;
            values.to_salary = salaryInput.toFixed(2);
            fields.push("salary");
        }
        const problem = await (0, exports.currencyChangeProblem)(employee._uuid, effective);
        if (problem)
            return { error: problem };
    }
    if (body.employee_type_id !== undefined) {
        if (body.employee_type_id && !(await hrOption_1.default.findByPk(Number(body.employee_type_id))))
            return { error: "ບໍ່ພົບປະເພດພະນັກງານ" };
        want("employee_type", body.employee_type_id, id);
    }
    if (body.contract_end !== undefined) {
        const end = body.contract_end ? (0, bansiHelpers_1.toDateOnly)(body.contract_end) : null;
        if (body.contract_end && !end)
            return { error: "ວັນທີສິ້ນສຸດສັນຍາບໍ່ຖືກຕ້ອງ" };
        want("contract_end", end, (v) => v);
    }
    if (!fields.length && !RECORD_ONLY_KINDS.includes(kind))
        return { error: "ກະລຸນາປ້ອນສິ່ງທີ່ປ່ຽນ (ພະແນກ, ຕຳແໜ່ງ, ສາຂາ, ເງິນເດືອນ …)" };
    if (kind === 6 && !fields.includes("contract_end"))
        return { error: "ຕໍ່ສັນຍາ: ກະລຸນາເລືອກວັນທີສິ້ນສຸດສັນຍາໃໝ່" };
    if (fields.some((f) => MONEY_FIELDS.includes(f))) {
        const paid = await lastPaidPeriod();
        if (paid && effective <= paid.end)
            return { error: `ເງິນເດືອນເດືອນ ${(0, moment_1.default)(`${paid.period}-01`).format("MM/YYYY")} (ຮອດ ${(0, moment_1.default)(paid.end).format("DD/MM/YYYY")}) ຈ່າຍແລ້ວ — ວັນທີມີຜົນຂອງເງິນເດືອນ / ຕຳແໜ່ງ ຕ້ອງຫຼັງວັນນັ້ນ` };
    }
    // ຊ່ອງທີ່ບໍ່ໄດ້ປ່ຽນ: ລ້າງຄ່າເກົ່າ (ແກ້ໄຂການສະເໜີ)
    for (const field of movementTimeline_1.MOVEMENT_FIELDS) {
        if (fields.includes(field))
            continue;
        const [from, to] = movementTimeline_1.MOVEMENT_COLUMNS[field];
        values[from] = null;
        values[to] = null;
    }
    return {
        employee,
        values: {
            ...values,
            employee_id: employee._uuid,
            kind,
            effective_date: effective,
            fields: fields.join(","),
            decision_no: text(body.decision_no ?? existing?.decision_no, 60),
            reason: text(body.reason ?? existing?.reason, 500),
        },
    };
};
/** POST /movement/create (multipart, ໄຟລ໌ຂໍ້ຕົກລົງ "file" ບໍ່ບັງຄັບ) — ສະເໜີ → ແຈ້ງຜູ້ມີສິດອະນຸມັດ */
const createMovement = async (req, res) => {
    try {
        const input = await parseInput(req, null);
        if ("error" in input) {
            discardFile(req);
            res.status(input.code ?? 400).json({ message: input.error });
            return;
        }
        const file = uploadedFile(req);
        const row = await employeeMovement_1.default.create({
            ...input.values,
            status: employeeMovement_1.MOVEMENT_PENDING,
            createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
            ...(file ? { file_name: file.filename, original_name: (0, hrHelpers_1.originalNameOf)(file) } : {}),
        });
        await (0, approvers_1.notifyApprovers)("movement", input.employee._uuid, row._uuid, `📋 ${(0, exports.movementTitle)(row)}`, `${(0, approvers_1.fullName)(input.employee)}\n${(await (0, exports.movementLines)(row)).join("\n")}`);
        res.status(200).json({ message: "Successfully created movement", data: row._uuid });
    }
    catch (error) {
        discardFile(req);
        (0, bansiHelpers_1.sendError)(res, error, "Error creating movement");
    }
};
exports.createMovement = createMovement;
/** PUT /movement/:id (multipart) — ແກ້ໄຂການສະເໜີທີ່ຍັງລໍຖ້າອະນຸມັດ; remove_file=1 = ລຶບໄຟລ໌ */
const updateMovement = async (req, res) => {
    try {
        const row = await employeeMovement_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || Number(row.status) !== employeeMovement_1.MOVEMENT_PENDING) {
            discardFile(req);
            res.status(400).json({ message: row ? "ແກ້ໄຂໄດ້ສະເພາະການສະເໜີທີ່ຍັງລໍຖ້າອະນຸມັດ" : "ບໍ່ພົບການເຄື່ອນໄຫວ" });
            return;
        }
        const input = await parseInput(req, row);
        if ("error" in input) {
            discardFile(req);
            res.status(input.code ?? 400).json({ message: input.error });
            return;
        }
        const file = uploadedFile(req);
        const oldFile = row.file_name;
        const dropFile = !!file || Number(req.body?.remove_file) === 1;
        await row.update({
            ...input.values,
            ...(file ? { file_name: file.filename, original_name: (0, hrHelpers_1.originalNameOf)(file) } : dropFile ? { file_name: null, original_name: null } : {}),
            updatedAt: new Date(),
        });
        if (dropFile && oldFile)
            (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.DOCUMENT_DIR, oldFile));
        res.status(200).json({ message: "Successfully updated movement" });
    }
    catch (error) {
        discardFile(req);
        (0, bansiHelpers_1.sendError)(res, error, "Error updating movement");
    }
};
exports.updateMovement = updateMovement;
/** ປ່ຽນຂໍ້ມູນພະນັກງານຕາມການເຄື່ອນໄຫວ (ຮອດວັນມີຜົນແລ້ວ) */
const applyMovement = async (row) => {
    const employee = await employee_1.default.findByPk(row.employee_id);
    if (employee) {
        const patch = {};
        for (const field of (0, movementTimeline_1.fieldsOf)(row)) {
            const [, to, column] = movementTimeline_1.MOVEMENT_COLUMNS[field];
            patch[column] = row[to];
        }
        if (Object.keys(patch).length)
            await employee.update({ ...patch, updatedAt: new Date() });
        // ສະກຸນເງິນເດືອນປ່ຽນ: ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນສະກຸນເກົ່າ ສິ້ນສຸດກ່ອນວັນມີຜົນ
        if ((0, movementTimeline_1.fieldsOf)(row).includes("currency"))
            await (0, payTerms_1.endOtherCurrencyRows)(employee._uuid, row.to_currency_id, String(row.effective_date));
    }
    await row.update({ status: employeeMovement_1.MOVEMENT_APPLIED, appliedAt: new Date() });
};
/** ການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວ ແລະ ຮອດວັນມີຜົນ → ມີຜົນ (ຂອງບໍລິສັດປັດຈຸບັນ) */
const applyDueMovements = async () => {
    const due = await employeeMovement_1.default.findAll({
        where: { status: employeeMovement_1.MOVEMENT_APPROVED, effective_date: { [sequelize_1.Op.lte]: (0, workCalendar_1.todayLao)() } },
        order: [["effective_date", "ASC"], ["_uuid", "ASC"]],
    });
    for (const row of due)
        await applyMovement(row);
    if (due.length)
        await (0, payrollController_1.syncDraftPayrolls)([...new Set(due.map((r) => Number(r.employee_id)))]);
    return due.length;
};
exports.applyDueMovements = applyDueMovements;
/** ກວດທຸກຊົ່ວໂມງ (ແລະ ຕອນເປີດ server) — ການເຄື່ອນໄຫວທີ່ຮອດວັນມີຜົນ ມີຜົນເອງ */
const scheduleMovementApply = () => {
    const run = () => (0, tenantSchema_1.forEachCompany)(async () => {
        const applied = await (0, exports.applyDueMovements)();
        if (applied)
            console.log(`📋 ການເຄື່ອນໄຫວມີຜົນ ${applied} ລາຍການ`);
    }, "movement apply").catch((error) => console.error("❌ movement apply:", error));
    run();
    setInterval(run, 60 * 60 * 1000);
};
exports.scheduleMovementApply = scheduleMovementApply;
/**
 * PUT /movement/approve/:id { note? } — ສະເພາະຜູ້ມີສິດ approve_movement (ບໍ່ແມ່ນການເຄື່ອນໄຫວຂອງຕົນເອງ):
 * ວັນມີຜົນ ≤ ມື້ນີ້ = ມີຜົນທັນທີ, ບໍ່ດັ່ງນັ້ນ ລໍວັນມີຜົນ. ແຈ້ງພະນັກງານ
 */
const approveMovement = async (req, res) => decide(req, res, true);
exports.approveMovement = approveMovement;
/** PUT /movement/reject/:id { note? } */
const rejectMovement = async (req, res) => decide(req, res, false);
exports.rejectMovement = rejectMovement;
const decide = async (req, res, approve) => {
    try {
        const approver = await (0, exports.approverUser)(req);
        if (!approver) {
            res.status(403).json({ message: "ທ່ານບໍ່ມີສິດອະນຸມັດການເຄື່ອນໄຫວພະນັກງານ" });
            return;
        }
        const row = await employeeMovement_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || Number(row.status) !== employeeMovement_1.MOVEMENT_PENDING) {
            res.status(400).json({ message: row ? "ການເຄື່ອນໄຫວນີ້ບໍ່ໄດ້ລໍຖ້າອະນຸມັດແລ້ວ" : "ບໍ່ພົບການເຄື່ອນໄຫວ" });
            return;
        }
        if (approver.employee_id && Number(approver.employee_id) === Number(row.employee_id)) {
            res.status(403).json({ message: "ອະນຸມັດການເຄື່ອນໄຫວຂອງຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ມີສິດຄົນອື່ນເປັນຜູ້ອະນຸມັດ" });
            return;
        }
        // ຍ້າຍອອກຈາກສາຂາທີ່ຕົນຄຸມ (ເວັບ ແລະ app) = ການຕັດສິນຂອງ admin ຫຼັກ
        if (approve && (0, movementTimeline_1.fieldsOf)(row).includes("branch") && !(0, branchScope_1.inBranches)((0, branchScope_1.readBranchScope)(approver.branch_scope), row.to_branch_id)) {
            res.status(403).json({ message: MOVE_OUT });
            return;
        }
        if (approve && (0, movementTimeline_1.fieldsOf)(row).some((f) => MONEY_FIELDS.includes(f))) {
            const paid = await lastPaidPeriod();
            if (paid && String(row.effective_date) <= paid.end) {
                res.status(400).json({ message: `ເງິນເດືອນເດືອນ ${(0, moment_1.default)(`${paid.period}-01`).format("MM/YYYY")} (ຮອດ ${(0, moment_1.default)(paid.end).format("DD/MM/YYYY")}) ຈ່າຍແລ້ວ — ແກ້ວັນທີມີຜົນກ່ອນອະນຸມັດ` });
                return;
            }
        }
        if (approve && (0, movementTimeline_1.fieldsOf)(row).includes("currency")) {
            // ກວດຄືນຕອນອະນຸມັດ (ວັນຕັດຮອບ / ເງິນເບີກ ອາດປ່ຽນຫຼັງສະເໜີ)
            const problem = await (0, exports.currencyChangeProblem)(Number(row.employee_id), String(row.effective_date));
            if (problem) {
                res.status(400).json({ message: problem });
                return;
            }
        }
        const note = text(req.body?.note, 255);
        await row.update({
            status: approve ? employeeMovement_1.MOVEMENT_APPROVED : employeeMovement_1.MOVEMENT_REJECTED,
            reviewedbyid: Number(approver.user_uuid), reviewedAt: new Date(), review_note: note, updatedAt: new Date(),
        });
        if (approve) {
            if (String(row.effective_date) <= (0, workCalendar_1.todayLao)())
                await applyMovement(row);
            await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
        }
        const lines = await (0, exports.movementLines)(row);
        await (0, notificationController_1.notify)([{
                employee_id: Number(row.employee_id),
                type: "movement",
                title: approve ? `${(0, exports.movementTitle)(row)} ✅` : `${KIND_NAMES[Number(row.kind)] ?? "ການເຄື່ອນໄຫວ"} ບໍ່ໄດ້ຮັບການອະນຸມັດ`,
                body: [...lines, note ? `ໝາຍເຫດ: ${note}` : ""].filter(Boolean).join("\n").slice(0, 500),
                ref: `movement:${row._uuid}`,
                createdbyid: Number(approver.user_uuid),
                push: approve,
            }]);
        res.status(200).json({ message: approve ? "Successfully approved movement" : "Successfully rejected movement" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deciding movement");
    }
};
/** PUT /movement/cancel/:id { note? } — ຍົກເລີກທີ່ຍັງບໍ່ມີຜົນ (ລໍຖ້າອະນຸມັດ / ລໍວັນມີຜົນ) */
const cancelMovement = async (req, res) => {
    try {
        const row = await employeeMovement_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row || !OPEN.includes(Number(row.status))) {
            res.status(400).json({ message: row ? "ຍົກເລີກໄດ້ສະເພາະທີ່ຍັງບໍ່ມີຜົນ" : "ບໍ່ພົບການເຄື່ອນໄຫວ" });
            return;
        }
        const wasApproved = Number(row.status) === employeeMovement_1.MOVEMENT_APPROVED;
        await row.update({ status: employeeMovement_1.MOVEMENT_CANCELLED, review_note: text(req.body?.note, 255) ?? row.review_note, updatedAt: new Date() });
        if (wasApproved)
            await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
        res.status(200).json({ message: "Successfully cancelled movement" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error cancelling movement");
    }
};
exports.cancelMovement = cancelMovement;
/** GET /movement/file/:id — ໄຟລ໌ຂໍ້ຕົກລົງ */
const downloadMovementFile = async (req, res) => {
    try {
        const row = await employeeMovement_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        const filePath = row?.file_name && path_1.default.join(hrHelpers_1.DOCUMENT_DIR, path_1.default.basename(row.file_name));
        if (!row || !filePath || !fs_1.default.existsSync(filePath)) {
            res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
            return;
        }
        res.download(filePath, row.original_name ?? row.file_name);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error downloading movement file");
    }
};
exports.downloadMovementFile = downloadMovementFile;
/** ຈຳນວນການເຄື່ອນໄຫວທີ່ລໍຖ້າອະນຸມັດ (ໄອຄອນ desktop / HR pending) */
const pendingMovements = () => employeeMovement_1.default.count({ where: { status: employeeMovement_1.MOVEMENT_PENDING } });
exports.pendingMovements = pendingMovements;
