"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateAccountSetting = exports.getAccountSetting = exports.featureOn = exports.isSimpleMode = exports.FULL_MODE = exports.SIMPLE_MODE = exports.accountSetting = exports.loadAccountSetting = void 0;
const sequelize_1 = require("sequelize");
const accountSetting_1 = __importDefault(require("../../models/accountSetting"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const settings_1 = require("../../queries/settings");
const bansiHelpers_1 = require("./bansiHelpers");
/**
 * ຕັ້ງຄ່າບັນຊີຂອງບໍລິສັດ (tbl_account_setting, ແຖວດຽວ) — ຮູບແບບການໃຊ້ງານ (ທຳມະດາ / ຄົບຕາມມາດຕະຖານ), ຮູບແບບຕົວເລກ, ເລກອາກອນ, ຜູ້ເຊັນງົບ, ຟັງຊັນທີ່ໃຊ້,
 * ອັດຕາອາກອນກຳໄລ ແລະ ນະໂຍບາຍບັນຊີ. ວັນທີປິດງວດ (lock_date) ປ່ຽນຜ່ານ /period-close ເທົ່ານັ້ນ
 */
const FLAGS = [
    "use_vat", "use_fixed_assets", "use_withholding", "use_fx_revaluation", "use_bank_reconciliation", "use_credit", "credit_waiver_approval",
    // HR: ສາຂາ / ກະເຮັດວຽກ — ປ່ຽນ = ມື້ເຮັດວຽກຂອງໃບເງິນເດືອນຮ່າງປ່ຽນ
    "use_branches", "use_shifts",
];
/** ຟັງຊັນທີ່ປ່ຽນມື້ / ເວລາເຮັດວຽກ — ເປີດ/ປິດ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ */
const SCHEDULE_FLAGS = ["use_branches", "use_shifts"];
const TEXTS = [
    ["tax_id", 50],
    ["invoice_license", 100],
    ["chief_accountant", 150],
    ["director", 150],
];
const MAX_POLICIES = 20000;
/** ແຖວຕັ້ງຄ່າຂອງບໍລິສັດ ສຳລັບແກ້ໄຂ (ອ່ານສົດ) — ຍັງບໍ່ມີ = ສ້າງດ້ວຍຄ່າຕັ້ງຕົ້ນ */
const loadAccountSetting = async (t) => {
    const row = await accountSetting_1.default.findOne({ order: [["_uuid", "ASC"]], transaction: t });
    return row ?? accountSetting_1.default.create({}, { transaction: t });
};
exports.loadAccountSetting = loadAccountSetting;
/** ຕັ້ງຄ່າບັນຊີ ສຳລັບອ່ານ — ໃນ transaction ອ່ານສົດ, ນອກນັ້ນ queries/settings */
const accountSetting = async (t) => (t ? null : await (0, settings_1.accountSettingRow)()) ?? (0, exports.loadAccountSetting)(t);
exports.accountSetting = accountSetting;
/** ຮູບແບບການໃຊ້ງານ */
exports.SIMPLE_MODE = 1;
exports.FULL_MODE = 2;
/** ບໍລິສັດໃຊ້ແບບທຳມະດາ (ບໍ່ມີອາກອນ) ບໍ — ເງິນເດືອນບໍ່ຫັກອາກອນລາຍໄດ້ ເມື່ອເປັນແບບນີ້ */
const isSimpleMode = async (t) => Number((await (0, exports.accountSetting)(t)).accounting_mode) === exports.SIMPLE_MODE;
exports.isSimpleMode = isSimpleMode;
/** ຟັງຊັນທີ່ກ່ຽວກັບອາກອນ/ມາດຕະຖານ — ແບບທຳມະດາປິດສະເໝີ ບໍ່ວ່າຈະຕັ້ງໄວ້ແນວໃດ */
const COMPLIANCE_FLAGS = new Set(["use_vat", "use_withholding", "use_fx_revaluation"]);
/** ຟັງຊັນເປີດໃຊ້ຢູ່ບໍ (ໃຊ້ໃນ controller ອື່ນ) */
const featureOn = async (feature, t) => {
    const row = await (0, exports.accountSetting)(t);
    if (COMPLIANCE_FLAGS.has(feature) && Number(row.accounting_mode) === exports.SIMPLE_MODE)
        return false;
    return Number(row[feature]) === 1;
};
exports.featureOn = featureOn;
/** ປິດສາຂາບໍ່ໄດ້ ຖ້າຍັງມີບັນຊີທີ່ຈຳກັດສາຂາ (ປິດແລ້ວ ໜ້າເວັບບໍ່ສະແດງສາຂາ ຈຶ່ງແກ້ບັນຊີນັ້ນບໍ່ໄດ້ອີກ) — ຄືນຂໍ້ຄວາມ ຫຼື null */
const branchesInUse = async () => {
    const users = await userModel_1.default.findAll({ where: { branch_scope: { [sequelize_1.Op.ne]: null } }, attributes: ["user_name"], raw: true });
    if (!users.length)
        return null;
    const names = users.slice(0, 5).map((user) => user.user_name).join(", ");
    return `ຍັງມີ ${users.length} ບັນຊີທີ່ເຫັນສະເພາະສາຂາ (${names}${users.length > 5 ? " …" : ""}) — ໄປໜ້າຜູ້ໃຊ້ລະບົບ ປ່ຽນປະເພດ ຫຼື ສາຂາ ໃຫ້ເຫັນທຸກສາຂາກ່ອນ ຈຶ່ງປິດສາຂາໄດ້`;
};
/** GET /account-setting */
const getAccountSetting = async (_req, res) => {
    try {
        res.status(200).json({ data: await (0, exports.accountSetting)() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting account settings");
    }
};
exports.getAccountSetting = getAccountSetting;
/** PUT /account-setting — ສົ່ງສະເພາະຊ່ອງທີ່ປ່ຽນກໍ່ໄດ້ */
const updateAccountSetting = async (req, res) => {
    try {
        const body = req.body || {};
        const patch = {};
        if (body.accounting_mode !== undefined)
            patch.accounting_mode = Number(body.accounting_mode) === exports.SIMPLE_MODE ? exports.SIMPLE_MODE : exports.FULL_MODE;
        if (body.number_format !== undefined)
            patch.number_format = Number(body.number_format) === 2 ? 2 : 1;
        for (const field of FLAGS) {
            if (body[field] !== undefined)
                patch[field] = Number(body[field]) === 1 || body[field] === true ? 1 : 0;
        }
        for (const [field, max] of TEXTS) {
            if (body[field] !== undefined)
                patch[field] = String(body[field] ?? "").trim().slice(0, max) || null;
        }
        if (body.profit_tax_rate !== undefined) {
            const rate = Number(body.profit_tax_rate);
            if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
                res.status(400).json({ message: "ອັດຕາອາກອນກຳໄລຕ້ອງຢູ່ລະຫວ່າງ 0–100%" });
                return;
            }
            patch.profit_tax_rate = Math.round(rate * 100) / 100;
        }
        if (body.invoice_account_id !== undefined)
            patch.invoice_account_id = Number(body.invoice_account_id) || null;
        if (body.invoice_copies !== undefined)
            patch.invoice_copies = Number(body.invoice_copies) === 1 ? 1 : 2;
        if (body.policies !== undefined)
            patch.policies = String(body.policies ?? "").trim().slice(0, MAX_POLICIES) || null;
        const row = await (0, exports.loadAccountSetting)();
        const inUse = patch.use_branches === 0 && Number(row.use_branches) === 1 ? await branchesInUse() : null;
        if (inUse) {
            res.status(400).json({ message: inUse });
            return;
        }
        const scheduleChanged = SCHEDULE_FLAGS.some((f) => patch[f] !== undefined && Number(patch[f]) !== Number(row[f]));
        await row.update({ ...patch, updatedAt: new Date() });
        if (scheduleChanged) {
            // import ຕອນໃຊ້ — payrollController ໃຊ້ຕັ້ງຄ່ານີ້ຢູ່ແລ້ວ (ກັນ import ວົນ)
            const { syncDraftPayrolls } = await Promise.resolve().then(() => __importStar(require("../hr/payrollController")));
            await syncDraftPayrolls();
        }
        res.status(200).json({ message: "Successfully saved account settings", data: row });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving account settings");
    }
};
exports.updateAccountSetting = updateAccountSetting;
