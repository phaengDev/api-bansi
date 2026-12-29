"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedTreasuryTypes = void 0;
const database_1 = __importDefault(require("../../config/database"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const treasuryCategory_1 = __importDefault(require("../../models/treasuryCategory"));
const typeAcount_1 = __importDefault(require("../../models/typeAcount"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const utils_1 = require("../../utils");
/**
 * ໝວດບັນຊີ ແລະ ປະເພດບັນຊີ ພື້ນຖານຂອງບໍລິສັດໃໝ່ (ຕັ້ງຄ່າບັນຊີ → ໝວດບັນຊີ / ປະເພດບັນຊີ) — ລະຫັດ ແລະ ຊື່ ຕາມຜັງບັນຊີມາດຕະຖານລາວ
 * (laoStandardChart.ts, 101 ແລະ 102). ເອົາສະເພາະບ່ອນທີ່ເກັບເງິນແທ້; ບັນຊີທີ່ໃຊ້ລົງລາຍການຢ່າງດຽວ (1014 ກຳລັງນຳຝາກ, 1017 ລ່ວງໜ້າ,
 * 1028 ດອກເບ້ຍຄ້າງຮັບ, 109 ຄ່າສູນເສຍມູນຄ່າ) ຢູ່ໃນຜັງບັນຊີແລ້ວ ບໍ່ແມ່ນປະເພດຂອງບັນຊີເງິນ.
 * ລະຫັດສະກຸນເງິນ = ລະຫັດປະເພດ + ເລກລຳດັບ (1022 → 10221 USD, 10222 THB, 10223 CNY)
 */
const FOREIGN = ["USD", "THB", "CNY"];
const TREASURY_TYPES = [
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
const seedTreasuryTypes = async () => {
    const [groups, types, leaves] = await Promise.all([typeAcount_1.default.count(), treasuryCategory_1.default.count(), typeTreasury_1.default.count()]);
    if (groups || types || leaves)
        return;
    const currencies = (await currencyModel_1.default.findAll({ raw: true }));
    const currencyOf = new Map(currencies.map((c) => [String(c.name).toUpperCase(), c]));
    // _uuid ອອກເອງຈາກເລກສູງສຸດ: ສອງ server ທີ່ເປີດພ້ອມກັນ ໄດ້ເລກດຽວກັນ → ອັນທີສອງລົ້ມທັງໝົດ ບໍ່ໃສ່ຊ້ຳ
    let groupId = await (0, utils_1.maxid)(typeAcount_1.default, "_uuid");
    let typeId = await (0, utils_1.maxid)(treasuryCategory_1.default, "_uuid");
    let leafId = await (0, utils_1.maxid)(typeTreasury_1.default, "_uuid");
    const base = { status: 1, createdAt: new Date(), updatedAt: new Date() };
    const groupRows = [];
    const typeRows = [];
    const leafRows = [];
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
    await database_1.default.transaction(async (transaction) => {
        await typeAcount_1.default.bulkCreate(groupRows, { transaction });
        await treasuryCategory_1.default.bulkCreate(typeRows, { transaction });
        await typeTreasury_1.default.bulkCreate(leafRows, { transaction });
    });
    console.log(`🌱 treasury types: ${groupRows.length} classes, ${typeRows.length} types, ${leafRows.length} currencies`);
};
exports.seedTreasuryTypes = seedTreasuryTypes;
