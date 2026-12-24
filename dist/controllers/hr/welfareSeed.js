"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedWelfareItems = void 0;
const welfare_1 = require("../../models/welfare");
/**
 * ລາຍການສະຫວັດດີການເລີ່ມຕົ້ນ (tbl_welfare_item — ລາຍການກາງຂອງທັງລະບົບ). ໃສ່ໃຫ້ສະເພາະຕອນຕາຕະລາງຍັງຫວ່າງ
 * (ເປີດ server ເທື່ອທຳອິດ / deploy) — ຫຼັງຈາກນັ້ນເຈົ້າຂອງລະບົບເພີ່ມ / ແກ້ / ປິດ (status 0) ເອງໃນຖານຂໍ້ມູນ, ບໍ່ຖືກທັບ.
 * ຄ່າຕັ້ງຕົ້ນ: ຄິດອາກອນລາຍໄດ້ (taxable 1), ບໍ່ນັບເຂົ້າຖານ ປກສ (in_sso 0) — ລາຍການທີ່ກົດໝາຍ / ບໍລິສັດຍົກເວັ້ນ ແກ້ທີ່ແຖວນັ້ນ.
 * grp ດຽວກັນ = ພະນັກງານ 1 ຄົນໄດ້ອັນດຽວ (ຄ່າໂຮງຮຽນລູກ 1 / 2 / 3 ຄົນ)
 */
const SCHOOL = "ຄ່າໂຮງຮຽນລູກ";
const DEFAULT_WELFARE_ITEMS = [
    { name_la: "ຄ່າເຊົ່າບ້ານ", name_en: "House rent", name_cn: "住房租金补贴" },
    { name_la: `${SCHOOL} (1 ຄົນ)`, name_en: "Children's school fees (1 child)", name_cn: "子女学费（1名）", grp: SCHOOL },
    { name_la: `${SCHOOL} (2 ຄົນ)`, name_en: "Children's school fees (2 children)", name_cn: "子女学费（2名）", grp: SCHOOL },
    { name_la: `${SCHOOL} (3 ຄົນ)`, name_en: "Children's school fees (3 children)", name_cn: "子女学费（3名）", grp: SCHOOL },
    { name_la: "ເບ້ຍລ້ຽງຄູ່ສົມລົດ", name_en: "Spouse allowance", name_cn: "配偶补贴" },
    { name_la: "ເງິນນ້ຳມັນລົດ", name_en: "Fuel allowance", name_cn: "燃油补贴" },
    { name_la: "ເງິນໂທລະສັບ", name_en: "Phone allowance", name_cn: "话费补贴" },
    { name_la: "ເງິນກິນເຂົ້າ", name_en: "Meal allowance", name_cn: "餐费补贴" },
    { name_la: "ເງິນຄ່າເດີນທາງ", name_en: "Transport allowance", name_cn: "交通补贴" },
    { name_la: "ເງິນອິນເຕີເນັດ", name_en: "Internet allowance", name_cn: "网络补贴" },
    { name_la: "ຄ່າໄຟຟ້າ-ນ້ຳປະປາ", name_en: "Electricity and water", name_cn: "水电费补贴" },
    { name_la: "ເງິນຄ່າປິ່ນປົວ", name_en: "Medical allowance", name_cn: "医疗补贴" },
    { name_la: "ເງິນແຕ່ງຕົວ", name_en: "Clothing allowance", name_cn: "着装补贴" },
    { name_la: "ເງິນດຸໝັ່ນ", name_en: "Diligence allowance", name_cn: "勤勉津贴" },
    { name_la: "ເງິນໜ້າທີ່", name_en: "Duty allowance", name_cn: "职务津贴" },
    { name_la: "ເງິນຄວາມສ່ຽງ", name_en: "Risk allowance", name_cn: "风险津贴" },
];
/** ເອີ້ນຈາກ seedDefaults (ສ່ວນກາງ, ເທື່ອດຽວຕອນເປີດ server) */
const seedWelfareItems = async () => {
    if ((await welfare_1.WelfareItem.count()) > 0)
        return;
    const now = new Date();
    await welfare_1.WelfareItem.bulkCreate(DEFAULT_WELFARE_ITEMS.map((item, i) => ({
        ...item, grp: item.grp ?? null, taxable: 1, in_sso: 0, sort: i + 1, status: 1, createdAt: now, updatedAt: now,
    })));
    console.log(`🌱 tbl_welfare_item: ${DEFAULT_WELFARE_ITEMS.length} rows`);
};
exports.seedWelfareItems = seedWelfareItems;
