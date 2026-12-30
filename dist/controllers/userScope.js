"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.higherAccountError = exports.branchUserError = exports.NOT_MANAGEABLE = exports.canManageUser = exports.branchActor = exports.USER_APPROVALS = exports.USER_FLAGS = void 0;
const permission_1 = require("../middleware/permission");
const branchAccess_1 = require("../middleware/branchAccess");
const branchScope_1 = require("../utils/branchScope");
const employee_1 = __importDefault(require("../models/employee"));
const typeUserModel_1 = require("../models/typeUserModel");
const session_1 = require("../queries/session");
const menuController_1 = require("./menuController");
/**
 * ຫົວໜ້າສາຂາ ກັບບັນຊີຜູ້ໃຊ້: ສ້າງ / ແກ້ / ປິດ / ຕັ້ງລະຫັດ / ລຶບ ໄດ້ສະເພາະບັນຊີທີ່ຜູກກັບພະນັກງານຂອງສາຂາຕົນເອງ ແລະ
 * ໃຫ້ສິດໄດ້ບໍ່ເກີນສິດຂອງຕົນເອງ (ສາຂາ, ເພີ່ມ/ແກ້/ລຶບ, ອະນຸມັດຜ່ານແອັບ, ເມນູ) ແລະ ສະເພາະປະເພດ ຜູ້ໃຊ້ທົ່ວໄປ — ບໍ່ດັ່ງນັ້ນ ຈະສ້າງບັນຊີ ຫຼື
 * ຕັ້ງລະຫັດບັນຊີທີ່ໃຫຍ່ກວ່າຕົນເອງ ແລ້ວເຂົ້າໃຊ້ແທນໄດ້. ຜູ້ດູແລລະບົບ (branch_scope NULL) ບໍ່ຜ່ານກົດນີ້
 */
exports.USER_FLAGS = ["creates", "updates", "deletes"];
exports.USER_APPROVALS = ["approve_leave", "approve_correction", "approve_advance", "approve_movement", "approve_asset", "approve_overtime", "approve_budget"];
/** null = ບໍ່ແມ່ນບັນຊີຂອງສາຂາ (ບໍ່ຈຳກັດ) */
const branchActor = async (account) => {
    const branches = (0, branchAccess_1.branchesOf)(account);
    if (!account || !branches)
        return null;
    const { menus } = await (0, menuController_1.allowedMenusOf)(account.user_uuid);
    return { account, branches, menuIds: menus.map((menu) => Number(menu._uuid)) };
};
exports.branchActor = branchActor;
/** ສິດຊຸດນີ້ ບໍ່ເກີນສິດຂອງຫົວໜ້າສາຂາບໍ (ສາຂາ NULL = ທຸກສາຂາ → ເກີນ) */
const withinActor = (actor, rights) => {
    const scope = (0, branchScope_1.readBranchScope)(rights.branch_scope);
    const menus = (0, menuController_1.readMenuAccess)(rights.menu_access);
    return !!scope && scope.every((id) => actor.branches.includes(id))
        // NULL ຂອງບັນຊີສາຂາ = ທຸກເມນູທີ່ຫົວໜ້າສາຂາເປີດໄດ້
        && (menus ? menus.every((id) => actor.menuIds.includes(id)) : (0, menuController_1.readMenuAccess)(actor.account.menu_access) === null)
        && exports.USER_FLAGS.every((flag) => Number(rights[flag]) !== 1 || (0, permission_1.hasPermission)(actor.account, flag))
        && exports.USER_APPROVALS.every((flag) => Number(rights[flag]) !== 1 || Number(actor.account[flag]) === 1)
        // ຜູ້ອຳນວຍການຝ່າຍຂາຍ ເຫັນໃບທັງບໍລິສັດ = ໃຫຍ່ກວ່າສາຂາ
        && Number(rights.crm_director) !== 1
        // ຫົວໜ້າສາຂາຄົນອື່ນ ແລະ ຜູ້ດູແລລະບົບ = ໃຫຍ່ກວ່າ
        && Number(rights.type_user) === typeUserModel_1.USER_TYPE.general;
};
/** ພະນັກງານຂອງສາຂາຕົນເອງ (Employee ຖືກກັ່ນຕາມ context ຂອງ request) */
const isOwnEmployee = async (employeeId) => !!Number(employeeId) && (await employee_1.default.count({ where: { _uuid: Number(employeeId) } })) > 0;
/** ຈັດການບັນຊີນີ້ໄດ້ບໍ: ບໍ່ແມ່ນຂອງຕົນເອງ, ຜູກກັບພະນັກງານຂອງສາຂາ ແລະ ສິດບໍ່ເກີນຕົນເອງ */
const canManageUser = async (actor, user) => !actor || (Number(user.user_uuid) !== Number(actor.account.user_uuid) && withinActor(actor, user) && (await isOwnEmployee(user.employee_id)));
exports.canManageUser = canManageUser;
exports.NOT_MANAGEABLE = "ທ່ານຈັດການໄດ້ສະເພາະບັນຊີຂອງພະນັກງານໃນສາຂາຕົນເອງ ທີ່ມີສິດບໍ່ເກີນທ່ານ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ແກ້";
/**
 * ຄ່າຫຼັງບັນທຶກຂອງບັນຊີ (ແຖວເກົ່າ + ທີ່ປ່ຽນ) ຕ້ອງຢູ່ໃນກົດ — ຄືນຂໍ້ຄວາມຜິດພາດ ຫຼື null.
 * ກວດຫຼັງ parseInput (ຄ່າຖືກແປງແລ້ວ)
 */
