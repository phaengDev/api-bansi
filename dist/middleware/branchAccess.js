"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inChosenBranch = exports.enterBranches = exports.managesUsers = exports.branchesOf = exports.BRANCH_MENUS = void 0;
const branchScope_1 = require("../utils/branchScope");
const tenant_1 = require("../utils/tenant");
const typeUserModel_1 = require("../models/typeUserModel");
const menuAccess_1 = require("./menuAccess");
/** ທຸກບັນຊີຂອງສາຂາ: ເມນູ, ຕັ້ງຄ່າ ແລະ ລາຍຊື່ກາງທີ່ໜ້າເວັບຕ້ອງໃຊ້ (ອ່ານຢ່າງດຽວ), ລາຍຊື່ພະນັກງານຂອງສາຂາ */
const SHARED = [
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
const BY_MENU = {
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
exports.BRANCH_MENUS = Object.keys(BY_MENU);
const matches = (rules, method, path) => rules.some(([verb, route]) => verb === method && route.test(path));
/** ຂອບເຂດສາຂາຂອງບັນຊີ — null = ທຸກສາຂາ (admin ຫຼັກ) */
const branchesOf = (account) => (0, branchScope_1.readBranchScope)(account?.branch_scope);
exports.branchesOf = branchesOf;
/** ຈັດການບັນຊີຜູ້ໃຊ້ໄດ້ບໍ: ຜູ້ດູແລລະບົບ (ທຸກບັນຊີ) ຫຼື ຫົວໜ້າສາຂາ (ພະນັກງານຂອງສາຂາຕົນ — controllers/userScope). ຜູ້ໃຊ້ທົ່ວໄປ = ບໍ່ໄດ້ ເຖິງຕິກທຸກເມນູ */
const managesUsers = (account) => Number(account?.type_user) === ((0, exports.branchesOf)(account) ? typeUserModel_1.USER_TYPE.head : typeUserModel_1.USER_TYPE.admin);
exports.managesUsers = managesUsers;
/** ເຮັດ request ຕໍ່ໃນຂອບເຂດສາຂາຂອງບັນຊີ (verifyToken) */
const enterBranches = async (account, req, res, next) => {
    const branches = (0, exports.branchesOf)(account);
    if (!branches)
        return next();
    const path = req.path.length > 1 ? req.path.replace(/\/+$/, "") : req.path;
    const method = req.method === "HEAD" ? "GET" : req.method;
    try {
        let open = matches(SHARED, method, path);
        for (const menu of exports.BRANCH_MENUS) {
            if (open)
                break;
            open = matches(BY_MENU[menu], method, path) && (await (0, menuAccess_1.hasMenu)(req, menu));
        }
        if (!open) {
            res.status(403).json({ code: "BRANCH_ONLY", message: "ບັນຊີນີ້ໃຊ້ໄດ້ສະເພາະເມນູທີ່ໄດ້ຮັບ ແລະ ຂໍ້ມູນຂອງສາຂາຕົນເອງ" });
            return;
        }
    }
    catch (error) {
        console.error("enterBranches", error);
        res.status(500).json({ message: "Error checking branch access" });
        return;
    }
    return (0, tenant_1.runInBranches)(branches, () => next());
};
exports.enterBranches = enterBranches;
/**
 * ຕົວກັ່ນສາຂາຂອງລາຍການ HR: branch_id (body ຫຼື query; 0 = ສຳນັກງານໃຫຍ່, ວ່າງ = ທຸກແຫ່ງ) → ແຖວ, ຈຳນວນ ແລະ ຍອດລວມ
 * ຄືທີ່ບັນຊີຂອງສາຂານັ້ນເຫັນ. ແຄບລົງຢ່າງດຽວ: ບັນຊີຂອງສາຂາເລືອກສາຂາອື່ນ = ບໍ່ມີແຖວ
 */
const inChosenBranch = (req, _res, next) => {
    const raw = req.body?.branch_id ?? req.query?.branch_id;
    const id = Number(raw);
    if (raw === undefined || raw === null || raw === "" || !Number.isInteger(id) || id < 0)
        return next();
    const scope = (0, tenant_1.currentBranches)();
    return (0, tenant_1.runInBranches)(scope ? scope.filter((branch) => branch === id) : [id], () => next());
};
exports.inChosenBranch = inChosenBranch;
