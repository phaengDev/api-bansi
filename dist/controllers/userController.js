"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getTypeUser = exports.deleteUser = exports.updatePassword = exports.updateUser = exports.getUserById = exports.createUser = exports.getUsers = void 0;
const planAccess_1 = require("../middleware/planAccess");
const sequelize_1 = require("sequelize");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const userModel_1 = __importDefault(require("../models/userModel"));
const typeUserModel_1 = __importDefault(require("../models/typeUserModel"));
const employee_1 = __importDefault(require("../models/employee"));
const department_1 = __importDefault(require("../models/department"));
const utils_1 = require("../utils");
const bansiHelpers_1 = require("./bansi/bansiHelpers");
const permission_1 = require("../middleware/permission");
const hrHelpers_1 = require("./hr/hrHelpers");
const tenant_1 = require("../utils/tenant");
const menuController_1 = require("./menuController");
/**
 * ບັນຊີຜູ້ໃຊ້ (tbl_users) — ເບີໂທ = ຊື່ເຂົ້າລະບົບ (ບໍ່ຊ້ຳ), ລະຫັດຜ່ານເກັບເປັນ bcrypt hash ແລະ ບໍ່ສົ່ງອອກຈາກ API.
 * ສິດ creates / updates / deletes: 1 = ອະນຸຍາດ, 2 = ບໍ່ອະນຸຍາດ; status 1 ໃຊ້ງານ, 0 ປິດ (login ບໍ່ໄດ້).
 * ຜູກກັບພະນັກງານໄດ້ (employee_id) — ໜຶ່ງພະນັກງານມີໄດ້ບັນຊີດຽວ. ສິດຂອງຜູ້ເອີ້ນກວດຢູ່ routes (requirePermission);
 * ຕົນເອງປິດບັນຊີ, ຖອນສິດແກ້ໄຂ ຫຼື ລຶບບັນຊີຂອງຕົນເອງບໍ່ໄດ້ (ກັນລັອກຕົວເອງອອກຈາກລະບົບ).
 * ສິດອະນຸມັດຜ່ານ app (approve_leave / approve_correction / approve_advance / approve_movement / approve_asset / approve_overtime: 1 ໄດ້, 0 ບໍ່ໄດ້) ໃຊ້ໄດ້ສະເພາະບັນຊີທີ່ຜູກພະນັກງານ —
 * ບໍ່ຜູກ / ຖອນການຜູກ = ລ້າງເປັນ 0.
 * ເມນູທີ່ໃຊ້ໄດ້ (menu_access): null = ທຸກເມນູ, array ຂອງ tbl_main_menu._uuid = ສະເພາະເມນູນັ້ນ (ສົ່ງອອກເປັນ array ຫຼື null);
 * ບັນຊີຂອງຕົນເອງຕ້ອງມີເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ ສະເໝີ (ບ່ອນຈັດການຜູ້ໃຊ້)
 */
