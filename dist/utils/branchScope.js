"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.branchScoped = exports.BranchScopeError = exports.viaLeave = exports.branchPeopleSql = exports.ofBranches = exports.employeesSql = exports.inBranches = exports.readBranchScope = exports.HEAD_OFFICE = void 0;
const sequelize_1 = require("sequelize");
const tenant_1 = require("./tenant");
/**
 * ຂອບເຂດສາຂາຂອງບັນຊີຜູ້ໃຊ້ (tbl_users.branch_scope) — admin ຫຼັກ = NULL (ທຸກສາຂາ), ຫົວໜ້າສາຂາ = JSON array ຂອງ
 * tbl_branch._uuid (0 = ສຳນັກງານໃຫຍ່: ພະນັກງານ branch_id NULL).
 *
 * ຄືກັບ companyScoped (utils/tenant): ຂອບເຂດຢູ່ໃນ context ຂອງ request (verifyToken → runInBranches) ແລ້ວ model ທີ່ເອີ້ນ
 * branchScoped() ຖືກກັ່ນເອງທຸກ query — controller ບໍ່ຕ້ອງກັ່ນສາຂາເອງ. ຂໍ້ມູນຂອງພະນັກງານ (ເຂົ້າວຽກ, ລາພັກ, OT …) ກັ່ນຕາມ
 * ສາຂາປັດຈຸບັນຂອງພະນັກງານ. ບ່ອນທີ່ຕ້ອງເຫັນທັງບໍລິສັດແທ້ໆ (ລະຫັດຖັດໄປ, ກວດຊ້ຳ, ຄິດເງິນເດືອນ) ຫໍ່ດ້ວຍ acrossBranches.
 */
exports.HEAD_OFFICE = 0;
/** ຄ່າໃນ DB → ລາຍການສາຂາ; NULL = null (ທຸກສາຂາ); ອ່ານບໍ່ໄດ້ = [] (ບໍ່ເຫັນໃຜ — ບໍ່ເປີດໃຫ້ທຸກສາຂາໂດຍບໍ່ຕັ້ງໃຈ) */
const readBranchScope = (value) => {
    if (value === null || value === undefined)
        return null;
    try {
        const list = typeof value === "string" ? JSON.parse(value) : value;
        return Array.isArray(list) ? [...new Set(list.map(Number))].filter((id) => Number.isInteger(id) && id >= 0) : [];
    }
    catch {
        return [];
    }
};
exports.readBranchScope = readBranchScope;
/** ສາຂານີ້ຢູ່ໃນຂອບເຂດບໍ (branch_id NULL = ສຳນັກງານໃຫຍ່); scope null = ທຸກສາຂາ */
const inBranches = (scope, branchId) => !scope || scope.includes(Number(branchId) || exports.HEAD_OFFICE);
exports.inBranches = inBranches;
/** ເງື່ອນໄຂຂອງ tbl_employee */
const employeeWhere = (scope) => {
    const branches = scope.filter((id) => id !== exports.HEAD_OFFICE);
    const any = [{ branch_id: { [sequelize_1.Op.in]: branches } }];
    if (scope.includes(exports.HEAD_OFFICE))
        any.push({ branch_id: null });
    return { [sequelize_1.Op.or]: any };
};
/** (SELECT …) ຂອງພະນັກງານໃນສາຂາເຫຼົ່ານີ້ — ທຸກຄ່າເປັນເລກທີ່ກວດແລ້ວ */
const employeesSql = (scope) => {
    const branches = scope.filter((id) => id !== exports.HEAD_OFFICE).map(Number);
    const any = [branches.length ? `branch_id IN (${branches.join(",")})` : "1=0", ...(scope.includes(exports.HEAD_OFFICE) ? ["branch_id IS NULL"] : [])];
    const company = (0, tenant_1.currentCompanyId)();
    return `(SELECT _uuid FROM tbl_employee WHERE (${any.join(" OR ")})${company ? ` AND company_id = ${Number(company)}` : ""})`;
};
exports.employeesSql = employeesSql;
/** ແຖວທີ່ employee_id ເປັນພະນັກງານຂອງສາຂາເຫຼົ່ານີ້ (scope null = ບໍ່ກັ່ນ) — ໃຊ້ໃນ where ທີ່ປະສົມກັບເງື່ອນໄຂອື່ນ */
const ofBranches = (scope) => (scope ? { employee_id: { [sequelize_1.Op.in]: (0, sequelize_1.literal)((0, exports.employeesSql)(scope)) } } : {});
exports.ofBranches = ofBranches;
const viaEmployee = (scope) => (0, exports.ofBranches)(scope);
/**
 * ແຖວທີ່ຖັນເຫຼົ່ານີ້ (ພະນັກງານ) ຫຼື ຜູ້ສ້າງ (creator = user_uuid) ເປັນຄົນຂອງສາຂາ — ວຽກ, ໃບສະເໜີລາຄາ: ບໍ່ມີ employee_id ດຽວ.
 * alias = ຊື່ຕາຕະລາງໃນ SQL ດິບ
 */
