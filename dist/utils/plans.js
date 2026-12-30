"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EXPIRED_MESSAGE = exports.seedPackages = exports.trialPlanValues = exports.TRIAL_DAYS = exports.blockedMenus = exports.companyUsesModule = exports.daysLeft = exports.isExpired = exports.isOwnCompany = exports.planOf = exports.forgetPlanCache = exports.moduleOfMenu = exports.moduleOfPath = exports.readModules = exports.withRequired = exports.ALL_MODULES = exports.MODULES = void 0;
const company_1 = __importDefault(require("../models/company"));
const package_1 = __importDefault(require("../models/package"));
const workCalendar_1 = require("../controllers/hr/workCalendar");
/**
 * ແພັກເກດ / ໂມດູນ ຂອງແຕ່ລະບໍລິສັດ (ຂາຍໃຫ້ຫຼາຍບໍລິສັດ — ບໍລິສັດທີ່ບໍ່ໄດ້ຊື້ໂມດູນໃດ ບໍ່ເຫັນ ແລະ ໃຊ້ API ຂອງໂມດູນນັ້ນບໍ່ໄດ້;
 * ບໍລິສັດອື່ນບໍ່ກະທົບ).
 *
 * - ໂມດູນ = ກຸ່ມເມນູ desktop (ບັນຊີ / HR / ສິນເຊື່ອ — path ຂອງ tbl_main_menu, ໜ້າຂອງຂ້ອຍ /me/…) + prefix ຂອງ API ຂອງໂມດູນນັ້ນ;
 *   ແພັກເກດ = ຊຸດຂອງໂມດູນທີ່ຂາຍ (ເລືອກຕອນຂາຍ). ຂໍ້ມູນສະແດງ (ຊື່, ໄອຄອນ, ສີ, ຄຳອະທິບາຍ) ສົ່ງໄປ office ທາງ GET /platform/package.
 *   ເມນູທີ່ບໍ່ຢູ່ໃນໂມດູນໃດ = ພື້ນຖານ ທຸກບໍລິສັດໄດ້ (ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ, ຜູ້ໃຊ້, ປະຕິທິນ, ທີມ/ອະນຸມັດ, ແຈ້ງເຕືອນ).
 *   API ທີ່ຫຼາຍໜ້າໃຊ້ຮ່ວມກັນ (ຜັງບັນຊີ, ລາຍຊື່ພະນັກງານ, ຄູ່ຄ້າ…) ບໍ່ປິດຕາມໂມດູນ — ປິດແຕ່ເມນູ
 * - tbl_company.package_id null = ທຸກໂມດູນ (ບໍລິສັດຂອງເຮົາເອງ, ຕິດຕັ້ງແຍກ); ມີ = ໂມດູນຂອງແພັກເກດ + plan_addons
 * - plan_expires_at ກາຍແລ້ວ (ເວລາລາວ) = ອ່ານ / ດາວໂຫຼດໄດ້ຢ່າງດຽວ: ທຸກ route ທີ່ຂຽນ (requirePermission) ແລະ
 *   ການບັນທຶກຈາກ app ພະນັກງານ ຖືກປະຕິເສດ (402)
 * - ຈຳນວນບັນຊີຜູ້ໃຊ້ / ພະນັກງານທີ່ເຮັດວຽກຢູ່: plan_max_* ຂອງບໍລິສັດ ຫຼື max_* ຂອງແພັກເກດ (null = ບໍ່ຈຳກັດ)
 */
