import Company from "../models/company";
import Package from "../models/package";
import { nowLao } from "../controllers/hr/workCalendar";

/**
 * ແພັກເກດ / ໂມດູນ ຂອງແຕ່ລະບໍລິສັດ (ຂາຍໃຫ້ຫຼາຍບໍລິສັດ — ບໍລິສັດທີ່ບໍ່ໄດ້ຊື້ໂມດູນໃດ ບໍ່ເຫັນ ແລະ ໃຊ້ API ຂອງໂມດູນນັ້ນບໍ່ໄດ້;
 * ບໍລິສັດອື່ນບໍ່ກະທົບ).
 *
 * - ໂມດູນ = ກຸ່ມເມນູ desktop (path ຂອງ tbl_main_menu / ໜ້າຂອງຂ້ອຍ /me/…) + prefix ຂອງ API ທີ່ເປັນຂອງໂມດູນນັ້ນແທ້ໆ.
 *   ເມນູທີ່ບໍ່ຢູ່ໃນໂມດູນໃດ = ພື້ນຖານ ທຸກບໍລິສັດໄດ້ (ຕັ້ງຄ່າ, ຜູ້ໃຊ້, ປະຕິທິນ, ທີມ/ອະນຸມັດ, ແຈ້ງເຕືອນ).
 *   API ທີ່ຫຼາຍໜ້າໃຊ້ຮ່ວມກັນ (ຜັງບັນຊີ, ລາຍຊື່ພະນັກງານ, ຄູ່ຄ້າ…) ບໍ່ປິດຕາມໂມດູນ — ປິດແຕ່ເມນູ
 * - tbl_company.package_id null = ທຸກໂມດູນ (ບໍລິສັດຂອງເຮົາເອງ, ຕິດຕັ້ງແຍກ); ມີ = ໂມດູນຂອງແພັກເກດ + plan_addons
 * - plan_expires_at ກາຍແລ້ວ (ເວລາລາວ) = ອ່ານ / ດາວໂຫຼດໄດ້ຢ່າງດຽວ: ທຸກ route ທີ່ຂຽນ (requirePermission) ແລະ
 *   ການບັນທຶກຈາກ app ພະນັກງານ ຖືກປະຕິເສດ (402)
 * - ຈຳນວນບັນຊີຜູ້ໃຊ້ / ພະນັກງານທີ່ເຮັດວຽກຢູ່: plan_max_* ຂອງບໍລິສັດ ຫຼື max_* ຂອງແພັກເກດ (null = ບໍ່ຈຳກັດ)
 */

