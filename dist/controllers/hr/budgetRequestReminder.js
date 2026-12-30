"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduleBudgetRequestReminders = exports.remindUnsettledBudgets = void 0;
const moment_1 = __importDefault(require("moment"));
const sequelize_1 = require("sequelize");
const budgetRequest_1 = require("../../models/budgetRequest");
const tenantSchema_1 = require("../../utils/tenantSchema");
const tenant_1 = require("../../utils/tenant");
const plans_1 = require("../../utils/plans");
const budgetRequestKit_1 = require("./budgetRequestKit");
const workCalendar_1 = require("./workCalendar");
/**
 * ເຕືອນຜູ້ສະເໜີງົບທີ່ໄດ້ຮັບເງິນແລ້ວ ແຕ່ຍັງບໍ່ສະຫຼຸບ (ໃຊ້ຈິງ + ໃບບິນ): ມື້ຄົບກຳນົດ (settle_due) ແລ້ວທຸກ REPEAT_DAYS ມື້ ຈົນກວ່າຈະສະຫຼຸບ.
 * ຕັ້ງແຕ່ 08:00 ເວລາລາວ; last_reminded ກັນການເຕືອນຊ້ຳ (server ປິດ-ເປີດກໍ່ບໍ່ຊ້ຳ)
 */
const REMINDER_HOUR = 8;
const REPEAT_DAYS = 3;
const remindUnsettledBudgets = async () => {
    const today = (0, workCalendar_1.todayLao)();
    const rows = await budgetRequest_1.BudgetRequest.findAll({
        where: {
            status: budgetRequest_1.BR_PAID,
            settle_due: { [sequelize_1.Op.lte]: today },
            [sequelize_1.Op.or]: [{ last_reminded: null }, { last_reminded: { [sequelize_1.Op.lte]: (0, moment_1.default)(today).subtract(REPEAT_DAYS, "days").format("YYYY-MM-DD") } }],
        },
    });
    for (const row of rows) {
        // ໝາຍກ່ອນແຈ້ງ — ແຈ້ງບໍ່ສຳເລັດ ດີກວ່າແຈ້ງຊ້ຳທຸກຊົ່ວໂມງ
        await row.update({ last_reminded: today });
        const late = String(row.settle_due) < today;
        await (0, budgetRequestKit_1.notifyProposer)(row, late ? "ຍັງບໍ່ໄດ້ສະຫຼຸບງົບ ⏰" : "ມື້ນີ້ຄົບກຳນົດສະຫຼຸບງົບ ⏰", [
            (0, budgetRequestKit_1.summaryLine)(row, await (0, budgetRequestKit_1.fxOf)(row), row.paid_amount),
            late ? `ຄົບກຳນົດແຕ່ ${(0, budgetRequestKit_1.dayText)(row.settle_due)} — ໃສ່ຍອດໃຊ້ຈິງ ແລະ ແນບໃບບິນ` : "ໃສ່ຍອດໃຊ້ຈິງ ແລະ ແນບໃບບິນ",
        ], null);
    }
    return rows.length;
};
exports.remindUnsettledBudgets = remindUnsettledBudgets;
const scheduleBudgetRequestReminders = () => {
    const run = () => {
        if ((0, workCalendar_1.nowLao)().hour() < REMINDER_HOUR)
            return;
        (0, tenantSchema_1.forEachCompany)(async () => {
            const companyId = (0, tenant_1.currentCompanyId)();
            if (!companyId || !(await (0, plans_1.companyUsesModule)(companyId, "hr")))
                return;
            const sent = await (0, exports.remindUnsettledBudgets)();
            if (sent)
                console.log(`📋 ສະເໜີງົບ: ເຕືອນສະຫຼຸບ ${sent} ໃບ`);
        }, "budget request reminders").catch((error) => console.error("❌ budget request reminders:", error));
    };
    run();
    setInterval(run, 60 * 60 * 1000);
};
exports.scheduleBudgetRequestReminders = scheduleBudgetRequestReminders;
