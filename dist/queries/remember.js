"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.remember = exports.rowOf = void 0;
const tenant_1 = require("../utils/tenant");
const rowOf = (instance) => instance?.get({ plain: true }) ?? null;
exports.rowOf = rowOf;
const CHANGES = [
    "afterCreate", "afterUpdate", "afterDestroy", "afterUpsert", "afterBulkCreate", "afterBulkUpdate", "afterBulkDestroy",
];
/** ເກີນນີ້ = ລ້າງທັງໝົດ (ກັນ memory ໂຕ ເມື່ອມີຫຼາຍບໍລິສັດ / ຜູ້ໃຊ້) */
const MAX_KEPT = 5000;
const remember = (models, load, seconds = 30) => {
    const kept = new Map();
    const forget = () => kept.clear();
    for (const model of models) {
        for (const change of CHANGES) {
            model.addHook(change, (...args) => {
                forget();
                args[args.length - 1]?.transaction?.afterCommit(forget);
            });
        }
    }
    return (...args) => {
        const key = `${(0, tenant_1.currentCompanyId)() ?? 0}:${args.join(":")}`;
        const hit = kept.get(key);
        if (hit && hit.until > Date.now())
            return hit.value;
        if (kept.size >= MAX_KEPT)
            forget();
        // ຄ່າທີ່ຈຳໄວ້ໃຊ້ຮ່ວມກັນທັງບໍລິສັດ — ບໍ່ໃຫ້ຂອບເຂດສາຂາຂອງຜູ້ທີ່ອ່ານກ່ອນ ຕິດມານຳ
        const value = (0, tenant_1.acrossBranches)(() => load(...args));
        kept.set(key, { value, until: Date.now() + seconds * 1000 });
        // ອ່ານບໍ່ສຳເລັດ = ບໍ່ຈຳ (ເທື່ອຕໍ່ໄປອ່ານໃໝ່)
        value.catch(() => kept.get(key)?.value === value && kept.delete(key));
        return value;
    };
};
exports.remember = remember;
