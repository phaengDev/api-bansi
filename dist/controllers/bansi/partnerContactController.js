"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.removePartnerContact = exports.updatePartnerContact = exports.createPartnerContact = void 0;
const database_1 = __importDefault(require("../../config/database"));
const partner_1 = __importDefault(require("../../models/partner"));
const partnerContact_1 = __importDefault(require("../../models/partnerContact"));
const bansiHelpers_1 = require("./bansiHelpers");
const glCore_1 = require("./glCore");
const partnerContacts_1 = require("./partnerContacts");
/**
 * ຜູ້ຕິດຕໍ່ຂອງລູກຄ້າ ທີລະຄົນ — ໃຊ້ໃນໃບສະເໜີລາຄາ (ຟອມຄູ່ຄ້າບັນທຶກທັງລາຍຊື່ພ້ອມກັນ — arapController):
 * - POST   /partner/:id/contact   { name, position?, phone?, email?, description? } → ແຖວໃໝ່
 * - PUT    /partner/contact/:id   { name, position?, phone?, email?, description? }
 * - DELETE /partner/contact/:id   ເອົາອອກຈາກລາຍຊື່ (ໃບທີ່ເລືອກຄົນນີ້ໄວ້ ຍັງສະແດງຊື່)
 */
const fail = (res, error, fallback) => {
    if (error instanceof glCore_1.GlError) {
        res.status(400).json({ message: error.message });
        return;
    }
    (0, bansiHelpers_1.sendError)(res, error, fallback);
};
/** POST /partner/:id/contact */
const createPartnerContact = async (req, res) => {
    try {
        const partner = await partner_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!partner) {
            res.status(404).json({ message: "ບໍ່ພົບຄູ່ຄ້າ" });
            return;
        }
        const row = await database_1.default.transaction((t) => (0, partnerContacts_1.addContact)(partner._uuid, req.body, t));
        res.status(201).json({ data: row });
    }
    catch (error) {
        fail(res, error, "Error creating contact");
    }
};
exports.createPartnerContact = createPartnerContact;
const change = (fallback, fieldsOf) => async (req, res) => {
    try {
        const row = await partnerContact_1.default.findOne({ where: { _uuid: (0, bansiHelpers_1.decodeId)(req), status: partnerContacts_1.CONTACT_ACTIVE } });
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບຜູ້ຕິດຕໍ່" });
            return;
        }
        const fields = fieldsOf(req.body);
        await database_1.default.transaction((t) => (0, partnerContacts_1.changeContact)(row, fields, t));
        res.status(200).json({ data: row });
    }
    catch (error) {
        fail(res, error, fallback);
    }
};
/** PUT /partner/contact/:id */
exports.updatePartnerContact = change("Error updating contact", partnerContacts_1.readContact);
/** DELETE /partner/contact/:id */
exports.removePartnerContact = change("Error removing contact", () => ({ status: partnerContacts_1.CONTACT_REMOVED }));
