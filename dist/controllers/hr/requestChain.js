"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.chainState = exports.lockedFor = exports.chainQueries = exports.whoFor = exports.textOf = exports.dayText = exports.reviewerNames = exports.approvalPerson = exports.chainPerson = exports.chainLeadInclude = exports.chainPersonInclude = exports.stageText = exports.notWaitingLead = exports.stageOf = exports.PARTNER_DECLINED = exports.PARTNER_ACCEPTED = exports.PARTNER_WAITING = exports.LEAD_REJECTED = exports.LEAD_APPROVED = exports.LEAD_WAITING = exports.REQ_STATUSES = exports.REQ_CANCELLED = exports.REQ_REJECTED = exports.REQ_APPROVED = exports.REQ_PENDING = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const userModel_1 = __importDefault(require("../../models/userModel"));
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const approvers_1 = require("./approvers");
const hrHelpers_1 = require("./hrHelpers");
const branchScope_1 = require("../../utils/branchScope");
/**
 * ຂັ້ນຕອນຂອງຄຳຂໍ OT ແລະ ຄຳຂໍແລກກະ (ໃຊ້ຮ່ວມກັນ): [ເພື່ອນຕອບຮັບ — ແລກກະ] → ຫົວໜ້າທີມ (ຄືລາພັກ) → ຜູ້ມີສິດ approve_overtime (app) / HR (ເວັບ).
 * status: 1 ລໍຖ້າ, 2 ອະນຸມັດ, 3 ບໍ່ອະນຸມັດ, 4 ຍົກເລີກ. lead_status: 1 ລໍຫົວໜ້າ, 2 ຫົວໜ້າອະນຸມັດ, 3 ຫົວໜ້າບໍ່ອະນຸມັດ, null = HR ເລີຍ.
 * partner_status (ແລກກະ): 1 ລໍເພື່ອນ, 2 ເພື່ອນຮັບ, 3 ເພື່ອນບໍ່ຮັບ
 */