export const MODULES = [
  {
    code: "accounting", name_la: "ບັນຊີ", name_en: "Accounting", requires: [],
    menus: ["/account/journal", "/account/chart", "/account/ledger", "/account/cash-bank", "/account/trial-balance", "/account/statements"],
    api: [],
  },
  {
    code: "arap", name_la: "ລູກໜີ້ ແລະ ເຈົ້າໜີ້", name_en: "Receivables & payables", requires: ["accounting"],
    menus: ["/account/receivable", "/account/payable"], api: [],
  },
  { code: "budget", name_la: "ງົບປະມານ", name_en: "Budget", requires: ["accounting"], menus: ["/account/budget"], api: ["/budget"] },
  {
    code: "lao_compliance", name_la: "ຊັບສົມບັດຄົງທີ່ ແລະ ປິດງວດບັນຊີ", name_en: "Fixed assets & period closing", requires: ["accounting"],
    menus: ["/account/fixed-assets", "/account/closing"],
    api: ["/fixed-asset", "/period-close", "/fx-reval", "/bank-rec"],
  },
  {
    code: "loans", name_la: "ເງິນກູ້", name_en: "Loans", requires: ["accounting"],
    menus: ["/account/loans"], api: ["/loan"],
  },
  // ສະຖາບັນການເງິນ / ປ່ອຍກູ້ໃຫ້ລູກຄ້າ — ສັນຍາແມ່ນເງິນໃຫ້ກູ້: ຮັບຊຳລະຜ່ານ /loan/pay, ດອກເບ້ຍຄ້າງຢູ່ໜ້າຕ່າງ ເງິນກູ້ → ຕ້ອງມີ loans ນຳ
  {
    code: "credit", name_la: "ລະບົບສິນເຊື່ອ", name_en: "Credit system", requires: ["accounting", "loans"],
    menus: ["/credit/overview", "/credit/customers", "/credit/applications", "/credit/contracts", "/credit/collections", "/credit/classification", "/credit/reports", "/credit/settings"], api: ["/credit"],
  },
  { code: "hr", name_la: "ພະນັກງານ", name_en: "Employees", requires: [], menus: ["/hr/employees", "/hr/movements"], api: ["/movement"] },
  {
    code: "attendance", name_la: "ເຂົ້າ-ອອກວຽກ ແລະ ລາພັກ", name_en: "Attendance & leave", requires: ["hr"],
    menus: ["/hr/attendance", "/me/work"],
    api: ["/attendance", "/leave", "/correction", "/overtime", "/shift"],
  },
  {
    code: "payroll", name_la: "ເງິນເດືອນ", name_en: "Payroll", requires: ["hr"],
    menus: ["/hr/payroll", "/me/pay"], api: ["/payroll", "/advance", "/allowance"],
  },
  // ໜ້າ "ວຽກຂອງຂ້ອຍ" (/me/tasks) ມີແຜນວຽກ + ບັນທຶກ (ພື້ນຖານ) ນຳ — ໜ້າເວັບຊ່ອນແຕ່ແຖບວຽກທີ່ໄດ້ຮັບ / ມອບໝາຍ
  { code: "tasks", name_la: "ມອບໝາຍວຽກ", name_en: "Task assignment", requires: ["hr"], menus: ["/hr/tasks"], api: ["/task"] },
  {
    code: "ai", name_la: "ຜູ້ຊ່ວຍ AI ໃນ app ພະນັກງານ", name_en: "AI assistant (staff app)", requires: ["hr"],
    menus: [], api: ["/app/ai", "/app/voice"],
  },
] as const;

export type ModuleCode = (typeof MODULES)[number]["code"];
const CODES = new Set<string>(MODULES.map((m) => m.code));
export const ALL_MODULES = MODULES.map((m) => m.code) as ModuleCode[];

/** ລວມໂມດູນທີ່ຕ້ອງມີນຳ (ເງິນເດືອນ → ພະນັກງານ, ງົບປະມານ → ບັນຊີ …) */
export const withRequired = (codes: Iterable<ModuleCode>) => {
  const set = new Set<ModuleCode>(codes);
  for (const m of MODULES) if (set.has(m.code)) m.requires.forEach((code) => set.add(code as ModuleCode));
  return set;
};

/** JSON / array → ລະຫັດໂມດູນທີ່ມີແທ້ (ອັນອື່ນຖືກຂ້າມ), ລຽງຕາມ MODULES */
export const readModules = (value: unknown): ModuleCode[] => {
  let list: unknown = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      list = [];
    }
  }
  const picked = new Set(Array.isArray(list) ? list.map(String).filter((code) => CODES.has(code)) : []);
  return ALL_MODULES.filter((code) => picked.has(code));
};

/** ໂມດູນຂອງ API path (ເຊັ່ນ "/payroll/fetch") — null = ບໍ່ຂຶ້ນກັບໂມດູນ */
export const moduleOfPath = (path: string) =>
  MODULES.find((m) => m.api.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) ?? null;

/** ໂມດູນຂອງເມນູ (path ຂອງ tbl_main_menu / ໜ້າເວັບ) — null = ເມນູພື້ນຖານ */
export const moduleOfMenu = (path: string) => MODULES.find((m) => (m.menus as readonly string[]).includes(path)) ?? null;

