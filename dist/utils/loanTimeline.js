"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.timelineOf = void 0;
const moment_1 = __importDefault(require("moment"));
const loanSchedule_1 = require("./loanSchedule");
const daysBetween = (from, to) => (0, moment_1.default)(to).diff((0, moment_1.default)(from), "days");
const timelineOf = (startDate, stored, payments, today, closedSpecially, decimals) => {
    const rows = (0, loanSchedule_1.withPeriodStart)(startDate, stored);
    const sorted = [...payments].sort((a, b) => a.pay_date.localeCompare(b.pay_date) || a._uuid - b._uuid);
    const shares = new Map();
    const paidOn = new Map();
    let before = new Map((0, loanSchedule_1.allocatePaid)(rows, 0, 0).map((r) => [r.no, r]));
    let principal = 0;
    let interest = 0;
    for (const p of sorted) {
        principal += p.principal;
        interest += p.interest;
        const after = (0, loanSchedule_1.allocatePaid)(rows, principal, interest);
        for (const r of after) {
            if (r.settled)
                continue;
            const was = before.get(r.no);
            const sharePrincipal = (0, loanSchedule_1.roundTo)(r.paid_principal - (was?.paid_principal ?? 0), decimals);
            const shareInterest = (0, loanSchedule_1.roundTo)(r.paid_interest - (was?.paid_interest ?? 0), decimals);
            if (sharePrincipal > 0.004 || shareInterest > 0.004) {
                shares.set(r.no, [...(shares.get(r.no) ?? []), { _uuid: p._uuid, number: p.number, pay_date: p.pay_date, principal: sharePrincipal, interest: shareInterest, payment_type: p.payment_type }]);
            }
            if (!paidOn.has(r.no) && r.due_principal <= 0.004 && r.due_interest <= 0.004 && r.principal + r.interest > 0.004)
                paidOn.set(r.no, p.pay_date);
        }
        before = new Map(after.map((r) => [r.no, r]));
    }
    return [...before.values()].sort((a, b) => a.no - b.no).map((r) => {
        const amount = (0, loanSchedule_1.roundTo)(r.principal + r.interest, decimals);
        const on = paidOn.get(r.no) ?? null;
        const paid = r.paid_principal + r.paid_interest;
        const status = r.settled ? "settled"
            : on ? (on <= r.due_date ? "on_time" : "late")
                : amount <= 0.004 ? (r.due_date <= today ? "on_time" : "upcoming")
                    : closedSpecially ? "closed"
                        : r.due_date < today ? "overdue"
                            : paid > 0.004 ? "partial" : "upcoming";
        const days = on ? daysBetween(r.due_date, on) : status === "overdue" ? daysBetween(r.due_date, today) : 0;
        return {
            no: r.no, due_date: r.due_date, principal: r.principal, interest: r.interest, amount,
            paid_principal: r.paid_principal, paid_interest: r.paid_interest,
            paid_on: on, days, status, payments: shares.get(r.no) ?? [],
        };
    });
};
exports.timelineOf = timelineOf;
