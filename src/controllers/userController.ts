import { Request, Response } from "express";
import { seatLimitMessage } from "../middleware/planAccess";
import { Op } from "sequelize";
import bcrypt from "bcryptjs";
import Users from "../models/userModel";
import TypeUser, { USER_TYPE } from "../models/typeUserModel";
import Employee from "../models/employee";
import Department from "../models/department";
import { maxid } from "../utils";
import { decodeId, sendError } from "./bansi/bansiHelpers";
import { featureOn } from "./bansi/accountSettingController";
import { currentUser, hasPermission } from "../middleware/permission";
import { profileUrl } from "./hr/hrHelpers";
import { runAsSystem } from "../utils/tenant";
import { parseMenuAccess, readMenuAccess, userAdminMenuId } from "./menuController";
import { isUserAdmin } from "../middleware/menuAccess";
import Branch from "../models/branch";
import { HEAD_OFFICE, readBranchScope } from "../utils/branchScope";
import { NOT_MANAGEABLE, USER_APPROVALS, USER_FLAGS, branchActor, branchUserError, canManageUser, type BranchActor } from "./userScope";

/**
 * ບັນຊີຜູ້ໃຊ້ (tbl_users) — ເບີໂທ = ຊື່ເຂົ້າລະບົບ (ບໍ່ຊ້ຳ), ລະຫັດຜ່ານເກັບເປັນ bcrypt hash ແລະ ບໍ່ສົ່ງອອກຈາກ API.
 * ສິດ creates / updates / deletes: 1 = ອະນຸຍາດ, 2 = ບໍ່ອະນຸຍາດ; status 1 ໃຊ້ງານ, 0 ປິດ (login ບໍ່ໄດ້).
 * ຜູກກັບພະນັກງານໄດ້ (employee_id) — ໜຶ່ງພະນັກງານມີໄດ້ບັນຊີດຽວ. ສິດຂອງຜູ້ເອີ້ນກວດຢູ່ routes (requirePermission);
 * ຕົນເອງປິດບັນຊີ, ຖອນສິດແກ້ໄຂ ຫຼື ລຶບບັນຊີຂອງຕົນເອງບໍ່ໄດ້ (ກັນລັອກຕົວເອງອອກຈາກລະບົບ).
 * ສິດອະນຸມັດຜ່ານ app (approve_leave / approve_correction / approve_advance / approve_movement / approve_asset / approve_overtime / approve_budget: 1 ໄດ້, 0 ບໍ່ໄດ້) ໃຊ້ໄດ້ສະເພາະບັນຊີທີ່ຜູກພະນັກງານ —
 * ບໍ່ຜູກ / ຖອນການຜູກ = ລ້າງເປັນ 0.
 * crm_director (1 = ຜູ້ອຳນວຍການຝ່າຍຂາຍ — ກົດຢູ່ crm/crmPeople.ts) ຕ້ອງຜູກພະນັກງານ ແລະ ເຫັນທຸກສາຂາ; ບໍ່ດັ່ງນັ້ນ = ລ້າງເປັນ 0.
 * ຂອບເຂດສາຂາ (branch_scope): null = ທຸກສາຂາ, array ຂອງ tbl_branch._uuid (0 = ສຳນັກງານໃຫຍ່) = ສະເພາະສາຂານັ້ນ.
 * ປະເພດ (USER_TYPE): ຜູ້ດູແລລະບົບ = ທຸກສາຂາສະເໝີ, ຫົວໜ້າສາຂາ = ຕ້ອງມີສາຂາ, ຜູ້ໃຊ້ທົ່ວໄປ = ໄດ້ທັງສອງ;
 * ປ່ຽນປະເພດຂອງບັນຊີຕົນເອງບໍ່ໄດ້ (ຈຶ່ງມີຜູ້ດູແລລະບົບຢ່າງໜ້ອຍ 1 ບັນຊີສະເໝີ).
 * ຫົວໜ້າສາຂາຈັດການໄດ້ສະເພາະບັນຊີຂອງພະນັກງານໃນສາຂາຕົນເອງ ແລະ ໃຫ້ສິດບໍ່ເກີນຕົນເອງ (./userScope); can_manage ບອກໜ້າເວັບ.
 * ເມນູທີ່ໃຊ້ໄດ້ (menu_access): null = ທຸກເມນູ, array ຂອງ tbl_main_menu._uuid = ສະເພາະເມນູນັ້ນ (ສົ່ງອອກເປັນ array ຫຼື null);
 * ບັນຊີຂອງຕົນເອງຕ້ອງມີເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ ສະເໝີ (ບ່ອນຈັດການຜູ້ໃຊ້)
 */

