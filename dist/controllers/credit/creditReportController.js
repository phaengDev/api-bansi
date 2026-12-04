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
exports.getCreditReport = void 0;
const sequelize_1 = require("sequelize");
const moment_1 = __importDefault(require("moment"));
const loan_1 = __importStar(require("../../models/loan"));
const journalEntry_1 = __importDefault(require("../../models/journalEntry"));
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const loanCredit_1 = require("../../models/loanCredit");
const glCore_1 = require("../bansi/glCore");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const journalHelpers_1 = require("../bansi/journalHelpers");
const loanController_1 = require("../bansi/loanController");
const creditPenalty_1 = require("./creditPenalty");
const riskController_1 = require("./riskController");
const loanSchedule_1 = require("../../utils/loanSchedule");
const ledger_1 = require("../../queries/accounting/ledger");
const currencies_1 = require("../../queries/currencies");
const group_1 = require("../../queries/group");
const loans_1 = require("../../queries/credit/loans");
const names_1 = require("../../queries/credit/names");
const reports_1 = require("../../queries/credit/reports");
const users_1 = require("../../queries/users");
const num = (v) => Number(v) || 0;
const ACTIVE = 1;
const CANCELLED = 2;
const rangeOf = (query) => {
    const today = (0, journalHelpers_1.todayLao)();
    const from = (0, bansiHelpers_1.toDateOnly)(query.from) ?? (0, moment_1.default)(today).startOf("month").format("YYYY-MM-DD");
    const to = (0, bansiHelpers_1.toDateOnly)(query.to) ?? today;
    if (from > to)
        throw new glCore_1.GlError("ວັນທີເລີ່ມຕ້ອງບໍ່ຫຼັງວັນທີສິ້ນສຸດ");
    return { from, to };
};
/** ຊ່ວງ 30 ມື້ຂ້າງໜ້າ (ລາຍງານການເກັບເງິນ) */
const aheadOf = (query) => {
    const today = (0, journalHelpers_1.todayLao)();
    return { today, from: (0, bansiHelpers_1.toDateOnly)(query.from) ?? today, to: (0, bansiHelpers_1.toDateOnly)(query.to) ?? (0, moment_1.default)(today).add(30, "days").format("YYYY-MM-DD") };
};
const between = ({ from, to }) => ({ [sequelize_1.Op.between]: [from, to] });
/** ຖັນວັນທີ-ເວລາ ຢູ່ໃນຊ່ວງມື້ from – to (ລວມທັງສອງມື້) */
const within = ({ from, to }) => ({ [sequelize_1.Op.between]: [new Date(`${from}T00:00:00`), new Date(`${to}T23:59:59`)] });
const newestFirst = (a, b) => +new Date(b.date) - +new Date(a.date);
const currencyOf = (currencies, id) => {
    const cur = currencies.get(Number(id));
    return cur ? { name: cur.name, genus: cur.genus } : null;
};
/** ສັນຍາສິນເຊື່ອ (ມີລູກຄ້າ) ຂອງຫຼາຍ id — ເງິນກູ້ທົ່ວໄປ = null */
const creditLoans = async (ids) => {
    const loanOf = await (0, group_1.rowsById)(loan_1.default, ids, ["loan_code", "counterparty", "customer_id", "currency_id"]);
    return (id) => {
        const loan = loanOf(id);
        return loan?.customer_id ? loan : null;
    };
};
/** ສັນຍາ + ຊື່ລູກຄ້າ ຂອງຫຼາຍ id: name(id) = ຊື່ລູກຄ້າ ຫຼື ຊື່ໃນສັນຍາ */
const loansWithCustomers = async (ids) => {
    const loan = await creditLoans(ids);
    const { customer } = await (0, names_1.creditNames)({ customers: ids.map((id) => loan(id)?.customer_id) });
    return { loan, customer, name: (id) => customer(loan(id)?.customer_id)?.full_name ?? loan(id)?.counterparty ?? null };
};
const portfolio = async (query) => {
    const asOf = (0, bansiHelpers_1.toDateOnly)(query.as_of) ?? (0, journalHelpers_1.todayLao)();
    const rows = await (0, riskController_1.portfolioAt)(asOf);
    const look = await (0, names_1.creditNames)({ customers: rows.map((r) => r.customer_id), products: rows.map((r) => r.product_id), officers: rows.map((r) => r.officer_id) });
    return {
        as_of: asOf,
        data: rows.map((r) => {
            const c = look.customer(r.customer_id);
            return {
                loan_id: r.loan_id, loan_code: r.loan_code, customer_code: c?.customer_code ?? null, customer: c?.full_name ?? r.counterparty, phone: c?.phone ?? null,
                product: look.product(r.product_id)?.name_la ?? null, officer: look.officer(r.officer_id), currency: r.currency,
                start_date: r.start_date, maturity: r.maturity, annual_rate: r.annual_rate, principal: r.principal, outstanding: r.outstanding,
                overdue_principal: r.overdue_principal, overdue_interest: r.overdue_interest, days_overdue: r.days_overdue,
                class_code: r.class_code, is_npl: r.is_npl, provision_rate: r.provision_rate, provision_amount: r.provision_amount,
            };
        }).sort((a, b) => b.days_overdue - a.days_overdue || a.loan_code.localeCompare(b.loan_code)),
    };
};
const disbursements = async (query) => {
    const range = rangeOf(query);
    const [loans, currencies] = await Promise.all([
        loan_1.default.findAll({
            where: { customer_id: { [sequelize_1.Op.ne]: null }, status: ACTIVE, start_date: between(range) }, order: [["start_date", "ASC"], ["loan_code", "ASC"]], raw: true,
            attributes: ["_uuid", "loan_code", "counterparty", "customer_id", "product_id", "officer_id", "application_id", "currency_id", "start_date", "principal", "upfront_fee", "annual_rate", "term"],
        }),
        (0, currencies_1.currencyMap)(),
    ]);
    const look = await (0, names_1.creditNames)({ customers: loans.map((l) => l.customer_id), products: loans.map((l) => l.product_id), officers: loans.map((l) => l.officer_id) });
    return {
        ...range,
        data: loans.map((l) => {
            const c = look.customer(l.customer_id);
            return {
                loan_id: l._uuid, loan_code: l.loan_code, date: l.start_date, customer_code: c?.customer_code ?? null, customer: c?.full_name ?? l.counterparty,
                product: look.product(l.product_id)?.name_la ?? null, officer: look.officer(l.officer_id), currency: currencyOf(currencies, l.currency_id),
                principal: num(l.principal), upfront_fee: num(l.upfront_fee), net: (0, glCore_1.round2)(num(l.principal) - num(l.upfront_fee)),
                annual_rate: Number(l.annual_rate), term: l.term, restructured: !l.application_id,
            };
        }),
    };
};
const collections = async (query) => {
    const range = rangeOf(query);
    const [received, writeoffs, currencies] = await Promise.all([
        loan_1.LoanPayment.findAll({
            where: { status: ACTIVE, pay_date: between(range) }, order: [["pay_date", "ASC"], ["_uuid", "ASC"]], raw: true,
            attributes: ["_uuid", "loan_id", "number", "pay_date", "treasury_account_id", "principal", "interest", "penalty", "fee", "payment_type", "reference", "created_by"],
        }),
        loanCredit_1.LoanWriteoff.findAll({ where: { status: ACTIVE }, attributes: ["loan_id", "writeoff_date"], raw: true }),
        (0, currencies_1.currencyMap)(),
    ]);
    const { loan: loanOf, customer } = await loansWithCustomers(received.map((p) => p.loan_id));
    const payments = received.filter((p) => loanOf(p.loan_id));
    const [nameOf, treasury] = await Promise.all([
        (0, users_1.userNames)(payments.map((p) => p.created_by)),
        (0, group_1.rowsById)(treasuryAcount_1.default, payments.map((p) => p.treasury_account_id), ["acountName"]),
    ]);
    const writeoffOf = (0, group_1.firstBy)(writeoffs, (w) => w.loan_id);
    return {
        ...range,
        data: payments.map((p) => {
            const loan = loanOf(p.loan_id);
            const c = customer(loan.customer_id);
            const wo = writeoffOf(p.loan_id);
            return {
                payment_id: p._uuid, number: p.number, date: p.pay_date, loan_id: p.loan_id, loan_code: loan.loan_code,
                customer_code: c?.customer_code ?? null, customer: c?.full_name ?? loan.counterparty, currency: currencyOf(currencies, loan.currency_id),
                principal: num(p.principal), interest: num(p.interest), penalty: num(p.penalty), fee: num(p.fee),
                total: (0, glCore_1.round2)(num(p.principal) + num(p.interest) + num(p.penalty) + num(p.fee)), payment_type: p.payment_type,
                recovery: !!wo && String(p.pay_date) >= String(wo.writeoff_date),
                account: treasury(p.treasury_account_id)?.acountName ?? null,
                reference: p.reference, by: nameOf(p.created_by),
            };
        }),
    };
};
/** ທຸກຫຼັກຊັບ + ສັນຍາທີ່ຄ້ຳ; to_return = ຍັງຖືຢູ່ ແຕ່ສັນຍາປິດ (ຈ່າຍຄົບ / ປິດກ່ອນກຳນົດ) ແລ້ວ → ຕ້ອງສົ່ງຄືນລູກຄ້າ */
const collaterals = async () => {
    const rows = await loanCredit_1.LoanCollateral.findAll({ order: [["status", "ASC"], ["_uuid", "DESC"]], raw: true });
    const [loanOf, { customer }] = await Promise.all([
        (0, group_1.rowsById)(loan_1.default, rows.map((r) => r.loan_id), ["loan_code", "closed_date", "close_reason"]),
        (0, names_1.creditNames)({ customers: rows.map((r) => r.customer_id) }),
    ]);
    return {
        data: rows.map((r) => {
            const c = customer(r.customer_id);
            const loan = loanOf(r.loan_id);
            const paidOff = !!loan?.closed_date && [1, 2].includes(Number(loan.close_reason));
            return {
                _uuid: r._uuid, code: r.collateral_code, type: r.collateral_type, description: r.description, document_no: r.document_no, owner: r.owner_name,
                customer_code: c?.customer_code ?? null, customer: c?.full_name ?? null, location: r.location, storage: r.storage,
                market_value: num(r.market_value), appraised_value: num(r.appraised_value), appraisal_date: r.appraisal_date, insurance_expiry: r.insurance_expiry,
                received_date: r.received_date, returned_date: r.returned_date, status: Number(r.status),
                loan_id: loan?._uuid ?? null, loan_code: loan?.loan_code ?? null, loan_state: !loan ? "none" : loan.closed_date ? `closed_${Number(loan.close_reason) || 1}` : "active",
                to_return: Number(r.status) === 1 && paidOff,
            };
        }),
    };
};
/** ພອດ ນ ທ້າຍໄລຍະ (ຍອດຄ້າງ, PAR30, NPL) + ປ່ອຍກູ້ / ຮັບຊຳລະ / ລູກຄ້າໃໝ່ ໃນໄລຍະ */
const officers = async (query) => {
    const range = rangeOf(query);
    const [rows, disbursed, collected, fresh] = await Promise.all([
        (0, riskController_1.portfolioAt)(range.to),
        (0, reports_1.disbursedByOfficer)(range),
        (0, reports_1.collectedByOfficer)(range),
        loanCredit_1.LoanCustomer.findAll({ where: { createdAt: within(range) }, attributes: ["officer_id", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("_uuid")), "n"]], group: ["officer_id"], raw: true }),
    ]);
    const idOf = (r) => Number(r.officer_id) || 0;
    const mineOf = (0, group_1.rowsBy)(rows, idOf);
    const [disbursedOf, collectedOf, freshOf] = [(0, group_1.firstBy)(disbursed, idOf), (0, group_1.firstBy)(collected, idOf), (0, group_1.firstBy)(fresh, idOf)];
    const ids = [...new Set([...rows, ...disbursed, ...collected, ...fresh].map(idOf))];
    const look = await (0, names_1.creditNames)({ officers: ids });
    const data = ids.map((id) => {
        const mine = mineOf(id);
        const sum = (list, pick) => (0, glCore_1.round2)(list.reduce((n, r) => n + pick(r), 0));
        const outstanding = sum(mine, (r) => r.outstanding);
        const par30 = sum(mine.filter((r) => r.days_overdue >= 30), (r) => r.outstanding);
        const npl = sum(mine.filter((r) => r.is_npl), (r) => r.outstanding);
        return {
            officer_id: id || null, officer: id ? look.officer(id) : null,
            customers: new Set(mine.map((r) => r.customer_id)).size, contracts: mine.length, outstanding,
            overdue_contracts: mine.filter((r) => r.days_overdue > 0).length, par30, par30_ratio: outstanding > 0 ? (0, glCore_1.round2)((par30 / outstanding) * 100) : 0,
            npl, npl_ratio: outstanding > 0 ? (0, glCore_1.round2)((npl / outstanding) * 100) : 0, provision: sum(mine, (r) => r.provision_amount),
            disbursed_count: num(disbursedOf(id)?.n), disbursed: (0, glCore_1.round2)(disbursedOf(id)?.total),
            collected: (0, glCore_1.round2)(collectedOf(id)?.total), collected_interest: (0, glCore_1.round2)(collectedOf(id)?.interest),
            new_customers: num(freshOf(id)?.n),
        };
    }).filter((r) => r.contracts || r.disbursed_count || r.collected || r.new_customers)
        .sort((a, b) => b.outstanding - a.outstanding);
    return { ...range, data };
};
const writeoffs = async () => {
    const rows = await loanCredit_1.LoanWriteoff.findAll({ where: { status: ACTIVE }, order: [["writeoff_date", "DESC"]], raw: true });
    const [{ loan: loanOf, customer, name }, nameOf, currencies] = await Promise.all([
        loansWithCustomers(rows.map((r) => r.loan_id)), (0, users_1.userNames)(rows.map((r) => r.approved_by)), (0, currencies_1.currencyMap)(),
    ]);
    return {
        data: rows.map((r) => {
            const loan = loanOf(r.loan_id);
            const total = (0, glCore_1.round2)(num(r.principal) + num(r.interest) + num(r.penalty));
            return {
                _uuid: r._uuid, loan_id: r.loan_id, loan_code: loan?.loan_code ?? null, date: r.writeoff_date, customer_code: customer(loan?.customer_id)?.customer_code ?? null,
                customer: name(r.loan_id), currency: currencyOf(currencies, loan?.currency_id),
                principal: num(r.principal), interest: num(r.interest), penalty: num(r.penalty), total, recovered: num(r.recovered_amount),
                remaining: (0, glCore_1.round2)(total - num(r.recovered_amount)), reason: r.reason, by: nameOf(r.approved_by),
            };
        }),
    };
};
const cancelled = async (query) => {
    const range = rangeOf(query);
    const updatedAt = within(range);
    const [undone, apps, writeoffRows, restructureRows] = await Promise.all([
        loan_1.LoanPayment.findAll({ where: { status: CANCELLED, updatedAt }, raw: true }),
        loanCredit_1.LoanApplication.findAll({ where: { status: [4, 6], updatedAt }, attributes: ["_uuid", "status", "application_no", "customer_id", "requested_amount", "reject_reason", "note", "updatedAt"], raw: true }),
        loanCredit_1.LoanWriteoff.findAll({ where: { status: CANCELLED, updatedAt }, raw: true }),
        loanCredit_1.LoanRestructure.findAll({ where: { status: CANCELLED, updatedAt }, raw: true }),
    ]);
    const [loanOf, originals, approvals] = await Promise.all([
        creditLoans([...undone, ...writeoffRows, ...restructureRows].map((r) => r.loan_id)),
        undone.length ? journalEntry_1.default.findAll({
            where: { source_type: "LOAN_PAYMENT", source_id: undone.map((p) => String(p._uuid)), reversal_of: null }, attributes: ["source_id", "reversed_by"], raw: true,
        }) : [],
        // ສະເພາະການຕັດສິນ (decision 1–3) — ແຖວ "ສົ່ງໃຫ້ພິຈາລະນາ" (4) ບໍ່ແມ່ນຜູ້ປະຕິເສດ
        apps.length ? loanCredit_1.LoanApproval.findAll({
            where: { application_id: apps.map((a) => a._uuid), decision: [1, 2, 3] }, attributes: ["application_id", "approver_id"], order: [["_uuid", "DESC"]], raw: true,
        }) : [],
    ]);
    const payments = undone.filter((p) => loanOf(p.loan_id));
    const originalOf = (0, group_1.firstBy)(originals, (e) => String(e.source_id));
    const lastApproval = (0, group_1.firstBy)(approvals, (a) => a.application_id);
    // ຜູ້ຍົກເລີກການຊຳລະ = ຜູ້ສ້າງໃບກັບລາຍການ (reversal) ຂອງໃບຊຳລະນັ້ນ
    const reversalOf = await (0, group_1.rowsById)(journalEntry_1.default, originals.map((e) => e.reversed_by), ["created_by", "entry_number"]);
    const [{ customer }, nameOf] = await Promise.all([
        (0, names_1.creditNames)({ customers: [...[...payments, ...writeoffRows, ...restructureRows].map((r) => loanOf(r.loan_id)?.customer_id), ...apps.map((a) => a.customer_id)] }),
        (0, users_1.userNames)(payments.map((p) => reversalOf(originalOf(String(p._uuid))?.reversed_by)?.created_by), approvals.map((a) => a.approver_id), writeoffRows.map((w) => w.created_by), restructureRows.map((r) => r.created_by)),
    ]);
    const customerOf = (loanId) => customer(loanOf(loanId)?.customer_id)?.full_name ?? null;
    const undoneRow = (kind, r, amount) => {
        const code = loanOf(r.loan_id)?.loan_code ?? null;
        return { kind, date: r.updatedAt, doc: code, loan_id: r.loan_id, loan_code: code, customer: customerOf(r.loan_id), amount: num(amount), reason: r.reason, ref: null, by: nameOf(r.created_by) };
    };
    return {
        ...range,
        data: [
            ...payments.map((p) => {
                const loan = loanOf(p.loan_id);
                const reversal = reversalOf(originalOf(String(p._uuid))?.reversed_by);
                return {
                    kind: "payment", date: p.updatedAt, doc: p.number, loan_id: p.loan_id, loan_code: loan?.loan_code ?? null, customer: customerOf(p.loan_id) ?? loan?.counterparty ?? null,
                    amount: (0, glCore_1.round2)(num(p.principal) + num(p.interest) + num(p.fee) + num(p.penalty)), reason: p.note, ref: reversal?.entry_number ?? null, by: nameOf(reversal?.created_by),
                };
            }),
            ...apps.map((a) => {
                const rejected = Number(a.status) === 4;
                return {
                    kind: rejected ? "rejected" : "app_cancelled", date: a.updatedAt, doc: a.application_no, loan_id: null, loan_code: null,
                    customer: customer(a.customer_id)?.full_name ?? null, amount: num(a.requested_amount),
                    reason: rejected ? a.reject_reason : a.note, ref: null, by: rejected ? nameOf(lastApproval(a._uuid)?.approver_id) : null,
                };
            }),
            ...writeoffRows.map((w) => undoneRow("writeoff_undone", w, w.principal)),
            ...restructureRows.map((r) => undoneRow("restructure_undone", r, r.old_outstanding)),
        ].sort(newestFirst),
    };
};
const waivers = async (query) => {
    const range = rangeOf(query);
    const rows = await loanCredit_1.LoanPenalty.findAll({ where: { status: 3, calc_date: between(range) }, order: [["calc_date", "DESC"], ["_uuid", "DESC"]], raw: true });
    const [{ loan: loanOf, name }, nameOf] = await Promise.all([loansWithCustomers(rows.map((r) => r.loan_id)), (0, users_1.userNames)(rows.map((r) => r.waived_by))]);
    return {
        ...range,
        data: rows.map((r) => ({
            _uuid: r._uuid, date: r.calc_date, loan_id: r.loan_id, loan_code: loanOf(r.loan_id)?.loan_code ?? null, customer: name(r.loan_id),
            installment_no: r.installment_no, days_late: r.days_late, amount: num(r.waived_amount), reason: r.waive_reason, by: nameOf(r.waived_by),
        })),
    };
};
const restructures = async (query) => {
    const range = rangeOf(query);
    const rows = await loanCredit_1.LoanRestructure.findAll({ where: { status: ACTIVE, restructure_date: between(range) }, order: [["restructure_date", "DESC"]], raw: true });
    const [{ loan: loanOf, name }, nameOf] = await Promise.all([
        loansWithCustomers(rows.flatMap((r) => [r.loan_id, r.new_loan_id])), (0, users_1.userNames)(rows.map((r) => r.approved_by)),
    ]);
    return {
        ...range,
        data: rows.map((r) => ({
            _uuid: r._uuid, date: r.restructure_date, loan_id: r.new_loan_id ?? r.loan_id, loan_code: loanOf(r.loan_id)?.loan_code ?? null, new_code: loanOf(r.new_loan_id)?.loan_code ?? null,
            customer: name(r.loan_id),
            old_outstanding: num(r.old_outstanding), capitalized: num(r.capitalized_interest), principal: (0, glCore_1.round2)(num(r.old_outstanding) + num(r.capitalized_interest)),
            rates: `${Number(r.old_rate)}% → ${Number(r.new_rate)}%`, terms: `${r.old_term} → ${r.new_term}`, reason: r.reason, by: nameOf(r.approved_by),
        })),
    };
};
const income = async (query) => {
    const range = rangeOf(query);
    // ຄ່າໃຊ້ຈ່າຍເງິນແຮ / ໜີ້ສູນ (ບັນຊີ 5250) ຈາກປຶ້ມ — ຕາມວັນທີລາຍການ
    const expenseId = (await (0, ledger_1.roleAccounts)(["LOAN_PROVISION_EXPENSE"])).get("LOAN_PROVISION_EXPENSE");
    const [received, upfront, expenses] = await Promise.all([(0, reports_1.incomeByMonth)(range), (0, reports_1.upfrontFeesByMonth)(range), expenseId ? (0, reports_1.expenseByMonth)(expenseId, range) : []]);
    const [receivedOf, upfrontOf, expenseOf] = [(0, group_1.firstBy)(received, (r) => r.month), (0, group_1.firstBy)(upfront, (r) => r.month), (0, group_1.firstBy)(expenses, (r) => r.month)];
    const data = [];
    for (const m = (0, moment_1.default)(range.from).startOf("month"); m.isSameOrBefore((0, moment_1.default)(range.to), "month"); m.add(1, "month")) {
        const month = m.format("YYYY-MM");
        const paid = receivedOf(month);
        const [interest, penalty, recovery] = [(0, glCore_1.round2)(paid?.interest), (0, glCore_1.round2)(paid?.penalty), (0, glCore_1.round2)(paid?.recovery)];
        const fees = (0, glCore_1.round2)(num(upfrontOf(month)?.fee) + num(paid?.fee));
        const provision = (0, glCore_1.round2)(expenseOf(month)?.total);
        const total = (0, glCore_1.round2)(interest + fees + penalty + recovery);
        data.push({ month, interest, fees, penalty, recovery, income: total, provision, profit: (0, glCore_1.round2)(total - provision) });
    }
    return { ...range, data };
};
const due = async (query) => {
    const { today, from, to } = aheadOf(query);
    const inRange = await loan_1.LoanInstallment.findAll({ where: { due_date: between({ from, to }) }, attributes: ["loan_id"], group: ["loan_id"], raw: true });
    const loans = inRange.length ? (await loan_1.default.findAll({
        where: { _uuid: inRange.map((r) => r.loan_id), customer_id: { [sequelize_1.Op.ne]: null }, status: ACTIVE },
        attributes: ["_uuid", "loan_code", "counterparty", "customer_id", "product_id", "officer_id", "currency_id", "start_date", "principal", "close_reason"],
    })).filter((l) => !(0, creditPenalty_1.closedSpecially)(l)) : [];
    const ids = loans.map((l) => l._uuid);
    const [installments, payments, look, currencies] = await Promise.all([
        (0, loans_1.installmentsByLoan)(ids), (0, loans_1.paymentsByLoan)(ids),
        (0, names_1.creditNames)({ customers: loans.map((l) => l.customer_id), products: loans.map((l) => l.product_id), officers: loans.map((l) => l.officer_id) }),
        (0, currencies_1.currencyMap)(),
    ]);
    const data = loans.flatMap((loan) => {
        const c = look.customer(loan.customer_id);
        return (0, loanController_1.summarize)(loan, installments(loan._uuid), payments(loan._uuid)).rows
            .filter((r) => r.due_date >= from && r.due_date <= to && (r.due_principal > 0.004 || r.due_interest > 0.004))
            .map((r) => ({
            loan_id: loan._uuid, loan_code: loan.loan_code, date: r.due_date, no: r.no, customer_code: c?.customer_code ?? null, customer: c?.full_name ?? loan.counterparty,
            phone: c?.phone ?? null, product: look.product(loan.product_id)?.name_la ?? null, officer: look.officer(loan.officer_id), currency: currencyOf(currencies, loan.currency_id),
            principal: r.due_principal, interest: r.due_interest, total: (0, glCore_1.round2)(r.due_principal + r.due_interest), late: r.due_date < today,
        }));
    });
    return { from, to, data: data.sort((a, b) => a.date.localeCompare(b.date) || a.loan_code.localeCompare(b.loan_code)) };
};
/**
 * ໜຶ່ງແຖວຕໍ່ງວດທີ່ຄົບກຳນົດໃນຊ່ວງ (ຍອດທີ່ຍັງບໍ່ໄດ້ຮັບ). ຍອດຄ້າງຂອງງວດກ່ອນຊ່ວງ ແລະ ຄ່າປັບ (ຮອດມື້ນີ້) ໃສ່ແຖວທຳອິດຂອງສັນຍາ —
 * ສັນຍາທີ່ມີແຕ່ຍອດຄ້າງ (ບໍ່ມີງວດໃນຊ່ວງ) ກໍ່ຂຶ້ນ ເປັນແຖວວັນທີ from ບໍ່ມີເລກງວດ
 */