export type CompanyPlan = {
  /** null = ທຸກໂມດູນ ບໍ່ຈຳກັດ */
  packageId: number | null;
  packageCode: string | null;
  packageName: string | null;
  packageNameEn: string | null;
  modules: Set<ModuleCode>;
  expiresAt: string | null;
  trial: boolean;
  maxUsers: number | null;
  maxEmployees: number | null;
};

const CACHE_MS = 60_000;
const cache = new Map<number, { plan: CompanyPlan; at: number }>();

/** ລືມແພັກເກດທີ່ຈຳໄວ້ (ຫຼັງເຈົ້າຂອງລະບົບປ່ຽນແພັກເກດ / ແພັກເກດ / ສ້າງບໍລິສັດ) */
export const forgetPlanCache = () => cache.clear();

const positive = (value: unknown) => (value === null || value === undefined || value === "" ? null : Math.max(0, Number(value) || 0));

/** ແພັກເກດຂອງບໍລິສັດ (ຈຳໄວ້ 1 ນາທີ). ບໍ່ພົບບໍລິສັດ = ທຸກໂມດູນ (ບໍ່ປິດຂອງທີ່ມີຢູ່ ເພາະຂໍ້ມູນຜິດ) */
export const planOf = async (companyId: number): Promise<CompanyPlan> => {
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.plan;

  const company = await Company.findByPk(companyId, {
    attributes: ["_uuid", "package_id", "plan_expires_at", "plan_trial", "plan_addons", "plan_max_users", "plan_max_employees"],
    raw: true,
  }) as Company | null;
  const pkg = company?.package_id ? await Package.findByPk(company.package_id, { raw: true }) as Package | null : null;
  const all = !pkg;
  const plan: CompanyPlan = {
    packageId: pkg?._uuid ?? null,
    packageCode: pkg?.code ?? null,
    packageName: pkg?.name_la ?? null,
    packageNameEn: pkg?.name_en ?? null,
    modules: withRequired(all ? ALL_MODULES : [...readModules(pkg!.modules), ...readModules(company?.plan_addons)]),
    expiresAt: company?.plan_expires_at ?? null,
    trial: Number(company?.plan_trial) === 1,
    maxUsers: positive(company?.plan_max_users) ?? positive(pkg?.max_users),
    maxEmployees: positive(company?.plan_max_employees) ?? positive(pkg?.max_employees),
  };
  cache.set(companyId, { plan, at: Date.now() });
  return plan;
};

/** ມື້ນີ້ຕາມເວລາລາວ "YYYY-MM-DD" */
const todayLao = () => nowLao().format("YYYY-MM-DD");

/** ໝົດອາຍຸແລ້ວບໍ (ໃຊ້ໄດ້ຮອດ plan_expires_at ລວມມື້ນັ້ນ) */
export const isExpired = (plan: Pick<CompanyPlan, "expiresAt">) => !!plan.expiresAt && plan.expiresAt < todayLao();

/** ເຫຼືອຈັກມື້ (0 = ມື້ສຸດທ້າຍ, ລົບ = ໝົດມາແລ້ວຈັກມື້) — null = ບໍ່ໝົດອາຍຸ */
export const daysLeft = (plan: Pick<CompanyPlan, "expiresAt">) => {
  if (!plan.expiresAt) return null;
  return Math.round((Date.parse(`${plan.expiresAt}T00:00:00Z`) - Date.parse(`${todayLao()}T00:00:00Z`)) / 86_400_000);
};

/** ວຽກອັດຕະໂນມັດຂອງໂມດູນ (ເຊັ່ນ ເຕືອນສະແກນອອກ) ເຮັດໃຫ້ບໍລິສັດນີ້ບໍ — ມີໂມດູນ ແລະ ຍັງບໍ່ໝົດອາຍຸ */
export const companyUsesModule = async (companyId: number, code: ModuleCode) => {
  const plan = await planOf(companyId);
  return plan.modules.has(code) && !isExpired(plan);
};

