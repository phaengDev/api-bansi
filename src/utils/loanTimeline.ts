import moment from "moment";
import { allocatePaid, roundTo, withPeriodStart, type StoredInstallment } from "./loanSchedule";

/**
 * ປະຫວັດການຈ່າຍຂອງສັນຍາ ແຍກຕາມງວດ (ໜ້າ "ປະຫວັດການຈ່າຍ" ຂອງສັນຍາສິນເຊື່ອ). ບໍ່ແຕະ DB.
 *
 * ການຊຳລະແຕ່ລະຄັ້ງ (ລຽງຕາມວັນທີ) ຕັດໃສ່ງວດເກົ່າສຸດກ່ອນ — ວິທີດຽວກັບ summarize / ຄ່າປັບ — ຈຶ່ງຮູ້ວ່າ:
 * ງວດໃດຖືກຈ່າຍດ້ວຍໃບຮັບເງິນໃດ ເທົ່າໃດ, ຈ່າຍຄົບມື້ໃດ, ທຽບກັບມື້ຄົບກຳນົດແລ້ວ ກ່ອນ / ຕາມ / ຊ້າ ຈັກມື້.
 */

export type TimelinePayment = { _uuid: number; number: string | null; pay_date: string; principal: number; interest: number; payment_type: number };

export type TimelineStatus =
  /** ຈ່າຍກ່ອນເຂົ້າລະບົບ (ຍອດຍົກມາ) */
  | "settled"
  /** ຈ່າຍຄົບ ກ່ອນ ຫຼື ໃນມື້ຄົບກຳນົດ */
  | "on_time"
  /** ຈ່າຍຄົບ ຫຼັງມື້ຄົບກຳນົດ */
  | "late"
  /** ກາຍກຳນົດ ແລະ ຍັງບໍ່ຄົບ */
  | "overdue"
  /** ຍັງບໍ່ຮອດກຳນົດ ແຕ່ຈ່າຍແລ້ວບາງສ່ວນ */
  | "partial"
  /** ຍັງບໍ່ຮອດກຳນົດ */
  | "upcoming"
  /** ສັນຍາປິດແບບພິເສດ (ຍົກໄປສັນຍາໃໝ່ / ຕັດໜີ້ສູນ) — ງວດນີ້ບໍ່ໄດ້ຈ່າຍຄົບໃນສັນຍານີ້ */
  | "closed";

export type TimelineRow = {
  no: number;
  due_date: string;
  principal: number;
  interest: number;
  amount: number;
  paid_principal: number;
  paid_interest: number;
  /** ມື້ທີ່ຈ່າຍຄົບ (null = ຍັງບໍ່ຄົບ ຫຼື ຍອດຍົກມາ) */
  paid_on: string | null;
  /** + ຊ້າຈັກມື້ (ຈ່າຍຄົບຊ້າ ຫຼື ຍັງຄ້າງຮອດມື້ນີ້), − ຈ່າຍກ່ອນກຳນົດຈັກມື້, 0 = ມື້ຄົບກຳນົດພໍດີ */
  days: number;
  status: TimelineStatus;
  /** ໃບຮັບເງິນທີ່ຕັດໃສ່ງວດນີ້ ແລະ ຍອດ (ຕົ້ນ + ດອກ) ທີ່ຕັດໃສ່ */
  payments: { _uuid: number; number: string | null; pay_date: string; principal: number; interest: number; payment_type: number }[];
};

const daysBetween = (from: string, to: string) => moment(to).diff(moment(from), "days");

export const timelineOf = (startDate: string, stored: StoredInstallment[], payments: TimelinePayment[], today: string, closedSpecially: boolean, decimals: number): TimelineRow[] => {
  const rows = withPeriodStart(startDate, stored);
  const sorted = [...payments].sort((a, b) => a.pay_date.localeCompare(b.pay_date) || a._uuid - b._uuid);
  const shares = new Map<number, TimelineRow["payments"]>();
  const paidOn = new Map<number, string>();
  let before = new Map(allocatePaid(rows, 0, 0).map((r) => [r.no, r]));
  let principal = 0;
  let interest = 0;
  for (const p of sorted) {
    principal += p.principal;
    interest += p.interest;
    const after = allocatePaid(rows, principal, interest);
    for (const r of after) {
      if (r.settled) continue;
      const was = before.get(r.no);
      const sharePrincipal = roundTo(r.paid_principal - (was?.paid_principal ?? 0), decimals);
      const shareInterest = roundTo(r.paid_interest - (was?.paid_interest ?? 0), decimals);
      if (sharePrincipal > 0.004 || shareInterest > 0.004) {
        shares.set(r.no, [...(shares.get(r.no) ?? []), { _uuid: p._uuid, number: p.number, pay_date: p.pay_date, principal: sharePrincipal, interest: shareInterest, payment_type: p.payment_type }]);
      }
      if (!paidOn.has(r.no) && r.due_principal <= 0.004 && r.due_interest <= 0.004 && r.principal + r.interest > 0.004) paidOn.set(r.no, p.pay_date);
    }
    before = new Map(after.map((r) => [r.no, r]));
  }

  return [...before.values()].sort((a, b) => a.no - b.no).map((r) => {
    const amount = roundTo(r.principal + r.interest, decimals);
    const on = paidOn.get(r.no) ?? null;
    const paid = r.paid_principal + r.paid_interest;
    const status: TimelineStatus = r.settled ? "settled"
      : on ? (on <= r.due_date ? "on_time" : "late")
        : amount <= 0.004 ? (r.due_date <= today ? "on_time" : "upcoming")
          : closedSpecially ? "closed"
            : r.due_date < today ? "overdue"
              : paid > 0.004 ? "partial" : "upcoming";
    const days = on ? daysBetween(r.due_date, on) : status === "overdue" ? daysBetween(r.due_date, today) : 0;
    return {
      no: r.no, due_date: r.due_date, principal: r.principal, interest: r.interest, amount,
      paid_principal: r.paid_principal, paid_interest: r.paid_interest,
      paid_on: on, days, status, payments: shares.get(r.no) ?? [],
    };
  });
};
