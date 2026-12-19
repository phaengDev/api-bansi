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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.openCrmFile = exports.getMyQuoteFileLink = exports.changeMyQuoteStatus = exports.addMyQuoteActivity = exports.getMyQuote = exports.getMyQuotes = void 0;
const sequelize_1 = require("sequelize");
const crypto_1 = require("crypto");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const database_1 = __importDefault(require("../../config/database"));
const jwtConfig_1 = require("../../config/jwtConfig");
const crm_1 = __importStar(require("../../models/crm"));
const userModel_1 = __importDefault(require("../../models/userModel"));
const session_1 = require("../../queries/session");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const attendanceController_1 = require("../hr/attendanceController");
const workCalendar_1 = require("../hr/workCalendar");
const crmController_1 = require("./crmController");
const crmStages_1 = require("./crmStages");
const crmTeams_1 = require("./crmTeams");
/**
 * CRM ໃນ app ພະນັກງານ — ເບິ່ງ, ບັນທຶກການຕິດຕາມ / ຄອມເມັນ ແລະ ປິດໃບ (ບໍ່ສ້າງ ແລະ ບໍ່ແກ້ໄຂໃບ — ເຮັດໃນເວັບ):
 * - GET  /crm/me/quotes                     ໃບທີ່ກ່ຽວກັບຕົນເອງທັງໝົດ (ຮັບຜິດຊອບ, ຕິດຕາມ, ສ້າງຈາກບັນຊີເວັບທີ່ຜູກໄວ້)
 * - GET  /crm/me/quote/:id                  ລາຍລະອຽດ + ຜູ້ຕິດຕາມ + ປະຫວັດ + ເສັ້ນທາງ (ຢູ່ແຕ່ລະຂັ້ນດົນປານໃດ)
 * - POST /crm/me/quote/:id/activity         ບັນທຶກການຕິດຕາມ { kind, note?, outcome?, next_follow_up? } — kind "note" = ຄອມເມັນ
 * - PUT  /crm/me/quote/:id/status           ປິດໃບ { action: won | lost, reason? } — ສະເພາະຜູ້ຮັບຜິດຊອບ / ຜູ້ສ້າງ
 * - GET  /crm/me/quote/:id/file             ລິ້ງເປີດໄຟລ໌ Excel ຂອງໃບ (ອາຍຸ 10 ນາທີ) → GET /crm/file/open/:token (ບໍ່ຕ້ອງ login)
 * ກົດເກນດຽວກັບເວັບ (recordActivity / applyStatus ຂອງ crmController). ການຕິດຕາມຈາກ app ເກັບ employee_id ຂອງຜູ້ບັນທຶກ
 * (+ user_id ຂອງບັນຊີເວັບທີ່ຜູກໄວ້ ຖ້າມີ — ເວັບຈຶ່ງເຫັນເປັນຂອງຄົນດຽວກັນ)
 */
