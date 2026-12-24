import { Request, Response } from "express";
import moment from "moment";
import { Op } from "sequelize";
import { EmployeeWelfare, WelfareItem } from "../../models/welfare";
import Employee from "../../models/employee";
import Position from "../../models/position";
import { roundTo } from "../../utils/loanSchedule";
import { actorOf, decodeId, sendError, toDateOnly } from "../bansi/bansiHelpers";
import { syncDraftPayrolls } from "./payrollController";
import { lastLockedCycle } from "./payCycle";
import { loadAllowanceContext, payCurrencyInfo, payCurrencyInfos, rowCurrencyAt, welfareAt } from "./payTerms";
import { fxJson } from "./payCurrency";
import { payFxOfCompany } from "./payrollRules";
import { todayLao } from "./workCalendar";
import { profileUrl } from "./hrHelpers";
import { selfEmployee } from "./attendanceController";

/**
 * ສະຫວັດດີການ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ — routes ໃສ່ requireSalaryAccess). ລາຍການມາຈາກເຈົ້າຂອງລະບົບ (tbl_welfare_item),
 * ບໍລິສັດພຽງຕັ້ງຍອດຕໍ່ເດືອນໃຫ້ແຕ່ລະຄົນ:
 * - GET /welfare/item/fetch, GET /welfare/overview (ຕາຕະລາງ ຄົນ × ລາຍການ)
 * - GET /welfare/employee/:id, POST /welfare/employee/:id, PUT /welfare/employee/end/:id, DELETE /welfare/employee/row/:id
 * ທຸກການປ່ຽນ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່; ເດືອນທີ່ຈ່າຍ/ສົ່ງແລ້ວປ່ຽນບໍ່ໄດ້
 * ຍົກເວັ້ນ GET /welfare/me — ຂອງຕົນເອງ (app ມືຖື), ບໍ່ຕ້ອງມີສິດເມນູເງິນເດືອນ
 */

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max) || null;
const dayText = (date: string) => moment(date).format("DD/MM/YYYY");
const dayBeforeOf = (date: string) => moment(date).subtract(1, "day").format("YYYY-MM-DD");
const paidMessage = (paid: { period: string; end: string }) =>
  `ເງິນເດືອນເດືອນ ${moment(`${paid.period}-01`).format("MM/YYYY")} (ຮອດ ${dayText(paid.end)}) ຈ່າຍ ຫຼື ສົ່ງໃຫ້ບັນຊີແລ້ວ — ວັນທີຕ້ອງຢູ່ຫຼັງວັນນັ້ນ`;

const ITEM_ATTRIBUTES = ["_uuid", "name_la", "name_en", "name_cn", "grp", "taxable", "in_sso", "sort"];

/** ລາຍການທີ່ເປີດໃຊ້ ຕາມລຳດັບ */
const activeItems = () => WelfareItem.findAll({ where: { status: 1 }, attributes: ITEM_ATTRIBUTES, order: [["sort", "ASC"], ["_uuid", "ASC"]] });

/** ລາຍການດຽວກັນ ຫຼື ກຸ່ມດຽວກັນ (ໄດ້ອັນດຽວ) — ໃຊ້ຕອນປິດ / ເອົາແຖວກ່ອນໜ້າຄືນ */
const siblingIds = async (item: WelfareItem) =>
  item.grp ? (await WelfareItem.findAll({ where: { grp: item.grp }, attributes: ["_uuid"], raw: true })).map((x: any) => Number(x._uuid)) : [item._uuid];

/** GET /welfare/item/fetch — ລາຍການທີ່ເປີດໃຊ້ (ທົ່ວລະບົບ) */
export const getWelfareItems = async (_req: Request, res: Response) => {
  try {
    res.status(200).json({ data: await activeItems() });
  } catch (error) {
    sendError(res, error, "Error getting welfare items");
  }
};

/**
 * GET /welfare/overview — ພະນັກງານທີ່ເຮັດວຽກຢູ່ ແລະ ສະຫວັດດີການທີ່ໃຊ້ຢູ່ມື້ນີ້ຂອງແຕ່ລະຄົນ:
 * amounts = { item_id: { amount ຕໍ່ເດືອນ, row_id, start_date, end_date } } (ບໍ່ມີ = ບໍ່ໄດ້ຮັບ) + ລາຍການທີ່ເປີດໃຊ້;
 * currency = ສະກຸນເງິນເດືອນຂອງຄົນ (ຍອດເປັນສະກຸນນີ້ — ສະເພາະແຖວສະກຸນນີ້), currency_change = ປ່ຽນສະກຸນທີ່ລໍວັນມີຜົນ (ຟອມ)
 */
