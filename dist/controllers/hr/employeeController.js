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
exports.deleteEmployeeDocument = exports.downloadEmployeeDocument = exports.uploadEmployeeDocuments = exports.updateEmployeeDocument = exports.DOC_TYPES = exports.deleteEmployee = exports.updateEmployee = exports.resetAppPassword = exports.createEmployee = exports.closeAccountIfResigned = exports.setAttendanceMode = exports.getAttendanceModes = exports.getEmployeeOption = exports.updateMyProfilePhoto = exports.getMyEmployee = exports.getEmployees = exports.findFull = void 0;
const moment_1 = __importDefault(require("moment"));
const planAccess_1 = require("../../middleware/planAccess");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const sequelize_1 = require("sequelize");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const employee_1 = __importDefault(require("../../models/employee"));
const employeeDocument_1 = __importDefault(require("../../models/employeeDocument"));
const attendance_1 = __importDefault(require("../../models/attendance"));
const attendanceRequest_1 = __importDefault(require("../../models/attendanceRequest"));
const leaveRequest_1 = __importDefault(require("../../models/leaveRequest"));
const overtime_1 = __importDefault(require("../../models/overtime"));
const payroll_1 = __importStar(require("../../models/payroll"));
const payrollLine_1 = __importDefault(require("../../models/payrollLine"));
const salaryAdvance_1 = __importDefault(require("../../models/salaryAdvance"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const hrOption_1 = __importDefault(require("../../models/hrOption"));
const skill_1 = require("../../models/skill");
const employeeResume_1 = __importDefault(require("../../models/employeeResume"));
const hrOptionController_1 = require("./hrOptionController");
const skillController_1 = require("./skillController");
const orgController_1 = require("./orgController");
const district_1 = __importDefault(require("../../models/district"));
const branch_1 = __importDefault(require("../../models/branch"));
const shift_1 = __importDefault(require("../../models/shift"));
const movementController_1 = require("./movementController");
const userModel_1 = __importDefault(require("../../models/userModel"));
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const utils_1 = require("../../utils");
const uploadFile_1 = require("../../utils/uploadFile");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const hrHelpers_1 = require("./hrHelpers");
const branchView_1 = require("./branchView");
const attendanceController_1 = require("./attendanceController");
const workCalendar_1 = require("./workCalendar");
const advanceController_1 = require("./advanceController");
const budgetRequestController_1 = require("./budgetRequestController");
const budgetRequest_1 = require("../../models/budgetRequest");
const payrollController_1 = require("./payrollController");
const payrollRules_1 = require("./payrollRules");
const payCurrency_1 = require("./payCurrency");
const currencies_1 = require("../../queries/currencies");
const movementController_2 = require("./movementController");
const payTerms_1 = require("./payTerms");
const payCycle_1 = require("./payCycle");
const payCurrency_2 = require("./payCurrency");
const tenant_1 = require("../../utils/tenant");
const branchScope_1 = require("../../utils/branchScope");
const numbers_1 = require("../../queries/numbers");
const permission_1 = require("../../middleware/permission");
const userScope_1 = require("../userScope");
/**
 * ພະນັກງານ — ຂໍ້ມູນສ່ວນຕົວ, ວຽກ (ພະແນກ / ຕຳແໜ່ງ / ວັນເຂົ້າວຽກ / ເງິນເດືອນ), ທີ່ຢູ່, ຮູບ ແລະ ເອກະສານຄັດຕິດ.
 * ລາອອກ (work_status 2) = ປິດບັນຊີຜູ້ໃຊ້ທີ່ຜູກໄວ້ ແລະ ຍົກເລີກຄຳຮ້ອງທີ່ຍັງຄ້າງ (ລາພັກ, ແຈ້ງລືມສະແກນ, ເບີກເງິນທີ່ຍັງບໍ່ໄດ້ຈ່າຍ) ໃຫ້ອັດຕະໂນມັດ;
 * ຍອດເບີກທີ່ຄ້າງ ຫັກໃນເງິນເດືອນງວດສຸດທ້າຍ. ລຶບໄດ້ສະເພາະຄົນທີ່ບໍ່ມີບັນຊີຜູ້ໃຊ້ ແລະ ບໍ່ມີປະຫວັດ (ການເຂົ້າວຽກ, ລາພັກ, OT, ເງິນເດືອນ, ເບີກເງິນ)
 */
const WORKING = 1;
const RESIGNED = 2;
/** status ຂອງ tbl_leave_request / tbl_attendance_request */
const REQUEST_PENDING = 1;
const REQUEST_CANCELLED = 4;
const CODE_PREFIX = "EMP-";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** ເລກບັນຊີທະນາຄານ — ຕົວເລກ ແລະ ຂີດ ເຊັ່ນ 010-12-00-01234567-001 */
const ACCOUNT_NO = /^\d[\d-]{3,48}\d$/;
const includeAll = [
    { model: department_1.default, as: "department", attributes: ["_uuid", "depart_code", "depart_name"] },
    { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
    {
        model: employee_1.default,
        as: "reportsTo",
        attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "work_status"],
        include: [{ model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] }],
    },
    { model: hrOption_1.default, as: "employeeType", attributes: ["_uuid", "name"] },
    { model: hrOption_1.default, as: "educationLevel", attributes: ["_uuid", "name"] },
    {
        model: skill_1.EmployeeSkill,
        as: "skills",
        attributes: ["_uuid", "skill_id", "level"],
        include: [{ model: skill_1.Skill, as: "skill", attributes: ["_uuid", "name", "type_id"], include: [{ model: skill_1.SkillType, as: "type", attributes: ["_uuid", "name", "levels", "sort"] }] }],
    },
    {
        model: employeeResume_1.default,
        as: "resumes",
        attributes: ["_uuid", "kind", "title", "subtitle", "start_date", "end_date", "description", "original_name", "mime_type", "file_size"],
    },
    hrHelpers_1.districtInclude,
    { model: bankModel_1.default, as: "bank", attributes: ["_uuid", "abbr", "name_la", "logo"] },
    { model: employeeDocument_1.default, as: "documents", attributes: ["_uuid", "original_name", "mime_type", "file_size", "doc_type", "createdAt"] },
];
const present = (row, users, fxOf) => {
    const r = row.get({ plain: true });
    return {
        ...r,
        basic_salary: Number(r.basic_salary) || 0,
        // ສະກຸນເງິນເດືອນຂອງຄົນນີ້ (currency_id ວ່າງ = ຂອງບໍລິສັດ) — ເງິນເດືອນ / ເງິນອຸດໜູນ / ສະຫວັດດີການ / ເງິນເບີກ ເປັນສະກຸນນີ້
        ...(fxOf ? { pay_currency: (0, payCurrency_1.fxJson)(fxOf(r.currency_id)) } : {}),
        profile_url: (0, hrHelpers_1.profileUrl)(r.profile),
        reportsTo: r.reportsTo ? { ...r.reportsTo, profile_url: (0, hrHelpers_1.profileUrl)(r.reportsTo.profile) } : null,
        home_distance_km: r.home_distance_km === null || r.home_distance_km === undefined ? null : Number(r.home_distance_km),
        // ເອກະສານເກົ່າທີ່ຍັງບໍ່ມີປະເພດ: ຊື່ມີຄຳວ່າ CV = cv, ນອກນັ້ນ = other
        documents: (r.documents ?? []).map((d) => ({ ...d, doc_type: d.doc_type ?? (/(^|[^a-z])cv([^a-z]|$)/i.test(d.original_name ?? '') ? "cv" : "other") })),
        skills: (r.skills ?? [])
            .filter((s) => s.skill)
            .map((s) => ({
            _uuid: s._uuid,
            skill_id: s.skill_id,
            level: s.level,
            name: s.skill.name,
            type_id: s.skill.type_id,
            type_name: s.skill.type?.name ?? "",
            type_sort: s.skill.type?.sort ?? 0,
            levels: (0, skillController_1.levelsOf)(s.skill.type?.levels),
        })),
        resumes: [...(r.resumes ?? [])].sort((a, b) => String(b.start_date ?? "").localeCompare(String(a.start_date ?? ""))),
        bank: r.bank && { ...r.bank, url: r.bank.logo ? `${(0, utils_1.url)()}/logo/${r.bank.logo}` : null },
        user: users.get(r._uuid) ?? null,
    };
};
/** ບັນຊີຜູ້ໃຊ້ທີ່ຜູກກັບພະນັກງານ (employee_id → ບັນຊີ) */
const linkedUsers = async (employeeIds) => {
    const rows = await userModel_1.default.findAll({
        where: { employee_id: employeeIds ? { [sequelize_1.Op.in]: employeeIds } : { [sequelize_1.Op.ne]: null } },
        attributes: ["user_uuid", "user_name", "phones", "status", "employee_id"],
        raw: true,
    });
    return new Map(rows.map((u) => [Number(u.employee_id), u]));
};
const findFull = async (id) => {
    const [row, users, fxOf] = await Promise.all([
        employee_1.default.findByPk(id, {
            include: includeAll,
            order: [[{ model: employeeDocument_1.default, as: "documents" }, "_uuid", "ASC"]],
        }),
        linkedUsers([id]),
        (0, payrollRules_1.payFxOfCompany)(),
    ]);
    return row && present(row, users, fxOf);
};
exports.findFull = findFull;
/** ລະຫັດຕໍ່ໄປ EMP-0001, EMP-0002… (ເລກທ້າຍທີ່ໃຫຍ່ສຸດ + 1) */
const nextCode = () => (0, tenant_1.acrossBranches)(() => (0, numbers_1.nextNumber)(employee_1.default, "emp_code", CODE_PREFIX, 4));
/** GET /employee/fetch — ທຸກຄົນ (ລະຫັດນ້ອຍກ່ອນ) + ພະແນກ, ຕຳແໜ່ງ, ທີ່ຢູ່, ລາຍການເອກະສານ, ບັນຊີຜູ້ໃຊ້ */
const getEmployees = async (_req, res) => {
    try {
        const [rows, users, fxOf] = await Promise.all([
            employee_1.default.findAll({
                include: includeAll,
                order: [["emp_code", "ASC"], [{ model: employeeDocument_1.default, as: "documents" }, "_uuid", "ASC"]],
            }),
            linkedUsers(),
            (0, payrollRules_1.payFxOfCompany)(),
        ]);
        const data = rows.map((r) => present(r, users, fxOf));
        res.status(200).json({ data, total: data.length, next_code: await nextCode() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting employees");
    }
};
exports.getEmployees = getEmployees;
/** GET /employee/me — ຂໍ້ມູນຂອງຕົນເອງ (app ມືຖື, ບັນຊີຕ້ອງຜູກກັບພະນັກງານ) */
const getMyEmployee = async (req, res) => {
    try {
        // ໂປຣໄຟລ໌ເຕັມອ່ານພ້ອມກັບການກວດ (ສົ່ງອອກສະເພາະເມື່ອກວດຜ່ານ)
        const [self, data, branchOf] = await Promise.all([
            (0, attendanceController_1.selfEmployee)(req),
            (0, attendanceController_1.selfEmployeeId)(req).then((id) => (id ? (0, exports.findFull)(id) : null)),
            (0, branchView_1.branchNamer)(),
        ]);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const mine = Number(data?._uuid) === self.employee._uuid ? data : await (0, exports.findFull)(self.employee._uuid);
        res.status(200).json({ data: mine && { ...mine, branch: branchOf(mine.branch_id) } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my employee profile");
    }
};
exports.getMyEmployee = getMyEmployee;
/**
 * PUT /employee/me/profile (multipart "profile" — JPG/PNG/WEBP ບໍ່ເກີນ 5MB) — ພະນັກງານປ່ຽນຮູບໂປຣໄຟລ໌ຂອງຕົນເອງ (app ມືຖື).
 * ລຶບຮູບເກົ່າອອກ, ຄືນ profile_url ໃໝ່
 */
const updateMyProfilePhoto = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req);
        if ("code" in self) {
            discardProfile(req);
            res.status(self.code).json({ message: self.message });
            return;
        }
        const uploaded = uploadedProfile(req);
        if (!uploaded) {
            res.status(400).json({ message: "ກະລຸນາເລືອກຮູບ" });
            return;
        }
        const row = self.employee;
        const oldProfile = row.profile;
        await row.update({ profile: uploaded, updatedAt: new Date() });
        if (oldProfile && oldProfile !== uploaded)
            (0, uploadFile_1.deleteFile)(hrHelpers_1.PROFILE_FOLDER, oldProfile);
        res.status(200).json({ message: "ປ່ຽນຮູບໂປຣໄຟລ໌ແລ້ວ", profile_url: (0, hrHelpers_1.profileUrl)(uploaded) });
    }
    catch (error) {
        discardProfile(req);
        (0, bansiHelpers_1.sendError)(res, error, "Error updating my profile photo");
    }
};
exports.updateMyProfilePhoto = updateMyProfilePhoto;
/** GET /employee/option — ຄົນທີ່ເຮັດວຽກຢູ່ (ຟອມຜູ້ໃຊ້) + user_id ຂອງບັນຊີທີ່ຜູກແລ້ວ */
const getEmployeeOption = async (_req, res) => {
    try {
        const [rows, users, fxOf, branchOf] = await Promise.all([
            employee_1.default.findAll({
                where: { work_status: WORKING },
                attributes: ["_uuid", "emp_code", "first_name", "last_name", "phone", "profile", "branch_id", "currency_id"],
                include: [{ model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] }],
                order: [["emp_code", "ASC"]],
            }),
            linkedUsers(),
            (0, payrollRules_1.payFxOfCompany)(),
            (0, branchView_1.branchNamer)(),
        ]);
        // branch = ສາຂາຂອງຄົນ (ບໍລິສັດບໍ່ໃຊ້ສາຂາ = null).
        // pay_currency = ສະກຸນເງິນເດືອນຂອງຄົນ (ຟອມເງິນເບີກ / OT ສະແດງເງິນຕາມຄົນທີ່ເລືອກ) — route ລຶບອອກໃຫ້ຄົນບໍ່ມີສິດເງິນເດືອນ
        const data = rows.map((row) => {
            const { currency_id, ...r } = row.get({ plain: true });
            return { ...r, profile_url: (0, hrHelpers_1.profileUrl)(r.profile), user_id: users.get(r._uuid)?.user_uuid ?? null, branch: branchOf(r.branch_id), pay_currency: (0, payCurrency_1.fxJson)(fxOf(currency_id)) };
        });
        res.status(200).json({ data });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting employee option");
    }
};
exports.getEmployeeOption = getEmployeeOption;
/**
 * GET /employee/attendance-mode — ພະນັກງານ (ຍັງເຮັດວຽກ) ທີ່ HR ຍົກເວັ້ນ: ບໍ່ຕ້ອງສະແກນ (1) ຫຼື ສະແກນແຕ່ບໍ່ຫັກເງິນ (2).
 * ສ່ວນຫຼາຍມີ 1–2 ຄົນຕໍ່ບໍລິສັດ (ຫົວໜ້າ / ຜູ້ບໍລິຫານ) — ຄົນອື່ນ = ຕ້ອງສະແກນຕາມປົກກະຕິ
 */
const getAttendanceModes = async (_req, res) => {
    try {
        const rows = await employee_1.default.findAll({
            where: { work_status: WORKING, attendance_mode: { [sequelize_1.Op.ne]: workCalendar_1.ATT_NORMAL } },
            attributes: ["_uuid", "emp_code", "first_name", "last_name", "gender", "profile", "branch_id", "attendance_mode", "updatedAt"],
            include: [
                { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
                { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
            ],
            order: [["emp_code", "ASC"]],
        });
        const data = rows.map((row) => {
            const r = row.get({ plain: true });
            return { ...r, profile_url: (0, hrHelpers_1.profileUrl)(r.profile) };
        });
        res.status(200).json({ data });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting attendance modes");
    }
};
exports.getAttendanceModes = getAttendanceModes;
/**
 * PUT /employee/attendance-mode/:id { mode } — HR ຕັ້ງຮູບແບບການເຂົ້າວຽກຂອງ 1 ຄົນ (0 = ກັບມາສະແກນຕາມປົກກະຕິ).
 * ເກັບປະຫວັດຜ່ານ AUDIT.employeeUpdate; ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ທັນທີ (ໃບທີ່ຈ່າຍແລ້ວບໍ່ປ່ຽນ)
 */
const setAttendanceMode = async (req, res) => {
    try {
        const mode = Number(req.body?.mode);
        if (!workCalendar_1.ATT_MODES.includes(mode)) {
            res.status(400).json({ message: "ຮູບແບບການເຂົ້າວຽກບໍ່ຖືກຕ້ອງ" });
            return;
        }
        const row = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)), { attributes: ["_uuid", "work_status", "attendance_mode"] });
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        if (mode !== workCalendar_1.ATT_NORMAL && Number(row.work_status) !== WORKING) {
            res.status(400).json({ message: "ພະນັກງານຄົນນີ້ລາອອກແລ້ວ" });
            return;
        }
        if (Number(row.attendance_mode) !== mode) {
            await row.update({ attendance_mode: mode, updatedAt: new Date() });
            await (0, payrollController_1.syncDraftPayrolls)([row._uuid]);
        }
        res.status(200).json({ data: { _uuid: row._uuid, attendance_mode: mode } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving attendance mode");
    }
};
exports.setAttendanceMode = setAttendanceMode;
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
/**
 * ຂໍ້ມູນຈາກ body (multipart — ທຸກຄ່າເປັນຂໍ້ຄວາມ). existing = ແຖວເດີມຕອນແກ້ໄຂ: ຖັນທີ່ບໍ່ສົ່ງມາ ໃຊ້ຄ່າເດີມກວດ
 * (ເຊັ່ນ ຕຳແໜ່ງຕ້ອງຢູ່ໃນພະແນກ, ເມືອງຕ້ອງຢູ່ໃນແຂວງ)
 */
/** directEdit = ຜູ້ມີສິດອະນຸມັດການເຄື່ອນໄຫວ — ແກ້ ພະແນກ / ຕຳແໜ່ງ / ສາຂາ / ເງິນເດືອນ ໄດ້ໂດຍກົງ */
const parseInput = async (body, existing, directEdit = false) => {
    const input = {};
    const has = (key) => body[key] !== undefined;
    const merged = (key) => (has(key) ? body[key] : existing?.[key]);
    if (has("emp_code")) {
        const code = String(body.emp_code ?? "").trim().toUpperCase().slice(0, 30);
        if (code) {
            const taken = await (0, tenant_1.acrossBranches)(() => employee_1.default.count({ where: { emp_code: code, ...(existing ? { _uuid: { [sequelize_1.Op.ne]: existing._uuid } } : {}) } }));
            if (taken)
                return { error: `ລະຫັດ ${code} ມີແລ້ວ` };
            input.emp_code = code;
        }
        else if (existing) {
            return { error: "ກະລຸນາປ້ອນລະຫັດພະນັກງານ" };
        }
    }
    if (has("first_name") || !existing) {
        const name = text(body.first_name, 100);
        if (!name)
            return { error: "ກະລຸນາປ້ອນຊື່ພະນັກງານ" };
        input.first_name = name;
    }
    if (has("last_name"))
        input.last_name = text(body.last_name, 100);
    if (has("gender") || !existing)
        input.gender = Number(body.gender) === 2 ? 2 : 1;
    for (const key of ["birthday", "start_date", "end_date", "id_card_expiry", "passport_expiry", "spouse_birthday", "contract_end", "probation_end"]) {
        if (!has(key))
            continue;
        const raw = body[key];
        const date = (0, bansiHelpers_1.toDateOnly)(raw);
        if (raw && !date)
            return { error: "ວັນທີບໍ່ຖືກຕ້ອງ" };
        input[key] = date;
    }
    // ເບີໂທ = ຊື່ເຂົ້າ app ພະນັກງານ ແລະ ເບີຮັບ OTP — ບັງຄັບ 20 + 8 ຕົວເລກ, ບໍ່ຊ້ຳກັບພະນັກງານອື່ນ
    if (has("phone") || !existing) {
        const phone = (0, hrHelpers_1.phoneDigits)(body.phone);
        if (!hrHelpers_1.APP_PHONE.test(phone))
            return { error: "ເບີໂທຕ້ອງຂຶ້ນຕົ້ນດ້ວຍ 20 ແລ້ວຕາມດ້ວຍ 8 ຕົວເລກ (ເຊັ່ນ 2052160011)" };
        // ເບີ app ພະນັກງານ ຫ້າມຊ້ຳທົ່ວລະບົບ (ທຸກບໍລິສັດ) — login app ຮູ້ບໍລິສັດຈາກເບີ
        const taken = await (0, tenant_1.runAsSystem)(() => employee_1.default.count({ where: { phone, ...(existing ? { _uuid: { [sequelize_1.Op.ne]: existing._uuid } } : {}) } }));
        if (taken)
            return { error: `ເບີ ${phone} ມີພະນັກງານອື່ນໃຊ້ແລ້ວ` };
        input.phone = phone;
    }
    if (has("email")) {
        const email = text(body.email, 150);
        if (email && !EMAIL.test(email))
            return { error: "ອີເມວບໍ່ຖືກຕ້ອງ" };
        input.email = email;
    }
    // ຫຼັງເຂົ້າວຽກແລ້ວ ພະແນກ / ຕຳແໜ່ງ / ສາຂາ / ເງິນເດືອນ ປ່ຽນຜ່ານ "ການເຄື່ອນໄຫວພະນັກງານ" (ມີຜູ້ອະນຸມັດ) —
    // ຜູ້ມີສິດອະນຸມັດການເຄື່ອນໄຫວແກ້ໂດຍກົງໄດ້ (ຕັ້ງຂໍ້ມູນເລີ່ມຕົ້ນ / ແກ້ຂໍ້ມູນຜິດ; ປະຫວັດການແກ້ໄຂບັນທຶກໄວ້)
    if (existing && !directEdit) {
        const changed = movementController_1.LOCKED_EMPLOYEE_FIELDS.filter((key) => {
            if (!has(key))
                return false;
            const next = body[key] === "" || body[key] === undefined ? null : body[key];
            const now = existing[key] ?? null;
            return key === "basic_salary"
                ? Math.round((Number(next) || 0) * 100) !== Math.round((Number(now) || 0) * 100)
                : (Number(next) || null) !== (Number(now) || null);
        });
        if (changed.length)
            return { error: "ພະແນກ / ຕຳແໜ່ງ / ສາຂາ / ເງິນເດືອນ / ສະກຸນເງິນເດືອນ ປ່ຽນໄດ້ຜ່ານ ການເຄື່ອນໄຫວພະນັກງານ (ມີຜູ້ອະນຸມັດ)" };
    }
    const departmentId = Number(merged("department_id"));
    if (has("department_id") || !existing) {
        const department = departmentId > 0 ? await department_1.default.findByPk(departmentId) : null;
        if (!department)
            return { error: "ກະລຸນາເລືອກພະແນກ" };
        input.department_id = departmentId;
    }
    // ຕຳແໜ່ງ = ລາຍຊື່ກາງ (ບໍ່ຂຶ້ນກັບພະແນກ) — ຕຳແໜ່ງທີ່ປິດແລ້ວ ໃຊ້ໄດ້ສະເພາະຄົນທີ່ມີຢູ່ແລ້ວ
    if (has("position_id")) {
        const positionId = Number(body.position_id) || null;
        if (positionId) {
            const position = await position_1.default.findByPk(positionId, { attributes: ["_uuid", "status"] });
            if (!position)
                return { error: "ບໍ່ພົບຕຳແໜ່ງ" };
            if (Number(position.status) !== 1 && positionId !== existing?.position_id)
                return { error: "ຕຳແໜ່ງນີ້ຖືກປິດແລ້ວ" };
        }
        input.position_id = positionId;
    }
    // ລາຍງານຕໍ່ (ຫົວໜ້າ) — ໂຄງຮ່າງການຈັດຕັ້ງ
    if (has("reports_to_id")) {
        const bossId = Number(body.reports_to_id) || null;
        const error = await (0, orgController_1.bossError)(existing?._uuid ?? null, bossId);
        if (error)
            return { error };
        input.reports_to_id = bossId;
    }
    // ສາຂາ (null = ສຳນັກງານໃຫຍ່) ແລະ ກະປະຈຳ (null = ເວລາປົກກະຕິ) — ອັນທີ່ປິດແລ້ວ ໃຊ້ໄດ້ສະເພາະຄົນທີ່ມີຢູ່ແລ້ວ
    if (has("branch_id")) {
        const branchId = Number(body.branch_id) || null;
        if (branchId) {
            const branch = await branch_1.default.findByPk(branchId, { attributes: ["_uuid", "status"] });
            if (!branch)
                return { error: "ບໍ່ພົບສາຂາ" };
            if (Number(branch.status) !== 1 && branchId !== existing?.branch_id)
                return { error: "ສາຂານີ້ຖືກປິດແລ້ວ" };
        }
        input.branch_id = branchId;
    }
    // ຫົວໜ້າສາຂາ: ເພີ່ມ / ຍ້າຍ ພະນັກງານໄດ້ສະເພາະໃນສາຂາທີ່ຕົນຄຸມ (ຄຸມສາຂາດຽວ = ໃສ່ໃຫ້ເອງ)
    const scope = (0, tenant_1.currentBranches)();
    if (scope) {
        if (!existing && !has("branch_id") && scope.length === 1)
            input.branch_id = scope[0] || null;
        if (!(0, branchScope_1.inBranches)(scope, "branch_id" in input ? input.branch_id : existing?.branch_id))
            return { error: "ກະລຸນາເລືອກສາຂາທີ່ທ່ານຄຸມ" };
    }
    if (has("scan_any_branch"))
        input.scan_any_branch = Number(body.scan_any_branch) === 1 ? 1 : 0;
    if (has("attendance_mode")) {
        const mode = Number(body.attendance_mode) || workCalendar_1.ATT_NORMAL;
        if (!workCalendar_1.ATT_MODES.includes(mode))
            return { error: "ຮູບແບບການເຂົ້າວຽກບໍ່ຖືກຕ້ອງ" };
        input.attendance_mode = mode;
    }
    if (has("shift_id")) {
        const shiftId = Number(body.shift_id) || null;
        if (shiftId) {
            const shift = await shift_1.default.findByPk(shiftId, { attributes: ["_uuid", "status"] });
            if (!shift)
                return { error: "ບໍ່ພົບກະ" };
            if (Number(shift.status) !== 1 && shiftId !== existing?.shift_id)
                return { error: "ກະນີ້ຖືກປິດແລ້ວ" };
        }
        input.shift_id = shiftId;
    }
    // ---- ຂໍ້ມູນເພີ່ມເຕີມ (ບໍ່ບັງຄັບ) ----
    const texts = [
        ["nationality", 60], ["ethnicity", 60], ["religion", 60], ["birth_place", 150], ["blood_type", 5], ["id_card_no", 50],
        ["passport_no", 50], ["sso_no", 50], ["spouse_name", 150], ["spouse_phone", 30], ["education_field", 150], ["education_school", 150],
        ["emergency_name", 150], ["emergency_relation", 60], ["emergency_phone", 30], ["contract_no", 50],
    ];
    for (const [key, max] of texts)
        if (has(key))
            input[key] = text(body[key], max);
    const whole = (key, min, max, label) => {
        if (!has(key))
            return null;
        const raw = body[key];
        if (raw === null || raw === "" || raw === undefined) {
            input[key] = null;
            return null;
        }
        const n = Number(raw);
        if (!Number.isInteger(n) || n < min || n > max)
            return `${label}ບໍ່ຖືກຕ້ອງ`;
        input[key] = n;
        return null;
    };
    const wrong = whole("marital_status", 1, 4, "ສະຖານະຄອບຄົວ") || whole("children", 0, 30, "ຈຳນວນລູກ")
        || whole("graduation_year", 1950, 2100, "ປີຮຽນຈົບ") || whole("wage_type", 1, 2, "ປະເພດຄ່າຈ້າງ");
    if (wrong)
        return { error: wrong };
    if (input.wage_type === null)
        input.wage_type = 1;
    if (has("home_distance_km")) {
        const raw = body.home_distance_km;
        const km = raw === null || raw === "" ? null : Math.round(Number(raw) * 10) / 10;
        if (km !== null && (!Number.isFinite(km) || km < 0 || km > 99999))
            return { error: "ໄລຍະທາງບໍ່ຖືກຕ້ອງ" };
        input.home_distance_km = km;
    }
    if (has("contract_fixed_term"))
        input.contract_fixed_term = Number(body.contract_fixed_term) === 1 ? 1 : 0;
    // ບໍ່ແມ່ນສັນຍາມີກຳນົດ = ບໍ່ມີວັນສິ້ນສຸດສັນຍາ; ບໍ່ແມ່ນແຕ່ງງານ = ລ້າງຂໍ້ມູນຄູ່ສົມລົດ
    if (input.contract_fixed_term === 0)
        input.contract_end = null;
    if (has("marital_status") && input.marital_status !== 2)
        Object.assign(input, { spouse_name: null, spouse_birthday: null, spouse_phone: null });
    for (const [kind, field] of [["employee_type", "employee_type_id"], ["education_level", "education_level_id"]]) {
        if (!has(field))
            continue;
        const id = Number(body[field]) || null;
        const error = await (0, hrOptionController_1.optionError)(kind, id, existing?.[field]);
        if (error)
            return { error };
        input[field] = id;
    }
    if (has("work_status") || !existing)
        input.work_status = Number(body.work_status) === RESIGNED ? RESIGNED : WORKING;
    if (has("basic_salary")) {
        const salary = Math.round((Number(body.basic_salary) || 0) * 100) / 100;
        if (salary < 0)
            return { error: "ເງິນເດືອນຕ້ອງບໍ່ຕິດລົບ" };
        input.basic_salary = salary;
    }
    // ສະກຸນເງິນເດືອນ (ວ່າງ = ຕາມບໍລິສັດ) — ຫຼັງເຂົ້າວຽກ ປ່ຽນຜ່ານການເຄື່ອນໄຫວ (ກວດເທິງ); ຍັງມີເງິນເບີກຄ້າງ = ປ່ຽນບໍ່ໄດ້
    if (has("currency_id")) {
        const id = Number(body.currency_id) || null;
        if (id && !(await (0, currencies_1.currencyMap)()).has(id))
            return { error: "ບໍ່ພົບສະກຸນເງິນທີ່ເລືອກ" };
        if (existing) {
            const keys = await (0, payCurrency_1.currencyKeys)((await (0, payrollRules_1.payrollSetting)())?.currency_id);
            if (keys.keyOf(id) !== keys.keyOf(existing.currency_id)) {
                const problem = await (0, movementController_2.currencyChangeProblem)(existing._uuid, null);
                if (problem)
                    return { error: problem };
            }
        }
        input.currency_id = id;
    }
    // ທີ່ຢູ່ເກັບແຕ່ເມືອງ (ແຂວງມາກັບເມືອງ)
    if (has("district_id")) {
        const districtId = Number(body.district_id) || null;
        if (districtId && !(await district_1.default.findByPk(districtId)))
            return { error: "ບໍ່ພົບເມືອງທີ່ເລືອກ" };
        input.district_id = districtId;
    }
    // ບັນຊີຮັບເງິນເດືອນ — ທະນາຄານ ແລະ ເລກບັນຊີ ຕ້ອງມີຄູ່ກັນ (ຫຼື ຫວ່າງທັງຄູ່)
    if (has("bank_id") || has("bank_account_no") || has("bank_account_name")) {
        const bankId = Number(merged("bank_id")) || null;
        const accountNo = String(merged("bank_account_no") ?? "").replace(/\s+/g, "");
        if (bankId && !(await bankModel_1.default.findByPk(bankId)))
            return { error: "ບໍ່ພົບທະນາຄານທີ່ເລືອກ" };
        if (accountNo && !ACCOUNT_NO.test(accountNo))
            return { error: "ເລກບັນຊີທະນາຄານບໍ່ຖືກຕ້ອງ (ຕົວເລກ ແລະ ຂີດ -)" };
        if (bankId && !accountNo)
            return { error: "ກະລຸນາປ້ອນເລກບັນຊີທະນາຄານ" };
        if (accountNo && !bankId)
            return { error: "ກະລຸນາເລືອກທະນາຄານຂອງບັນຊີ" };
        input.bank_id = bankId;
        input.bank_account_no = accountNo || null;
        input.bank_account_name = bankId ? text(merged("bank_account_name"), 150) : null;
    }
    if (has("village"))
        input.village = text(body.village, 150);
    if (has("description"))
        input.description = text(body.description, 500);
    const start = (input.start_date ?? existing?.start_date);
    const end = (input.end_date ?? existing?.end_date);
    if (start && end && end < start)
        return { error: "ວັນລາອອກຕ້ອງຫຼັງວັນເຂົ້າວຽກ" };
    return input;
};
const uploadedProfile = (req) => req.file?.filename;
const discardProfile = (req) => {
    const name = uploadedProfile(req);
    if (name)
        (0, uploadFile_1.deleteFile)(hrHelpers_1.PROFILE_FOLDER, name);
};
/** ລາອອກ → ປິດບັນຊີຜູ້ໃຊ້ທີ່ຜູກໄວ້ (login ບໍ່ໄດ້ອີກ) + ຍົກເລີກຄຳຮ້ອງທີ່ຍັງຄ້າງ (ບໍ່ມີໃຜມາອະນຸມັດໃຫ້ຄົນທີ່ອອກແລ້ວ) */
const closeAccountIfResigned = async (employeeId, status) => {
    if (Number(status) !== RESIGNED)
        return;
    // ລູກທີມຂອງຄົນທີ່ອອກ ໄປລາຍງານຕໍ່ຫົວໜ້າຂອງເຂົາແທນ
    await (0, orgController_1.releaseReports)(employeeId);
    await userModel_1.default.update({ status: 0, updatedAt: new Date() }, { where: { employee_id: employeeId, status: 1 } });
    const closed = { status: REQUEST_CANCELLED, review_note: "ພະນັກງານລາອອກ", updatedAt: new Date() };
    const pending = { where: { employee_id: employeeId, status: REQUEST_PENDING } };
    await leaveRequest_1.default.update(closed, pending);
    await attendanceRequest_1.default.update(closed, pending);
    await (0, advanceController_1.closeAdvancesOfResigned)(employeeId);
    await (0, budgetRequestController_1.closeBudgetsOfResigned)(employeeId);
};
exports.closeAccountIfResigned = closeAccountIfResigned;
/** POST /employee/create (multipart, ຮູບ field "profile") — emp_code ບໍ່ປ້ອນ = ອອກເລກໃຫ້ */
const createEmployee = async (req, res) => {
    try {
        const input = await parseInput(req.body || {});
        if ("error" in input) {
            discardProfile(req);
            res.status(400).json({ message: input.error });
            return;
        }
        const overLimit = Number(input.work_status) === RESIGNED ? null : await (0, planAccess_1.seatLimitMessage)(req, "employees");
        if (overLimit) {
            discardProfile(req);
            res.status(403).json({ code: "PLAN_LIMIT", message: overLimit });
            return;
        }
        const row = await employee_1.default.create({
            ...input,
            emp_code: input.emp_code ?? (await nextCode()),
            // ເຂົ້າ app ພະນັກງານໄດ້ທັນທີ ດ້ວຍເບີໂທ + ລະຫັດເລີ່ມຕົ້ນ (ບໍ່ຕ້ອງມີບັນຊີຜູ້ໃຊ້ລະບົບ)
            app_password: bcryptjs_1.default.hashSync(hrHelpers_1.DEFAULT_APP_PASSWORD, 10),
            must_change_password: 1,
            profile: uploadedProfile(req) ?? null,
            createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
        });
        await (0, exports.closeAccountIfResigned)(row._uuid, row.work_status);
        res.status(200).json({ message: "Successfully created employee", data: await (0, exports.findFull)(row._uuid) });
    }
    catch (error) {
        discardProfile(req);
        (0, bansiHelpers_1.sendError)(res, error, "Error creating employee");
    }
};
exports.createEmployee = createEmployee;
/** PUT /employee/app-password/:id — HR ຕັ້ງລະຫັດຜ່ານ app ຂອງພະນັກງານຄືນເປັນຄ່າເລີ່ມຕົ້ນ (ລືມລະຫັດ ແລະ ຍັງບໍ່ມີ OTP) */
const resetAppPassword = async (req, res) => {
    try {
        const row = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        const higher = await (0, userScope_1.higherAccountError)(await (0, permission_1.currentUser)(req), Number(row._uuid));
        if (higher) {
            res.status(403).json({ message: higher });
            return;
        }
        await row.update({ app_password: bcryptjs_1.default.hashSync(hrHelpers_1.DEFAULT_APP_PASSWORD, 10), must_change_password: 1, updatedAt: new Date() });
        res.status(200).json({ message: "Successfully reset app password", data: await (0, exports.findFull)(row._uuid) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error resetting app password");
    }
};
exports.resetAppPassword = resetAppPassword;
/** PUT /employee/:id (multipart) — ຮູບໃໝ່ field "profile", remove_profile=1 = ລຶບຮູບ */
const updateEmployee = async (req, res) => {
    try {
        const row = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row) {
            discardProfile(req);
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        const input = await parseInput(req.body || {}, row, !!(await (0, movementController_1.approverUser)(req)));
        if ("error" in input) {
            discardProfile(req);
            res.status(400).json({ message: input.error });
            return;
        }
        // ລາອອກ = ປິດບັນຊີຜູ້ໃຊ້ທີ່ຜູກໄວ້ — ຫົວໜ້າສາຂາປິດບັນຊີທີ່ໃຫຍ່ກວ່າຕົນເອງບໍ່ໄດ້
        const higher = input.work_status === RESIGNED && Number(row.work_status) !== RESIGNED ? await (0, userScope_1.higherAccountError)(await (0, permission_1.currentUser)(req), Number(row._uuid)) : null;
        if (higher) {
            discardProfile(req);
            res.status(403).json({ message: higher });
            return;
        }
        // ລາອອກ → ກັບມາເຮັດວຽກ = ນັບເປັນພະນັກງານເພີ່ມ
        if (input.work_status === WORKING && Number(row.work_status) !== WORKING) {
            const overLimit = await (0, planAccess_1.seatLimitMessage)(req, "employees");
            if (overLimit) {
                discardProfile(req);
                res.status(403).json({ code: "PLAN_LIMIT", message: overLimit });
                return;
            }
        }
        const uploaded = uploadedProfile(req);
        const oldProfile = uploaded || Number(req.body?.remove_profile) === 1 ? row.profile : null;
        if (uploaded || Number(req.body?.remove_profile) === 1)
            input.profile = uploaded ?? null;
        const oldCurrency = row.currency_id ?? null;
        await row.update({ ...input, updatedAt: new Date() });
        // ແກ້ສະກຸນໂດຍກົງ (ຜູ້ມີສິດອະນຸມັດ): ມີຜົນທຸກຮອບທີ່ຍັງບໍ່ລັອກ — ເງິນອຸດໜູນ / ສະຫວັດດີການລາຍຄົນສະກຸນເກົ່າ ສິ້ນສຸດກ່ອນຮອບນັ້ນ
        if ("currency_id" in input && (Number(input.currency_id) || null) !== (Number(oldCurrency) || null)) {
            const locked = await (0, payCycle_1.lastLockedCycle)();
            const from = locked ? (0, moment_1.default)(locked.end).add(1, "day").format("YYYY-MM-DD") : String(row.start_date ?? "1900-01-01");
            await (0, payTerms_1.endOtherCurrencyRows)(row._uuid, input.currency_id, from);
        }
        if (oldProfile)
            (0, uploadFile_1.deleteFile)(hrHelpers_1.PROFILE_FOLDER, oldProfile);
        await (0, exports.closeAccountIfResigned)(row._uuid, row.work_status);
        // ເງິນເດືອນພື້ນຖານ / ບັນຊີທະນາຄານ / ວັນເຂົ້າ-ອອກ ປ່ຽນ = ໃບເງິນເດືອນຮ່າງຂອງຄົນນີ້ຕາມທັນທີ
        await (0, payrollController_1.syncDraftPayrolls)([row._uuid]);
        const advanceBalance = Number(row.work_status) === RESIGNED ? await (0, advanceController_1.advanceBalanceOf)(row._uuid) : 0;
        res.status(200).json({
            message: "Successfully updated employee",
            data: await (0, exports.findFull)(row._uuid),
            ...(advanceBalance > 0 ? { warning: `ຍັງມີເງິນເບີກຄ້າງ ${(0, payCurrency_2.moneyText)(advanceBalance, await (0, payrollRules_1.employeePayFx)(row))} — ຈະຫັກໃນເງິນເດືອນງວດສຸດທ້າຍ, ສ່ວນທີ່ຫັກບໍ່ໝົດ ຮັບຄືນເປັນເງິນສົດ` } : {}),
        });
    }
    catch (error) {
        discardProfile(req);
        (0, bansiHelpers_1.sendError)(res, error, "Error updating employee");
    }
};
exports.updateEmployee = updateEmployee;
/** DELETE /employee/:id — ຄົນທີ່ມີບັນຊີຜູ້ໃຊ້ລຶບບໍ່ໄດ້ (ລຶບບັນຊີກ່ອນ ຫຼື ຕັ້ງເປັນລາອອກ); ລຶບຮູບ ແລະ ເອກະສານນຳ */
const deleteEmployee = async (req, res) => {
    const t = await employee_1.default.sequelize.transaction();
    try {
        const id = Number((0, bansiHelpers_1.decodeId)(req));
        const row = await employee_1.default.findByPk(id, { transaction: t });
        const user = row ? await userModel_1.default.findOne({ where: { employee_id: id }, attributes: ["user_name"], transaction: t }) : null;
        if (!row || user) {
            await t.rollback();
            res.status(row ? 400 : 404).json({
                message: row ? `ລຶບບໍ່ໄດ້ — ຜູກກັບບັນຊີຜູ້ໃຊ້ ${user.user_name} (ຕັ້ງເປັນລາອອກແທນ)` : "ບໍ່ພົບພະນັກງານ",
            });
            return;
        }
        // ມີປະຫວັດແລ້ວ ຫ້າມລຶບ — ບໍ່ດັ່ງນັ້ນເງິນເດືອນ / ການເຂົ້າວຽກ / ເງິນເບີກ ຈະກາຍເປັນຂໍ້ມູນທີ່ບໍ່ມີເຈົ້າຂອງ
        const history = [
            [attendance_1.default, "ການເຂົ້າວຽກ"], [leaveRequest_1.default, "ລາພັກ"], [attendanceRequest_1.default, "ແຈ້ງລືມສະແກນ"], [overtime_1.default, "OT"], [salaryAdvance_1.default, "ເງິນເບີກ"], [budgetRequest_1.BudgetRequest, "ສະເໜີງົບ"],
        ];
        const used = [];
        for (const [model, label] of history) {
            if (await model.count({ where: { employee_id: id }, transaction: t }))
                used.push(label);
        }
        const paidLines = await payrollLine_1.default.count({
            where: { employee_id: id },
            include: [{ model: payroll_1.default, as: "payroll", required: true, where: { status: payroll_1.PAYROLL_PAID }, attributes: [] }],
            transaction: t,
        });
        if (paidLines)
            used.push("ເງິນເດືອນ");
        if (used.length) {
            await t.rollback();
            res.status(400).json({ message: `ລຶບບໍ່ໄດ້ — ມີປະຫວັດ${used.join(", ")}ແລ້ວ (ຕັ້ງເປັນລາອອກແທນ)` });
            return;
        }
        const documents = await employeeDocument_1.default.findAll({ where: { employee_id: id }, transaction: t });
        await employeeDocument_1.default.destroy({ where: { employee_id: id }, transaction: t });
        // ເຫຼືອແຕ່ແຖວຂອງໃບເງິນເດືອນຮ່າງ (ຍັງບໍ່ໄດ້ຈ່າຍ) — ເອົາອອກພ້ອມກັນ ແລ້ວຄິດຍອດລວມຂອງໃບໃໝ່ຂ້າງລຸ່ມ
        await payrollLine_1.default.destroy({ where: { employee_id: id }, transaction: t });
        await (0, orgController_1.releaseReports)(id, t);
        await row.destroy({ transaction: t });
        await t.commit();
        await (0, payrollController_1.syncDraftPayrolls)();
        if (row.profile)
            (0, uploadFile_1.deleteFile)(hrHelpers_1.PROFILE_FOLDER, row.profile);
        documents.forEach((d) => (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.DOCUMENT_DIR, d.file_name)));
        res.status(200).json({ message: "Successfully deleted employee" });
    }
    catch (error) {
        await t.rollback();
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting employee");
    }
};
exports.deleteEmployee = deleteEmployee;
/** POST /employee/document/:id (multipart "files", ສູງສຸດ 5 ໄຟລ໌ × 5MB) — :id = ພະນັກງານ */
/** ປະເພດເອກະສານ — ບໍ່ຮູ້ຈັກ = ອື່ນໆ */
exports.DOC_TYPES = ["id_card", "driving_license", "cv", "contract", "certificate", "other"];
const docType = (raw) => (exports.DOC_TYPES.includes(String(raw)) ? String(raw) : "other");
/** PUT /employee/document/:id { doc_type } — ປ່ຽນປະເພດຂອງເອກະສານ (ເຊັ່ນ ເອກະສານເກົ່າທີ່ຍັງບໍ່ມີປະເພດ) */
const updateEmployeeDocument = async (req, res) => {
    try {
        const doc = await employeeDocument_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!doc) {
            res.status(404).json({ message: "ບໍ່ພົບເອກະສານ" });
            return;
        }
        await doc.update({ doc_type: docType(req.body?.doc_type), updatedAt: new Date() });
        res.status(200).json({ message: "Successfully updated document", data: await (0, exports.findFull)(doc.employee_id) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating employee document");
    }
};
exports.updateEmployeeDocument = updateEmployeeDocument;
const uploadEmployeeDocuments = async (req, res) => {
    const files = (req.files ?? []);
    const discard = () => files.forEach((f) => (0, hrHelpers_1.removeQuietly)(f.path));
    try {
        const employee = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)), { attributes: ["_uuid"] });
        if (!employee) {
            discard();
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        if (!files.length) {
            res.status(400).json({ message: "ກະລຸນາເລືອກໄຟລ໌" });
            return;
        }
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        await employeeDocument_1.default.bulkCreate(files.map((f) => ({
            employee_id: employee._uuid,
            file_name: f.filename,
            original_name: (0, hrHelpers_1.originalNameOf)(f).slice(0, 255),
            mime_type: f.mimetype?.slice(0, 100) ?? null,
            file_size: f.size,
            doc_type: docType(req.body?.doc_type),
            createdbyid: actor,
        })));
        res.status(200).json({ message: "Successfully uploaded documents", data: await (0, exports.findFull)(employee._uuid) });
    }
    catch (error) {
        discard();
        (0, bansiHelpers_1.sendError)(res, error, "Error uploading employee documents");
    }
};
exports.uploadEmployeeDocuments = uploadEmployeeDocuments;
/** GET /employee/document/download/:id — :id = ເອກະສານ; ສົ່ງເປັນ attachment ຊື່ເດີມ */
const downloadEmployeeDocument = async (req, res) => {
    try {
        const doc = await employeeDocument_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        const filePath = doc && path_1.default.join(hrHelpers_1.DOCUMENT_DIR, path_1.default.basename(doc.file_name));
        if (!doc || !filePath || !fs_1.default.existsSync(filePath)) {
            res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
            return;
        }
        res.download(filePath, doc.original_name);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error downloading employee document");
    }
};
exports.downloadEmployeeDocument = downloadEmployeeDocument;
/** DELETE /employee/document/:id — :id = ເອກະສານ */
const deleteEmployeeDocument = async (req, res) => {
    try {
        const doc = await employeeDocument_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!doc) {
            res.status(404).json({ message: "ບໍ່ພົບເອກະສານ" });
            return;
        }
        await doc.destroy();
        (0, hrHelpers_1.removeQuietly)(path_1.default.join(hrHelpers_1.DOCUMENT_DIR, path_1.default.basename(doc.file_name)));
        res.status(200).json({ message: "Successfully deleted document", data: await (0, exports.findFull)(doc.employee_id) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting employee document");
    }
};
exports.deleteEmployeeDocument = deleteEmployeeDocument;
