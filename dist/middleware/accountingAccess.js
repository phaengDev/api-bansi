"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireSalaryOrAccounting = exports.requireBudgetPay = exports.requirePayAccess = exports.requireAccounting = exports.canHandlePay = exports.companyHasAccounting = exports.isAccounting = exports.ACCOUNTING_MENU_PATH = void 0;
const menuController_1 = require("../controllers/menuController");
const menuAccess_1 = require("./menuAccess");
const salaryAccess_1 = require("./salaryAccess");
/**
 * "ບັນຊີ" = ຜູ້ໃຊ້ທີ່ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ (ທາງເລືອກຂອງຜູ້ໃຊ້ 2026-12-01) — ເປັນຜູ້ຈ່າຍເງິນແທ້: ຢືນຢັນຈ່າຍເງິນເດືອນ
 * ແລະ ເງິນເບີກ, ຢືນຢັນຮັບເງິນຄືນຈາກພະນັກງານ, ຍົກເລີກການຈ່າຍ. HR ຄິດໄລ່ / ອະນຸມັດ ແລ້ວສົ່ງມາ — ບໍ່ແຕະເງິນ
 */
exports.ACCOUNTING_MENU_PATH = "/account/journal";
const isAccounting = (req) => (0, menuAccess_1.hasMenu)(req, exports.ACCOUNTING_MENU_PATH);
exports.isAccounting = isAccounting;
/**
 * ບໍລິສັດມີໂມດູນບັນຊີບໍ (ແພັກເກດ — utils/plans). ບໍ່ມີ (ຊື້ສະເພາະ HR) = ການຈ່າຍເງິນເດືອນ / ເງິນເບີກ ຈົບຢູ່ HR:
 * ບໍ່ເລືອກບັນຊີເງິນຄັງ, ບໍ່ລົງບັນຊີ, ບໍ່ບັນທຶກລາຍຈ່າຍ — ເຫຼືອແຕ່ປະຫວັດການຈ່າຍ (account_id = null)
 */
const companyHasAccounting = async () => !(await (0, menuController_1.menusBlockedForCompany)()).has(exports.ACCOUNTING_MENU_PATH);
exports.companyHasAccounting = companyHasAccounting;
/** ຜູ້ຈ່າຍ / ຮັບເງິນຂອງ HR: ບໍລິສັດມີໂມດູນບັນຊີ = ຝ່າຍບັນຊີ; ບໍ່ມີ = HR (ຜູ້ມີສິດເມນູເງິນເດືອນ) */
const canHandlePay = async (req) => ((await (0, exports.companyHasAccounting)()) ? (0, exports.isAccounting)(req) : (0, salaryAccess_1.canSeeSalary)(req));
exports.canHandlePay = canHandlePay;
const NOT_ACCOUNTING = "ສະເພາະຝ່າຍບັນຊີ (ຜູ້ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ) — HR ສົ່ງໃຫ້ບັນຊີເປັນຜູ້ຈ່າຍ";
const NO_SALARY = "ທ່ານບໍ່ມີສິດເບິ່ງຂໍ້ມູນເງິນເດືອນ";
const guard = (allowed, message) => async (req, res, next) => {
    try {
        if (await allowed(req))
            return next();
        res.status(403).json({ message: await message() });
    }
    catch (error) {
        console.error("accountingAccess", error);
        res.status(500).json({ message: "Error checking access" });
    }
};
/** ສະເພາະຝ່າຍບັນຊີ */
exports.requireAccounting = guard(exports.isAccounting, () => NOT_ACCOUNTING);
/** ຈ່າຍ / ຍົກເລີກການຈ່າຍ ເງິນເດືອນ ແລະ ເງິນເບີກ (canHandlePay) */
exports.requirePayAccess = guard(exports.canHandlePay, async () => ((await (0, exports.companyHasAccounting)()) ? NOT_ACCOUNTING : NO_SALARY));
/** ຈ່າຍ / ຢືນຢັນ ເງິນຂອງໃບສະເໜີງົບ: ຝ່າຍບັນຊີ; ບໍລິສັດບໍ່ມີໂມດູນບັນຊີ = HR (ເມນູສະເໜີງົບ) */
exports.requireBudgetPay = guard(async (req) => ((await (0, exports.companyHasAccounting)()) ? (0, exports.isAccounting)(req) : (0, menuAccess_1.hasMenu)(req, "/hr/budget-requests")), async () => ((await (0, exports.companyHasAccounting)()) ? NOT_ACCOUNTING : "ທ່ານບໍ່ມີສິດເມນູ ສະເໜີງົບ"));
/** HR (ເມນູເງິນເດືອນ) ຫຼື ບັນຊີ — ຂໍ້ມູນທີ່ທັງສອງຝ່າຍໃຊ້ (ເຊັ່ນ ລາຍການຍ່ອຍລາຍຈ່າຍເງິນເດືອນຄັ້ງກ່ອນ ໃນຟອມຈ່າຍ) */
exports.requireSalaryOrAccounting = guard(async (req) => (await (0, salaryAccess_1.canSeeSalary)(req)) || (await (0, exports.isAccounting)(req)), () => NO_SALARY);
