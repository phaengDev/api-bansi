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
Object.defineProperty(exports, "__esModule", { value: true });
exports.valueAt = exports.loadTimeline = exports.fieldsOf = exports.COUNTED_STATUSES = exports.MOVEMENT_COLUMNS = exports.MOVEMENT_FIELDS = void 0;
const sequelize_1 = require("sequelize");
const employeeMovement_1 = __importStar(require("../../models/employeeMovement"));
/**
 * ປະຫວັດການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວ → ຄ່າຂອງພະນັກງານໃນວັນໃດໜຶ່ງ (ເງິນເດືອນ, ຕຳແໜ່ງ, ສາຂາ …).
 * ໃຊ້ຮ່ວມກັນ: ເງິນເດືອນ (ແບ່ງຕາມມື້), ເງິນອຸດໜູນຕາມຕຳແໜ່ງ, ເວລາເຮັດວຽກຂອງສາຂາ (workSchedule), ສະກຸນເງິນເດືອນ (ໃບເງິນເດືອນຂອງສະກຸນໃດ).
 * ກົດ: ຄ່າຂອງວັນ d = to_* ຂອງການເຄື່ອນໄຫວລ່າສຸດທີ່ມີຜົນ ≤ d; ກ່ອນການເຄື່ອນໄຫວທຳອິດ = from_* ຂອງມັນ;
 * ບໍ່ມີການເຄື່ອນໄຫວເລີຍ = ຄ່າປັດຈຸບັນໃນຂໍ້ມູນພະນັກງານ
 */
exports.MOVEMENT_FIELDS = ["department", "position", "branch", "salary", "employee_type", "contract_end", "currency"];
/** ຖັນຂອງແຕ່ລະຊ່ອງ: [ຄ່າເດີມ, ຄ່າໃໝ່, ຖັນໃນ tbl_employee] */
exports.MOVEMENT_COLUMNS = {
    department: ["from_department_id", "to_department_id", "department_id"],
    position: ["from_position_id", "to_position_id", "position_id"],
    branch: ["from_branch_id", "to_branch_id", "branch_id"],
    salary: ["from_salary", "to_salary", "basic_salary"],
    employee_type: ["from_employee_type_id", "to_employee_type_id", "employee_type_id"],
    contract_end: ["from_contract_end", "to_contract_end", "contract_end"],
    /** ສະກຸນເງິນເດືອນ (null = ຕາມບໍລິສັດ) */
    currency: ["from_currency_id", "to_currency_id", "currency_id"],
};
/** ສະຖານະທີ່ນັບເປັນປະຫວັດແທ້ (ອະນຸມັດແລ້ວ — ລໍວັນມີຜົນ ຫຼື ມີຜົນແລ້ວ) */
exports.COUNTED_STATUSES = [employeeMovement_1.MOVEMENT_APPROVED, employeeMovement_1.MOVEMENT_APPLIED];
const fieldsOf = (m) => String(m.fields ?? "").split(",").filter((f) => exports.MOVEMENT_FIELDS.includes(f));
exports.fieldsOf = fieldsOf;
/**
 * ການເຄື່ອນໄຫວທີ່ອະນຸມັດແລ້ວຂອງພະນັກງານ (ລຽງຕາມວັນມີຜົນ) — field = ສະເພາະທີ່ປ່ຽນຊ່ອງນັ້ນ; employeeIds null = ທຸກຄົນ
 */
const loadTimeline = async (employeeIds, field, t) => {
    const result = new Map();
    if (employeeIds && !employeeIds.length)
        return result;
    const rows = await employeeMovement_1.default.findAll({
        where: {
            status: { [sequelize_1.Op.in]: exports.COUNTED_STATUSES },
            ...(employeeIds ? { employee_id: { [sequelize_1.Op.in]: employeeIds } } : {}),
            ...(field ? { fields: { [sequelize_1.Op.like]: `%${field}%` } } : {}),
        },
        order: [["effective_date", "ASC"], ["_uuid", "ASC"]],
        transaction: t,
    });
    for (const row of rows) {
        const id = Number(row.employee_id);
        if (!result.has(id))
            result.set(id, []);
        result.get(id).push(row);
    }
    return result;
};
exports.loadTimeline = loadTimeline;
/** ຄ່າຂອງຊ່ອງໃນວັນທີ date (ເບິ່ງກົດຢູ່ຫົວໄຟລ໌) */
const valueAt = (emp, moves, field, date) => {
    const [from, to, column] = exports.MOVEMENT_COLUMNS[field];
    const list = (moves ?? []).filter((m) => (0, exports.fieldsOf)(m).includes(field));
    if (!list.length)
        return emp[column] ?? null;
    let last = null;
    for (const m of list)
        if (String(m.effective_date) <= date)
            last = m;
    return last ? last[to] ?? null : list[0][from] ?? null;
};
exports.valueAt = valueAt;
