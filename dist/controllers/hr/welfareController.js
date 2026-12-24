"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteEmployeeWelfare = exports.endEmployeeWelfare = exports.saveEmployeeWelfare = exports.getEmployeeWelfare = exports.getMyWelfare = exports.getWelfareOverview = exports.getWelfareItems = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const welfare_1 = require("../../models/welfare");
const employee_1 = __importDefault(require("../../models/employee"));
const position_1 = __importDefault(require("../../models/position"));
const loanSchedule_1 = require("../../utils/loanSchedule");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const payrollController_1 = require("./payrollController");
const payCycle_1 = require("./payCycle");
const payTerms_1 = require("./payTerms");
const payCurrency_1 = require("./payCurrency");
const payrollRules_1 = require("./payrollRules");
const workCalendar_1 = require("./workCalendar");
const hrHelpers_1 = require("./hrHelpers");
const attendanceController_1 = require("./attendanceController");
/**
 * ສະຫວັດດີການ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ — routes ໃສ່ requireSalaryAccess). ລາຍການມາຈາກເຈົ້າຂອງລະບົບ (tbl_welfare_item),
 * ບໍລິສັດພຽງຕັ້ງຍອດຕໍ່ເດືອນໃຫ້ແຕ່ລະຄົນ:
 * - GET /welfare/item/fetch, GET /welfare/overview (ຕາຕະລາງ ຄົນ × ລາຍການ)
 * - GET /welfare/employee/:id, POST /welfare/employee/:id, PUT /welfare/employee/end/:id, DELETE /welfare/employee/row/:id
 * ທຸກການປ່ຽນ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່; ເດືອນທີ່ຈ່າຍ/ສົ່ງແລ້ວປ່ຽນບໍ່ໄດ້
 * ຍົກເວັ້ນ GET /welfare/me — ຂອງຕົນເອງ (app ມືຖື), ບໍ່ຕ້ອງມີສິດເມນູເງິນເດືອນ
 */
const text = (value, max) => String(value ?? "").trim().slice(0, max) || null;
const dayText = (date) => (0, moment_1.default)(date).format("DD/MM/YYYY");
const dayBeforeOf = (date) => (0, moment_1.default)(date).subtract(1, "day").format("YYYY-MM-DD");
const paidMessage = (paid) => `ເງິນເດືອນເດືອນ ${(0, moment_1.default)(`${paid.period}-01`).format("MM/YYYY")} (ຮອດ ${dayText(paid.end)}) ຈ່າຍ ຫຼື ສົ່ງໃຫ້ບັນຊີແລ້ວ — ວັນທີຕ້ອງຢູ່ຫຼັງວັນນັ້ນ`;
const ITEM_ATTRIBUTES = ["_uuid", "name_la", "name_en", "name_cn", "grp", "taxable", "in_sso", "sort"];
/** ລາຍການທີ່ເປີດໃຊ້ ຕາມລຳດັບ */
const activeItems = () => welfare_1.WelfareItem.findAll({ where: { status: 1 }, attributes: ITEM_ATTRIBUTES, order: [["sort", "ASC"], ["_uuid", "ASC"]] });
/** ລາຍການດຽວກັນ ຫຼື ກຸ່ມດຽວກັນ (ໄດ້ອັນດຽວ) — ໃຊ້ຕອນປິດ / ເອົາແຖວກ່ອນໜ້າຄືນ */
const siblingIds = async (item) => item.grp ? (await welfare_1.WelfareItem.findAll({ where: { grp: item.grp }, attributes: ["_uuid"], raw: true })).map((x) => Number(x._uuid)) : [item._uuid];
/** GET /welfare/item/fetch — ລາຍການທີ່ເປີດໃຊ້ (ທົ່ວລະບົບ) */
const getWelfareItems = async (_req, res) => {
    try {
        res.status(200).json({ data: await activeItems() });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting welfare items");
    }
};
exports.getWelfareItems = getWelfareItems;
/**
 * GET /welfare/overview — ພະນັກງານທີ່ເຮັດວຽກຢູ່ ແລະ ສະຫວັດດີການທີ່ໃຊ້ຢູ່ມື້ນີ້ຂອງແຕ່ລະຄົນ:
 * amounts = { item_id: { amount ຕໍ່ເດືອນ, row_id, start_date, end_date } } (ບໍ່ມີ = ບໍ່ໄດ້ຮັບ) + ລາຍການທີ່ເປີດໃຊ້;
 * currency = ສະກຸນເງິນເດືອນຂອງຄົນ (ຍອດເປັນສະກຸນນີ້ — ສະເພາະແຖວສະກຸນນີ້), currency_change = ປ່ຽນສະກຸນທີ່ລໍວັນມີຜົນ (ຟອມ)
 */