const ALLOW = 1;
const DENY = 2;
const MIN_PASSWORD = 6;
const PHONE = /^\+?\d{6,20}$/;
const FLAGS = ["creates", "updates", "deletes"];
const APPROVALS = ["approve_leave", "approve_correction", "approve_advance", "approve_movement", "approve_asset", "approve_overtime"];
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
        employee: r.employee && { ...r.employee, profile_url: (0, hrHelpers_1.profileUrl)(r.employee.profile) },
    };
};
const findFull = (id) => userModel_1.default.findByPk(id, { include: includeAll });
const selfId = (req) => Number(req.user?.sub);
/** ບໍ່ມີພະນັກງານທີ່ຜູກ = ອະນຸມັດຜ່ານ app ບໍ່ໄດ້ (app ລັອກອິນດ້ວຍພະນັກງານ) */
const dropApprovalsIfUnlinked = (input, employeeId) => {
    if (employeeId)
        return input;
    return { ...input, ...Object.fromEntries(APPROVALS.map((flag) => [flag, 0])) };
};
/** ເອົາສະເພາະຖັນທີ່ແກ້ໄດ້ ແລະ ກວດຄ່າ — ລະຫັດຜ່ານບໍ່ຜ່ານທາງນີ້ (ໃຊ້ /user/password/:id) */
const parseInput = async (body, exceptId) => {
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
                return { error: "ບໍ່ພົບພະນັກງານທີ່ເລືອກ" };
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
    // ວົງເງິນອະນຸມັດສິນເຊື່ອ (ກີບ): ຫວ່າງ = ບໍ່ຈຳກັດ
    if (body.credit_approve_limit !== undefined) {
        const raw = body.credit_approve_limit;
        const limit = raw === null || raw === "" ? null : Number(String(raw).replace(/,/g, ""));
        if (limit !== null && !(limit >= 0))
            return { error: "ວົງເງິນອະນຸມັດສິນເຊື່ອຕ້ອງເປັນຕົວເລກ" };
        input.credit_approve_limit = limit;
    }
    if (body.menu_access !== undefined) {
        const access = await (0, menuController_1.parseMenuAccess)(body.menu_access);
        if ("error" in access)
            return { error: access.error };
        input.menu_access = access.value;
    }
    return input;
};
/** POST /user/fetch — ທຸກບັນຊີ (ບໍ່ມີລະຫັດຜ່ານ) + ປະເພດ + ພະນັກງານທີ່ຜູກ */
const getUsers = async (_req, res) => {
    try {
        const rows = await userModel_1.default.findAll({ include: includeAll, order: [["user_uuid", "ASC"]] });
        res.status(200).json({ data: rows.map(present), total: rows.length });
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
        const input = await parseInput({ status: 1, creates: DENY, updates: DENY, deletes: DENY, ...body });
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        if (!input.user_name || !input.phones || !input.type_user) {
            res.status(400).json({ message: "ກະລຸນາປ້ອນຊື່, ເບີໂທ ແລະ ເລືອກປະເພດຜູ້ໃຊ້" });
            return;
        }
        const overLimit = input.status === 0 ? null : await (0, planAccess_1.seatLimitMessage)(req, "users");
        if (overLimit) {
            res.status(403).json({ code: "PLAN_LIMIT", message: overLimit });
            return;
        }
        const row = await userModel_1.default.create({
            ...dropApprovalsIfUnlinked(input, input.employee_id),
            user_uuid: await (0, utils_1.maxid)(userModel_1.default, "user_uuid"),
            password: await bcryptjs_1.default.hash(password, 10),
        });
        const saved = await findFull(row.user_uuid);
        res.status(200).json({ message: "User created successfully", data: saved && present(saved) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Failed to create user");
    }
};
exports.createUser = createUser;
/** GET /user/:id */
const getUserById = async (req, res) => {
    try {
        const user = await findFull((0, bansiHelpers_1.decodeId)(req));
        if (!user) {
            res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
            return;
        }
        res.status(200).json({ data: present(user) });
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
        const input = await parseInput(req.body || {}, id);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        if (id === selfId(req) && (input.status === 0 || input.updates === DENY)) {
            res.status(400).json({ message: "ປິດບັນຊີ ຫຼື ຖອນສິດແກ້ໄຂ ຂອງຕົນເອງບໍ່ໄດ້" });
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
        const linked = input.employee_id !== undefined ? input.employee_id : row.employee_id;
        await row.update({ ...dropApprovalsIfUnlinked(input, linked), updatedAt: new Date() });
        const saved = await findFull(id);
        res.status(200).json({ message: "User updated successfully", data: saved && present(saved) });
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
        else if (!(0, permission_1.hasPermission)(actor, "updates")) {
            res.status(403).json({ message: "ທ່ານບໍ່ມີສິດປ່ຽນລະຫັດຜ່ານຂອງຜູ້ໃຊ້ອື່ນ" });
            return;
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
