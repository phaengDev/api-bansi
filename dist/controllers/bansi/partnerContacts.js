"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.backfillContacts = exports.changeContact = exports.addContact = exports.saveContacts = exports.readContactList = exports.readContact = exports.contactsInclude = exports.contactAttrs = exports.CONTACT_REMOVED = exports.CONTACT_ACTIVE = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const partner_1 = __importDefault(require("../../models/partner"));
const partnerContact_1 = __importDefault(require("../../models/partnerContact"));
const tenant_1 = require("../../utils/tenant");
const glCore_1 = require("./glCore");
/**
 * ຜູ້ຕິດຕໍ່ຂອງຄູ່ຄ້າ (models/partnerContact.ts) — ໃຊ້ຮ່ວມ: ຟອມຄູ່ຄ້າ (ສົ່ງລາຍຊື່ທັງໝົດ → saveContacts) ແລະ ໃບສະເໜີລາຄາ
 * (ເພີ່ມ / ແກ້ / ເອົາອອກ ທີລະຄົນ — partnerContactController). ທຸກການປ່ຽນ ອັບເດດ tbl_partner.contact_person = ຊື່ຄົນທຳອິດ
 */
exports.CONTACT_ACTIVE = 1;
exports.CONTACT_REMOVED = 0;
const MAX_CONTACTS = 50;
exports.contactAttrs = ["_uuid", "partner_id", "name", "position", "phone", "email", "description"];
/** ຜູ້ຕິດຕໍ່ທີ່ໃຊ້ຢູ່ ຂອງຄູ່ຄ້າ — ຜູ້ຕິດຕໍ່ຫຼັກກ່ອນ */
exports.contactsInclude = {
    model: partnerContact_1.default, as: "contacts", separate: true, attributes: exports.contactAttrs, where: { status: exports.CONTACT_ACTIVE },
    order: [["sort_order", "ASC"], ["_uuid", "ASC"]],
};
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
/** body → ຂໍ້ມູນຂອງຄົນ 1 ຄົນ (ຕ້ອງມີຊື່) */
const readContact = (body) => {
    const name = text(body?.name, 150);
    if (!name)
        throw new glCore_1.GlError("ກະລຸນາໃສ່ຊື່ຜູ້ຕິດຕໍ່");
    return { name, position: text(body?.position, 100), phone: text(body?.phone, 50), email: text(body?.email, 150), description: text(body?.description, 500) };
};
exports.readContact = readContact;
/** ລາຍຊື່ຈາກຟອມຄູ່ຄ້າ: array ຫຼື JSON (multipart). ບໍ່ສົ່ງ = undefined (ຄືເດີມ); ແຖວທີ່ຫວ່າງໝົດຖືກຂ້າມ */
const readContactList = (value) => {
    if (value === undefined)
        return undefined;
    let list = value;
    if (typeof value === "string") {
        try {
            list = JSON.parse(value || "[]");
        }
        catch {
            throw new glCore_1.GlError("ຂໍ້ມູນຜູ້ຕິດຕໍ່ບໍ່ຖືກຕ້ອງ");
        }
    }
    if (!Array.isArray(list))
        throw new glCore_1.GlError("ຂໍ້ມູນຜູ້ຕິດຕໍ່ບໍ່ຖືກຕ້ອງ");
    const rows = list
        .filter((c) => c && [c.name, c.position, c.phone, c.email, c.description].some((v) => String(v ?? "").trim()))
        .map((c) => ({ id: Number(c._uuid) > 0 ? Number(c._uuid) : null, ...(0, exports.readContact)(c) }));
    if (rows.length > MAX_CONTACTS)
        throw new glCore_1.GlError(`ຜູ້ຕິດຕໍ່ໄດ້ບໍ່ເກີນ ${MAX_CONTACTS} ຄົນ`);
    return rows;
};
exports.readContactList = readContactList;
const activeOf = (partnerId, t) => partnerContact_1.default.findAll({ where: { partner_id: partnerId, status: exports.CONTACT_ACTIVE }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t });
/** contact_person ຂອງຄູ່ຄ້າ = ຊື່ຜູ້ຕິດຕໍ່ຫຼັກ */
const syncMain = async (partnerId, t) => {
    const [main] = await activeOf(partnerId, t);
    await partner_1.default.update({ contact_person: main?.name ?? null }, { where: { _uuid: partnerId }, transaction: t });
};
/** ລາຍຊື່ຈາກຟອມ = ລາຍຊື່ໃໝ່ທັງໝົດ: ມີ id = ແກ້, ບໍ່ມີ = ເພີ່ມ, ທີ່ບໍ່ຢູ່ໃນລາຍຊື່ = ເອົາອອກ; ລຳດັບຕາມທີ່ສົ່ງມາ */
const saveContacts = async (partnerId, rows, t) => {
    const current = await activeOf(partnerId, t);
    const byId = new Map(current.map((c) => [Number(c._uuid), c]));
    const kept = new Set();
    for (const [i, { id, ...fields }] of rows.entries()) {
        const row = id ? byId.get(id) : null;
        if (id && (!row || kept.has(id)))
            throw new glCore_1.GlError("ຜູ້ຕິດຕໍ່ຖືກແກ້ໄຂຈາກບ່ອນອື່ນແລ້ວ — ເປີດຟອມໃໝ່");
        if (row) {
            kept.add(id);
            await row.update({ ...fields, sort_order: i }, { transaction: t });
        }
        else
            await partnerContact_1.default.create({ ...fields, partner_id: partnerId, sort_order: i }, { transaction: t });
    }
    const removed = current.map((c) => Number(c._uuid)).filter((id) => !kept.has(id));
    if (removed.length)
        await partnerContact_1.default.update({ status: exports.CONTACT_REMOVED }, { where: { _uuid: { [sequelize_1.Op.in]: removed } }, transaction: t });
    await syncMain(partnerId, t);
};
exports.saveContacts = saveContacts;
/** ເພີ່ມ 1 ຄົນຕໍ່ທ້າຍລາຍຊື່ */
const addContact = async (partnerId, body, t) => {
    const fields = (0, exports.readContact)(body);
    const current = await activeOf(partnerId, t);
    if (current.length >= MAX_CONTACTS)
        throw new glCore_1.GlError(`ຜູ້ຕິດຕໍ່ໄດ້ບໍ່ເກີນ ${MAX_CONTACTS} ຄົນ`);
    const row = await partnerContact_1.default.create({ ...fields, partner_id: partnerId, sort_order: current.length ? current[current.length - 1].sort_order + 1 : 0 }, { transaction: t });
    await syncMain(partnerId, t);
    return row;
};
exports.addContact = addContact;
/** ແກ້ 1 ຄົນ ຫຼື ເອົາອອກຈາກລາຍຊື່ (fields.status) */
const changeContact = async (row, fields, t) => {
    await row.update(fields, { transaction: t });
    await syncMain(Number(row.partner_id), t);
};
exports.changeContact = changeContact;
/**
 * ຄູ່ຄ້າທີ່ມີ contact_person ແຕ່ກ່ອນ (ຊ່ອງດຽວ) → ຜູ້ຕິດຕໍ່ຄົນທຳອິດ ພ້ອມເບີໂທ / ອີເມວຂອງຄູ່ຄ້າ. ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany;
 * ຄູ່ຄ້າທີ່ເຄີຍມີແຖວແລ້ວ (ລວມທີ່ເອົາອອກ) = ຂ້າມ ຈຶ່ງບໍ່ກັບມາອີກ
 */
const backfillContacts = async () => {
    const rows = await database_1.default.query(`SELECT p._uuid, p.contact_person, p.phone, p.email
       FROM tbl_partner p
      WHERE ${(0, tenant_1.companySql)("p")} AND TRIM(COALESCE(p.contact_person, '')) <> ''
        AND NOT EXISTS (SELECT 1 FROM tbl_partner_contact c WHERE c.partner_id = p._uuid)`, { type: sequelize_1.QueryTypes.SELECT });
    if (!rows.length)
        return 0;
    await partnerContact_1.default.bulkCreate(rows.map((p) => ({ partner_id: Number(p._uuid), ...(0, exports.readContact)({ name: p.contact_person, phone: p.phone, email: p.email }) })));
    return rows.length;
};
exports.backfillContacts = backfillContacts;
