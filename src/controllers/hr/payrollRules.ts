import { Op, Transaction } from "sequelize";
import PayrollSetting from "../../models/payrollSetting";
import Overtime from "../../models/overtime";
import SalaryAdvance from "../../models/salaryAdvance";
import { companyHasAccounting } from "../../middleware/accountingAccess";
import { isSimpleMode } from "../bansi/accountSettingController";
import { payrollSettingRow, type PayrollSettingRow } from "../../queries/settings";
import { ATT_NO_DEDUCT, ATT_NO_SCAN } from "./workCalendar";
import { BASE_FX, currencyFx, isBaseFx, payFxResolver, roundMoney, type PayFx } from "./payCurrency";

/**
 * ຕັ້ງຄ່າ ແລະ ສູດຄິດເງິນເດືອນ — ຄ່າເລີ່ມຕົ້ນຕາມກົດໝາຍລາວ (ກວດຄືນເມື່ອກົດໝາຍປ່ຽນ, ແກ້ໄດ້ຢູ່ໜ້າຕັ້ງຄ່າເງິນເດືອນ):
 * - ປະກັນສັງຄົມ: ພະນັກງານ 5.5%, ບໍລິສັດ 6% ຂອງເງິນເດືອນ ສູງສຸດ 4,500,000 ກີບ
 * - ອາກອນລາຍໄດ້ (ກົດໝາຍອາກອນລາຍໄດ້ 2025, ໃຊ້ແຕ່ 1/7/2026) ຕໍ່ເດືອນ: ≤ 2.5 ລ້ານ 0%, ≤ 5 ລ້ານ 5%, ≤ 15 ລ້ານ 10%,
 *   ≤ 25 ລ້ານ 15%, ≤ 65 ລ້ານ 20%, ເກີນ 25% — ຄິດຈາກເງິນເດືອນລວມ − ປກສ ສ່ວນພະນັກງານ
 * - ຄ່າລ່ວງເວລາບໍ່ເສຍອາກອນ ຖ້າເງິນເດືອນພື້ນຖານບໍ່ເກີນ 3,000,000 ກີບ
 * - ຄ່າລ່ວງເວລາ (ກົດໝາຍແຮງງານ) % ຂອງຄ່າແຮງຕໍ່ຊົ່ວໂມງ: ມື້ເຮັດວຽກ 150%, ກາງຄືນ (22:00–05:00) 200%,
 *   ວັນພັກ 250%, ວັນພັກກາງຄືນ 300%; ຄ່າແຮງຕໍ່ຊົ່ວໂມງ = ເງິນເດືອນພື້ນຖານ ÷ ມື້ເຮັດວຽກຂອງເດືອນ ÷ ຊົ່ວໂມງຕໍ່ມື້ (8)
 * - ເງິນເຫຼົ່ານີ້ (ເພດານ ປກສ, ຂັ້ນອາກອນ, ເງິນເດືອນທີ່ OT ບໍ່ເສຍອາກອນ) ເປັນກີບສະເໝີ — ເງິນເດືອນສະກຸນອື່ນແປງເປັນກີບກ່ອນ (payCurrency)
 */

/** ຫັກມາຊ້າແບບໃດ (tbl_payroll_setting.late_method) */
export const LATE_MONEY = 1;
export const LATE_LEAVE = 2;
export const LATE_METHODS = [LATE_MONEY, LATE_LEAVE];

export type TaxBracket = { upto: number | null; rate: number };

export const DEFAULT_TAX_BRACKETS: TaxBracket[] = [
  { upto: 2500000, rate: 0 },
  { upto: 5000000, rate: 5 },
  { upto: 15000000, rate: 10 },
  { upto: 25000000, rate: 15 },
  { upto: 65000000, rate: 20 },
  { upto: null, rate: 25 },
];

export type PayrollSettings = {
  /** ນະໂຍບາຍບໍລິສັດ — false = ບໍ່ຫັກປະກັນສັງຄົມ (ທັງສ່ວນພະນັກງານ ແລະ ບໍລິສັດ) */
  sso_enabled: boolean;
  sso_employee_rate: number;
  sso_employer_rate: number;
  /** ເພດານເງິນເດືອນທີ່ຄິດ ປກສ (0 = ບໍ່ມີເພດານ) */
  sso_salary_cap: number;
  /** false = ບໍ່ຫັກອາກອນລາຍໄດ້ */
  tax_enabled: boolean;
  tax_brackets: TaxBracket[];
  /** ເງິນເດືອນພື້ນຖານບໍ່ເກີນນີ້ = ຄ່າລ່ວງເວລາບໍ່ເສຍອາກອນ (0 = ເສຍທຸກຄົນ) */
  ot_tax_free_salary: number;
  /** ມາຊ້າ/ອອກກ່ອນ ບໍ່ເກີນນີ້ (ນາທີ) ບໍ່ນັບ */
  late_grace_minutes: number;
  deduct_absent: boolean;
  deduct_late: boolean;
  /** ຊົ່ວໂມງເຮັດວຽກຕໍ່ມື້ — ໃຊ້ຄິດຄ່າແຮງຕໍ່ຊົ່ວໂມງຂອງ OT */
  ot_hours_per_day: number;
  /** % ຂອງຄ່າແຮງຕໍ່ຊົ່ວໂມງ ຕາມປະເພດ OT (OT_KINDS) */
  ot_rate_normal: number;
  ot_rate_night: number;
  ot_rate_dayoff: number;
  ot_rate_dayoff_night: number;
  /** ພະນັກງານຂໍເບີກລ່ວງໜ້າຜ່ານ app ໄດ້ບໍ່ (HR ບັນທຶກແທນໄດ້ສະເໝີ) */
  advance_enabled: boolean;
  /** ພະນັກງານຂໍ OT ຜ່ານ app ໄດ້ບໍ່ (HR ບັນທຶກ OT ໄດ້ສະເໝີ) */
  ot_request_enabled: boolean;
  /** ເບີກຄ້າງລວມໄດ້ບໍ່ເກີນ % ຂອງເງິນເດືອນພື້ນຖານ (0 = ບໍ່ຈຳກັດ) */
  advance_max_percent: number;
  /** ຜ່ອນຄືນໄດ້ສູງສຸດຈັກເດືອນ (ຄຳຂໍຈາກ app) */
  advance_max_installments: number;
  /** ໝວດລາຍຈ່າຍທີ່ເງິນເດືອນນັບເຂົ້າງົບປະມານ (null = ບໍ່ນັບ) */
  budget_category_id: number | null;
  /** ວັນຕັດຮອບເງິນເດືອນ 1–30, 0 = ທ້າຍເດືອນ (hr/payCycle) */
  cutoff_day: number;
  /** ສະກຸນເງິນເດືອນ (null = ກີບ) — payCurrency */
  currency_id: number | null;
  /** LATE_MONEY ຕັດເງິນ / LATE_LEAVE ຕັດມື້ລາພັກ (ປະເພດ late_leave_type_id) */
  late_method: number;
  late_leave_type_id: number | null;
  /** ລາອອກ: % ເງິນຊົດເຊີຍຕາມເຫດຜົນ (kind → %), ເງິນຊົດເຊີຍບໍ່ຄິດອາກອນ / ບໍ່ນັບ ປກສ, ຈ່າຍຄືນມື້ລາພັກທີ່ເຫຼືອ (ປະເພດລາ) — resignationRules */
  severance_rates: Record<number, number>;
  severance_untaxed: boolean;
  severance_no_sso: boolean;
  leave_payout: boolean;
  leave_payout_type_id: number | null;
  updatedAt: Date | null;
};

