import { Request, Response } from "express";
import moment from "moment";
import { Op } from "sequelize";
import { ExtraPay, ExtraPayItem } from "../../models/extraPay";
import { actorOf, decodeId, sendError } from "../bansi/bansiHelpers";
import { payMonthPeople, syncDraftPayroll, syncDraftPayrolls } from "./payrollController";
import { loadExtraItems, parseExtraEntries, saveExtraEntries } from "./extraPayRules";
import { currentPayrollPeriod } from "./payCycle";
import { fxJson, fxOfKey } from "./payCurrency";
import { PERIOD } from "./workCalendar";
import { profileUrl } from "./hrHelpers";

/**
 * ລາຍໄດ້ເພີ່ມ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ — routes ໃສ່ requireSalaryAccess): ແຕ່ລະບໍລິສັດຕັ້ງລາຍການຂອງຕົນເອງ (ຫົວຂໍ້ ເງິນເຄສ: ລູກຄ້າໃຊ້ບໍລິການ,
 * ແພັກແກັດ …) ແລ້ວປ້ອນທ້າຍເດືອນວ່າໃຜໄດ້ຈັກລາຍ — ລາຄາ × ຈຳນວນ = ລວມເງິນ:
 * - ລາຍການ: GET /extra-pay/item/fetch, POST /extra-pay/item/create, PUT /extra-pay/item/:id, DELETE /extra-pay/item/:id
 * - ຍອດຂອງເດືອນ: GET /extra-pay/month?period=YYYY-MM, POST /extra-pay/save
 * ບັນທຶກ = ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ (extraPayRules); ໃບທີ່ສົ່ງ / ຈ່າຍແລ້ວ ແກ້ບໍ່ໄດ້. ຟອມແກ້ລາຍຄົນໃນໃບເງິນເດືອນ ແກ້ຍອດດຽວກັນນີ້
 * (PUT /payroll/line/:id extra_items)
 */

const MAX_NEW_ITEMS = 50;
const MAX_ENTRIES = 5000;
const MAX_PRICE = 1e12;
const nameOf = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const periodText = (period: string) => moment(`${period}-01`).format("MM/YYYY");

// ================= ລາຍການຂອງບໍລິສັດ

const presentItem = (row: ExtraPayItem, used = 0) => ({
  _uuid: row._uuid, name: row.name, grp: row.grp ?? null, price: Number(row.price) || null, taxable: Number(row.taxable), in_sso: Number(row.in_sso), sort: Number(row.sort), status: Number(row.status),
  /** ຈຳນວນຍອດທີ່ປ້ອນແລ້ວ (ທຸກເດືອນ) — ມີແລ້ວ = ລຶບລາຍການບໍ່ໄດ້ (ປິດແທນ) */
  used,
});

/** GET /extra-pay/item/fetch — ທຸກລາຍການ (ລວມທີ່ປິດ) */
export const getExtraPayItems = async (_req: Request, res: Response) => {
  try {
    const [items, rows] = await Promise.all([loadExtraItems(), ExtraPay.findAll({ attributes: ["item_id"], raw: true })]);
    const used = new Map<number, number>();
    for (const row of rows as any[]) used.set(Number(row.item_id), (used.get(Number(row.item_id)) ?? 0) + 1);
    res.status(200).json({ data: items.map((item) => presentItem(item, used.get(item._uuid) ?? 0)) });
  } catch (error) {
    sendError(res, error, "Error getting extra pay items");
  }
};

const flagOf = (value: unknown, fallback: number) => (value === undefined ? fallback : value === true || Number(value) === 1 ? 1 : 0);
/** ລາຄາຕໍ່ 1 ທີ່ຕັ້ງໄວ້ (ກີບ): ວ່າງ / 0 = ບໍ່ຕັ້ງ (null); ບໍ່ຖືກຕ້ອງ = undefined */
const priceOf = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n < MAX_PRICE ? Math.round(n) || null : undefined;
};
/** ຊື່ຊ້ຳກັນບໍ່ໄດ້ພາຍໃຕ້ຫົວຂໍ້ດຽວກັນ (ຕ່າງຫົວຂໍ້ = ໄດ້) */
const itemKey = (grp: string | null, name: string) => `${(grp ?? "").toLowerCase()}|${name.toLowerCase()}`;
const checkName = (name: string, grp: string | null) =>
  !name ? "ກະລຸນາປ້ອນຊື່ລາຍການ" : name.length > 100 ? `ຊື່ຍາວເກີນ 100 ຕົວອັກສອນ: ${name.slice(0, 40)}…` : (grp ?? "").length > 100 ? "ຫົວຂໍ້ຍາວເກີນ 100 ຕົວອັກສອນ" : null;