export const getWelfareOverview = async (_req: Request, res: Response) => {
  try {
    const today = todayLao();
    const [employees, items] = await Promise.all([
      Employee.findAll({
        where: { work_status: 1 },
        attributes: ["_uuid", "emp_code", "first_name", "last_name", "profile", "position_id", "department_id", "branch_id", "currency_id"],
        include: [{ model: Position, as: "position", attributes: ["_uuid", "position_name"] }],
        order: [["emp_code", "ASC"]],
      }),
      activeItems(),
    ]);
    const [ctx, infos] = await Promise.all([loadAllowanceContext(employees.map((e) => e._uuid), today, today), payCurrencyInfos(employees)]);
    res.status(200).json({
      today,
      items,
      data: employees.map((e) => ({
        _uuid: e._uuid,
        emp_code: e.emp_code,
        first_name: e.first_name,
        last_name: e.last_name,
        profile_url: profileUrl(e.profile),
        department_id: e.department_id,
        branch_id: e.branch_id,
        position: (e as any).position ?? null,
        ...infos.get(e._uuid),
        amounts: Object.fromEntries(welfareAt(ctx, e._uuid, today, ctx.currency.keyOf(e.currency_id))),
      })),
    });
  } catch (error) {
    sendError(res, error, "Error getting welfare overview");
  }
};

/**
 * GET /welfare/me — ສະຫວັດດີການຂອງຕົນເອງ (ໜ້າໂປຣໄຟລ໌ app ມືຖື), ເບິ່ງຢ່າງດຽວ:
 * current = ທີ່ໃຊ້ຢູ່ມື້ນີ້ ຄືທີ່ເຂົ້າໃບເງິນເດືອນ (ສະກຸນເງິນເດືອນປັດຈຸບັນ, ກຸ່ມດຽວກັນໄດ້ອັນດຽວ);
 * upcoming = ແຖວທີ່ HR ຕັ້ງໄວ້ລ່ວງໜ້າ (ເລີ່ມຫຼັງມື້ນີ້ — ເຊັ່ນ ປ່ຽນຍອດເດືອນໜ້າ);
 * ແຕ່ລະແຖວ = { item_id, name_la, name_en, name_cn, taxable, in_sso, amount ຕໍ່ເດືອນ, start_date, end_date, currency }
 */
export const getMyWelfare = async (req: Request, res: Response) => {
  try {
    const self = await selfEmployee(req, []);
    if ("code" in self) {
      res.status(self.code).json({ message: self.message });
      return;
    }
    const employee = self.employee;
    const today = todayLao();
    const [ctx, later, fxOf] = await Promise.all([
      loadAllowanceContext([employee._uuid], today, today),
      EmployeeWelfare.findAll({
        where: { employee_id: employee._uuid, start_date: { [Op.gt]: today } },
        order: [["start_date", "ASC"], ["_uuid", "ASC"]],
      }),
      payFxOfCompany(),
    ]);
    // ctx.welfareItems = ລາຍການທີ່ເປີດ ຕາມລຳດັບ sort — ລາຍການທີ່ປິດແລ້ວ ບໍ່ສະແດງ (ບໍ່ຈ່າຍອີກ)
    const order = new Map([...ctx.welfareItems.keys()].map((id, index) => [id, index]));
    const row = (itemId: number, amount: number, start: string, end: string | null, currencyId: unknown) => {
      const item = ctx.welfareItems.get(itemId)!;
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
        currency: fxJson(fxOf(currencyId)),
      };
    };
    const current = [...welfareAt(ctx, employee._uuid, today, ctx.currency.keyOf(employee.currency_id))]
      .sort(([a], [b]) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
      .map(([itemId, now]) => row(itemId, now.amount, now.start_date, now.end_date, employee.currency_id));
    const upcoming = later
      .filter((r) => ctx.welfareItems.has(Number(r.item_id)) && Number(r.amount) > 0)
      .map((r) => row(Number(r.item_id), Number(r.amount), String(r.start_date), r.end_date ? String(r.end_date) : null, r.currency_id));
    res.status(200).json({ today, current, upcoming });
  } catch (error) {
    sendError(res, error, "Error getting my welfare");
  }
};

/**
 * GET /welfare/employee/:id — ສະຫວັດດີການທີ່ໃຊ້ຢູ່ມື້ນີ້ (ສະກຸນປັດຈຸບັນ) ແລະ ປະຫວັດທຸກແຖວຂອງຄົນ (ແຕ່ລະແຖວມີສະກຸນຂອງມັນ)
 * + currency / currency_change (payCurrencyInfo — ຟອມສະແດງສະກຸນຕາມວັນເລີ່ມ)
 */