/**
 * % ເງິນຊົດເຊີຍເລີ່ມຕົ້ນຕາມເຫດຜົນ (tbl_resignation.kind) — ກົດໝາຍແຮງງານ 2013 ມາດຕາ 90 (ອີງແຫຼ່ງຂ່າວຮອງ — ກວດຄືນກັບສະບັບທາງການ):
 * ເລີກຈ້າງຍ້ອນຂາດຄວາມສາມາດ / ສຸຂະພາບ / ຫຼຸດພະນັກງານ 10%, ເລີກຈ້າງບໍ່ມີເຫດຜົນພຽງພໍ 15% ຂອງເງິນເດືອນເດືອນສຸດທ້າຍ × ເດືອນທີ່ເຮັດວຽກ;
 * ລາອອກເອງ, ໝົດສັນຍາ, ໄລ່ອອກຍ້ອນຜິດວິໄນ, ອື່ນໆ = 0. ແຕ່ລະບໍລິສັດແກ້ໄດ້
 */
export const DEFAULT_SEVERANCE_RATES: Record<number, number> = { 1: 0, 2: 0, 3: 10, 4: 15, 5: 0, 6: 0 };

/** JSON { "<kind>": % } → ອັດຕາຄົບທຸກເຫດຜົນ (ບໍ່ມີ / ຜິດ = ຄ່າເລີ່ມຕົ້ນ) */
export const parseSeveranceRates = (raw: unknown): Record<number, number> => {
  let value: any = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
  }
  const rates = { ...DEFAULT_SEVERANCE_RATES };
  if (value && typeof value === "object") {
    for (const kind of Object.keys(DEFAULT_SEVERANCE_RATES).map(Number)) {
      const n = Number(value[kind]);
      if (value[kind] !== undefined && value[kind] !== null && Number.isFinite(n) && n >= 0 && n <= 100) rates[kind] = Math.round(n * 100) / 100;
    }
  }
  return rates;
};

export const DEFAULT_SETTINGS: PayrollSettings = {
  sso_enabled: true,
  sso_employee_rate: 5.5,
  sso_employer_rate: 6,
  sso_salary_cap: 4500000,
  tax_enabled: true,
  tax_brackets: DEFAULT_TAX_BRACKETS,
  ot_tax_free_salary: 3000000,
  late_grace_minutes: 0,
  deduct_absent: true,
  deduct_late: true,
  ot_hours_per_day: 8,
  ot_rate_normal: 150,
  ot_rate_night: 200,
  ot_rate_dayoff: 250,
  ot_rate_dayoff_night: 300,
  advance_enabled: true,
  ot_request_enabled: true,
  advance_max_percent: 50,
  advance_max_installments: 3,
  budget_category_id: null,
  cutoff_day: 0,
  currency_id: null,
  late_method: LATE_MONEY,
  late_leave_type_id: null,
  severance_rates: DEFAULT_SEVERANCE_RATES,
  severance_untaxed: false,
  severance_no_sso: true,
  leave_payout: false,
  leave_payout_type_id: null,
  updatedAt: null,
};

/** ປະເພດ OT (tbl_overtime.kind) → ຖັນອັດຕາໃນຕັ້ງຄ່າ */
export const OT_KINDS: Record<number, "ot_rate_normal" | "ot_rate_night" | "ot_rate_dayoff" | "ot_rate_dayoff_night"> = {
  1: "ot_rate_normal",
  2: "ot_rate_night",
  3: "ot_rate_dayoff",
  4: "ot_rate_dayoff_night",
};

/** % ຂອງປະເພດ OT */
export const otRateOf = (kind: number, settings: PayrollSettings) => settings[OT_KINDS[kind] ?? "ot_rate_normal"];