exports.MODULES = [
    // ບັນຊີ — ກອບ "ບັນຊີ" ຂອງ desktop ລວມທັງ ຕັ້ງຄ່າບັນຊີ. ບໍລິສັດທີ່ບໍ່ມີໂມດູນນີ້ ຕັ້ງ ອັດຕາແລກປ່ຽນ / ທະນາຄານ / ລະຫັດຜ່ານເມນູ
    // ຢູ່ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ (/hr — bansi HR_MENU ກຸ່ມ "ທົ່ວໄປ")
    {
        code: "accounting", name_la: "ບັນຊີ", name_en: "Accounting", icon: "fa-calculator", tone: "cyan", requires: [],
        description: "ປຶ້ມບັນຊີ, ເງິນສົດ-ທະນາຄານ, ລູກໜີ້-ເຈົ້າໜີ້, ງົບປະມານ, ຊັບສົມບັດຄົງທີ່, ປິດງວດ ແລະ ລາຍງານການເງິນ",
        menus: [
            "/account/journal", "/account/chart", "/account/ledger", "/account/cash-bank", "/account/trial-balance", "/account/statements",
            "/account/receivable", "/account/payable", "/account/budget", "/account/fixed-assets", "/account/closing", "/account/setting",
        ],
        api: ["/budget", "/fixed-asset", "/period-close", "/fx-reval", "/bank-rec"],
    },
    // HR — ກອບ "ບຸກຄະລາກອນ" (ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ /hr = ພື້ນຖານ) + ໜ້າຂອງຂ້ອຍທີ່ເປັນຂອງ HR + app ພະນັກງານ (ຜູ້ຊ່ວຍ AI)
    // + CRM (ໃບສະເໜີລາຄາ, ຕິດຕາມລູກຄ້າ — ມາກັບ HR ບໍ່ຂາຍແຍກ; ລາຍຊື່ລູກຄ້າດຽວກັບບັນຊີ ແລະ /partner ບໍ່ປິດຕາມໂມດູນ)
    // ໜ້າ "ວຽກຂອງຂ້ອຍ" (/me/tasks) ມີແຜນວຽກ + ບັນທຶກ (ພື້ນຖານ) ນຳ — ໜ້າເວັບຊ່ອນແຕ່ແຖບວຽກທີ່ໄດ້ຮັບ / ມອບໝາຍ
    {
        code: "hr", name_la: "HR", name_en: "HR", icon: "fa-people-group", tone: "sky", requires: [],
        description: "ພະນັກງານ, ເຂົ້າ-ອອກວຽກ / ລາພັກ ຜ່ານ app, ເງິນເດືອນ, ຊັບສິນທີ່ເບີກ, ມອບໝາຍວຽກ, ການປະຊຸມ, ສະເໜີງົບ, CRM (ໃບສະເໜີລາຄາ, ຕິດຕາມລູກຄ້າ) ແລະ ຜູ້ຊ່ວຍ AI ໃນ app ພະນັກງານ",
        menus: ["/hr/employees", "/hr/movements", "/hr/resignations", "/hr/assets", "/hr/appraisals", "/hr/attendance", "/hr/payroll", "/hr/tasks", "/hr/meetings", "/hr/budget-requests", "/crm/quotations", "/me/work", "/me/pay", "/me/budget"],
        api: ["/attendance", "/leave", "/correction", "/overtime", "/shift", "/swap", "/movement", "/resignation", "/asset", "/appraisal", "/payroll", "/advance", "/allowance", "/welfare", "/extra-pay", "/task", "/meeting", "/budget-request", "/crm", "/app/ai", "/app/voice"],
    },
    // ສິນເຊື່ອ — ກອບ "ສິນເຊື່ອ ແລະ ເງິນກູ້" (ລວມ ເງິນກູ້ /account/loans); ລົງບັນຊີປ່ອຍກູ້ / ຮັບຊຳລະ → ຕ້ອງມີບັນຊີ
    {
        code: "credit", name_la: "ສິນເຊື່ອ", name_en: "Credit", icon: "fa-hand-holding-dollar", tone: "emerald", requires: ["accounting"],
        description: "ລູກຄ້າສິນເຊື່ອ, ຄຳຮ້ອງ-ອະນຸມັດ, ສັນຍາ, ຮັບຊຳລະ / ຕິດຕາມໜີ້, ຈັດຊັ້ນໜີ້, ລາຍງານ ແລະ ເງິນກູ້",
        menus: [
            "/account/loans", "/credit/overview", "/credit/customers", "/credit/applications", "/credit/contracts",
            "/credit/collections", "/credit/classification", "/credit/reports", "/credit/settings",
        ],
        api: ["/loan", "/credit"],
    },
    // ໂມດູນໃໝ່: ເພີ່ມອີກແຖວໃນນີ້ (code, ຊື່, ໄອຄອນ, ເມນູ, prefix ຂອງ API) — office ແລະ ເວັບ bansi ອ່ານຈາກນີ້ເອງ
];
const CODES = new Set(exports.MODULES.map((m) => m.code));
exports.ALL_MODULES = exports.MODULES.map((m) => m.code);
/** ລວມໂມດູນທີ່ຕ້ອງມີນຳ (ສິນເຊື່ອ → ບັນຊີ …) */
const withRequired = (codes) => {
    const set = new Set(codes);
    for (const m of exports.MODULES)
        if (set.has(m.code))
            m.requires.forEach((code) => set.add(code));
    return set;
};
exports.withRequired = withRequired;
/** JSON / array → ລະຫັດໂມດູນທີ່ມີແທ້ (ອັນອື່ນຖືກຂ້າມ), ລຽງຕາມ MODULES */
const readModules = (value) => {
    let list = value;
    if (typeof value === "string") {
        try {
            list = JSON.parse(value);
        }
        catch {
            list = [];
        }
    }
    const picked = new Set(Array.isArray(list) ? list.map(String).filter((code) => CODES.has(code)) : []);
    return exports.ALL_MODULES.filter((code) => picked.has(code));
};
exports.readModules = readModules;
/** ໂມດູນຂອງ API path (ເຊັ່ນ "/payroll/fetch") — null = ບໍ່ຂຶ້ນກັບໂມດູນ */
const moduleOfPath = (path) => exports.MODULES.find((m) => m.api.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) ?? null;
exports.moduleOfPath = moduleOfPath;
/** ໂມດູນຂອງເມນູ (path ຂອງ tbl_main_menu / ໜ້າເວັບ) — null = ເມນູພື້ນຖານ */
const moduleOfMenu = (path) => exports.MODULES.find((m) => m.menus.includes(path)) ?? null;
exports.moduleOfMenu = moduleOfMenu;
const CACHE_MS = 60000;
const cache = new Map();
/** ລືມແພັກເກດທີ່ຈຳໄວ້ (ຫຼັງເຈົ້າຂອງລະບົບປ່ຽນແພັກເກດ / ແພັກເກດ / ສ້າງບໍລິສັດ) */
const forgetPlanCache = () => cache.clear();
exports.forgetPlanCache = forgetPlanCache;
const positive = (value) => (value === null || value === undefined || value === "" ? null : Math.max(0, Number(value) || 0));
/** ແພັກເກດຂອງບໍລິສັດ (ຈຳໄວ້ 1 ນາທີ). ບໍ່ພົບບໍລິສັດ = ທຸກໂມດູນ (ບໍ່ປິດຂອງທີ່ມີຢູ່ ເພາະຂໍ້ມູນຜິດ) */
const planOf = async (companyId) => {
    const hit = cache.get(companyId);
    if (hit && Date.now() - hit.at < CACHE_MS)
        return hit.plan;
    const company = await company_1.default.findByPk(companyId, {
        attributes: ["_uuid", "package_id", "plan_expires_at", "plan_trial", "plan_addons", "plan_max_users", "plan_max_employees", "billing_cycle"],
        raw: true,
    });
    const pkg = company?.package_id ? await package_1.default.findByPk(company.package_id, { raw: true }) : null;
    const all = !pkg;
    const plan = {
        packageId: pkg?._uuid ?? null,
        packageCode: pkg?.code ?? null,
        packageName: pkg?.name_la ?? null,
        packageNameEn: pkg?.name_en ?? null,
        modules: (0, exports.withRequired)(all ? exports.ALL_MODULES : [...(0, exports.readModules)(pkg.modules), ...(0, exports.readModules)(company?.plan_addons)]),
        expiresAt: company?.plan_expires_at ?? null,
        trial: Number(company?.plan_trial) === 1,
        billingCycle: company?.billing_cycle ?? null,
        maxUsers: positive(company?.plan_max_users) ?? positive(pkg?.max_users),
        maxEmployees: positive(company?.plan_max_employees) ?? positive(pkg?.max_employees),
    };
    cache.set(companyId, { plan, at: Date.now() });
    return plan;
};
exports.planOf = planOf;
/**
 * ບໍລິສັດຂອງເຈົ້າຂອງລະບົບເອງ (ຫຼື ຕິດຕັ້ງແຍກ) ບໍ່ແມ່ນລູກຄ້າ — ບໍ່ມີແພັກເກດ, ບໍ່ທົດລອງ, ບໍ່ມີງວດຈ່າຍ ແລະ ບໍ່ໝົດອາຍຸ.
 * ອ່ານຈາກແຖວບໍລິສັດໂດຍກົງ ບໍ່ຜ່ານ planOf: ແພັກເກດທີ່ຖືກລຶບ ຫຼື ບໍລິສັດທີ່ບໍ່ພົບ ຕ້ອງບໍ່ກາຍເປັນ "ບໍລິສັດເຮົາເອງ"
 */
