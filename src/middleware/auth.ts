// src/middleware/auth.ts
import { Request, Response, NextFunction } from "express";
import Users from "../models/userModel";
import bcrypt from "bcryptjs";
import jwt, { JwtPayload } from "jsonwebtoken";
import { adminJwtConfig } from "../config/jwtConfig";
import Employee from "../models/employee";
import Company from "../models/company";
import { activeAccount, type Account } from "../queries/session";
import { runAsCompany } from "../utils/tenant";
import { enterBranches } from "./branchAccess";
// import TypeUser from "../models/typeUserModel";
// import * as jwt,{ JwtPayload } from "jsonwebtoken"; // if NO esModuleInterop

// Extend Express.Request to carry our decoded user
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload & {
        sub?: string;         // standard subject — user_uuid (ລະບົບ) ຫຼື employee _uuid (typ "employee")
        phones?: string;
        role?: string;
        typ?: string;         // "employee" = token ຂອງ app ພະນັກງານ (appAuthController)
        cid?: number;         // ບໍລິສັດ (tbl_company._uuid) — token ເກົ່າບໍ່ມີ: ຊອກຈາກບັນຊີ (companyOfToken)
      };
      /** ບໍລິສັດຂອງ request ນີ້ (ຈາກ token) */
      companyId?: number;
    }
  }
}
/**
 * POST /auth/login
 * Body: { phones: string, password: string }
 */

export const login = async (req: Request, res: Response) => {
  try {
    const { phones, password } = req.body as any;
    if (!phones || !password) return res.status(400).json({ message: "phones and password are required" });

    const user = await Users.findOne({
        where: { phones, status: 1 },
      });
    if (!user) return res.status(401).json({ message: "Invalid phones or password-----" });

    const hash: string = user.getDataValue("password");
    const ok = await bcrypt.compare(password, hash);
    if (!ok) return res.status(401).json({ message: "Invalid phones or password====1" });

    if (!adminJwtConfig.secret) return res.status(500).json({ message: "JWT secret not configured" });
    const companyId = await companyOfAccount((user as any).get("company_id"));
    if (!companyId) return res.status(403).json({ message: "ບັນຊີນີ້ບໍ່ໄດ້ຢູ່ໃນບໍລິສັດໃດ ຫຼື ບໍລິສັດຖືກລະງັບ" });
    const payload = {
      sub: String(user.getDataValue("user_uuid")),   // <- avoid BigInt
      phones: user.getDataValue("phones"),
      cid: companyId,
      // role: user.getDataValue("type_user"),        // optional
    };
    let token: string;
    try {
      token = jwt.sign(payload, adminJwtConfig.secret, {
        algorithm: "HS256",
        expiresIn: adminJwtConfig.expiresIn as any,
        issuer: adminJwtConfig.issuer,
      });
    } catch (e: any) {
      console.error("JWT sign error:", e?.name, e?.message);
      res.status(500).json({ message: "Failed to sign token" });
      return;
    }
    const plainUser = user.get({ plain: true });
    return res.status(200).json({
      message: "Login successful",
      token,
      user: {
        user_uuid: user.getDataValue("user_uuid"),
        user_name: user.getDataValue("user_name"),
        phones: user.getDataValue("phones"),
        type_user: user.getDataValue("type_user"),
        deletes: user.getDataValue("deletes"),
        updates: user.getDataValue("updates"),
        creates: user.getDataValue("creates"),
      },
    });
  } catch (e) {
    console.error("Error in login:", e);
    return res.status(500).json({ message: "Error logging in" });
  }
};
/**
 * GET /user/session — ເວັບ bansi ກວດ token ທຸກເທື່ອທີ່ເປີດເວັບ ກ່ອນສະແດງໜ້າໃດໆ: verifyToken ກວດລາຍເຊັນ / ອາຍຸແລ້ວ
 * (token ຂອງ app ພະນັກງານ = 403), ບ່ອນນີ້ກວດຕື່ມວ່າບັນຊີຍັງເປີດໃຊ້ຢູ່ (ຖືກລຶບ / ປິດ = 401 ກັບໄປ login)
 */
