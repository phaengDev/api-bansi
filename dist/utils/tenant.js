"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ownCompanyWhere = exports.companySql = exports.companyScoped = exports.companyScopedModels = exports.isCompanyScoped = exports.requireCompanyId = exports.acrossBranches = exports.runInBranches = exports.currentBranches = exports.runAsSystem = exports.runAsCompany = exports.currentCompanyId = void 0;
const node_async_hooks_1 = require("node:async_hooks");
const sequelize_1 = require("sequelize");
const store = new node_async_hooks_1.AsyncLocalStorage();
/** ບໍລິສັດຂອງ request / ວຽກທີ່ກຳລັງເຮັດ — null = ລະບົບ (ບໍ່ກັ່ນ) */
const currentCompanyId = () => store.getStore()?.companyId ?? null;
exports.currentCompanyId = currentCompanyId;
/** ເຮັດ fn ໃນນາມບໍລິສັດນີ້ (ທຸກ query ທີ່ເກີດຈາກ fn ລວມທັງ async ຖືກກັ່ນ) */
const runAsCompany = (companyId, fn) => store.run({ companyId }, fn);
exports.runAsCompany = runAsCompany;
/** ເຮັດ fn ແບບລະບົບ (ບໍ່ກັ່ນບໍລິສັດ) — ໃຊ້ສະເພາະວຽກທີ່ຕ້ອງເຫັນທຸກບໍລິສັດແທ້ໆ */
const runAsSystem = (fn) => store.run({ companyId: null }, fn);
exports.runAsSystem = runAsSystem;
/** ຂອບເຂດສາຂາຂອງ request ນີ້ — null = ທຸກສາຂາ */
const currentBranches = () => store.getStore()?.branches ?? null;
exports.currentBranches = currentBranches;
/** ເຮັດ fn ໂດຍເຫັນສະເພາະພະນັກງານຂອງສາຂາເຫຼົ່ານີ້ (null = ທຸກສາຂາ) — ບໍລິສັດຄືເກົ່າ */
const runInBranches = (branches, fn) => store.run({ companyId: (0, exports.currentCompanyId)(), branches }, fn);
exports.runInBranches = runInBranches;
/** ເຮັດ fn ໂດຍເຫັນທຸກສາຂາຂອງບໍລິສັດ — ວຽກທີ່ຕ້ອງຮູ້ທັງບໍລິສັດ (ລະຫັດຖັດໄປ, ກວດຊ້ຳ, ຈຳນວນຕາມແພັກເກດ, ຄິດເງິນເດືອນ) */
const acrossBranches = (fn) => (0, exports.runInBranches)(null, fn);
exports.acrossBranches = acrossBranches;
/** ບໍລິສັດປັດຈຸບັນ ຫຼື error (ໃຊ້ໃນບ່ອນທີ່ຕ້ອງມີບໍລິສັດແນ່ນອນ ເຊັ່ນ SQL ດິບ) */
const requireCompanyId = () => {
    const id = (0, exports.currentCompanyId)();
    if (!id)
        throw new Error("No company in context");
    return id;
};
exports.requireCompanyId = requireCompanyId;
const scopedModels = new Set();
const isCompanyScoped = (model) => scopedModels.has(model);
exports.isCompanyScoped = isCompanyScoped;
const companyScopedModels = () => [...scopedModels];
exports.companyScopedModels = companyScopedModels;
const andCompany = (where, companyId) => where && (typeof where !== "object" || Object.keys(where).length || Object.getOwnPropertySymbols(where).length)
    ? { [sequelize_1.Op.and]: [where, { company_id: companyId }] }
    : { company_id: companyId };
/** include ທີ່ເປັນຕາຕະລາງຂອງບໍລິສັດ → ກັ່ນໃນ ON ເຊັ່ນກັນ (LEFT JOIN ຍັງເປັນ LEFT JOIN) */
const scopeIncludes = (includes, companyId) => {
    for (const include of includes ?? []) {
        if (include?.model && scopedModels.has(include.model)) {
            const hadWhere = include.where !== undefined;
            include.where = andCompany(include.where, companyId);
            if (include.required === undefined)
                include.required = hadWhere;
        }
        scopeIncludes(include?.include, companyId);
    }
};
/**
 * ໝາຍ model ເປັນຂໍ້ມູນຂອງບໍລິສັດ: ເພີ່ມຖັນ company_id (ທ້າຍຕາຕະລາງ — autoSync ເພີ່ມຖັນໃໝ່ຕໍ່ທ້າຍ ບໍ່ຍ້າຍຖັນເດີມ)
 * ແລະ hook ກັ່ນທຸກ query. ເອີ້ນກ່ອນ autoSync(Model) ໃນໄຟລ໌ model
 */