/**
 * POST /extra-pay/item/create { grp?, items: [{ name, price? }], taxable, in_sso } — ຫຼາຍລາຍການໃຕ້ຫົວຂໍ້ດຽວ ເທື່ອດຽວ
 * (ອາກອນ / ປກສ ຄືກັນ); ແຖວທີ່ບໍ່ມີຊື່ ແລະ ລາຄາ = ຂ້າມ; ຜິດ 1 ແຖວ = ບໍ່ບັນທຶກເລີຍ
 */
export const createExtraPayItems = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const fail = (message: string) => res.status(400).json({ message });
    const grp = nameOf(body.grp) || null;
    const asked = (Array.isArray(body.items) ? body.items : [])
      .map((item: any) => ({ name: nameOf(item?.name), price: priceOf(item?.price) }))
      .filter((item: { name: string; price?: number | null }) => item.name || item.price) as { name: string; price: number | null | undefined }[];
    if (!asked.length) return fail("ກະລຸນາປ້ອນຊື່ລາຍການ");
    if (asked.length > MAX_NEW_ITEMS) return fail(`ເພີ່ມໄດ້ເທື່ອລະບໍ່ເກີນ ${MAX_NEW_ITEMS} ລາຍການ`);
    const have = await loadExtraItems();
    const seen = new Set(have.map((item) => itemKey(item.grp, item.name)));
    for (const { name, price } of asked) {
      const problem = checkName(name, grp);
      if (problem) return fail(problem);
      if (price === undefined) return fail(`ລາຄາບໍ່ຖືກຕ້ອງ: ${name}`);
      if (seen.has(itemKey(grp, name))) return fail(`ມີ "${name}" ແລ້ວ`);
      seen.add(itemKey(grp, name));
    }
    const last = have.reduce((n, item) => Math.max(n, Number(item.sort) || 0), 0);
    const rows = await ExtraPayItem.bulkCreate(asked.map(({ name, price }, index) => ({
      name, grp, price, taxable: flagOf(body.taxable, 1), in_sso: flagOf(body.in_sso, 1), sort: last + index + 1, status: 1,
      createdbyid: Number(actorOf(req)) || null,
    })));
    res.status(200).json({ message: "Successfully created extra pay items", data: rows.map((row) => presentItem(row)) });
  } catch (error) {
    sendError(res, error, "Error creating extra pay items");
  }
};

/**
 * PUT /extra-pay/item/:id — ສົ່ງບາງຊ່ອງກໍ່ໄດ້ (ເຊັ່ນ ສະວິດ status); ຊື່ / ຫົວຂໍ້ / ອາກອນ / ປກສ ປ່ຽນ = ໃບຮ່າງຄິດໃໝ່.
 * ລາຄາປ່ຽນ = ໃຊ້ກັບການປ້ອນເທື່ອຕໍ່ໄປ, ຍອດທີ່ປ້ອນແລ້ວຄືເກົ່າ
 */
