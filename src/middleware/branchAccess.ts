import { NextFunction, Request, Response } from "express";
import { readBranchScope } from "../utils/branchScope";
import { currentBranches, runInBranches } from "../utils/tenant";
import { USER_TYPE } from "../models/typeUserModel";
import { hasMenu } from "./menuAccess";
import type { Account } from "../queries/session";

/**
 * ບັນຊີທີ່ຈຳກັດສາຂາ (tbl_users.branch_scope ບໍ່ແມ່ນ NULL) — ຫົວໜ້າສາຂາ ແລະ ພະນັກງານຂອງສາຂາ. ໃຊ້ໄດ້ສະເພາະ API ຂອງເມນູທີ່
 * ບັນຊີນັ້ນໄດ້ຮັບ (menu_access) ແລະ ຂໍ້ມູນກາງທີ່ທຸກໜ້າຕ້ອງໃຊ້ — ນອກນັ້ນ = 403 (ບັນຊີ, ເງິນເດືອນ, ຂໍ້ມູນບໍລິສັດ, ໂມດູນທີ່ຍັງບໍ່ແຍກສາຂາ).
 * API ໃໝ່ທີ່ບໍ່ໄດ້ເພີ່ມໃສ່ນີ້ ຈຶ່ງປິດໄວ້ກ່ອນສະເໝີ. ແຖວທີ່ເຫັນ / ແກ້ໄດ້ ຖືກກັ່ນຕາມສາຂາໃນຊັ້ນ model (utils/branchScope) ຫຼື ໃນ
 * controller (ປະຊຸມ, ໃບສະເໜີລາຄາ). ໜ້າຂອງຕົນເອງ (/…/me) ບໍ່ຜ່ານບ່ອນນີ້
 */

/** [method, path] — path ມີເລກແຖວເປັນ base64 */
type Rule = [string, RegExp];

/** ທຸກບັນຊີຂອງສາຂາ: ເມນູ, ຕັ້ງຄ່າ ແລະ ລາຍຊື່ກາງທີ່ໜ້າເວັບຕ້ອງໃຊ້ (ອ່ານຢ່າງດຽວ), ລາຍຊື່ພະນັກງານຂອງສາຂາ */
const SHARED: Rule[] = [
  // ເວັບກວດ token ທຸກເທື່ອທີ່ເປີດ — ບັນຊີທີ່ບໍ່ມີເມນູ /hr ກໍຕ້ອງຜ່ານ
  ["GET", /^\/user\/session$/],
  ["GET", /^\/menu\/main$/],
  ["POST", /^\/menu-lock\/verify$/],
  ["GET", /^\/company(?:\/plan)?$/],
  ["GET", /^\/account-setting$/],
  ["GET", /^\/currency$/],
  ["GET", /^\/address\/province$/],
  ["GET", /^\/bank(?:\/fetch)?$/],
  ["GET", /^\/(?:department|position|hr-option|branch)\/(?:fetch|option)$/],
  ["GET", /^\/(?:skill|holiday|leave-type|shift)\/fetch$/],
  ["GET", /^\/payroll\/cycle$/],
  ["GET", /^\/hr\/pending$/],
  // ໂຄງຮ່າງ (ຟອມພະນັກງານເລືອກຫົວໜ້າສາຍງານ) — ຄົນຂອງສາຂາ + ຫົວໜ້າສາຍງານຂອງເຂົາ (ອາດຢູ່ສາຂາອື່ນ): branchView.chartPeople
  ["GET", /^\/org\/chart$/],
  ["GET", /^\/employee\/option$/],
  ["GET", /^\/ai\/status$/],
  ["POST", /^\/ai\/(?:chat|speak|transcribe)$/],
  // ບັນຊີຂອງຕົນເອງ (ລະຫັດຜ່ານ) — ຂອງຄົນອື່ນຕ້ອງມີເມນູ /hr (userController ກວດເອງ)
  ["PUT", /^\/user\/password\/[^/]+$/],
];

