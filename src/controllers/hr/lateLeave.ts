import { Op } from "sequelize";
import Payroll, { PAYROLL_DRAFT } from "../../models/payroll";
import PayrollLine from "../../models/payrollLine";

/**
 * ມື້ລາພັກທີ່ຖືກຕັດແທນມາຊ້າ (ຕັ້ງຄ່າເງິນເດືອນ late_method = 2) — ຢູ່ໃນແຖວເງິນເດືອນ (late_leave_days, late_leave_type_id)
 * ແລະ ນັບໃນສິດວັນລາຂອງປີຂອງເດືອນເງິນເດືອນ (period "YYYY-MM"): ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ = ໃຊ້ແລ້ວ, ໃບຮ່າງ = ລໍຖ້າ
 * (ຍອດຍັງປ່ຽນຕາມການເຂົ້າວຽກ). ລຶບໃບຮ່າງ / ຍົກເລີກ = ມື້ກັບຄືນເອງ
 */

export type LateUsage = { used: number; pending: number };

export const lateKey = (employeeId: number, typeId: number, year: string) => `${employeeId}:${typeId}:${year}`;

/** ມື້ທີ່ຕັດແທນມາຊ້າຂອງຄົນເຫຼົ່ານີ້ໃນປີເຫຼົ່ານີ້ → Map(lateKey, ໃຊ້ / ລໍຖ້າ) — exceptPayrollId = ໃບທີ່ກຳລັງຄິດ (ບໍ່ນັບຕົວເອງ) */
export const lateLeaveUsage = async (employeeIds: number[], years: string[], exceptPayrollId?: number | null) => {
  const result = new Map<string, LateUsage>();
  const ids = [...new Set(employeeIds.map(Number).filter(Boolean))];
  const wanted = [...new Set(years)];
  if (!ids.length || !wanted.length) return result;
  const rows: any[] = await PayrollLine.findAll({
    where: { employee_id: { [Op.in]: ids }, late_leave_days: { [Op.gt]: 0 }, late_leave_type_id: { [Op.ne]: null } },
    attributes: ["employee_id", "late_leave_days", "late_leave_type_id"],
    include: [{
      model: Payroll, as: "payroll", required: true, attributes: ["_uuid", "period", "status"],
      where: {
        [Op.or]: wanted.map((year) => ({ period: { [Op.like]: `${year}-%` } })),
        ...(exceptPayrollId ? { _uuid: { [Op.ne]: exceptPayrollId } } : {}),
      },
    }],
  });
  for (const row of rows) {
    const key = lateKey(Number(row.employee_id), Number(row.late_leave_type_id), String(row.payroll.period).slice(0, 4));
    const usage = result.get(key) ?? { used: 0, pending: 0 };
    const days = Number(row.late_leave_days) || 0;
    if (Number(row.payroll.status) === PAYROLL_DRAFT) usage.pending += days;
    else usage.used += days;
    result.set(key, usage);
  }
  return result;
};
