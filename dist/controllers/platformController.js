"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateCompanyInfo = exports.setCompanyStatus = exports.createCompany = exports.listCompanies = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const company_1 = __importDefault(require("../models/company"));
const userModel_1 = __importDefault(require("../models/userModel"));
const utils_1 = require("../utils");
const tenant_1 = require("../utils/tenant");
const currency_1 = require("../utils/currency");
const seedDefaults_1 = require("../utils/seedDefaults");
const glSeed_1 = require("./bansi/glSeed");
const auth_1 = require("../middleware/auth");
const package_1 = __importDefault(require("../models/package"));
const plans_1 = require("../utils/plans");
const platformBilling_1 = require("./platformBilling");
const district_1 = __importDefault(require("../models/district"));
const accountSettingController_1 = require("./bansi/accountSettingController");
const hrHelpers_1 = require("./hr/hrHelpers");
const uploadFile_1 = require("../utils/uploadFile");
/**
 * ຈັດການບໍລິສັດ (ເຈົ້າຂອງລະບົບ — ຂາຍໃຫ້ຫຼາຍບໍລິສັດໃຊ້ api ດຽວ): ລາຍຊື່, ສ້າງບໍລິສັດ + ຜູ້ດູແລຄົນທຳອິດ, ເປີດ / ປິດ.
 * ເຂົ້າໄດ້ສະເພາະບັນຊີເຈົ້າຂອງລະບົບ (tbl_platform_admin, requirePlatformAdmin ໃນ platformAuth) — ບັນຊີຂອງບໍລິສັດເຂົ້າບໍ່ໄດ້
 */
const PHONE = /^\d{6,20}$/;
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
/** ພິກັດ (|ຄ່າ| ≤ limit) ທົດສະນິຍົມ 7 ຕຳແໜ່ງ — ຫວ່າງ = null, ຜິດ = NaN (ຄືກັບ companyController) */
const coordinate = (value, limit) => {
    if (value === undefined || value === null || String(value).trim() === "")
        return null;
    const n = Number(value);
    return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e7) / 1e7 : NaN;
};
/**
 * ຂໍ້ມູນບໍລິສັດຈາກຟອມ (ຄືກັບໜ້າ ຂໍ້ມູນບໍລິສັດ ຂອງ bansi): ຊື່ ລາວ / ອັງກິດ, ເບີໂທ 2 ເບີ, ເມືອງ (ແຂວງຕາມເມືອງ), ບ້ານ, ເລກອາກອນ,
 * ທີ່ຕັ້ງ latitude + longitude (ບໍ່ບັງຄັບ — ໃສ່ທັງສອງ ຫຼື ບໍ່ໃສ່ທັງສອງ; ບໍລິສັດໃຊ້ເປັນຈຸດສະແກນເຂົ້າ-ອອກວຽກ).
 * partial = ແກ້: ສົ່ງສະເພາະຖັນທີ່ປ່ຽນ. ເລກອາກອນເກັບຢູ່ tbl_account_setting ຂອງບໍລິສັດ
 */