const branchUserError = async (actor, next) => {
    if (!(await isOwnEmployee(next.employee_id)))
        return "ກະລຸນາເລືອກພະນັກງານຂອງສາຂາທ່ານ — ຫົວໜ້າສາຂາສ້າງບັນຊີໄດ້ສະເພາະພະນັກງານຂອງຕົນ";
    if (Number(next.type_user) !== typeUserModel_1.USER_TYPE.general)
        return "ຫົວໜ້າສາຂາສ້າງໄດ້ສະເພາະ ຜູ້ໃຊ້ທົ່ວໄປ — ຫົວໜ້າສາຂາຄົນອື່ນ ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ຕັ້ງ";
    if (!withinActor(actor, next))
        return "ໃຫ້ສິດໄດ້ບໍ່ເກີນສິດຂອງທ່ານ (ສາຂາ, ເມນູ, ເພີ່ມ/ແກ້ໄຂ/ລຶບ, ອະນຸມັດ)";
    return null;
};
exports.branchUserError = branchUserError;
/**
 * ຕັ້ງລະຫັດແອັບຄືນ ຫຼື ໝາຍລາອອກ (= ປິດບັນຊີ) ໃຫ້ພະນັກງານທີ່ມີບັນຊີໃຫຍ່ກວ່າຕົນ (ເຊັ່ນ ຜູ້ດູແລລະບົບ ທີ່ເປັນພະນັກງານສາຂານີ້) ບໍ່ໄດ້ —
 * ຄືນຂໍ້ຄວາມ ຫຼື null = ເຮັດໄດ້
 */
const higherAccountError = async (account, employeeId) => {
    const actor = await (0, exports.branchActor)(account);
    const linked = actor && (await (0, session_1.accountOfEmployee)(employeeId));
    if (!actor || !linked || Number(linked.user_uuid) === Number(actor.account.user_uuid) || (await (0, exports.canManageUser)(actor, linked)))
        return null;
    return "ພະນັກງານນີ້ມີບັນຊີຜູ້ໃຊ້ທີ່ມີສິດຫຼາຍກວ່າທ່ານ — ໃຫ້ຜູ້ດູແລລະບົບເປັນຜູ້ເຮັດ";
};
exports.higherAccountError = higherAccountError;