const getWelfareOverview = async (_req, res) => {
    try {
        const today = (0, workCalendar_1.todayLao)();
        const [employees, items] = await Promise.all([
            employee_1.default.findAll({
                where: { work_status: 1 },
                attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "position_id", "department_id", "branch_id", "currency_id"],
                include: [{ model: position_1.default, as: "position", attributes: ["_uuid", "position_name"] }],
                order: [["emp_code", "ASC"]],
            }),
            activeItems(),
        ]);
        const [ctx, infos] = await Promise.all([(0, payTerms_1.loadAllowanceContext)(employees.map((e) => e._uuid), today, today), (0, payTerms_1.payCurrencyInfos)(employees)]);
        res.status(200).json({
            today,
            items,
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
                amounts: Object.fromEntries((0, payTerms_1.welfareAt)(ctx, e._uuid, today, ctx.currency.keyOf(e.currency_id))),
            })),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting welfare overview");
    }
};
exports.getWelfareOverview = getWelfareOverview;
/**
 * GET /welfare/me — ສະຫວັດດີການຂອງຕົນເອງ (ໜ້າໂປຣໄຟລ໌ app ມືຖື), ເບິ່ງຢ່າງດຽວ:
 * current = ທີ່ໃຊ້ຢູ່ມື້ນີ້ ຄືທີ່ເຂົ້າໃບເງິນເດືອນ (ສະກຸນເງິນເດືອນປັດຈຸບັນ, ກຸ່ມດຽວກັນໄດ້ອັນດຽວ);
 * upcoming = ແຖວທີ່ HR ຕັ້ງໄວ້ລ່ວງໜ້າ (ເລີ່ມຫຼັງມື້ນີ້ — ເຊັ່ນ ປ່ຽນຍອດເດືອນໜ້າ);
 * ແຕ່ລະແຖວ = { item_id, name_la, name_en, name_cn, taxable, in_sso, amount ຕໍ່ເດືອນ, start_date, end_date, currency }
 */