/** app ປິດໄດ້ສະເພາະ ປິດໄດ້ / ຍົກເລີກ (ສົ່ງ, ພັກ, ເປີດຄືນ = ເວັບ) */
const APP_ACTIONS = ["won", "lost"];
const FILE_LINK_TTL = "10m";
const fileLinkSecret = () => (0, crypto_1.createHmac)("sha256", jwtConfig_1.adminJwtConfig.secret).update("crm-file-link").digest("hex");
/** ພະນັກງານທີ່ເອີ້ນ + ບັນຊີເວັບທີ່ຜູກໄວ້ (ໃບທີ່ສ້າງຈາກບັນຊີນັ້ນ ກໍ່ເປັນຂອງຕົນ) */
const appViewerOf = async (req) => {
    const self = await (0, attendanceController_1.selfEmployee)(req, []);
    if ("code" in self)
        throw new crmController_1.CrmError(self.message, self.code);
    const employeeId = Number(self.employee._uuid);
    const [users, account] = await Promise.all([
        userModel_1.default.findAll({ where: { employee_id: employeeId }, attributes: ["user_uuid"], raw: true }),
        (0, session_1.accountOfEmployee)(employeeId),
    ]);
    return {
        userId: Number(account?.user_uuid) || 0,
        userIds: users.map((u) => Number(u.user_uuid)),
        employeeId,
        top: false,
        shared: false,
        canDelete: false,
    };
};
const authorOf = (viewer) => ({ userId: viewer.userId || null, employeeId: viewer.employeeId });
/** ໃບທີ່ພະນັກງານເຫັນໄດ້: ຮັບຜິດຊອບ, ເປັນຜູ້ຕິດຕາມ ຫຼື ສ້າງຈາກບັນຊີເວັບຂອງຕົນ (ລະດັບສູງສຸດໃນເວັບ ບໍ່ເຫັນທັງໝົດໃນ app) */
const visibleWhere = async (viewer) => {
    const followed = (await crm_1.CrmFollower.findAll({ where: { employee_id: viewer.employeeId }, attributes: ["quote_id"], raw: true }))
        .map((f) => Number(f.quote_id));
    const ors = [{ owner_id: viewer.employeeId }];
    if (followed.length)
        ors.push({ _uuid: { [sequelize_1.Op.in]: followed } });
    if (viewer.userIds.length)
        ors.push({ createdbyid: { [sequelize_1.Op.in]: viewer.userIds } });
    return { [sequelize_1.Op.or]: ors };
};
const loadMine = async (req, viewer, t) => {
    const id = Number((0, bansiHelpers_1.decodeId)(req));
    const row = Number.isInteger(id) && id > 0
        ? await crm_1.default.findOne({ where: { [sequelize_1.Op.and]: [{ _uuid: id }, await visibleWhere(viewer)] }, transaction: t, ...(t ? { lock: t.LOCK.UPDATE } : {}) })
        : null;
    if (!row)
        throw new crmController_1.CrmError("ບໍ່ພົບໃບສະເໜີລາຄາ", 404);
    return row;
};
/** ປິດໃບໄດ້: ຜູ້ຮັບຜິດຊອບ ຫຼື ຜູ້ສ້າງ (ຜູ້ຕິດຕາມ ບັນທຶກການຕິດຕາມ / ຄອມເມັນໄດ້ ແຕ່ປິດບໍ່ໄດ້) */
const canClose = (row, viewer) => crmController_1.OPEN_STATUSES.includes(Number(row.status))
    && (Number(row.owner_id) === viewer.employeeId || viewer.userIds.includes(Number(row.createdbyid)));