/** ເມນູ desktop ທີ່ແຍກຕາມສາຂາແລ້ວ → API ຂອງມັນ. ຕ້ອງຕິກໃນ menu_access ຂອງບັນຊີນັ້ນ (/hr = ຫົວໜ້າສາຂາ) */
const BY_MENU: Record<string, Rule[]> = {
  "/calendar": [],
  // ສະເພາະໜ້າຜູ້ໃຊ້ລະບົບ: ບັນຊີຂອງພະນັກງານໃນສາຂາ ແລະ ສິດບໍ່ເກີນຕົນເອງ (controllers/userScope)
  "/hr": [
    ["GET", /^\/menu\/all$/],
    ["GET", /^\/user\/[^/]+$/],
    ["POST", /^\/user\/(?:fetch|create)$/],
    ["PUT", /^\/user\/[^/]+$/],
    ["DELETE", /^\/user\/[^/]+$/],
  ],
  "/hr/employees": [
    ["GET", /^\/employee\/(?:fetch|expiring|attendance-mode)$/],
    ["GET", /^\/employee\/(?:summary|salary-history|document\/download|resume-line\/file)\/[^/]+$/],
    ["POST", /^\/employee\/(?:create|resume\/[^/]+|document\/[^/]+)$/],
    ["PUT", /^\/employee\/(?:skills|resume-line|attendance-mode|document|app-password)\/[^/]+$/],
    // PUT /employee/bulk (ແລະ ນຳເຂົ້າ Excel) = ສະເພາະ admin ຫຼັກ
    ["PUT", /^\/employee\/(?!bulk$)[^/]+$/],
    ["DELETE", /^\/employee\/(?:(?:resume-line|document)\/)?[^/]+$/],
    ["GET", /^\/movement\/(?:fetch|file\/[^/]+)$/],
    ["GET", /^\/leave\/quota\/[^/]+$/],
    ["PUT", /^\/leave\/quota\/[^/]+$/],
  ],
  "/hr/attendance": [
    ["GET", /^\/employee\/attendance-mode$/],
    ["PUT", /^\/employee\/attendance-mode\/[^/]+$/],
    ["POST", /^\/attendance\/(?:daily|monthly|records|save)$/],
    ["DELETE", /^\/attendance\/[^/]+$/],
    ["GET", /^\/leave\/(?:quota|file\/download)\/[^/]+$/],
    ["POST", /^\/leave\/(?:fetch|balance|create)$/],
    ["PUT", /^\/leave\/(?:quota|approve|reject|revoke)\/[^/]+$/],
    ["POST", /^\/correction\/fetch$/],
    ["PUT", /^\/correction\/(?:approve|reject)\/[^/]+$/],
    ["GET", /^\/overtime\/offday$/],
    ["POST", /^\/overtime\/(?:fetch|create|request\/fetch)$/],
    ["PUT", /^\/overtime\/(?:offday\/skip|request\/(?:approve|reject)\/[^/]+|[^/]+)$/],
    ["DELETE", /^\/overtime\/[^/]+$/],
    ["POST", /^\/swap\/fetch$/],
    ["PUT", /^\/swap\/(?:approve|reject)\/[^/]+$/],
    ["POST", /^\/shift\/roster(?:\/save)?$/],
  ],
  "/hr/movements": [
    ["GET", /^\/movement\/(?:fetch|(?:file|current)\/[^/]+)$/],
    ["POST", /^\/movement\/create$/],
    ["PUT", /^\/movement\/(?:(?:approve|reject|cancel)\/)?[^/]+$/],
  ],
  // ອັດຕາເງິນຊົດເຊີຍ (PUT /resignation/setting) = admin ຫຼັກ
  "/hr/resignations": [
    ["GET", /^\/resignation\/(?:fetch|preview|setting|file\/[^/]+)$/],
    ["POST", /^\/resignation\/create$/],
    ["PUT", /^\/resignation\/(?:(?:approve|reject|cancel)\/)?(?!setting$)[^/]+$/],
  ],
  // ລາຍການຊັບສິນເປັນຂອງທັງບໍລິສັດ (ແກ້ / ລຶບໄດ້ສະເພາະທີ່ຕົນເອງເພີ່ມ — assetController); ຕັ້ງຄ່າ / ປະເພດ = admin ຫຼັກ
  "/hr/assets": [
    ["GET", /^\/asset\/(?:fetch|issues|requests|setting|issue\/[^/]+\/return-info)$/],
    ["POST", /^\/asset\/(?:item|item\/bulk|issue)$/],
    ["PUT", /^\/asset\/(?:item\/[^/]+|issue\/[^/]+(?:\/(?:return|undo-return))?|request\/(?:approve|reject)\/[^/]+)$/],
    ["DELETE", /^\/asset\/(?:item|issue)\/[^/]+$/],
  ],
  // ໃບຂອງຄົນໃນສາຂາ; ຕັ້ງຄ່າ (ໃຜສະເໜີໄດ້) = admin ຫຼັກ, ຈ່າຍ / ຢືນຢັນ = ບັນຊີ
  "/hr/budget-requests": [
    ["POST", /^\/budget-request\/(?:fetch|create)$/],
    ["GET", /^\/budget-request\/(?:file\/download\/)?(?!setting$)[^/]+$/],
    ["PUT", /^\/budget-request\/(?:approve|reject|return|cancel|settle|update)\/[^/]+$/],
  ],
  // ຮອບ ແລະ ເກນ ເປັນຂອງທັງບໍລິສັດ: ອ່ານ + ເພີ່ມຄົນຂອງສາຂາ; ສ້າງ / ແກ້ / ລຶບຮອບ = admin ຫຼັກ
  "/hr/appraisals": [
    ["GET", /^\/appraisal\/(?:round\/)?[^/]+$/],
    ["POST", /^\/appraisal\/round\/[^/]+\/people$/],
    ["POST", /^\/appraisal\/(?!round\/)[^/]+\/analyze$/],
    ["PUT", /^\/appraisal\/(?!(?:round|criteria)(?:\/|$))[^/]+(?:\/(?:confirm|return|unconfirm|exclude|include))?$/],
  ],
  // ຫ້ອງປະຊຸມ ແລະ ຕັ້ງຄ່າ = admin ຫຼັກ; ປະຊຸມທີ່ເຫັນ / ຈັດການໄດ້ = meetingKit.rightsOf
  "/hr/meetings": [
    ["GET", /^\/meeting\/(?:file\/)?[^/]+$/],
    ["POST", /^\/meeting\/(?:create|check|(?!room\/)[^/]+\/(?:note|action|file))$/],
    ["PUT", /^\/meeting\/(?!(?:setting|room)(?:\/|$))[^/]+(?:\/(?:cancel|start|end|attendance|minutes|submit|approve|return|reopen|note\/[^/]+))?$/],
    ["DELETE", /^\/meeting\/(?:file\/[^/]+|(?!(?:room|file)\/)[^/]+\/(?:note|action)\/[^/]+)$/],
  ],
  // ໂປຣເຈັກຂອງວຽກເປັນຂອງທັງບໍລິສັດ: ອ່ານຢ່າງດຽວ
  "/hr/tasks": [
    ["GET", /^\/task\/(?:project\/fetch|file\/download\/[^/]+|[^/]+)$/],
    ["POST", /^\/task\/(?:fetch|create|bulk|(?:file|comment)\/[^/]+)$/],
    ["PUT", /^\/task\/(?:(?:status|star|item)\/)?[^/]+$/],
    ["DELETE", /^\/task\/(?:file|comment)\/[^/]+$/],
  ],
  // ລູກຄ້າເປັນຂອງທັງບໍລິສັດ (ອ່ານ + ເພີ່ມໃໝ່ — ບໍ່ມີຍອດໜີ້; ຜູ້ຕິດຕໍ່ = ເພີ່ມ / ແກ້ໄດ້); ໂປຣເຈັກ, ປະເພດເອກະສານ = ອ່ານຢ່າງດຽວ; ທີມຂາຍ = ລູກທີມຂອງຕົນ
  "/crm/quotations": [
    ["GET", /^\/crm\/(?:summary|people|quote\/[^/]+|file\/[^/]+|(?:project|doc-type|team)\/fetch)$/],
    ["POST", /^\/crm\/(?:team\/create|quote\/(?:create|[^/]+\/(?:activity|files)))$/],
    ["PUT", /^\/crm\/(?:quote\/[^/]+(?:\/(?:status|followers))?|(?:activity|team)\/[^/]+)$/],
    ["DELETE", /^\/crm\/(?:quote|activity|file|team)\/[^/]+$/],
    ["GET", /^\/partner\/fetch$/],
    ["POST", /^\/partner\/(?:create|[^/]+\/contact)$/],
    ["PUT", /^\/partner\/contact\/[^/]+$/],
    ["DELETE", /^\/partner\/contact\/[^/]+$/],
  ],
};

