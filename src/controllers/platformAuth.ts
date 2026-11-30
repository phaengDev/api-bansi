import { Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import jwt, { JwtPayload } from "jsonwebtoken";
import { adminJwtConfig } from "../config/jwtConfig";
import { PLATFORM_TOKEN } from "../middleware/auth";
import PlatformAdmin from "../models/platformAdmin";

/**
 * ບັນຊີເຈົ້າຂອງລະບົບ (Ensure Line Office) — ແຍກຈາກບັນຊີຂອງບໍລິສັດ (tbl_users):
 * login ດ້ວຍ tbl_platform_admin → token typ "platform" ທີ່ໃຊ້ໄດ້ສະເພາະ /platform/… (verifyToken ຂອງບໍລິສັດປະຕິເສດ token ນີ້),
 * ແລະ token ຂອງບໍລິສັດເຂົ້າ /platform/… ບໍ່ໄດ້ (403 — ບໍ່ແມ່ນ 401 ເພື່ອບໍ່ໃຫ້ເວັບ bansi ອອກຈາກລະບົບ)
 */

declare global {
  namespace Express {
    interface Request {
      /** ເຈົ້າຂອງລະບົບທີ່ເຂົ້າ (requirePlatformAdmin) */
      platformAdmin?: { _uuid: number; name: string; phone: string };
    }
  }
}

/** token ເຈົ້າຂອງລະບົບໃຊ້ໄດ້ 12 ຊົ່ວໂມງ */
const PLATFORM_TTL = "12h";
const PHONE = /^\d{6,20}$/;
const MIN_PASSWORD = 8;
const cleanPhone = (value: unknown) => String(value ?? "").replace(/[\s-]/g, "");
const present = (a: PlatformAdmin) => ({ _uuid: a._uuid, name: a.name, phone: a.phone, status: Number(a.status), last_login_at: a.last_login_at, createdAt: a.createdAt });

/** ກວດ token ເຈົ້າຂອງລະບົບ — ບໍ່ມີ / ໝົດອາຍຸ / ບັນຊີຖືກປິດ = 401, token ຂອງບໍລິສັດ = 403 */
export const requirePlatformAdmin = async (req: Request, res: Response, next: NextFunction) => {
  const [scheme, token] = String(req.headers.authorization ?? "").split(" ");
  if (scheme !== "Bearer" || !token) return void res.status(401).json({ message: "ກະລຸນາເຂົ້າລະບົບ" });
  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(token, adminJwtConfig.secret, { issuer: adminJwtConfig.issuer }) as JwtPayload;
  } catch {
    return void res.status(401).json({ message: "Invalid or expired token" });
  }
  if (decoded.typ !== PLATFORM_TOKEN) return void res.status(403).json({ message: "ສະເພາະບັນຊີເຈົ້າຂອງລະບົບ" });
  try {
    const admin = await PlatformAdmin.findByPk(Number(decoded.sub), { attributes: ["_uuid", "name", "phone", "status"] });
    if (!admin || Number(admin.status) !== 1) return void res.status(401).json({ message: "ບັນຊີນີ້ຖືກປິດ ຫຼື ບໍ່ພົບ" });
    req.platformAdmin = { _uuid: admin._uuid, name: admin.name, phone: admin.phone };
    next();
  } catch (error) {
    console.error("requirePlatformAdmin:", error);
    res.status(500).json({ message: "Error checking account" });
  }
};