exports.REQ_PENDING = 1;
exports.REQ_APPROVED = 2;
exports.REQ_REJECTED = 3;
exports.REQ_CANCELLED = 4;
exports.REQ_STATUSES = [exports.REQ_PENDING, exports.REQ_APPROVED, exports.REQ_REJECTED, exports.REQ_CANCELLED];
exports.LEAD_WAITING = 1;
exports.LEAD_APPROVED = 2;
exports.LEAD_REJECTED = 3;
exports.PARTNER_WAITING = 1;
exports.PARTNER_ACCEPTED = 2;
exports.PARTNER_DECLINED = 3;
const stageOf = (row) => {
    if (Number(row.status) !== exports.REQ_PENDING)
        return "done";
    if (row.partner_status !== undefined && row.partner_status !== null && Number(row.partner_status) === exports.PARTNER_WAITING)
        return "partner";
    if (Number(row.lead_status) === exports.LEAD_WAITING)
        return "lead";
    return "hr";
};
exports.stageOf = stageOf;
/** ຂັ້ນທີ່ HR ຕັດສິນໄດ້ = ບໍ່ລໍຫົວໜ້າທີມ */
exports.notWaitingLead = { [sequelize_1.Op.or]: [{ lead_status: null }, { lead_status: { [sequelize_1.Op.ne]: exports.LEAD_WAITING } }] };
const leadName = (row) => (row.lead ? (0, approvers_1.fullName)(row.lead) : "");
/** ຂໍ້ຄວາມສະຖານະສັ້ນ (ຜູ້ຂໍ / ໜ້າ HR) — ຄຳຂໍທີ່ຕັດສິນແລ້ວ ໃຊ້ຊື່ສະຖານະ */
const stageText = (row, partnerName) => {
    const stage = (0, exports.stageOf)(row);
    if (stage === "partner")
        return `ລໍ${partnerName ? ` ${partnerName}` : "ເພື່ອນ"} ຕອບຮັບ`;
    if (stage === "lead")
        return `ລໍຫົວໜ້າທີມ${leadName(row) ? ` (${leadName(row)})` : ""} ອະນຸມັດ`;
    if (stage === "hr")
        return Number(row.lead_status) === exports.LEAD_APPROVED ? "ຫົວໜ້າທີມອະນຸມັດແລ້ວ — ລໍ HR ອະນຸມັດ" : "ລໍ HR ອະນຸມັດ";
    const status = Number(row.status);
    if (status === exports.REQ_APPROVED)
        return "ອະນຸມັດແລ້ວ";
    if (status === exports.REQ_CANCELLED)
        return "ຍົກເລີກແລ້ວ";
    if (row.partner_status !== undefined && Number(row.partner_status) === exports.PARTNER_DECLINED)
        return `${partnerName ?? "ເພື່ອນ"} ບໍ່ຮັບ`;
    if (Number(row.lead_status) === exports.LEAD_REJECTED)
        return "ຫົວໜ້າທີມບໍ່ອະນຸມັດ";
    return "ບໍ່ອະນຸມັດ";
};
exports.stageText = stageText;
/** ພະນັກງານທີ່ຕິດມາກັບຄຳຂໍ (ຊື່, ພະແນກ, ຕຳແໜ່ງ, ຮູບ) */
const chainPersonInclude = (as) => ({
    model: employee_1.default,
    as,
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id"],
    include: [
        { model: department_1.default, as: "department", attributes: ["_uuid", "depart_name"] },
        { model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] },
    ],
});
exports.chainPersonInclude = chainPersonInclude;
exports.chainLeadInclude = { model: employee_1.default, as: "lead", attributes: ["_uuid", "first_name", "last_name"] };
/** ພະນັກງານ → ຮູບແບບດຽວກັບໜ້າ HR ອື່ນ (EmployeeRef + ພະແນກ + ຕຳແໜ່ງ) */
const chainPerson = (e) => (e ? {
    _uuid: e._uuid,
    emp_code: e.emp_code,
    first_name: e.first_name,
    last_name: e.last_name,
    profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
    department: e.department ? { _uuid: e.department._uuid, depart_name: e.department.depart_name } : null,
    position: e.position ? { _uuid: e.position._uuid, position_name: e.position.position_name } : null,
    branch_id: e.branch_id ?? null,
} : null);
exports.chainPerson = chainPerson;
/** ຜູ້ຂໍໃນລາຍການອະນຸມັດຂອງ app (ທຸກປະເພດຄຳຂໍ); branchOf = branchView.branchNamer */
const approvalPerson = (e, branchOf) => ({
    _uuid: e._uuid,
    emp_code: e.emp_code,
    name: (0, approvers_1.fullName)(e),
    profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
    department: e.department?.depart_name ?? null,
    position: e.position?.position_name ?? null,
    branch: branchOf(e.branch_id)?.name ?? null,
});
exports.approvalPerson = approvalPerson;
/** ຊື່ຜູ້ອະນຸມັດ (ຊື່ພະນັກງານທີ່ຜູກ ຫຼື ຊື່ບັນຊີ) */
const reviewerNames = async (ids) => {
    const unique = [...new Set(ids.map(Number).filter((id) => id > 0))];
    if (!unique.length)
        return new Map();
    const users = await userModel_1.default.findAll({
        where: { user_uuid: { [sequelize_1.Op.in]: unique } },
        attributes: ["user_uuid", "user_name"],
        include: [{ model: employee_1.default, as: "employee", attributes: ["first_name", "last_name"] }],
    });
    return new Map(users.map((u) => [Number(u.user_uuid), (0, approvers_1.fullName)(u.employee) || u.user_name]));
};
exports.reviewerNames = reviewerNames;
const dayText = (date) => (0, moment_1.default)(String(date), "YYYY-MM-DD").format("DD/MM/YYYY");
exports.dayText = dayText;
const textOf = (value, max) => String(value ?? "").trim().slice(0, max) || null;
exports.textOf = textOf;
/** ສິດຂັ້ນສຸດທ້າຍຂອງຄົນນີ້ ສຳລັບຄຳຂໍນີ້ — ຜູ້ຂໍຢູ່ນອກສາຂາທີ່ຄຸມ = ບໍ່ມີ (ເຫຼືອແຕ່ຂັ້ນຫົວໜ້າທີມ) */
const whoFor = (who, row) => (who.hr && !(0, branchScope_1.inBranches)(who.branches, row.employee?.branch_id) ? { ...who, hr: false } : who);
exports.whoFor = whoFor;
const HISTORY_DAYS = 30;
const HISTORY_LIMIT = 30;
/**
 * ລາຍການອະນຸມັດຂອງ app (ຂັ້ນຫົວໜ້າທີມ + ຂັ້ນສຸດທ້າຍ ໃນລາຍການດຽວ): ລໍຂ້ອຍເປັນຫົວໜ້າທີມ ຫຼື (ມີສິດ) ທຸກຄຳຂໍທີ່ບໍ່ແມ່ນຂອງຂ້ອຍ —
 * ທີ່ລໍເພື່ອນ / ລໍຫົວໜ້າທີມຄົນອື່ນ = locked. ແລກກະ: ເພື່ອນທີ່ເປັນຜູ້ອະນຸມັດ ບໍ່ເຫັນຄຳຂໍຂອງຕົນ (ຕອບຢູ່ໜ້າແລກກະ)
 */
