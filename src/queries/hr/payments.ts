import { Op, fn, literal } from "sequelize";
import Banks from "../../models/bankModel";
import Employee from "../../models/employee";
import Payroll, { PAYROLL_PAID } from "../../models/payroll";
import SalaryAdvance from "../../models/salaryAdvance";
import SalaryAdvanceRepayment from "../../models/salaryAdvanceRepayment";
import TreasuryAccount from "../../models/treasuryAcount";
import { profileUrl } from "../../controllers/hr/hrHelpers";
import { ADVANCE_ACTIVE } from "../../controllers/hr/payrollRules";
import { userNames } from "../users";
import { currencyFx, fxJson, payrollFxOf } from "../../controllers/hr/payCurrency";

/**
 * ປະຫວັດການຈ່າຍ / ຮັບຄືນ ຂອງເງິນເດືອນ ແລະ ເງິນເບີກ — ດຶງສະເພາະຖັນທີ່ສະແດງ, ຂອງປີດຽວ, ຊື່ຜູ້ໃຊ້ໃນ query ດຽວ.
 * ໃຊ້ຮ່ວມ: ໜ້າຂອງບັນຊີ (ບັນທຶກບັນຊີປະຈຳວັນ) ແລະ ໜ້າເງິນເບີກຂອງ HR
 */

const n = (value: unknown) => Number(value) || 0;
const inYear = (year: number) => ({ [Op.between]: [`${year}-01-01`, `${year}-12-31`] });

const employeeBrief = { model: Employee, as: "employee", attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "branch_id"] };
const person = (e: any) => (e ? { _uuid: e._uuid, emp_code: e.emp_code, first_name: e.first_name, last_name: e.last_name, profile_url: profileUrl(e.profile), branch_id: e.branch_id ?? null } : null);
/** ບັນຊີເງິນຄັງທີ່ເງິນອອກ / ເຂົ້າ — ທະນາຄານ · ຊື່ · ເລກ */
const accountBrief = {
  model: TreasuryAccount, as: "account", attributes: ["_uuid", "acountName", "acount_number"],
  include: [{ model: Banks, as: "banks", attributes: ["_uuid", "abbr"] }],
};

const PAYROLL_TOTALS = [
  "total_gross", "total_sso_employee", "total_sso_employer", "total_tax", "total_other_deduction", "total_advance_deduction", "total_net",
  // ໃບສະກຸນຕ່າງປະເທດ: ປກສ / ອາກອນ ເປັນກີບ (ນຳສົ່ງລັດ)
  "total_sso_employee_lak", "total_sso_employer_lak", "total_tax_lak",
];

/** ໃບເງິນເດືອນທີ່ຈ່າຍແລ້ວ (ຕາມວັນທີຈ່າຍ) — ຍອດລວມ, ບໍ່ມີລາຍຄົນ */
export const paidPayrolls = async (year: number) => {
  const rows = await Payroll.findAll({
    where: { status: PAYROLL_PAID, pay_date: inYear(year) },
    attributes: ["_uuid", "period", "start_date", "end_date", "status", "employees", "number", "pay_date", "account_id", "paidbyid", "paidAt", "currency_id", "fx_rate", ...PAYROLL_TOTALS],
    include: [accountBrief],
    order: [["pay_date", "DESC"], ["_uuid", "DESC"]],
  });
  const nameOf = await userNames(rows.map((r) => r.paidbyid));
  return Promise.all(rows.map(async (row) => {
    const r: any = row.get({ plain: true });
    return {
      ...r, ...Object.fromEntries(PAYROLL_TOTALS.map((f) => [f, n(r[f])])), employees: n(r.employees), paid_by: nameOf(r.paidbyid),
      currency: fxJson(await payrollFxOf(r)),
    };
  }));
};

/** ເງິນເບີກທີ່ຈ່າຍແລ້ວ (ຕາມວັນທີຈ່າຍ) + ຍອດທີ່ຄືນແລ້ວ / ຄ້າງ */
export const paidAdvances = async (year: number) => {
  const rows = await SalaryAdvance.findAll({
    where: { pay_date: inYear(year) },
    attributes: ["_uuid", "number", "employee_id", "amount", "repaid", "installments", "monthly_deduction", "start_period", "reason", "status", "pay_date", "account_id", "paidbyid", "paidAt", "currency_id"],
    include: [employeeBrief, accountBrief],
    order: [["pay_date", "DESC"], ["_uuid", "DESC"]],
  });
  const nameOf = await userNames(rows.map((r) => r.paidbyid));
  return Promise.all(rows.map(async (row) => {
    const r: any = row.get({ plain: true });
    return {
      ...r, amount: n(r.amount), repaid: n(r.repaid), monthly_deduction: n(r.monthly_deduction),
      balance: Math.max(0, n(r.amount) - n(r.repaid)), employee: person(r.employee), paid_by: nameOf(r.paidbyid),
      currency: fxJson(await currencyFx(r.currency_id)),
    };
  }));
};

/**
 * ເງິນເບີກທີ່ຍັງຄ້າງຄືນທັງໝົດ (ທຸກປີ) ແຍກຕາມສະກຸນ (ເງິນເດືອນລາຍຄົນ — ກີບ / ບາດ / ໂດລາ) — ກົງກັບບັນຊີ ເງິນລ່ວງໜ້າພະນັກງານ.
 * scope = ເງື່ອນໄຂເພີ່ມ (ເຊັ່ນ ພະນັກງານ / ປີ ຂອງໜ້າເງິນເບີກ HR)
 */
export const outstandingAdvances = async (scope: Record<string | symbol, unknown> = {}) => {
  const rows = (await SalaryAdvance.findAll({
    where: { ...scope, status: ADVANCE_ACTIVE },
    attributes: ["currency_id", [fn("SUM", literal("amount - repaid")), "balance"]],
    group: ["currency_id"],
    raw: true,
  })) as any[];
  const list = await Promise.all(rows.map(async (r) => ({ currency: fxJson(await currencyFx(r.currency_id)), amount: n(r.balance) })));
  return list.filter((x) => x.amount > 0).sort((a, b) => Number(a.currency.currency_id ?? 0) - Number(b.currency.currency_id ?? 0));
};

/** ການສົ່ງຄືນເງິນເບີກ (ຫັກຈາກເງິນເດືອນ / ເງິນສົດ-ໂອນ, ລວມທີ່ລໍຖ້າບັນຊີຢືນຢັນ) — ຕາມວັນທີສົ່ງຄືນ, ໃໝ່ສຸດກ່ອນ */
export const advanceRepayments = async (year: number) => {
  const rows = await SalaryAdvanceRepayment.findAll({
    where: { repay_date: inYear(year) },
    attributes: ["_uuid", "advance_id", "kind", "amount", "repay_date", "period", "note", "status", "createdbyid", "createdAt", "confirmedbyid", "confirmedAt", "account_id"],
    include: [
      { model: SalaryAdvance, as: "advance", attributes: ["_uuid", "number", "currency_id"], include: [employeeBrief] },
      accountBrief,
    ],
    order: [["repay_date", "DESC"], ["_uuid", "DESC"]],
  });
  const nameOf = await userNames(rows.map((r) => [r.createdbyid, r.confirmedbyid]).flat());
  return Promise.all(rows.map(async (row) => {
    const { advance, ...r }: any = row.get({ plain: true });
    return {
      ...r, amount: n(r.amount), number: advance?.number ?? null, employee: person(advance?.employee),
      recorded_by: nameOf(r.createdbyid), confirmed_by: nameOf(r.confirmedbyid), currency: fxJson(await currencyFx(advance?.currency_id)),
    };
  }));
};
