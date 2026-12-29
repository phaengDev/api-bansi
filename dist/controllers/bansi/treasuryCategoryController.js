"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteTreasuryCategory = exports.updateTreasuryCategory = exports.createTreasuryCategory = exports.getTreasuryCategories = void 0;
const sequelize_1 = require("sequelize");
const utils_1 = require("../../utils");
const treasuryCategory_1 = __importDefault(require("../../models/treasuryCategory"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const typeAcount_1 = __importDefault(require("../../models/typeAcount"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const chartAccount_1 = __importDefault(require("../../models/chartAccount"));
const bansiHelpers_1 = require("./bansiHelpers");
const glCore_1 = require("./glCore");
const treasuryGl_1 = require("./treasuryGl");
/** ຂໍ້ຄວາມສັ້ນ (trim + ຕັດ) — ຫວ່າງ = null */
const text = (value, max = 255) => String(value ?? "").trim().slice(0, max) || null;
/**
 * ລະຫັດທີ່ຜັງບັນຊີໃຊ້ຢູ່ແລ້ວພາຍໃຕ້ໝວດ ແຕ່ຍັງບໍ່ແມ່ນປະເພດຂອງເງິນຄັງ (1014 ເງິນສົດກຳລັງນຳຝາກ, 1017 ລ່ວງໜ້າເງິນສົດ, 1028 …) —
 * ປະເພດໃໝ່ຕ້ອງບໍ່ໄດ້ເລກເຫຼົ່ານີ້ ເພາະບັນຊີຂອງມັນຈະໄປຢູ່ໃຕ້ບັນຊີທີ່ມີຄວາມໝາຍອື່ນ
 */
const reservedCodes = async (groupCodes, categoryCodes) => {
    if (!groupCodes.length)
        return [];
    const rows = (await chartAccount_1.default.findAll({
        where: { [sequelize_1.Op.or]: groupCodes.map((code) => ({ account_code: { [sequelize_1.Op.like]: `${code}_%` } })) },
        attributes: ["account_code", "name_la"], order: [["account_code", "ASC"]], raw: true,
    }));
    return rows.map((r) => ({ code: String(r.account_code), name: String(r.name_la) }))
        .filter((r) => !categoryCodes.some((code) => r.code.startsWith(code)));
};
const sameName = (a, b) => a.replace(/\s+/g, "") === b.replace(/\s+/g, "");
/** ລະຫັດຂອງປະເພດໃໝ່ — ຊື່ກົງກັບບັນຊີໃນຜັງ = ລະຫັດຂອງບັນຊີນັ້ນ (ເພີ່ມປະເພດມາດຕະຖານຄືນ), ນອກນັ້ນ = ເລກທຳອິດທີ່ຍັງວ່າງ */
const nextCategoryCode = async (groupCode, name) => {
    const categories = (await treasuryCategory_1.default.findAll({ attributes: ["category_code"], raw: true }));
    const reserved = await reservedCodes([groupCode], categories.map((c) => String(c.category_code)));
    const own = reserved.find((r) => r.code.length === groupCode.length + 1 && sameName(r.name, name));
    return own?.code ?? (0, utils_1.codeType)(treasuryCategory_1.default, "category_code", groupCode, reserved.map((r) => r.code));
};
/**
 * GET /treasury-category/fetch — ທຸກຢ່າງທີ່ໜ້າ ປະເພດບັນຊີ ໃຊ້ (ທຸກສະຖານະ):
 * categories = ປະເພດ (1021, 1022 …) + ໝວດ, currencies = ຊັ້ນສະກຸນເງິນ (tbl_type_treasury 10211, 10221 …) + ສະກຸນເງິນ,
 * accounts = ຈຳນວນບັນຊີເງິນຄັງຕໍ່ຊັ້ນສະກຸນເງິນ, reserved = ລະຫັດທີ່ປະເພດໃໝ່ໃຊ້ບໍ່ໄດ້ (ຟອມສະແດງລະຫັດທີ່ຈະໄດ້ລ່ວງໜ້າ). ຊັ້ນສະກຸນເງິນທີ່ categoryId = null = ຂໍ້ມູນເກົ່າທີ່ຍັງບໍ່ໄດ້ຈັດເຂົ້າປະເພດ
 */
const getTreasuryCategories = async (_req, res) => {
    try {
        const [categories, currencies, counts, groups] = await Promise.all([
            treasuryCategory_1.default.findAll({ include: [{ model: typeAcount_1.default, as: "types" }], order: [["category_code", "ASC"]] }),
            typeTreasury_1.default.findAll({ include: [{ model: currencyModel_1.default, as: "currency" }, { model: typeAcount_1.default, as: "types" }], order: [["treasury_code", "ASC"]] }),
            treasuryAcount_1.default.findAll({ attributes: ["type_treasuryid", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("_uuid")), "n"]], group: ["type_treasuryid"], raw: true }),
            typeAcount_1.default.findAll({ attributes: ["type_code"], raw: true }),
        ]);
        res.status(200).json({
            categories,
            currencies,
            accounts: Object.fromEntries(counts.map((c) => [Number(c.type_treasuryid), Number(c.n)])),
            reserved: await reservedCodes(groups.map((g) => String(g.type_code ?? "")).filter(Boolean), categories.map((c) => String(c.category_code))),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting treasury categories");
    }
};
exports.getTreasuryCategories = getTreasuryCategories;
/** POST /treasury-category/create { typeId, category_name, description?, status? } — ລະຫັດ = nextCategoryCode (102 → 1021, 1022 …) */
const createTreasuryCategory = async (req, res) => {
    try {
        const group = await typeAcount_1.default.findByPk(Number(req.body?.typeId));
        if (!group)
            throw new glCore_1.GlError("ກະລຸນາເລືອກໝວດບັນຊີ");
        const name = text(req.body?.category_name);
        if (!name)
            throw new glCore_1.GlError("ກະລຸນາປ້ອນຊື່ປະເພດ");
        const t = await treasuryCategory_1.default.sequelize.transaction();
        try {
            const row = await treasuryCategory_1.default.create({
                typeId: group._uuid,
                category_code: await nextCategoryCode(String(group.type_code), name),
                category_name: name,
                description: text(req.body?.description),
                status: Number(req.body?.status ?? 1) === 0 ? 0 : 1,
            }, { transaction: t });
            // ບັນຊີຫົວໃນຜັງບັນຊີ (ລະຫັດດຽວກັນ)
            await (0, treasuryGl_1.syncTreasuryGl)(t, Number((0, bansiHelpers_1.actorOf)(req)) || null);
            await t.commit();
            res.status(200).json({ message: "Successfully created treasury category", data: row });
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
    }
    catch (error) {
        if (!(0, glCore_1.replyGlError)(res, error))
            (0, bansiHelpers_1.sendError)(res, error, "Error creating treasury category");
    }
};
exports.createTreasuryCategory = createTreasuryCategory;
/** PUT /treasury-category/:id { category_name, description, status } — ລະຫັດ ແລະ ໝວດ ປ່ຽນບໍ່ໄດ້ */
const updateTreasuryCategory = async (req, res) => {
    try {
        const row = await treasuryCategory_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບປະເພດ");
        const name = text(req.body?.category_name);
        if (!name)
            throw new glCore_1.GlError("ກະລຸນາປ້ອນຊື່ປະເພດ");
        const t = await treasuryCategory_1.default.sequelize.transaction();
        try {
            await row.update({
                category_name: name,
                description: text(req.body?.description),
                status: Number(req.body?.status ?? row.status) === 0 ? 0 : 1,
                updatedAt: new Date(),
            }, { transaction: t });
            // ຊື່ໃນຜັງບັນຊີຕາມ
            await (0, treasuryGl_1.syncTreasuryGl)(t, Number((0, bansiHelpers_1.actorOf)(req)) || null);
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        res.status(200).json({ message: "Successfully updated treasury category", data: row });
    }
    catch (error) {
        if (!(0, glCore_1.replyGlError)(res, error))
            (0, bansiHelpers_1.sendError)(res, error, "Error updating treasury category");
    }
};
exports.updateTreasuryCategory = updateTreasuryCategory;
/** DELETE /treasury-category/:id — ລຶບໄດ້ສະເພາະປະເພດທີ່ບໍ່ມີຊັ້ນສະກຸນເງິນ (ລຶບສະກຸນເງິນ ຫຼື ປິດໃຊ້ແທນ) */
const deleteTreasuryCategory = async (req, res) => {
    try {
        const row = await treasuryCategory_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row)
            throw new glCore_1.GlError("ບໍ່ພົບປະເພດ");
        const used = await typeTreasury_1.default.count({ where: { categoryId: row._uuid } });
        if (used)
            throw new glCore_1.GlError(`ລຶບບໍ່ໄດ້ — ຍັງມີ ${used} ສະກຸນເງິນ ຢູ່ໃນປະເພດນີ້ (ປິດໃຊ້ງານແທນໄດ້)`);
        const group = await typeAcount_1.default.findByPk(row.typeId);
        const siblings = await treasuryCategory_1.default.count({ where: { typeId: row.typeId } });
        const t = await treasuryCategory_1.default.sequelize.transaction();
        try {
            await row.destroy({ transaction: t });
            // ບັນຊີຫົວໃນຜັງບັນຊີ (ແລະ ຂອງໝວດ ຖ້າບໍ່ມີປະເພດເຫຼືອ)
            await (0, treasuryGl_1.dropTreasuryGl)([row.category_code, ...(siblings === 1 && group ? [String(group.type_code)] : [])], t);
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        res.status(200).json({ message: "Successfully deleted treasury category" });
    }
    catch (error) {
        if (!(0, glCore_1.replyGlError)(res, error))
            (0, bansiHelpers_1.sendError)(res, error, "Error deleting treasury category");
    }
};
exports.deleteTreasuryCategory = deleteTreasuryCategory;
