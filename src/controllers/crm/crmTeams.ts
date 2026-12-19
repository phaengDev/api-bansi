import { Op, Transaction } from "sequelize";
import { CrmTeam, CrmTeamMember } from "../../models/crm";

/**
 * ທີມຂາຍ (tbl_crm_team) — ສ່ວນທີ່ໃບສະເໜີລາຄາໃຊ້ (crmController). API ຈັດການທີມຢູ່ crmTeamController.
 * ແຍກໄຟລ໌ບໍ່ໃຫ້ crmController ↔ crmTeamController import ກັນເປັນວົງ
 */

export const TEAM_ACTIVE = 1;
export const TEAM_CLOSED = 2;

/** ທີມຂອງໃບ (ລາຍການ / ລາຍລະອຽດ) */
export const teamInclude = { model: CrmTeam, as: "team", attributes: ["_uuid", "name", "color", "status", "leader_id"] };

/** ທີມທີ່ພະນັກງານຄົນນີ້ຢູ່ (ຫົວໜ້າ ຫຼື ສະມາຊິກ) — ສະເພາະທີມທີ່ໃຊ້ຢູ່ ຖ້າ activeOnly */
export const teamIdsOfEmployee = async (employeeId: number | null, t?: Transaction, activeOnly = true) => {
  if (!employeeId) return [];
  const members = (await CrmTeamMember.findAll({ where: { employee_id: employeeId }, attributes: ["team_id"], transaction: t, raw: true })) as any[];
  const teams = (await CrmTeam.findAll({
    where: {
      [Op.or]: [{ leader_id: employeeId }, ...(members.length ? [{ _uuid: { [Op.in]: members.map((m) => Number(m.team_id)) } }] : [])],
      ...(activeOnly ? { status: TEAM_ACTIVE } : {}),
    },
    attributes: ["_uuid"],
    order: [["_uuid", "ASC"]],
    transaction: t,
    raw: true,
  })) as any[];
  return teams.map((team) => Number(team._uuid));
};

/** ທີມເລີ່ມຕົ້ນຂອງໃບໃໝ່ = ທີມທຳອິດ (ທີ່ໃຊ້ຢູ່) ຂອງຜູ້ຮັບຜິດຊອບ; ບໍ່ມີ = null */
export const defaultTeamOf = async (ownerId: number | null, t?: Transaction) => (await teamIdsOfEmployee(ownerId, t))[0] ?? null;