const chainQueries = (who, withPartner) => {
    const notMine = { employee_id: { [sequelize_1.Op.ne]: who.me }, ...(withPartner ? { partner_id: { [sequelize_1.Op.ne]: who.me } } : {}) };
    /** ຂັ້ນສຸດທ້າຍ: ຄຳຂໍຂອງຄົນອື່ນ ໃນສາຂາທີ່ຄຸມ (employee_id ມີສອງເງື່ອນໄຂ → [Op.and]) */
    const forHr = { [sequelize_1.Op.and]: [notMine, (0, branchScope_1.ofBranches)(who.branches)] };
    const ready = withPartner ? { partner_status: exports.PARTNER_ACCEPTED } : {};
    const leadWaiting = { lead_id: who.me, status: exports.REQ_PENDING, lead_status: exports.LEAD_WAITING, ...ready };
    const since = (0, moment_1.default)().subtract(HISTORY_DAYS, "days").toDate();
    return {
        /** ຈຳນວນທີ່ຂ້ອຍຕັດສິນໄດ້ດຽວນີ້ */
        countWheres: [leadWaiting, ...(who.hr ? [{ ...forHr, status: exports.REQ_PENDING, ...ready, ...exports.notWaitingLead }] : [])],
        pendingWhere: who.hr ? { [sequelize_1.Op.or]: [leadWaiting, { ...forHr, status: exports.REQ_PENDING }] } : leadWaiting,
        recentWhere: {
            updatedAt: { [sequelize_1.Op.gte]: since },
            [sequelize_1.Op.or]: [
                { lead_id: who.me, lead_status: { [sequelize_1.Op.in]: [exports.LEAD_APPROVED, exports.LEAD_REJECTED] } },
                ...(who.hr ? [{ ...forHr, status: { [sequelize_1.Op.ne]: exports.REQ_PENDING } }] : []),
            ],
        },
        limit: HISTORY_LIMIT,
    };
};
exports.chainQueries = chainQueries;
/** ຄຳຂໍນີ້ຂ້ອຍຕັດສິນໄດ້ບໍ່ (app) — ຂໍ້ຄວາມ = ເປັນຫຍັງບໍ່ໄດ້ (app ສະແດງແຕ່ບໍ່ມີປຸ່ມ) */
const lockedFor = (row, who, partnerName) => {
    const stage = (0, exports.stageOf)(row);
    if (stage === "done")
        return null;
    if (stage === "partner")
        return `ລໍ${partnerName ? ` ${partnerName}` : "ເພື່ອນ"} ຕອບຮັບກ່ອນ`;
    if (stage === "lead")
        return Number(row.lead_id) === who.me ? null : `ລໍຫົວໜ້າທີມ${leadName(row) ? ` (${leadName(row)})` : ""} ອະນຸມັດກ່ອນ`;
    return who.hr ? null : "ລໍ HR ອະນຸມັດ";
};
exports.lockedFor = lockedFor;
/** ສະຖານະສຳລັບ app: ຂັ້ນຫົວໜ້າທີມທີ່ຂ້ອຍຕັດສິນແລ້ວ ແຕ່ຍັງລໍ HR = approved (ສ່ວນຂອງຂ້ອຍແລ້ວ) */
const chainState = (row, who) => {
    const status = Number(row.status);
    if (status === exports.REQ_PENDING) {
        if (Number(row.lead_id) === who.me && Number(row.lead_status) === exports.LEAD_APPROVED && !who.hr)
            return "approved";
        return "pending";
    }
    if (Number(row.lead_id) === who.me && Number(row.lead_status) === exports.LEAD_REJECTED)
        return "rejected";
    return status === exports.REQ_APPROVED ? "approved" : status === exports.REQ_REJECTED ? "rejected" : "cancelled";
};
exports.chainState = chainState;
