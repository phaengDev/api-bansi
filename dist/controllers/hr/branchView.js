"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.branchNamer = exports.loadWhoSees = exports.chartPeople = exports.peopleFor = exports.lineOf = exports.everyoneIds = void 0;
const branch_1 = __importDefault(require("../../models/branch"));
const employee_1 = __importDefault(require("../../models/employee"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const branchAccess_1 = require("../../middleware/branchAccess");
const branchScope_1 = require("../../utils/branchScope");
const tenant_1 = require("../../utils/tenant");
const remember_1 = require("../../queries/remember");
const session_1 = require("../../queries/session");
const workSchedule_1 = require("./workSchedule");
const loadPeople = (0, remember_1.remember)([employee_1.default], async () => {
    const rows = (await employee_1.default.findAll({ attributes: ["_uuid", "branch_id", "reports_to_id"], raw: true }));
    return new Map(rows.map((row) => [Number(row._uuid), row]));
});
/** ຫົວໜ້າສາຍງານທຸກຂັ້ນຂອງຄົນນີ້ (ໃກ້ສຸດກ່ອນ) */
const bossesOf = (staff, id) => {
    const chain = [];
    for (let at = Number(staff.get(id)?.reports_to_id) || 0; at && at !== id && !chain.includes(at); at = Number(staff.get(at)?.reports_to_id) || 0)
        chain.push(at);
    return chain;
};
/** ທຸກຄົນຂອງບໍລິສັດ (ທຸກສາຂາ, ລວມຄົນທີ່ລາອອກ) */
const everyoneIds = async () => [...(await loadPeople()).keys()];
exports.everyoneIds = everyoneIds;
/** ສາຍງານຂອງຄົນນີ້ໃນໂຄງຮ່າງ: above = ຫົວໜ້າທຸກຂັ້ນ (ໃກ້ສຸດກ່ອນ), below = ຄົນໃຕ້ຕົນທຸກຂັ້ນ */
const lineOf = async (employeeId) => {
    const staff = await loadPeople();
    return { above: bossesOf(staff, employeeId), below: [...staff.keys()].filter((id) => id !== employeeId && bossesOf(staff, id).includes(employeeId)) };
};
exports.lineOf = lineOf;
const branchPeople = (staff, branches) => new Set([...staff.values()].filter((p) => (0, branchScope_1.inBranches)(branches, p.branch_id)).map((p) => Number(p._uuid)));
const withBosses = (staff, people) => new Set([...people, ...[...people].flatMap((id) => bossesOf(staff, id))]);
/** ສາຂາທີ່ພະນັກງານຄົນນີ້ເຫັນ — null = ທຸກສາຂາ */
const scopeOf = async (employeeId, branchId) => {
    const account = await (0, session_1.accountOfEmployee)(employeeId);
    return account ? (0, branchAccess_1.branchesOf)(account) : [Number(branchId) || branchScope_1.HEAD_OFFICE];
};
/** ຄົນຂອງຂ້ອຍ: pick = ເລືອກ / ເຊີນໄດ້, see = ເຫັນໃນລາຍຊື່ ແລະ ໂຄງຮ່າງ */
const peopleFor = async (employeeId) => {
    if (!(await (0, workSchedule_1.hrFeatures)()).useBranches)
        return { pick: null, see: null };
    const staff = await loadPeople();
    const branches = await scopeOf(employeeId, staff.get(employeeId)?.branch_id);
    if (!branches)
        return { pick: null, see: null };
    const pick = branchPeople(staff, branches).add(employeeId);
    for (const id of staff.keys())
        if (bossesOf(staff, id).includes(employeeId))
            pick.add(id);
    return { pick, see: withBosses(staff, pick) };
};
exports.peopleFor = peopleFor;
/** ຄົນໃນໂຄງຮ່າງຂອງບັນຊີທີ່ຈຳກັດສາຂາ: ຄົນຂອງສາຂາ + ຫົວໜ້າສາຍງານຂອງເຂົາ (ອາດຢູ່ສາຂາອື່ນ) */
const chartPeople = async (branches) => {
    if (!branches)
        return null;
    const staff = await loadPeople();
    return withBosses(staff, branchPeople(staff, branches));
};
exports.chartPeople = chartPeople;
/** ແຈ້ງເຕືອນຫຼາຍຄົນພ້ອມກັນ: (ຜູ້ຮັບ, ກ່ຽວກັບໃຜ) → ຜູ້ຮັບເຫັນຄົນນັ້ນບໍ (ກົດດຽວກັບ peopleFor.see) */
const loadWhoSees = async () => {
    if (!(await (0, workSchedule_1.hrFeatures)()).useBranches)
        return () => true;
    const [staff, accounts] = await Promise.all([
        loadPeople(),
        userModel_1.default.findAll({ where: { status: 1 }, attributes: ["employee_id", "branch_scope"], raw: true }),
    ]);
    const scopes = new Map(accounts.filter((a) => a.employee_id).map((a) => [Number(a.employee_id), (0, branchScope_1.readBranchScope)(a.branch_scope)]));
    const seen = new Map();
    const seenIn = (branches) => {
        const key = branches.join(",");
        if (!seen.has(key))
            seen.set(key, withBosses(staff, branchPeople(staff, branches)));
        return seen.get(key);
    };
    return (viewer, person) => {
        const branches = scopes.has(viewer) ? scopes.get(viewer) : [Number(staff.get(viewer)?.branch_id) || branchScope_1.HEAD_OFFICE];
        return !branches || viewer === person || seenIn(branches).has(person) || bossesOf(staff, person).includes(viewer) || bossesOf(staff, viewer).includes(person);
    };
};
exports.loadWhoSees = loadWhoSees;
/** ຊື່ສາຂາຂອງຄົນ (app ແລະ ຕົວເລືອກຄົນໃນເວັບ): branch_id → { _uuid, name } (ວ່າງ = ສຳນັກງານໃຫຍ່); ບໍ່ໄດ້ເປີດໃຊ້ສາຂາ ຫຼື ບັນຊີເຫັນແຫ່ງດຽວ = null ສະເໝີ */
const branchNamer = async () => {
    if ((0, tenant_1.currentBranches)()?.length === 1 || !(await (0, workSchedule_1.hrFeatures)()).useBranches)
        return () => null;
    const rows = await branch_1.default.findAll({ attributes: ["_uuid", "name"], raw: true });
    const names = new Map(rows.map((row) => [Number(row._uuid), row.name]));
    return (branchId) => {
        const id = Number(branchId) || branchScope_1.HEAD_OFFICE;
        const name = id === branchScope_1.HEAD_OFFICE ? "ສຳນັກງານໃຫຍ່" : names.get(id);
        return name ? { _uuid: id, name } : null;
    };
};
exports.branchNamer = branchNamer;
