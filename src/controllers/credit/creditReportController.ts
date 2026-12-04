import { Request, Response } from "express";
import { Op, col, fn } from "sequelize";
import moment from "moment";
import Loan, { LoanInstallment, LoanPayment } from "../../models/loan";
import JournalEntry from "../../models/journalEntry";
import TreasuryAccount from "../../models/treasuryAcount";
import Banks from "../../models/bankModel";
import {
  LoanApplication, LoanApproval, LoanClassRule, LoanCollateral, LoanCollection, LoanCustomer, LoanNotice, LoanPenalty, LoanRestructure, LoanWriteoff,
} from "../../models/loanCredit";
import { GlError, glReady, round2 } from "../bansi/glCore";
import { toDateOnly } from "../bansi/bansiHelpers";
import { todayLao } from "../bansi/journalHelpers";
import { fail, summarize } from "../bansi/loanController";
import { closedSpecially, penaltyState } from "./creditPenalty";
import { portfolioAt } from "./riskController";
import { decimalsOf } from "../../utils/loanSchedule";
import { roleAccounts } from "../../queries/accounting/ledger";
import { currencyMap } from "../../queries/currencies";
import { firstBy, groupBy, rowsBy, rowsById } from "../../queries/group";
import { installmentsByLoan, paymentsByLoan, penaltiesByLoan } from "../../queries/credit/loans";
import { creditNames } from "../../queries/credit/names";
import { classTotals, collectedByOfficer, disbursedByOfficer, expenseByMonth, incomeByMonth, upfrontFeesByMonth } from "../../queries/credit/reports";
import { userNames } from "../../queries/users";

/**
 * ລາຍງານສິນເຊື່ອ — GET /credit/report/:type (ໜຶ່ງຟັງຊັນຕໍ່ລາຍງານ, ຊື່ຢູ່ REPORTS)
 *  portfolio ?as_of     ສັນຍາທີ່ຍັງຄ້າງ ພ້ອມມື້ກາຍກຳນົດ, ຊັ້ນໜີ້ ແລະ ເງິນແຮ (ຄາດຄະເນ)
 *  disbursements ?from&to   ການປ່ອຍກູ້ (ລວມສັນຍາທີ່ອອກຈາກການປັບໂຄງສ້າງ)
 *  collections ?from&to     ການຮັບຊຳລະ ແຍກ ຕົ້ນ / ດອກ / ຄ່າປັບ / ຄ່າທຳນຽມ
 *  collaterals              ທະບຽນຫຼັກຊັບ
 *  officers ?from&to        ຜົນງານພະນັກງານສິນເຊື່ອ
 *  writeoffs                ໜີ້ສູນ ແລະ ຍອດເກັບຄືນ
 *  cancelled ?from&to       ການຊຳລະທີ່ຍົກເລີກ, ຄຳຮ້ອງທີ່ປະຕິເສດ / ຍົກເລີກ, ການຕັດໜີ້ສູນ / ປັບໂຄງສ້າງ ທີ່ຍົກເລີກ
 *  waivers ?from&to         ການຍົກເວັ້ນຄ່າປັບ
 *  restructures ?from&to    ການປັບໂຄງສ້າງໜີ້
 *  income ?from&to          ລາຍຮັບ ແລະ ກຳໄລຂອງສິນເຊື່ອ ລາຍເດືອນ (ດອກ + ຄ່າທຳນຽມ + ຄ່າປັບ + ເກັບຄືນ − ເງິນແຮ / ໜີ້ສູນ)
 *  due ?from&to             ກຳນົດເກັບເງິນ: ງວດທີ່ຄົບກຳນົດໃນຊ່ວງ (ຍອດທີ່ຍັງບໍ່ໄດ້ຮັບ)
 *  autodebit ?from&to       ລາຍການຕັດບັນຊີອັດຕະໂນມັດ (ສົ່ງໃຫ້ທະນາຄານ): ສັນຍາທີ່ repay_mode 2 — ງວດທີ່ຄົບກຳນົດໃນຊ່ວງ + ຍອດຄ້າງກ່ອນຊ່ວງ + ຄ່າປັບ
 *  applications ?from&to    ຄຳຮ້ອງ ແລະ ການອະນຸມັດ (ຂັ້ນ, ຜູ້ອະນຸມັດ, ຈັກມື້ຈຶ່ງຕັດສິນ)
 *  followups ?from&to       ບັນທຶກການຕິດຕາມ ແລະ ແຈ້ງເຕືອນ
 *  classes ?from&to (YYYY-MM)  ປະຫວັດຈັດຊັ້ນໜີ້ ແລະ ເງິນແຮ ລາຍເດືອນ
 */