/** ວິທີຈ່າຍ OT (tbl_overtime.pay_type) — ຕາມອັດຕາ (ເງິນເດືອນ × %), ກຳນົດເງິນຕໍ່ຊົ່ວໂມງ, ເໝົາຈ່າຍ */
export const OT_PAY_RATE = 1;
export const OT_PAY_HOURLY = 2;
export const OT_PAY_LUMP = 3;
export const OT_PAY_TYPES = [OT_PAY_RATE, OT_PAY_HOURLY, OT_PAY_LUMP];

/** ເງິນຂອງ OT 1 ລາຍການທີ່ກຳນົດເງິນເອງ (ຕາມອັດຕາ = 0 — ຄິດຕອນເຮັດເງິນເດືອນ); decimals = ທົດສະນິຍົມຂອງສະກຸນເງິນເດືອນ */
export const otFixedOf = (r: { hours: unknown; pay_type: unknown; amount: unknown }, decimals = 0) => {
  const amount = Number(r.amount) || 0;
  const type = Number(r.pay_type);
  if (type === OT_PAY_HOURLY) return roundMoney(amount * (Number(r.hours) || 0), decimals);
  if (type === OT_PAY_LUMP) return roundMoney(amount, decimals);
  return 0;
};

/**
 * OT ລວມຂອງລາຍການ: hours ຊົ່ວໂມງທັງໝົດ, weighted ຊົ່ວໂມງຄູນອັດຕາ (Σ ຊົ່ວໂມງ × % ÷ 100 ສະເພາະ "ຕາມອັດຕາ"),
 * fixed ເງິນທີ່ກຳນົດເອງ (ຕໍ່ຊົ່ວໂມງ + ເໝົາຈ່າຍ)
 */
export const otTotals = (rows: { hours: unknown; kind: unknown; pay_type: unknown; amount: unknown }[], settings: PayrollSettings, decimals = 0) => {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return rows.reduce(
    (sum, r) => {
      const hours = Number(r.hours) || 0;
      const byRate = Number(r.pay_type || OT_PAY_RATE) === OT_PAY_RATE;
      return {
        hours: round2(sum.hours + hours),
        weighted: byRate ? round2(sum.weighted + (hours * otRateOf(Number(r.kind), settings)) / 100) : sum.weighted,
        fixed: roundMoney(sum.fixed + otFixedOf(r, decimals), decimals),
      };
    },
    { hours: 0, weighted: 0, fixed: 0 },
  );
};

/** ຂັ້ນອາກອນຈາກ JSON / array — ຂັ້ນສູງຂຶ້ນເລື້ອຍໆ, ອັດຕາ 0–100, ຂັ້ນສຸດທ້າຍ upto = null; ຜິດ = null */
export const parseBrackets = (raw: unknown): TaxBracket[] | null => {
  let list: any = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list) || !list.length || list.length > 20) return null;
  const brackets: TaxBracket[] = [];
  let previous = 0;
  for (const [index, item] of list.entries()) {
    const last = index === list.length - 1;
    const rate = Number(item?.rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) return null;
    if (last) {
      brackets.push({ upto: null, rate: Math.round(rate * 100) / 100 });
      break;
    }
    const upto = Number(item?.upto);
    if (!Number.isFinite(upto) || upto <= previous) return null;
    brackets.push({ upto: Math.round(upto), rate: Math.round(rate * 100) / 100 });
    previous = upto;
  }
  return brackets;
};

export const presentSettings = (row: PayrollSettingRow | null): PayrollSettings => {
  if (!row) return DEFAULT_SETTINGS;
  return {
    sso_enabled: Number(row.sso_enabled) === 1,
    sso_employee_rate: Number(row.sso_employee_rate) || 0,
    sso_employer_rate: Number(row.sso_employer_rate) || 0,
    sso_salary_cap: Number(row.sso_salary_cap) || 0,
    tax_enabled: Number(row.tax_enabled) === 1,
    tax_brackets: parseBrackets(row.tax_brackets) ?? DEFAULT_TAX_BRACKETS,
    ot_tax_free_salary: Number(row.ot_tax_free_salary) || 0,
    late_grace_minutes: Number(row.late_grace_minutes) || 0,
    deduct_absent: Number(row.deduct_absent) === 1,
    deduct_late: Number(row.deduct_late) === 1,
    ot_hours_per_day: Number(row.ot_hours_per_day) || DEFAULT_SETTINGS.ot_hours_per_day,
    ot_rate_normal: Number(row.ot_rate_normal) || 0,
    ot_rate_night: Number(row.ot_rate_night) || 0,
    ot_rate_dayoff: Number(row.ot_rate_dayoff) || 0,
    ot_rate_dayoff_night: Number(row.ot_rate_dayoff_night) || 0,
    advance_enabled: Number(row.advance_enabled) === 1,
    // ແຖວເກົ່າທີ່ຍັງບໍ່ມີຖັນ = ເປີດ
    ot_request_enabled: row.ot_request_enabled === undefined || row.ot_request_enabled === null ? true : Number(row.ot_request_enabled) === 1,
    advance_max_percent: Number(row.advance_max_percent) || 0,
    advance_max_installments: Number(row.advance_max_installments) || 1,
    budget_category_id: Number(row.budget_category_id) || null,
    cutoff_day: Number(row.cutoff_day) || 0,
    currency_id: Number(row.currency_id) || null,
    late_method: LATE_METHODS.includes(Number(row.late_method)) ? Number(row.late_method) : LATE_MONEY,
    late_leave_type_id: Number(row.late_leave_type_id) || null,
    severance_rates: parseSeveranceRates(row.severance_rates),
    severance_untaxed: Number(row.severance_untaxed) === 1,
    // ແຖວເກົ່າທີ່ຍັງບໍ່ມີຖັນ = ບໍ່ນັບ ປກສ (ຄ່າເລີ່ມຕົ້ນ)
    severance_no_sso: row.severance_no_sso === undefined || row.severance_no_sso === null ? true : Number(row.severance_no_sso) === 1,
    leave_payout: Number(row.leave_payout) === 1,
    leave_payout_type_id: Number(row.leave_payout_type_id) || null,
    updatedAt: row.updatedAt ?? null,
  };
};

