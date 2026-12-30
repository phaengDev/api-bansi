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
exports.getTypeUser = exports.deleteUser = exports.updatePassword = exports.updateUser = exports.getUserById = exports.createUser = exports.getUsers = void 0;
const planAccess_1 = require("../middleware/planAccess");
const sequelize_1 = require("sequelize");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const userModel_1 = __importDefault(require("../models/userModel"));
const typeUserModel_1 = __importStar(require("../models/typeUserModel"));
const employee_1 = __importDefault(require("../models/employee"));
const department_1 = __importDefault(require("../models/department"));
const utils_1 = require("../utils");
const bansiHelpers_1 = require("./bansi/bansiHelpers");
const accountSettingController_1 = require("./bansi/accountSettingController");
const permission_1 = require("../middleware/permission");
const hrHelpers_1 = require("./hr/hrHelpers");
const tenant_1 = require("../utils/tenant");
const menuController_1 = require("./menuController");
const menuAccess_1 = require("../middleware/menuAccess");
const branch_1 = __importDefault(require("../models/branch"));
const branchScope_1 = require("../utils/branchScope");
const userScope_1 = require("./userScope");
/**
 * ບັນຊີຜູ້ໃຊ້ (tbl_users) — ເບີໂທ = ຊື່ເຂົ້າລະບົບ (ບໍ່ຊ້ຳ), ລະຫັດຜ່ານເກັບເປັນ bcrypt hash ແລະ ບໍ່ສົ່ງອອກຈາກ API.
 * ສິດ creates / updates / deletes: 1 = ອະນຸຍາດ, 2 = ບໍ່ອະນຸຍາດ; status 1 ໃຊ້ງານ, 0 ປິດ (login ບໍ່ໄດ້).
 * ຜູກກັບພະນັກງານໄດ້ (employee_id) — ໜຶ່ງພະນັກງານມີໄດ້ບັນຊີດຽວ. ສິດຂອງຜູ້ເອີ້ນກວດຢູ່ routes (requirePermission);
 * ຕົນເອງປິດບັນຊີ, ຖອນສິດແກ້ໄຂ ຫຼື ລຶບບັນຊີຂອງຕົນເອງບໍ່ໄດ້ (ກັນລັອກຕົວເອງອອກຈາກລະບົບ).
 * ສິດອະນຸມັດຜ່ານ app (approve_leave / approve_correction / approve_advance / approve_movement / approve_asset / approve_overtime / approve_budget: 1 ໄດ້, 0 ບໍ່ໄດ້) ໃຊ້ໄດ້ສະເພາະບັນຊີທີ່ຜູກພະນັກງານ —
 * ບໍ່ຜູກ / ຖອນການຜູກ = ລ້າງເປັນ 0.
 * crm_director (1 = ຜູ້ອຳນວຍການຝ່າຍຂາຍ — ກົດຢູ່ crm/crmPeople.ts) ຕ້ອງຜູກພະນັກງານ ແລະ ເຫັນທຸກສາຂາ; ບໍ່ດັ່ງນັ້ນ = ລ້າງເປັນ 0.
 * ຂອບເຂດສາຂາ (branch_scope): null = ທຸກສາຂາ, array ຂອງ tbl_branch._uuid (0 = ສຳນັກງານໃຫຍ່) = ສະເພາະສາຂານັ້ນ.
 * ປະເພດ (USER_TYPE): ຜູ້ດູແລລະບົບ = ທຸກສາຂາສະເໝີ, ຫົວໜ້າສາຂາ = ຕ້ອງມີສາຂາ, ຜູ້ໃຊ້ທົ່ວໄປ = ໄດ້ທັງສອງ;
 * ປ່ຽນປະເພດຂອງບັນຊີຕົນເອງບໍ່ໄດ້ (ຈຶ່ງມີຜູ້ດູແລລະບົບຢ່າງໜ້ອຍ 1 ບັນຊີສະເໝີ).
 * ຫົວໜ້າສາຂາຈັດການໄດ້ສະເພາະບັນຊີຂອງພະນັກງານໃນສາຂາຕົນເອງ ແລະ ໃຫ້ສິດບໍ່ເກີນຕົນເອງ (./userScope); can_manage ບອກໜ້າເວັບ.
 * ເມນູທີ່ໃຊ້ໄດ້ (menu_access): null = ທຸກເມນູ, array ຂອງ tbl_main_menu._uuid = ສະເພາະເມນູນັ້ນ (ສົ່ງອອກເປັນ array ຫຼື null);
 * ບັນຊີຂອງຕົນເອງຕ້ອງມີເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ ສະເໝີ (ບ່ອນຈັດການຜູ້ໃຊ້)
 */
