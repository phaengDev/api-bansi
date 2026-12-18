import moment from "moment";
import { Op, Transaction } from "sequelize";
import Resignation, { RESIGN_APPROVED, RESIGN_DONE } from "../../models/resignation";
import { leaveBalances } from "./leaveController";
import { roundMoney } from "./payCurrency";
import type { PayrollSettings } from "./payrollRules";

/**
 * ກົດການລາອອກ — ເຫດຜົນ, ເງິນຊົດເຊີຍ ແລະ ມື້ລາພັກທີ່ຈ່າຍຄືນ (ໃຊ້ທັງຟອມລາອອກ ແລະ ການຄິດເງິນເດືອນ):
 * - ເງິນຊົດເຊີຍ = ເງິນເດືອນພື້ນຖານເດືອນສຸດທ້າຍ × % ຕາມເຫດຜົນ (ຕັ້ງຄ່າຂອງບໍລິສັດ) × ເດືອນທີ່ເຮັດວຽກ (ເຕັມເດືອນ, ວັນເຂົ້າວຽກ → ມື້ສຸດທ້າຍ)
 * - ມື້ລາພັກທີ່ເຫຼືອ = ສິດເຕັມປີ × ເດືອນທີ່ເປັນພະນັກງານໃນປີທີ່ອອກ ÷ 12 − ໃຊ້ແລ້ວ − ລໍຖ້າອະນຸມັດ (ປັດລົງເປັນເຄິ່ງມື້);
 *   ປະເພດລາບໍ່ຈຳກັດ = 0; ບໍລິສັດບໍ່ຈ່າຍຄືນ = 0. ເງິນ = ຄ່າແຮງຕໍ່ມື້ຂອງໃບເງິນເດືອນ × ມື້ (payrollRules.computeLine)
 */

export const RESIGN_KINDS = [1, 2, 3, 4, 5, 6];
export const RESIGN_KIND_NAMES: Record<number, string> = {
  1: "ລາອອກເອງ",
  2: "ໝົດສັນຍາ",
  3: "ເລີກຈ້າງ (ຂາດຄວາມສາມາດ / ສຸຂະພາບ / ຫຼຸດພະນັກງານ)",
  4: "ເລີກຈ້າງ ບໍ່ມີເຫດຜົນພຽງພໍ",
  5: "ໄລ່ອອກ (ຜິດວິໄນ)",
  6: "ອື່ນໆ",
};
/** ຊື່ສັ້ນ (ປ້າຍ / ແຈ້ງເຕືອນ) */
export const RESIGN_KIND_SHORT: Record<number, string> = {
  1: "ລາອອກ", 2: "ໝົດສັນຍາ", 3: "ເລີກຈ້າງ", 4: "ເລີກຈ້າງ", 5: "ໄລ່ອອກ", 6: "ອອກວຽກ",
};

/** ເດືອນທີ່ເຮັດວຽກເຕັມເດືອນ ຈາກວັນເຂົ້າວຽກ ຫາ ມື້ສຸດທ້າຍ (ລວມມື້ສຸດທ້າຍ); ບໍ່ມີວັນເຂົ້າວຽກ = 0 */
export const monthsWorked = (startDate: unknown, lastDay: string) => {
  if (!startDate) return 0;
  const start = moment(String(startDate), "YYYY-MM-DD");
  const after = moment(lastDay, "YYYY-MM-DD").add(1, "day");
  if (!start.isValid() || !after.isAfter(start)) return 0;
  return Math.max(0, Math.floor(after.diff(start, "months", true) + 1e-9));
};

/** ເງິນຊົດເຊີຍຕາມສູດ (ປັດຕາມທົດສະນິຍົມຂອງສະກຸນ) */
export const severanceOf = (base: number, rate: number, months: number, decimals: number) =>
  Math.max(0, roundMoney((Number(base) || 0) * ((Number(rate) || 0) / 100) * (Number(months) || 0), decimals));

/** ເດືອນທີ່ເປັນພະນັກງານໃນປີທີ່ອອກ (ນັບເດືອນທີ່ເລີ່ມ ແລະ ເດືອນທີ່ອອກ) */
const monthsInLeavingYear = (startDate: unknown, lastDay: string) => {
  const year = lastDay.slice(0, 4);
  const start = String(startDate ?? "");
  const from = start.slice(0, 4) === year ? Number(start.slice(5, 7)) : start && start.slice(0, 4) > year ? 13 : 1;
  return Math.max(0, Number(lastDay.slice(5, 7)) - from + 1);
};

/** ປັດລົງເປັນເຄິ່ງມື້ */
const halfDown = (days: number) => Math.max(0, Math.floor(days * 2 + 1e-9) / 2);