const branchPeopleSql = (scope, columns, creator, alias = "") => {
    const people = (0, exports.employeesSql)(scope);
    const at = alias ? `${alias}.` : "";
    return [
        ...columns.map((column) => `${at}${column} IN ${people}`),
        ...(creator ? [`${at}${creator} IN (SELECT user_uuid FROM tbl_users WHERE employee_id IN ${people})`] : []),
    ].join(" OR ");
};
exports.branchPeopleSql = branchPeopleSql;
/** ວຽກທີ່ກ່ຽວກັບຄົນຂອງສາຂາ: ຜູ້ຮັບຜິດຊອບ, ຜູ້ມອບໝາຍ, ຜູ້ຕິດຕາມ ຫຼື ຜູ້ສ້າງ */
const tasksSql = (scope) => {
    const company = (0, tenant_1.currentCompanyId)();
    return `(SELECT _uuid FROM (SELECT _uuid FROM tbl_task WHERE (${(0, exports.branchPeopleSql)(scope, ["assigned_by_employee_id", "follower_employee_id"], "createdbyid")}`
        + ` OR _uuid IN (SELECT task_id FROM tbl_task_assignee WHERE employee_id IN ${(0, exports.employeesSql)(scope)}))${company ? ` AND company_id = ${Number(company)}` : ""}) AS branch_task)`;
};
const viaTask = (scope) => ({ task_id: { [sequelize_1.Op.in]: (0, sequelize_1.literal)(tasksSql(scope)) } });
const taskWhere = (scope) => ({ _uuid: { [sequelize_1.Op.in]: (0, sequelize_1.literal)(tasksSql(scope)) } });
/** ແຖວຍ່ອຍຂອງຄຳຂໍລາພັກ (ໄຟລ໌ໃບລາ) */
const viaLeave = (scope) => ({
    leave_id: { [sequelize_1.Op.in]: (0, sequelize_1.literal)(`(SELECT _uuid FROM tbl_leave_request WHERE employee_id IN ${(0, exports.employeesSql)(scope)})`) },
});
exports.viaLeave = viaLeave;
class BranchScopeError extends Error {
    constructor() {
        super("ທ່ານຈັດການໄດ້ສະເພາະພະນັກງານຂອງສາຂາຕົນເອງ");
        this.name = "BranchScopeError";
    }
}
exports.BranchScopeError = BranchScopeError;
const and = (where, extra) => (where ? { [sequelize_1.Op.and]: [where, extra] } : extra);
/** ທຸກ employee_id ຕ້ອງຢູ່ໃນຂອບເຂດ (ກັນການສ້າງແຖວໃຫ້ພະນັກງານສາຂາອື່ນ) */
const assertEmployees = async (employee, scope, ids, transaction) => {
    const wanted = [...new Set(ids.map(Number))];
    const found = await (0, tenant_1.acrossBranches)(() => employee.count({ where: { [sequelize_1.Op.and]: [{ _uuid: { [sequelize_1.Op.in]: wanted } }, employeeWhere(scope)] }, transaction }));
    if (found !== wanted.length)
        throw new BranchScopeError();
};
const WHERE_OF = {
    employee: employeeWhere, employee_id: viaEmployee, leave_id: exports.viaLeave, task: taskWhere, task_id: viaTask,
};
/**
 * ໝາຍ model ວ່າເປັນຂໍ້ມູນຂອງສາຂາ. "employee" = tbl_employee ເອງ, "employee_id" = ແຖວຂອງພະນັກງານ, "leave_id" = ໄຟລ໌ໃບລາ,
 * "task" = tbl_task (ກ່ຽວກັບຄົນຂອງສາຂາ), "task_id" = ແຖວຍ່ອຍຂອງວຽກ — 2 ອັນນີ້ກັ່ນການເຫັນ; ໃຜແກ້ໄດ້ = taskBranch.ts.
 * include ບໍ່ຖືກກັ່ນ (ຊື່ຫົວໜ້າ / ຜູ້ອະນຸມັດສາຂາອື່ນ ຍັງສະແດງໄດ້) — ແຖວຫຼັກຖືກກັ່ນແລ້ວ
 */