export const checkSession = async (req: Request, res: Response) => {
  try {
    if (!(await activeAccount(req.user?.sub))) {
      res.status(401).json({ status: "401", message: "ບັນຊີນີ້ຖືກປິດໃຊ້ງານ" });
      return;
    }
    res.status(200).json({ message: "ok", exp: req.user?.exp });
  } catch (e) {
    console.error("Error in checkSession:", e);
    res.status(500).json({ message: "Error checking session" });
  }
};

/** typ ຂອງ token ທີ່ app ພະນັກງານໄດ້ຈາກ POST /app/login (sub = employee _uuid) */
export const EMPLOYEE_TOKEN = "employee";
/** typ ຂອງ token ເຈົ້າຂອງລະບົບ (POST /platform/auth/login, sub = tbl_platform_admin._uuid) — ເຂົ້າໄດ້ສະເພາະ /platform/… */
export const PLATFORM_TOKEN = "platform";

/**
 * route ທີ່ token ຂອງ app ພະນັກງານເຂົ້າໄດ້ — ຂໍ້ມູນຂອງຕົນເອງ (/…/me, /…/me/…), ສະແກນເຂົ້າ-ອອກວຽກ ແລະ /app/…;
 * ນອກນັ້ນ (ຂໍ້ມູນພະນັກງານທຸກຄົນ, ບັນຊີ, ເງິນເດືອນ…) ສະເພາະຜູ້ໃຊ້ລະບົບ
 */
const SELF_SERVICE = /^\/(?:[\w-]+\/me(?:\/|$)|attendance\/scan$|app\/)/;

// ---- ບໍລິສັດຂອງ token ----
const CACHE_MS = 60_000;
const companyStatus = new Map<number, { active: boolean; at: number }>();
const accountCompany = new Map<string, { id: number | null; at: number }>();
let sole: { id: number | null; at: number } | null = null;

/** ຕິດຕັ້ງແບບບໍລິສັດດຽວ (ໂດເມນຂອງບໍລິສັດເອງ / ກ່ອນຍ້າຍຂໍ້ມູນ) — ມີບໍລິສັດດຽວ = ບໍລິສັດນັ້ນ */
const soleCompanyId = async () => {
  if (sole && Date.now() - sole.at < CACHE_MS) return sole.id;
  const rows = await Company.findAll({ attributes: ["_uuid"], order: [["_uuid", "ASC"]], limit: 2 });
  sole = { id: rows.length === 1 ? rows[0]._uuid : null, at: Date.now() };
  return sole.id;
};

const isCompanyActive = async (id: number) => {
  const hit = companyStatus.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.active;
  const row = await Company.findByPk(id, { attributes: ["_uuid", "status"] });
  const active = !!row && Number(row.status ?? 1) === 1;
  companyStatus.set(id, { active, at: Date.now() });
  return active;
};

/** ລືມຄ່າທີ່ຈຳໄວ້ (ຫຼັງສ້າງ / ລະງັບ / ຍ້າຍບໍລິສັດ) */
export const forgetCompanyCache = () => {
  companyStatus.clear();
  accountCompany.clear();
  sole = null;
};

/** ບໍລິສັດຂອງບັນຊີ (company_id ຂອງແຖວ; ບໍ່ມີ = ບໍລິສັດດຽວຂອງລະບົບ) — null = ບໍ່ມີ ຫຼື ຖືກລະງັບ */
export const companyOfAccount = async (companyId: number | null | undefined) => {
  const id = Number(companyId) || (await soleCompanyId());
  return id && (await isCompanyActive(id)) ? id : null;
};

/** token ໃໝ່ມີ cid; token ເກົ່າ (ກ່ອນມີຫຼາຍບໍລິສັດ) ຊອກຈາກບັນຊີຜູ້ໃຊ້ / ພະນັກງານ */
const companyOfToken = async (decoded: JwtPayload) => {
  if (Number(decoded.cid)) return companyOfAccount(Number(decoded.cid));
  const key = `${decoded.typ ?? "user"}:${decoded.sub}`;
  const hit = accountCompany.get(key);
  let id = hit && Date.now() - hit.at < CACHE_MS ? hit.id : undefined;
  if (id === undefined) {
    const row: any = decoded.typ === EMPLOYEE_TOKEN
      ? await Employee.findByPk(Number(decoded.sub), { attributes: ["_uuid", "company_id"] })
      : await Users.findByPk(Number(decoded.sub), { attributes: ["user_uuid", "company_id"] });
    id = row?.company_id ?? null;
    accountCompany.set(key, { id: id ?? null, at: Date.now() });
  }
  return companyOfAccount(id);
};