const present = (row, viewer, last) => ({
    ...(0, crmController_1.presentQuote)(row, viewer, last),
    can_close: canClose(row, viewer),
    has_file: !!row.file_name,
});
/** GET /crm/me/quotes — ທຸກສະຖານະ (app ແຍກແຖບເອງ); ກາຍມື້ນັດ / ມື້ນັດໃກ້ສຸດ ຢູ່ເທິງ */
const getMyQuotes = async (req, res) => {
    try {
        const viewer = await appViewerOf(req);
        const rows = await crm_1.default.findAll({
            where: await visibleWhere(viewer),
            include: [crmController_1.partnerInclude, crmController_1.ownerInclude, crmController_1.followerInclude, crmTeams_1.teamInclude, { association: "currency" }],
            order: [["quote_date", "DESC"], ["_uuid", "DESC"]],
        });
        const last = await (0, crmController_1.lastActivities)(rows.map((r) => r._uuid));
        res.status(200).json({ today: (0, workCalendar_1.todayLao)(), data: rows.map((r) => present(r, viewer, last.get(r._uuid))) });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error getting my quotations");
    }
};
exports.getMyQuotes = getMyQuotes;
/** GET /crm/me/quote/:id */
const getMyQuote = async (req, res) => {
    try {
        const viewer = await appViewerOf(req);
        const found = await loadMine(req, viewer);
        const row = await crm_1.default.findByPk(found._uuid, {
            include: [
                crmController_1.partnerInclude, crmController_1.ownerInclude, crmController_1.followerInclude, crmTeams_1.teamInclude, crmController_1.activitiesInclude, crmStages_1.stagesInclude,
                { association: "creator", attributes: ["user_uuid", "user_name"] },
                { association: "currency" },
            ],
        });
        res.status(200).json({ today: (0, workCalendar_1.todayLao)(), data: present(row, viewer) });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error getting my quotation");
    }
};
exports.getMyQuote = getMyQuote;
/** POST /crm/me/quote/:id/activity { kind, note?, outcome?, next_follow_up? } */
const addMyQuoteActivity = async (req, res) => {
    let viewer;
    try {
        viewer = await appViewerOf(req);
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error saving follow-up");
        return;
    }
    const t = await database_1.default.transaction();
    try {
        const row = await loadMine(req, viewer, t);
        // ເວລາຕິດຕາມ = ຕອນບັນທຶກ (app ບໍ່ບັນທຶກຍ້ອນຫຼັງ)
        const activity = await (0, crmController_1.recordActivity)(row, { ...req.body, happened_at: undefined }, authorOf(viewer), t);
        await t.commit();
        res.status(201).json({ data: { _uuid: activity._uuid }, message: "ບັນທຶກແລ້ວ" });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error saving follow-up");
    }
};
exports.addMyQuoteActivity = addMyQuoteActivity;
/** PUT /crm/me/quote/:id/status { action: won | lost, reason? } */
const changeMyQuoteStatus = async (req, res) => {
    let viewer;
    try {
        viewer = await appViewerOf(req);
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error closing quotation");
        return;
    }
    const t = await database_1.default.transaction();
    try {
        const action = String(req.body?.action ?? "");
        if (!APP_ACTIONS.includes(action))
            throw new crmController_1.CrmError("ຄຳສັ່ງບໍ່ຖືກຕ້ອງ");
        const row = await loadMine(req, viewer, t);
        if (!canClose(row, viewer))
            throw new crmController_1.CrmError("ປິດໃບໄດ້ສະເພາະຜູ້ຮັບຜິດຊອບ ຫຼື ຜູ້ສ້າງ", 403);
        const status = await (0, crmController_1.applyStatus)(row, { action, reason: req.body?.reason }, authorOf(viewer), t);
        await t.commit();
        res.status(200).json({ data: { _uuid: row._uuid, status }, message: action === "won" ? "ປິດໄດ້ແລ້ວ 🎉" : "ຍົກເລີກແລ້ວ" });
    }
    catch (error) {
        await (0, crmController_1.rollback)(t);
        (0, crmController_1.fail)(res, error, "Error closing quotation");
    }
};
exports.changeMyQuoteStatus = changeMyQuoteStatus;
/** GET /crm/me/quote/:id/file — ລິ້ງເຊັນຊົ່ວຄາວ (ແອັບເປີດໃນ browser / ແອັບ Excel ຂອງເຄື່ອງ) */
const getMyQuoteFileLink = async (req, res) => {
    try {
        const row = await loadMine(req, await appViewerOf(req));
        if (!row.file_name)
            throw new crmController_1.CrmError("ໃບນີ້ຍັງບໍ່ມີໄຟລ໌ Excel", 404);
        const name = `${row.quote_no} ${row.title}`.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 120);
        const token = jsonwebtoken_1.default.sign({ f: path_1.default.basename(row.file_name), n: name }, fileLinkSecret(), { algorithm: "HS256", expiresIn: FILE_LINK_TTL });
        res.status(200).json({ url: `/crm/file/open/${token}` });
    }
    catch (error) {
        (0, crmController_1.fail)(res, error, "Error creating quotation file link");
    }
};
exports.getMyQuoteFileLink = getMyQuoteFileLink;
/** GET /crm/file/open/:token — ບໍ່ຕ້ອງ login (ກວດລາຍເຊັນ + ອາຍຸ); ຊື່ໄຟລ໌ຢູ່ໃນ token ຈຶ່ງບໍ່ຕ້ອງຮູ້ບໍລິສັດ */
const openCrmFile = async (req, res) => {
    try {
        let claims;
        try {
            claims = jsonwebtoken_1.default.verify(req.params.token, fileLinkSecret(), { algorithms: ["HS256"] });
        }
        catch {
            res.status(401).json({ message: "ລິ້ງໝົດອາຍຸແລ້ວ — ກົດເປີດໄຟລ໌ໃນແອັບອີກຄັ້ງ" });
            return;
        }
        const filePath = path_1.default.join(crmController_1.CRM_FILE_DIR, path_1.default.basename(String(claims.f ?? "")));
        if (!claims.f || !fs_1.default.existsSync(filePath)) {
            res.status(404).json({ message: "ບໍ່ພົບໄຟລ໌" });
            return;
        }
        res.download(filePath, `${String(claims.n ?? "quotation")}.xlsx`);
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error opening quotation file");
    }
};
exports.openCrmFile = openCrmFile;
