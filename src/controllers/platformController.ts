import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { QueryTypes } from "sequelize";
import sequelize from "../config/database";
import Company from "../models/company";
import Users from "../models/userModel";
import { maxid } from "../utils";
import { runAsCompany, runAsSystem } from "../utils/tenant";
import { CURRENCY_ERROR, currencyOf, parseCurrency } from "../utils/currency";
import { seedCompanyDefaults } from "../utils/seedDefaults";
import { seedGlCompany } from "./bansi/glSeed";
import { forgetCompanyCache } from "../middleware/auth";
import Package from "../models/package";
import { daysLeft, forgetPlanCache, isExpired, readModules, trialPlanValues } from "../utils/plans";
import { NO_PAYMENTS, applyPayment, isCycle, parsePayment, paymentTotals, type PaymentInput } from "./platformBilling";
import District from "../models/district";
import { loadAccountSetting } from "./bansi/accountSettingController";
import { COMPANY_FOLDER, companyLogoUrl } from "./hr/hrHelpers";
import { deleteFile } from "../utils/uploadFile";

/**
 * ຈັດການບໍລິສັດ (ເຈົ້າຂອງລະບົບ — ຂາຍໃຫ້ຫຼາຍບໍລິສັດໃຊ້ api ດຽວ): ລາຍຊື່, ສ້າງບໍລິສັດ + ຜູ້ດູແລຄົນທຳອິດ, ເປີດ / ປິດ.
 * ເຂົ້າໄດ້ສະເພາະບັນຊີເຈົ້າຂອງລະບົບ (tbl_platform_admin, requirePlatformAdmin ໃນ platformAuth) — ບັນຊີຂອງບໍລິສັດເຂົ້າບໍ່ໄດ້
 */