/**
 * Middleware: verifies Bearer token, attaches decoded payload to req.user, ແລ້ວເຮັດ request ທັງໝົດ
 * ໃນນາມບໍລິສັດຂອງ token (runAsCompany — ທຸກ query ຂອງ model ບໍລິສັດຖືກກັ່ນເອງ)
 */
export const verifyToken = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    res.status(401).json({ status: "401", message: "No Authorization header provided" });
    return;
  }
  const [scheme, token] = authHeader.split(" ");
  if (scheme !== "Bearer" || !token) {
    res.status(401).json({ status: "401", message: "Invalid token format (Expected 'Bearer <token>')" });
    return;
  }
  try {
    const decoded = jwt.verify(token, adminJwtConfig.secret, { issuer: adminJwtConfig.issuer, }) as JwtPayload;
    // token ເຈົ້າຂອງລະບົບ ບໍ່ແມ່ນບັນຊີຂອງບໍລິສັດ — ຫ້າມເຂົ້າຂໍ້ມູນບໍລິສັດ (ບໍ່ໃຫ້ companyOfToken ເດົາບໍລິສັດຈາກ sub)
    if (decoded.typ === PLATFORM_TOKEN) {
      res.status(403).json({ message: "ບັນຊີເຈົ້າຂອງລະບົບ ໃຊ້ໄດ້ສະເພາະ Ensure Line Office" });
      return;
    }
    if (decoded.typ === EMPLOYEE_TOKEN && !SELF_SERVICE.test(req.path)) {
      res.status(403).json({ message: "ບັນຊີ app ພະນັກງານ ໃຊ້ໄດ້ສະເພາະຂໍ້ມູນຂອງຕົນເອງ" });
      return;
    }
    req.user = decoded;
  } catch {
    res.status(401).json({ status: "401", message: "Invalid or expired token" });
    return;
  }
  const companyId = await companyOfToken(req.user!);
  if (!companyId) {
    res.status(403).json({ status: "403", message: "ບໍລິສັດຂອງບັນຊີນີ້ຖືກລະງັບ ຫຼື ບໍ່ພົບ" });
    return;
  }
  req.companyId = companyId;
  runAsCompany(companyId, async () => {
    // ບັນຊີຜູ້ໃຊ້ທີ່ຖືກປິດ / ລຶບ: token ທີ່ອອກໃຫ້ກ່ອນນັ້ນໃຊ້ບໍ່ໄດ້ທັນທີ (ຄື /user/session) — ເວັບອອກໄປ login ເມື່ອໄດ້ 401.
    // activeAccount ຈຳໄວ້ (ແຖວ tbl_users ປ່ຽນ = ລືມທັນທີ) ແລະ ໃຊ້ຮ່ວມກັບການກວດສິດ / ເມນູ ຂອງ request ດຽວກັນ.
    // token ຂອງ app ພະນັກງານ (typ employee) ບໍ່ຜ່ານບ່ອນນີ້: login ຂອງ app ກວດພະນັກງານເອງ
    let account: Account | null = null;
    try {
      if (!req.user!.typ && !(account = await activeAccount(req.user!.sub))) {
        res.status(401).json({ status: "401", message: "ບັນຊີນີ້ຖືກປິດໃຊ້ງານ" });
        return;
      }
    } catch (e) {
      console.error("Error in verifyToken (account check):", e);
      res.status(500).json({ message: "Error checking account" });
      return;
    }
    // ຂໍ້ມູນຂອງຕົນເອງ (/…/me) ບໍ່ຂຶ້ນກັບສາຂາທີ່ຄຸມ — ນອກນັ້ນ ຫົວໜ້າສາຂາຖືກຈຳກັດ (branchAccess)
    if (SELF_SERVICE.test(req.path)) return next();
    enterBranches(account, req, res, next);
  });
};
