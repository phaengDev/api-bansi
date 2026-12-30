import moment from "moment";
import { Op } from "sequelize";
import { BR_PAID, BudgetRequest } from "../../models/budgetRequest";
import { forEachCompany } from "../../utils/tenantSchema";
import { currentCompanyId } from "../../utils/tenant";
import { companyUsesModule } from "../../utils/plans";
import { dayText, fxOf, notifyProposer, summaryLine } from "./budgetRequestKit";
import { nowLao, todayLao } from "./workCalendar";

/**
 * ເຕືອນຜູ້ສະເໜີງົບທີ່ໄດ້ຮັບເງິນແລ້ວ ແຕ່ຍັງບໍ່ສະຫຼຸບ (ໃຊ້ຈິງ + ໃບບິນ): ມື້ຄົບກຳນົດ (settle_due) ແລ້ວທຸກ REPEAT_DAYS ມື້ ຈົນກວ່າຈະສະຫຼຸບ.
 * ຕັ້ງແຕ່ 08:00 ເວລາລາວ; last_reminded ກັນການເຕືອນຊ້ຳ (server ປິດ-ເປີດກໍ່ບໍ່ຊ້ຳ)
 */
const REMINDER_HOUR = 8;
const REPEAT_DAYS = 3;

export const remindUnsettledBudgets = async () => {
  const today = todayLao();
  const rows = await BudgetRequest.findAll({
    where: {
      status: BR_PAID,
      settle_due: { [Op.lte]: today },
      [Op.or]: [{ last_reminded: null }, { last_reminded: { [Op.lte]: moment(today).subtract(REPEAT_DAYS, "days").format("YYYY-MM-DD") } }],
    },
  });
  for (const row of rows) {
    // ໝາຍກ່ອນແຈ້ງ — ແຈ້ງບໍ່ສຳເລັດ ດີກວ່າແຈ້ງຊ້ຳທຸກຊົ່ວໂມງ
    await row.update({ last_reminded: today });
    const late = String(row.settle_due) < today;
    await notifyProposer(row, late ? "ຍັງບໍ່ໄດ້ສະຫຼຸບງົບ ⏰" : "ມື້ນີ້ຄົບກຳນົດສະຫຼຸບງົບ ⏰", [
      summaryLine(row, await fxOf(row), row.paid_amount),
      late ? `ຄົບກຳນົດແຕ່ ${dayText(row.settle_due)} — ໃສ່ຍອດໃຊ້ຈິງ ແລະ ແນບໃບບິນ` : "ໃສ່ຍອດໃຊ້ຈິງ ແລະ ແນບໃບບິນ",
    ], null);
  }
  return rows.length;
};

export const scheduleBudgetRequestReminders = () => {
  const run = () => {
    if (nowLao().hour() < REMINDER_HOUR) return;
    forEachCompany(async () => {
      const companyId = currentCompanyId();
      if (!companyId || !(await companyUsesModule(companyId, "hr"))) return;
      const sent = await remindUnsettledBudgets();
      if (sent) console.log(`📋 ສະເໜີງົບ: ເຕືອນສະຫຼຸບ ${sent} ໃບ`);
    }, "budget request reminders").catch((error) => console.error("❌ budget request reminders:", error));
  };
  run();
  setInterval(run, 60 * 60 * 1000);
};