const getMyWelfare = async (req, res) => {
    try {
        const self = await (0, attendanceController_1.selfEmployee)(req, []);
        if ("code" in self) {
            res.status(self.code).json({ message: self.message });
            return;
        }
        const employee = self.employee;
        const today = (0, workCalendar_1.todayLao)();
        const [ctx, later, fxOf] = await Promise.all([
            (0, payTerms_1.loadAllowanceContext)([employee._uuid], today, today),
            welfare_1.EmployeeWelfare.findAll({
                where: { employee_id: employee._uuid, start_date: { [sequelize_1.Op.gt]: today } },
                order: [["start_date", "ASC"], ["_uuid", "ASC"]],
            }),
            (0, payrollRules_1.payFxOfCompany)(),
        ]);
        // ctx.welfareItems = ລາຍການທີ່ເປີດ ຕາມລຳດັບ sort — ລາຍການທີ່ປິດແລ້ວ ບໍ່ສະແດງ (ບໍ່ຈ່າຍອີກ)
        const order = new Map([...ctx.welfareItems.keys()].map((id, index) => [id, index]));
        const row = (itemId, amount, start, end, currencyId) => {
            const item = ctx.welfareItems.get(itemId);
            return {
                item_id: itemId,
                name_la: item.name_la,
                name_en: item.name_en ?? null,
                name_cn: item.name_cn ?? null,
                taxable: Number(item.taxable) || 0,
                in_sso: Number(item.in_sso) || 0,
                amount,
                start_date: start,
                end_date: end,
                currency: (0, payCurrency_1.fxJson)(fxOf(currencyId)),
            };
        };
        const current = [...(0, payTerms_1.welfareAt)(ctx, employee._uuid, today, ctx.currency.keyOf(employee.currency_id))]
            .sort(([a], [b]) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
            .map(([itemId, now]) => row(itemId, now.amount, now.start_date, now.end_date, employee.currency_id));
        const upcoming = later
            .filter((r) => ctx.welfareItems.has(Number(r.item_id)) && Number(r.amount) > 0)
            .map((r) => row(Number(r.item_id), Number(r.amount), String(r.start_date), r.end_date ? String(r.end_date) : null, r.currency_id));
        res.status(200).json({ today, current, upcoming });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting my welfare");
    }
};
exports.getMyWelfare = getMyWelfare;
/**
 * GET /welfare/employee/:id — ສະຫວັດດີການທີ່ໃຊ້ຢູ່ມື້ນີ້ (ສະກຸນປັດຈຸບັນ) ແລະ ປະຫວັດທຸກແຖວຂອງຄົນ (ແຕ່ລະແຖວມີສະກຸນຂອງມັນ)
 * + currency / currency_change (payCurrencyInfo — ຟອມສະແດງສະກຸນຕາມວັນເລີ່ມ)
 */
const getEmployeeWelfare = async (req, res) => {
    try {
        const employee = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)), { attributes: ["_uuid", "currency_id"] });
        if (!employee) {
            res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
            return;
        }
        const today = (0, workCalendar_1.todayLao)();
        const [ctx, rows, items, info, fxOf] = await Promise.all([
            (0, payTerms_1.loadAllowanceContext)([employee._uuid], today, today),
            welfare_1.EmployeeWelfare.findAll({ where: { employee_id: employee._uuid }, order: [["start_date", "DESC"], ["_uuid", "DESC"]] }),
            welfare_1.WelfareItem.findAll({ attributes: [...ITEM_ATTRIBUTES, "status"] }),
            (0, payTerms_1.payCurrencyInfo)(employee),
            (0, payrollRules_1.payFxOfCompany)(),
        ]);
        const itemOf = new Map(items.map((x) => [x._uuid, x]));
        const named = (itemId) => {
            const item = itemOf.get(itemId);
            return { name_la: item?.name_la ?? "", name_en: item?.name_en ?? null, name_cn: item?.name_cn ?? null, grp: item?.grp ?? null };
        };
        res.status(200).json({
            ...info,
            current: [...(0, payTerms_1.welfareAt)(ctx, employee._uuid, today, ctx.currency.keyOf(employee.currency_id))]
                .map(([itemId, now]) => ({ item_id: itemId, ...now, ...named(itemId) })),
            history: rows.map((r) => ({
                ...r.get({ plain: true }), amount: Number(r.amount) || 0, ...named(Number(r.item_id)), currency: (0, payCurrency_1.fxJson)(fxOf(r.currency_id)),
            })),
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting employee welfare");
    }
};
exports.getEmployeeWelfare = getEmployeeWelfare;
/**
 * POST /welfare/employee/:id — ຕັ້ງ / ປ່ຽນຍອດຕໍ່ເດືອນຕັ້ງແຕ່ start_date. body = { item_id, amount, start_date, note? } (1 ລາຍການ)
 * ຫຼື { items: [{ item_id, amount }], start_date, note? } (ຫຼາຍລາຍການເທື່ອດຽວ — ບັນທຶກທັງໝົດ ຫຼື ບໍ່ບັນທຶກຫຍັງເລີຍ).
 * ແຕ່ລະລາຍການ: ແຖວທີ່ໃຊ້ຢູ່ຂອງລາຍການນັ້ນ (ແລະ ລາຍການອື່ນໃນກຸ່ມດຽວກັນ) ຖືກປິດໃນມື້ກ່ອນ; ເລີ່ມມື້ດຽວກັນ = ແທນ. ຢຸດຈ່າຍ = PUT end
 */