const parseCompanyInfo = async (body, partial) => {
    const values = {};
    const has = (key) => !partial || body[key] !== undefined;
    if (has("name_la")) {
        const name = String(body.name_la ?? "").trim();
        if (!name)
            return { error: "ກະລຸນາໃສ່ຊື່ບໍລິສັດ" };
        values.name_la = name.slice(0, 200);
    }
    if (has("name_en"))
        values.name_en = text(body.name_en, 200);
    if (has("phone1"))
        values.phone1 = text(body.phone1, 30);
    if (has("phone2"))
        values.phone2 = text(body.phone2, 30);
    if (has("village"))
        values.village = text(body.village, 150);
    if (has("district_id")) {
        const districtId = Number(body.district_id) || null;
        if (districtId && !(await district_1.default.findByPk(districtId, { attributes: ["_uuid"] })))
            return { error: "ບໍ່ພົບເມືອງທີ່ເລືອກ" };
        values.district_id = districtId;
    }
    if (has("latitude") || has("longitude")) {
        const latitude = coordinate(body.latitude, 90);
        const longitude = coordinate(body.longitude, 180);
        if (Number.isNaN(latitude) || Number.isNaN(longitude))
            return { error: "ພິກັດບໍ່ຖືກຕ້ອງ" };
        if ((latitude === null) !== (longitude === null))
            return { error: "ກະລຸນາໃສ່ພິກັດໃຫ້ຄົບທັງ latitude ແລະ longitude" };
        values.latitude = latitude;
        values.longitude = longitude;
    }
    return { values, taxId: body.tax_id === undefined ? undefined : text(body.tax_id, 50) };
};
/** ທີ່ຢູ່ (ເມືອງ → ແຂວງ), ເລກອາກອນ ແລະ ຜູ້ດູແລຄົນທຳອິດ ຂອງທຸກບໍລິສັດ — ສຳລັບລາຍຊື່ບໍລິສັດ */
const companyExtras = async () => {
    const [districts, taxes, admins] = await Promise.all([
        database_1.default.query(`SELECT d._uuid, d.district_name, d.district_name_en, d.district_name_cn,
              d.province_id, p.province_name, p.province_name_en, p.province_name_cn
         FROM tbl_district d LEFT JOIN tbl_province p ON p._uuid = d.province_id`, { type: sequelize_1.QueryTypes.SELECT }),
        database_1.default.query("SELECT company_id, tax_id FROM tbl_account_setting WHERE company_id IS NOT NULL ORDER BY _uuid", { type: sequelize_1.QueryTypes.SELECT }),
        database_1.default.query(`SELECT company_id, user_name, phones FROM tbl_users
        WHERE company_id IS NOT NULL AND type_user = 1 ORDER BY user_uuid`, { type: sequelize_1.QueryTypes.SELECT }),
    ]);
    const taxOf = new Map();
    taxes.forEach((t) => !taxOf.has(Number(t.company_id)) && taxOf.set(Number(t.company_id), t.tax_id));
    const adminOf = new Map();
    admins.forEach((a) => !adminOf.has(Number(a.company_id)) && adminOf.set(Number(a.company_id), { user_name: a.user_name, phones: a.phones }));
    return { district: new Map(districts.map((d) => [Number(d._uuid), d])), taxOf, adminOf };
};
/** GET /platform/company — ທຸກບໍລິສັດ + ຈຳນວນຜູ້ໃຊ້ / ພະນັກງານ */
const listCompanies = async (_req, res) => {
    try {
        const data = await (0, tenant_1.runAsSystem)(async () => {
            const companies = await company_1.default.findAll({
                attributes: [
                    "_uuid", "name_la", "name_en", "phone1", "phone2", "district_id", "village", "latitude", "longitude", "logo", "status", "createdAt",
                    "package_id", "plan_expires_at", "plan_trial", "plan_addons", "plan_max_users", "plan_max_employees",
                    "billing_cycle", "billing_price", "billing_currency",
                ],
                order: [["_uuid", "ASC"]],
                raw: true,
            });
            const packages = new Map((await package_1.default.findAll({ raw: true })).map((p) => [p._uuid, p]));
            const counts = await database_1.default.query(`SELECT c._uuid AS company_id,
           (SELECT COUNT(*) FROM tbl_users u WHERE u.company_id = c._uuid AND u.status = 1) AS users,
           (SELECT COUNT(*) FROM tbl_employee e WHERE e.company_id = c._uuid AND e.status = 1) AS employees
         FROM tbl_company c`, { type: sequelize_1.QueryTypes.SELECT });
            const byId = new Map(counts.map((c) => [Number(c.company_id), c]));
            const paid = await (0, platformBilling_1.paymentTotals)();
            const { district, taxOf, adminOf } = await companyExtras();
            return companies.map((c) => {
                const pkg = c.package_id ? packages.get(c.package_id) : undefined;
                const plan = { expiresAt: c.plan_expires_at };
                const place = c.district_id ? district.get(Number(c.district_id)) : undefined;
                return {
                    ...c,
                    logo_url: (0, hrHelpers_1.companyLogoUrl)(c.logo),
                    latitude: c.latitude === null ? null : Number(c.latitude),
                    longitude: c.longitude === null ? null : Number(c.longitude),
                    province_id: place ? Number(place.province_id) : null,
                    district_name: place?.district_name ?? null,
                    district_name_en: place?.district_name_en ?? null,
                    district_name_cn: place?.district_name_cn ?? null,
                    province_name: place?.province_name ?? null,
                    province_name_en: place?.province_name_en ?? null,
                    province_name_cn: place?.province_name_cn ?? null,
                    tax_id: taxOf.get(c._uuid) ?? null,
                    admin: adminOf.get(c._uuid) ?? null,
                    plan_addons: (0, plans_1.readModules)(c.plan_addons),
                    billing_price: c.billing_price === null ? null : Number(c.billing_price),
                    billing_currency: c.billing_price === null ? null : (0, currency_1.currencyOf)(c.billing_currency),
                    package: pkg ? {
                        _uuid: pkg._uuid, code: pkg.code, name_la: pkg.name_la, max_users: pkg.max_users, max_employees: pkg.max_employees,
                        currency: (0, currency_1.currencyOf)(pkg.currency),
                        price_month: pkg.price_month === null ? null : Number(pkg.price_month),
                        price_year: pkg.price_year === null ? null : Number(pkg.price_year),
                        price_once: pkg.price_once === null ? null : Number(pkg.price_once),
                    } : null,
                    payments: paid.get(c._uuid) ?? platformBilling_1.NO_PAYMENTS,
                    days_left: (0, plans_1.daysLeft)(plan),
                    expired: (0, plans_1.isExpired)(plan),
                    users: Number(byId.get(c._uuid)?.users ?? 0),
                    employees: Number(byId.get(c._uuid)?.employees ?? 0),
                };
            });
        });
        res.status(200).json({ data });
    }
    catch (error) {
        console.error("listCompanies:", error);
        res.status(500).json({ message: "Error fetching companies" });
    }
};
exports.listCompanies = listCompanies;
/**
 * POST /platform/company { name_la, name_en?, phone1?, phone2?, district_id?, village?, tax_id?, latitude?, longitude?,
 *   package_id?, expires_at?, trial?, billing_cycle?, billing_price?, billing_currency?,
 *   payment?: { periods, amount, currency?, paid_at?, method?, note? }, admin: { user_name, phones, password } }
 * ສ້າງບໍລິສັດ → ຂໍ້ມູນເລີ່ມຕົ້ນຂອງບໍລິສັດ (ເມນູ, ຕັ້ງຄ່າບັນຊີ, ຜັງບັນຊີ …) → ຜູ້ດູແລຄົນທຳອິດ (ລະດັບສູງສຸດ, ສິດເຕັມ)
 * → ການຈ່າຍງວດທຳອິດ (ຖ້າສົ່ງ payment: ວັນໝົດອາຍຸນັບຈາກມື້ນີ້ຕາມແບບການຂາຍ, ຊື້ຂາດ = ບໍ່ໝົດອາຍຸ)
 */