type Query = Request["query"];

const num = (v: unknown) => Number(v) || 0;
const ACTIVE = 1;
const CANCELLED = 2;

const rangeOf = (query: Query) => {
  const today = todayLao();
  const from = toDateOnly(query.from) ?? moment(today).startOf("month").format("YYYY-MM-DD");
  const to = toDateOnly(query.to) ?? today;
  if (from > to) throw new GlError("ວັນທີເລີ່ມຕ້ອງບໍ່ຫຼັງວັນທີສິ້ນສຸດ");
  return { from, to };
};
/** ຊ່ວງ 30 ມື້ຂ້າງໜ້າ (ລາຍງານການເກັບເງິນ) */
const aheadOf = (query: Query) => {
  const today = todayLao();
  return { today, from: toDateOnly(query.from) ?? today, to: toDateOnly(query.to) ?? moment(today).add(30, "days").format("YYYY-MM-DD") };
};
const between = ({ from, to }: { from: string; to: string }) => ({ [Op.between]: [from, to] });
/** ຖັນວັນທີ-ເວລາ ຢູ່ໃນຊ່ວງມື້ from – to (ລວມທັງສອງມື້) */
const within = ({ from, to }: { from: string; to: string }) => ({ [Op.between]: [new Date(`${from}T00:00:00`), new Date(`${to}T23:59:59`)] });
const newestFirst = (a: { date: unknown }, b: { date: unknown }) => +new Date(b.date as Date) - +new Date(a.date as Date);

const currencyOf = (currencies: Map<number, any>, id: unknown) => {
  const cur = currencies.get(Number(id));
  return cur ? { name: cur.name, genus: cur.genus } : null;
};

type LoanName = Pick<Loan, "loan_code" | "counterparty" | "customer_id" | "currency_id">;
/** ສັນຍາສິນເຊື່ອ (ມີລູກຄ້າ) ຂອງຫຼາຍ id — ເງິນກູ້ທົ່ວໄປ = null */
const creditLoans = async (ids: unknown[]) => {
  const loanOf = await rowsById<LoanName>(Loan, ids, ["loan_code", "counterparty", "customer_id", "currency_id"]);
  return (id: unknown) => {
    const loan = loanOf(id);
    return loan?.customer_id ? loan : null;
  };
};

/** ສັນຍາ + ຊື່ລູກຄ້າ ຂອງຫຼາຍ id: name(id) = ຊື່ລູກຄ້າ ຫຼື ຊື່ໃນສັນຍາ */
const loansWithCustomers = async (ids: unknown[]) => {
  const loan = await creditLoans(ids);
  const { customer } = await creditNames({ customers: ids.map((id) => loan(id)?.customer_id) });
  return { loan, customer, name: (id: unknown) => customer(loan(id)?.customer_id)?.full_name ?? loan(id)?.counterparty ?? null };
};