export const getEmployeeWelfare = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const employee = await Employee.findByPk(Number(decodeId(req)), { attributes: ["_uuid", "currency_id"] });
    if (!employee) {
      res.status(404).json({ message: "ບໍ່ພົບພະນັກງານ" });
      return;
    }
    const today = todayLao();
    const [ctx, rows, items, info, fxOf] = await Promise.all([
      loadAllowanceContext([employee._uuid], today, today),
      EmployeeWelfare.findAll({ where: { employee_id: employee._uuid }, order: [["start_date", "DESC"], ["_uuid", "DESC"]] }),
      WelfareItem.findAll({ attributes: [...ITEM_ATTRIBUTES, "status"] }),
      payCurrencyInfo(employee),
      payFxOfCompany(),
    ]);
    const itemOf = new Map(items.map((x) => [x._uuid, x]));
    const named = (itemId: number) => {
      const item = itemOf.get(itemId);
      return { name_la: item?.name_la ?? "", name_en: item?.name_en ?? null, name_cn: item?.name_cn ?? null, grp: item?.grp ?? null };
    };
    res.status(200).json({
      ...info,
      current: [...welfareAt(ctx, employee._uuid, today, ctx.currency.keyOf(employee.currency_id))]
        .map(([itemId, now]) => ({ item_id: itemId, ...now, ...named(itemId) })),
      history: rows.map((r) => ({
        ...(r.get({ plain: true }) as any), amount: Number(r.amount) || 0, ...named(Number(r.item_id)), currency: fxJson(fxOf(r.currency_id)),
      })),
    });
  } catch (error) {
    sendError(res, error, "Error getting employee welfare");
  }
};

/**
 * POST /welfare/employee/:id — ຕັ້ງ / ປ່ຽນຍອດຕໍ່ເດືອນຕັ້ງແຕ່ start_date. body = { item_id, amount, start_date, note? } (1 ລາຍການ)
 * ຫຼື { items: [{ item_id, amount }], start_date, note? } (ຫຼາຍລາຍການເທື່ອດຽວ — ບັນທຶກທັງໝົດ ຫຼື ບໍ່ບັນທຶກຫຍັງເລີຍ).
 * ແຕ່ລະລາຍການ: ແຖວທີ່ໃຊ້ຢູ່ຂອງລາຍການນັ້ນ (ແລະ ລາຍການອື່ນໃນກຸ່ມດຽວກັນ) ຖືກປິດໃນມື້ກ່ອນ; ເລີ່ມມື້ດຽວກັນ = ແທນ. ຢຸດຈ່າຍ = PUT end
 */
export const saveEmployeeWelfare = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const body = req.body || {};
    const fail = (message: string) => res.status(400).json({ message });
    const employee = await Employee.findByPk(Number(decodeId(req)), { attributes: ["_uuid", "currency_id"] });
    if (!employee) return fail("ບໍ່ພົບພະນັກງານ");
    const asked: { item_id?: unknown; amount?: unknown }[] = Array.isArray(body.items) ? body.items : [{ item_id: body.item_id, amount: body.amount }];
    if (!asked.length || asked.length > 50) return fail("ກະລຸນາເລືອກລາຍການສະຫວັດດີການ");
    const ids = asked.map((x) => Number(x?.item_id) || 0);
    const found = await WelfareItem.findAll({ where: { _uuid: { [Op.in]: ids }, status: 1 } });
    const entries: { item: WelfareItem; amount: number; siblings: number[] }[] = [];
    for (const [i, x] of asked.entries()) {
      const item = found.find((f) => f._uuid === ids[i]);
      if (!item) return fail("ກະລຸນາເລືອກລາຍການສະຫວັດດີການ");
      const amount = roundTo(Number(x?.amount) || 0, 2);
      if (amount <= 0) return fail(`ກະລຸນາປ້ອນຍອດເງິນຕໍ່ເດືອນ: ${item.name_la}`);
      const siblings = await siblingIds(item);
      // ລາຍການດຽວກັນ ຫຼື ກຸ່ມດຽວກັນ ສົ່ງມາ 2 ເທື່ອ = ໄດ້ອັນດຽວ
      if (entries.some((e) => e.siblings.some((id) => siblings.includes(id)))) return fail(`ເລືອກໄດ້ອັນດຽວ: ${item.grp ?? item.name_la}`);
      entries.push({ item, amount, siblings });
    }
    const start = toDateOnly(body.start_date);
    if (!start) return fail("ກະລຸນາເລືອກວັນທີເລີ່ມມີຜົນ");
    const paid = await lastLockedCycle();
    if (paid && start <= paid.end) return fail(paidMessage(paid));

    const plans: { item: WelfareItem; amount: number; rows: EmployeeWelfare[] }[] = [];
    for (const e of entries) {
      const rows = await EmployeeWelfare.findAll({
        where: { employee_id: employee._uuid, item_id: { [Op.in]: e.siblings } },
        order: [["start_date", "ASC"]],
      });
      if (rows.some((r) => String(r.start_date) > start)) return fail(`${e.item.name_la}: ມີຍອດທີ່ເລີ່ມຫຼັງວັນທີນີ້ແລ້ວ — ລຶບອັນນັ້ນກ່ອນ`);
      plans.push({ item: e.item, amount: e.amount, rows });
    }
    const note = text(body.note, 255);
    const dayBefore = dayBeforeOf(start);
    // ຍອດເປັນສະກຸນເງິນເດືອນຂອງຄົນນີ້ໃນວັນເລີ່ມ
    const currencyId = await rowCurrencyAt(employee, start);
    const t = await EmployeeWelfare.sequelize!.transaction();
    try {
      for (const { item, amount, rows } of plans) {
        const sameDay = rows.find((r) => String(r.start_date) === start);
        // ປິດແຖວອື່ນທີ່ຍັງໃຊ້ຢູ່ໃນວັນມີຜົນ (ລາຍການດຽວກັນ ຫຼື ກຸ່ມດຽວກັນ)
        for (const r of rows) {
          if (r !== sameDay && (!r.end_date || String(r.end_date) >= start)) await r.update({ end_date: dayBefore, updatedAt: new Date() }, { transaction: t });
        }
        if (sameDay) {
          await sameDay.update({ item_id: item._uuid, amount, currency_id: currencyId, end_date: null, note, updatedAt: new Date() }, { transaction: t });
        } else {
          await EmployeeWelfare.create({
            employee_id: employee._uuid, item_id: item._uuid, amount, currency_id: currencyId, start_date: start, end_date: null, note,
            createdbyid: Number(actorOf(req)) || null,
          }, { transaction: t });
        }
      }
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    await syncDraftPayrolls([employee._uuid]);
    res.status(200).json({ message: "Successfully saved employee welfare", saved: plans.length });
  } catch (error) {
    sendError(res, error, "Error saving employee welfare");
  }
};