const companyScoped = (model) => {
    if (scopedModels.has(model))
        return model;
    scopedModels.add(model);
    const raw = model.rawAttributes;
    if (!raw.company_id) {
        raw.company_id = { type: sequelize_1.DataTypes.INTEGER, allowNull: true, comment: "ບໍລິສັດ (tbl_company._uuid)" };
        model.refreshAttributes();
    }
    model.addHook("beforeFind", "company", (options) => {
        const id = (0, exports.currentCompanyId)();
        if (id)
            options.where = andCompany(options.where, id);
    });
    model.addHook("beforeFindAfterExpandIncludeAll", "company", (options) => {
        const id = (0, exports.currentCompanyId)();
        if (id)
            scopeIncludes(options.include, id);
    });
    model.addHook("beforeCount", "company", (options) => {
        const id = (0, exports.currentCompanyId)();
        if (id)
            options.where = andCompany(options.where, id);
    });
    model.addHook("beforeCreate", "company", (instance) => {
        const id = (0, exports.currentCompanyId)();
        if (id)
            instance.set("company_id", id);
    });
    model.addHook("beforeBulkCreate", "company", (instances) => {
        const id = (0, exports.currentCompanyId)();
        if (id)
            instances.forEach((instance) => instance.set("company_id", id));
    });
    model.addHook("beforeUpdate", "company", (instance) => {
        // ຍ້າຍແຖວໄປບໍລິສັດອື່ນບໍ່ໄດ້
        if ((0, exports.currentCompanyId)() && instance.changed("company_id"))
            instance.set("company_id", instance.previous("company_id"));
    });
    model.addHook("beforeBulkUpdate", "company", (options) => {
        const id = (0, exports.currentCompanyId)();
        if (!id)
            return;
        options.where = andCompany(options.where, id);
        if (options.attributes)
            delete options.attributes.company_id;
    });
    model.addHook("beforeBulkDestroy", "company", (options) => {
        const id = (0, exports.currentCompanyId)();
        if (id)
            options.where = andCompany(options.where, id);
    });
    model.addHook("beforeUpsert", "company", (values) => {
        const id = (0, exports.currentCompanyId)();
        if (id)
            values.company_id = id;
    });
    // sum / max / min ແລະ increment / decrement ບໍ່ຜ່ານ hook → ຫໍ່ໃຫ້ກັ່ນ
    const aggregate = model.aggregate.bind(model);
    model.aggregate = (field, fn, options = {}) => {
        const id = (0, exports.currentCompanyId)();
        return aggregate(field, fn, id ? { ...options, where: andCompany(options.where, id) } : options);
    };
    const increment = model.increment.bind(model);
    model.increment = (fields, options = {}) => {
        const id = (0, exports.currentCompanyId)();
        return increment(fields, id ? { ...options, where: andCompany(options.where, id) } : options);
    };
    return model;
};
exports.companyScoped = companyScoped;
/**
 * ເງື່ອນໄຂ company_id ສຳລັບ SQL ດິບ: `${companySql("e")}` → "e.company_id = 7" (ບໍ່ມີບໍລິສັດ = "1=1").
 * ຕົວເລກມາຈາກ token ທີ່ກວດແລ້ວ (ບໍ່ແມ່ນ input ຂອງຜູ້ໃຊ້) ຈຶ່ງໃສ່ກົງໄດ້
 */
const companySql = (alias) => {
    const id = (0, exports.currentCompanyId)();
    if (!id)
        return "1=1";
    return `${alias ? `${alias}.` : ""}\`company_id\` = ${Number(id)}`;
};
exports.companySql = companySql;
/** ເງື່ອນໄຂຂອງແຖວ tbl_company ຂອງບໍລິສັດປັດຈຸບັນ — ບໍ່ມີ context (script / ລະບົບ) = ບໍ່ກັ່ນ (ໃຊ້ຄູ່ກັບ order _uuid ASC = ບໍລິສັດທຳອິດ) */
const ownCompanyWhere = () => {
    const id = (0, exports.currentCompanyId)();
    return id ? { _uuid: id } : {};
};
exports.ownCompanyWhere = ownCompanyWhere;
