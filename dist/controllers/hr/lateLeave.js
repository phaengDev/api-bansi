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
exports.lateLeaveUsage = exports.lateKey = void 0;
const sequelize_1 = require("sequelize");
const payroll_1 = __importStar(require("../../models/payroll"));
const payrollLine_1 = __importDefault(require("../../models/payrollLine"));
const lateKey = (employeeId, typeId, year) => `${employeeId}:${typeId}:${year}`;
exports.lateKey = lateKey;
/** ມື້ທີ່ຕັດແທນມາຊ້າຂອງຄົນເຫຼົ່ານີ້ໃນປີເຫຼົ່ານີ້ → Map(lateKey, ໃຊ້ / ລໍຖ້າ) — exceptPayrollId = ໃບທີ່ກຳລັງຄິດ (ບໍ່ນັບຕົວເອງ) */
const lateLeaveUsage = async (employeeIds, years, exceptPayrollId) => {
    const result = new Map();
    const ids = [...new Set(employeeIds.map(Number).filter(Boolean))];
    const wanted = [...new Set(years)];
    if (!ids.length || !wanted.length)
        return result;
    const rows = await payrollLine_1.default.findAll({
        where: { employee_id: { [sequelize_1.Op.in]: ids }, late_leave_days: { [sequelize_1.Op.gt]: 0 }, late_leave_type_id: { [sequelize_1.Op.ne]: null } },
        attributes: ["employee_id", "late_leave_days", "late_leave_type_id"],
        include: [{
                model: payroll_1.default, as: "payroll", required: true, attributes: ["_uuid", "period", "status"],
                where: {
                    [sequelize_1.Op.or]: wanted.map((year) => ({ period: { [sequelize_1.Op.like]: `${year}-%` } })),
                    ...(exceptPayrollId ? { _uuid: { [sequelize_1.Op.ne]: exceptPayrollId } } : {}),
                },
            }],
    });
    for (const row of rows) {
        const key = (0, exports.lateKey)(Number(row.employee_id), Number(row.late_leave_type_id), String(row.payroll.period).slice(0, 4));
        const usage = result.get(key) ?? { used: 0, pending: 0 };
        const days = Number(row.late_leave_days) || 0;
        if (Number(row.payroll.status) === payroll_1.PAYROLL_DRAFT)
            usage.pending += days;
        else
            usage.used += days;
        result.set(key, usage);
    }
    return result;
};
exports.lateLeaveUsage = lateLeaveUsage;