const isOwnCompany = async (companyId) => {
    if (!companyId)
        return false;
    const company = await company_1.default.findByPk(companyId, {
        attributes: ["_uuid", "package_id", "plan_expires_at", "plan_trial", "billing_cycle"], raw: true,
    });
    return !!company && !company.package_id && !company.plan_expires_at && !company.billing_cycle && Number(company.plan_trial) !== 1;
};
exports.isOwnCompany = isOwnCompany;
/** ມື້ນີ້ຕາມເວລາລາວ "YYYY-MM-DD" */
const todayLao = () => (0, workCalendar_1.nowLao)().format("YYYY-MM-DD");
/** ໝົດອາຍຸແລ້ວບໍ (ໃຊ້ໄດ້ຮອດ plan_expires_at ລວມມື້ນັ້ນ) */
const isExpired = (plan) => !!plan.expiresAt && plan.expiresAt < todayLao();
exports.isExpired = isExpired;
/** ເຫຼືອຈັກມື້ (0 = ມື້ສຸດທ້າຍ, ລົບ = ໝົດມາແລ້ວຈັກມື້) — null = ບໍ່ໝົດອາຍຸ */
const daysLeft = (plan) => {
    if (!plan.expiresAt)
        return null;
    return Math.round((Date.parse(`${plan.expiresAt}T00:00:00Z`) - Date.parse(`${todayLao()}T00:00:00Z`)) / 86400000);
};
exports.daysLeft = daysLeft;
/** ວຽກອັດຕະໂນມັດຂອງໂມດູນ (ເຊັ່ນ ເຕືອນສະແກນອອກ) ເຮັດໃຫ້ບໍລິສັດນີ້ບໍ — ມີໂມດູນ ແລະ ຍັງບໍ່ໝົດອາຍຸ */
const companyUsesModule = async (companyId, code) => {
    const plan = await (0, exports.planOf)(companyId);
    return plan.modules.has(code) && !(0, exports.isExpired)(plan);
};
exports.companyUsesModule = companyUsesModule;
/** ເມນູທີ່ບໍລິສັດນີ້ບໍ່ໄດ້ຊື້ (path) — ໃຊ້ກັ່ນ /menu/main, /menu/all ແລະ hasMenu */
const blockedMenus = (plan) => new Set(exports.MODULES.filter((m) => !plan.modules.has(m.code)).flatMap((m) => [...m.menus]));
exports.blockedMenus = blockedMenus;
/** ທົດລອງໃຊ້: ແພັກເກດສູງສຸດທີ່ຍັງຂາຍ (sort ຫຼາຍສຸດ) ເປັນເວລາ TRIAL_DAYS ມື້ ນັບມື້ນີ້ເປັນມື້ທີ 1 */
exports.TRIAL_DAYS = 14;
const trialPlanValues = async () => {
    const pkg = await package_1.default.findOne({ where: { status: 1 }, order: [["sort", "DESC"], ["_uuid", "DESC"]], attributes: ["_uuid"] });
    return {
        package_id: pkg?._uuid ?? null,
        plan_expires_at: (0, workCalendar_1.nowLao)().add(exports.TRIAL_DAYS - 1, "days").format("YYYY-MM-DD"),
        plan_trial: 1,
    };
};
exports.trialPlanValues = trialPlanValues;
/**
 * ແພັກເກດຮ່າງ (ລາຄາໃຫ້ເຈົ້າຂອງຕັ້ງເອງໃນໜ້າ ຈັດການບໍລິສັດ) — ສ້າງເທື່ອດຽວຕອນ tbl_package ຍັງວ່າງ, ພາຍຫຼັງແກ້ໃນໜ້າເວັບ
 */