const saveEmployeeWelfare = async (req, res) => {
    try {
        const body = req.body || {};
        const fail = (message) => res.status(400).json({ message });
        const employee = await employee_1.default.findByPk(Number((0, bansiHelpers_1.decodeId)(req)), { attributes: ["_uuid", "currency_id"] });
        if (!employee)
            return fail("ບໍ່ພົບພະນັກງານ");
        const asked = Array.isArray(body.items) ? body.items : [{ item_id: body.item_id, amount: body.amount }];
        if (!asked.length || asked.length > 50)
            return fail("ກະລຸນາເລືອກລາຍການສະຫວັດດີການ");
        const ids = asked.map((x) => Number(x?.item_id) || 0);
        const found = await welfare_1.WelfareItem.findAll({ where: { _uuid: { [sequelize_1.Op.in]: ids }, status: 1 } });
        const entries = [];
        for (const [i, x] of asked.entries()) {
            const item = found.find((f) => f._uuid === ids[i]);
            if (!item)
                return fail("ກະລຸນາເລືອກລາຍການສະຫວັດດີການ");
            const amount = (0, loanSchedule_1.roundTo)(Number(x?.amount) || 0, 2);
            if (amount <= 0)
                return fail(`ກະລຸນາປ້ອນຍອດເງິນຕໍ່ເດືອນ: ${item.name_la}`);
            const siblings = await siblingIds(item);
            // ລາຍການດຽວກັນ ຫຼື ກຸ່ມດຽວກັນ ສົ່ງມາ 2 ເທື່ອ = ໄດ້ອັນດຽວ
            if (entries.some((e) => e.siblings.some((id) => siblings.includes(id))))
                return fail(`ເລືອກໄດ້ອັນດຽວ: ${item.grp ?? item.name_la}`);
            entries.push({ item, amount, siblings });
        }
        const start = (0, bansiHelpers_1.toDateOnly)(body.start_date);
        if (!start)
            return fail("ກະລຸນາເລືອກວັນທີເລີ່ມມີຜົນ");
        const paid = await (0, payCycle_1.lastLockedCycle)();
        if (paid && start <= paid.end)
            return fail(paidMessage(paid));
        const plans = [];
        for (const e of entries) {
            const rows = await welfare_1.EmployeeWelfare.findAll({
                where: { employee_id: employee._uuid, item_id: { [sequelize_1.Op.in]: e.siblings } },
                order: [["start_date", "ASC"]],
            });
            if (rows.some((r) => String(r.start_date) > start))
                return fail(`${e.item.name_la}: ມີຍອດທີ່ເລີ່ມຫຼັງວັນທີນີ້ແລ້ວ — ລຶບອັນນັ້ນກ່ອນ`);
            plans.push({ item: e.item, amount: e.amount, rows });
        }
        const note = text(body.note, 255);
        const dayBefore = dayBeforeOf(start);
        // ຍອດເປັນສະກຸນເງິນເດືອນຂອງຄົນນີ້ໃນວັນເລີ່ມ
        const currencyId = await (0, payTerms_1.rowCurrencyAt)(employee, start);
        const t = await welfare_1.EmployeeWelfare.sequelize.transaction();
        try {
            for (const { item, amount, rows } of plans) {
                const sameDay = rows.find((r) => String(r.start_date) === start);
                // ປິດແຖວອື່ນທີ່ຍັງໃຊ້ຢູ່ໃນວັນມີຜົນ (ລາຍການດຽວກັນ ຫຼື ກຸ່ມດຽວກັນ)
                for (const r of rows) {
                    if (r !== sameDay && (!r.end_date || String(r.end_date) >= start))
                        await r.update({ end_date: dayBefore, updatedAt: new Date() }, { transaction: t });
                }
                if (sameDay) {
                    await sameDay.update({ item_id: item._uuid, amount, currency_id: currencyId, end_date: null, note, updatedAt: new Date() }, { transaction: t });
                }
                else {
                    await welfare_1.EmployeeWelfare.create({
                        employee_id: employee._uuid, item_id: item._uuid, amount, currency_id: currencyId, start_date: start, end_date: null, note,
                        createdbyid: Number((0, bansiHelpers_1.actorOf)(req)) || null,
                    }, { transaction: t });
                }
            }
            await t.commit();
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
        await (0, payrollController_1.syncDraftPayrolls)([employee._uuid]);
        res.status(200).json({ message: "Successfully saved employee welfare", saved: plans.length });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error saving employee welfare");
    }
};
exports.saveEmployeeWelfare = saveEmployeeWelfare;
/** PUT /welfare/employee/end/:id { end_date } — ຢຸດຈ່າຍຫຼັງວັນທີ end_date (ເດືອນທີ່ຈ່າຍແລ້ວຕ້ອງໄດ້ຄົບ) */
const endEmployeeWelfare = async (req, res) => {
    try {
        const row = await welfare_1.EmployeeWelfare.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        const end = (0, bansiHelpers_1.toDateOnly)(req.body?.end_date);
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບສະຫວັດດີການ" });
            return;
        }
        if (!end || end < String(row.start_date)) {
            res.status(400).json({ message: `ວັນທີສິ້ນສຸດຕ້ອງບໍ່ກ່ອນ ${dayText(String(row.start_date))}` });
            return;
        }
        const paid = await (0, payCycle_1.lastLockedCycle)();
        if (paid && end < paid.end) {
            res.status(400).json({ message: paidMessage(paid) });
            return;
        }
        await row.update({ end_date: end, updatedAt: new Date() });
        await (0, payrollController_1.syncDraftPayrolls)([Number(row.employee_id)]);
        res.status(200).json({ message: "Successfully ended employee welfare" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error ending employee welfare");
    }
};
exports.endEmployeeWelfare = endEmployeeWelfare;
/** DELETE /welfare/employee/row/:id — ລຶບແຖວທີ່ຍັງບໍ່ເຄີຍເຂົ້າເງິນເດືອນທີ່ຈ່າຍແລ້ວ (ແຖວກ່ອນໜ້າໃນກຸ່ມກັບມາໃຊ້ຕໍ່) */
const deleteEmployeeWelfare = async (req, res) => {
    try {
        const row = await welfare_1.EmployeeWelfare.findByPk(Number((0, bansiHelpers_1.decodeId)(req)));
        if (!row) {
            res.status(404).json({ message: "ບໍ່ພົບສະຫວັດດີການ" });
            return;
        }
        const paid = await (0, payCycle_1.lastLockedCycle)();
        if (paid && String(row.start_date) <= paid.end) {
            res.status(400).json({ message: "ສະຫວັດດີການນີ້ເຂົ້າເງິນເດືອນທີ່ຈ່າຍແລ້ວ — ລຶບບໍ່ໄດ້ (ໃຫ້ຢຸດຈ່າຍແທນ)" });
            return;
        }
        const item = await welfare_1.WelfareItem.findByPk(Number(row.item_id));
        const siblings = item ? await siblingIds(item) : [Number(row.item_id)];
        const t = await welfare_1.EmployeeWelfare.sequelize.transaction();
        try {
            // ແຖວກ່ອນໜ້າ (ທີ່ຖືກປິດຍ້ອນແຖວນີ້) ກັບມາໃຊ້ຕໍ່
            const previous = await welfare_1.EmployeeWelfare.findOne({
                where: { employee_id: row.employee_id, item_id: { [sequelize_1.Op.in]: siblings }, end_date: dayBeforeOf(String(row.start_date)) },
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
        res.status(200).json({ message: "Successfully deleted employee welfare" });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error deleting employee welfare");
    }
};
exports.deleteEmployeeWelfare = deleteEmployeeWelfare;