/** ເມນູທີ່ບໍລິສັດນີ້ບໍ່ໄດ້ຊື້ (path) — ໃຊ້ກັ່ນ /menu/main, /menu/all ແລະ hasMenu */
export const blockedMenus = (plan: CompanyPlan) =>
  new Set(MODULES.filter((m) => !plan.modules.has(m.code)).flatMap((m) => [...m.menus] as string[]));

/** ທົດລອງໃຊ້: ແພັກເກດສູງສຸດທີ່ຍັງຂາຍ (sort ຫຼາຍສຸດ) ເປັນເວລາ TRIAL_DAYS ມື້ ນັບມື້ນີ້ເປັນມື້ທີ 1 */
export const TRIAL_DAYS = 14;
export const trialPlanValues = async () => {
  const pkg = await Package.findOne({ where: { status: 1 }, order: [["sort", "DESC"], ["_uuid", "DESC"]], attributes: ["_uuid"] });
  return {
    package_id: pkg?._uuid ?? null,
    plan_expires_at: nowLao().add(TRIAL_DAYS - 1, "days").format("YYYY-MM-DD"),
    plan_trial: 1,
  };
};

/**
 * ແພັກເກດຮ່າງ (ລາຄາໃຫ້ເຈົ້າຂອງຕັ້ງເອງໃນໜ້າ ຈັດການບໍລິສັດ) — ສ້າງເທື່ອດຽວຕອນ tbl_package ຍັງວ່າງ, ພາຍຫຼັງແກ້ໃນໜ້າເວັບ
 */
const DRAFT_PACKAGES: { code: string; name_la: string; name_en: string; description: string; modules: ModuleCode[]; max_users: number; max_employees: number; sort: number }[] = [
  {
    code: "BASIC", name_la: "ເລີ່ມຕົ້ນ", name_en: "Starter", sort: 1, max_users: 3, max_employees: 10,
    description: "ບັນຊີ ຮັບ-ຈ່າຍ, ເງິນສົດ-ທະນາຄານ, ລູກໜີ້-ເຈົ້າໜີ້ ແລະ ລາຍງານການເງິນ — ສຳລັບຮ້ານ / ທຸລະກິດນ້ອຍ",
    modules: ["accounting", "arap"],
  },
  {
    code: "STANDARD", name_la: "ທຸລະກິດ", name_en: "Business", sort: 2, max_users: 10, max_employees: 50,
    description: "ເລີ່ມຕົ້ນ + ງົບປະມານ, ເງິນກູ້, ພະນັກງານ, ເຂົ້າ-ອອກວຽກ / ລາພັກ ຜ່ານ app ແລະ ເງິນເດືອນ (ລົງບັນຊີເອງ)",
    modules: ["accounting", "arap", "budget", "loans", "hr", "attendance", "payroll"],
  },
  {
    code: "PRO", name_la: "ຄົບຊຸດ", name_en: "Complete", sort: 3, max_users: 30, max_employees: 200,
    description: "ທຸກໂມດູນ: ທຸລະກິດ + ຊັບສົມບັດຄົງທີ່ / ປິດງວດຕາມມາດຕະຖານລາວ, ມອບໝາຍວຽກ ແລະ ຜູ້ຊ່ວຍ AI",
    modules: [...ALL_MODULES],
  },
];

export const seedPackages = async () => {
  if ((await Package.count()) > 0) return;
  const now = new Date();
  await Package.bulkCreate(DRAFT_PACKAGES.map((p) => ({ ...p, modules: JSON.stringify(p.modules), createdAt: now, updatedAt: now })) as any);
  console.log(`🌱 tbl_package: ${DRAFT_PACKAGES.length} draft packages`);
};

export const EXPIRED_MESSAGE = "ໝົດອາຍຸການໃຊ້ງານແລ້ວ — ເບິ່ງ ແລະ ດາວໂຫຼດຂໍ້ມູນໄດ້ຢ່າງດຽວ. ກະລຸນາຕໍ່ອາຍຸເພື່ອເພີ່ມ / ແກ້ໄຂຂໍ້ມູນ";