export const updateExtraPayItem = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await ExtraPayItem.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບລາຍການລາຍໄດ້ເພີ່ມ" });
      return;
    }
    const body = req.body || {};
    const fail = (message: string) => res.status(400).json({ message });
    const name = body.name === undefined ? row.name : nameOf(body.name);
    const grp = body.grp === undefined ? row.grp ?? null : nameOf(body.grp) || null;
    const price = body.price === undefined ? priceOf(row.price) : priceOf(body.price);
    const problem = checkName(name, grp);
    if (problem) return fail(problem);
    if (price === undefined) return fail(`ລາຄາບໍ່ຖືກຕ້ອງ: ${name}`);
    const others = await ExtraPayItem.findAll({ where: { _uuid: { [Op.ne]: row._uuid } } });
    if (others.some((item) => itemKey(item.grp, item.name) === itemKey(grp, name))) return fail(`ມີ "${name}" ແລ້ວ`);
    const next = {
      name, grp, price, taxable: flagOf(body.taxable, Number(row.taxable)), in_sso: flagOf(body.in_sso, Number(row.in_sso)), status: flagOf(body.status, Number(row.status)),
    };
    const inPayroll = name !== row.name || grp !== (row.grp ?? null) || next.taxable !== Number(row.taxable) || next.in_sso !== Number(row.in_sso);
    await row.update({ ...next, updatedAt: new Date() });
    if (inPayroll) await syncDraftPayrolls();
    res.status(200).json({ message: "Successfully updated extra pay item", data: presentItem(row, await ExtraPay.count({ where: { item_id: row._uuid } })) });
  } catch (error) {
    sendError(res, error, "Error updating extra pay item");
  }
};

/** DELETE /extra-pay/item/:id — ສະເພາະລາຍການທີ່ຍັງບໍ່ເຄີຍປ້ອນຍອດ */
export const deleteExtraPayItem = async (req: Request<{ id: string }>, res: Response) => {
  try {
    const row = await ExtraPayItem.findByPk(decodeId(req));
    if (!row) {
      res.status(404).json({ message: "ບໍ່ພົບລາຍການລາຍໄດ້ເພີ່ມ" });
      return;
    }
    if (await ExtraPay.count({ where: { item_id: row._uuid } })) {
      res.status(400).json({ message: `"${row.name}" ມີຍອດທີ່ປ້ອນແລ້ວ — ລຶບບໍ່ໄດ້ (ໃຫ້ປິດແທນ)` });
      return;
    }
    await row.destroy();
    res.status(200).json({ message: "Successfully deleted extra pay item" });
  } catch (error) {
    sendError(res, error, "Error deleting extra pay item");
  }
};

// ================= ຍອດຂອງເດືອນ

/**
 * GET /extra-pay/month?period=YYYY-MM — ຄົນທີ່ຕ້ອງຈ່າຍໃນເດືອນ + ຍອດທີ່ປ້ອນແລ້ວ. state ຂອງແຕ່ລະຄົນ: payMonthPeople.
 * ຍອດ paid = false: ເປັນສະກຸນອື່ນ (ຄົນນີ້ປ່ຽນສະກຸນເງິນເດືອນຫຼັງປ້ອນ) — ບໍ່ເຂົ້າໃບເງິນເດືອນ ຈົນກວ່າຈະບັນທຶກໃໝ່. ບໍ່ສົ່ງເດືອນ = ຮອບປັດຈຸບັນ
 */
export const getExtraPayMonth = async (req: Request, res: Response) => {
  try {
    const current = await currentPayrollPeriod();
    const wanted = String(req.query.period ?? "");
    const period = PERIOD.test(wanted) ? wanted : current;
    const [items, { cycle, payrolls, people }] = await Promise.all([loadExtraItems(), payMonthPeople(period)]);
    const ids = people.map((p) => Number(p.employee._uuid));
    const rows = ids.length ? await ExtraPay.findAll({ where: { period, employee_id: { [Op.in]: ids } } }) : [];
    const keys = [...new Set([...people.map((p) => p.key), ...rows.map((row) => Number(row.currency_id) || 0), ...payrolls.map((p) => Number(p.currency_id) || 0)])];
    const fx = new Map(await Promise.all(keys.map(async (key) => [key, fxJson(await fxOfKey(key))] as const)));
    const order = new Map(items.map((item, index) => [item._uuid, index]));
    res.status(200).json({
      period,
      current,
      start: cycle.start,
      end: cycle.end,
      items: items.map((item) => presentItem(item)),
      payrolls: payrolls.map((p) => ({ _uuid: p._uuid, status: Number(p.status), currency: fx.get(Number(p.currency_id) || 0) })),
      data: people.map(({ employee: e, key, state }) => ({
        _uuid: e._uuid,
        emp_code: e.emp_code,
        first_name: e.first_name,
        last_name: e.last_name,
        profile_url: profileUrl(e.profile),
        department_id: e.department_id,
        branch_id: e.branch_id,
        position: (e as any).position ? { _uuid: (e as any).position._uuid, position_name: (e as any).position.position_name } : null,
        currency: fx.get(key),
        state,
        entries: rows
          .filter((row) => Number(row.employee_id) === Number(e._uuid))
          .sort((a, b) => (order.get(Number(a.item_id)) ?? 0) - (order.get(Number(b.item_id)) ?? 0))
          .map((row) => {
            const rowKey = Number(row.currency_id) || 0;
            return { item_id: Number(row.item_id), price: Number(row.price) || 0, qty: Number(row.qty) || 0, amount: Number(row.amount) || 0, paid: rowKey === key, currency: fx.get(rowKey) };
          }),
      })),
    });
  } catch (error) {
    sendError(res, error, "Error getting extra pay of the month");
  }
};