/** ແຖວຕັ້ງຄ່າເງິນເດືອນ ສຳລັບແກ້ໄຂ (ອ່ານສົດ) */
export const findPayrollSetting = (t?: Transaction) => PayrollSetting.findOne({ order: [["_uuid", "ASC"]], transaction: t });

/** ຕັ້ງຄ່າເງິນເດືອນ ສຳລັບອ່ານ — ໃນ transaction ອ່ານສົດ, ນອກນັ້ນ queries/settings */
export const payrollSetting = (t?: Transaction): Promise<PayrollSettingRow | null> => (t ? findPayrollSetting(t) : payrollSettingRow());

/**
 * ບັນຊີແບບທຳມະດາ = ປິດອາກອນລາຍໄດ້ຂອງເງິນເດືອນ. ບໍລິສັດທີ່ບໍ່ມີໂມດູນບັນຊີ ບໍ່ມີໜ້າປ່ຽນຮູບແບບ
 * ຈຶ່ງຂຶ້ນກັບສະວິດໃນ ຕັ້ງຄ່າເງິນເດືອນ ຢ່າງດຽວ
 */
export const payrollTaxLocked = async (t?: Transaction) => (await isSimpleMode(t)) && (await companyHasAccounting());

/**
 * ຕັ້ງຄ່າທີ່ໃຊ້ຄິດເງິນເດືອນແທ້ — ບໍລິສັດແບບທຳມະດາ (ບໍ່ມີອາກອນ) ບໍ່ຫັກອາກອນລາຍໄດ້ ບໍ່ວ່າຈະຕັ້ງໄວ້ແນວໃດ
 * (ຄ່າທີ່ຕັ້ງໄວ້ຍັງເກັບຢູ່ — ປ່ຽນກັບເປັນແບບຄົບຕາມມາດຕະຖານ ກໍ່ໃຊ້ຄືເກົ່າ)
 */
export const loadPayrollSettings = async (t?: Transaction) => {
  const [row, locked] = await Promise.all([payrollSetting(t), payrollTaxLocked(t)]);
  const settings = presentSettings(row);
  return locked ? { ...settings, tax_enabled: false } : settings;
};

/** ຕົວແປງ currency_id ຂອງພະນັກງານ / ແຖວ → ສະກຸນ (ບໍ່ໄດ້ຕັ້ງ = ສະກຸນຂອງບໍລິສັດ) — ໃຊ້ຫຼາຍແຖວ */
export const payFxOfCompany = async (t?: Transaction) => payFxResolver((await payrollSetting(t))?.currency_id);

/** ສະກຸນເງິນເດືອນປັດຈຸບັນຂອງພະນັກງານ (tbl_employee.currency_id; ບໍ່ໄດ້ຕັ້ງ = ຂອງບໍລິສັດ) */
export const employeePayFx = async (emp: { currency_id?: unknown } | null | undefined, t?: Transaction) =>
  (await payFxOfCompany(t))(emp?.currency_id);

/** ອາກອນແບບຂັ້ນໄດ — ແຕ່ລະອັດຕາຄິດສະເພາະສ່ວນທີ່ຢູ່ໃນຂັ້ນຂອງມັນ */
export const progressiveTax = (taxable: number, brackets: TaxBracket[]) => {
  let tax = 0;
  let lower = 0;
  for (const bracket of brackets) {
    const upper = bracket.upto ?? Infinity;
    if (taxable > lower) tax += ((Math.min(taxable, upper) - lower) * bracket.rate) / 100;
    if (taxable <= upper) break;
    lower = upper;
  }
  return Math.round(tax);
};

/**
 * ວິທີຄິດແຕ່ລະກຸ່ມການຫັກຂອງ 1 ຄົນ (deduction_mode, sso_mode, tax_mode) — ນະໂຍບາຍສະເພາະຄົນ:
 * MANUAL ຈຳນວນທີ່ປ້ອນເອງ, POLICY ຕາມນະໂຍບາຍບໍລິສັດ (ຄ່າເລີ່ມຕົ້ນ), NONE ບໍ່ຫັກ, ALWAYS ຫັກສະເໝີ (ເຖິງບໍລິສັດປິດໄວ້)
 */
export const MODE_MANUAL = 0;
export const MODE_POLICY = 1;
export const MODE_NONE = 2;
export const MODE_ALWAYS = 3;
export const LINE_MODES = [MODE_MANUAL, MODE_POLICY, MODE_NONE, MODE_ALWAYS];

/** ຈຳນວນເງິນບໍ່ຕິດລົບ ປັດຕາມທົດສະນິຍົມຂອງສະກຸນ (ກີບ = ເຕັມ) */
const moneyOf = (value: unknown, decimals: number) => Math.max(0, roundMoney(value, decimals));

/** ຈຳນວນຕາມວິທີຄິດ — policyOn = ນະໂຍບາຍບໍລິສັດຂອງກຸ່ມນັ້ນເປີດຢູ່ບໍ່ */
const byMode = (mode: unknown, policyOn: boolean, computed: () => number, manual: unknown, decimals = 0) => {
  const m = Number(mode);
  if (m === MODE_MANUAL) return moneyOf(manual, decimals);
  if (m === MODE_NONE) return 0;
  return m === MODE_ALWAYS || policyOn ? computed() : 0;
};