/** POST /platform/auth/login { phone, password } → { token, admin } */
export const platformLogin = async (req: Request, res: Response) => {
  try {
    const phone = cleanPhone(req.body?.phone);
    const password = String(req.body?.password ?? "");
    if (!phone || !password) return void res.status(400).json({ message: "ກະລຸນາໃສ່ເບີໂທ ແລະ ລະຫັດຜ່ານ" });
    if (!adminJwtConfig.secret) return void res.status(500).json({ message: "JWT secret not configured" });
    const admin = await PlatformAdmin.findOne({ where: { phone, status: 1 } });
    if (!admin || !(await bcrypt.compare(password, admin.password))) {
      return void res.status(401).json({ message: "ເບີໂທ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ" });
    }
    await admin.update({ last_login_at: new Date() } as any);
    const token = jwt.sign({ sub: String(admin._uuid), typ: PLATFORM_TOKEN }, adminJwtConfig.secret, { issuer: adminJwtConfig.issuer, expiresIn: PLATFORM_TTL });
    res.status(200).json({ token, admin: present(admin) });
  } catch (error) {
    console.error("platformLogin:", error);
    res.status(500).json({ message: "Error signing in" });
  }
};

/** esloffice (api ຂອງ Ensure Line Office) — ບ່ອນເກັບບັນຊີເຈົ້າຂອງຫຼັກ */
const OFFICE_API = (process.env.ESL_OFFICE_API_URL || "http://localhost:8890/api").replace(/\/$/, "");

/**
 * POST /platform/auth/office (Authorization: Bearer <token ຂອງ esloffice>) → { token, admin }
 * Office ເຂົ້າ esloffice ແລ້ວ ແຕ່ຍັງບໍ່ມີ token ຂອງ bansi (ຕອນ login api-bansi ບໍ່ໄດ້ run / ລະຫັດບໍ່ກົງ):
 * ຖາມ esloffice GET /auth/me ດ້ວຍ token ນັ້ນ (server ຫາ server — URL ຈາກ .env ESL_OFFICE_API_URL ບໍ່ແມ່ນຈາກ client)
 * → ເບີໂທຂອງເຈົ້າຂອງ → ບັນຊີ tbl_platform_admin ເບີດຽວກັນທີ່ເປີດຢູ່ → token "platform" ຄືກັບ login
 */
export const platformLoginWithOffice = async (req: Request, res: Response) => {
  const [scheme, officeToken] = String(req.headers.authorization ?? "").split(" ");
  if (scheme !== "Bearer" || !officeToken) return void res.status(401).json({ message: "ກະລຸນາເຂົ້າລະບົບ" });
  if (!adminJwtConfig.secret) return void res.status(500).json({ message: "JWT secret not configured" });
  let phone = "";
  try {
    const r = await fetch(`${OFFICE_API}/auth/me`, { headers: { authorization: `Bearer ${officeToken}` }, signal: AbortSignal.timeout(8000) });
    if (r.status === 401 || r.status === 403) return void res.status(401).json({ message: "token ຂອງ esloffice ບໍ່ຖືກຕ້ອງ ຫຼື ໝົດອາຍຸ" });
    if (!r.ok) return void res.status(502).json({ message: `esloffice ຕອບ ${r.status}` });
    phone = cleanPhone(((await r.json()) as { data?: { phone?: string } })?.data?.phone);
  } catch (error) {
    console.error("platformLoginWithOffice:", error);
    return void res.status(502).json({ message: `ເຊື່ອມ esloffice (${OFFICE_API}) ບໍ່ໄດ້` });
  }
  try {
    const admin = PHONE.test(phone) ? await PlatformAdmin.findOne({ where: { phone, status: 1 } }) : null;
    if (!admin) return void res.status(403).json({ message: "ບັນຊີນີ້ບໍ່ມີ ຫຼື ຖືກປິດ ໃນ bansi" });
    await admin.update({ last_login_at: new Date() } as any);
    const token = jwt.sign({ sub: String(admin._uuid), typ: PLATFORM_TOKEN }, adminJwtConfig.secret, { issuer: adminJwtConfig.issuer, expiresIn: PLATFORM_TTL });
    res.status(200).json({ token, admin: present(admin) });
  } catch (error) {
    console.error("platformLoginWithOffice:", error);
    res.status(500).json({ message: "Error signing in" });
  }
};

/** GET /platform/me — ເຈົ້າຂອງລະບົບທີ່ເຂົ້າຢູ່ */
export const platformMe = (req: Request, res: Response) => {
  res.status(200).json({ data: req.platformAdmin });
};

