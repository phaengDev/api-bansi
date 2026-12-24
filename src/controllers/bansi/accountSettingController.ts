import { Request, Response } from "express";
import { Op, Transaction } from "sequelize";
import AccountSetting from "../../models/accountSetting";
import Users from "../../models/userModel";
import { accountSettingRow, type AccountSettingRow } from "../../queries/settings";
import { sendError } from "./bansiHelpers";

/**
 * ຕັ້ງຄ່າບັນຊີຂອງບໍລິສັດ (tbl_account_setting, ແຖວດຽວ) — ຮູບແບບການໃຊ້ງານ (ທຳມະດາ / ຄົບຕາມມາດຕະຖານ), ຮູບແບບຕົວເລກ, ເລກອາກອນ, ຜູ້ເຊັນງົບ, ຟັງຊັນທີ່ໃຊ້,
 * ອັດຕາອາກອນກຳໄລ ແລະ ນະໂຍບາຍບັນຊີ. ວັນທີປິດງວດ (lock_date) ປ່ຽນຜ່ານ /period-close ເທົ່ານັ້ນ
 */

const FLAGS = [
  "use_vat", "use_fixed_assets", "use_withholding", "use_fx_revaluation", "use_bank_reconciliation", "use_credit", "credit_waiver_approval",
  // HR: ສາຂາ / ກະເຮັດວຽກ — ປ່ຽນ = ມື້ເຮັດວຽກຂອງໃບເງິນເດືອນຮ່າງປ່ຽນ
  "use_branches", "use_shifts",
] as const;
/** ຟັງຊັນທີ່ປ່ຽນມື້ / ເວລາເຮັດວຽກ — ເປີດ/ປິດ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ */
const SCHEDULE_FLAGS = ["use_branches", "use_shifts"] as const;
const TEXTS: [field: "tax_id" | "chief_accountant" | "director" | "invoice_license", max: number][] = [
  ["tax_id", 50],
  ["invoice_license", 100],
  ["chief_accountant", 150],
  ["director", 150],
];
const MAX_POLICIES = 20000;

/** ແຖວຕັ້ງຄ່າຂອງບໍລິສັດ ສຳລັບແກ້ໄຂ (ອ່ານສົດ) — ຍັງບໍ່ມີ = ສ້າງດ້ວຍຄ່າຕັ້ງຕົ້ນ */
export const loadAccountSetting = async (t?: Transaction) => {
  const row = await AccountSetting.findOne({ order: [["_uuid", "ASC"]], transaction: t });
  return row ?? AccountSetting.create({}, { transaction: t });
};

/** ຕັ້ງຄ່າບັນຊີ ສຳລັບອ່ານ — ໃນ transaction ອ່ານສົດ, ນອກນັ້ນ queries/settings */
export const accountSetting = async (t?: Transaction): Promise<AccountSettingRow> =>
  (t ? null : await accountSettingRow()) ?? loadAccountSetting(t);

/** ຮູບແບບການໃຊ້ງານ */
export const SIMPLE_MODE = 1;
export const FULL_MODE = 2;

/** ບໍລິສັດໃຊ້ແບບທຳມະດາ (ບໍ່ມີອາກອນ) ບໍ — ເງິນເດືອນບໍ່ຫັກອາກອນລາຍໄດ້ ເມື່ອເປັນແບບນີ້ */
export const isSimpleMode = async (t?: Transaction) =>
  Number((await accountSetting(t)).accounting_mode) === SIMPLE_MODE;

/** ຟັງຊັນທີ່ກ່ຽວກັບອາກອນ/ມາດຕະຖານ — ແບບທຳມະດາປິດສະເໝີ ບໍ່ວ່າຈະຕັ້ງໄວ້ແນວໃດ */
const COMPLIANCE_FLAGS = new Set<string>(["use_vat", "use_withholding", "use_fx_revaluation"]);

/** ຟັງຊັນເປີດໃຊ້ຢູ່ບໍ (ໃຊ້ໃນ controller ອື່ນ) */
export const featureOn = async (feature: (typeof FLAGS)[number], t?: Transaction) => {
  const row = await accountSetting(t);
  if (COMPLIANCE_FLAGS.has(feature) && Number(row.accounting_mode) === SIMPLE_MODE) return false;
  return Number(row[feature]) === 1;
};