/** ກຸ່ມນີ້ໃຊ້ສູດຂອງບໍລິສັດບໍ່ (ຕາມນະໂຍບາຍ ແລະ ເປີດຢູ່, ຫຼື ຫັກສະເໝີ) */
const usesPolicy = (mode: unknown, policyOn: boolean) => {
  const m = Number(mode);
  return m === MODE_ALWAYS || (m === MODE_POLICY && policyOn);
};

/** ຄ່າທີ່ສູດຕ້ອງການຂອງ 1 ແຖວ — ສະຖິຕິການເຂົ້າວຽກ + ຈຳນວນທີ່ປ້ອນເອງ + ວິທີຄິດ *_mode */
export type LineInput = {
  basic_salary: number;
  workdays: number;
  employed_days: number;
  absent_days: number;
  unpaid_days: number;
  late_minutes: number;
  /** ATT_NO_SCAN / ATT_NO_DEDUCT (workCalendar) = ບໍ່ຫັກຂາດ ແລະ ຊ້າ — ລາບໍ່ໄດ້ເງິນຍັງຫັກ */
  attendance_mode?: number;
  allowance: number;
  overtime: number;
  /** MODE_MANUAL = ລ່ວງເວລາປ້ອນເອງ (overtime), ອື່ນ = ຄິດຈາກ ot_weighted_hours */
  overtime_mode: number;
  ot_weighted_hours: number;
  ot_fixed_amount: number;
  /** ເງິນອຸດໜູນກະ (ຄິດຈາກມື້ທີ່ມາວຽກໃນກະ — workSchedule.monthStatsOf) */
  shift_allowance?: number;
  /** ກະເພີ່ມທີ່ມາເຮັດ (2 ກະໃນມື້ດຽວ — ບໍ່ແມ່ນ OT): ນາທີລວມ ແລະ ເງິນອຸດໜູນຂອງກະເຫຼົ່ານັ້ນ */
  extra_shift_minutes?: number;
  extra_shift_allowance?: number;
  /** ເງິນອຸດໜູນຕາມປະເພດ (payTerms) + ສ່ວນທີ່ບໍ່ຄິດອາກອນ / ບໍ່ນັບ ປກສ */
  allowance_auto?: number;
  allowance_untaxed?: number;
  allowance_no_sso?: number;
  /** ເງິນເດືອນຕາມວັນທີ່ແບ່ງຕາມມື້ (ປ່ຽນເງິນເດືອນກາງເດືອນ) — null = ສູດເດີມ */
  prorated_base?: number | string | null;
  bonus: number;
  other_deduction: number;
  deduction_mode: number;
  absence_deduction: number;
  late_deduction: number;
  sso_mode: number;
  sso_employee: number;
  sso_employer: number;
  tax_mode: number;
  tax: number;
  /** MODE_MANUAL = ຫັກເງິນເບີກຕາມຈຳນວນທີ່ປ້ອນ (advance_deduction), ອື່ນ = ຕາມງວດ (advance_due) */
  advance_mode: number;
  advance_deduction: number;
  advance_due: number;
  /** ຍອດເບີກຄ້າງກ່ອນຫັກ — ເພດານຂອງການຫັກ */
  advance_balance: number;
  /**
   * ມື້ລາພັກທີ່ຍັງຕັດແທນມາຊ້າໄດ້ (late_method = LATE_LEAVE): ຕົວເລກ = ເຫຼືອຈັກມື້, null = ປະເພດລານີ້ບໍ່ຈຳກັດ,
   * undefined = ບໍ່ຕັດມື້ລາ (ຕັດເງິນ)
   */
  late_leave_left?: number | null;
  /** ລາອອກໃນຮອບນີ້: ເງິນຊົດເຊີຍ (ສະກຸນຂອງໃບ) ແລະ ມື້ລາພັກທີ່ຈ່າຍຄືນ (× ຄ່າແຮງຕໍ່ມື້) */
  severance_pay?: number;
  leave_payout_days?: number;
  /** ຄ່າຊັບສິນທີ່ເສຍຫາຍ / ເສຍ ທີ່ຕ້ອງຫັກເດືອນນີ້ (ສະກຸນຂອງໃບ) — ຫັກບໍ່ເກີນເງິນທີ່ເຫຼືອ */
  asset_due?: number;
};

/** ມື້ລາທີ່ຕັດແທນມາຊ້າ: ນາທີ ÷ ນາທີຕໍ່ມື້ ປັດຂຶ້ນເປັນເຄິ່ງມື້ */
export const lateLeaveDaysOf = (minutes: number, minutesPerDay: number) =>
  minutes > 0 ? Math.ceil((minutes / Math.max(1, minutesPerDay)) * 2) / 2 : 0;

