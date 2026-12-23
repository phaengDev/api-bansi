"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.enterBranches = exports.branchesOf = exports.BRANCH_MENUS = void 0;
const branchScope_1 = require("../utils/branchScope");
const tenant_1 = require("../utils/tenant");
/**
 * ຫົວໜ້າສາຂາ (tbl_users.branch_scope ບໍ່ແມ່ນ NULL) ໃຊ້ໄດ້ສະເພາະ API ໃນລາຍການນີ້ — ນອກນັ້ນ = 403 (ບັນຊີ, ເງິນເດືອນ,
 * ຂໍ້ມູນບໍລິສັດ, ໂມດູນທີ່ຍັງບໍ່ແຍກສາຂາ). API ໃໝ່ທີ່ບໍ່ໄດ້ເພີ່ມໃສ່ນີ້ ຈຶ່ງປິດໄວ້ກ່ອນສະເໝີ.
 * ແຖວທີ່ເຫັນ / ແກ້ໄດ້ ຖືກກັ່ນຕາມສາຂາໃນຊັ້ນ model (utils/branchScope). ໜ້າຂອງຕົນເອງ (/…/me) ບໍ່ຜ່ານບ່ອນນີ້
 */
/** ເມນູ desktop ທີ່ຫົວໜ້າສາຂາເປີດໄດ້ (ຍັງຕ້ອງຕິກໃນ menu_access). /hr = ສະເພາະໜ້າຜູ້ໃຊ້ລະບົບ (ບັນຊີຂອງພະນັກງານຕົນເອງ — userScope) */
exports.BRANCH_MENUS = ["/hr", "/hr/employees", "/hr/attendance", "/calendar"];
const READ = [
    /^\/menu\/(?:main|all)$/,
    // ບັນຊີຂອງພະນັກງານໃນສາຂາ (ໝາຍເລກ base64)
    /^\/user\/[^/]+$/,
    // ຕັ້ງຄ່າ / ລາຍຊື່ກາງ ທີ່ໜ້າເວັບຕ້ອງໃຊ້ (ອ່ານຢ່າງດຽວ)
    /^\/company(?:\/plan)?$/,
    /^\/account-setting$/,
    /^\/address\/province$/,
    /^\/bank(?:\/fetch)?$/,
    /^\/(?:department|position|hr-option|branch)\/(?:fetch|option)$/,
    /^\/(?:skill|holiday|leave-type|shift)\/fetch$/,
    /^\/payroll\/cycle$/,
    /^\/hr\/pending$/,
    // ໂຄງຮ່າງ (ຟອມພະນັກງານເລືອກຫົວໜ້າສາຍງານ) — ທັງບໍລິສັດ ຄືທີ່ພະນັກງານທຸກຄົນເຫັນໃນ app: ຫົວໜ້າອາດຢູ່ສາຂາອື່ນ
    /^\/org\/chart$/,
    /^\/ai\/status$/,
    // ຂໍ້ມູນພະນັກງານຂອງສາຂາ
    /^\/employee\/(?:fetch|expiring|option|attendance-mode)$/,
    /^\/employee\/(?:summary|salary-history|document\/download|resume-line\/file)\/[^/]+$/,
    /^\/movement\/(?:fetch|file\/[^/]+)$/,
    /^\/leave\/(?:quota|file\/download)\/[^/]+$/,
    /^\/overtime\/offday$/,
];
const WRITE = [
    ["POST", /^\/menu-lock\/verify$/],
    ["POST", /^\/ai\/chat$/],
    // ບັນຊີຜູ້ໃຊ້: ສະເພາະຂອງພະນັກງານໃນສາຂາ ແລະ ສິດບໍ່ເກີນຕົນເອງ (controllers/userScope)
    ["POST", /^\/user\/(?:fetch|create)$/],
    ["PUT", /^\/user\/(?:password\/)?[^/]+$/],
    ["DELETE", /^\/user\/[^/]+$/],
    ["POST", /^\/employee\/(?:create|resume\/[^/]+|document\/[^/]+)$/],
    ["PUT", /^\/employee\/(?:skills|resume-line|attendance-mode|document|app-password)\/[^/]+$/],
    // PUT /employee/bulk (ແລະ ນຳເຂົ້າ Excel) = ສະເພາະ admin ຫຼັກ
    ["PUT", /^\/employee\/(?!bulk$)[^/]+$/],
    ["DELETE", /^\/employee\/(?:(?:resume-line|document)\/)?[^/]+$/],
    ["POST", /^\/attendance\/(?:daily|monthly|records|save)$/],
    ["DELETE", /^\/attendance\/[^/]+$/],
    ["POST", /^\/leave\/(?:fetch|balance|create)$/],
    ["PUT", /^\/leave\/(?:quota|approve|reject|revoke)\/[^/]+$/],
    ["POST", /^\/correction\/fetch$/],
    ["PUT", /^\/correction\/(?:approve|reject)\/[^/]+$/],
    ["POST", /^\/overtime\/(?:fetch|create|request\/fetch)$/],
    ["PUT", /^\/overtime\/(?:offday\/skip|request\/(?:approve|reject)\/[^/]+|[^/]+)$/],
    ["DELETE", /^\/overtime\/[^/]+$/],
    ["POST", /^\/swap\/fetch$/],
    ["PUT", /^\/swap\/(?:approve|reject)\/[^/]+$/],
    ["POST", /^\/shift\/roster(?:\/save)?$/],
];
const allowed = (method, path) => (method === "GET" || method === "HEAD" ? READ.some((route) => route.test(path)) : WRITE.some(([verb, route]) => verb === method && route.test(path)));
/** ຂອບເຂດສາຂາຂອງບັນຊີ — null = ທຸກສາຂາ (admin ຫຼັກ) */
const branchesOf = (account) => (0, branchScope_1.readBranchScope)(account?.branch_scope);
exports.branchesOf = branchesOf;
/** ເຮັດ request ຕໍ່ໃນຂອບເຂດສາຂາຂອງບັນຊີ (verifyToken) */
const enterBranches = (account, req, res, next) => {
    const branches = (0, exports.branchesOf)(account);
    if (!branches)
        return next();
    const path = req.path.length > 1 ? req.path.replace(/\/+$/, "") : req.path;
    if (!allowed(req.method, path)) {
        res.status(403).json({ code: "BRANCH_ONLY", message: "ບັນຊີຫົວໜ້າສາຂາ ໃຊ້ໄດ້ສະເພາະຂໍ້ມູນພະນັກງານຂອງສາຂາຕົນເອງ" });
        return;
    }
    return (0, tenant_1.runInBranches)(branches, () => next());
};
exports.enterBranches = enterBranches;