/**
 * ມື້ລາພັກທີ່ເຫຼືອ ຕອນອອກ ຂອງຫຼາຍຄົນ — asks = ຄົນ + ມື້ສຸດທ້າຍ + ວັນເຂົ້າວຽກ; typeId = ປະເພດລາທີ່ຈ່າຍຄືນ.
 * ຄືນ Map(employee_id, { days, entitled, used, pending, full }) — full null = ປະເພດບໍ່ຈຳກັດ (ບໍ່ຈ່າຍຄືນ)
 */
export const leaveLeftAtExit = async (asks: { employeeId: number; lastDay: string; startDate: unknown }[], typeId: number | null) => {
  const result = new Map<number, { days: number; entitled: number; used: number; pending: number; full: number | null }>();
  if (!typeId || !asks.length) return result;
  const balances = await leaveBalances(asks.map((a) => ({ employeeId: a.employeeId, year: a.lastDay.slice(0, 4) })));
  for (const ask of asks) {
    const row = (await balances(ask.employeeId, ask.lastDay.slice(0, 4))).find((r) => r._uuid === typeId);
    const full = row?.full_per_year === null || row?.full_per_year === undefined ? null : Number(row.full_per_year);
    if (!row || full === null || !(full > 0)) {
      result.set(ask.employeeId, { days: 0, entitled: 0, used: Number(row?.used) || 0, pending: Number(row?.pending) || 0, full: row ? full : 0 });
      continue;
    }
    const entitled = Math.round(((full * monthsInLeavingYear(ask.startDate, ask.lastDay)) / 12) * 10) / 10;
    const used = Number(row.used) || 0;
    const pending = Number(row.pending) || 0;
    result.set(ask.employeeId, { days: halfDown(entitled - used - pending), entitled, used, pending, full });
  }
  return result;
};

/** ການລາອອກທີ່ເຂົ້າເງິນເດືອນຂອງຮອບ: ອະນຸມັດແລ້ວ / ອອກແລ້ວ ແລະ ມື້ສຸດທ້າຍຢູ່ໃນຮອບ */
export type Leaving = {
  resignation_id: number;
  last_day: string;
  /** ສະກຸນຂອງເງິນຊົດເຊີຍ (null = ກີບ) */
  currency_id: number | null;
  severance: number;
  leave_days: number;
};

/**
 * ຄົນທີ່ອອກໃນຮອບ start–end → Map(employee_id, Leaving). ມື້ລາຈ່າຍຄືນ: HR ແກ້ເອງ = ຕາມນັ້ນ, ບໍ່ດັ່ງນັ້ນ ຄິດຕອນນີ້ (ລາພັກລ່າສຸດ)
 * ເມື່ອບໍລິສັດເລືອກຈ່າຍຄືນ (ບໍ່ເລືອກ = 0)
 */
export const leavingByEmployee = async (ids: number[], start: string, end: string, settings: PayrollSettings, t?: Transaction) => {
  const result = new Map<number, Leaving>();
  if (!ids.length) return result;
  const rows = await Resignation.findAll({
    where: { employee_id: { [Op.in]: ids }, status: { [Op.in]: [RESIGN_APPROVED, RESIGN_DONE] }, last_day: { [Op.between]: [start, end] } },
    include: [{ association: "employee", attributes: ["start_date"] }],
    order: [["last_day", "DESC"], ["_uuid", "DESC"]],
    transaction: t,
  });
  const latest = new Map<number, Resignation>();
  for (const row of rows) if (!latest.has(Number(row.employee_id))) latest.set(Number(row.employee_id), row);
  const typeId = settings.leave_payout ? settings.leave_payout_type_id : null;
  const auto = [...latest.values()].filter((r) => Number(r.leave_manual) !== 1);
  const left = await leaveLeftAtExit(
    auto.map((r) => ({ employeeId: Number(r.employee_id), lastDay: String(r.last_day), startDate: (r as any).employee?.start_date })), typeId,
  );
  for (const [id, row] of latest) {
    const manual = Number(row.leave_manual) === 1;
    result.set(id, {
      resignation_id: row._uuid,
      last_day: String(row.last_day),
      currency_id: Number(row.currency_id) || null,
      severance: Number(row.severance_amount) || 0,
      // HR ແກ້ມື້ເອງ = ຈ່າຍຕາມນັ້ນ (ເຖິງບໍລິສັດບໍ່ໄດ້ເລືອກຈ່າຍຄືນທົ່ວໄປ)
      leave_days: manual ? Math.max(0, Number(row.leave_days) || 0) : left.get(id)?.days ?? 0,
    });
  }
  return result;
};
