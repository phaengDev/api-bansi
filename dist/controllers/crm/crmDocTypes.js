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
Object.defineProperty(exports, "__esModule", { value: true });
exports.backfillDocTypes = exports.legacyCodeOf = exports.docTypes = exports.docTypeInclude = void 0;
const crm_1 = __importStar(require("../../models/crm"));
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
exports.docTypeInclude = { model: crm_1.CrmDocType, as: "doc", attributes: ["_uuid", "name", "icon", "sort_order"] };
/** ລາຍການທີ່ໃຊ້ຢູ່ ຕາມລຳດັບ — ບໍລິສັດທີ່ຍັງບໍ່ມີເລີຍ = ໃສ່ຊຸດເລີ່ມຕົ້ນໃຫ້ */
const docTypes = async (t) => {
    const list = () => crm_1.CrmDocType.findAll({ where: { removed: 0 }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t });
    const rows = await list();
    if (rows.length)
        return rows;
    await crm_1.CrmDocType.bulkCreate(DEFAULT_DOC_TYPES.map((d, i) => ({ ...d, sort_order: i + 1 })), { transaction: t });
    return list();
};
exports.docTypes = docTypes;
/** ເລກເກົ່າທີ່ເກັບຄຽງໄວ້ໃນ quote.doc_type */
const legacyCodeOf = (type) => Number(type.code) || OTHER;
exports.legacyCodeOf = legacyCodeOf;
/** ໃບທີ່ມີກ່ອນບໍລິສັດຕັ້ງປະເພດເອງໄດ້ → ປະເພດຕາມເລກເກົ່າ. ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany; ສະເພາະໃບທີ່ຍັງວ່າງ */
const backfillDocTypes = async () => {
    const rows = await (0, exports.docTypes)();
    for (const type of rows) {
        if (!type.code)
            continue;
        await crm_1.default.update({ doc_type_id: type._uuid }, { where: { doc_type_id: null, doc_type: type.code }, silent: true });
    }
};
exports.backfillDocTypes = backfillDocTypes;
