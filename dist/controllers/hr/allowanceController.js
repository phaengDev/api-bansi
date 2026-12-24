"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteEmployeeAllowance = exports.endEmployeeAllowance = exports.saveEmployeeAllowance = exports.getAllowanceOverview = exports.getEmployeeAllowances = exports.deleteAllowanceType = exports.updateAllowanceType = exports.createAllowanceType = exports.getAllowanceTypes = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const allowance_1 = require("../../models/allowance");
const employee_1 = __importDefault(require("../../models/employee"));
const position_1 = __importDefault(require("../../models/position"));
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const payrollController_1 = require("./payrollController");
const payCycle_1 = require("./payCycle");
const payTerms_1 = require("./payTerms");
const payCurrency_1 = require("./payCurrency");
const payrollRules_1 = require("./payrollRules");
const workCalendar_1 = require("./workCalendar");
const hrHelpers_1 = require("./hrHelpers");
/**
 * ເງິນອຸດໜູນ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ — routes ໃສ່ requireSalaryAccess):
 * - ປະເພດ + ຈຳນວນຕາມຕຳແໜ່ງ: GET /allowance/type/fetch, POST /allowance/type/create, PUT /allowance/type/:id, DELETE /allowance/type/:id
 * - ລາຍຄົນ (ມີວັນເລີ່ມມີຜົນ): GET /allowance/employee/:id, POST /allowance/employee/:id, PUT /allowance/employee/end/:id, DELETE /allowance/employee/row/:id
 * ທຸກການປ່ຽນ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່; ເດືອນທີ່ຈ່າຍແລ້ວປ່ຽນບໍ່ໄດ້
 */
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
/** ຈຳນວນເງິນ (2 ທົດສະນິຍົມ — ຄົນທີ່ຮັບໂດລາ / ບາດ ມີເສດສະຕາງໄດ້) */
const money = (value) => Math.round((Number(value) || 0) * 100) / 100;
const dayText = (date) => (0, moment_1.default)(date).format("DD/MM/YYYY");
/** ເງິນເດືອນທີ່ສົ່ງ/ຈ່າຍແລ້ວຫຼ້າສຸດ ພ້ອມຮອບ (ວັນຕັດຮອບ — payCycle) — ວັນທີມີຜົນຕ້ອງຢູ່ຫຼັງວັນສິ້ນຮອບ */
const lastPaidPeriod = () => (0, payCycle_1.lastLockedCycle)();
const paidMessage = (paid) => `ເງິນເດືອນເດືອນ ${(0, moment_1.default)(`${paid.period}-01`).format("MM/YYYY")} (ຮອດ ${dayText(paid.end)}) ຈ່າຍ ຫຼື ສົ່ງໃຫ້ບັນຊີແລ້ວ — ວັນທີມີຜົນຕ້ອງຢູ່ຫຼັງວັນນັ້ນ`;
// ================= ປະເພດ
const presentType = (row, amounts, used = 0) => ({
    ...row.get({ plain: true }),
    positions: amounts.filter((a) => a.type_id === row._uuid).map((a) => ({ position_id: a.position_id, amount: Number(a.amount) || 0 })),
    /** ຄົນທີ່ມີຈຳນວນລາຍຄົນຂອງປະເພດນີ້ (ທຸກຊ່ວງ) */
    used,
});
/** GET /allowance/type/fetch — ທຸກປະເພດ (ລວມທີ່ປິດ) + ຈຳນວນຕາມຕຳແໜ່ງ */
const getAllowanceTypes = async (_req, res) => {
    try {
        const [rows, amounts, personal] = await Promise.all([
            allowance_1.AllowanceType.findAll({ order: [["sort", "ASC"], ["_uuid", "ASC"]] }),
            allowance_1.PositionAllowance.findAll(),
            allowance_1.EmployeeAllowance.findAll({ attributes: ["type_id", "employee_id"], raw: true }),
        ]);
        const used = new Map();
        for (const p of personal) {
            if (!used.has(Number(p.type_id)))
                used.set(Number(p.type_id), new Set());
            used.get(Number(p.type_id)).add(Number(p.employee_id));
        }
        res.status(200).json({ data: rows.map((r) => presentType(r, amounts, used.get(r._uuid)?.size ?? 0)) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting allowance types");
    }
};
exports.getAllowanceTypes = getAllowanceTypes;
const parseType = async (body, existing) => {
    const name = text(body.name ?? existing?.name, 100);
    if (!name)
        return { error: "ກະລຸນາປ້ອນຊື່ເງິນອຸດໜູນ" };
    const taken = await allowance_1.AllowanceType.findOne({ where: { name, ...(existing ? { _uuid: { [sequelize_1.Op.ne]: existing._uuid } } : {}) } });
    if (taken)
        return { error: `ມີ "${name}" ແລ້ວ` };
    const basis = Number(body.basis ?? existing?.basis ?? allowance_1.ALLOWANCE_MONTHLY);
    if (![allowance_1.ALLOWANCE_MONTHLY, allowance_1.ALLOWANCE_PER_DAY].includes(basis))
        return { error: "ວິທີຄິດບໍ່ຖືກຕ້ອງ" };
    const flag = (key) => (body[key] === undefined ? Number(existing?.[key] ?? 1) : Number(body[key]) === 1 || body[key] === true ? 1 : 0);
    // ຈຳນວນຕາມຕຳແໜ່ງ — ບໍ່ສົ່ງມາ = ບໍ່ແຕະ; 0 / ວ່າງ = ຕຳແໜ່ງນັ້ນບໍ່ໄດ້ຮັບ
    let positions = null;
    if (Array.isArray(body.positions)) {
        positions = new Map();
        const ids = new Set((await position_1.default.findAll({ attributes: ["_uuid"], raw: true })).map((p) => Number(p._uuid)));
        for (const item of body.positions) {
            const id = Number(item?.position_id);
            const amount = money(item?.amount);
            if (!ids.has(id))
                return { error: "ບໍ່ພົບຕຳແໜ່ງ" };
            if (amount < 0)
                return { error: "ຈຳນວນເງິນຕ້ອງບໍ່ຕິດລົບ" };
            if (amount > 0)
                positions.set(id, amount);
        }
    }
    return {
        values: {
            name,
            basis,
            taxable: flag("taxable"),
            in_sso: flag("in_sso"),
            sort: Number.isInteger(Number(body.sort)) ? Number(body.sort) : existing?.sort ?? 0,
            status: body.status === undefined ? existing?.status ?? 1 : Number(body.status) === 0 ? 0 : 1,
        },
        positions,
    };
};
/** ແທນຈຳນວນຕາມຕຳແໜ່ງທັງໝົດຂອງປະເພດ */
const savePositions = async (typeId, positions) => {
    if (!positions)
        return;
    await allowance_1.PositionAllowance.destroy({ where: { type_id: typeId } });
    if (positions.size)
        await allowance_1.PositionAllowance.bulkCreate([...positions].map(([position_id, amount]) => ({ position_id, type_id: typeId, amount })));
};
/** POST /allowance/type/create */
const createAllowanceType = async (req, res) => {
    try {
        const input = await parseType(req.body || {}, null);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        const row = await allowance_1.AllowanceType.create({ ...input.values, createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null });
        await savePositions(row._uuid, input.positions);
        await (0, payrollController_1.syncDraftPayrolls)();
        res.status(200).json({ message: "Successfully created allowance type", data: presentType(row, await allowance_1.PositionAllowance.findAll({ where: { type_id: row._uuid } })) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error creating allowance type");
    }
};
exports.createAllowanceType = createAllowanceType;
/** PUT /allowance/type/:id — ສົ່ງບາງຊ່ອງກໍ່ໄດ້ (ເຊັ່ນ ສະວິດ status) */
const updateAllowanceType = async (req, res) => {
    try {
        const row = await allowance_1.AllowanceType.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບປະເພດເງິນອຸດໜູນ" });
            return;
        }
        const input = await parseType(req.body || {}, row);
        if ("error" in input) {
            res.status(400).json({ message: input.error });
            return;
        }
        await row.update({ ...input.values, updatedAt: new Date() });
        await savePositions(row._uuid, input.positions);
        await (0, payrollController_1.syncDraftPayrolls)();
        res.status(200).json({ message: "Successfully updated allowance type", data: presentType(row, await allowance_1.PositionAllowance.findAll({ where: { type_id: row._uuid } })) });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating allowance type");
    }
};
exports.updateAllowanceType = updateAllowanceType;
/** DELETE /allowance/type/:id — ລຶບໄດ້ສະເພາະປະເພດທີ່ບໍ່ມີຈຳນວນລາຍຄົນ (ມີແລ້ວ = ປິດແທນ) */
const deleteAllowanceType = async (req, res) => {
    try {
        const row = await allowance_1.AllowanceType.findByPk((0, bansiHelpers_1.decodeId)(req));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບປະເພດເງິນອຸດໜູນ" });
            return;
        }
        if (await allowance_1.EmployeeAllowance.count({ where: { type_id: row._uuid } })) {
            res.status(400).json({ message: "ປະເພດນີ້ມີພະນັກງານໃຊ້ຢູ່ — ລຶບບໍ່ໄດ້ (ປິດແທນ)" });
            return;
        }
        await allowance_1.PositionAllowance.destroy({ where: { type_id: row._uuid } });
        await row.destroy();
        await (0, payrollController_1.syncDraftPayrolls)();
        res.status(200).json({ message: "Successfully deleted allowance type" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting allowance type");
    }
};
exports.deleteAllowanceType = deleteAllowanceType;
// ================= ລາຍຄົນ
/**
 * GET /allowance/employee/:id — ເງິນອຸດໜູນທີ່ໃຊ້ຢູ່ມື້ນີ້ (ຕຳແໜ່ງ + ລາຍຄົນ, ສະກຸນປັດຈຸບັນ) ແລະ ປະຫວັດແຖວລາຍຄົນ (ແຕ່ລະແຖວມີສະກຸນຂອງມັນ)
 * + currency / currency_change ຂອງຄົນ (ຈຳນວນຕາມຕຳແໜ່ງ ສະເພາະຄົນທີ່ຮັບສະກຸນຂອງບໍລິສັດ)
 */
const getEmployeeAllowances = async (req, res) => {
    try {
        const employee = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)), { attributes: ["_uuid", "position_id", "currency_id"] });
        if (!employee) {
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        const today = (0, workCalendar_1.todayLao)();
        const [ctx, rows, types, info, fxOf] = await Promise.all([
            (0, payTerms_1.loadAllowanceContext)([employee._uuid], today, today),
            allowance_1.EmployeeAllowance.findAll({ where: { employee_id: employee._uuid }, order: [["start_date", "DESC"], ["_uuid", "DESC"]] }),
            allowance_1.AllowanceType.findAll({ attributes: ["_uuid", "name", "basis", "status"] }),
            (0, payTerms_1.payCurrencyInfo)(employee),
            (0, payrollRules_1.payFxOfCompany)(),
        ]);
        const typeOf = new Map(types.map((t) => [t._uuid, t]));
        const key = ctx.currency.keyOf(employee.currency_id);
        const current = [...(0, payTerms_1.allowancesAt)(ctx, employee._uuid, employee.position_id, today, key)].map(([typeId, item]) => ({
            type_id: typeId,
            name: typeOf.get(typeId)?.name ?? "",
            basis: Number(typeOf.get(typeId)?.basis ?? allowance_1.ALLOWANCE_MONTHLY),
            amount: item.amount,
            source: item.source,
        }));
        res.status(200).json({
            ...info,
            current,
            history: rows.map((r) => ({
                ...r.get({ plain: true }),
                amount: Number(r.amount) || 0,
                name: typeOf.get(r.type_id)?.name ?? "",
                basis: Number(typeOf.get(r.type_id)?.basis ?? allowance_1.ALLOWANCE_MONTHLY),
                currency: (0, payCurrency_1.fxJson)(fxOf(r.currency_id)),
            })),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting employee allowances");
    }
};
exports.getEmployeeAllowances = getEmployeeAllowances;
/**
 * GET /allowance/overview — ພະນັກງານທີ່ເຮັດວຽກຢູ່ ແລະ ເງິນອຸດໜູນທີ່ໃຊ້ຢູ່ມື້ນີ້ຂອງແຕ່ລະຄົນ (ຕາຕະລາງ ຄົນ × ປະເພດ):
 * amounts = { type_id: { amount, source } } — source "position" = ຕາມຕຳແໜ່ງ, "personal" = ລາຍຄົນ;
 * currency = ສະກຸນເງິນເດືອນຂອງຄົນ (ຄົນທີ່ຮັບສະກຸນອື່ນ ບໍ່ໄດ້ຈຳນວນຕາມຕຳແໜ່ງ — ສະເພາະລາຍຄົນ), currency_change = ປ່ຽນສະກຸນທີ່ລໍວັນມີຜົນ
 */
const getAllowanceOverview = async (_req, res) => {
    try {
        const today = (0, workCalendar_1.todayLao)();
        const employees = await employee_1.default.findAll({
            where: { work_status: 1 },
            attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "position_id", "department_id", "branch_id", "currency_id"],
            include: [{ model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] }],
            order: [["emp_code", "ASC"]],
        });
        const [ctx, infos] = await Promise.all([(0, payTerms_1.loadAllowanceContext)(employees.map((e) => e._uuid), today, today), (0, payTerms_1.payCurrencyInfos)(employees)]);
        res.status(200).json({
            today,
            data: employees.map((e) => ({
                _uuid: e._uuid,
                emp_code: e.emp_code,
                first_name: e.first_name,
                last_name: e.last_name,
                profile_url: (0, hrHelpers_1.profileUrl)(e.profile),
                department_id: e.department_id,
                branch_id: e.branch_id,
                position: e.position ?? null,
                ...infos.get(e._uuid),
                amounts: Object.fromEntries([...(0, payTerms_1.allowancesAt)(ctx, e._uuid, e.position_id, today, ctx.currency.keyOf(e.currency_id))].map(([typeId, item]) => [typeId, item])),
            })),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting allowance overview");
    }
};
exports.getAllowanceOverview = getAllowanceOverview;
/**
 * POST /allowance/employee/:id { type_id, amount, start_date, note? } — ຕັ້ງ / ປ່ຽນຈຳນວນລາຍຄົນຕັ້ງແຕ່ວັນທີ start_date:
 * ແຖວທີ່ໃຊ້ຢູ່ຂອງປະເພດນັ້ນຖືກປິດ (end = ມື້ກ່ອນ), ເລີ່ມມື້ດຽວກັນ = ແທນຈຳນວນ. amount 0 = ບໍ່ໄດ້ຮັບ (ທັບຈຳນວນຂອງຕຳແໜ່ງ)
 */
const saveEmployeeAllowance = async (req, res) => {
    try {
        const body = req.body || {};
        const fail = (message) => res.status(400).json({ message });
        const employee = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)), { attributes: ["_uuid", "start_date", "currency_id"] });
        if (!employee)
            return fail("ບໍ່ພົບພະນັກງານ");
        const type = await allowance_1.AllowanceType.findByPk(Number(body.type_id));
        if (!type)
            return fail("ກະລຸນາເລືອກປະເພດເງິນອຸດໜູນ");
        const amount = money(body.amount);
        if (amount < 0)
            return fail("ຈຳນວນເງິນຕ້ອງບໍ່ຕິດລົບ");
        const start = (0, bansiHelpers_1.toDateOnly)(body.start_date);
        if (!start)
            return fail("ກະລຸນາເລືອກວັນທີເລີ່ມມີຜົນ");
        const paid = await lastPaidPeriod();
        if (paid && start <= paid.end)
            return fail(paidMessage(paid));
        const rows = await allowance_1.EmployeeAllowance.findAll({ where: { employee_id: employee._uuid, type_id: type._uuid }, order: [["start_date", "ASC"]] });
        if (rows.some((r) => String(r.start_date) > start))
            return fail("ມີຈຳນວນທີ່ເລີ່ມຫຼັງວັນທີນີ້ແລ້ວ — ລຶບອັນນັ້ນກ່ອນ");
        // ຈຳນວນເປັນສະກຸນເງິນເດືອນຂອງຄົນນີ້ໃນວັນເລີ່ມ
        const currencyId = await (0, payTerms_1.rowCurrencyAt)(employee, start);
        const t = await allowance_1.EmployeeAllowance.sequelize.transaction();
        try {
            const sameDay = rows.find((r) => String(r.start_date) === start);
            if (sameDay) {
                await sameDay.update({ amount, currency_id: currencyId, end_date: null, note: text(body.note, 255), updatedAt: new Date() }, { transaction: t });
            }
            else {
                // ປິດແຖວທີ່ຍັງໃຊ້ຢູ່ ໃນມື້ກ່ອນວັນມີຜົນ
                const dayBefore = (0, moment_1.default)(start).subtract(1, "day").format("YYYY-MM-DD");
                for (const r of rows) {
                    if (!r.end_date || String(r.end_date) >= start)
                        await r.update({ end_date: dayBefore, updatedAt: new Date() }, { transaction: t });
                }
                await allowance_1.EmployeeAllowance.create({
                    employee_id: employee._uuid, type_id: type._uuid, amount, currency_id: currencyId, start_date: start, end_date: null,
                    note: text(body.note, 255), createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
                }, { transaction: t });
            }
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        await (0, payrollController_1.syncDraftPayrolls)([employee._uuid]);
        res.status(200).json({ message: "Successfully saved employee allowance" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving employee allowance");
    }
};
exports.saveEmployeeAllowance = saveEmployeeAllowance;
/** PUT /allowance/employee/end/:id { end_date } — ຢຸດຈ່າຍ (ແຖວລາຍຄົນ) ຫຼັງວັນທີ end_date */
const endEmployeeAllowance = async (req, res) => {
    try {
        const row = await allowance_1.EmployeeAllowance.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        const end = (0, bansiHelpers_1.toDateOnly)(req.body?.end_date);
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບເງິນອຸດໜູນ" });
            return;
        }
        if (!end || end < String(row.start_date)) {
            res.status(400).json({ message: `ວັນທີສິ້ນສຸດຕ້ອງບໍ່ກ່ອນ ${dayText(String(row.start_date))}` });
            return;
        }
        const paid = await lastPaidPeriod();
        if (paid && end < paid.start) {
            res.status(400).json({ message: paidMessage(paid) });
            return;
        }
        await row.update({ end_date: end, updatedAt: new Date() });
        await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
        res.status(200).json({ message: "Successfully ended employee allowance" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error ending employee allowance");
    }
};
exports.endEmployeeAllowance = endEmployeeAllowance;
/** DELETE /allowance/employee/row/:id — ລຶບແຖວທີ່ຍັງບໍ່ເຄີຍເຂົ້າເງິນເດືອນທີ່ຈ່າຍແລ້ວ (ແຖວກ່ອນໜ້າກັບມາໃຊ້ຕໍ່) */
const deleteEmployeeAllowance = async (req, res) => {
    try {
        const row = await allowance_1.EmployeeAllowance.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບເງິນອຸດໜູນ" });
            return;
        }
        const paid = await lastPaidPeriod();
        if (paid && String(row.start_date) <= paid.end) {
            res.status(400).json({ message: "ເງິນອຸດໜູນນີ້ເຂົ້າເງິນເດືອນທີ່ຈ່າຍແລ້ວ — ລຶບບໍ່ໄດ້ (ໃຫ້ຕັ້ງວັນສິ້ນສຸດແທນ)" });
            return;
        }
        const t = await allowance_1.EmployeeAllowance.sequelize.transaction();
        try {
            // ແຖວກ່ອນໜ້າ (ທີ່ຖືກປິດຍ້ອນແຖວນີ້) ກັບມາໃຊ້ຕໍ່
            const dayBefore = (0, moment_1.default)(String(row.start_date)).subtract(1, "day").format("YYYY-MM-DD");
            const previous = await allowance_1.EmployeeAllowance.findOne({
                where: { employee_id: row.employee_id, type_id: row.type_id, end_date: dayBefore },
                transaction: t,
            });
            if (previous)
                await previous.update({ end_date: row.end_date, updatedAt: new Date() }, { transaction: t });
            await row.destroy({ transaction: t });
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
        res.status(200).json({ message: "Successfully deleted employee allowance" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting employee allowance");
    }
};
exports.deleteEmployeeAllowance = deleteEmployeeAllowance;