export const BRANCH_MENUS: readonly string[] = Object.keys(BY_MENU);

const matches = (rules: Rule[], method: string, path: string) => rules.some(([verb, route]) => verb === method && route.test(path));

/** ຂອບເຂດສາຂາຂອງບັນຊີ — null = ທຸກສາຂາ (admin ຫຼັກ) */
export const branchesOf = (account: Pick<Account, "branch_scope"> | null | undefined) => readBranchScope(account?.branch_scope);

/** ຈັດການບັນຊີຜູ້ໃຊ້ໄດ້ບໍ: ຜູ້ດູແລລະບົບ (ທຸກບັນຊີ) ຫຼື ຫົວໜ້າສາຂາ (ພະນັກງານຂອງສາຂາຕົນ — controllers/userScope). ຜູ້ໃຊ້ທົ່ວໄປ = ບໍ່ໄດ້ ເຖິງຕິກທຸກເມນູ */
export const managesUsers = (account: Account | null | undefined) =>
  Number(account?.type_user) === (branchesOf(account) ? USER_TYPE.head : USER_TYPE.admin);

/** ເຮັດ request ຕໍ່ໃນຂອບເຂດສາຂາຂອງບັນຊີ (verifyToken) */
export const enterBranches = async (account: Account | null, req: Request, res: Response, next: NextFunction) => {
  const branches = branchesOf(account);
  if (!branches) return next();
  const path = req.path.length > 1 ? req.path.replace(/\/+$/, "") : req.path;
  const method = req.method === "HEAD" ? "GET" : req.method;
  try {
    let open = matches(SHARED, method, path);
    for (const menu of BRANCH_MENUS) {
      if (open) break;
      open = matches(BY_MENU[menu], method, path) && (await hasMenu(req, menu));
    }
    if (!open) {
      res.status(403).json({ code: "BRANCH_ONLY", message: "ບັນຊີນີ້ໃຊ້ໄດ້ສະເພາະເມນູທີ່ໄດ້ຮັບ ແລະ ຂໍ້ມູນຂອງສາຂາຕົນເອງ" });
      return;
    }
  } catch (error) {
    console.error("enterBranches", error);
    res.status(500).json({ message: "Error checking branch access" });
    return;
  }
  return runInBranches(branches, () => next());
};

/**
 * ຕົວກັ່ນສາຂາຂອງລາຍການ HR: branch_id (body ຫຼື query; 0 = ສຳນັກງານໃຫຍ່, ວ່າງ = ທຸກແຫ່ງ) → ແຖວ, ຈຳນວນ ແລະ ຍອດລວມ
 * ຄືທີ່ບັນຊີຂອງສາຂານັ້ນເຫັນ. ແຄບລົງຢ່າງດຽວ: ບັນຊີຂອງສາຂາເລືອກສາຂາອື່ນ = ບໍ່ມີແຖວ
 */
export const inChosenBranch = (req: Request, _res: Response, next: NextFunction) => {
  const raw = req.body?.branch_id ?? req.query?.branch_id;
  const id = Number(raw);
  if (raw === undefined || raw === null || raw === "" || !Number.isInteger(id) || id < 0) return next();
  const scope = currentBranches();
  return runInBranches(scope ? scope.filter((branch) => branch === id) : [id], () => next());
};
