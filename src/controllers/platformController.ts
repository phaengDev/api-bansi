import { Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import { QueryTypes } from "sequelize";
import sequelize from "../config/database";
import Company from "../models/company";
import Users from "../models/userModel";
import { maxid } from "../utils";
import { runAsCompany, runAsSystem } from "../utils/tenant";
import { seedCompanyDefaults } from "../utils/seedDefaults";
import { seedGlCompany } from "./bansi/glSeed";
import { forgetCompanyCache } from "../middleware/auth";
import Package from "../models/package";
import { daysLeft, forgetPlanCache, isExpired, readModules, trialPlanValues } from "../utils/plans";

/**
 * ຈັດການບໍລິສັດ (ເຈົ້າຂອງລະບົບ — ຂາຍໃຫ້ຫຼາຍບໍລິສັດໃຊ້ api ດຽວ): ລາຍຊື່, ສ້າງບໍລິສັດ + ຜູ້ດູແລຄົນທຳອິດ, ລະງັບ/ເປີດ.
 * ເຂົ້າໄດ້ສະເພາະບັນຊີທີ່ເບີໂທຢູ່ໃນ PLATFORM_ADMIN_PHONES (.env, ຂັ້ນດ້ວຍຈຸດ) — ບໍ່ຕັ້ງ = ບໍ່ມີໃຜເຂົ້າໄດ້.
 * ຕິດຕັ້ງໃຫ້ບໍລິສັດດຽວໃນໂດເມນຂອງເຂົາ (ຂາຍຍົກ) ບໍ່ຕ້ອງຕັ້ງ — ລະບົບໃຊ້ບໍລິສັດດຽວນັ້ນເອງ
 */

const PHONE = /^\d{6,20}$/;

const platformPhones = () =>
  (process.env.PLATFORM_ADMIN_PHONES ?? "").split(",").map((p) => p.replace(/[\s-]/g, "")).filter(Boolean);

export const requirePlatformAdmin = (req: Request, res: Response, next: NextFunction) => {
  const phone = String(req.user?.phones ?? "").replace(/[\s-]/g, "");
  if (req.user?.typ || !phone || !platformPhones().includes(phone)) {
    res.status(403).json({ message: "ສະເພາະເຈົ້າຂອງລະບົບ" });
    return;
  }
  next();
};

/** GET /platform/company — ທຸກບໍລິສັດ + ຈຳນວນຜູ້ໃຊ້ / ພະນັກງານ */
export const listCompanies = async (_req: Request, res: Response) => {
  try {
    const data = await runAsSystem(async () => {
      const companies = await Company.findAll({
        attributes: [
          "_uuid", "name_la", "name_en", "phone1", "status", "createdAt",
          "package_id", "plan_expires_at", "plan_trial", "plan_addons", "plan_max_users", "plan_max_employees",
        ],
        order: [["_uuid", "ASC"]],
        raw: true,
      });
      const packages = new Map((await Package.findAll({ raw: true }) as Package[]).map((p) => [p._uuid, p]));
      const counts = await sequelize.query<{ company_id: number; users: number; employees: number }>(
        `SELECT c._uuid AS company_id,
           (SELECT COUNT(*) FROM tbl_users u WHERE u.company_id = c._uuid AND u.status = 1) AS users,
           (SELECT COUNT(*) FROM tbl_employee e WHERE e.company_id = c._uuid AND e.status = 1) AS employees
         FROM tbl_company c`,
        { type: QueryTypes.SELECT }
      );
      const byId = new Map(counts.map((c) => [Number(c.company_id), c]));
      return companies.map((c: any) => {
        const pkg = c.package_id ? packages.get(c.package_id) : undefined;
        const plan = { expiresAt: c.plan_expires_at as string | null };
        return {
          ...c,
          plan_addons: readModules(c.plan_addons),
          package: pkg ? { _uuid: pkg._uuid, code: pkg.code, name_la: pkg.name_la, max_users: pkg.max_users, max_employees: pkg.max_employees } : null,
          days_left: daysLeft(plan),
          expired: isExpired(plan),
          users: Number(byId.get(c._uuid)?.users ?? 0),
          employees: Number(byId.get(c._uuid)?.employees ?? 0),
        };
      });
    });
    res.status(200).json({ data });
  } catch (error) {
    console.error("listCompanies:", error);
    res.status(500).json({ message: "Error fetching companies" });
  }
};

/**
 * POST /platform/company { name_la, name_en?, phone1?, package_id?, expires_at?, trial?, admin: { user_name, phones, password } }
 * ສ້າງບໍລິສັດ → ຂໍ້ມູນເລີ່ມຕົ້ນຂອງບໍລິສັດ (ເມນູ, ຕັ້ງຄ່າບັນຊີ, ຜັງບັນຊີ …) → ຜູ້ດູແລຄົນທຳອິດ (ລະດັບສູງສຸດ, ສິດເຕັມ)
 */
export const createCompany = async (req: Request, res: Response) => {
  const body = req.body ?? {};
  const name = String(body.name_la ?? "").trim();
  const admin = body.admin ?? {};
  const phones = String(admin.phones ?? "").replace(/[\s-]/g, "");
  const password = String(admin.password ?? "");
  if (!name) return void res.status(400).json({ message: "ກະລຸນາໃສ່ຊື່ບໍລິສັດ" });
  if (!PHONE.test(phones) || password.length < 6) {
    return void res.status(400).json({ message: "ຜູ້ດູແລ: ເບີໂທ (ຕົວເລກ 6–20 ຕົວ) ແລະ ລະຫັດຜ່ານຢ່າງໜ້ອຍ 6 ຕົວ" });
  }
  try {
    const taken = await runAsSystem(() => Users.count({ where: { phones } }));
    if (taken) return void res.status(400).json({ message: `ເບີ ${phones} ມີບັນຊີແລ້ວ (ຢູ່ບໍລິສັດອື່ນ ຫຼື ບໍລິສັດນີ້)` });

    // ແພັກເກດ: ສົ່ງມາ = ຕາມນັ້ນ (package_id null = ທຸກໂມດູນ), ບໍ່ສົ່ງ = ທົດລອງໃຊ້ TRIAL_DAYS ມື້
    let plan: Record<string, unknown>;
    if (body.package_id === undefined) plan = await trialPlanValues();
    else {
      const pkg = body.package_id === null ? null : await Package.findByPk(Number(body.package_id), { attributes: ["_uuid"] });
      if (body.package_id !== null && !pkg) return void res.status(400).json({ message: "ບໍ່ພົບແພັກເກດ" });
      const expires = body.expires_at ? String(body.expires_at).slice(0, 10) : null;
      if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) return void res.status(400).json({ message: "ວັນໝົດອາຍຸບໍ່ຖືກຕ້ອງ (YYYY-MM-DD)" });
      plan = { package_id: pkg?._uuid ?? null, plan_expires_at: expires, plan_trial: body.trial ? 1 : 0 };
    }

    const company = await runAsSystem(() => Company.create({
      name_la: name,
      name_en: String(body.name_en ?? "").trim() || null,
      phone1: String(body.phone1 ?? "").trim() || null,
      status: 1,
      ...plan,
    } as any));
    const companyId = company._uuid;

    const user = await runAsCompany(companyId, async () => {
      await seedCompanyDefaults();
      await seedGlCompany();
      return Users.create({
        user_uuid: await maxid(Users, "user_uuid"),
        type_user: 1,
        user_name: String(admin.user_name ?? "").trim() || "admin",
        phones,
        password: bcrypt.hashSync(password, 10),
        status: 1,
        deletes: 1,
        updates: 1,
        creates: 1,
      } as any);
    });
    forgetCompanyCache();
    forgetPlanCache();
    res.status(201).json({ message: "ສ້າງບໍລິສັດແລ້ວ", data: { _uuid: companyId, name_la: name, admin: { user_uuid: user.user_uuid, phones } } });
  } catch (error) {
    console.error("createCompany:", error);
    res.status(500).json({ message: "Error creating company" });
  }
};

/** PUT /platform/company/:id/status { status: 0|1 } — ລະງັບ = ທຸກບັນຊີຂອງບໍລິສັດນັ້ນໃຊ້ບໍ່ໄດ້ທັນທີ (ບໍລິສັດຂອງຕົນເອງລະງັບບໍ່ໄດ້) */
export const setCompanyStatus = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const status = Number(req.body?.status) === 1 ? 1 : 0;
    if (id === req.companyId && status === 0) return void res.status(400).json({ message: "ລະງັບບໍລິສັດຂອງຕົນເອງບໍ່ໄດ້" });
    const row = await runAsSystem(() => Company.findByPk(id));
    if (!row) return void res.status(404).json({ message: "ບໍ່ພົບບໍລິສັດ" });
    await row.update({ status, updatedAt: new Date() } as any);
    forgetCompanyCache();
    res.status(200).json({ message: status ? "ເປີດໃຊ້ແລ້ວ" : "ລະງັບແລ້ວ", data: { _uuid: id, status } });
  } catch (error) {
    console.error("setCompanyStatus:", error);
    res.status(500).json({ message: "Error updating company" });
  }
};