const DRAFT_PACKAGES = [
    {
        code: "BASIC", name_la: "ເລີ່ມຕົ້ນ", name_en: "Starter", sort: 1, max_users: 3, max_employees: 10,
        description: "ບັນຊີ — ສຳລັບຮ້ານ / ທຸລະກິດນ້ອຍ",
        modules: ["accounting"],
    },
    {
        code: "STANDARD", name_la: "ທຸລະກິດ", name_en: "Business", sort: 2, max_users: 10, max_employees: 50,
        description: "ບັນຊີ + HR (ພະນັກງານ, ເຂົ້າ-ອອກວຽກ, ເງິນເດືອນ)",
        modules: ["accounting", "hr"],
    },
    {
        code: "PRO", name_la: "ຄົບຊຸດ", name_en: "Complete", sort: 3, max_users: 30, max_employees: 200,
        description: "ທຸກໂມດູນ: ບັນຊີ + HR + ສິນເຊື່ອ",
        modules: [...exports.ALL_MODULES],
    },
];
const seedPackages = async () => {
    if ((await package_1.default.count()) > 0)
        return;
    const now = new Date();
    await package_1.default.bulkCreate(DRAFT_PACKAGES.map((p) => ({ ...p, modules: JSON.stringify(p.modules), createdAt: now, updatedAt: now })));
    console.log(`🌱 tbl_package: ${DRAFT_PACKAGES.length} draft packages`);
};
exports.seedPackages = seedPackages;
exports.EXPIRED_MESSAGE = "ໝົດອາຍຸການໃຊ້ງານແລ້ວ — ເບິ່ງ ແລະ ດາວໂຫຼດຂໍ້ມູນໄດ້ຢ່າງດຽວ. ກະລຸນາຕໍ່ອາຍຸເພື່ອເພີ່ມ / ແກ້ໄຂຂໍ້ມູນ";