const ALLOW = 1;
const DENY = 2;
const MIN_PASSWORD = 6;
const PHONE = /^\+?\d{6,20}$/;
const FLAGS = USER_FLAGS;
const APPROVALS = USER_APPROVALS;

const includeAll = [
  { model: TypeUser, as: "typeuser", attributes: ["_uuid", "names"] },
  {
    model: Employee,
    as: "employee",
    attributes: ["_uuid", "emp_code", "first_name", "last_name", "work_status", "profile"],
    include: [{ model: Department, as: "department", attributes: ["_uuid", "depart_name"] }],
  },
];

const present = (user: Users) => {
  const { password: _password, ...r } = user.get({ plain: true }) as any;
  return {
    ...r,
    menu_access: readMenuAccess(r.menu_access),
    branch_scope: readBranchScope(r.branch_scope),
    employee: r.employee && { ...r.employee, profile_url: profileUrl(r.employee.profile) },
  };
};

const findFull = (id: number | string) => Users.findByPk(id, { include: includeAll });

/** present + ຜູ້ເອີ້ນແກ້ບັນຊີນີ້ໄດ້ບໍ */
const presentFor = async (actor: BranchActor | null, user: Users) => ({ ...present(user), can_manage: await canManageUser(actor, user) });

const actorOf = async (req: Request) => branchActor(await currentUser(req));

/** ບັນຊີທີ່ຫົວໜ້າສາຂາເຫັນ: ຂອງພະນັກງານໃນສາຂາ (Employee ຖືກກັ່ນຕາມສາຂາແລ້ວ) ແລະ ຂອງຕົນເອງ */
const visibleWhere = async (actor: BranchActor | null) => {
  if (!actor) return {};
  const employees = await Employee.findAll({ attributes: ["_uuid"], raw: true });
  return { [Op.or]: [{ user_uuid: actor.account.user_uuid }, { employee_id: { [Op.in]: employees.map((e) => e._uuid) } }] };
};

const selfId = (req: Request) => Number(req.user?.sub);

type UserInput = Partial<{
  user_name: string;
  phones: string;
  type_user: number;
  employee_id: number | null;
  status: number;
  creates: number;
  updates: number;
  deletes: number;
  approve_leave: number;
  approve_correction: number;
  approve_advance: number;
  approve_movement: number;
  approve_asset: number;
  approve_overtime: number;
  approve_budget: number;
  crm_director: number;
  credit_approve_limit: number | null;
  menu_access: string | null;
  branch_scope: string | null;
}>;

/**
 * ສິດທີ່ບັນຊີນີ້ມີບໍ່ໄດ້ = 0 (next = ຄ່າຫຼັງບັນທຶກ): ບໍ່ມີພະນັກງານທີ່ຜູກ = ອະນຸມັດຜ່ານ app ບໍ່ໄດ້ (app ລັອກອິນດ້ວຍພະນັກງານ);
 * ຜູ້ອຳນວຍການຝ່າຍຂາຍ ຕ້ອງເປັນພະນັກງານ ແລະ ເຫັນທຸກສາຂາ
 */
const dropUnusable = (input: UserInput, next: Pick<UserInput, "employee_id" | "branch_scope">): UserInput => ({
  ...input,
  ...(next.employee_id ? {} : Object.fromEntries(APPROVALS.map((flag) => [flag, 0]))),
  ...(next.employee_id && !next.branch_scope ? {} : { crm_director: 0 }),
});