/**
 * ຄິດເງິນເດືອນ 1 ຄົນ (ເປັນສະກຸນຂອງໃບ fx — ກີບ ບໍ່ມີທົດສະນິຍົມ, ສະກຸນອື່ນ 2 ຕຳແໜ່ງ):
 * - ເງິນເດືອນຕາມວັນ = ພື້ນຖານ × ມື້ທີ່ເປັນພະນັກງານ ÷ ມື້ເຮັດວຽກຂອງເດືອນ (ເຂົ້າ/ອອກກາງເດືອນ)
 * - ຫັກຂາດວຽກ = ຄ່າແຮງຕໍ່ມື້ × (ຂາດ + ລາບໍ່ໄດ້ເງິນ); ຫັກມາຊ້າ = ຄ່າແຮງຕໍ່ນາທີ × ນາທີ (ຫັກບໍ່ເກີນເງິນເດືອນຕາມວັນ);
 *   ຄົນທີ່ຍົກເວັ້ນ (attendance_mode) ບໍ່ຫັກຂາດ ແລະ ຊ້າ — ຫັກແຕ່ລາບໍ່ໄດ້ເງິນ
 * - ມາຊ້າແບບຕັດມື້ລາ (late_method 2): ຕັດມື້ລາພັກ = ນາທີລວມ ÷ ນາທີຕໍ່ມື້ ປັດຂຶ້ນເຄິ່ງມື້ (ບໍ່ເກີນມື້ທີ່ເຫຼືອ);
 *   ມື້ລາບໍ່ພໍ = ນາທີທີ່ເຫຼືອຕັດເງິນຕາມສູດເດີມ
 * - ລ່ວງເວລາ = ຄ່າແຮງຕໍ່ມື້ ÷ ຊົ່ວໂມງຕໍ່ມື້ × ຊົ່ວໂມງຄູນອັດຕາ + OT ທີ່ກຳນົດເງິນເອງ (ຫຼື ຈຳນວນທີ່ປ້ອນເອງທັງໝົດ)
 * - ກະເພີ່ມ = ຄ່າແຮງຕໍ່ຊົ່ວໂມງ (ຄືກັບ OT) × ຊົ່ວໂມງຂອງກະເພີ່ມທີ່ມາເຮັດ × 100% + ເງິນອຸດໜູນຂອງກະເຫຼົ່ານັ້ນ
 * - ເງິນເດືອນປ່ຽນກາງເດືອນ: ເງິນເດືອນຕາມວັນ = prorated_base (ແບ່ງຕາມມື້ — payTerms), ຄ່າແຮງຕໍ່ມື້ = ເງິນເດືອນສະເລ່ຍ ÷ ມື້ເຮັດວຽກ
 * - ລາອອກໃນຮອບ: ເງິນຊົດເຊີຍ (ຈາກການລາອອກ) + ຈ່າຍຄືນມື້ລາພັກ = ຄ່າແຮງຕໍ່ມື້ × ມື້ລາທີ່ເຫຼືອ
 * - gross = ເງິນເດືອນຕາມວັນ − ຫັກ + ເງິນອຸດໜູນ (ຕາມປະເພດ + ປ້ອນເອງ) + ລ່ວງເວລາ + ເງິນອຸດໜູນກະ + ກະເພີ່ມ + ໂບນັດ + ເງິນຊົດເຊີຍ + ມື້ລາຈ່າຍຄືນ
 * - ປກສ ຄິດຈາກ gross − ເງິນອຸດໜູນທີ່ບໍ່ນັບ ປກສ (− ເງິນຊົດເຊີຍ ເມື່ອບໍລິສັດຕັ້ງບໍ່ນັບ) (ບໍ່ເກີນເພດານ);
 *   ອາກອນຄິດຈາກ gross − ປກສ ພະນັກງານ − ເງິນອຸດໜູນທີ່ບໍ່ຄິດອາກອນ (− ລ່ວງເວລາທີ່ຍົກເວັ້ນ, − ເງິນຊົດເຊີຍ ເມື່ອຕັ້ງບໍ່ຄິດອາກອນ)
 *   — ຄິດເປັນກີບ (ໃບສະກຸນອື່ນ: × fx.rate ກ່ອນ, ຜົນ ÷ fx.rate ກັບມາຫັກ) ແລະ ເກັບຍອດກີບໄວ້ໃນ *_lak
 * - ແຕ່ລະກຸ່ມ (ຂາດ/ຊ້າ, ປກສ, ອາກອນ) ຕາມ *_mode ຂອງຄົນນັ້ນ: ຕາມນະໂຍບາຍບໍລິສັດ (ປິດ = 0), ຫັກສະເໝີ, ບໍ່ຫັກ ຫຼື ປ້ອນເອງ
 *   (ປ້ອນເອງ = ເປັນສະກຸນຂອງໃບ)
 * - ຫັກເງິນເບີກລ່ວງໜ້າ = ງວດຂອງເດືອນ (ຫັກບໍ່ເກີນເງິນທີ່ເຫຼືອ — ສ່ວນທີ່ຫັກບໍ່ໄດ້ຍົກໄປເດືອນໜ້າ) ຫຼື ປ້ອນເອງ (ບໍ່ເກີນຍອດຄ້າງ);
 *   ຫັກຫຼັງອາກອນ ບໍ່ກະທົບ gross / ປກສ / ອາກອນ
 * - ຫັກຄ່າຊັບສິນ (ເສຍຫາຍ / ເສຍ) = ຍອດທີ່ HR ໃສ່ຕອນຮັບຄືນ, ຫັກບໍ່ເກີນເງິນທີ່ເຫຼືອຫຼັງຫັກອື່ນ (ສ່ວນທີ່ເກີນ HR ເກັບເງິນສົດ)
 * - net = gross − ປກສ ພະນັກງານ − ອາກອນ − ຫັກອື່ນ − ຫັກຄ່າຊັບສິນ − ຫັກເງິນເບີກ
 */
