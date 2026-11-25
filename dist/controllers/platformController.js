"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.setCompanyStatus = exports.createCompany = exports.listCompanies = exports.requirePlatformAdmin = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const company_1 = __importDefault(require("../models/company"));
const userModel_1 = __importDefault(require("../models/userModel"));
const utils_1 = require("../utils");
const tenant_1 = require("../utils/tenant");
const seedDefaults_1 = require("../utils/seedDefaults");
const glSeed_1 = require("./bansi/glSeed");
const auth_1 = require("../middleware/auth");
const package_1 = __importDefault(require("../models/package"));
const plans_1 = require("../utils/plans");
/**
 * ຈັດການບໍລິສັດ (ເຈົ້າຂອງລະບົບ — ຂາຍໃຫ້ຫຼາຍບໍລິສັດໃຊ້ api ດຽວ): ລາຍຊື່, ສ້າງບໍລິສັດ + ຜູ້ດູແລຄົນທຳອິດ, ລະງັບ/ເປີດ.
 * ເຂົ້າໄດ້ສະເພາະບັນຊີທີ່ເບີໂທຢູ່ໃນ PLATFORM_ADMIN_PHONES (.env, ຂັ້ນດ້ວຍຈຸດ) — ບໍ່ຕັ້ງ = ບໍ່ມີໃຜເຂົ້າໄດ້.
 * ຕິດຕັ້ງໃຫ້ບໍລິສັດດຽວໃນໂດເມນຂອງເຂົາ (ຂາຍຍົກ) ບໍ່ຕ້ອງຕັ້ງ — ລະບົບໃຊ້ບໍລິສັດດຽວນັ້ນເອງ
 */
const PHONE = /^\d{6,20}$/;
const platformPhones = () => (process.env.PLATFORM_ADMIN_PHONES ?? "").split(",").map((p) => p.replace(/[\s-]/g, "")).filter(Boolean);
const requirePlatformAdmin = (req, res, next) => {
    const phone = String(req.user?.phones ?? "").replace(/[\s-]/g, "");
    if (req.user?.typ || !phone || !platformPhones().includes(phone)) {
        res.status(403).json({ message: "ສະເພາະເຈົ້າຂອງລະບົບ" });
        return;
    }
    next();
};
exports.requirePlatformAdmin = requirePlatformAdmin;
/** GET /platform/company — ທຸກບໍລິສັດ + ຈຳນວນຜູ້ໃຊ້ / ພະນັກງານ */
const listCompanies = async (_req, res) => {
    try {
        const data = await (0, tenant_1.runAsSystem)(async () => {
            const companies = await company_1.default.findAll({
                attributes: [
                    "_uuid", "name_la", "name_en", "phone1", "status", "createdAt",
                    "package_id", "plan_expires_at", "plan_trial", "plan_addons", "plan_max_users", "plan_max_employees",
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
            return companies.map((c) => {
                const pkg = c.package_id ? packages.get(c.package_id) : undefined;
                const plan = { expiresAt: c.plan_expires_at };
                return {
                    ...c,
                    plan_addons: (0, plans_1.readModules)(c.plan_addons),
                    package: pkg ? { _uuid: pkg._uuid, code: pkg.code, name_la: pkg.name_la, max_users: pkg.max_users, max_employees: pkg.max_employees } : null,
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
 * POST /platform/company { name_la, name_en?, phone1?, package_id?, expires_at?, trial?, admin: { user_name, phones, password } }
 * ສ້າງບໍລິສັດ → ຂໍ້ມູນເລີ່ມຕົ້ນຂອງບໍລິສັດ (ເມນູ, ຕັ້ງຄ່າບັນຊີ, ຜັງບັນຊີ …) → ຜູ້ດູແລຄົນທຳອິດ (ລະດັບສູງສຸດ, ສິດເຕັມ)
 */
const createCompany = async (req, res) => {
    const body = req.body ?? {};
    const name = String(body.name_la ?? "").trim();
    const admin = body.admin ?? {};
    const phones = String(admin.phones ?? "").replace(/[\s-]/g, "");
    const password = String(admin.password ?? "");
    if (!name)
        return void res.status(400).json({ message: "ກະລຸນາໃສ່ຊື່ບໍລິສັດ" });
    if (!PHONE.test(phones) || password.length < 6) {
        return void res.status(400).json({ message: "ຜູ້ດູແລ: ເບີໂທ (ຕົວເລກ 6–20 ຕົວ) ແລະ ລະຫັດຜ່ານຢ່າງໜ້ອຍ 6 ຕົວ" });
    }
    try {
        const taken = await (0, tenant_1.runAsSystem)(() => userModel_1.default.count({ where: { phones } }));
        if (taken)
            return void res.status(400).json({ message: `ເບີ ${phones} ມີບັນຊີແລ້ວ (ຢູ່ບໍລິສັດອື່ນ ຫຼື ບໍລິສັດນີ້)` });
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
        const company = await (0, tenant_1.runAsSystem)(() => company_1.default.create({
            name_la: name,
            name_en: String(body.name_en ?? "").trim() || null,
            phone1: String(body.phone1 ?? "").trim() || null,
            status: 1,
            ...plan,
        }));
        const companyId = company._uuid;
        const user = await (0, tenant_1.runAsCompany)(companyId, async () => {
            await (0, seedDefaults_1.seedCompanyDefaults)();
            await (0, glSeed_1.seedGlCompany)();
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
        (0, auth_1.forgetCompanyCache)();
        (0, plans_1.forgetPlanCache)();
        res.status(201).json({ message: "ສ້າງບໍລິສັດແລ້ວ", data: { _uuid: companyId, name_la: name, admin: { user_uuid: user.user_uuid, phones } } });
    }
    catch (error) {
        console.error("createCompany:", error);
        res.status(500).json({ message: "Error creating company" });
    }
};
exports.createCompany = createCompany;
/** PUT /platform/company/:id/status { status: 0|1 } — ລະງັບ = ທຸກບັນຊີຂອງບໍລິສັດນັ້ນໃຊ້ບໍ່ໄດ້ທັນທີ (ບໍລິສັດຂອງຕົນເອງລະງັບບໍ່ໄດ້) */
const setCompanyStatus = async (req, res) => {
    try {
        const id = Number(req.params.id);
        const status = Number(req.body?.status) === 1 ? 1 : 0;
        if (id === req.companyId && status === 0)
            return void res.status(400).json({ message: "ລະງັບບໍລິສັດຂອງຕົນເອງບໍ່ໄດ້" });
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
