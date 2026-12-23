"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveDocTypes = exports.getDocTypes = void 0;
const database_1 = __importDefault(require("../../config/database"));
const crm_1 = require("../../models/crm");
const crmController_1 = require("./crmController");
const crmDocTypes_1 = require("./crmDocTypes");
/**
 * ປະເພດເອກະສານຂອງບໍລິສັດ (crmDocTypes.ts) — ຜູ້ມີເມນູ CRM ຕັ້ງເອງໄດ້:
 * - GET /crm/doc-type/fetch
 * - PUT /crm/doc-type/save { items: [{ _uuid?, name, icon? }], removed_ids? }   items ຕາມລຳດັບທີ່ຢາກໄດ້: ມີ _uuid = ແກ້, ບໍ່ມີ = ເພີ່ມ
 *   (ຊື່ຄືກັບອັນທີ່ເຄີຍລຶບ = ເອົາອັນເກົ່າກັບມາ — ໃບເກົ່າ ແລະ ໃບໃໝ່ຢູ່ປະເພດດຽວກັນ).
 *   ອັນທີ່ບໍ່ໄດ້ສົ່ງມາ (ຄົນອື່ນຫາກໍ່ເພີ່ມ) ຢູ່ຕໍ່. ລຶບປະເພດທີ່ມີໃບໃຊ້ຢູ່ໄດ້ — ໃບເກົ່າຍັງສະແດງຊື່ເດີມ ແຕ່ໃບໃໝ່ເລືອກບໍ່ໄດ້
 */
const MAX_TYPES = 30;
const DEFAULT_ICON = "fa-file-lines";
const getDocTypes = async (req, res) => {
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        res.status(200).json({ data: await (0, crmDocTypes_1.docTypes)(), can_manage: viewer.manage });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error getting CRM document types");
    }
};
exports.getDocTypes = getDocTypes;
const saveDocTypes = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        await (0, crmController_1.managerOf)(req);
        const existing = await (0, crmDocTypes_1.docTypes)(t);
        const removedIds = (0, crmController_1.idList)(req.body?.removed_ids);
        const kept = existing.filter((d) => !removedIds.includes(Number(d._uuid)));
        const items = (Array.isArray(req.body?.items) ? req.body.items : []).map((d) => {
            const name = (0, crmController_1.text)(d?.name, 100);
            if (!name)
                throw new crmController_1.CrmError("ກະລຸນາໃສ່ຊື່ປະເພດເອກະສານ");
            return { row: kept.find((k) => Number(k._uuid) === Number(d?._uuid)), isNew: !(Number(d?._uuid) > 0), name, icon: /^fa-[a-z0-9-]{1,40}$/.test(String(d?.icon)) ? String(d.icon) : DEFAULT_ICON };
        }).filter((d) => d.row || d.isNew);
        for (const row of kept)
            if (!items.some((d) => d.row === row))
                items.push({ row, name: row.name, icon: row.icon ?? DEFAULT_ICON });
        if (!items.length)
            throw new crmController_1.CrmError("ຕ້ອງມີຢ່າງໜ້ອຍ 1 ປະເພດ");
        if (items.length > MAX_TYPES)
            throw new crmController_1.CrmError(`ປະເພດເອກະສານມີໄດ້ບໍ່ເກີນ ${MAX_TYPES}`);
        const names = items.map((d) => d.name.toLowerCase());
        const twice = items.find((d, i) => names.indexOf(d.name.toLowerCase()) !== i);
        if (twice)
            throw new crmController_1.CrmError(`ມີປະເພດ "${twice.name}" ຊ້ຳກັນ`);
        const gone = [...existing.filter((d) => !kept.includes(d)), ...(await crm_1.CrmDocType.findAll({ where: { removed: 1 }, order: [["_uuid", "DESC"]], transaction: t }))];
        for (const d of items)
            d.row ?? (d.row = gone.find((g) => g.name.toLowerCase() === d.name.toLowerCase()));
        for (const [i, d] of items.entries()) {
            const fields = { name: d.name, icon: d.icon, sort_order: i + 1, removed: 0 };
            if (d.row)
                await d.row.update({ ...fields, updatedAt: new Date() }, { transaction: t });
            else
                await crm_1.CrmDocType.create(fields, { transaction: t });
        }
        for (const row of existing)
            if (!items.some((d) => d.row === row))
                await row.update({ removed: 1, updatedAt: new Date() }, { transaction: t });
        await t.commit();
        res.status(200).json({ data: await (0, crmDocTypes_1.docTypes)() });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error saving CRM document types");
    }
};
exports.saveDocTypes = saveDocTypes;
