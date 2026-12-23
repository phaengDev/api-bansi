import Employee from "../models/employee";
import { currentBranches } from "./tenant";

/**
 * ພະນັກງານຂອງສາຂາທີ່ບັນຊີນີ້ຄຸມ — null = ທຸກສາຂາ (ບໍ່ຈຳກັດ). ໃຊ້ໃນໂມດູນທີ່ແຖວດຽວກ່ຽວກັບຫຼາຍຄົນ (ວຽກ, ປະຊຸມ) ຊຶ່ງ
 * ຕ້ອງແຍກ "ເຫັນ" ອອກຈາກ "ແກ້ໄດ້"
 */
export type OwnPeople = Set<number> | null;

export const ownPeople = async (): Promise<OwnPeople> => {
  if (!currentBranches()) return null;
  // Employee ຖືກກັ່ນຕາມສາຂາເອງ (branchScoped)
  const rows = await Employee.findAll({ attributes: ["_uuid"], raw: true });
  return new Set(rows.map((row) => Number(row._uuid)));
};