const PHONE = /^\d{6,20}$/;

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
/** ພິກັດ (|ຄ່າ| ≤ limit) ທົດສະນິຍົມ 7 ຕຳແໜ່ງ — ຫວ່າງ = null, ຜິດ = NaN (ຄືກັບ companyController) */
const coordinate = (value: unknown, limit: number) => {
  if (value === undefined || value === null || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? Math.round(n * 1e7) / 1e7 : NaN;
};

type CompanyInfo = { values: Record<string, unknown>; taxId?: string | null };

/**
 * ຂໍ້ມູນບໍລິສັດຈາກຟອມ (ຄືກັບໜ້າ ຂໍ້ມູນບໍລິສັດ ຂອງ bansi): ຊື່ ລາວ / ອັງກິດ, ເບີໂທ 2 ເບີ, ເມືອງ (ແຂວງຕາມເມືອງ), ບ້ານ, ເລກອາກອນ,
 * ທີ່ຕັ້ງ latitude + longitude (ບໍ່ບັງຄັບ — ໃສ່ທັງສອງ ຫຼື ບໍ່ໃສ່ທັງສອງ; ບໍລິສັດໃຊ້ເປັນຈຸດສະແກນເຂົ້າ-ອອກວຽກ).
 * partial = ແກ້: ສົ່ງສະເພາະຖັນທີ່ປ່ຽນ. ເລກອາກອນເກັບຢູ່ tbl_account_setting ຂອງບໍລິສັດ
 */
const parseCompanyInfo = async (body: any, partial: boolean): Promise<CompanyInfo | { error: string }> => {
  const values: Record<string, unknown> = {};
  const has = (key: string) => !partial || body[key] !== undefined;
  if (has("name_la")) {
    const name = String(body.name_la ?? "").trim();
    if (!name) return { error: "ກະລຸນາໃສ່ຊື່ບໍລິສັດ" };
    values.name_la = name.slice(0, 200);
  }
  if (has("name_en")) values.name_en = text(body.name_en, 200);
  if (has("phone1")) values.phone1 = text(body.phone1, 30);
  if (has("phone2")) values.phone2 = text(body.phone2, 30);
  if (has("village")) values.village = text(body.village, 150);
  if (has("district_id")) {
    const districtId = Number(body.district_id) || null;
    if (districtId && !(await District.findByPk(districtId, { attributes: ["_uuid"] }))) return { error: "ບໍ່ພົບເມືອງທີ່ເລືອກ" };
    values.district_id = districtId;
  }
  if (has("latitude") || has("longitude")) {
    const latitude = coordinate(body.latitude, 90);
    const longitude = coordinate(body.longitude, 180);
    if (Number.isNaN(latitude) || Number.isNaN(longitude)) return { error: "ພິກັດບໍ່ຖືກຕ້ອງ" };
    if ((latitude === null) !== (longitude === null)) return { error: "ກະລຸນາໃສ່ພິກັດໃຫ້ຄົບທັງ latitude ແລະ longitude" };
    values.latitude = latitude;
    values.longitude = longitude;
  }
  return { values, taxId: body.tax_id === undefined ? undefined : text(body.tax_id, 50) };
};

/** ທີ່ຢູ່ (ເມືອງ → ແຂວງ), ເລກອາກອນ ແລະ ຜູ້ດູແລຄົນທຳອິດ ຂອງທຸກບໍລິສັດ — ສຳລັບລາຍຊື່ບໍລິສັດ */
const companyExtras = async () => {
  const [districts, taxes, admins] = await Promise.all([
    sequelize.query<{
      _uuid: number; district_name: string; district_name_en: string | null; district_name_cn: string | null;
      province_id: number; province_name: string | null; province_name_en: string | null; province_name_cn: string | null;
    }>(
      `SELECT d._uuid, d.district_name, d.district_name_en, d.district_name_cn,
              d.province_id, p.province_name, p.province_name_en, p.province_name_cn
         FROM tbl_district d LEFT JOIN tbl_province p ON p._uuid = d.province_id`,
      { type: QueryTypes.SELECT },
    ),
    sequelize.query<{ company_id: number; tax_id: string | null }>(
      "SELECT company_id, tax_id FROM tbl_account_setting WHERE company_id IS NOT NULL ORDER BY _uuid",
      { type: QueryTypes.SELECT },
    ),
    sequelize.query<{ company_id: number; user_name: string; phones: string }>(
      `SELECT company_id, user_name, phones FROM tbl_users
        WHERE company_id IS NOT NULL AND type_user = 1 ORDER BY user_uuid`,
      { type: QueryTypes.SELECT },
    ),
  ]);
  const taxOf = new Map<number, string | null>();
  taxes.forEach((t) => !taxOf.has(Number(t.company_id)) && taxOf.set(Number(t.company_id), t.tax_id));
  const adminOf = new Map<number, { user_name: string; phones: string }>();
  admins.forEach((a) => !adminOf.has(Number(a.company_id)) && adminOf.set(Number(a.company_id), { user_name: a.user_name, phones: a.phones }));
  return { district: new Map(districts.map((d) => [Number(d._uuid), d])), taxOf, adminOf };
};

/** GET /platform/company — ທຸກບໍລິສັດ + ຈຳນວນຜູ້ໃຊ້ / ພະນັກງານ */
export const listCompanies = async (_req: Request, res: Response) => {
  try {
    const data = await runAsSystem(async () => {
      const companies = await Company.findAll({
        attributes: [
          "_uuid", "name_la", "name_en", "phone1", "phone2", "district_id", "village", "latitude", "longitude", "logo", "status", "createdAt",
          "package_id", "plan_expires_at", "plan_trial", "plan_addons", "plan_max_users", "plan_max_employees",
          "billing_cycle", "billing_price", "billing_currency",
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
      const paid = await paymentTotals();
      const { district, taxOf, adminOf } = await companyExtras();
      return companies.map((c: any) => {
        const pkg = c.package_id ? packages.get(c.package_id) : undefined;
        const plan = { expiresAt: c.plan_expires_at as string | null };
        const place = c.district_id ? district.get(Number(c.district_id)) : undefined;
        return {
          ...c,
          logo_url: companyLogoUrl(c.logo),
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
          plan_addons: readModules(c.plan_addons),
          billing_price: c.billing_price === null ? null : Number(c.billing_price),
          billing_currency: c.billing_price === null ? null : currencyOf(c.billing_currency),
          package: pkg ? {
            _uuid: pkg._uuid, code: pkg.code, name_la: pkg.name_la, max_users: pkg.max_users, max_employees: pkg.max_employees,
            currency: currencyOf(pkg.currency),
            price_month: pkg.price_month === null ? null : Number(pkg.price_month),
            price_year: pkg.price_year === null ? null : Number(pkg.price_year),
            price_once: pkg.price_once === null ? null : Number(pkg.price_once),
          } : null,
          payments: paid.get(c._uuid) ?? NO_PAYMENTS,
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
 * POST /platform/company { name_la, name_en?, phone1?, phone2?, district_id?, village?, tax_id?, latitude?, longitude?,
 *   package_id?, expires_at?, trial?, billing_cycle?, billing_price?, billing_currency?,
 *   payment?: { periods, amount, currency?, paid_at?, method?, note? }, admin: { user_name, phones, password } }
 * ສ້າງບໍລິສັດ → ຂໍ້ມູນເລີ່ມຕົ້ນຂອງບໍລິສັດ (ເມນູ, ຕັ້ງຄ່າບັນຊີ, ຜັງບັນຊີ …) → ຜູ້ດູແລຄົນທຳອິດ (ລະດັບສູງສຸດ, ສິດເຕັມ)
 * → ການຈ່າຍງວດທຳອິດ (ຖ້າສົ່ງ payment: ວັນໝົດອາຍຸນັບຈາກມື້ນີ້ຕາມແບບການຂາຍ, ຊື້ຂາດ = ບໍ່ໝົດອາຍຸ)
 */
export const createCompany = async (req: Request, res: Response) => {
  const body = req.body ?? {};
  const admin = body.admin ?? {};
  const phones = String(admin.phones ?? "").replace(/[\s-]/g, "");
  const password = String(admin.password ?? "");
  if (!String(body.name_la ?? "").trim()) return void res.status(400).json({ message: "ກະລຸນາໃສ່ຊື່ບໍລິສັດ" });
  if (!PHONE.test(phones) || password.length < 6) {
    return void res.status(400).json({ message: "ຜູ້ດູແລ: ເບີໂທ (ຕົວເລກ 6–20 ຕົວ) ແລະ ລະຫັດຜ່ານຢ່າງໜ້ອຍ 6 ຕົວ" });
  }
  try {
    const taken = await runAsSystem(() => Users.count({ where: { phones } }));
    if (taken) return void res.status(400).json({ message: `ເບີ ${phones} ມີບັນຊີແລ້ວ (ຢູ່ບໍລິສັດອື່ນ ຫຼື ບໍລິສັດນີ້)` });
    const info = await parseCompanyInfo(body, false);
    if ("error" in info) return void res.status(400).json({ message: info.error });
    const name = String(info.values.name_la);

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

    // ແບບການຂາຍ + ງວດທຳອິດ — ກວດກ່ອນສ້າງ (ຜິດ = ບໍ່ສ້າງຫຍັງເລີຍ); ທົດລອງໃຊ້ = ບໍ່ມີ
    let firstPayment: PaymentInput | null = null;
    if (body.package_id !== undefined) {
      if (body.billing_cycle !== undefined && body.billing_cycle !== null && !isCycle(body.billing_cycle)) {
        return void res.status(400).json({ message: "ແບບການຂາຍ: month, year ຫຼື once" });
      }
      const price = body.billing_price === undefined || body.billing_price === null || body.billing_price === "" ? null : Number(body.billing_price);
      if (price !== null && !(Number.isFinite(price) && price >= 0)) return void res.status(400).json({ message: "ລາຄາຕ້ອງເປັນຕົວເລກ 0 ຂຶ້ນໄປ" });
      plan.billing_cycle = body.billing_cycle ?? null;
      const currency = parseCurrency(body.billing_currency);
      if (!currency) return void res.status(400).json({ message: CURRENCY_ERROR });
      plan.billing_price = price;
      plan.billing_currency = price === null ? null : currency;
      if (body.payment) {
        const input = parsePayment(body.payment, body.billing_cycle ?? null);
        if ("error" in input) return void res.status(400).json({ message: input.error });
        firstPayment = input;
      }
    }

    const company = await runAsSystem(() => Company.create({ ...info.values, status: 1, ...plan } as any));
    const companyId = company._uuid;

    const user = await runAsCompany(companyId, async () => {
      await seedCompanyDefaults();
      await seedGlCompany();
      if (info.taxId) await (await loadAccountSetting()).update({ tax_id: info.taxId });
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
    if (firstPayment) await applyPayment(company, firstPayment, req.platformAdmin?._uuid ?? null);
    forgetCompanyCache();
    forgetPlanCache();
    res.status(201).json({
      message: "ສ້າງບໍລິສັດແລ້ວ",
      data: { _uuid: companyId, name_la: name, expires_at: company.plan_expires_at, admin: { user_uuid: user.user_uuid, phones } },
    });
  } catch (error) {
    console.error("createCompany:", error);
    res.status(500).json({ message: "Error creating company" });
  }
};

/** PUT /platform/company/:id/status { status: 0|1 } — ປິດ = ທຸກບັນຊີຂອງບໍລິສັດນັ້ນໃຊ້ບໍ່ໄດ້ທັນທີ */
export const setCompanyStatus = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const status = Number(req.body?.status) === 1 ? 1 : 0;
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

const uploadedLogo = (req: Request) => (req as any).file?.filename as string | undefined;

/**
 * PUT /platform/company/:id (multipart) { name_la?, name_en?, phone1?, phone2?, district_id?, village?, tax_id?, latitude?, longitude?,
 *   logo (file)?, remove_logo? }
 * ແກ້ຂໍ້ມູນບໍລິສັດ — ສົ່ງສະເພາະຖັນທີ່ປ່ຽນ; ໂລໂກ້ໃໝ່ = ໄຟລ໌ເກົ່າຖືກລຶບ
 */
export const updateCompanyInfo = async (req: Request, res: Response) => {
  const uploaded = uploadedLogo(req);
  const discard = () => uploaded && deleteFile(COMPANY_FOLDER, uploaded);
  try {
    const id = Number(req.params.id);
    const row = await runAsSystem(() => Company.findByPk(id));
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
    if (uploaded || removeLogo) info.values.logo = uploaded ?? null;
    await row.update({ ...info.values, updatedAt: new Date() } as any);
    if (info.taxId !== undefined) await runAsCompany(id, async () => (await loadAccountSetting()).update({ tax_id: info.taxId }));
    if (oldLogo) deleteFile(COMPANY_FOLDER, oldLogo);
    forgetCompanyCache();
    res.status(200).json({ message: "ບັນທຶກຂໍ້ມູນບໍລິສັດແລ້ວ", data: { _uuid: id, logo_url: companyLogoUrl(row.logo) } });
  } catch (error) {
    discard();
    console.error("updateCompanyInfo:", error);
    res.status(500).json({ message: "Error updating company" });
  }
};
