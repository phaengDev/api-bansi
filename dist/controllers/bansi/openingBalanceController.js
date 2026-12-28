"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveOpeningBalances = exports.getOpeningBalances = void 0;
const sequelize_1 = require("sequelize");
const utils_1 = require("../../utils");
const accountMovement_1 = __importDefault(require("../../models/accountMovement"));
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const fiscalYear_1 = __importDefault(require("../../models/fiscalYear"));
const journalEntry_1 = __importDefault(require("../../models/journalEntry"));
const journalLine_1 = __importDefault(require("../../models/journalLine"));
const openingBalance_1 = __importDefault(require("../../models/openingBalance"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const accountMovement_2 = require("./accountMovement");
const bansiHelpers_1 = require("./bansiHelpers");
const glCore_1 = require("./glCore");
const glPosting_1 = require("./glPosting");
/**
 * ບັນຊີໃດ "ເລີ່ມໃຊ້ໃນປີນີ້" — ຍອດຍົກມາຂອງມັນເປັນຍອດເລີ່ມຕົ້ນແທ້; ບັນຊີທີ່ໃຊ້ມາກ່ອນປີນີ້ ຍອດຢູ່ໃນບັນຊີແລ້ວ ຈຶ່ງເກັບເປັນພາບຖ່າຍ
 * ເທົ່ານັ້ນ (ລົງອີກ = ນັບຊ້ຳ). ເລີ່ມໃນປີນີ້ = ຍອດເລີ່ມຕົ້ນທີ່ລົງແລ້ວມີວັນທີຢູ່ໃນປີ, ຫຼື ຍັງບໍ່ມີ ແລະ ບໍ່ມີການເຄື່ອນໄຫວກ່ອນປີ.
 * ຍອດ ≠ ຜົນລວມປະຫວັດ ຫຼື ≠ JV (ຂໍ້ມູນເກົ່າກ່ອນມີປະຫວັດ) = ບໍ່ຮູ້ຍອດເລີ່ມຕົ້ນແນ່ນອນ → ພາບຖ່າຍ
 */
const startsOf = async (accounts, fiscal, t) => {
    const ids = accounts.map((a) => Number(a._uuid));
    if (!ids.length)
        return new Map();
    const signed = `CASE WHEN direction = ${accountMovement_2.MOVE_IN} THEN amount ELSE -amount END`;
    const day = (condition) => (0, sequelize_1.literal)(`DATE_FORMAT(MIN(CASE WHEN ${condition} THEN movement_date END), '%Y-%m-%d')`);
    const [moves, entries] = await Promise.all([
        accountMovement_1.default.findAll({
            attributes: [
                "account_id", "balance_kind",
                [(0, sequelize_1.literal)(`SUM(${signed})`), "total"],
                [(0, sequelize_1.literal)(`SUM(CASE WHEN source_type = 'OPENING' THEN ${signed} ELSE 0 END)`), "opening"],
                [day("source_type = 'OPENING'"), "opened"],
                [day("source_type <> 'OPENING'"), "used"],
            ],
            where: { account_id: { [sequelize_1.Op.in]: ids }, status: 1 },
            group: ["account_id", "balance_kind"],
            raw: true,
            transaction: t,
        }),
        journalEntry_1.default.findAll({
            where: { source_type: "OPENING", source_id: { [sequelize_1.Op.in]: ids.map(glPosting_1.accountOpeningId) }, reversal_of: null, reversed_by: null },
            attributes: ["_uuid", "source_id", "entry_date", "entry_number"],
            raw: true,
            transaction: t,
        }),
    ]);
    const lines = (entries.length
        ? await journalLine_1.default.findAll({
            where: { entry_id: { [sequelize_1.Op.in]: entries.map((e) => e._uuid) }, treasury_account_id: { [sequelize_1.Op.in]: ids } },
            attributes: ["entry_id", "amount_currency"], raw: true, transaction: t,
        })
        : []);
    const first = (dates) => dates.filter((d) => !!d).sort()[0] ?? null;
    const from = String(fiscal.start_date);
    const until = String(fiscal.end_date);
    return new Map(accounts.map((a) => {
        const id = Number(a._uuid);
        const own = moves.filter((m) => Number(m.account_id) === id);
        const of = (kind, field) => (0, glCore_1.round2)(Number(own.find((m) => Number(m.balance_kind) === kind)?.[field]) || 0);
        const usable = of(accountMovement_2.KIND_USABLE, "opening");
        const held = of(accountMovement_2.KIND_HELD, "opening");
        const entry = entries.find((e) => e.source_id === (0, glPosting_1.accountOpeningId)(id));
        const posted = entry ? (0, glCore_1.round2)(lines.filter((l) => Number(l.entry_id) === Number(entry._uuid)).reduce((n, l) => n + Number(l.amount_currency), 0)) : null;
        const known = of(accountMovement_2.KIND_USABLE, "total") === (0, glCore_1.round2)(Number(a.balance_treasury) || 0)
            && of(accountMovement_2.KIND_HELD, "total") === (0, glCore_1.round2)(Number(a.balance_unable) || 0)
            && (posted === null || posted === (0, glCore_1.round2)(usable + held));
        const opened = entry ? String(entry.entry_date) : usable || held ? first(own.map((m) => m.opened)) : null;
        const used = first(own.map((m) => m.used));
        const real = known && (opened ? opened >= from && opened <= until : !used || used >= from);
        return [id, { account_id: id, real, date: opened ?? from, balance_usable: usable, balance_held: held, entry_number: entry?.entry_number ?? null }];
    }));
};
/** ອັດຕາແລກປ່ຽນ ວັນເລີ່ມປີ ຂອງແຕ່ລະສະກຸນ (ຄືກັບທີ່ JV ໃຊ້) — null = ຍັງບໍ່ມີອັດຕາ */
const startRates = async (fiscal) => {
    const types = await typeTreasury_1.default.findAll({ attributes: ["currencyId"], group: ["currencyId"], raw: true });
    const ids = types.map((r) => Number(r.currencyId)).filter(Boolean);
    const rates = await Promise.all(ids.map((id) => (0, glCore_1.rateOf)(id, String(fiscal.start_date)).catch(() => null)));
    return Object.fromEntries(ids.map((id, i) => [id, rates[i]]));
};
/**
 * ຍອດຍົກມາຂອງປີໜຶ່ງ — body { fiscal_id }; ຄືນແຖວທີ່ບັນທຶກໄວ້ (data), ຂໍ້ມູນປີ, ຍອດເລີ່ມຕົ້ນແທ້ຂອງແຕ່ລະບັນຊີ (starts) ແລະ
 * ອັດຕາແລກປ່ຽນວັນເລີ່ມປີ (rates)
 */
const getOpeningBalances = async (req, res) => {
    try {
        const fiscal_id = Number((req.body || {}).fiscal_id);
        if (!fiscal_id) {
            res.status(400).json({ message: "ກະລຸນາເລືອກປີການເງິນ" });
            return;
        }
        const [fiscal, data] = await Promise.all([
            fiscalYear_1.default.findByPk(fiscal_id),
            openingBalance_1.default.findAll({
                where: { fiscal_id, status: 1 },
                include: [
                    {
                        model: treasuryAcount_1.default,
                        as: "account",
                        include: [
                            {
                                model: bankModel_1.default,
                                as: "banks",
                                attributes: { include: [[(0, sequelize_1.fn)("CONCAT", (0, sequelize_1.literal)(`'${(0, utils_1.url)()}/logo/'`), (0, sequelize_1.col)("account->banks.logo")), "url"]] },
                            },
                            { model: typeTreasury_1.default, as: "treasury", include: [{ model: currencyModel_1.default, as: "currency" }] },
                        ],
                    },
                ],
            }),
        ]);
        if (!fiscal) {
            res.status(404).json({ message: "ບໍ່ພົບປີການເງິນ" });
            return;
        }
        const accounts = await treasuryAcount_1.default.findAll({ attributes: ["_uuid", "balance_treasury", "balance_unable"], raw: true });
        const [starts, rates] = await Promise.all([startsOf(accounts, fiscal), startRates(fiscal)]);
        res.status(200).json({ fiscal, data, total: data.length, starts: [...starts.values()], rates });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error getting opening balances");
    }
};
exports.getOpeningBalances = getOpeningBalances;
/**
 * ບັນທຶກຍອດຍົກມາ — body { fiscal_id, items: [{ account_id, balance_usable, balance_held, description? }] } (ສົ່ງສະເພາະບັນຊີທີ່ແກ້).
 * ບັນຊີທີ່ເລີ່ມໃຊ້ໃນປີນີ້ (startsOf): ສ່ວນຕ່າງເຂົ້າ/ອອກ ຍອດເງິນຂອງບັນຊີ + ລົງ JV ຍອດເລີ່ມຕົ້ນ (ໜີ້ ເງິນ / ມີ ທຶນຍົກມາ) — ແກ້ຊ້ຳໄດ້
 * ເຖິງວ່າມີລາຍການແລ້ວ ເພາະປ່ຽນສະເພາະສ່ວນຕ່າງ. ບັນຊີອື່ນ: ເກັບພາບຖ່າຍເທົ່ານັ້ນ. ປີ ຫຼື ງວດທີ່ປິດແລ້ວແກ້ບໍ່ໄດ້
 */
const saveOpeningBalances = async (req, res) => {
    const t = await openingBalance_1.default.sequelize.transaction();
    const fail = async (message) => {
        await t.rollback();
        res.status(400).json({ message });
    };
    try {
        const fiscal_id = Number(req.body?.fiscal_id);
        const items = (Array.isArray(req.body?.items) ? req.body.items : []).filter((item) => Number(item?.account_id));
        // ລັອກບັນຊີກ່ອນອ່ານຢ່າງອື່ນ — ຍອດ ແລະ ປະຫວັດທີ່ອ່ານຕໍ່ຈາກນີ້ແມ່ນຫຼ້າສຸດ (ຄົນອື່ນບັນທຶກເງິນພ້ອມກັນບໍ່ໄດ້)
        const accounts = await treasuryAcount_1.default.findAll({
            where: { _uuid: { [sequelize_1.Op.in]: items.map((item) => Number(item.account_id)) } }, order: [["_uuid", "ASC"]],
            transaction: t, lock: t.LOCK.UPDATE,
        });
        const fiscal = fiscal_id ? await fiscalYear_1.default.findByPk(fiscal_id, { transaction: t }) : null;
        if (!fiscal)
            return fail("ບໍ່ພົບປີການເງິນ");
        if (fiscal.status === 2)
            return fail(`ປີການເງິນ ${fiscal.fiscal_code} ປິດບັນຊີແລ້ວ — ແກ້ຍອດຍົກມາບໍ່ໄດ້`);
        const starts = await startsOf(accounts, fiscal, t);
        // maxid ອ່ານນອກ transaction ຈຶ່ງເຫັນແຕ່ແຖວທີ່ commit ແລ້ວ — ເອົາເລກເລີ່ມເທື່ອດຽວແລ້ວບວກເອງ
        let nextId = await (0, utils_1.maxid)(openingBalance_1.default, "_uuid");
        const createby = (0, bansiHelpers_1.actorOf)(req);
        const actorId = Number(createby) || null;
        let saved = 0;
        let posted = 0;
        for (const item of items) {
            const account_id = Number(item.account_id);
            const account = accounts.find((a) => Number(a._uuid) === account_id);
            const start = starts.get(account_id);
            if (!account || !start)
                return fail("ບໍ່ພົບບັນຊີເງິນຄັງ");
            const usable = (0, glCore_1.round2)(Number(item.balance_usable) || 0);
            const held = (0, glCore_1.round2)(Number(item.balance_held) || 0);
            if (usable < 0 || held < 0)
                return fail(`ຍອດຍົກມາຂອງ ${account.account_code ?? ""} ${account.acountName} ຕ້ອງບໍ່ຕິດລົບ`);
            if (start.real) {
                const changes = [
                    { kind: accountMovement_2.KIND_USABLE, diff: (0, glCore_1.round2)(usable - start.balance_usable), balance: Number(account.balance_treasury) || 0 },
                    { kind: accountMovement_2.KIND_HELD, diff: (0, glCore_1.round2)(held - start.balance_held), balance: Number(account.balance_unable) || 0 },
                ].filter((c) => c.diff);
                if (changes.some((c) => (0, glCore_1.round2)(c.balance + c.diff) < 0)) {
                    return fail(`ຫຼຸດຍອດຍົກມາຂອງ ${account.account_code ?? ""} ${account.acountName} ບໍ່ໄດ້ — ເງິນຖືກໃຊ້ໄປແລ້ວ ຍອດບັນຊີຈະຕິດລົບ`);
                }
                for (const { kind, diff } of changes) {
                    await (0, accountMovement_2.moveBalance)(account, {
                        direction: diff > 0 ? accountMovement_2.MOVE_IN : accountMovement_2.MOVE_OUT, amount: diff, kind: kind, source: "OPENING", date: start.date,
                        description: `${start.entry_number ? "ແກ້ຍອດຍົກມາ" : "ຍອດຍົກມາ"} ${fiscal.fiscal_code}`, actorId,
                    }, t);
                }
                if (changes.length) {
                    await (0, glPosting_1.postAccountOpening)(account_id, (0, glCore_1.round2)(usable + held), start.date, t, actorId);
                    posted++;
                }
            }
            const values = { balance_usable: usable, balance_held: held, description: item.description || null, status: 1, updatedAt: new Date() };
            const existing = await openingBalance_1.default.findOne({ where: { fiscal_id, account_id }, transaction: t });
            if (existing)
                await existing.update(values, { transaction: t });
            else
                await openingBalance_1.default.create({ ...values, _uuid: nextId++, fiscal_id, account_id, createby, createdAt: new Date() }, { transaction: t });
            saved++;
        }
        await t.commit();
        res.status(200).json({ message: "Successfully saved opening balances", saved, posted });
    }
    catch (error) {
        await t.rollback();
        if ((0, glCore_1.replyGlError)(res, error))
            return;
        (0, bansiHelpers_1.sendError)(res, error, "Error saving opening balances");
    }
};
exports.saveOpeningBalances = saveOpeningBalances;