/** null = ທຸກສາຂາ; array = ສາຂາຂອງບໍລິສັດນີ້ (0 = ສຳນັກງານໃຫຍ່) ຢ່າງໜ້ອຍ 1 ແຫ່ງ — ສະເພາະບໍລິສັດທີ່ເປີດໃຊ້ສາຂາ */
const parseBranchScope = async (input: unknown): Promise<{ value: string | null } | { error: string }> => {
  if (input === null) return { value: null };
  if (!Array.isArray(input)) return { error: "ຂອບເຂດສາຂາບໍ່ຖືກຕ້ອງ" };
  if (!(await featureOn("use_branches"))) return { error: "ບໍລິສັດບໍ່ໄດ້ເປີດໃຊ້ສາຂາ" };
  const ids = [...new Set(input.map(Number))].sort((a, b) => a - b);
  if (!ids.length) return { error: "ກະລຸນາເລືອກສາຂາທີ່ຜູ້ໃຊ້ນີ້ຄຸມ ຢ່າງໜ້ອຍ 1 ແຫ່ງ" };
  const branches = ids.filter((id) => id !== HEAD_OFFICE);
  if (ids.some((id) => !Number.isInteger(id) || id < 0) || (await Branch.count({ where: { _uuid: branches } })) !== branches.length) return { error: "ບໍ່ພົບສາຂາທີ່ເລືອກ" };
  return { value: JSON.stringify(ids) };
};

/** ປະເພດ ແລະ ສາຂາ ຂອງບັນຊີຫຼັງບັນທຶກ ຕ້ອງໄປນຳກັນ — ຄືນຂໍ້ຄວາມຜິດພາດ ຫຼື null */
const typeScopeError = async ({ type_user, branch_scope }: Pick<UserInput, "type_user" | "branch_scope">) => {
  if (type_user === USER_TYPE.admin && branch_scope) return "ຜູ້ດູແລລະບົບເຫັນທຸກສາຂາ — ຖ້າຈະໃຫ້ເຫັນສະເພາະສາຂາ ໃຫ້ເລືອກປະເພດ ຫົວໜ້າສາຂາ ຫຼື ຜູ້ໃຊ້ທົ່ວໄປ";
  if (type_user === USER_TYPE.head && !branch_scope) return (await featureOn("use_branches")) ? "ກະລຸນາເລືອກສາຂາທີ່ຫົວໜ້າສາຂານີ້ຄຸມ" : "ກະລຸນາເລືອກປະເພດຜູ້ໃຊ້";
  return null;
};

