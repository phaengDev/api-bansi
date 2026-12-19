import { Transaction } from "sequelize";
import CrmQuote, { CrmDocType } from "../../models/crm";

/**
 * ປະເພດເອກະສານຂອງໃບ (tbl_crm_doc_type) — ແຕ່ລະບໍລິສັດຕັ້ງຊື່ / ໄອຄອນ / ລຳດັບ ແລະ ເພີ່ມເອງ. API ຈັດການຢູ່ crmDocTypeController.
 * code = ເລກປະເພດເກົ່າ (quote.doc_type: 1 ໃບສະເໜີລາຄາ, 2 ໃບປະມູນ, 3 ໃບເກັບເງິນ, 4 ໃບສັ່ງຊື້, 9 ອື່ນໆ) ທີ່ app ພະນັກງານຍັງອ່ານຢູ່ —
 * ປະເພດທີ່ບໍລິສັດເພີ່ມເອງບໍ່ມີ code → quote.doc_type = 9. ລຶບແລ້ວເກັບແຖວໄວ້ (removed = 1) ໃຫ້ໃບເກົ່າຍັງມີຊື່
 */

const OTHER = 9;
/** ຊຸດເລີ່ມຕົ້ນຂອງບໍລິສັດໃໝ່ — ໜ້າເວັບແປຊື່ມາດຕະຖານນີ້ຕາມພາສາ */
const DEFAULT_DOC_TYPES = [
  { code: 1, name: "ໃບສະເໜີລາຄາ", icon: "fa-file-invoice-dollar" },
  { code: 2, name: "ໃບປະມູນ", icon: "fa-gavel" },
  { code: 3, name: "ໃບເກັບເງິນ", icon: "fa-receipt" },
  { code: 4, name: "ໃບສັ່ງຊື້ສິນຄ້າ", icon: "fa-cart-shopping" },
  { code: OTHER, name: "ເອກະສານອື່ນ", icon: "fa-file-lines" },
];

/** ປະເພດຂອງໃບ (ລາຍການ / ລາຍລະອຽດ) */
export const docTypeInclude = { model: CrmDocType, as: "doc", attributes: ["_uuid", "name", "icon", "sort_order"] };

/** ລາຍການທີ່ໃຊ້ຢູ່ ຕາມລຳດັບ — ບໍລິສັດທີ່ຍັງບໍ່ມີເລີຍ = ໃສ່ຊຸດເລີ່ມຕົ້ນໃຫ້ */
export const docTypes = async (t?: Transaction) => {
  const list = () => CrmDocType.findAll({ where: { removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t });
  const rows = await list();
  if (rows.length) return rows;
  await CrmDocType.bulkCreate(DEFAULT_DOC_TYPES.map((d, i) => ({ ...d, sort_order: i + 1 })) as any, { transaction: t });
  return list();
};

/** ເລກເກົ່າທີ່ເກັບຄຽງໄວ້ໃນ quote.doc_type */
export const legacyCodeOf = (type: CrmDocType) => Number(type.code) || OTHER;

/** ໃບທີ່ມີກ່ອນບໍລິສັດຕັ້ງປະເພດເອງໄດ້ → ປະເພດຕາມເລກເກົ່າ. ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany; ສະເພາະໃບທີ່ຍັງວ່າງ */
export const backfillDocTypes = async () => {
  const rows = await docTypes();
  for (const type of rows) {
    if (!type.code) continue;
    await CrmQuote.update({ doc_type_id: type._uuid }, { where: { doc_type_id: null, doc_type: type.code } as any, silent: true });
  }
};
