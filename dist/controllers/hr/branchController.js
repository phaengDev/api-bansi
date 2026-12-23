"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveBranchScanQr = exports.getBranchScanQr = exports.deleteBranch = exports.updateBranch = exports.createBranch = exports.getBranchOptions = exports.getBranches = void 0;
const tenant_1 = require("../../utils/tenant");
const sequelize_1 = require("sequelize");
const branch_1 = __importDefault(require("../../models/branch"));
const district_1 = __importDefault(require("../../models/district"));
const employee_1 = __importDefault(require("../../models/employee"));
const attendance_1 = __importDefault(require("../../models/attendance"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const hrHelpers_1 = require("./hrHelpers");
const companyController_1 = require("./companyController");
const payrollController_1 = require("./payrollController");
const workCalendar_1 = require("./workCalendar");
const workInput_1 = require("./workInput");
const numbers_1 = require("../../queries/numbers");
/**
 * ສາຂາ (tbl_branch) — HR ເພີ່ມ / ແກ້ / ປິດ ເອງ: ລະຫັດ, ຊື່, ເບີໂທ, ທີ່ຢູ່, ຈຸດສະແກນ (ພິກັດ + ໄລຍະ + QR ຂອງສາຂາ)
 * ແລະ ເວລາເຮັດວຽກຂອງສາຂາ (ບໍ່ບັງຄັບ — ບໍ່ຕັ້ງ = ຕາມບໍລິສັດ). ສຳນັກງານໃຫຍ່ = ຂໍ້ມູນບໍລິສັດ (ບໍ່ຢູ່ໃນລາຍການນີ້).
 * ລະຫັດລັບຂອງ QR ບໍ່ອອກທາງລາຍການ — ອ່ານຜ່ານ GET /branch/scan-qr/:id
 */
/** ຫົວໜ້າສາຂາເຫັນສະເພາະສາຂາທີ່ຄຸມ (ສຳນັກງານໃຫຍ່ບໍ່ແມ່ນແຖວ — ໜ້າເວັບຮູ້ຈາກ GET /menu/main branches) */
const ownBranches = () => {
    const scope = (0, tenant_1.currentBranches)();
    return scope ? { _uuid: scope } : {};
};
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
const decimal = (value) => (value === null || value === undefined ? null : Number(value));
const days = (value) => (value === null ? null : String(value).split(",").filter((d) => d !== "").map(Number));
const present = (row, staff = 0) => {
    const { scan_token: _token, ...r } = row.get({ plain: true });
    return {
        ...r,
        latitude: decimal(r.latitude),
        longitude: decimal(r.longitude),
        days_off: days(r.days_off),
        has_qr: !!row.scan_token,
        /** ພະນັກງານທີ່ເຮັດວຽກຢູ່ສາຂານີ້ */
        staff,
    };
};
/** ພະນັກງານທີ່ຍັງເຮັດວຽກ ແຍກຕາມສາຂາ → Map(branch_id | 0 ສຳນັກງານໃຫຍ່, ຈຳນວນ) */
const staffCounts = async () => {
    const rows = await employee_1.default.findAll({
        where: { work_status: workCalendar_1.WORKING },
        attributes: ["branch_id", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("_uuid")), "total"]],
        group: ["branch_id"],
        raw: true,
    });
    return new Map(rows.map((r) => [Number(r.branch_id) || 0, Number(r.total) || 0]));
};
/** GET /branch/fetch — ທຸກສາຂາ (ລວມທີ່ປິດ) + ຈຳນວນພະນັກງານ; head_office = ຈຳນວນຄົນທີ່ຢູ່ສຳນັກງານໃຫຍ່ */
const getBranches = async (_req, res) => {
    try {
        const [rows, counts] = await Promise.all([
            branch_1.default.findAll({ where: ownBranches(), include: [hrHelpers_1.districtInclude], order: [["sort", "ASC"], ["_uuid", "ASC"]] }),
            staffCounts(),
        ]);
        res.status(200).json({ data: rows.map((r) => present(r, counts.get(r._uuid) ?? 0)), head_office: { staff: counts.get(0) ?? 0 } });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting branches");
    }
};
exports.getBranches = getBranches;
/** GET /branch/option — ສາຂາທີ່ເປີດຢູ່ (ຕົວເລືອກໃນຟອມພະນັກງານ / ຕົວກັ່ນ) */
const getBranchOptions = async (_req, res) => {
    try {
        const rows = await branch_1.default.findAll({
            where: ownBranches(),
            attributes: ["_uuid", "branch_code", "name", "status"],
            order: [["sort", "ASC"], ["_uuid", "ASC"]],
        });
        res.status(200).json({ data: rows });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting branch options");
    }
};
exports.getBranchOptions = getBranchOptions;
/** ລະຫັດສາຂາຖັດໄປ BR-01, BR-02 … */
const nextCode = () => (0, numbers_1.nextNumber)(branch_1.default, "branch_code", "BR-", 2);
const parseInput = async (body, existing) => {
    const name = text(body.name, 150);
    if (!name)
        return { error: "ກະລຸນາປ້ອນຊື່ສາຂາ" };
    const code = text(body.branch_code, 20) ?? existing?.branch_code ?? (await nextCode());
    const taken = await branch_1.default.findOne({ where: { branch_code: code, ...(existing ? { _uuid: { [sequelize_1.Op.ne]: existing._uuid } } : {}) } });
    if (taken)
        return { error: `ລະຫັດສາຂາ ${code} ມີແລ້ວ` };
    const districtId = Number(body.district_id) || null;
    if (districtId && !(await district_1.default.findByPk(districtId)))
        return { error: "ບໍ່ພົບເມືອງທີ່ເລືອກ" };
    const location = (0, workInput_1.parseLocation)(body);
    if ((0, workInput_1.failed)(location))
        return location;
    const radius = (0, workInput_1.parseRadius)(body.scan_radius ?? 50);
    if ((0, workInput_1.failed)(radius))
        return radius;
    // ເວລາຂອງສາຂາ: own_hours = 1 ຕັ້ງເອງ (ເຂົ້າ-ອອກ + ພັກທ່ຽງ), ອື່ນ = ຕາມບໍລິສັດ
    let hours = { work_start: null, work_end: null, break_start: null, break_end: null };
    if (Number(body.own_hours) === 1) {
        const parsed = (0, workInput_1.parseHours)(body);
        if ((0, workInput_1.failed)(parsed))
            return parsed;
        const lunch = (0, workInput_1.parseBreak)(body, parsed.work_start, parsed.work_end) ?? { break_start: null, break_end: null };
        if ((0, workInput_1.failed)(lunch))
            return lunch;
        hours = { ...parsed, ...lunch };
    }
    // ວັນພັກປະຈຳອາທິດ: own_days_off = 1 ຕັ້ງເອງ, ອື່ນ = ຕາມບໍລິສັດ (null)
    let daysOff = null;
    if (Number(body.own_days_off) === 1) {
        const parsed = (0, workInput_1.parseDaysOff)(body.days_off);
        if ((0, workInput_1.failed)(parsed))
            return parsed;
        daysOff = parsed.join(",");
    }
    return {
        branch_code: code,
        name,
        phone: text(body.phone, 30),
        district_id: districtId,
        village: text(body.village, 150),
        ...location,
        scan_radius: radius,
        ...hours,
        days_off: daysOff,
        sort: Number.isInteger(Number(body.sort)) ? Number(body.sort) : existing?.sort ?? 0,
        status: body.status === undefined ? existing?.status ?? 1 : Number(body.status) === 0 ? 0 : 1,
    };
};
/** ແຖວເດີມໃນຮູບແບບດຽວກັບ body — PUT ທີ່ສົ່ງມາບາງຊ່ອງ (ເຊັ່ນ ສະວິດ ເປີດ/ປິດ ສົ່ງແຕ່ status) ບໍ່ແຕະຊ່ອງອື່ນ */
const bodyOf = (row) => ({
    branch_code: row.branch_code,
    name: row.name,
    phone: row.phone,
    district_id: row.district_id,
    village: row.village,
    latitude: row.latitude,
    longitude: row.longitude,
    scan_radius: row.scan_radius,
    own_hours: row.work_start && row.work_end ? 1 : 0,
    work_start: row.work_start,
    work_end: row.work_end,
    break_start: row.break_start ?? "",
    break_end: row.break_end ?? "",
    own_days_off: row.days_off === null ? 0 : 1,
    days_off: row.days_off ?? "",
    sort: row.sort,
    status: row.status,
});
const sameHours = (a, b) => ["work_start", "work_end", "break_start", "break_end", "days_off"].every((k) => (a[k] ?? null) === (b[k] ?? null));
/** POST /branch/create — ສ້າງ QR ໃຫ້ເລີຍ */
const createBranch = async (req, res) => {
    try {
        const input = await parseInput(req.body || {}, null);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        const row = await branch_1.default.create({ ...input, scan_token: (0, companyController_1.newToken)(), scan_token_at: new Date(), createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null });
        res.status(200).json({ message: "Successfully created branch", data: present(row) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating branch");
    }
};
exports.createBranch = createBranch;
/** PUT /branch/:id — ເວລາ / ວັນພັກປ່ຽນ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ */
const updateBranch = async (req, res) => {
    try {
        const row = await branch_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບສາຂາ" });
            return;
        }
        const input = await parseInput({ ...bodyOf(row), ...(req.body || {}) }, row);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        const hoursChanged = !sameHours(input, row);
        await row.update({ ...input, updatedAt: new Date() });
        if (hoursChanged) {
            const staff = await employee_1.default.findAll({ where: { branch_id: row._uuid }, attributes: ["_uuid"], raw: true });
            if (staff.length)
                await (0, payrollController_1.syncDraftPayrolls)(staff.map((e) => Number(e._uuid)));
        }
        res.status(200).json({ message: "Successfully updated branch", data: present(row) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating branch");
    }
};
exports.updateBranch = updateBranch;
/**
 * DELETE /branch/:id — ລຶບໄດ້ສະເພາະສາຂາທີ່ບໍ່ມີພະນັກງານ ແລະ ບໍ່ເຄີຍມີການສະແກນ (ຖ້າມີ ໃຫ້ປິດແທນ — ປະຫວັດຍັງອ້າງເຖິງໄດ້)
 */
const deleteBranch = async (req, res) => {
    try {
        const row = await branch_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບສາຂາ" });
            return;
        }
        const [staff, scans] = await Promise.all([
            employee_1.default.count({ where: { branch_id: row._uuid } }),
            attendance_1.default.count({ where: { [sequelize_1.Op.or]: [{ in_branch_id: row._uuid }, { out_branch_id: row._uuid }] } }),
        ]);
        if (staff || scans) {
            res.status(400).json({
                message: staff
                    ? `ສາຂານີ້ມີພະນັກງານ ${staff} ຄົນ — ຍ້າຍພະນັກງານອອກກ່ອນ ຫຼື ປິດສາຂາແທນ`
                    : "ສາຂານີ້ມີປະຫວັດການສະແກນແລ້ວ — ລຶບບໍ່ໄດ້ (ປິດສາຂາແທນ)",
            });
            return;
        }
        await row.destroy();
        res.status(200).json({ message: "Successfully deleted branch" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting branch");
    }
};
exports.deleteBranch = deleteBranch;
const presentQr = (row) => ({
    payload: row.scan_token ? (0, companyController_1.qrPayload)(row.scan_token) : null,
    require_qr: Number(row.scan_require_qr) === 1,
    token_at: row.scan_token_at,
});
/** GET /branch/scan-qr/:id (HR) — ຂໍ້ຄວາມຂອງ QR ສາຂາ + ຕ້ອງສະແກນ QR ຫຼືບໍ່; ຍັງບໍ່ມີ = ສ້າງໃຫ້ເລີຍ */
const getBranchScanQr = async (req, res) => {
    try {
        const row = await branch_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບສາຂາ" });
            return;
        }
        if (!row.scan_token)
            await row.update({ scan_token: (0, companyController_1.newToken)(), scan_token_at: new Date() });
        res.status(200).json({ data: presentQr(row) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting branch scan QR");
    }
};
exports.getBranchScanQr = getBranchScanQr;
/** PUT /branch/scan-qr/:id { regenerate?: 1, require_qr?: 0 | 1 } (HR) — ສ້າງ QR ໃໝ່ / ບັງຄັບສະແກນ QR ຂອງສາຂານີ້ */
const saveBranchScanQr = async (req, res) => {
    try {
        const row = await branch_1.default.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບສາຂາ" });
            return;
        }
        const body = req.body || {};
        const patch = {};
        if (Number(body.regenerate) === 1 || !row.scan_token)
            Object.assign(patch, { scan_token: (0, companyController_1.newToken)(), scan_token_at: new Date() });
        if (body.require_qr !== undefined)
            patch.scan_require_qr = Number(body.require_qr) === 1 || body.require_qr === true ? 1 : 0;
        await row.update({ ...patch, updatedAt: new Date() });
        res.status(200).json({ message: "Successfully saved branch scan QR", data: presentQr(row) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving branch scan QR");
    }
};
exports.saveBranchScanQr = saveBranchScanQr;