/**
 * POST /extra-pay/save { period, entries: [{ employee_id, item_id, price, qty }] } — ບັນທຶກຂອງເດືອນ ຫຼາຍຄົນ / ຫຼາຍລາຍການເທື່ອດຽວ
 * (ທັງໝົດ ຫຼື ບໍ່ບັນທຶກເລີຍ); qty 0 / ວ່າງ = ເອົາອອກ, ທີ່ບໍ່ໄດ້ສົ່ງ = ຄືເກົ່າ. ຄົນທີ່ໃບເງິນເດືອນສົ່ງ / ຈ່າຍແລ້ວ = ແກ້ບໍ່ໄດ້
 */
export const saveExtraPay = async (req: Request, res: Response) => {
  const t = await ExtraPay.sequelize!.transaction();
  const fail = async (message: string) => {
    await t.rollback();
    res.status(400).json({ message });
  };
  try {
    const period = String(req.body?.period ?? "");
    const raw = req.body?.entries;
    if (!PERIOD.test(period)) return await fail("ເດືອນບໍ່ຖືກຕ້ອງ");
    if (period > (await currentPayrollPeriod(t))) return await fail("ເດືອນນີ້ຍັງບໍ່ຮອດ — ປ້ອນຍອດບໍ່ໄດ້");
    if (!Array.isArray(raw) || !raw.length || raw.length > MAX_ENTRIES) return await fail("ບໍ່ມີຍອດທີ່ຕ້ອງບັນທຶກ");

    const byEmployee = new Map<number, unknown[]>();
    for (const entry of raw) {
      const id = Number(entry?.employee_id) || 0;
      byEmployee.set(id, [...(byEmployee.get(id) ?? []), entry]);
    }
    const [items, { people }] = await Promise.all([loadExtraItems(t), payMonthPeople(period, t)]);
    const personOf = new Map(people.map((p) => [Number(p.employee._uuid), p]));
    const rows = await ExtraPay.findAll({
      where: { period, employee_id: { [Op.in]: [...byEmployee.keys()] } }, attributes: ["employee_id", "item_id"], raw: true, transaction: t,
    });
    const changed: number[] = [];
    let saved = 0;
    for (const [id, list] of byEmployee) {
      const person = personOf.get(id);
      if (!person) return await fail("ມີພະນັກງານທີ່ບໍ່ໄດ້ຢູ່ໃນເດືອນນີ້");
      const name = [person.employee.first_name, person.employee.last_name].filter(Boolean).join(" ");
      if (person.state === "locked") return await fail(`${name}: ເງິນເດືອນ ${periodText(period)} ສົ່ງໃຫ້ບັນຊີ ຫຼື ຈ່າຍແລ້ວ — ແກ້ບໍ່ໄດ້`);
      const fx = await fxOfKey(person.key);
      const have = new Set((rows as any[]).filter((row) => Number(row.employee_id) === id).map((row) => Number(row.item_id)));
      const entries = parseExtraEntries(list, items, have, fx.decimals);
      if ("error" in entries) return await fail(`${name}: ${entries.error}`);
      const count = await saveExtraEntries(period, id, fx.currency_id, entries, Number(actorOf(req)) || null, t);
      if (count) changed.push(id);
      saved += count;
    }
    await t.commit();
    await syncDraftPayroll(period, changed);
    res.status(200).json({ message: "Successfully saved extra pay", saved, people: changed.length });
  } catch (error) {
    await t.rollback();
    sendError(res, error, "Error saving extra pay");
  }
};