/** ເອົາສະເພາະຖັນທີ່ແກ້ໄດ້ ແລະ ກວດຄ່າ — ລະຫັດຜ່ານບໍ່ຜ່ານທາງນີ້ (ໃຊ້ /user/password/:id) */
const parseInput = async (body: any, exceptId?: number, actor: BranchActor | null = null): Promise<UserInput | { error: string }> => {
  const input: UserInput = {};
  if (body.user_name !== undefined) {
    const name = String(body.user_name ?? "").trim();
    if (!name) return { error: "ກະລຸນາປ້ອນຊື່ຜູ້ໃຊ້" };
    input.user_name = name.slice(0, 100);
  }
  if (body.phones !== undefined) {
    const phones = String(body.phones ?? "").replace(/[\s-]/g, "");
    if (!PHONE.test(phones)) return { error: "ເບີໂທບໍ່ຖືກຕ້ອງ (ຕົວເລກ 6–20 ຕົວ)" };
    // ເບີໂທ = ຊື່ເຂົ້າລະບົບ — ຫ້າມຊ້ຳທົ່ວລະບົບ (ທຸກບໍລິສັດ)
    const taken = await runAsSystem(() => Users.count({
      where: { phones, ...(exceptId ? { user_uuid: { [Op.ne]: exceptId } } : {}) },
    }));
    if (taken) return { error: `ເບີ ${phones} ມີບັນຊີແລ້ວ` };
    input.phones = phones;
  }
  if (body.type_user !== undefined) {
    const type = await TypeUser.findByPk(Number(body.type_user));
    if (!type) return { error: "ກະລຸນາເລືອກປະເພດຜູ້ໃຊ້" };
    input.type_user = Number(body.type_user);
  }
  if (body.employee_id !== undefined) {
    const employeeId = Number(body.employee_id) || null;
    if (employeeId) {
      const employee = await Employee.findByPk(employeeId, { attributes: ["_uuid"] });
      if (!employee) return { error: actor ? "ພະນັກງານນີ້ບໍ່ໄດ້ຢູ່ໃນສາຂາຂອງທ່ານ" : "ບໍ່ພົບພະນັກງານທີ່ເລືອກ" };
      const linked = await Users.findOne({
        where: { employee_id: employeeId, ...(exceptId ? { user_uuid: { [Op.ne]: exceptId } } : {}) },
        attributes: ["user_name"],
      });
      if (linked) return { error: `ພະນັກງານນີ້ມີບັນຊີແລ້ວ (${linked.user_name})` };
    }
    input.employee_id = employeeId;
  }
  if (body.status !== undefined) input.status = Number(body.status) === 1 ? 1 : 0;
  for (const flag of FLAGS) {
    if (body[flag] !== undefined) input[flag] = Number(body[flag]) === ALLOW ? ALLOW : DENY;
  }
  for (const flag of APPROVALS) {
    if (body[flag] !== undefined) input[flag] = Number(body[flag]) === 1 || body[flag] === true ? 1 : 0;
  }
  if (body.crm_director !== undefined) input.crm_director = Number(body.crm_director) === 1 ? 1 : 0;
  // ວົງເງິນອະນຸມັດສິນເຊື່ອ (ກີບ): ຫວ່າງ = ບໍ່ຈຳກັດ
  if (body.credit_approve_limit !== undefined && !actor) {
    const raw = body.credit_approve_limit;
    const limit = raw === null || raw === "" ? null : Number(String(raw).replace(/,/g, ""));
    if (limit !== null && !(limit >= 0)) return { error: "ວົງເງິນອະນຸມັດສິນເຊື່ອຕ້ອງເປັນຕົວເລກ" };
    input.credit_approve_limit = limit;
  }
  if (body.menu_access !== undefined) {
    // ຫົວໜ້າສາຂາໃຫ້ "ທຸກເມນູ" ບໍ່ໄດ້ — null = ເມນູທີ່ຕົນເອງມີ
    const access = await parseMenuAccess(actor && body.menu_access === null ? actor.menuIds : body.menu_access);
    if ("error" in access) return { error: access.error };
    input.menu_access = access.value;
  }
  if (body.branch_scope !== undefined) {
    const scope = await parseBranchScope(body.branch_scope);
    if ("error" in scope) return { error: scope.error };
    input.branch_scope = scope.value;
  }
  return input;
};

/** POST /user/fetch — ທຸກບັນຊີ (ບໍ່ມີລະຫັດຜ່ານ) + ປະເພດ + ພະນັກງານທີ່ຜູກ */
export const getUsers = async (req: Request, res: Response) => {
  try {
    const actor = await actorOf(req);
    const rows = await Users.findAll({ where: await visibleWhere(actor), include: includeAll, order: [["user_uuid", "ASC"]] });
    res.status(200).json({ data: await Promise.all(rows.map((row) => presentFor(actor, row))), total: rows.length });
  } catch (error) {
    sendError(res, error, "Failed to fetch users");
  }
};

