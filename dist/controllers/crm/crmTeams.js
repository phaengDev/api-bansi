"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defaultTeamOf = exports.teamIdsOfEmployee = exports.teamInclude = exports.TEAM_CLOSED = exports.TEAM_ACTIVE = void 0;
const sequelize_1 = require("sequelize");
const crm_1 = require("../../models/crm");
/**
 * ທີມຂາຍ (tbl_crm_team) — ສ່ວນທີ່ໃບສະເໜີລາຄາໃຊ້ (crmController). API ຈັດການທີມຢູ່ crmTeamController.
 * ແຍກໄຟລ໌ບໍ່ໃຫ້ crmController ↔ crmTeamController import ກັນເປັນວົງ
 */
exports.TEAM_ACTIVE = 1;
exports.TEAM_CLOSED = 2;
/** ທີມຂອງໃບ (ລາຍການ / ລາຍລະອຽດ) */
exports.teamInclude = { model: crm_1.CrmTeam, as: "team", attributes: ["_uuid", "name", "color", "status", "leader_id"] };
/** ທີມທີ່ພະນັກງານຄົນນີ້ຢູ່ (ຫົວໜ້າ ຫຼື ສະມາຊິກ) — ສະເພາະທີມທີ່ໃຊ້ຢູ່ ຖ້າ activeOnly */
const teamIdsOfEmployee = async (employeeId, t, activeOnly = true) => {
    if (!employeeId)
        return [];
    const members = (await crm_1.CrmTeamMember.findAll({ where: { employee_id: employeeId }, attributes: ["team_id"], transaction: t, raw: true }));
    const teams = (await crm_1.CrmTeam.findAll({
        where: {
            [sequelize_1.Op.or]: [{ leader_id: employeeId }, ...(members.length ? [{ _uuid: { [sequelize_1.Op.in]: members.map((m) => Number(m.team_id)) } }] : [])],
            ...(activeOnly ? { status: exports.TEAM_ACTIVE } : {}),
        },
        attributes: ["_uuid"],
        order: [["_uuid", "ASC"]],
        transaction: t,
        raw: true,
    }));
    return teams.map((team) => Number(team._uuid));
};
exports.teamIdsOfEmployee = teamIdsOfEmployee;
/** ທີມເລີ່ມຕົ້ນຂອງໃບໃໝ່ = ທີມທຳອິດ (ທີ່ໃຊ້ຢູ່) ຂອງຜູ້ຮັບຜິດຊອບ; ບໍ່ມີ = null */
const defaultTeamOf = async (ownerId, t) => (await (0, exports.teamIdsOfEmployee)(ownerId, t))[0] ?? null;
exports.defaultTeamOf = defaultTeamOf;