const portfolio = async (query: Query) => {
  const asOf = toDateOnly(query.as_of) ?? todayLao();
  const rows = await portfolioAt(asOf);
  const look = await creditNames({ customers: rows.map((r) => r.customer_id), products: rows.map((r) => r.product_id), officers: rows.map((r) => r.officer_id) });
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

const disbursements = async (query: Query) => {
  const range = rangeOf(query);
  const [loans, currencies] = await Promise.all([
    Loan.findAll({
      where: { customer_id: { [Op.ne]: null }, status: ACTIVE, start_date: between(range) }, order: [["start_date", "ASC"], ["loan_code", "ASC"]], raw: true,
      attributes: ["_uuid", "loan_code", "counterparty", "customer_id", "product_id", "officer_id", "application_id", "currency_id", "start_date", "principal", "upfront_fee", "annual_rate", "term"],
    }),
    currencyMap(),
  ]);
  const look = await creditNames({ customers: loans.map((l) => l.customer_id), products: loans.map((l) => l.product_id), officers: loans.map((l) => l.officer_id) });
  return {
    ...range,
    data: loans.map((l) => {
      const c = look.customer(l.customer_id);
      return {
        loan_id: l._uuid, loan_code: l.loan_code, date: l.start_date, customer_code: c?.customer_code ?? null, customer: c?.full_name ?? l.counterparty,
        product: look.product(l.product_id)?.name_la ?? null, officer: look.officer(l.officer_id), currency: currencyOf(currencies, l.currency_id),
        principal: num(l.principal), upfront_fee: num(l.upfront_fee), net: round2(num(l.principal) - num(l.upfront_fee)),
        annual_rate: Number(l.annual_rate), term: l.term, restructured: !l.application_id,
      };
    }),
  };
};

const collections = async (query: Query) => {
  const range = rangeOf(query);
  const [received, writeoffs, currencies] = await Promise.all([
    LoanPayment.findAll({
      where: { status: ACTIVE, pay_date: between(range) }, order: [["pay_date", "ASC"], ["_uuid", "ASC"]], raw: true,
      attributes: ["_uuid", "loan_id", "number", "pay_date", "treasury_account_id", "principal", "interest", "penalty", "fee", "payment_type", "reference", "created_by"],
    }),
    LoanWriteoff.findAll({ where: { status: ACTIVE }, attributes: ["loan_id", "writeoff_date"], raw: true }),
    currencyMap(),
  ]);
  const { loan: loanOf, customer } = await loansWithCustomers(received.map((p) => p.loan_id));
  const payments = received.filter((p) => loanOf(p.loan_id));
  const [nameOf, treasury] = await Promise.all([
    userNames(payments.map((p) => p.created_by)),
    rowsById<{ acountName: string }>(TreasuryAccount, payments.map((p) => p.treasury_account_id), ["acountName"]),
  ]);
  const writeoffOf = firstBy(writeoffs, (w) => w.loan_id);
  return {
    ...range,
    data: payments.map((p) => {
      const loan = loanOf(p.loan_id)!;
      const c = customer(loan.customer_id);
      const wo = writeoffOf(p.loan_id);
      return {
        payment_id: p._uuid, number: p.number, date: p.pay_date, loan_id: p.loan_id, loan_code: loan.loan_code,
        customer_code: c?.customer_code ?? null, customer: c?.full_name ?? loan.counterparty, currency: currencyOf(currencies, loan.currency_id),
        principal: num(p.principal), interest: num(p.interest), penalty: num(p.penalty), fee: num(p.fee),
        total: round2(num(p.principal) + num(p.interest) + num(p.penalty) + num(p.fee)), payment_type: p.payment_type,
        recovery: !!wo && String(p.pay_date) >= String(wo.writeoff_date),
        account: treasury(p.treasury_account_id)?.acountName ?? null,
        reference: p.reference, by: nameOf(p.created_by),
      };
    }),
  };
};

/** ທຸກຫຼັກຊັບ + ສັນຍາທີ່ຄ້ຳ; to_return = ຍັງຖືຢູ່ ແຕ່ສັນຍາປິດ (ຈ່າຍຄົບ / ປິດກ່ອນກຳນົດ) ແລ້ວ → ຕ້ອງສົ່ງຄືນລູກຄ້າ */
const collaterals = async () => {
  const rows = await LoanCollateral.findAll({ order: [["status", "ASC"], ["_uuid", "DESC"]], raw: true });
  const [loanOf, { customer }] = await Promise.all([
    rowsById<Pick<Loan, "_uuid" | "loan_code" | "closed_date" | "close_reason">>(Loan, rows.map((r) => r.loan_id), ["loan_code", "closed_date", "close_reason"]),
    creditNames({ customers: rows.map((r) => r.customer_id) }),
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
const officers = async (query: Query) => {
  const range = rangeOf(query);
  const [rows, disbursed, collected, fresh] = await Promise.all([
    portfolioAt(range.to),
    disbursedByOfficer(range),
    collectedByOfficer(range),
    LoanCustomer.findAll({ where: { createdAt: within(range) }, attributes: ["officer_id", [fn("COUNT", col("_uuid")), "n"]], group: ["officer_id"], raw: true }),
  ]);
  const idOf = (r: { officer_id: unknown }) => Number(r.officer_id) || 0;
  const mineOf = rowsBy(rows, idOf);
  const [disbursedOf, collectedOf, freshOf] = [firstBy(disbursed, idOf), firstBy(collected, idOf), firstBy(fresh, idOf)];
  const ids = [...new Set([...rows, ...disbursed, ...collected, ...fresh].map(idOf))];
  const look = await creditNames({ officers: ids });
  const data = ids.map((id) => {
    const mine = mineOf(id);
    const sum = (list: typeof rows, pick: (r: (typeof rows)[number]) => number) => round2(list.reduce((n, r) => n + pick(r), 0));
    const outstanding = sum(mine, (r) => r.outstanding);
    const par30 = sum(mine.filter((r) => r.days_overdue >= 30), (r) => r.outstanding);
    const npl = sum(mine.filter((r) => r.is_npl), (r) => r.outstanding);
    return {
      officer_id: id || null, officer: id ? look.officer(id) : null,
      customers: new Set(mine.map((r) => r.customer_id)).size, contracts: mine.length, outstanding,
      overdue_contracts: mine.filter((r) => r.days_overdue > 0).length, par30, par30_ratio: outstanding > 0 ? round2((par30 / outstanding) * 100) : 0,
      npl, npl_ratio: outstanding > 0 ? round2((npl / outstanding) * 100) : 0, provision: sum(mine, (r) => r.provision_amount),
      disbursed_count: num(disbursedOf(id)?.n), disbursed: round2(disbursedOf(id)?.total),
      collected: round2(collectedOf(id)?.total), collected_interest: round2(collectedOf(id)?.interest),
      new_customers: num((freshOf(id) as any)?.n),
    };
  }).filter((r) => r.contracts || r.disbursed_count || r.collected || r.new_customers)
    .sort((a, b) => b.outstanding - a.outstanding);
  return { ...range, data };
};

const writeoffs = async () => {
  const rows = await LoanWriteoff.findAll({ where: { status: ACTIVE }, order: [["writeoff_date", "DESC"]], raw: true });
  const [{ loan: loanOf, customer, name }, nameOf, currencies] = await Promise.all([
    loansWithCustomers(rows.map((r) => r.loan_id)), userNames(rows.map((r) => r.approved_by)), currencyMap(),
  ]);
  return {
    data: rows.map((r) => {
      const loan = loanOf(r.loan_id);
      const total = round2(num(r.principal) + num(r.interest) + num(r.penalty));
      return {
        _uuid: r._uuid, loan_id: r.loan_id, loan_code: loan?.loan_code ?? null, date: r.writeoff_date, customer_code: customer(loan?.customer_id)?.customer_code ?? null,
        customer: name(r.loan_id), currency: currencyOf(currencies, loan?.currency_id),
        principal: num(r.principal), interest: num(r.interest), penalty: num(r.penalty), total, recovered: num(r.recovered_amount),
        remaining: round2(total - num(r.recovered_amount)), reason: r.reason, by: nameOf(r.approved_by),
      };
    }),
  };
};

const cancelled = async (query: Query) => {
  const range = rangeOf(query);
  const updatedAt = within(range);
  const [undone, apps, writeoffRows, restructureRows] = await Promise.all([
    LoanPayment.findAll({ where: { status: CANCELLED, updatedAt }, raw: true }),
    LoanApplication.findAll({ where: { status: [4, 6], updatedAt }, attributes: ["_uuid", "status", "application_no", "customer_id", "requested_amount", "reject_reason", "note", "updatedAt"], raw: true }),
    LoanWriteoff.findAll({ where: { status: CANCELLED, updatedAt }, raw: true }),
    LoanRestructure.findAll({ where: { status: CANCELLED, updatedAt }, raw: true }),
  ]);
  const [loanOf, originals, approvals] = await Promise.all([
    creditLoans([...undone, ...writeoffRows, ...restructureRows].map((r) => r.loan_id)),
    undone.length ? JournalEntry.findAll({
      where: { source_type: "LOAN_PAYMENT", source_id: undone.map((p) => String(p._uuid)), reversal_of: null }, attributes: ["source_id", "reversed_by"], raw: true,
    }) : [],
    // ສະເພາະການຕັດສິນ (decision 1–3) — ແຖວ "ສົ່ງໃຫ້ພິຈາລະນາ" (4) ບໍ່ແມ່ນຜູ້ປະຕິເສດ
    apps.length ? LoanApproval.findAll({
      where: { application_id: apps.map((a) => a._uuid), decision: [1, 2, 3] }, attributes: ["application_id", "approver_id"], order: [["_uuid", "DESC"]], raw: true,
    }) : [],
  ]);
  const payments = undone.filter((p) => loanOf(p.loan_id));
  const originalOf = firstBy(originals as any[], (e) => String(e.source_id));
  const lastApproval = firstBy(approvals, (a) => a.application_id);
  // ຜູ້ຍົກເລີກການຊຳລະ = ຜູ້ສ້າງໃບກັບລາຍການ (reversal) ຂອງໃບຊຳລະນັ້ນ
  const reversalOf = await rowsById<{ created_by: number | null; entry_number: string }>(JournalEntry, (originals as any[]).map((e) => e.reversed_by), ["created_by", "entry_number"]);
  const [{ customer }, nameOf] = await Promise.all([
    creditNames({ customers: [...[...payments, ...writeoffRows, ...restructureRows].map((r) => loanOf(r.loan_id)?.customer_id), ...apps.map((a) => a.customer_id)] }),
    userNames(
      payments.map((p) => reversalOf(originalOf(String(p._uuid))?.reversed_by)?.created_by), approvals.map((a) => a.approver_id),
      writeoffRows.map((w) => w.created_by), restructureRows.map((r) => r.created_by),
    ),
  ]);
  const customerOf = (loanId: number) => customer(loanOf(loanId)?.customer_id)?.full_name ?? null;
  const undoneRow = (kind: string, r: LoanWriteoff | LoanRestructure, amount: unknown) => {
    const code = loanOf(r.loan_id)?.loan_code ?? null;
    return { kind, date: (r as any).updatedAt, doc: code, loan_id: r.loan_id, loan_code: code, customer: customerOf(r.loan_id), amount: num(amount), reason: r.reason, ref: null, by: nameOf(r.created_by) };
  };
  return {
    ...range,
    data: [
      ...payments.map((p) => {
        const loan = loanOf(p.loan_id);
        const reversal = reversalOf(originalOf(String(p._uuid))?.reversed_by);
        return {
          kind: "payment", date: p.updatedAt, doc: p.number, loan_id: p.loan_id, loan_code: loan?.loan_code ?? null, customer: customerOf(p.loan_id) ?? loan?.counterparty ?? null,
          amount: round2(num(p.principal) + num(p.interest) + num(p.fee) + num(p.penalty)), reason: p.note, ref: reversal?.entry_number ?? null, by: nameOf(reversal?.created_by),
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

const waivers = async (query: Query) => {
  const range = rangeOf(query);
  const rows = await LoanPenalty.findAll({ where: { status: 3, calc_date: between(range) }, order: [["calc_date", "DESC"], ["_uuid", "DESC"]], raw: true });
  const [{ loan: loanOf, name }, nameOf] = await Promise.all([loansWithCustomers(rows.map((r) => r.loan_id)), userNames(rows.map((r) => r.waived_by))]);
  return {
    ...range,
    data: rows.map((r) => ({
      _uuid: r._uuid, date: r.calc_date, loan_id: r.loan_id, loan_code: loanOf(r.loan_id)?.loan_code ?? null, customer: name(r.loan_id),
      installment_no: r.installment_no, days_late: r.days_late, amount: num(r.waived_amount), reason: r.waive_reason, by: nameOf(r.waived_by),
    })),
  };
};

const restructures = async (query: Query) => {
  const range = rangeOf(query);
  const rows = await LoanRestructure.findAll({ where: { status: ACTIVE, restructure_date: between(range) }, order: [["restructure_date", "DESC"]], raw: true });
  const [{ loan: loanOf, name }, nameOf] = await Promise.all([
    loansWithCustomers(rows.flatMap((r) => [r.loan_id, r.new_loan_id])), userNames(rows.map((r) => r.approved_by)),
  ]);
  return {
    ...range,
    data: rows.map((r) => ({
      _uuid: r._uuid, date: r.restructure_date, loan_id: r.new_loan_id ?? r.loan_id, loan_code: loanOf(r.loan_id)?.loan_code ?? null, new_code: loanOf(r.new_loan_id)?.loan_code ?? null,
      customer: name(r.loan_id),
      old_outstanding: num(r.old_outstanding), capitalized: num(r.capitalized_interest), principal: round2(num(r.old_outstanding) + num(r.capitalized_interest)),
      rates: `${Number(r.old_rate)}% → ${Number(r.new_rate)}%`, terms: `${r.old_term} → ${r.new_term}`, reason: r.reason, by: nameOf(r.approved_by),
    })),
  };
};

const income = async (query: Query) => {
  const range = rangeOf(query);
  // ຄ່າໃຊ້ຈ່າຍເງິນແຮ / ໜີ້ສູນ (ບັນຊີ 5250) ຈາກປຶ້ມ — ຕາມວັນທີລາຍການ
  const expenseId = (await roleAccounts(["LOAN_PROVISION_EXPENSE"])).get("LOAN_PROVISION_EXPENSE");
  const [received, upfront, expenses] = await Promise.all([incomeByMonth(range), upfrontFeesByMonth(range), expenseId ? expenseByMonth(expenseId, range) : []]);
  const [receivedOf, upfrontOf, expenseOf] = [firstBy(received, (r) => r.month), firstBy(upfront, (r) => r.month), firstBy(expenses, (r) => r.month)];
  const data = [];
  for (const m = moment(range.from).startOf("month"); m.isSameOrBefore(moment(range.to), "month"); m.add(1, "month")) {
    const month = m.format("YYYY-MM");
    const paid = receivedOf(month);
    const [interest, penalty, recovery] = [round2(paid?.interest), round2(paid?.penalty), round2(paid?.recovery)];
    const fees = round2(num(upfrontOf(month)?.fee) + num(paid?.fee));
    const provision = round2(expenseOf(month)?.total);
    const total = round2(interest + fees + penalty + recovery);
    data.push({ month, interest, fees, penalty, recovery, income: total, provision, profit: round2(total - provision) });
  }
  return { ...range, data };
};

const due = async (query: Query) => {
  const { today, from, to } = aheadOf(query);
  const inRange = await LoanInstallment.findAll({ where: { due_date: between({ from, to }) }, attributes: ["loan_id"], group: ["loan_id"], raw: true });
  const loans = inRange.length ? (await Loan.findAll({
    where: { _uuid: inRange.map((r) => r.loan_id), customer_id: { [Op.ne]: null }, status: ACTIVE },
    attributes: ["_uuid", "loan_code", "counterparty", "customer_id", "product_id", "officer_id", "currency_id", "start_date", "principal", "close_reason"],
  })).filter((l) => !closedSpecially(l)) : [];
  const ids = loans.map((l) => l._uuid);
  const [installments, payments, look, currencies] = await Promise.all([
    installmentsByLoan(ids), paymentsByLoan(ids),
    creditNames({ customers: loans.map((l) => l.customer_id), products: loans.map((l) => l.product_id), officers: loans.map((l) => l.officer_id) }),
    currencyMap(),
  ]);
  const data = loans.flatMap((loan) => {
    const c = look.customer(loan.customer_id);
    return summarize(loan, installments(loan._uuid), payments(loan._uuid)).rows
      .filter((r) => r.due_date >= from && r.due_date <= to && (r.due_principal > 0.004 || r.due_interest > 0.004))
      .map((r) => ({
        loan_id: loan._uuid, loan_code: loan.loan_code, date: r.due_date, no: r.no, customer_code: c?.customer_code ?? null, customer: c?.full_name ?? loan.counterparty,
        phone: c?.phone ?? null, product: look.product(loan.product_id)?.name_la ?? null, officer: look.officer(loan.officer_id), currency: currencyOf(currencies, loan.currency_id),
        principal: r.due_principal, interest: r.due_interest, total: round2(r.due_principal + r.due_interest), late: r.due_date < today,
      }));
  });
  return { from, to, data: data.sort((a, b) => a.date.localeCompare(b.date) || a.loan_code.localeCompare(b.loan_code)) };
};

/**
 * ໜຶ່ງແຖວຕໍ່ງວດທີ່ຄົບກຳນົດໃນຊ່ວງ (ຍອດທີ່ຍັງບໍ່ໄດ້ຮັບ). ຍອດຄ້າງຂອງງວດກ່ອນຊ່ວງ ແລະ ຄ່າປັບ (ຮອດມື້ນີ້) ໃສ່ແຖວທຳອິດຂອງສັນຍາ —
 * ສັນຍາທີ່ມີແຕ່ຍອດຄ້າງ (ບໍ່ມີງວດໃນຊ່ວງ) ກໍ່ຂຶ້ນ ເປັນແຖວວັນທີ from ບໍ່ມີເລກງວດ
 */
const autodebit = async (query: Query) => {
  const { today, from, to } = aheadOf(query);
  if (from > to) throw new GlError("ວັນທີເລີ່ມຕ້ອງບໍ່ຫຼັງວັນທີສິ້ນສຸດ");
  const loans = (await Loan.findAll({ where: { customer_id: { [Op.ne]: null }, status: ACTIVE, repay_mode: 2, closed_date: null } })).filter((l) => !closedSpecially(l));
  const ids = loans.map((l) => l._uuid);
  const [installments, payments, penalties, bankOf, currencies, look] = await Promise.all([
    installmentsByLoan(ids), paymentsByLoan(ids), penaltiesByLoan(ids),
    rowsById<{ _uuid: number; abbr: string | null; name_la: string | null }>(Banks, loans.map((l) => l.repay_bank_id), ["abbr", "name_la"]),
    currencyMap(),
    creditNames({ customers: loans.map((l) => l.customer_id), products: loans.map((l) => l.product_id) }),
  ]);
  const data = loans.flatMap((loan) => {
    const stored = installments(loan._uuid);
    const paid = payments(loan._uuid);
    const { rows: schedule, summary } = summarize(loan, stored, paid);
    if (summary.closed) return [];
    const open = schedule.filter((x) => x.due_principal > 0.004 || x.due_interest > 0.004);
    const inRange = open.filter((x) => x.due_date >= from && x.due_date <= to);
    const arrears = round2(open.filter((x) => x.due_date < from).reduce((n, x) => n + x.due_principal + x.due_interest, 0));
    if (!inRange.length && arrears <= 0.004) return [];
    const penalty = penaltyState(loan, stored, paid, penalties(loan._uuid), today, decimalsOf(currencies.get(Number(loan.currency_id))?.name)).due;
    const c = look.customer(loan.customer_id);
    const bank = bankOf(loan.repay_bank_id);
    const base = {
      loan_id: loan._uuid, loan_code: loan.loan_code, contract_no: loan.contract_no, customer_code: c?.customer_code ?? null, customer: c?.full_name ?? loan.counterparty,
      phone: c?.phone ?? null, product: look.product(loan.product_id)?.name_la ?? null, currency: currencyOf(currencies, loan.currency_id),
      bank_id: bank?._uuid ?? null, bank: bank?.abbr ?? null, bank_name: bank?.name_la ?? null, account_no: loan.repay_account_no, account_name: loan.repay_account_name,
    };
    const lines = inRange.length ? inRange.map((r) => ({ date: r.due_date, no: r.no, installment: round2(r.due_principal + r.due_interest) })) : [{ date: from, no: null, installment: 0 }];
    return lines.map((line, i) => {
      const extra = i === 0 ? { arrears, penalty } : { arrears: 0, penalty: 0 };
      return { ...base, ...line, ...extra, arrears_only: !inRange.length, total: round2(line.installment + extra.arrears + extra.penalty) };
    });
  });
  return { from, to, data: data.sort((a, b) => String(a.bank ?? "").localeCompare(String(b.bank ?? "")) || a.date.localeCompare(b.date) || a.loan_code.localeCompare(b.loan_code)) };
};

const APPLICATION_STATUS = ["", "draft", "pending", "approved", "rejected", "disbursed", "cancelled"];
const applications = async (query: Query) => {
  const range = rangeOf(query);
  const apps = await LoanApplication.findAll({
    where: { apply_date: between(range) }, order: [["apply_date", "DESC"], ["_uuid", "DESC"]], raw: true,
    attributes: ["_uuid", "application_no", "apply_date", "customer_id", "product_id", "officer_id", "requested_amount", "approved_amount", "status", "reject_reason", "created_by"],
  });
  const [approvals, look] = await Promise.all([
    apps.length ? LoanApproval.findAll({
      where: { application_id: apps.map((a) => a._uuid), decision: [1, 2, 3] }, attributes: ["application_id", "approver_id", "decision", "decided_at"], order: [["_uuid", "ASC"]], raw: true,
    }) : [],
    creditNames({ customers: apps.map((a) => a.customer_id), products: apps.map((a) => a.product_id), officers: apps.map((a) => a.officer_id) }),
  ]);
  const nameOf = await userNames(approvals.map((a) => a.approver_id), apps.map((a) => a.created_by));
  const approvalsOf = rowsBy(approvals, (a) => a.application_id);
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
        decided: last ? moment(last.decided_at).format("YYYY-MM-DD") : null,
        days: last ? Math.max(0, moment(last.decided_at).startOf("day").diff(moment(a.apply_date), "days")) : null,
        by: nameOf(a.created_by), reason: a.reject_reason,
      };
    }),
  };
};

const followups = async (query: Query) => {
  const range = rangeOf(query);
  const [logs, notices] = await Promise.all([
    LoanCollection.findAll({ where: { contact_date: within(range) }, order: [["contact_date", "DESC"]], raw: true }),
    LoanNotice.findAll({ where: { sent_at: within(range) }, order: [["sent_at", "DESC"]], raw: true }),
  ]);
  const [{ loan: loanOf, name }, nameOf] = await Promise.all([loansWithCustomers([...logs, ...notices].map((r) => r.loan_id)), userNames(logs.map((l) => l.created_by))]);
  const who = (loanId: number) => ({ loan_code: loanOf(loanId)?.loan_code ?? null, customer: name(loanId) });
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

const classes = async (query: Query) => {
  const to = String(query.to ?? moment(todayLao()).subtract(1, "month").format("YYYY-MM")).slice(0, 7);
  const from = String(query.from ?? moment(to, "YYYY-MM").subtract(11, "months").format("YYYY-MM")).slice(0, 7);
  const [totals, rules] = await Promise.all([classTotals({ from, to }), LoanClassRule.findAll({ order: [["loan_class", "ASC"]], raw: true })]);
  const ruleOf = firstBy(rules, (r) => r.loan_class);
  return {
    from, to,
    data: [...groupBy(totals, (r) => r.period)].sort(([a], [b]) => b.localeCompare(a)).map(([period, list]) => {
      const sum = (rows: typeof list, pick: (r: (typeof list)[number]) => unknown) => round2(rows.reduce((n, r) => n + num(pick(r)), 0));
      const total = sum(list, (r) => r.outstanding);
      const npl = sum(list.filter((r) => ruleOf(r.loan_class)?.is_npl), (r) => r.outstanding);
      return {
        period, contracts: list.reduce((n, r) => n + Number(r.n), 0), total,
        ...Object.fromEntries(rules.map((rule) => [rule.class_code, sum(list.filter((r) => r.loan_class === rule.loan_class), (r) => r.outstanding)])),
        npl, npl_ratio: total > 0 ? round2((npl / total) * 100) : 0, provision: sum(list, (r) => r.provision),
      };
    }),
  };
};

const REPORTS = new Map<string, (query: Query) => Promise<object>>(Object.entries({
  portfolio, disbursements, collections, collaterals, officers, writeoffs, cancelled, waivers, restructures, income, due, autodebit, applications, followups, classes,
}));

export const getCreditReport = async (req: Request<{ type: string }>, res: Response) => {
  try {
    if (!(await glReady())) throw new GlError("ຍັງບໍ່ໄດ້ເປີດໃຊ້ລະບົບບັນຊີຄູ່");
    const report = REPORTS.get(req.params.type);
    if (!report) throw new GlError("ບໍ່ພົບລາຍງານ");
    res.status(200).json(await report(req.query));
  } catch (error) {
    fail(res, error, "Error getting credit report");
  }
};