/** POST /user/create { user_name, phones, password, type_user, employee_id?, creates, updates, deletes, status?, menu_access? } */
export const createUser = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const password = String(body.password ?? "");
    if (password.length < MIN_PASSWORD) {
      res.status(400).json({ message: `ລະຫັດຜ່ານຕ້ອງມີຢ່າງໜ້ອຍ ${MIN_PASSWORD} ຕົວ` });
      return;
    }
    const actor = await actorOf(req);
    const defaults = { status: 1, creates: DENY, updates: DENY, deletes: DENY, ...(actor ? { type_user: USER_TYPE.general, branch_scope: actor.branches, menu_access: actor.menuIds } : {}) };
    const input = await parseInput({ ...defaults, ...body }, undefined, actor);
    if ("error" in input) {
      res.status(400).json({ message: input.error });
      return;
    }
    if (!input.user_name || !input.phones || !input.type_user) {
      res.status(400).json({ message: "ກະລຸນາປ້ອນຊື່, ເບີໂທ ແລະ ເລືອກປະເພດຜູ້ໃຊ້" });
      return;
    }
    const mismatch = await typeScopeError(input);
    if (mismatch) {
      res.status(400).json({ message: mismatch });
      return;
    }
    const refused = actor && (await branchUserError(actor, input));
    if (refused) {
      res.status(403).json({ message: refused });
      return;
    }
    const overLimit = input.status === 0 ? null : await seatLimitMessage(req, "users");
    if (overLimit) {
      res.status(403).json({ code: "PLAN_LIMIT", message: overLimit });
      return;
    }
    const row = await Users.create({
      ...(dropUnusable(input, input) as Required<UserInput>),
      user_uuid: await maxid(Users, "user_uuid"),
      password: await bcrypt.hash(password, 10),
    });
    const saved = await findFull(row.user_uuid);
    res.status(200).json({ message: "User created successfully", data: saved && (await presentFor(actor, saved)) });
  } catch (error) {
    sendError(res, error, "Failed to create user");
  }
};

/** GET /user/:id */
export const getUserById = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const actor = await actorOf(req);
    const user = await Users.findOne({ where: { [Op.and]: [{ user_uuid: decodeId(req) }, await visibleWhere(actor)] }, include: includeAll });
    if (!user) {
      res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
      return;
    }
    res.status(200).json({ data: await presentFor(actor, user) });
  } catch (error) {
    sendError(res, error, "Failed to fetch user");
  }
};

/** PUT /user/:id — ຊື່, ເບີໂທ, ປະເພດ, ພະນັກງານ, ສິດ, ສະຖານະ (ສົ່ງສະເພາະຖັນທີ່ປ່ຽນກໍ່ໄດ້ ເຊັ່ນ { status }) */
export const updateUser = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const id = Number(decodeId(req));
    const row = await Users.findByPk(id);
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
      return;
    }
    const actor = await actorOf(req);
    if (!(await canManageUser(actor, row))) {
      res.status(403).json({ message: NOT_MANAGEABLE });
      return;
    }
    const input = await parseInput(req.body || {}, id, actor);
    if ("error" in input) {
      res.status(400).json({ message: input.error });
      return;
    }
    const next = { ...row.get({ plain: true }), ...input };
    const refused = actor && (await branchUserError(actor, next));
    if (refused) {
      res.status(403).json({ message: refused });
      return;
    }
    if (id === selfId(req) && (input.status === 0 || input.updates === DENY)) {
      res.status(400).json({ message: "ປິດບັນຊີ ຫຼື ຖອນສິດແກ້ໄຂ ຂອງຕົນເອງບໍ່ໄດ້" });
      return;
    }
    if (id === selfId(req) && next.type_user !== Number(row.type_user)) {
      res.status(400).json({ message: "ປ່ຽນປະເພດຂອງບັນຊີຕົນເອງບໍ່ໄດ້ — ໃຫ້ຜູ້ດູແລລະບົບຄົນອື່ນເປັນຜູ້ຕັ້ງ" });
      return;
    }
    const mismatch = input.type_user !== undefined || input.branch_scope !== undefined ? await typeScopeError(next) : null;
    if (mismatch) {
      res.status(400).json({ message: mismatch });
      return;
    }
    if (id === selfId(req) && input.menu_access) {
      const adminMenu = await userAdminMenuId();
      if (adminMenu && !readMenuAccess(input.menu_access)?.includes(adminMenu)) {
        res.status(400).json({ message: "ຖອນເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ ອອກຈາກບັນຊີຂອງຕົນເອງບໍ່ໄດ້" });
        return;
      }
    }
    // ເປີດບັນຊີທີ່ປິດໄວ້ຄືນ = ນັບເປັນບັນຊີເພີ່ມ
    if (input.status === 1 && Number(row.status) !== 1) {
      const overLimit = await seatLimitMessage(req, "users");
      if (overLimit) {
        res.status(403).json({ code: "PLAN_LIMIT", message: overLimit });
        return;
      }
    }
    await row.update({ ...dropUnusable(input, next), updatedAt: new Date() } as any);
    const saved = await findFull(id);
    res.status(200).json({ message: "User updated successfully", data: saved && (await presentFor(actor, saved)) });
  } catch (error) {
    sendError(res, error, "Failed to update user");
  }
};