const ALLOW = 1;
const DENY = 2;
const MIN_PASSWORD = 6;
const PHONE = /^\+?\d{6,20}$/;
const FLAGS = userScope_1.USER_FLAGS;
const APPROVALS = userScope_1.USER_APPROVALS;
const includeAll = [
    { model: typeUserModel_1.default, as: "typeuser", attributes: ["_uuid", "names"] },
    {
        model: employee_1.default,
        as: "employee",
        attributes: ["_uuid", "emp_code", "first_name", "last_name", "work_status", "profile"],
        include: [{ model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] }],
    },
];
const present = (user) => {
    const { password: _password, ...r } = user.get({ plain: true });
    return {
        ...r,
        menu_access: (0, menuController_1.readMenuAccess)(r.menu_access),
        branch_scope: (0, branchScope_1.readBranchScope)(r.branch_scope),
        employee: r.employee && { ...r.employee, profile_url: (0, hrHelpers_1.profileUrl)(r.employee.profile) },
    };
};
const findFull = (id) => userModel_1.default.findByPk(id, { include: includeAll });
/** present + ຜູ້ເອີ້ນແກ້ບັນຊີນີ້ໄດ້ບໍ */
const presentFor = async (actor, user) => ({ ...present(user), can_manage: await (0, userScope_1.canManageUser)(actor, user) });
const actorOf = async (req) => (0, userScope_1.branchActor)(await (0, permission_1.currentUser)(req));
/** ບັນຊີທີ່ຫົວໜ້າສາຂາເຫັນ: ຂອງພະນັກງານໃນສາຂາ (Employee ຖືກກັ່ນຕາມສາຂາແລ້ວ) ແລະ ຂອງຕົນເອງ */
const visibleWhere = async (actor) => {
    if (!actor)
        return {};
    const employees = await employee_1.default.findAll({ attributes: ["_uuid"], raw: true });
    return { [sequelize_1.Op.or]: [{ user_uuid: actor.account.user_uuid }, { employee_id: { [sequelize_1.Op.in]: employees.map((e) => e._uuid) } }] };
};
const selfId = (req) => Number(req.user?.sub);
/**
 * ສິດທີ່ບັນຊີນີ້ມີບໍ່ໄດ້ = 0 (next = ຄ່າຫຼັງບັນທຶກ): ບໍ່ມີພະນັກງານທີ່ຜູກ = ອະນຸມັດຜ່ານ app ບໍ່ໄດ້ (app ລັອກອິນດ້ວຍພະນັກງານ);
 * ຜູ້ອຳນວຍການຝ່າຍຂາຍ ຕ້ອງເປັນພະນັກງານ ແລະ ເຫັນທຸກສາຂາ
 */