export const computeLine = (line: LineInput, settings: PayrollSettings, minutesPerDay: number, fx: PayFx = BASE_FX) => {
  const dec = fx.decimals;
  const base = isBaseFx(fx);
  // ຍັງບໍ່ມີອັດຕາ = ອາກອນ / ປກສ ເປັນ 0 (ໃບນີ້ສົ່ງ / ຈ່າຍບໍ່ໄດ້ຈົນກວ່າຈະໃສ່ອັດຕາ — payCurrency.missingRateOf)
  const rate = base ? 1 : Number(fx.rate) > 0 ? Number(fx.rate) : 0;
  const money = (value: unknown) => moneyOf(value, dec);
  const round = (value: number) => roundMoney(value, dec);
  /** ກີບ → ສະກຸນຂອງໃບ */
  const fromKip = (kip: number) => (base ? kip : rate > 0 ? round(kip / rate) : 0);
  /** ສະກຸນຂອງໃບ → ກີບ */
  const toKip = (value: number) => (base ? value : Math.round(value * rate));

  const basic = money(line.basic_salary);
  const workdays = Number(line.workdays) || 0;
  const daily = workdays > 0 ? basic / workdays : 0;
  const prorated = line.prorated_base === null || line.prorated_base === undefined || line.prorated_base === "" ? null : money(line.prorated_base);
  const base_pay = prorated !== null
    ? prorated
    : workdays > 0 ? round((basic * Math.min(Number(line.employed_days) || 0, workdays)) / workdays) : basic;

  // ຄົນທີ່ HR ຍົກເວັ້ນ (ບໍ່ຕ້ອງສະແກນ / ສະແກນແຕ່ບໍ່ຫັກ): ສູດບໍ່ຫັກຂາດ ແລະ ຊ້າ — ຈຳນວນທີ່ປ້ອນເອງ (MODE_MANUAL) ຍັງໃຊ້ໄດ້
  const exempt = [ATT_NO_SCAN, ATT_NO_DEDUCT].includes(Number(line.attendance_mode));
  const absentDays = exempt ? 0 : Number(line.absent_days) || 0;
  const absenceWanted = byMode(line.deduction_mode, settings.deduct_absent,
    () => round(daily * (absentDays + (Number(line.unpaid_days) || 0))), line.absence_deduction, dec);

  // ມາຊ້າ: ຕັດມື້ລາພັກກ່ອນ (ຖ້າບໍລິສັດເລືອກ) — ສ່ວນທີ່ມື້ລາບໍ່ພໍ ຕັດເງິນ
  const lateMinutes = exempt ? 0 : Number(line.late_minutes) || 0;
  const perDay = Math.max(1, minutesPerDay);
  let late_leave_days = 0;
  let moneyMinutes = lateMinutes;
  const byLeave = settings.late_method === LATE_LEAVE && line.late_leave_left !== undefined && usesPolicy(line.deduction_mode, settings.deduct_late);
  if (byLeave && lateMinutes > 0) {
    const need = lateLeaveDaysOf(lateMinutes, perDay);
    const left = line.late_leave_left === null ? need : Math.max(0, Math.floor((Number(line.late_leave_left) || 0) * 2) / 2);
    late_leave_days = Math.min(need, left);
    moneyMinutes = late_leave_days >= need ? 0 : Math.max(0, lateMinutes - late_leave_days * perDay);
  }
  const lateWanted = byMode(line.deduction_mode, settings.deduct_late,
    () => round((daily / perDay) * moneyMinutes), line.late_deduction, dec);
  const absence_deduction = Math.min(absenceWanted, base_pay);
  const late_deduction = round(Math.min(lateWanted, base_pay - absence_deduction));

  const allowance = money(line.allowance);
  const overtime = Number(line.overtime_mode) === MODE_MANUAL
    ? money(line.overtime)
    : round((daily / Math.max(1, settings.ot_hours_per_day)) * (Number(line.ot_weighted_hours) || 0)) + money(line.ot_fixed_amount);
  const bonus = money(line.bonus);
  const shift_allowance = money(line.shift_allowance);
  const extraMinutes = Number(line.extra_shift_minutes) || 0;
  const extra_shift_pay = extraMinutes > 0
    ? round((daily / Math.max(1, settings.ot_hours_per_day)) * (extraMinutes / 60)) + money(line.extra_shift_allowance)
    : 0;
  const allowance_auto = money(line.allowance_auto);
  const severance_pay = money(line.severance_pay);
  const leaveDays = Math.max(0, Number(line.leave_payout_days) || 0);
  const leave_payout = leaveDays > 0 ? round(daily * leaveDays) : 0;
  const gross = round(
    base_pay - absence_deduction - late_deduction + allowance + allowance_auto + overtime + shift_allowance + extra_shift_pay + bonus + severance_pay + leave_payout,
  );

  // ປກສ ເປັນກີບ: ເງິນເດືອນທີ່ນັບ (ກີບ) ບໍ່ເກີນເພດານ × ອັດຕາ %
  const ssoGross = Math.max(0, gross - Math.min(money(line.allowance_no_sso), allowance_auto) - (settings.severance_no_sso ? severance_pay : 0));
  const ssoGrossKip = toKip(ssoGross);
  const sso_base_lak = settings.sso_salary_cap > 0 ? Math.min(ssoGrossKip, settings.sso_salary_cap) : ssoGrossKip;
  const ssoPolicy = usesPolicy(line.sso_mode, settings.sso_enabled);
  const ssoPart = (rateField: number, manual: unknown) => {
    if (Number(line.sso_mode) === MODE_MANUAL) {
      const value = money(manual);
      return { value, lak: toKip(value) };
    }
    if (!ssoPolicy) return { value: 0, lak: 0 };
    const lak = Math.round((sso_base_lak * rateField) / 100);
    return { value: fromKip(lak), lak };
  };
  const ssoEmployee = ssoPart(settings.sso_employee_rate, line.sso_employee);
  const ssoEmployer = ssoPart(settings.sso_employer_rate, line.sso_employer);

  // ອາກອນເປັນກີບ ຕາມຂັ້ນອາກອນ (ກີບ)
  const gross_lak = toKip(gross);
  const otFree = settings.ot_tax_free_salary > 0 && toKip(basic) <= settings.ot_tax_free_salary ? overtime : 0;
  const untaxed = Math.min(money(line.allowance_untaxed), allowance_auto);
  const severanceUntaxed = settings.severance_untaxed ? toKip(severance_pay) : 0;
  const taxable_lak = Math.max(0, gross_lak - ssoEmployee.lak - toKip(otFree) - toKip(untaxed) - severanceUntaxed);
  let tax: number;
  let tax_lak: number;
  if (Number(line.tax_mode) === MODE_MANUAL) {
    tax = money(line.tax);
    tax_lak = toKip(tax);
  } else if (usesPolicy(line.tax_mode, settings.tax_enabled)) {
    tax_lak = progressiveTax(taxable_lak, settings.tax_brackets);
    tax = fromKip(tax_lak);
  } else {
    tax = 0;
    tax_lak = 0;
  }

  const sso_employee = ssoEmployee.value;
  const sso_employer = ssoEmployer.value;
  const other_deduction = money(line.other_deduction);
  const beforeAsset = round(gross - sso_employee - tax - other_deduction);
  const asset_deduction = Math.min(money(line.asset_due), Math.max(0, beforeAsset));
  const beforeAdvance = round(beforeAsset - asset_deduction);
  const advance_deduction = Number(line.advance_mode) === MODE_MANUAL
    ? Math.min(money(line.advance_deduction), money(line.advance_balance))
    : Math.min(money(line.advance_due), Math.max(0, beforeAdvance));
  const net = round(beforeAdvance - advance_deduction);

  return {
    basic_salary: basic, base_pay, absence_deduction, late_deduction, allowance, allowance_auto, overtime, shift_allowance, extra_shift_pay, bonus,
    severance_pay, leave_payout, gross,
    sso_base: fromKip(sso_base_lak), sso_employee, sso_employer, taxable: fromKip(taxable_lak), tax, other_deduction, asset_deduction, advance_deduction, net,
    gross_lak, sso_base_lak, sso_employee_lak: ssoEmployee.lak, sso_employer_lak: ssoEmployer.lak, taxable_lak, tax_lak,
    late_leave_days, late_leave_type_id: late_leave_days > 0 ? settings.late_leave_type_id : null,
  };
};