/**
 * PUT /user/password/:id { password, current_password? } — ປ່ຽນລະຫັດຂອງຕົນເອງ (ຕ້ອງໃສ່ລະຫັດປັດຈຸບັນ)
 * ຫຼື ຕັ້ງລະຫັດໃໝ່ໃຫ້ຄົນອື່ນ (ຕ້ອງມີສິດແກ້ໄຂ)
 */
export const updatePassword = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const id = Number(decodeId(req));
    const actor = await currentUser(req);
    if (!actor) {
      res.status(401).json({ message: "ກະລຸນາເຂົ້າລະບົບໃໝ່" });
      return;
    }
    const isSelf = Number(actor.user_uuid) === id;
    if (isSelf) {
      const stored = await Users.findByPk(id, { attributes: ["password"] });
      const ok = await bcrypt.compare(String(req.body?.current_password ?? ""), stored?.password ?? "");
      if (!ok) {
        res.status(400).json({ message: "ລະຫັດຜ່ານປັດຈຸບັນບໍ່ຖືກຕ້ອງ" });
        return;
      }
    } else if (!hasPermission(actor, "updates") || !(await isUserAdmin(req))) {
      res.status(403).json({ message: "ທ່ານບໍ່ມີສິດປ່ຽນລະຫັດຜ່ານຂອງຜູ້ໃຊ້ອື່ນ" });
      return;
    } else {
      const limited = await branchActor(actor);
      const target = limited && (await Users.findByPk(id));
      if (target && !(await canManageUser(limited, target))) {
        res.status(403).json({ message: NOT_MANAGEABLE });
        return;
      }
    }
    const password = String(req.body?.password ?? "");
    if (password.length < MIN_PASSWORD) {
      res.status(400).json({ message: `ລະຫັດຜ່ານຕ້ອງມີຢ່າງໜ້ອຍ ${MIN_PASSWORD} ຕົວ` });
      return;
    }
    const [count] = await Users.update(
      { password: await bcrypt.hash(password, 10), updatedAt: new Date() } as any,
      { where: { user_uuid: id } }
    );
    if (!count) {
      res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
      return;
    }
    res.status(200).json({ message: "Password updated successfully" });
  } catch (error) {
    sendError(res, error, "Failed to update password");
  }
};

/** DELETE /user/:id — ລຶບບັນຊີຂອງຕົນເອງບໍ່ໄດ້ */
export const deleteUser = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const id = Number(decodeId(req));
    if (id === selfId(req)) {
      res.status(400).json({ message: "ລຶບບັນຊີຂອງຕົນເອງບໍ່ໄດ້" });
      return;
    }
    const actor = await actorOf(req);
    const target = actor && (await Users.findByPk(id));
    if (target && !(await canManageUser(actor, target))) {
      res.status(403).json({ message: NOT_MANAGEABLE });
      return;
    }
    const deleted = await Users.destroy({ where: { user_uuid: id } });
    if (!deleted) {
      res.status(404).json({ message: "ບໍ່ພົບຜູ້ໃຊ້" });
      return;
    }
    res.status(200).json({ message: "User deleted" });
  } catch (error) {
    sendError(res, error, "Failed to delete user");
  }
};

/** GET /user/type — ປະເພດຜູ້ໃຊ້ (ເປີດສາທາລະນະ) */
export const getTypeUser = async (_req: Request, res: Response) => {
  try {
    const data = await TypeUser.findAll({ order: [["_uuid", "ASC"]] });
    res.status(200).json({ message: "OK", data });
  } catch (error) {
    sendError(res, error, "Failed to get type user");
  }
};
