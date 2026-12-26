import { Op, WhereOptions } from "sequelize";
import { CrmTeam, CrmTeamMember } from "../../models/crm";
import Users from "../../models/userModel";
import { ownPeople } from "../../utils/branchPeople";
import { lineOf } from "../hr/branchView";
import { TEAM_ACTIVE } from "./crmTeams";

/**
 * ຫົວໜ້າ ↔ ລູກທີມ ໃນ CRM — ກົດດຽວ ໃຊ້ຮ່ວມກັນໃນເວັບ (crmController), app (crmAppController), ລາຍງານ ແລະ ທີມຂາຍ (crmTeamController):
 * - ລູກທີມ (below) = ຄົນໃຕ້ຕົນໃນໂຄງຮ່າງ (tbl_employee.reports_to_id, ທຸກຂັ້ນ) + ສະມາຊິກຂອງທີມຂາຍທີ່ຕົນເປັນຫົວໜ້າ
 *   (+ ຫົວໜ້າສາຂາ: ທຸກຄົນຂອງສາຂາ)
 * - ຜູ້ທີ່ສູງກວ່າ (above) = ຫົວໜ້າສາຍງານທຸກຂັ້ນ + ຫົວໜ້າຂອງທີມຂາຍທີ່ຕົນເປັນສະມາຊິກ. ໂຄງຮ່າງຕັດສິນກ່ອນທີມຂາຍ:
 *   ຫົວໜ້າສາຍງານທີ່ຢູ່ໃນທີມຂອງຕົນ ກໍ່ຍັງບໍ່ແມ່ນລູກທີມ
 * - ຫົວໜ້າ 1 ຂັ້ນ (heads) = ຫົວໜ້າສາຍງານໂດຍກົງ + ຫົວໜ້າທີມຂາຍຂອງຕົນ — ຄົນທີ່ລູກທີມເພີ່ມເປັນຜູ້ຕິດຕາມຂອງໃບໄດ້
 * ຫົວໜ້າເຫັນໃບຂອງລູກທີມ; ລູກທີມບໍ່ເຫັນໃບຂອງຫົວໜ້າ ຫຼື ຂອງເພື່ອນຮ່ວມທີມ
 * ໃຜເລືອກໃຜໄດ້ (pickOwners / pickFollowers / members = below) ໃຊ້ກັບທຸກບັນຊີ ລວມຜູ້ດູແລລະບົບ
 */
export type CrmPeople = { self: number | null; below: number[]; above: number[]; heads: number[]; /** ທີມຂາຍ (ທີ່ໃຊ້ຢູ່) ທີ່ຕົນເປັນຫົວໜ້າ */ led: number[]; /** ທີມຂາຍທີ່ຕົນເປັນສະມາຊິກ (ລວມທີ່ປິດ) */ joined: number[] };

const unique = (ids: number[]) => [...new Set(ids.filter((id) => id > 0))];

const teamsOf = async (employeeId: number) => {
  const members = (await CrmTeamMember.findAll({ where: { employee_id: employeeId }, attributes: ["team_id"], raw: true })) as any[];
  const joined = unique(members.map((m) => Number(m.team_id)));
  const teams = (await CrmTeam.findAll({
    where: { [Op.or]: [{ leader_id: employeeId }, { _uuid: { [Op.in]: joined } }] }, attributes: ["_uuid", "leader_id", "status"], raw: true,
  })) as any[];
  const active = teams.filter((team) => Number(team.status) === TEAM_ACTIVE);
  const led = active.filter((team) => Number(team.leader_id) === employeeId).map((team) => Number(team._uuid));
  const mates = led.length
    ? ((await CrmTeamMember.findAll({ where: { team_id: { [Op.in]: led } }, attributes: ["employee_id"], raw: true })) as any[]).map((m) => Number(m.employee_id))
    : [];
  return { joined, led, mates, leaders: active.map((team) => Number(team.leader_id)).filter((id) => id !== employeeId) };
};

/** branchHead = ຫົວໜ້າສາຂາ (USER_TYPE.head) — ຄົນຂອງສາຂາ ນັບເປັນລູກທີມ */
export const crmPeopleOf = async (employeeId: number | null, branchHead = false): Promise<CrmPeople> => {
  const nobody: number[] = [];
  const [line, teams, branch] = await Promise.all([
    employeeId ? lineOf(employeeId) : { above: nobody, below: nobody },
    employeeId ? teamsOf(employeeId) : { joined: nobody, led: nobody, mates: nobody, leaders: nobody },
    branchHead ? ownPeople() : null,
  ]);
  const leaders = teams.leaders.filter((id) => !line.below.includes(id));
  const above = unique([...line.above, ...leaders]);
  return {
    self: employeeId,
    below: unique([...line.below, ...teams.mates, ...(branch ?? [])]).filter((id) => id !== employeeId && !above.includes(id)),
    above,
    heads: unique([...line.above.slice(0, 1), ...leaders]),
    led: teams.led,
    joined: teams.joined,
  };
};

/** ມີລູກທີມ (ເຫັນໃບຂອງຄົນອື່ນ) ບໍ */
export const leadsPeople = (people: CrmPeople) => people.below.length > 0 || people.led.length > 0;

/** ຜູ້ຮັບຜິດຊອບຂອງໃບ ແລະ ຫົວໜ້າທີມຂາຍ: ຕົນເອງ + ລູກທີມ */
export const pickOwners = (people: CrmPeople) => new Set(unique([people.self ?? 0, ...people.below]));
/** ຜູ້ຕິດຕາມຂອງໃບ: + ຫົວໜ້າ 1 ຂັ້ນ */
export const pickFollowers = (people: CrmPeople) => new Set([...pickOwners(people), ...people.heads]);

/**
 * ໃບຂອງລູກທີມ: ລູກທີມຮັບຜິດຊອບ, ລູກທີມສ້າງ ຫຼື ໃສ່ໄວ້ໃນທີມຂາຍທີ່ຕົນເປັນຫົວໜ້າ — ຍົກເວັ້ນໃບທີ່ຜູ້ສູງກວ່າຮັບຜິດຊອບ.
 * ບໍ່ມີລູກທີມ = [] (ບໍ່ມີເງື່ອນໄຂເພີ່ມ)
 */
export const teamQuotesWhere = async (people: CrmPeople): Promise<WhereOptions[]> => {
  if (!leadsPeople(people)) return [];
  const creators = people.below.length
    ? ((await Users.findAll({ where: { employee_id: { [Op.in]: people.below } }, attributes: ["user_uuid"], raw: true })) as any[]).map((u) => Number(u.user_uuid))
    : [];
  const notAbove: WhereOptions = people.above.length ? { [Op.or]: [{ owner_id: null }, { owner_id: { [Op.notIn]: people.above } }] } : {};
  return [
    ...(people.below.length ? [{ owner_id: { [Op.in]: people.below } }] : []),
    ...(creators.length ? [{ [Op.and]: [{ createdbyid: { [Op.in]: creators } }, notAbove] }] : []),
    ...(people.led.length ? [{ [Op.and]: [{ team_id: { [Op.in]: people.led } }, notAbove] }] : []),
  ];
};
