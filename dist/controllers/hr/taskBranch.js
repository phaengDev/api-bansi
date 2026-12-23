"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.assigneeError = exports.requireManage = exports.canManageTask = exports.OTHER_BRANCH = exports.manageableOf = void 0;
const sequelize_1 = require("sequelize");
const taskParts_1 = require("../../models/taskParts");
const userModel_1 = __importDefault(require("../../models/userModel"));
const branchPeople_1 = require("../../utils/branchPeople");
const tenant_1 = require("../../utils/tenant");
/** ວຽກທີ່ບັນຊີນີ້ແກ້ໄດ້ ໃນຊຸດນີ້ */
const manageableOf = async (tasks, userId) => {
    const own = await (0, branchPeople_1.ownPeople)();
    if (!own)
        return () => true;
    const creators = [...new Set(tasks.map((task) => Number(task.createdbyid)).filter((id) => id > 0))];
    const [users, assignees] = await (0, tenant_1.acrossBranches)(() => Promise.all([
        creators.length ? userModel_1.default.findAll({ where: { user_uuid: { [sequelize_1.Op.in]: creators } }, attributes: ["user_uuid", "employee_id"], raw: true }) : [],
        tasks.length ? taskParts_1.TaskAssignee.findAll({ where: { task_id: { [sequelize_1.Op.in]: tasks.map((task) => task._uuid) } }, attributes: ["task_id", "employee_id"], raw: true }) : [],
    ]));
    const creatorOf = new Map(users.map((user) => [Number(user.user_uuid), Number(user.employee_id) || 0]));
    const people = new Map();
    for (const row of assignees)
        people.set(Number(row.task_id), [...(people.get(Number(row.task_id)) ?? []), Number(row.employee_id)]);
    const allowed = new Set(tasks.filter((task) => {
        const team = people.get(Number(task._uuid)) ?? [];
        return own.has(Number(task.assigned_by_employee_id))
            || (!!userId && Number(task.createdbyid) === userId)
            || own.has(creatorOf.get(Number(task.createdbyid)) ?? 0)
            || (team.length > 0 && team.every((id) => own.has(id)));
    }).map((task) => Number(task._uuid)));
    return (id) => allowed.has(Number(id));
};
exports.manageableOf = manageableOf;
exports.OTHER_BRANCH = "ວຽກນີ້ຜູ້ດູແລລະບົບ ຫຼື ສາຂາອື່ນເປັນຜູ້ມອບໝາຍ — ເບິ່ງ ແລະ ຄອມເມັນໄດ້ ແຕ່ແກ້ໄຂບໍ່ໄດ້";
const canManageTask = async (task, userId) => (await (0, exports.manageableOf)([task], userId))(task._uuid);
exports.canManageTask = canManageTask;
/** false = ຕອບ 403 ໃຫ້ແລ້ວ */
const requireManage = async (res, task, userId) => {
    if (await (0, exports.canManageTask)(task, userId))
        return true;
    res.status(403).json({ message: exports.OTHER_BRANCH });
    return false;
};
exports.requireManage = requireManage;
/** ຜູ້ຮັບຜິດຊອບທີ່ບັນຊີຂອງສາຂາເລືອກ: ສະເພາະຄົນຂອງສາຂາ (ຄົນທີ່ຢູ່ໃນວຽກແລ້ວ ຢູ່ຕໍ່ໄດ້) — ຂໍ້ຄວາມຜິດພາດ ຫຼື null */
const assigneeError = async (assigneeIds, currentIds) => {
    const own = await (0, branchPeople_1.ownPeople)();
    return own && assigneeIds.some((id) => !own.has(id) && !currentIds.includes(id)) ? "ມອບໝາຍວຽກໄດ້ສະເພາະພະນັກງານຂອງສາຂາທ່ານ" : null;
};
exports.assigneeError = assigneeError;
