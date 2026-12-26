import { Op, QueryTypes, Transaction } from "sequelize";
import sequelize from "../../config/database";
import Partner from "../../models/partner";
import PartnerContact from "../../models/partnerContact";
import { companySql } from "../../utils/tenant";
import { GlError } from "./glCore";

/**
 * ຜູ້ຕິດຕໍ່ຂອງຄູ່ຄ້າ (models/partnerContact.ts) — ໃຊ້ຮ່ວມ: ຟອມຄູ່ຄ້າ (ສົ່ງລາຍຊື່ທັງໝົດ → saveContacts) ແລະ ໃບສະເໜີລາຄາ
 * (ເພີ່ມ / ແກ້ / ເອົາອອກ ທີລະຄົນ — partnerContactController). ທຸກການປ່ຽນ ອັບເດດ tbl_partner.contact_person = ຊື່ຄົນທຳອິດ
 */

export const CONTACT_ACTIVE = 1;
export const CONTACT_REMOVED = 0;
const MAX_CONTACTS = 50;

export const contactAttrs = ["_uuid", "partner_id", "name", "position", "phone", "email", "description"];
/** ຜູ້ຕິດຕໍ່ທີ່ໃຊ້ຢູ່ ຂອງຄູ່ຄ້າ — ຜູ້ຕິດຕໍ່ຫຼັກກ່ອນ */
export const contactsInclude = {
  model: PartnerContact, as: "contacts", separate: true, attributes: contactAttrs, where: { status: CONTACT_ACTIVE },
  order: [["sort_order", "ASC"], ["_uuid", "ASC"]] as any,
};

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;

/** body → ຂໍ້ມູນຂອງຄົນ 1 ຄົນ (ຕ້ອງມີຊື່) */
export const readContact = (body: any) => {
  const name = text(body?.name, 150);
  if (!name) throw new GlError("ກະລຸນາໃສ່ຊື່ຜູ້ຕິດຕໍ່");
  return { name, position: text(body?.position, 100), phone: text(body?.phone, 50), email: text(body?.email, 150), description: text(body?.description, 500) };
};

/** ລາຍຊື່ຈາກຟອມຄູ່ຄ້າ: array ຫຼື JSON (multipart). ບໍ່ສົ່ງ = undefined (ຄືເດີມ); ແຖວທີ່ຫວ່າງໝົດຖືກຂ້າມ */
export const readContactList = (value: unknown) => {
  if (value === undefined) return undefined;
  let list: unknown = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value || "[]");
    } catch {
      throw new GlError("ຂໍ້ມູນຜູ້ຕິດຕໍ່ບໍ່ຖືກຕ້ອງ");
    }
  }
  if (!Array.isArray(list)) throw new GlError("ຂໍ້ມູນຜູ້ຕິດຕໍ່ບໍ່ຖືກຕ້ອງ");
  const rows = list
    .filter((c: any) => c && [c.name, c.position, c.phone, c.email, c.description].some((v) => String(v ?? "").trim()))
    .map((c: any) => ({ id: Number(c._uuid) > 0 ? Number(c._uuid) : null, ...readContact(c) }));
  if (rows.length > MAX_CONTACTS) throw new GlError(`ຜູ້ຕິດຕໍ່ໄດ້ບໍ່ເກີນ ${MAX_CONTACTS} ຄົນ`);
  return rows;
};
type ContactRow = NonNullable<ReturnType<typeof readContactList>>[number];

const activeOf = (partnerId: number, t: Transaction) =>
  PartnerContact.findAll({ where: { partner_id: partnerId, status: CONTACT_ACTIVE }, order: [["sort_order", "ASC"], ["_uuid", "ASC"]], transaction: t });

/** contact_person ຂອງຄູ່ຄ້າ = ຊື່ຜູ້ຕິດຕໍ່ຫຼັກ */
const syncMain = async (partnerId: number, t: Transaction) => {
  const [main] = await activeOf(partnerId, t);
  await Partner.update({ contact_person: main?.name ?? null } as any, { where: { _uuid: partnerId }, transaction: t });
};