const autodebit = async (query) => {
    const { today, from, to } = aheadOf(query);
    if (from > to)
        throw new glCore_1.GlError("ວັນທີເລີ່ມຕ້ອງບໍ່ຫຼັງວັນທີສິ້ນສຸດ");
    const loans = (await loan_1.default.findAll({ where: { customer_id: { [sequelize_1.Op.ne]: null }, status: ACTIVE, repay_mode: 2, closed_date: null } })).filter((l) => !(0, creditPenalty_1.closedSpecially)(l));
    const ids = loans.map((l) => l._uuid);
    const [installments, payments, penalties, bankOf, currencies, look] = await Promise.all([
        (0, loans_1.installmentsByLoan)(ids), (0, loans_1.paymentsByLoan)(ids), (0, loans_1.penaltiesByLoan)(ids),
        (0, group_1.rowsById)(bankModel_1.default, loans.map((l) => l.repay_bank_id), ["abbr", "name_la"]),
        (0, currencies_1.currencyMap)(),
        (0, names_1.creditNames)({ customers: loans.map((l) => l.customer_id), products: loans.map((l) => l.product_id) }),
    ]);
    const data = loans.flatMap((loan) => {
        const stored = installments(loan._uuid);
        const paid = payments(loan._uuid);
        const { rows: schedule, summary } = (0, loanController_1.summarize)(loan, stored, paid);
        if (summary.closed)
            return [];
        const open = schedule.filter((x) => x.due_principal > 0.004 || x.due_interest > 0.004);
        const inRange = open.filter((x) => x.due_date >= from && x.due_date <= to);
        const arrears = (0, glCore_1.round2)(open.filter((x) => x.due_date < from).reduce((n, x) => n + x.due_principal + x.due_interest, 0));
        if (!inRange.length && arrears <= 0.004)
            return [];
        const penalty = (0, creditPenalty_1.penaltyState)(loan, stored, paid, penalties(loan._uuid), today, (0, loanSchedule_1.decimalsOf)(currencies.get(Number(loan.currency_id))?.name)).due;
        const c = look.customer(loan.customer_id);
        const bank = bankOf(loan.repay_bank_id);
        const base = {
            loan_id: loan._uuid, loan_code: loan.loan_code, contract_no: loan.contract_no, customer_code: c?.customer_code ?? null, customer: c?.full_name ?? loan.counterparty,
            phone: c?.phone ?? null, product: look.product(loan.product_id)?.name_la ?? null, currency: currencyOf(currencies, loan.currency_id),
            bank_id: bank?._uuid ?? null, bank: bank?.abbr ?? null, bank_name: bank?.name_la ?? null, account_no: loan.repay_account_no, account_name: loan.repay_account_name,
        };
        const lines = inRange.length ? inRange.map((r) => ({ date: r.due_date, no: r.no, installment: (0, glCore_1.round2)(r.due_principal + r.due_interest) })) : [{ date: from, no: null, installment: 0 }];
        return lines.map((line, i) => {
            const extra = i === 0 ? { arrears, penalty } : { arrears: 0, penalty: 0 };
            return { ...base, ...line, ...extra, arrears_only: !inRange.length, total: (0, glCore_1.round2)(line.installment + extra.arrears + extra.penalty) };
        });
    });
    return { from, to, data: data.sort((a, b) => String(a.bank ?? "").localeCompare(String(b.bank ?? "")) || a.date.localeCompare(b.date) || a.loan_code.localeCompare(b.loan_code)) };
};
const APPLICATION_STATUS = ["", "draft", "pending", "approved", "rejected", "disbursed", "cancelled"];
const applications = async (query) => {
    const range = rangeOf(query);
    const apps = await loanCredit_1.LoanApplication.findAll({
        where: { apply_date: between(range) }, order: [["apply_date", "DESC"], ["_uuid", "DESC"]], raw: true,
        attributes: ["_uuid", "application_no", "apply_date", "customer_id", "product_id", "officer_id", "requested_amount", "approved_amount", "status", "reject_reason", "created_by"],
    });
    const [approvals, look] = await Promise.all([
        apps.length ? loanCredit_1.LoanApproval.findAll({
            where: { application_id: apps.map((a) => a._uuid), decision: [1, 2, 3] }, attributes: ["application_id", "approver_id", "decision", "decided_at"], order: [["_uuid", "ASC"]], raw: true,
        }) : [],
        (0, names_1.creditNames)({ customers: apps.map((a) => a.customer_id), products: apps.map((a) => a.product_id), officers: apps.map((a) => a.officer_id) }),
    ]);
    const nameOf = await (0, users_1.userNames)(approvals.map((a) => a.approver_id), apps.map((a) => a.created_by));
    const approvalsOf = (0, group_1.rowsBy)(approvals, (a) => a.application_id);
    return {
        ...range,
        data: apps.map((a) => {
            const mine = approvalsOf(a._uuid);
            const last = mine[mine.length - 1];
            return {
                _uuid: a._uuid, application_no: a.application_no, date: a.apply_date, customer: look.customer(a.customer_id)?.full_name ?? null,
                product: look.product(a.product_id)?.name_la ?? null, officer: look.officer(a.officer_id), requested: num(a.requested_amount),
                approved: a.approved_amount === null ? null : num(a.approved_amount), status: APPLICATION_STATUS[Number(a.status)] ?? "draft",
                approvers: mine.filter((x) => Number(x.decision) === 1).map((x) => nameOf(x.approver_id)).filter(Boolean).join(", "),
                decided: last ? (0, moment_1.default)(last.decided_at).format("YYYY-MM-DD") : null,
                days: last ? Math.max(0, (0, moment_1.default)(last.decided_at).startOf("day").diff((0, moment_1.default)(a.apply_date), "days")) : null,
                by: nameOf(a.created_by), reason: a.reject_reason,
            };
        }),
    };
};
const followups = async (query) => {
    const range = rangeOf(query);
    const [logs, notices] = await Promise.all([
        loanCredit_1.LoanCollection.findAll({ where: { contact_date: within(range) }, order: [["contact_date", "DESC"]], raw: true }),
        loanCredit_1.LoanNotice.findAll({ where: { sent_at: within(range) }, order: [["sent_at", "DESC"]], raw: true }),
    ]);
    const [{ loan: loanOf, name }, nameOf] = await Promise.all([loansWithCustomers([...logs, ...notices].map((r) => r.loan_id)), (0, users_1.userNames)(logs.map((l) => l.created_by))]);
    const who = (loanId) => ({ loan_code: loanOf(loanId)?.loan_code ?? null, customer: name(loanId) });
    return {
        ...range,
        data: [
            ...logs.map((l) => ({ kind: "contact", date: l.contact_date, loan_id: l.loan_id, ...who(l.loan_id), method: l.method, result: l.result,
                promise_date: l.promise_date, promise_amount: num(l.promise_amount), note: l.note, by: nameOf(l.created_by) })),
            ...notices.map((n) => ({ kind: "notice", date: n.sent_at, loan_id: n.loan_id, ...who(n.loan_id), method: 2, result: null,
                promise_date: null, promise_amount: 0, note: n.message, by: n.phone })),
        ].sort(newestFirst),
    };
};
const classes = async (query) => {
    const to = String(query.to ?? (0, moment_1.default)((0, journalHelpers_1.todayLao)()).subtract(1, "month").format("YYYY-MM")).slice(0, 7);
    const from = String(query.from ?? (0, moment_1.default)(to, "YYYY-MM").subtract(11, "months").format("YYYY-MM")).slice(0, 7);
    const [totals, rules] = await Promise.all([(0, reports_1.classTotals)({ from, to }), loanCredit_1.LoanClassRule.findAll({ order: [["loan_class", "ASC"]], raw: true })]);
    const ruleOf = (0, group_1.firstBy)(rules, (r) => r.loan_class);
    return {
        from, to,
        data: [...(0, group_1.groupBy)(totals, (r) => r.period)].sort(([a], [b]) => b.localeCompare(a)).map(([period, list]) => {
            const sum = (rows, pick) => (0, glCore_1.round2)(rows.reduce((n, r) => n + num(pick(r)), 0));
            const total = sum(list, (r) => r.outstanding);
            const npl = sum(list.filter((r) => ruleOf(r.loan_class)?.is_npl), (r) => r.outstanding);
            return {
                period, contracts: list.reduce((n, r) => n + Number(r.n), 0), total,
                ...Object.fromEntries(rules.map((rule) => [rule.class_code, sum(list.filter((r) => r.loan_class === rule.loan_class), (r) => r.outstanding)])),
                npl, npl_ratio: total > 0 ? (0, glCore_1.round2)((npl / total) * 100) : 0, provision: sum(list, (r) => r.provision),
            };
        }),
    };
};
const REPORTS = new Map(Object.entries({
    portfolio, disbursements, collections, collaterals, officers, writeoffs, cancelled, waivers, restructures, income, due, autodebit, applications, followups, classes,
}));
const getCreditReport = async (req, res) => {
    try {
        if (!(await (0, glCore_1.glReady)()))
            throw new glCore_1.GlError("ຍັງບໍ່ໄດ້ເປີດໃຊ້ລະບົບບັນຊີຄູ່");
        const report = REPORTS.get(req.params.type);
        if (!report)
            throw new glCore_1.GlError("ບໍ່ພົບລາຍງານ");
        res.status(200).json(await report(req.query));
    }
    catch (error) {
        (0, loanController_1.fail)(res, error, "Error getting credit report");
    }
};
exports.getCreditReport = getCreditReport;
