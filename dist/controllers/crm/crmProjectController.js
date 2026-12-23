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
exports.deleteProject = exports.addStage = exports.updateProject = exports.createProject = exports.getProjects = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const crm_1 = __importStar(require("../../models/crm"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const crmController_1 = require("./crmController");
const crmProjects_1 = require("./crmProjects");
/**
 * ໂປຣເຈັກ CRM + ຂັ້ນຕອນຂອງແຕ່ລະໂປຣເຈັກ (crmProjects.ts) — ຜູ້ມີເມນູ CRM ສ້າງ / ແກ້ / ປິດ / ລຶບ ເອງໄດ້ (+ ສິດ ເພີ່ມ / ແກ້ / ລຶບ):
 * - GET    /crm/project/fetch?all=1          ໂປຣເຈັກ (all=1 ລວມທີ່ປິດ) + ຂັ້ນຕອນຕາມລຳດັບ + ຈຳນວນໃບ (ຜູ້ມີເມນູ)
 * - POST   /crm/project/create { name, note?, color?, stages?: [{ name, status, color? }] }   ບໍ່ສົ່ງ stages = 5 ຂັ້ນມາດຕະຖານ
 * - PUT    /crm/project/:id { name, note?, color?, status? (1 ໃຊ້ຢູ່ | 2 ປິດ), stages?: [{ _uuid?, name, status, color? }], removed_stage_ids? }
 *          stages ຕາມລຳດັບທີ່ຢາກໄດ້: ມີ _uuid = ແກ້, ບໍ່ມີ = ເພີ່ມ; ຂັ້ນທີ່ບໍ່ໄດ້ສົ່ງມາ (ຄົນອື່ນຫາກໍ່ເພີ່ມ) ຢູ່ຕໍ່
 * - POST   /crm/project/:id/stage { name, status?, color? }   ເພີ່ມ 1 ຂັ້ນ (ບໍ່ບອກປະເພດ = ກຳລັງຕິດຕາມ), ຕໍ່ທ້າຍຂັ້ນປະເພດດຽວກັນ
 * - DELETE /crm/project/:id                  ສະເພາະໂປຣເຈັກທີ່ບໍ່ມີໃບ (ມີແລ້ວ = ປິດແທນ); ໂປຣເຈັກທົ່ວໄປ ລຶບ / ປິດບໍ່ໄດ້
 * ຂັ້ນທີ່ຍັງມີໃບຢູ່: ລຶບ ຫຼື ປ່ຽນປະເພດບໍ່ໄດ້ (ຍ້າຍໃບອອກກ່ອນ). ຂັ້ນທີ່ລຶບແລ້ວ ເກັບແຖວໄວ້ (removed = 1) ໃຫ້ປະຫວັດຂອງໃບເກົ່າຍັງມີຊື່
 */
const MAX_STAGES = 20;
const COLOR = /^#[0-9a-f]{6}$/i;
const readStage = (s) => {
    const name = (0, crmController_1.text)(s?.name, 60);
    if (!name)
        throw new crmController_1.CrmError("ກະລຸນາໃສ່ຊື່ຂັ້ນຕອນ");
    const status = Number(s?.status);
    if (!crmProjects_1.STAGE_KINDS.includes(status))
        throw new crmController_1.CrmError(`ກະລຸນາເລືອກປະເພດຂອງຂັ້ນ "${name}"`);
    const color = (0, crmController_1.text)(s?.color, 20);
    if (color && !COLOR.test(color))
        throw new crmController_1.CrmError("ສີຂອງຂັ້ນຕອນບໍ່ຖືກຕ້ອງ");
    return { _uuid: Number(s?._uuid) > 0 ? Number(s._uuid) : null, name, status, color: color ?? crmProjects_1.KIND_COLORS[status] };
};
/** ຈຳນວນ, ຊື່ຊ້ຳ ແລະ ປະເພດທີ່ຕ້ອງມີ */
const checkStages = (stages) => {
    if (stages.length > MAX_STAGES)
        throw new crmController_1.CrmError(`ໂປຣເຈັກໜຶ່ງມີໄດ້ບໍ່ເກີນ ${MAX_STAGES} ຂັ້ນ`);
    const names = stages.map((s) => s.name.toLowerCase());
    const twice = stages.find((s, i) => names.indexOf(s.name.toLowerCase()) !== i);
    if (twice)
        throw new crmController_1.CrmError(`ມີຂັ້ນຊື່ "${twice.name}" ຊ້ຳກັນ`);
    const missing = crmProjects_1.REQUIRED_KINDS.find((kind) => !stages.some((s) => Number(s.status) === kind));
    if (missing)
        throw new crmController_1.CrmError(`ຕ້ອງມີຢ່າງໜ້ອຍ 1 ຂັ້ນ ປະເພດ "${crmController_1.STATUS_TEXT[missing]}"`);
};
const readProject = async (body, t, current) => {
    const name = (0, crmController_1.text)(body?.name ?? current?.name, 100);
    if (!name)
        throw new crmController_1.CrmError("ກະລຸນາໃສ່ຊື່ໂປຣເຈັກ");
    const duplicate = await crm_1.CrmProject.findOne({
        where: { name, ...(current ? { _uuid: { [sequelize_1.Op.ne]: current._uuid } } : {}) }, attributes: ["_uuid"], transaction: t,
    });
    if (duplicate)
        throw new crmController_1.CrmError("ມີໂປຣເຈັກຊື່ນີ້ແລ້ວ");
    const color = body?.color === undefined ? current?.color ?? null : (0, crmController_1.text)(body.color, 20);
    if (color && !COLOR.test(color))
        throw new crmController_1.CrmError("ສີຂອງໂປຣເຈັກບໍ່ຖືກຕ້ອງ");
    const status = body?.status === undefined ? Number(current?.status ?? crmProjects_1.PROJECT_ACTIVE) : Number(body.status);
    if (![crmProjects_1.PROJECT_ACTIVE, crmProjects_1.PROJECT_CLOSED].includes(status))
        throw new crmController_1.CrmError("ສະຖານະໂປຣເຈັກບໍ່ຖືກຕ້ອງ");
    if (status === crmProjects_1.PROJECT_CLOSED && Number(current?.is_default))
        throw new crmController_1.CrmError("ໂປຣເຈັກທົ່ວໄປປິດບໍ່ໄດ້");
    return { name, note: body?.note === undefined ? current?.note ?? null : (0, crmController_1.text)(body.note, 500), color, status };
};
/** GET /crm/project/fetch?all=1 */
const getProjects = async (req, res) => {
    try {
        const viewer = await (0, crmController_1.viewerOf)(req);
        const rows = await crm_1.CrmProject.findAll({
            where: req.query.all === "1" ? {} : { status: crmProjects_1.PROJECT_ACTIVE },
            order: [["status", "ASC"], ["is_default", "DESC"], ["name", "ASC"]],
            raw: true,
        });
        const ids = rows.map((r) => Number(r._uuid));
        const stages = ids.length
            ? await crm_1.CrmStage.findAll({ where: { project_id: { [sequelize_1.Op.in]: ids }, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], raw: true })
            : [];
        // ຈຳນວນໃບ = ຂອງທັງບໍລິສັດ — ສະເພາະຜູ້ທີ່ເຫັນທຸກໃບ
        const counts = viewer.shared ? await (0, crmProjects_1.quotesPerStage)(ids, undefined, await (0, crmController_1.visibleWhere)(viewer, "all")) : new Map();
        res.status(200).json({
            data: rows.map((r) => {
                const own = stages.filter((s) => Number(s.project_id) === Number(r._uuid)).map((s) => ({ ...s, quotes: counts.get(Number(s._uuid)) ?? 0 }));
                const total = (list) => list.reduce((sum, s) => sum + s.quotes, 0);
                return { ...r, stages: own, quotes: total(own), open: total(own.filter((s) => crmController_1.OPEN_STATUSES.includes(Number(s.status)))) };
            }),
            can_manage: viewer.manage,
        });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error getting CRM projects");
    }
};
exports.getProjects = getProjects;
/** POST /crm/project/create */
const createProject = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const viewer = await (0, crmController_1.managerOf)(req);
        const fields = await readProject(req.body, t);
        const stages = Array.isArray(req.body?.stages) && req.body.stages.length
            ? req.body.stages.map(readStage).map(({ name, status, color }) => ({ name, status, color }))
            : crmProjects_1.DEFAULT_STAGES;
        checkStages(stages);
        const row = await crm_1.CrmProject.create({ ...fields, status: crmProjects_1.PROJECT_ACTIVE, is_default: 0, createdbyid: viewer.userId, updatedbyid: viewer.userId }, { transaction: t });
        await (0, crmProjects_1.createStages)(row._uuid, stages, t);
        await t.commit();
        res.status(201).json({ data: { _uuid: row._uuid } });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error creating CRM project");
    }
};
exports.createProject = createProject;
const loadProject = async (req, t) => {
    const id = Number((0, bansiHelpers_1.decodeId)(req));
    const row = Number.isInteger(id) && id > 0 ? await crm_1.CrmProject.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE }) : null;
    if (!row)
        throw new crmController_1.CrmError("ບໍ່ພົບໂປຣເຈັກ", 404);
    return row;
};
/** ແກ້ / ເພີ່ມ / ລຶບ / ລຽງ ຂັ້ນຕອນຂອງໂປຣເຈັກ ໃຫ້ເປັນຕາມ input */
const saveStages = async (projectId, input, removedIds, t) => {
    const existing = await crm_1.CrmStage.findAll({
        where: { project_id: projectId, removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t, lock: t.LOCK.UPDATE,
    });
    const counts = await (0, crmProjects_1.quotesPerStage)([projectId], t);
    const inUse = (s) => counts.get(Number(s._uuid)) ?? 0;
    const removed = existing.filter((s) => removedIds.includes(Number(s._uuid)));
    for (const s of removed)
        if (inUse(s))
            throw new crmController_1.CrmError(`ຂັ້ນ "${s.name}" ຍັງມີ ${inUse(s)} ໃບ — ຍ້າຍໃບອອກກ່ອນຈຶ່ງລຶບໄດ້`);
    const kept = existing.filter((s) => !removed.includes(s));
    const listed = input.filter((s) => !s._uuid || kept.some((k) => Number(k._uuid) === s._uuid));
    const unlisted = kept.filter((k) => !listed.some((s) => s._uuid === Number(k._uuid)))
        .map((k) => ({ _uuid: Number(k._uuid), name: k.name, status: Number(k.status), color: k.color ?? crmProjects_1.KIND_COLORS[Number(k.status)] }));
    const final = (0, crmProjects_1.inStageOrder)([...listed, ...unlisted]);
    checkStages(final);
    for (const [i, s] of final.entries()) {
        const row = kept.find((k) => Number(k._uuid) === s._uuid);
        const fields = { name: s.name, status: s.status, color: s.color, sort_order: i + 1 };
        if (!row) {
            await crm_1.CrmStage.create({ ...fields, project_id: projectId }, { transaction: t });
            continue;
        }
        if (Number(row.status) !== s.status && inUse(row))
            throw new crmController_1.CrmError(`ຂັ້ນ "${row.name}" ຍັງມີ ${inUse(row)} ໃບ — ປ່ຽນປະເພດບໍ່ໄດ້`);
        await row.update({ ...fields, updatedAt: new Date() }, { transaction: t });
    }
    for (const s of removed)
        await s.update({ removed: 1, updatedAt: new Date() }, { transaction: t });
};
/** PUT /crm/project/:id */
const updateProject = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        const viewer = await (0, crmController_1.managerOf)(req);
        const row = await loadProject(req, t);
        await row.update({ ...(await readProject(req.body, t, row)), updatedbyid: viewer.userId, updatedAt: new Date() }, { transaction: t });
        const removed = (0, crmController_1.idList)(req.body?.removed_stage_ids);
        if (Array.isArray(req.body?.stages) || removed.length)
            await saveStages(row._uuid, (req.body?.stages ?? []).map(readStage), removed, t);
        await t.commit();
        res.status(200).json({ data: { _uuid: row._uuid } });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error updating CRM project");
    }
};
exports.updateProject = updateProject;
/** POST /crm/project/:id/stage */
const addStage = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        await (0, crmController_1.managerOf)(req);
        const row = await loadProject(req, t);
        const stage = readStage({ ...req.body, _uuid: null, status: req.body?.status ?? 2 });
        const current = (await (0, crmProjects_1.stagesOf)(row._uuid, t)).map((s) => ({ _uuid: Number(s._uuid), name: s.name, status: Number(s.status), color: s.color ?? crmProjects_1.KIND_COLORS[Number(s.status)] }));
        // ຕໍ່ທ້າຍຂັ້ນປະເພດດຽວກັນ — ຂັ້ນ "ພັກ" ຍັງຢູ່ຫຼັງຂັ້ນຕິດຕາມ
        const at = current.map((s) => s.status).lastIndexOf(stage.status) + 1 || current.length;
        await saveStages(row._uuid, [...current.slice(0, at), stage, ...current.slice(at)], [], t);
        await t.commit();
        res.status(201).json({ data: { _uuid: row._uuid } });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error adding CRM stage");
    }
};
exports.addStage = addStage;
/** DELETE /crm/project/:id */
const deleteProject = async (req, res) => {
    const t = await database_1.default.transaction();
    try {
        await (0, crmController_1.managerOf)(req);
        const row = await loadProject(req, t);
        if (Number(row.is_default))
            throw new crmController_1.CrmError("ໂປຣເຈັກທົ່ວໄປລຶບບໍ່ໄດ້");
        const used = await crm_1.default.count({ where: { project_id: row._uuid }, transaction: t });
        if (used)
            throw new crmController_1.CrmError(`ໂປຣເຈັກນີ້ມີ ${used} ໃບແລ້ວ — ລຶບບໍ່ໄດ້, ໃຫ້ປິດໂປຣເຈັກແທນ`);
        // ຂັ້ນຕອນເກັບແຖວໄວ້: ໃບທີ່ເຄີຍຢູ່ໂປຣເຈັກນີ້ແລ້ວຍ້າຍອອກ ຍັງອ້າງເຖິງໃນເສັ້ນທາງ
        await crm_1.CrmStage.update({ removed: 1 }, { where: { project_id: row._uuid }, transaction: t });
        await row.destroy({ transaction: t });
        await t.commit();
        res.status(200).json({ message: "ok" });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error deleting CRM project");
    }
};
exports.deleteProject = deleteProject;