/** PUT /welfare/employee/end/:id { end_date } — ຢຸດຈ່າຍຫຼັງວັນທີ end_date (ເດືອນທີ່ຈ່າຍແລ້ວຕ້ອງໄດ້ຄົບ) */
export const endEmployeeWelfare = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await EmployeeWelfare.findByPk(Number(decodeId(req)));
    const end = toDateOnly(req.body?.end_date);
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບສະຫວັດດີການ" });
      return;
    }
    if (!end || end < String(row.start_date)) {
      res.status(400).json({ message: `ວັນທີສິ້ນສຸດຕ້ອງບໍ່ກ່ອນ ${dayText(String(row.start_date))}` });
      return;
    }
    const paid = await lastLockedCycle();
    if (paid && end < paid.end) {
      res.status(400).json({ message: paidMessage(paid) });
      return;
    }
    await row.update({ end_date: end, updatedAt: new Date() });
    await syncDraftPayrolls([Number(row.employee_id)]);
    res.status(200).json({ message: "Successfully ended employee welfare" });
  } catch (error) {
    sendError(res, error, "Error ending employee welfare");
  }
};

/** DELETE /welfare/employee/row/:id — ລຶບແຖວທີ່ຍັງບໍ່ເຄີຍເຂົ້າເງິນເດືອນທີ່ຈ່າຍແລ້ວ (ແຖວກ່ອນໜ້າໃນກຸ່ມກັບມາໃຊ້ຕໍ່) */
export const deleteEmployeeWelfare = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await EmployeeWelfare.findByPk(Number(decodeId(req)));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບສະຫວັດດີການ" });
      return;
    }
    const paid = await lastLockedCycle();
    if (paid && String(row.start_date) <= paid.end) {
      res.status(400).json({ message: "ສະຫວັດດີການນີ້ເຂົ້າເງິນເດືອນທີ່ຈ່າຍແລ້ວ — ລຶບບໍ່ໄດ້ (ໃຫ້ຢຸດຈ່າຍແທນ)" });
      return;
    }
    const item = await WelfareItem.findByPk(Number(row.item_id));
    const siblings = item ? await siblingIds(item) : [Number(row.item_id)];
    const t = await EmployeeWelfare.sequelize!.transaction();
    try {
      // ແຖວກ່ອນໜ້າ (ທີ່ຖືກປິດຍ້ອນແຖວນີ້) ກັບມາໃຊ້ຕໍ່
      const previous = await EmployeeWelfare.findOne({
        where: { employee_id: row.employee_id, item_id: { [Op.in]: siblings }, end_date: dayBeforeOf(String(row.start_date)) },
        transaction: t,
      });
      if (previous) await previous.update({ end_date: row.end_date, updatedAt: new Date() }, { transaction: t });
      await row.destroy({ transaction: t });
      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
    await syncDraftPayrolls([Number(row.employee_id)]);
    res.status(200).json({ message: "Successfully deleted employee welfare" });
  } catch (error) {
    sendError(res, error, "Error deleting employee welfare");
  }
};
