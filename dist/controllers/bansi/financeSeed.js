"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedFinanceCategories = void 0;
const database_1 = __importDefault(require("../../config/database"));
const chartAccount_1 = __importDefault(require("../../models/chartAccount"));
const financeSubCategory_1 = __importDefault(require("../../models/financeSubCategory"));
const glMapping_1 = __importDefault(require("../../models/glMapping"));
const typeIncomeModel_1 = __importDefault(require("../../models/typeIncomeModel"));
const utils_1 = require("../../utils");
const laoStandardChart_1 = require("./laoStandardChart");
/** ໝວດໃນປື້ນ → typestatus ຂອງ tbl_finance_categories (1 ລາຍຮັບ, 2 ລາຍຈ່າຍ) */
const KINDS = [["7", 1], ["6", 2]];
/**
 * ປະເພດລາຍຮັບ ແລະ ປະເພດລາຍຈ່າຍ ພື້ນຖານຂອງບໍລິສັດໃໝ່ (ຕັ້ງຄ່າບັນຊີ → ປະເພດລາຍຮັບ / ປະເພດລາຍຈ່າຍ) ຈາກຜັງບັນຊີມາດຕະຖານລາວ:
 *   ປະເພດ = ບັນຊີ 2 ເລກ (61 ຄ່າບໍລິການຈາກທາງນອກ), ລາຍການຍ່ອຍ = ທຸກບັນຊີທີ່ລົງລາຍການໄດ້ໃຕ້ມັນ ("612 / ຄ່າເຊົ່າ") ແລະ
 *   ແຕ່ລະລາຍການຍ່ອຍ ຜູກກັບບັນຊີລະຫັດດຽວກັນ — ບັນທຶກລາຍຮັບ-ລາຍຈ່າຍໄດ້ເລີຍ ບໍ່ຕ້ອງຜູກບັນຊີເອງ.
 * ເອີ້ນພາຍໃນ runAsCompany ຫຼັງໃສ່ຜັງບັນຊີແລ້ວ (seedGlCompany) — ສະເພາະບໍລິສັດທີ່ຍັງບໍ່ມີປະເພດຈັກອັນ;
 * ບັນຊີທີ່ບໍ່ມີ ຫຼື ລົງລາຍການບໍ່ໄດ້ ໃນຜັງຂອງບໍລິສັດ (ຜັງທີ່ສ້າງເອງ) ຖືກຂ້າມ
 */
const seedFinanceCategories = async () => {
    const [categories, items] = await Promise.all([typeIncomeModel_1.default.count(), financeSubCategory_1.default.count()]);
    if (categories || items)
        return;
    const accounts = (await chartAccount_1.default.findAll({ where: { is_postable: 1, status: 1 }, attributes: ["_uuid", "account_code"], raw: true }));
    const accountId = new Map(accounts.map((a) => [String(a.account_code), Number(a._uuid)]));
    // _uuid ຕໍ່ຈາກເລກສູງສຸດ: ສອງ server ທີ່ເປີດພ້ອມກັນ ໄດ້ເລກດຽວກັນ → ອັນທີສອງລົ້ມທັງໝົດ ບໍ່ໃສ່ຊ້ຳ
    let categoryId = await (0, utils_1.maxid)(typeIncomeModel_1.default, "_uuid");
    let subId = await (0, utils_1.maxid)(financeSubCategory_1.default, "_uuid");
    const now = { createdAt: new Date(), updatedAt: new Date() };
    const categoryRows = [];
    const subRows = [];
    const links = [];
    for (const [bookClass, typestatus] of KINDS) {
        for (const [code, name] of laoStandardChart_1.LAO_STANDARD_CHART.filter(([c]) => c.length === 2 && c.startsWith(bookClass))) {
            const children = laoStandardChart_1.LAO_STANDARD_CHART.filter(([c]) => c.length > 2 && c.startsWith(code) && accountId.has(c));
            if (!children.length)
                continue;
            categoryRows.push({ ...now, _uuid: categoryId, type_code: code, type_name: name, typestatus, description: "", status: 1 });
            children.forEach(([child, childName], sort) => {
                subRows.push({ ...now, _uuid: subId, category_id: categoryId, name: `${child} / ${childName}`, sort, status: 1 });
                links.push({ ...now, source_type: "FINANCE_SUBCATEGORY", source_key: String(subId), account_id: accountId.get(child) });
                subId++;
            });
            categoryId++;
        }
    }
    if (!categoryRows.length)
        return;
    await database_1.default.transaction(async (transaction) => {
        await typeIncomeModel_1.default.bulkCreate(categoryRows, { transaction });
        await financeSubCategory_1.default.bulkCreate(subRows, { transaction });
        await glMapping_1.default.bulkCreate(links, { transaction });
    });
    console.log(`🌱 income / expense categories: ${categoryRows.length}, items: ${subRows.length} (linked to the chart)`);
};
exports.seedFinanceCategories = seedFinanceCategories;
