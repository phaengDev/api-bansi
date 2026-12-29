import sequelize from "../../config/database";
import Currency from "../../models/currencyModel";
import TreasuryCategory from "../../models/treasuryCategory";
import TypeAcount from "../../models/typeAcount";
import TypeTreasury from "../../models/typeTreasury";
import { maxid } from "../../utils";

/**
 * ໝວດບັນຊີ ແລະ ປະເພດບັນຊີ ພື້ນຖານຂອງບໍລິສັດໃໝ່ (ຕັ້ງຄ່າບັນຊີ → ໝວດບັນຊີ / ປະເພດບັນຊີ) — ລະຫັດ ແລະ ຊື່ ຕາມຜັງບັນຊີມາດຕະຖານລາວ
 * (laoStandardChart.ts, 101 ແລະ 102). ເອົາສະເພາະບ່ອນທີ່ເກັບເງິນແທ້; ບັນຊີທີ່ໃຊ້ລົງລາຍການຢ່າງດຽວ (1014 ກຳລັງນຳຝາກ, 1017 ລ່ວງໜ້າ,
 * 1028 ດອກເບ້ຍຄ້າງຮັບ, 109 ຄ່າສູນເສຍມູນຄ່າ) ຢູ່ໃນຜັງບັນຊີແລ້ວ ບໍ່ແມ່ນປະເພດຂອງບັນຊີເງິນ.
 * ລະຫັດສະກຸນເງິນ = ລະຫັດປະເພດ + ເລກລຳດັບ (1022 → 10221 USD, 10222 THB, 10223 CNY)
 */
const FOREIGN = ["USD", "THB", "CNY"];
const TREASURY_TYPES: { code: string; name: string; types: { code: string; name: string; currencies: string[] }[] }[] = [
  {
    code: "101", name: "ເງິນສົດໃນຄັງ",
    types: [
      { code: "1011", name: "ເງິນສົດເປັນເງິນກີບ", currencies: ["LAK"] },
      { code: "1012", name: "ເງິນສົດເປັນເງິນຕາຕ່າງປະເທດ", currencies: FOREIGN },
      { code: "1013", name: "ເງິນສົດຍ່ອຍ", currencies: ["LAK"] },
    ],
  },
  {
    code: "102", name: "ເງິນຝາກທະນາຄານ ແລະ ສະຖາບັນການເງິນ",
    types: [
      { code: "1021", name: "ເງິນຝາກທະນາຄານເປັນເງິນກີບ", currencies: ["LAK"] },
      { code: "1022", name: "ເງິນຝາກທະນາຄານເປັນເງິນຕາຕ່າງປະເທດ", currencies: FOREIGN },
      { code: "1023", name: "ເງິນຝາກຄັງເງິນແຫ່ງຊາດ", currencies: ["LAK"] },
      { code: "1024", name: "ເງິນຝາກສະຖາບັນການເງິນອື່ນໆ", currencies: ["LAK"] },
    ],
  },
];

/**
 * ເອີ້ນພາຍໃນ runAsCompany (ຕອນສ້າງບໍລິສັດ ແລະ ຕອນເປີດ server) — ສະເພາະບໍລິສັດທີ່ຍັງບໍ່ມີ ໝວດ, ປະເພດ ແລະ ສະກຸນເງິນ ຈັກອັນ.
 * ບໍ່ແຕະຜັງບັນຊີ: ບັນຊີຂອງແຕ່ລະຊັ້ນຖືກສ້າງຕອນເປີດບັນຊີເງິນແທ້ອັນທຳອິດ (treasuryGl.syncTreasuryGl)
 */
export const seedTreasuryTypes = async () => {
  const [groups, types, leaves] = await Promise.all([TypeAcount.count(), TreasuryCategory.count(), TypeTreasury.count()]);
  if (groups || types || leaves) return;

  const currencies = (await Currency.findAll({ raw: true })) as any[];
  const currencyOf = new Map<string, any>(currencies.map((c) => [String(c.name).toUpperCase(), c]));
  // _uuid ອອກເອງຈາກເລກສູງສຸດ: ສອງ server ທີ່ເປີດພ້ອມກັນ ໄດ້ເລກດຽວກັນ → ອັນທີສອງລົ້ມທັງໝົດ ບໍ່ໃສ່ຊ້ຳ
  let groupId = await maxid(TypeAcount, "_uuid");
  let typeId = await maxid(TreasuryCategory, "_uuid");
  let leafId = await maxid(TypeTreasury, "_uuid");
  const base = { status: 1, createdAt: new Date(), updatedAt: new Date() };
  const groupRows: object[] = [];
  const typeRows: object[] = [];
  const leafRows: object[] = [];

  for (const group of TREASURY_TYPES) {
    groupRows.push({ ...base, _uuid: groupId, type_code: group.code, type_name: group.name });
    for (const type of group.types) {
      typeRows.push({ ...base, _uuid: typeId, typeId: groupId, category_code: type.code, category_name: type.name });
      type.currencies.map((name) => currencyOf.get(name)).filter(Boolean).forEach((currency, i) => {
        // ຊື່ປະເພດທີ່ບອກສະກຸນຢູ່ແລ້ວ (…ເປັນເງິນກີບ) ບໍ່ຕໍ່ສະກຸນຊ້ຳ
        const label = String(currency.laos || currency.name);
        leafRows.push({
          ...base, _uuid: leafId++, typeId: groupId, categoryId: typeId, currencyId: currency._id, treasury_code: `${type.code}${i + 1}`,
          treasury_name: type.name.includes(label) ? type.name : `${type.name} ${label}`,
        });
      });
      typeId++;
    }
    groupId++;
  }

  await sequelize.transaction(async (transaction) => {
    await TypeAcount.bulkCreate(groupRows as any, { transaction });
    await TreasuryCategory.bulkCreate(typeRows as any, { transaction });
    await TypeTreasury.bulkCreate(leafRows as any, { transaction });
  });
  console.log(`🌱 treasury types: ${groupRows.length} classes, ${typeRows.length} types, ${leafRows.length} currencies`);
};
