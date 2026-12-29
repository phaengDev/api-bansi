import sequelize from "../../config/database";
import ChartAccount from "../../models/chartAccount";
import FinanceSubCategory from "../../models/financeSubCategory";
import GlMapping from "../../models/glMapping";
import FinanceCategories from "../../models/typeIncomeModel";
import { maxid } from "../../utils";
import { LAO_STANDARD_CHART } from "./laoStandardChart";

/** ໝວດໃນປື້ນ → typestatus ຂອງ tbl_finance_categories (1 ລາຍຮັບ, 2 ລາຍຈ່າຍ) */
const KINDS: [string, 1 | 2][] = [["7", 1], ["6", 2]];

/**
 * ປະເພດລາຍຮັບ ແລະ ປະເພດລາຍຈ່າຍ ພື້ນຖານຂອງບໍລິສັດໃໝ່ (ຕັ້ງຄ່າບັນຊີ → ປະເພດລາຍຮັບ / ປະເພດລາຍຈ່າຍ) ຈາກຜັງບັນຊີມາດຕະຖານລາວ:
 *   ປະເພດ = ບັນຊີ 2 ເລກ (61 ຄ່າບໍລິການຈາກທາງນອກ), ລາຍການຍ່ອຍ = ທຸກບັນຊີທີ່ລົງລາຍການໄດ້ໃຕ້ມັນ ("612 / ຄ່າເຊົ່າ") ແລະ
 *   ແຕ່ລະລາຍການຍ່ອຍ ຜູກກັບບັນຊີລະຫັດດຽວກັນ — ບັນທຶກລາຍຮັບ-ລາຍຈ່າຍໄດ້ເລີຍ ບໍ່ຕ້ອງຜູກບັນຊີເອງ.
 * ເອີ້ນພາຍໃນ runAsCompany ຫຼັງໃສ່ຜັງບັນຊີແລ້ວ (seedGlCompany) — ສະເພາະບໍລິສັດທີ່ຍັງບໍ່ມີປະເພດຈັກອັນ;
 * ບັນຊີທີ່ບໍ່ມີ ຫຼື ລົງລາຍການບໍ່ໄດ້ ໃນຜັງຂອງບໍລິສັດ (ຜັງທີ່ສ້າງເອງ) ຖືກຂ້າມ
 */
export const seedFinanceCategories = async () => {
  const [categories, items] = await Promise.all([FinanceCategories.count(), FinanceSubCategory.count()]);
  if (categories || items) return;

  const accounts = (await ChartAccount.findAll({ where: { is_postable: 1, status: 1 }, attributes: ["_uuid", "account_code"], raw: true })) as any[];
  const accountId = new Map<string, number>(accounts.map((a) => [String(a.account_code), Number(a._uuid)]));
  // _uuid ຕໍ່ຈາກເລກສູງສຸດ: ສອງ server ທີ່ເປີດພ້ອມກັນ ໄດ້ເລກດຽວກັນ → ອັນທີສອງລົ້ມທັງໝົດ ບໍ່ໃສ່ຊ້ຳ
  let categoryId = await maxid(FinanceCategories, "_uuid");
  let subId = await maxid(FinanceSubCategory, "_uuid");
  const now = { createdAt: new Date(), updatedAt: new Date() };
  const categoryRows: object[] = [];
  const subRows: object[] = [];
  const links: object[] = [];

  for (const [bookClass, typestatus] of KINDS) {
    for (const [code, name] of LAO_STANDARD_CHART.filter(([c]) => c.length === 2 && c.startsWith(bookClass))) {
      const children = LAO_STANDARD_CHART.filter(([c]) => c.length > 2 && c.startsWith(code) && accountId.has(c));
      if (!children.length) continue;
      categoryRows.push({ ...now, _uuid: categoryId, type_code: code, type_name: name, typestatus, description: "", status: 1 });
      children.forEach(([child, childName], sort) => {
        subRows.push({ ...now, _uuid: subId, category_id: categoryId, name: `${child} / ${childName}`, sort, status: 1 });
        links.push({ ...now, source_type: "FINANCE_SUBCATEGORY", source_key: String(subId), account_id: accountId.get(child) });
        subId++;
      });
      categoryId++;
    }
  }
  if (!categoryRows.length) return;

  await sequelize.transaction(async (transaction) => {
    await FinanceCategories.bulkCreate(categoryRows as any, { transaction });
    await FinanceSubCategory.bulkCreate(subRows as any, { transaction });
    await GlMapping.bulkCreate(links as any, { transaction });
  });
  console.log(`🌱 income / expense categories: ${categoryRows.length}, items: ${subRows.length} (linked to the chart)`);
};
