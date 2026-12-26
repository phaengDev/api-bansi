import { Request, Response } from "express";
import sequelize from "../../config/database";
import Partner from "../../models/partner";
import PartnerContact from "../../models/partnerContact";
import { decodeId, sendError } from "./bansiHelpers";
import { GlError } from "./glCore";
import { addContact, changeContact, CONTACT_ACTIVE, CONTACT_REMOVED, readContact } from "./partnerContacts";

/**
 * ຜູ້ຕິດຕໍ່ຂອງລູກຄ້າ ທີລະຄົນ — ໃຊ້ໃນໃບສະເໜີລາຄາ (ຟອມຄູ່ຄ້າບັນທຶກທັງລາຍຊື່ພ້ອມກັນ — arapController):
 * - POST   /partner/:id/contact   { name, position?, phone?, email?, description? } → ແຖວໃໝ່
 * - PUT    /partner/contact/:id   { name, position?, phone?, email?, description? }
 * - DELETE /partner/contact/:id   ເອົາອອກຈາກລາຍຊື່ (ໃບທີ່ເລືອກຄົນນີ້ໄວ້ ຍັງສະແດງຊື່)
 */

const fail = (res: Response, error: unknown, fallback: string) => {
  if (error instanceof GlError) {
    res.status(400).json({ message: error.message });
    return;
  }
  sendError(res, error, fallback);
};

/** POST /partner/:id/contact */
export const createPartnerContact = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const partner = await Partner.findByPk(decodeId(req));
    if (!partner) {
      res.status(404).json({ message: "ບໍ່ພົບຄູ່ຄ້າ" });
      return;
    }
    const row = await sequelize.transaction((t) => addContact(partner._uuid, req.body, t));
    res.status(201).json({ data: row });
  } catch (error) {
    fail(res, error, "Error creating contact");
  }
};

const change = (fallback: string, fieldsOf: (body: any) => Parameters<typeof changeContact>[1]) => async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await PartnerContact.findOne({ where: { _uuid: decodeId(req), status: CONTACT_ACTIVE } });
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບຜູ້ຕິດຕໍ່" });
      return;
    }
    const fields = fieldsOf(req.body);
    await sequelize.transaction((t) => changeContact(row, fields, t));
    res.status(200).json({ data: row });
  } catch (error) {
    fail(res, error, fallback);
  }
};

/** PUT /partner/contact/:id */
export const updatePartnerContact = change("Error updating contact", readContact);
/** DELETE /partner/contact/:id */
export const removePartnerContact = change("Error removing contact", () => ({ status: CONTACT_REMOVED }));