const createCompany = async (req, res) => {
    const body = req.body ?? {};
    const admin = body.admin ?? {};
    const phones = String(admin.phones ?? "").replace(/[\s-]/g, "");
    const password = String(admin.password ?? "");
    if (!String(body.name_la ?? "").trim())
        return void res.status(400).json({ message: "ກະລຸນາໃສ່ຊື່ບໍລິສັດ" });
    if (!PHONE.test(phones) || password.length < 6) {
        return void res.status(400).json({ message: "ຜູ້ດູແລ: ເບີໂທ (ຕົວເລກ 6–20 ຕົວ) ແລະ ລະຫັດຜ່ານຢ່າງໜ້ອຍ 6 ຕົວ" });
    }
    try {
        const taken = await (0, tenant_1.runAsSystem)(() => userModel_1.default.count({ where: { phones } }));
        if (taken)
            return void res.status(400).json({ message: `ເບີ ${phones} ມີບັນຊີແລ້ວ (ຢູ່ບໍລິສັດອື່ນ ຫຼື ບໍລິສັດນີ້)` });
        const info = await parseCompanyInfo(body, false);
        if ("error" in info)
            return void res.status(400).json({ message: info.error });
        const name = String(info.values.name_la);
        // ແພັກເກດ: ສົ່ງມາ = ຕາມນັ້ນ (package_id null = ທຸກໂມດູນ), ບໍ່ສົ່ງ = ທົດລອງໃຊ້ TRIAL_DAYS ມື້
        let plan;
        if (body.package_id === undefined)
            plan = await (0, plans_1.trialPlanValues)();
        else {
            const pkg = body.package_id === null ? null : await package_1.default.findByPk(Number(body.package_id), { attributes: ["_uuid"] });
            if (body.package_id !== null && !pkg)
                return void res.status(400).json({ message: "ບໍ່ພົບແພັກເກດ" });
            const expires = body.expires_at ? String(body.expires_at).slice(0, 10) : null;
            if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires))
                return void res.status(400).json({ message: "ວັນໝົດອາຍຸບໍ່ຖືກຕ້ອງ (YYYY-MM-DD)" });
            plan = { package_id: pkg?._uuid ?? null, plan_expires_at: expires, plan_trial: body.trial ? 1 : 0 };
        }
        // ແບບການຂາຍ + ງວດທຳອິດ — ກວດກ່ອນສ້າງ (ຜິດ = ບໍ່ສ້າງຫຍັງເລີຍ); ທົດລອງໃຊ້ = ບໍ່ມີ
        let firstPayment = null;
        if (body.package_id !== undefined) {
            if (body.billing_cycle !== undefined && body.billing_cycle !== null && !(0, platformBilling_1.isCycle)(body.billing_cycle)) {
                return void res.status(400).json({ message: "ແບບການຂາຍ: month, year ຫຼື once" });
            }
            const price = body.billing_price === undefined || body.billing_price === null || body.billing_price === "" ? null : Number(body.billing_price);
            if (price !== null && !(Number.isFinite(price) && price >= 0))
                return void res.status(400).json({ message: "ລາຄາຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ" });
            plan.billing_cycle = body.billing_cycle ?? null;
            const currency = (0, currency_1.parseCurrency)(body.billing_currency);
            if (!currency)
                return void res.status(400).json({ message: currency_1.CURRENCY_ERROR });
            plan.billing_price = price;
            plan.billing_currency = price === null ? null : currency;
            if (body.payment) {
                const input = (0, platformBilling_1.parsePayment)(body.payment, body.billing_cycle ?? null);
                if ("error" in input)
                    return void res.status(400).json({ message: input.error });
                firstPayment = input;
            }
        }
        const company = await (0, tenant_1.runAsSystem)(() => company_1.default.create({ ...info.values, status: 1, ...plan }));
        const companyId = company._uuid;
        const user = await (0, tenant_1.runAsCompany)(companyId, async () => {
            await (0, seedDefaults_1.seedCompanyDefaults)();
            await (0, glSeed_1.seedGlCompany)();
            if (info.taxId)
                await (await (0, accountSettingController_1.loadAccountSetting)()).update({ tax_id: info.taxId });
            return userModel_1.default.create({
                user_uuid: await (0, utils_1.maxid)(userModel_1.default, "user_uuid"),
                type_user: 1,
                user_name: String(admin.user_name ?? "").trim() || "admin",
                phones,
                password: bcryptjs_1.default.hashSync(password, 10),
                status: 1,
                deletes: 1,
                updates: 1,
                creates: 1,
            });
        });
        if (firstPayment)
            await (0, platformBilling_1.applyPayment)(company, firstPayment, req.platformAdmin?._uuid ?? null);
        (0, auth_1.forgetCompanyCache)();
        (0, plans_1.forgetPlanCache)();
        res.status(201).json({
            message: "ສ້າງບໍລິສັດແລ້ວ",
            data: { _uuid: companyId, name_la: name, expires_at: company.plan_expires_at, admin: { user_uuid: user.user_uuid, phones } },
        });
    }
    catch (error) {
        console.error("createCompany:", error);
        res.status(500).json({ message: "Error creating company" });
    }
};
exports.createCompany = createCompany;
/** PUT /platform/company/:id/status { status: 0|1 } — ປິດ = ທຸກບັນຊີຂອງບໍລິສັດນັ້ນໃຊ້ບໍ່ໄດ້ທັນທີ */
const setCompanyStatus = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const status = Number(req.body?.status) === 1 ? 1 : 0;
        const row = await (0, tenant_1.runAsSystem)(() => company_1.default.findByPk(id));
        if (!row)
            return void res.status(404).json({ message: "ບໍ່ພົບບໍລິສັດ" });
        await row.update({ status, updatedAt: new Date() });
        (0, auth_1.forgetCompanyCache)();
        res.status(200).json({ message: status ? "ເປີດໃຊ້ແລ້ວ" : "ລະງັບແລ້ວ", data: { _uuid: id, status } });
    }
    catch (error) {
        console.error("setCompanyStatus:", error);
        res.status(500).json({ message: "Error updating company" });
    }
};
exports.setCompanyStatus = setCompanyStatus;
const uploadedLogo = (req) => req.file?.filename;
/**
 * PUT /platform/company/:id (multipart) { name_la?, name_en?, phone1?, phone2?, district_id?, village?, tax_id?, latitude?, longitude?,
 *   logo (file)?, remove_logo? }
 * ແກ້ຂໍ້ມູນບໍລິສັດ — ສົ່ງສະເພາະຖັນທີ່ປ່ຽນ; ໂລໂກ້ໃໝ່ = ໄຟລ໌ເກົ່າຖືກລຶບ
 */
