"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.teamQuotesWhere = exports.pickFollowers = exports.pickOwners = exports.leadsPeople = exports.crmPeopleOf = exports.isCrmDirector = void 0;
const sequelize_1 = require("sequelize");
const crm_1 = require("../../models/crm");
const userModel_1 = __importDefault(require("../../models/userModel"));
const branchPeople_1 = require("../../utils/branchPeople");
const branchScope_1 = require("../../utils/branchScope");
const branchView_1 = require("../hr/branchView");
const crmTeams_1 = require("./crmTeams");
const unique = (ids) => [...new Set(ids.filter((id) => id > 0))];
const teamsOf = async (employeeId) => {
    const members = (await crm_1.CrmTeamMember.findAll({ where: { employee_id: employeeId }, attributes: ["team_id"], raw: true }));
    const joined = unique(members.map((m) => Number(m.team_id)));
    const teams = (await crm_1.CrmTeam.findAll({
        where: { [sequelize_1.Op.or]: [{ leader_id: employeeId }, { _uuid: { [sequelize_1.Op.in]: joined } }] }, attributes: ["_uuid", "leader_id", "status"], raw: true,
    }));
    const active = teams.filter((team) => Number(team.status) === crmTeams_1.TEAM_ACTIVE);
    const led = active.filter((team) => Number(team.leader_id) === employeeId).map((team) => Number(team._uuid));
    const mates = led.length
        ? (await crm_1.CrmTeamMember.findAll({ where: { team_id: { [sequelize_1.Op.in]: led } }, attributes: ["employee_id"], raw: true })).map((m) => Number(m.employee_id))
        : [];
    return { joined, led, mates, leaders: active.map((team) => Number(team.leader_id)).filter((id) => id !== employeeId) };
};
/** ບັນຊີນີ້ເປັນຜູ້ອຳນວຍການຝ່າຍຂາຍບໍ — ບັນຊີທີ່ຈຳກັດສາຂາ ເປັນບໍ່ໄດ້ */
const isCrmDirector = (account) => Number(account?.crm_director) === 1 && !(0, branchScope_1.readBranchScope)(account?.branch_scope);
exports.isCrmDirector = isCrmDirector;
/** branchHead = ຫົວໜ້າສາຂາ (USER_TYPE.head) — ຄົນຂອງສາຂາ ນັບເປັນລູກທີມ; director = ຜູ້ອຳນວຍການຝ່າຍຂາຍ (isCrmDirector) */
const crmPeopleOf = async (employeeId, { branchHead = false, director = false } = {}) => {
    const nobody = [];
    const everyone = director && !!employeeId;
    const [line, teams, branch, all] = await Promise.all([
        employeeId ? (0, branchView_1.lineOf)(employeeId) : { above: nobody, below: nobody },
        employeeId ? teamsOf(employeeId) : { joined: nobody, led: nobody, mates: nobody, leaders: nobody },
        branchHead ? (0, branchPeople_1.ownPeople)() : null,
        everyone ? (0, branchView_1.everyoneIds)() : nobody,
    ]);
    const leaders = teams.leaders.filter((id) => !line.below.includes(id));
    const above = unique([...line.above, ...leaders]);
    const team = unique([...line.below, ...teams.mates, ...(branch ?? [])]).filter((id) => id !== employeeId && !above.includes(id));
    return {
        self: employeeId,
        below: everyone ? unique(all).filter((id) => id !== employeeId) : team,
        above: everyone ? [] : above,
        team,
        everyone,
        heads: unique([...line.above.slice(0, 1), ...leaders]),
        led: teams.led,
        joined: teams.joined,
    };
};
exports.crmPeopleOf = crmPeopleOf;
/** ມີລູກທີມ (ເຫັນໃບຂອງຄົນອື່ນ) ບໍ */
const leadsPeople = (people) => people.everyone || people.below.length > 0 || people.led.length > 0;
exports.leadsPeople = leadsPeople;
/** ຜູ້ຮັບຜິດຊອບຂອງໃບ ແລະ ຫົວໜ້າທີມຂາຍ: ຕົນເອງ + ລູກທີມ */
const pickOwners = (people) => new Set(unique([people.self ?? 0, ...people.below]));
exports.pickOwners = pickOwners;
/** ຜູ້ຕິດຕາມຂອງໃບ: + ຫົວໜ້າ 1 ຂັ້ນ */
const pickFollowers = (people) => new Set([...(0, exports.pickOwners)(people), ...people.heads]);
exports.pickFollowers = pickFollowers;
/**
 * ໃບຂອງລູກທີມ: ລູກທີມຮັບຜິດຊອບ, ລູກທີມສ້າງ ຫຼື ໃສ່ໄວ້ໃນທີມຂາຍທີ່ຕົນເປັນຫົວໜ້າ — ຍົກເວັ້ນໃບທີ່ຜູ້ສູງກວ່າຮັບຜິດຊອບ.
 * ບໍ່ມີລູກທີມ = [] (ບໍ່ມີເງື່ອນໄຂເພີ່ມ). people.everyone = ເຫັນທຸກໃບ — ຜູ້ເອີ້ນບໍ່ຕ້ອງກັ່ນ (ບໍ່ຕ້ອງເອີ້ນບ່ອນນີ້)
 */
const teamQuotesWhere = async (people) => {
    if (!(0, exports.leadsPeople)(people))
        return [];
    const creators = people.below.length
        ? (await userModel_1.default.findAll({ where: { employee_id: { [sequelize_1.Op.in]: people.below } }, attributes: ["user_uuid"], raw: true })).map((u) => Number(u.user_uuid))
        : [];
    const notAbove = people.above.length ? { [sequelize_1.Op.or]: [{ owner_id: null }, { owner_id: { [sequelize_1.Op.notIn]: people.above } }] } : {};
    return [
        ...(people.below.length ? [{ owner_id: { [sequelize_1.Op.in]: people.below } }] : []),
        ...(creators.length ? [{ [sequelize_1.Op.and]: [{ createdbyid: { [sequelize_1.Op.in]: creators } }, notAbove] }] : []),
        ...(people.led.length ? [{ [sequelize_1.Op.and]: [{ team_id: { [sequelize_1.Op.in]: people.led } }, notAbove] }] : []),
    ];
};
exports.teamQuotesWhere = teamQuotesWhere;