/** ລາຍຊື່ຈາກຟອມ = ລາຍຊື່ໃໝ່ທັງໝົດ: ມີ id = ແກ້, ບໍ່ມີ = ເພີ່ມ, ທີ່ບໍ່ຢູ່ໃນລາຍຊື່ = ເອົາອອກ; ລຳດັບຕາມທີ່ສົ່ງມາ */
export const saveContacts = async (partnerId: number, rows: ContactRow[], t: Transaction) => {
  const current = await activeOf(partnerId, t);
  const byId = new Map(current.map((c) => [Number(c._uuid), c]));
  const kept = new Set<number>();
  for (const [i, { id, ...fields }] of rows.entries()) {
    const row = id ? byId.get(id) : null;
    if (id && (!row || kept.has(id))) throw new GlError("ຜູ້ຕິດຕໍ່ຖືກແກ້ໄຂຈາກບ່ອນອື່ນແລ້ວ — ເປີດຟອມໃໝ່");
    if (row) {
      kept.add(id!);
      await row.update({ ...fields, sort_order: i }, { transaction: t });
    } else await PartnerContact.create({ ...fields, partner_id: partnerId, sort_order: i } as any, { transaction: t });
  }
  const removed = current.map((c) => Number(c._uuid)).filter((id) => !kept.has(id));
  if (removed.length) await PartnerContact.update({ status: CONTACT_REMOVED } as any, { where: { _uuid: { [Op.in]: removed } }, transaction: t });
  await syncMain(partnerId, t);
};

/** ເພີ່ມ 1 ຄົນຕໍ່ທ້າຍລາຍຊື່ */
export const addContact = async (partnerId: number, body: any, t: Transaction) => {
  const fields = readContact(body);
  const current = await activeOf(partnerId, t);
  if (current.length >= MAX_CONTACTS) throw new GlError(`ຜູ້ຕິດຕໍ່ໄດ້ບໍ່ເກີນ ${MAX_CONTACTS} ຄົນ`);
  const row = await PartnerContact.create({ ...fields, partner_id: partnerId, sort_order: current.length ? current[current.length - 1].sort_order + 1 : 0 } as any, { transaction: t });
  await syncMain(partnerId, t);
  return row;
};

/** ແກ້ 1 ຄົນ ຫຼື ເອົາອອກຈາກລາຍຊື່ (fields.status) */
export const changeContact = async (row: PartnerContact, fields: Partial<ReturnType<typeof readContact>> & { status?: number }, t: Transaction) => {
  await row.update(fields, { transaction: t });
  await syncMain(Number(row.partner_id), t);
};

/**
 * ຄູ່ຄ້າທີ່ມີ contact_person ແຕ່ກ່ອນ (ຊ່ອງດຽວ) → ຜູ້ຕິດຕໍ່ຄົນທຳອິດ ພ້ອມເບີໂທ / ອີເມວຂອງຄູ່ຄ້າ. ເອີ້ນຕອນເປີດ server ພາຍໃນ runAsCompany;
 * ຄູ່ຄ້າທີ່ເຄີຍມີແຖວແລ້ວ (ລວມທີ່ເອົາອອກ) = ຂ້າມ ຈຶ່ງບໍ່ກັບມາອີກ
 */
export const backfillContacts = async () => {
  const rows = await sequelize.query<any>(
    `SELECT p._uuid, p.contact_person, p.phone, p.email
       FROM tbl_partner p
      WHERE ${companySql("p")} AND TRIM(COALESCE(p.contact_person, '')) <> ''
        AND NOT EXISTS (SELECT 1 FROM tbl_partner_contact c WHERE c.partner_id = p._uuid)`,
    { type: QueryTypes.SELECT },
  );
  if (!rows.length) return 0;
  await PartnerContact.bulkCreate(rows.map((p) => ({ partner_id: Number(p._uuid), ...readContact({ name: p.contact_person, phone: p.phone, email: p.email }) })) as any);
  return rows.length;
};
