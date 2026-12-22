import { Op } from "sequelize";
import Overtime from "../../models/overtime";
import { OvertimeRequest } from "../../models/overtimeRequest";
import { loadPayrollSettings } from "./payrollRules";
import { clockOf } from "./workCalendar";

/**
 * ສ່ວນນ້ອຍຂອງຄຳຂໍ OT ທີ່ໃຊ້ຮ່ວມກັນ (ແຍກໄຟລ໌ — attendanceController ເອີ້ນຕອນສະແກນ ໂດຍບໍ່ import ວົນກັບ otRequestController):
 * ຊື່ປະເພດ OT, ຂໍລ່ວງໜ້າ / ແຈ້ງຫຼັງເຮັດ, ປະເພດ OT ຈາກມື້ + ເວລາ, ແລະ ຄຳຖາມ "ແຈ້ງ OT ບໍ່?" ຫຼັງສະແກນອອກໃນມື້ພັກ
 */
export const OT_KIND_NAMES: Record<number, string> = {
  1: "ມື້ເຮັດວຽກ",
  2: "ມື້ເຮັດວຽກ ກາງຄືນ",
  3: "ວັນພັກ",
  4: "ວັນພັກ ກາງຄືນ",
};

/** timing ຂອງຄຳຂໍ: 1 ຂໍລ່ວງໜ້າ (ຍັງບໍ່ຈົບເວລາ OT ຕອນສົ່ງ), 2 ແຈ້ງຫຼັງເຮັດ */
export const OT_TIMING_BEFORE = 1;
export const OT_TIMING_AFTER = 2;

/** ຊ່ວງກາງຄືນຕາມກົດໝາຍແຮງງານ 22:00–05:00 — ນາທີນັບແຕ່ 00:00 ຂອງມື້ OT (ຄືນນີ້ ແລະ ຄືນຖັດໄປ) */
const NIGHTS: [number, number][] = [[0, 300], [1320, 1740], [2760, 3180]];

/** ປະເພດ OT: ມື້ເຮັດວຽກ / ວັນພັກ × ກາງເວັນ / ກາງຄືນ (ເກີນເຄິ່ງໜຶ່ງຂອງເວລາຢູ່ໃນ 22:00–05:00 = ກາງຄືນ) */
export const kindOfSpan = (workday: boolean, from: number, to: number) => {
  const night = NIGHTS.reduce((n, [a, b]) => n + Math.max(0, Math.min(to, b) - Math.max(from, a)), 0);
  const isNight = night * 2 > to - from;
  return workday ? (isNight ? 2 : 1) : (isNight ? 4 : 3);
};

/**
 * ສະແກນອອກໃນມື້ພັກ → app ຖາມ "ແຈ້ງ OT ບໍ່?" ພ້ອມເວລາເຂົ້າ-ອອກ: ສະເພາະບໍລິສັດທີ່ເປີດໃຫ້ຂໍ OT ແລະ ມື້ນັ້ນຍັງບໍ່ມີ OT / ຄຳຂໍ OT.
 * null = ບໍ່ຖາມ
 */
export const offdayOtOffer = async (employeeId: number, date: string, checkIn: Date | null, checkOut: Date | null) => {
  try {
    if (!checkIn || !checkOut) return null;
    const [settings, ot, asked] = await Promise.all([
      loadPayrollSettings(),
      Overtime.count({ where: { employee_id: employeeId, work_date: date } }),
      OvertimeRequest.count({ where: { employee_id: employeeId, work_date: date, status: { [Op.in]: [1, 2] } } }),
    ]);
    if (!settings.ot_request_enabled || ot || asked) return null;
    const start = clockOf(checkIn);
    const end = clockOf(checkOut);
    return start && end && start !== end ? { work_date: date, start_time: start, end_time: end } : null;
  } catch (error) {
    console.error("offdayOtOffer", error);
    return null;
  }
};