const dropUnusable = (input, next) => ({
    ...input,
    ...(next.employee_id ? {} : Object.fromEntries(APPROVALS.map((flag) => [flag, 0]))),
    ...(next.employee_id && !next.branch_scope ? {} : { crm_director: 0 }),
});
/** null = ທຸກສາຂາ; array = ສາຂາຂອງບໍລິສັດນີ້ (0 = ສຳນັກງານໃຫຍ່) ຢ່າງໜ້ອຍ 1 ແຫ່ງ — ສະເພາະບໍລິສັດທີ່ເປີດໃຊ້ສາຂາ */
const parseBranchScope = async (input) => {
    if (input === null)
        return { value: null };
    if (!Array.isArray(input))
        return { error: "ຂອບເຂດສາຂາບໍ່ຖືກຕ້ອງ" };
    if (!(await (0, accountSettingController_1.featureOn)("use_branches")))
        return { error: "ບໍລິສັດບໍ່ໄດ້ເປີດໃຊ້ສາຂາ" };
    const ids = [...new Set(input.map(Number))].sort((a, b) => a - b);
    if (!ids.length)
        return { error: "ກະລຸນາເລືອກສາຂາທີ່ຜູ້ໃຊ້ນີ້ຄຸມ ຢ່າງໜ້ອຍ 1 ແຫ່ງ" };
    const branches = ids.filter((id) => id !== branchScope_1.HEAD_OFFICE);
    if (ids.some((id) => !Number.isInteger(id) || id < 0) || (await branch_1.default.count({ where: { _uuid: branches } })) !== branches.length)
        return { error: "ບໍ່ພົບສາຂາທີ່ເລືອກ" };
    return { value: JSON.stringify(ids) };
};
/** ປະເພດ ແລະ ສາຂາ ຂອງບັນຊີຫຼັງບັນທຶກ ຕ້ອງໄປນຳກັນ — ຄືນຂໍ້ຄວາມຜິດພາດ ຫຼື null */
const typeScopeError = async ({ type_user, branch_scope }) => {
    if (type_user === typeUserModel_1.USER_TYPE.admin && branch_scope)
        return "ຜູ້ດູແລລະບົບເຫັນທຸກສາຂາ — ຖ້າຈະໃຫ້ເຫັນສະເພາະສາຂາ ໃຫ້ເລືອກປະເພດ ຫົວໜ້າສາຂາ ຫຼື ຜູ້ໃຊ້ທົ່ວໄປ";
    if (type_user === typeUserModel_1.USER_TYPE.head && !branch_scope)
        return (await (0, accountSettingController_1.featureOn)("use_branches")) ? "ກະລຸນາເລືອກສາຂາທີ່ຫົວໜ້າສາຂານີ້ຄຸມ" : "ກະລຸນາເລືອກປະເພດຜູ້ໃຊ້";
    return null;
};
/** ເອົາສະເພາະຖັນທີ່ແກ້ໄດ້ ແລະ ກວດຄ່າ — ລະຫັດຜ່ານບໍ່ຜ່ານທາງນີ້ (ໃຊ້ /user/password/:id) */
const parseInput = async (body, exceptId, actor = null) => {
    const input = {};
    if (body.user_name !== undefined) {
        const name = String(body.user_name ?? "").trim();
        if (!name)
            return { error: "ກະລຸນາປ້ອນຊື່ຜູ້ໃຊ້" };
        input.user_name = name.slice(0, 100);
    }
    if (body.phones !== undefined) {
        const phones = String(body.phones ?? "").replace(/[\s-]/g, "");
        if (!PHONE.test(phones))
            return { error: "ເບີໂທບໍ່ຖືກຕ້ອງ (ຕົວເລກ 6–20 ຕົວ)" };
        // ເບີໂທ = ຊື່ເຂົ້າລະບົບ — ຫ້າມຊ້ຳທົ່ວລະບົບ (ທຸກບໍລິສັດ)
        const taken = await (0, tenant_1.runAsSystem)(() => userModel_1.default.count({
            where: { phones, ...(exceptId ? { user_uuid: { [sequelize_1.Op.ne]: exceptId } } : {}) },
        }));
        if (taken)
            return { error: `ເບີ ${phones} ມີບັນຊີແລ້ວ` };
        input.phones = phones;
    }
    if (body.type_user !== undefined) {
        const type = await typeUserModel_1.default.findByPk(Number(body.type_user));
        if (!type)
            return { error: "ກະລຸນາເລືອກປະເພດຜູ້ໃຊ້" };
        input.type_user = Number(body.type_user);
    }
    if (body.employee_id !== undefined) {
        const employeeId = Number(body.employee_id) || null;
        if (employeeId) {
            const employee = await employee_1.default.findByPk(employeeId, { attributes: ["_uuid"] });
            if (!employee)
                return { error: actor ? "ພະນັກງານນີ້ບໍ່ໄດ້ຢູ່ໃນສາຂາຂອງທ່ານ" : "ບໍ່ພົບພະນັກງານທີ່ເລືອກ" };
            const linked = await userModel_1.default.findOne({
                where: { employee_id: employeeId, ...(exceptId ? { user_uuid: { [sequelize_1.Op.ne]: exceptId } } : {}) },
                attributes: ["user_name"],
            });
            if (linked)
                return { error: `ພະນັກງານນີ້ມີບັນຊີແລ້ວ (${linked.user_name})` };
        }
        input.employee_id = employeeId;
    }
    if (body.status !== undefined)
        input.status = Number(body.status) === 1 ? 1 : 0;
    for (const flag of FLAGS) {
        if (body[flag] !== undefined)
            input[flag] = Number(body[flag]) === ALLOW ? ALLOW : DENY;
    }
    for (const flag of APPROVALS) {
        if (body[flag] !== undefined)
            input[flag] = Number(body[flag]) === 1 || body[flag] === true ? 1 : 0;
    }
    if (body.crm_director !== undefined)
        input.crm_director = Number(body.crm_director) === 1 ? 1 : 0;
    // ວົງເງິນອະນຸມັດສິນເຊື່ອ (ກີບ): ຫວ່າງ = ບໍ່ຈຳກັດ
    if (body.credit_approve_limit !== undefined && !actor) {
        const raw = body.credit_approve_limit;
        const limit = raw === null || raw === "" ? null : Number(String(raw).replace(/,/g, ""));
        if (limit !== null && !(limit >= 0))
            return { error: "ວົງເງິນອະນຸມັດສິນເຊື່ອຕ້ອງເປັນຕົວເລກ" };
        input.credit_approve_limit = limit;
    }
    if (body.menu_access !== undefined) {
        // ຫົວໜ້າສາຂາໃຫ້ "ທຸກເມນູ" ບໍ່ໄດ້ — null = ເມນູທີ່ຕົນເອງມີ
        const access = await (0, menuController_1.parseMenuAccess)(actor && body.menu_access === null ? actor.menuIds : body.menu_access);
        if ("error" in access)
            return { error: access.error };
        input.menu_access = access.value;
    }
    if (body.branch_scope !== undefined) {
        const scope = await parseBranchScope(body.branch_scope);
        if ("error" in scope)
            return { error: scope.error };
        input.branch_scope = scope.value;
    }
    return input;
};
/** POST /user/fetch — ທຸກບັນຊີ (ບໍ່ມີລະຫັດຜ່ານ) + ປະເພດ + ພະນັກງານທີ່ຜູກ */
const getUsers = async (req, res) => {
    try {
        const actor = await actorOf(req);
        const rows = await userModel_1.default.findAll({ where: await visibleWhere(actor), include: includeAll, order: [["user_uuid", "ASC"]] });
        res.status(200).json({ data: await Promise.all(rows.map((row) => presentFor(actor, row))), total: rows.length });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to fetch users");
    }
};
exports.getUsers = getUsers;
/** POST /user/create { user_name, phones, password, type_user, employee_id?, creates, updates, deletes, status?, menu_access? } */
const createUser = async (req, res) => {
    try {
        const body = req.body || {};
        const password = String(body.password ?? "");
        if (password.length < MIN_PASSWORD) {
            res.status(400).json({ message: `ລະຫັດຜ່ານຕ້ອງມີຢ່າງໜ້ອຍ ${MIN_PASSWORD} ຕົວ` });
            return;
        }
        const actor = await actorOf(req);
        const defaults = { status: 1, creates: DENY, updates: DENY, deletes: DENY, ...(actor ? { type_user: typeUserModel_1.USER_TYPE.general, branch_scope: actor.branches, menu_access: actor.menuIds } : {}) };
        const input = await parseInput({ ...defaults, ...body }, undefined, actor);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        if (!input.user_name || !input.phones || !input.type_user) {
            res.status(400).json({ message: "ກະລຸນາປ້ອນຊື່, ເບີໂທ ແລະ ເລືອກປະເພດຜູ້ໃຊ້" });
            return;
        }
        const mismatch = await typeScopeError(input);
        if (mismatch) {
            res.status(400).json({ message: mismatch });
            return;
        }
        const refused = actor && (await (0, userScope_1.branchUserError)(actor, input));
        if (refused) {
            res.status(403).json({ message: refused });
            return;
        }
        const overLimit = input.status === 0 ? null : await (0, planAccess_1.seatLimitMessage)(req, "users");
        if (overLimit) {
            res.status(403).json({ code: "PLAN_LIMIT", message: overLimit });
            return;
        }
        const row = await userModel_1.default.create({
            ...dropUnusable(input, input),
            user_uuid: await (0, utils_1.maxid)(userModel_1.default, "user_uuid"),
            password: await bcryptjs_1.default.hash(password, 10),
        });
        const saved = await findFull(row.user_uuid);
        res.status(200).json({ message: "User created successfully", data: saved && (await presentFor(actor, saved)) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to create user");
    }
};
exports.createUser = createUser;
/** GET /user/:id */
const getUserById = async (req, res) => {
    try {
        const actor = await actorOf(req);
        const user = await userModel_1.default.findOne({ where: { [sequelize_1.Op.and]: [{ user_uuid: (0, bansiHelpers_1.decodeId)(req) }, await visibleWhere(actor)] }, include: includeAll });
        if (!user) {
            res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
            return;
        }
        res.status(200).json({ data: await presentFor(actor, user) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to fetch user");
    }
};
exports.getUserById = getUserById;
/** PUT /user/:id — ຊື່, ເບີໂທ, ປະເພດ, ພະນັກງານ, ສິດ, ສະຖານະ (ສົ່ງສະເພາະຖັນທີ່ປ່ຽນກໍ່ໄດ້ ເຊັ່ນ { status }) */
const updateUser = async (req, res) => {
    try {
        const id = Number((0, bansiHelpers_1.decodeId)(req));
        const row = await userModel_1.default.findByPk(id);
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
            return;
        }
        const actor = await actorOf(req);
        if (!(await (0, userScope_1.canManageUser)(actor, row))) {
            res.status(403).json({ message: userScope_1.NOT_MANAGEABLE });
            return;
        }
        const input = await parseInput(req.body || {}, id, actor);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        const next = { ...row.get({ plain: true }), ...input };
        const refused = actor && (await (0, userScope_1.branchUserError)(actor, next));
        if (refused) {
            res.status(403).json({ message: refused });
            return;
        }
        if (id === selfId(req) && (input.status === 0 || input.updates === DENY)) {
            res.status(400).json({ message: "ປິດບັນຊີ ຫຼື ຖອນສິດແກ້ໄຂ ຂອງຕົນເອງບໍ່ໄດ້" });
            return;
        }
        if (id === selfId(req) && next.type_user !== Number(row.type_user)) {
            res.status(400).json({ message: "ປ່ຽນປະເພດຂອງບັນຊີຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ດູແລລະບົບຄົນອື່ນເປັນຜູ້ຕັ້ງ" });
            return;
        }
        const mismatch = input.type_user !== undefined || input.branch_scope !== undefined ? await typeScopeError(next) : null;
        if (mismatch) {
            res.status(400).json({ message: mismatch });
            return;
        }
        if (id === selfId(req) && input.menu_access) {
            const adminMenu = await (0, menuController_1.userAdminMenuId)();
            if (adminMenu && !(0, menuController_1.readMenuAccess)(input.menu_access)?.includes(adminMenu)) {
                res.status(400).json({ message: "ຖອນເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ ອອກຈາກບັນຊີຂອງຕົນເອງບໍ່ໄດ້" });
                return;
            }
        }
        // ເປີດບັນຊີທີ່ປິດໄວ້ຄືນ = ນັບເປັນບັນຊີເພີ່ມ
        if (input.status === 1 && Number(row.status) !== 1) {
            const overLimit = await (0, planAccess_1.seatLimitMessage)(req, "users");
            if (overLimit) {
                res.status(403).json({ code: "PLAN_LIMIT", message: overLimit });
                return;
            }
        }
        await row.update({ ...dropUnusable(input, next), updatedAt: new Date() });
        const saved = await findFull(id);
        res.status(200).json({ message: "User updated successfully", data: saved && (await presentFor(actor, saved)) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to update user");
    }
};
exports.updateUser = updateUser;
/**
 * PUT /user/password/:id { password, current_password? } — ປ່ຽນລະຫັດຂອງຕົນເອງ (ຕ້ອງໃສ່ລະຫັດປັດຈຸບັນ)
 * ຫຼື ຕັ້ງລະຫັດໃໝ່ໃຫ້ຄົນອື່ນ (ຕ້ອງມີສິດແກ້ໄຂ)
 */
const updatePassword = async (req, res) => {
    try {
        const id = Number((0, bansiHelpers_1.decodeId)(req));
        const actor = await (0, permission_1.currentUser)(req);
        if (!actor) {
            res.status(401).json({ message: "ກະລຸນາເຂົ້າລະບົບໃໝ່" });
            return;
        }
        const isSelf = Number(actor.user_uuid) === id;
        if (isSelf) {
            const stored = await userModel_1.default.findByPk(id, { attributes: ["password"] });
            const ok = await bcryptjs_1.default.compare(String(req.body?.current_password ?? ""), stored?.password ?? "");
            if (!ok) {
                res.status(400).json({ message: "ລະຫັດຜ່ານປັດຈຸບັນບໍ່ຖືກຕ້ອງ" });
                return;
            }
        }
        else if (!(0, permission_1.hasPermission)(actor, "updates") || !(await (0, menuAccess_1.isUserAdmin)(req))) {
            res.status(403).json({ message: "ທ່ານບໍ່ມີສິດປ່ຽນລະຫັດຜ່ານຂອງຜູ້ໃຊ້ອື່ນ" });
            return;
        }
        else {
            const limited = await (0, userScope_1.branchActor)(actor);
            const target = limited && (await userModel_1.default.findByPk(id));
            if (target && !(await (0, userScope_1.canManageUser)(limited, target))) {
                res.status(403).json({ message: userScope_1.NOT_MANAGEABLE });
                return;
            }
        }
        const password = String(req.body?.password ?? "");
        if (password.length < MIN_PASSWORD) {
            res.status(400).json({ message: `ລະຫັດຜ່ານຕ້ອງມີຢ່າງໜ້ອຍ ${MIN_PASSWORD} ຕົວ` });
            return;
        }
        const [count] = await userModel_1.default.update({ password: await bcryptjs_1.default.hash(password, 10), updatedAt: new Date() }, { where: { user_uuid: id } });
        if (!count) {
            res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
            return;
        }
        res.status(200).json({ message: "Password updated successfully" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to update password");
    }
};
exports.updatePassword = updatePassword;
/** DELETE /user/:id — ລຶບບັນຊີຂອງຕົນເອງບໍ່ໄດ້ */
const deleteUser = async (req, res) => {
    try {
        const id = Number((0, bansiHelpers_1.decodeId)(req));
        if (id === selfId(req)) {
            res.status(400).json({ message: "ລຶບບັນຊີຂອງຕົນເອງບໍ່ໄດ້" });
            return;
        }
        const actor = await actorOf(req);
        const target = actor && (await userModel_1.default.findByPk(id));
        if (target && !(await (0, userScope_1.canManageUser)(actor, target))) {
            res.status(403).json({ message: userScope_1.NOT_MANAGEABLE });
            return;
        }
        const deleted = await userModel_1.default.destroy({ where: { user_uuid: id } });
        if (!deleted) {
            res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
            return;
        }
        res.status(200).json({ message: "User deleted" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to delete user");
    }
};
exports.deleteUser = deleteUser;
/** GET /user/type — ປະເພດຜູ້ໃຊ້ (ເປີດສາທາລະນະ) */
const getTypeUser = async (_req, res) => {
    try {
        const data = await typeUserModel_1.default.findAll({ order: [["_uuid", "ASC"]] });
        res.status(200).json({ message: "OK", data });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to get type user");
    }
};
exports.getTypeUser = getTypeUser;