/** ປິດສາຂາບໍ່ໄດ້ ຖ້າຍັງມີບັນຊີທີ່ຈຳກັດສາຂາ (ປິດແລ້ວ ໜ້າເວັບບໍ່ສະແດງສາຂາ ຈຶ່ງແກ້ບັນຊີນັ້ນບໍ່ໄດ້ອີກ) — ຄືນຂໍ້ຄວາມ ຫຼື null */
const branchesInUse = async () => {
  const users = await Users.findAll({ where: { branch_scope: { [Op.ne]: null } }, attributes: ["user_name"], raw: true });
  if (!users.length) return null;
  const names = users.slice(0, 5).map((user) => user.user_name).join(", ");
  return `ຍັງມີ ${users.length} ບັນຊີທີ່ເຫັນສະເພາະສາຂາ (${names}${users.length > 5 ? " …" : ""}) — ໄປໜ້າຜູ້ໃຊ້ລະບົບ ປ່ຽນປະເພດ ຫຼື ສາຂາ ໃຫ້ເຫັນທຸກສາຂາກ່ອນ ຈຶ່ງປິດສາຂາໄດ້`;
};

/** GET /account-setting */
export const getAccountSetting = async (_req: Request, res: Response) => {
  try {
    res.status(200).json({ data: await accountSetting() });
  } catch (error) {
    sendError(res, error, "Error getting account settings");
  }
};

/** PUT /account-setting — ສົ່ງສະເພາະຊ່ອງທີ່ປ່ຽນກໍ່ໄດ້ */
export const updateAccountSetting = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const patch: Record<string, unknown> = {};
    if (body.accounting_mode !== undefined) patch.accounting_mode = Number(body.accounting_mode) === SIMPLE_MODE ? SIMPLE_MODE : FULL_MODE;
    if (body.number_format !== undefined) patch.number_format = Number(body.number_format) === 2 ? 2 : 1;
    for (const field of FLAGS) {
      if (body[field] !== undefined) patch[field] = Number(body[field]) === 1 || body[field] === true ? 1 : 0;
    }
    for (const [field, max] of TEXTS) {
      if (body[field] !== undefined) patch[field] = String(body[field] ?? "").trim().slice(0, max) || null;
    }
    if (body.profit_tax_rate !== undefined) {
      const rate = Number(body.profit_tax_rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        res.status(400).json({ message: "ອັດຕາອາກອນກຳໄລຕ້ອງຢູ່ລະຫວ່າງ 0–100%" });
        return;
      }
      patch.profit_tax_rate = Math.round(rate * 100) / 100;
    }
    if (body.invoice_account_id !== undefined) patch.invoice_account_id = Number(body.invoice_account_id) || null;
    if (body.invoice_copies !== undefined) patch.invoice_copies = Number(body.invoice_copies) === 1 ? 1 : 2;
    if (body.policies !== undefined) patch.policies = String(body.policies ?? "").trim().slice(0, MAX_POLICIES) || null;
    const row = await loadAccountSetting();
    const inUse = patch.use_branches === 0 && Number(row.use_branches) === 1 ? await branchesInUse() : null;
    if (inUse) {
      res.status(400).json({ message: inUse });
      return;
    }
    const scheduleChanged = SCHEDULE_FLAGS.some((f) => patch[f] !== undefined && Number(patch[f]) !== Number(row[f]));
    await row.update({ ...patch, updatedAt: new Date() });
    if (scheduleChanged) {
      // import ຕອນໃຊ້ — payrollController ໃຊ້ຕັ້ງຄ່ານີ້ຢູ່ແລ້ວ (ກັນ import ວົນ)
      const { syncDraftPayrolls } = await import("../hr/payrollController");
      await syncDraftPayrolls();
    }
    res.status(200).json({ message: "Successfully saved account settings", data: row });
  } catch (error) {
    sendError(res, error, "Error saving account settings");
  }
};