/** GET /platform/admins — ບັນຊີເຈົ້າຂອງລະບົບທັງໝົດ */
export const listAdmins = async (_req: Request, res: Response) => {
  try {
    const rows = await PlatformAdmin.findAll({ order: [["_uuid", "ASC"]] });
    res.status(200).json({ data: rows.map(present) });
  } catch (error) {
    console.error("listAdmins:", error);
    res.status(500).json({ message: "Error fetching accounts" });
  }
};

/** POST /platform/admins { name, phone, password } */
export const createAdmin = async (req: Request, res: Response) => {
  try {
    const name = String(req.body?.name ?? "").trim();
    const phone = cleanPhone(req.body?.phone);
    const password = String(req.body?.password ?? "");
    if (!name) return void res.status(400).json({ message: "ກະລຸນາໃສ່ຊື່" });
    if (!PHONE.test(phone)) return void res.status(400).json({ message: "ເບີໂທ: ຕົວເລກ 6–20 ຕົວ" });
    if (password.length < MIN_PASSWORD) return void res.status(400).json({ message: `ລະຫັດຜ່ານຢ່າງໜ້ອຍ ${MIN_PASSWORD} ຕົວ` });
    if (await PlatformAdmin.count({ where: { phone } })) return void res.status(400).json({ message: `ເບີ ${phone} ມີບັນຊີເຈົ້າຂອງລະບົບແລ້ວ` });
    const row = await PlatformAdmin.create({ name: name.slice(0, 100), phone, password: bcrypt.hashSync(password, 10), status: 1 } as any);
    res.status(201).json({ message: "ເພີ່ມບັນຊີແລ້ວ", data: present(row) });
  } catch (error) {
    console.error("createAdmin:", error);
    res.status(500).json({ message: "Error creating account" });
  }
};

/** PUT /platform/admins/:id { name?, status?, password? } — ປິດບັນຊີຕົນເອງບໍ່ໄດ້, ຕ້ອງເຫຼືອບັນຊີທີ່ໃຊ້ງານຢ່າງໜ້ອຍ 1 */
export const updateAdmin = async (req: Request, res: Response) => {
  try {
    const row = await PlatformAdmin.findByPk(Number(req.params.id));
    if (!row) return void res.status(404).json({ message: "ບໍ່ພົບບັນຊີ" });
    const input: Record<string, unknown> = {};
    if (req.body?.name !== undefined) {
      const name = String(req.body.name ?? "").trim();
      if (!name) return void res.status(400).json({ message: "ກະລຸນາໃສ່ຊື່" });
      input.name = name.slice(0, 100);
    }
    if (req.body?.password !== undefined && req.body.password !== "") {
      const password = String(req.body.password);
      if (password.length < MIN_PASSWORD) return void res.status(400).json({ message: `ລະຫັດຜ່ານຢ່າງໜ້ອຍ ${MIN_PASSWORD} ຕົວ` });
      input.password = bcrypt.hashSync(password, 10);
    }
    if (req.body?.status !== undefined) {
      const status = Number(req.body.status) === 1 ? 1 : 0;
      if (status === 0 && row._uuid === req.platformAdmin?._uuid) return void res.status(400).json({ message: "ປິດບັນຊີຂອງຕົນເອງບໍ່ໄດ້" });
      if (status === 0 && Number(row.status) === 1 && (await PlatformAdmin.count({ where: { status: 1 } })) <= 1) {
        return void res.status(400).json({ message: "ຕ້ອງເຫຼືອບັນຊີເຈົ້າຂອງລະບົບທີ່ໃຊ້ງານຢ່າງໜ້ອຍ 1 ບັນຊີ" });
      }
      input.status = status;
    }
    await row.update({ ...input, updatedAt: new Date() } as any);
    res.status(200).json({ message: "ບັນທຶກແລ້ວ", data: present(row) });
  } catch (error) {
    console.error("updateAdmin:", error);
    res.status(500).json({ message: "Error updating account" });
  }
};