const branchScoped = (model, kind = "employee_id") => {
    const whereOf = WHERE_OF[kind];
    const filter = (options) => {
        const scope = (0, tenant_1.currentBranches)();
        if (scope)
            options.where = and(options.where, whereOf(scope));
    };
    for (const hook of ["beforeFind", "beforeCount", "beforeBulkDestroy"])
        model.addHook(hook, "branch", filter);
    model.addHook("beforeBulkUpdate", "branch", (options) => {
        const scope = (0, tenant_1.currentBranches)();
        if (!scope)
            return;
        if (kind === "employee" && options.attributes && "branch_id" in options.attributes && !(0, exports.inBranches)(scope, options.attributes.branch_id))
            throw new BranchScopeError();
        filter(options);
    });
    const check = async (rows, transaction) => {
        const scope = (0, tenant_1.currentBranches)();
        if (!scope || !rows.length)
            return;
        if (kind === "employee") {
            if (rows.some((row) => !(0, exports.inBranches)(scope, row.get("branch_id"))))
                throw new BranchScopeError();
        }
        else if (kind === "employee_id") {
            await assertEmployees(model.sequelize.models.Employee, scope, rows.map((row) => row.get("employee_id")), transaction);
        }
    };
    model.addHook("beforeCreate", "branch", (row, options) => check([row], options?.transaction));
    model.addHook("beforeBulkCreate", "branch", (rows, options) => check(rows, options?.transaction));
    // ຍ້າຍພະນັກງານອອກຈາກສາຂາຕົນເອງ (ຫຼື ຍ້າຍແຖວໄປຫາພະນັກງານສາຂາອື່ນ) ບໍ່ໄດ້
    model.addHook("beforeUpdate", "branch", (row, options) => (row.changed(kind === "employee" ? "branch_id" : "employee_id") ? check([row], options?.transaction) : undefined));
    // sum / max / min ແລະ increment ບໍ່ຜ່ານ hook
    const aggregate = model.aggregate.bind(model);
    model.aggregate = (field, fn, options = {}) => {
        const scope = (0, tenant_1.currentBranches)();
        return aggregate(field, fn, scope ? { ...options, where: and(options.where, whereOf(scope)) } : options);
    };
    const increment = model.increment.bind(model);
    model.increment = (fields, options = {}) => {
        const scope = (0, tenant_1.currentBranches)();
        return increment(fields, scope ? { ...options, where: and(options.where, whereOf(scope)) } : options);
    };
    return model;
};
exports.branchScoped = branchScoped;
