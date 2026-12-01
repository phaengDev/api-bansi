"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getTreasurbytype = exports.getTypeTreasurOption = exports.getTypeTreasury = exports.deleteTypeTreasury = exports.updateTypeTreasury = exports.createTypeTreasury = void 0;
const utils_1 = require("../../utils");
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const typeAcount_1 = __importDefault(require("../../models/typeAcount"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const treasuryCategory_1 = __importDefault(require("../../models/treasuryCategory"));
const bansiHelpers_1 = require("./bansiHelpers");
const glCore_1 = require("./glCore");
const treasuryGl_1 = require("./treasuryGl");
const text = (value, max = 255) => String(value ?? "").trim().slice(0, max) || null;
/**
 * POST /type-treasury/create { categoryId, currencyId, treasury_name?, description?, status? } — ເພີ່ມສະກຸນເງິນໃຫ້ປະເພດ:
 * ລະຫັດ = ລະຫັດປະເພດ + ເລກລຳດັບ (1022 → 10221, 10222 …), ໝວດຕາມປະເພດ, ຊື່ຫວ່າງ = ຊື່ປະເພດ + ສະກຸນເງິນ.
 * ປະເພດໜຶ່ງມີສະກຸນເງິນໜຶ່ງໄດ້ເທື່ອດຽວ
 */
const createTypeTreasury = async (req, res) => {
    try {
        const category = await treasuryCategory_1.default.findByPk(Number(req.body?.categoryId));
        if (!category)
            throw new glCore_1.GlError("ກະລຸນາເລືອກປະເພດ");
        const currency = await currencyModel_1.default.findByPk(Number(req.body?.currencyId));
        if (!currency)
            throw new glCore_1.GlError("ກະລຸນາເລືອກສະກຸນເງິນ");
        const twin = await typeTreasury_1.default.findOne({ where: { categoryId: category._uuid, currencyId: currency._id } });
        if (twin)
            throw new glCore_1.GlError(`ປະເພດ ${category.category_code} ມີສະກຸນເງິນ ${currency.name} ແລ້ວ (${twin.treasury_code})`);
        const t = await typeTreasury_1.default.sequelize.transaction();
        let typeTreasury;
        try {
            typeTreasury = await typeTreasury_1.default.create({
                _uuid: await (0, utils_1.maxid)(typeTreasury_1.default, "_uuid"),
                typeId: category.typeId,
                categoryId: category._uuid,
                currencyId: currency._id,
                treasury_code: await (0, utils_1.codeType)(typeTreasury_1.default, "treasury_code", category.category_code),
                treasury_name: text(req.body?.treasury_name) ?? `${category.category_name} ${currency.laos || currency.name}`,
                description: text(req.body?.description),
                status: Number(req.body?.status ?? 1) === 0 ? 0 : 1,
                createdAt: new Date(),
            }, { transaction: t });
            // ບັນຊີຫົວຂອງສະກຸນເງິນໃນຜັງບັນຊີ (ລະຫັດດຽວກັນ)
            await (0, treasuryGl_1.syncTreasuryGl)(t, Number((0, bansiHelpers_1.actorOf)(req)) || null);
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        res.status(200).json({ message: "Successfully created typeTreasury", typeTreasury });
    }
    catch (error) {
        if (!(0, glCore_1.replyGlError)(res, error))
            (0, bansiHelpers_1.sendError)(res, error, "Error creating typeTreasury");
    }
};
exports.createTypeTreasury = createTypeTreasury;
/**
 * PUT /type-treasury/:id { treasury_name, description, status, currencyId? } — ລະຫັດ ແລະ ປະເພດ ປ່ຽນບໍ່ໄດ້;
 * ປ່ຽນສະກຸນເງິນໄດ້ສະເພາະຕອນຍັງບໍ່ມີບັນຊີເງິນຄັງ (ຍອດເງິນຂອງບັນຊີເປັນສະກຸນເດີມ)
 */
const updateTypeTreasury = async (req, res) => {
    try {
        const row = await typeTreasury_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບປະເພດບັນຊີ");
        const patch = { updatedAt: new Date() };
        if (req.body?.treasury_name !== undefined) {
            const name = text(req.body.treasury_name);
            if (!name)
                throw new glCore_1.GlError("ກະລຸນາປ້ອນຊື່");
            patch.treasury_name = name;
        }
        if (req.body?.description !== undefined)
            patch.description = text(req.body.description);
        if (req.body?.status !== undefined)
            patch.status = Number(req.body.status) === 0 ? 0 : 1;
        const currencyId = Number(req.body?.currencyId);
        if (currencyId && currencyId !== Number(row.currencyId)) {
            const used = await treasuryAcount_1.default.count({ where: { type_treasuryid: row._uuid } });
            if (used)
                throw new glCore_1.GlError(`ປ່ຽນສະກຸນເງິນບໍ່ໄດ້ — ມີບັນຊີເງິນຄັງ ${used} ບັນຊີ ໃຊ້ຢູ່`);
            if (row.categoryId && (await typeTreasury_1.default.count({ where: { categoryId: row.categoryId, currencyId } }))) {
                throw new glCore_1.GlError("ປະເພດນີ້ມີສະກຸນເງິນນີ້ແລ້ວ");
            }
            patch.currencyId = currencyId;
        }
        const t = await typeTreasury_1.default.sequelize.transaction();
        try {
            await row.update(patch, { transaction: t });
            await (0, treasuryGl_1.syncTreasuryGl)(t, Number((0, bansiHelpers_1.actorOf)(req)) || null);
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        res.status(200).json({ message: "Successfully updating typeTreasury", data: row });
    }
    catch (error) {
        if (!(0, glCore_1.replyGlError)(res, error))
            (0, bansiHelpers_1.sendError)(res, error, "Error updating typeTreasury");
    }
};
exports.updateTypeTreasury = updateTypeTreasury;
// delete typeTreasury — ລຶບບໍ່ໄດ້ຖ້າຍັງມີບັນຊີເງິນຄັງ (tbl_treasury_account) ໃຊ້ປະເພດນີ້ຢູ່
const deleteTypeTreasury = async (req, res) => {
    try {
        const id = (0, bansiHelpers_1.decodeId)(req);
        const row = await typeTreasury_1.default.findByPk(id);
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບປະເພດບັນຊີ" });
            return;
        }
        const used = await treasuryAcount_1.default.count({ where: { type_treasuryid: id } });
        if (used) {
            res.status(400).json({ message: `ລຶບບໍ່ໄດ້ — ມີບັນຊີເງິນຄັງ ${used} ບັນຊີ ໃຊ້ປະເພດນີ້ຢູ່ (ປິດໃຊ້ງານແທນໄດ້)` });
            return;
        }
        const t = await typeTreasury_1.default.sequelize.transaction();
        try {
            await row.destroy({ transaction: t });
            // ບັນຊີຫົວຂອງສະກຸນເງິນນີ້ໃນຜັງບັນຊີ
            await (0, treasuryGl_1.dropTreasuryGl)([String(row.treasury_code)], t);
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        res.status(200).json({ message: "Successfully deleted typeTreasury" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting typeTreasury");
    }
};
exports.deleteTypeTreasury = deleteTypeTreasury;
// get typeTreasury
const getTypeTreasury = async (req, res) => {
    try {
        const limit = req.query.limit ? parseInt(req.query.limit, 10) : 100;
        const skip = req.query.skip ? parseInt(req.query.skip, 10) : 0;
        const orderBy = req.query.orderBy || "_uuid";
        const order = (req.query.order || "ASC").toUpperCase();
        const { currencyId, typeId } = req.body;
        const whereCondition = {
            status: 1
        };
        if (currencyId) {
            whereCondition.currencyId = currencyId;
        }
        if (typeId) {
            whereCondition.typeId = typeId;
        }
        const { rows, count } = await typeTreasury_1.default.findAndCountAll({
            where: whereCondition,
            limit,
            offset: skip,
            order: [[orderBy, order]],
            include: [
                {
                    model: currencyModel_1.default,
                    as: 'currency',
                },
                {
                    model: typeAcount_1.default,
                    as: 'types',
                },
                { model: treasuryCategory_1.default, as: 'category' },
            ],
        });
        res.status(200).json({
            data: rows,
            total: count,
            limit,
            skip,
        });
    }
    catch (error) {
        res.status(500).json({ message: "Error getting typeTreasury", error });
    }
};
exports.getTypeTreasury = getTypeTreasury;
// get typeTreasury option
const getTypeTreasurOption = async (req, res) => {
    try {
        // ຮອງຮັບທັງ GET (query) ແລະ POST (body)
        const { typeId, currencyId } = { ...req.query, ...(req.body || {}) };
        const whereCondition = { status: 1 };
        if (typeId) {
            whereCondition.typeId = typeId;
        }
        if (currencyId) {
            whereCondition.currencyId = currencyId;
        }
        const treasury = await typeTreasury_1.default.findAll({
            where: whereCondition,
            include: [
                {
                    model: currencyModel_1.default,
                    as: 'currency',
                },
                {
                    model: typeAcount_1.default,
                    as: 'types',
                },
            ],
        });
        res.json({
            data: treasury
        });
    }
    catch (error) {
        console.error("Error in getTypeTreasuryById:", error);
        res.status(500).json({ message: "Error fetching typeTreasury", error });
    }
};
exports.getTypeTreasurOption = getTypeTreasurOption;
const getTreasurbytype = async (req, res) => {
    try {
        const typeId = parseInt(req.params.id, 10);
        const treasury = await typeTreasury_1.default.findAll({
            where: { typeId: typeId },
            include: [
                {
                    model: currencyModel_1.default,
                    as: 'currency',
                },
            ]
        });
        res.json({
            data: treasury
        });
    }
    catch (error) {
        console.error("Error in getTypeTreasuryById:", error);
        res.status(500).json({ message: "Error fetching typeTreasury", error });
    }
};
exports.getTreasurbytype = getTreasurbytype;
