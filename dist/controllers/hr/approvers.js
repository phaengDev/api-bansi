"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.fullName = exports.teamLeadOf = exports.notifyApprovers = exports.approverIds = exports.APPROVAL_FLAGS = void 0;
const sequelize_1 = require("sequelize");
const userModel_1 = __importDefault(require("../../models/userModel"));
const employee_1 = __importDefault(require("../../models/employee"));
const notificationController_1 = require("./notificationController");
const workCalendar_1 = require("./workCalendar");
const branchScope_1 = require("../../utils/branchScope");
const tenant_1 = require("../../utils/tenant");
/** ການລາອອກ (resign) ໃຊ້ສິດດຽວກັບການເຄື່ອນໄຫວພະນັກງານ; ຄຳຂໍ OT ແລະ ແລກກະ ໃຊ້ສິດດຽວກັນ */
exports.APPROVAL_FLAGS = {
    leave: "approve_leave",
    correction: "approve_correction",
    advance: "approve_advance",
    movement: "approve_movement",
    resign: "approve_movement",
    asset: "approve_asset",
    overtime: "approve_overtime",
    swap: "approve_overtime",
    budget: "approve_budget",
};
/** ພະນັກງານທີ່ອະນຸມັດປະເພດນີ້ໄດ້ (ບັນຊີໃຊ້ງານຢູ່ + ພະນັກງານຍັງເຮັດວຽກ) — ຫົວໜ້າສາຂາ ສະເພາະຄຳຂໍຂອງສາຂາທີ່ຄຸມ (branchId ຂອງຜູ້ຂໍ) */
const approverIds = async (kind, branchId) => {
    const users = await userModel_1.default.findAll({
        where: { [exports.APPROVAL_FLAGS[kind]]: 1, status: 1, employee_id: { [sequelize_1.Op.ne]: null } },
        attributes: ["employee_id", "branch_scope"],
        include: [{ model: employee_1.default, as: "employee", attributes: ["_uuid"], where: { work_status: workCalendar_1.WORKING }, required: true }],
    });
    return [...new Set(users.filter((u) => (0, branchScope_1.inBranches)((0, branchScope_1.readBranchScope)(u.branch_scope), branchId)).map((u) => Number(u.employee_id)))];
};
exports.approverIds = approverIds;
/**
 * ຄຳຂໍໃໝ່ຈາກ app → ແຈ້ງເຕືອນມືຖືຂອງຜູ້ມີສິດອະນຸມັດ (ບໍ່ລວມຜູ້ຂໍເອງ); ref "approve:<kind>:<id>" — app ເປີດໜ້າອະນຸມັດ.
 * ສົ່ງບໍ່ໄດ້ ບໍ່ໃຫ້ການສົ່ງຄຳຂໍລົ້ມ
 */
const notifyApprovers = async (kind, requesterId, requestId, title, body) => {
    try {
        const requester = await (0, tenant_1.acrossBranches)(() => employee_1.default.findByPk(requesterId, { attributes: ["_uuid", "branch_id"] }));
        const ids = (await (0, exports.approverIds)(kind, requester?.branch_id ?? null)).filter((id) => id !== requesterId);
        if (!ids.length)
            return;
        await (0, notificationController_1.notify)(ids.map((employee_id) => ({
            employee_id,
            type: "approval",
            title,
            body: body.slice(0, 500),
            ref: `approve:${kind}:${requestId}`,
            createdbyid: null,
            push: true,
        })));
    }
    catch (error) {
        console.error("notifyApprovers", error);
    }
};
exports.notifyApprovers = notifyApprovers;
/**
 * ຫົວໜ້າທີມທີ່ຕ້ອງອະນຸມັດຄຳຂໍຂອງ [employee] ກ່ອນ HR (ລາພັກ, OT, ແລກກະ): ຫົວໜ້າສາຍງານ (ຍັງເຮັດວຽກຢູ່) — ສະເພາະລູກທີມ.
 * ຜູ້ຂໍມີລູກທີມເອງ (ເປັນຫົວໜ້າທີມ) ຫຼື ບໍ່ມີຫົວໜ້າສາຍງານ = null (HR ເລີຍ)
 */
const teamLeadOf = (employee) => (0, tenant_1.acrossBranches)(() => findTeamLead(employee));
exports.teamLeadOf = teamLeadOf;
const findTeamLead = async (employee) => {
    const bossId = Number(employee.reports_to_id) || 0;
    if (!bossId || bossId === Number(employee._uuid))
        return null;
    const team = await employee_1.default.count({ where: { reports_to_id: employee._uuid, work_status: workCalendar_1.WORKING } });
    if (team > 0)
        return null;
    return employee_1.default.findOne({ where: { _uuid: bossId, work_status: workCalendar_1.WORKING }, attributes: ["_uuid", "first_name", "last_name"] });
};
/** "ຊື່ ນາມສະກຸນ" ຂອງພະນັກງານ */
const fullName = (e) => [e?.first_name, e?.last_name].filter(Boolean).join(" ");
exports.fullName = fullName;