const updateCompanyInfo = async (req, res) => {
    const uploaded = uploadedLogo(req);
    const discard = () => uploaded && (0, uploadFile_1.deleteFile)(hrHelpers_1.COMPANY_FOLDER, uploaded);
    try {
        const id = Number(req.params.id);
        const row = await (0, tenant_1.runAsSystem)(() => company_1.default.findByPk(id));
        if (!row) {
            discard();
            return void res.status(404).json({ message: "ບໍ່ພົບບໍລິສັດ" });
        }
        const info = await parseCompanyInfo(req.body ?? {}, true);
        if ("error" in info) {
            discard();
            return void res.status(400).json({ message: info.error });
        }
        const removeLogo = Number(req.body?.remove_logo) === 1;
        const oldLogo = uploaded || removeLogo ? row.logo : null;
        if (uploaded || removeLogo)
            info.values.logo = uploaded ?? null;
        await row.update({ ...info.values, updatedAt: new Date() });
        if (info.taxId !== undefined)
            await (0, tenant_1.runAsCompany)(id, async () => (await (0, accountSettingController_1.loadAccountSetting)()).update({ tax_id: info.taxId }));
        if (oldLogo)
            (0, uploadFile_1.deleteFile)(hrHelpers_1.COMPANY_FOLDER, oldLogo);
        (0, auth_1.forgetCompanyCache)();
        res.status(200).json({ message: "ບັນທຶກຂໍ້ມູນບໍລິສັດແລ້ວ", data: { _uuid: id, logo_url: (0, hrHelpers_1.companyLogoUrl)(row.logo) } });
    }
    catch (error) {
        discard();
        console.error("updateCompanyInfo:", error);
        res.status(500).json({ message: "Error updating company" });
    }
};
exports.updateCompanyInfo = updateCompanyInfo;