/** OT ລວມຂອງ 1 ຄົນ — ຊົ່ວໂມງ, ຊົ່ວໂມງຄູນອັດຕາ (ຕາມອັດຕາ), ເງິນທີ່ກຳນົດເອງ */
export type OvertimeTotals = { hours: number; weighted: number; fixed: number };
export const NO_OVERTIME: OvertimeTotals = { hours: 0, weighted: 0, fixed: 0 };

/** OT ລວມຂອງແຕ່ລະຄົນໃນຊ່ວງ → Map(employee_id, { ຊົ່ວໂມງ, ຊົ່ວໂມງຄູນອັດຕາ }) — ໃຊ້ຄິດເງິນເດືອນ */
export const overtimeByEmployee = async (
  employeeIds: number[], start: string, end: string, settings: PayrollSettings, t?: Transaction, decimals = 0,
) => {
  const result = new Map<number, OvertimeTotals>();
  if (!employeeIds.length) return result;
  const rows = await Overtime.findAll({
    where: { employee_id: { [Op.in]: employeeIds }, work_date: { [Op.between]: [start, end] } },
    attributes: ["employee_id", "hours", "kind", "pay_type", "amount"],
    raw: true,
    transaction: t,
  });
  const byEmployee = new Map<number, { hours: unknown; kind: unknown; pay_type: unknown; amount: unknown }[]>();
  for (const row of rows) {
    const id = Number(row.employee_id);
    byEmployee.set(id, [...(byEmployee.get(id) ?? []), row]);
  }
  for (const [id, list] of byEmployee) result.set(id, otTotals(list, settings, decimals));
  return result;
};

/** status ຂອງ tbl_salary_advance — ຈ່າຍເງິນແລ້ວ ກຳລັງຫັກຄືນ */
export const ADVANCE_ACTIVE = 3;

/** ເງິນເບີກລ່ວງໜ້າຂອງ 1 ຄົນໃນເດືອນ: due ງວດທີ່ຕ້ອງຫັກເດືອນນີ້, balance ຍອດຄ້າງທັງໝົດ */
export type AdvanceTotals = { due: number; balance: number };
export const NO_ADVANCE: AdvanceTotals = { due: 0, balance: 0 };

/**
 * ງວດທີ່ຕ້ອງຫັກໃນເດືອນ + ຍອດຄ້າງ ຂອງແຕ່ລະຄົນ → Map(employee_id, ...) — ໃຊ້ຄິດເງິນເດືອນ;
 * fx = ສະກຸນຂອງໃບເງິນເດືອນ (ສະເພາະເງິນເບີກສະກຸນດຽວກັນ — ປ່ຽນສະກຸນເງິນເດືອນບໍ່ໄດ້ ຂະນະຍັງມີເງິນເບີກຄ້າງ)
 */
export const advancesByEmployee = async (employeeIds: number[], period: string, t: Transaction | undefined, fx: Pick<PayFx, "currency_id" | "decimals">) => {
  const result = new Map<number, AdvanceTotals>();
  const { decimals } = fx;
  if (!employeeIds.length) return result;
  const rows = await SalaryAdvance.findAll({
    where: { employee_id: { [Op.in]: employeeIds }, status: ADVANCE_ACTIVE, currency_id: fx.currency_id },
    attributes: ["employee_id", "amount", "repaid", "monthly_deduction", "start_period"],
    raw: true,
    transaction: t,
  });
  for (const row of rows) {
    const id = Number(row.employee_id);
    const left = Math.max(0, roundMoney((Number(row.amount) || 0) - (Number(row.repaid) || 0), decimals));
    const total = result.get(id) ?? { ...NO_ADVANCE };
    total.balance = roundMoney(total.balance + left, decimals);
    if (String(row.start_period) <= period) total.due = roundMoney(total.due + Math.min(left, roundMoney(Number(row.monthly_deduction) || 0, decimals)), decimals);
    result.set(id, total);
  }
  return result;
};
