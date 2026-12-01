"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireSalaryOrAccounting = exports.requireAccounting = exports.isAccounting = exports.ACCOUNTING_MENU_PATH = void 0;
const menuAccess_1 = require("./menuAccess");
const salaryAccess_1 = require("./salaryAccess");
/**
 * "ບັນຊີ" = ຜູ້ໃຊ້ທີ່ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ (ທາງເລືອກຂອງຜູ້ໃຊ້ 2026-12-01) — ເປັນຜູ້ຈ່າຍເງິນແທ້: ຢືນຢັນຈ່າຍເງິນເດືອນ
 * ແລະ ເງິນເບີກ, ຢືນຢັນຮັບເງິນຄືນຈາກພະນັກງານ, ຍົກເລີກການຈ່າຍ. HR ຄິດໄລ່ / ອະນຸມັດ ແລ້ວສົ່ງມາ — ບໍ່ແຕະເງິນ
 */
exports.ACCOUNTING_MENU_PATH = "/account/journal";
const isAccounting = (req) => (0, menuAccess_1.hasMenu)(req, exports.ACCOUNTING_MENU_PATH);
exports.isAccounting = isAccounting;
exports.requireAccounting = (0, menuAccess_1.requireMenu)(exports.ACCOUNTING_MENU_PATH, "ສະເພາະຝ່າຍບັນຊີ (ຜູ້ມີສິດເມນູ ບັນທຶກບັນຊີປະຈຳວັນ) — HR ສົ່ງໃຫ້ບັນຊີເປັນຜູ້ຈ່າຍ");
/** HR (ເມນູເງິນເດືອນ) ຫຼື ບັນຊີ — ຂໍ້ມູນທີ່ທັງສອງຝ່າຍໃຊ້ (ເຊັ່ນ ລາຍການຍ່ອຍລາຍຈ່າຍເງິນເດືອນຄັ້ງກ່ອນ ໃນຟອມຈ່າຍ) */
const requireSalaryOrAccounting = async (req, res, next) => {
    try {
        if ((await (0, salaryAccess_1.canSeeSalary)(req)) || (await (0, exports.isAccounting)(req)))
            return next();
        res.status(403).json({ message: "ທ່ານບໍ່ມີສິດເບິ່ງຂໍ້ມູນເງິນເດືອນ" });
    }
    catch (error) {
        console.error("requireSalaryOrAccounting", error);
        res.status(500).json({ message: "Error checking access" });
    }
};
exports.requireSalaryOrAccounting = requireSalaryOrAccounting;
