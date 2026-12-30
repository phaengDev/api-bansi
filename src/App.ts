import app from "./server";
import sequelize from "./config/database";
import { runAutoSync } from "./utils/autoSync";
import { seedCompanyDefaults, seedDefaults } from "./utils/seedDefaults";
import { ensureTenantSchema, forEachCompany } from "./utils/tenantSchema";
import { seedGlCompany, seedGlDefaults } from "./controllers/bansi/glSeed";
import { scheduleBirthdayNotifications } from "./controllers/hr/notificationController";
import { scheduleWorkPlanReminders } from "./controllers/hr/myWorkPlanController";
import { scheduleCheckoutReminders } from "./controllers/hr/checkoutReminder";
import { scheduleMovementApply } from "./controllers/hr/movementController";
import { scheduleResignationFinish } from "./controllers/hr/resignationController";
import { scheduleCrmReminders } from "./controllers/crm/crmController";
import { scheduleArApReminders } from "./controllers/bansi/arapReminder";
import { scheduleMeetingReminders } from "./controllers/hr/meetingReminder";
import { scheduleBudgetRequestReminders } from "./controllers/hr/budgetRequestReminder";
import { networkInterfaces } from "os";

const PORT = process.env.PORT || 8888;

const getPositiveNumber = (value: string | undefined, fallback: number) => {
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : fallback;
};

const retryDelay = getPositiveNumber(process.env.DB_RETRY_DELAY_MS, 5000);
const wait = (milliseconds: number) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
});

const getLocalIpAddresses = () => {
    const addresses = Object.values(networkInterfaces()).flatMap((networkInterface) =>
        (networkInterface ?? [])
            .filter(({ family, internal }) => family === "IPv4" && !internal)
            .map(({ address }) => address)
    );

    return [...new Set(addresses)];
};

async function connectDatabase() {
    let attempt = 1;

    while (true) {
        try {
            await sequelize.authenticate();
            console.log("✅ Database connected");
            return;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`❌ Database connection attempt ${attempt} failed: ${message}`);
            console.log(`🔄 Retrying database connection in ${retryDelay}ms...`);
            attempt += 1;
            await wait(retryDelay);
        }
    }
}

async function startServer() {
    await connectDatabase();
    // ສ້າງ/ປັບຕາຕະລາງທຸກ model ທີ່ເອີ້ນ autoSync() (ບໍ່ລຶບຂໍ້ມູນ)
    await runAutoSync();
    // ຫຼາຍບໍລິສັດ: ບໍລິສັດເລີ່ມຕົ້ນ, ແຖວເກົ່າ → ບໍລິສັດດຽວ, unique/index ຕໍ່ບໍລິສັດ (utils/tenantSchema)
    await ensureTenantSchema().catch((error) => console.error("❌ ensureTenantSchema:", (error as any)?.parent?.sqlMessage ?? error));
    // ສ່ວນກາງ: index, ສະກຸນເງິນ, ລະດັບຜູ້ໃຊ້, ແຂວງ/ເມືອງ (ສະເພາະທີ່ຍັງບໍ່ມີ)
    await seedDefaults().catch((error) => console.error("❌ seedDefaults:", (error as any)?.parent?.sqlMessage ?? error));
    await seedGlDefaults().catch((error) => console.error("❌ seedGlDefaults:", (error as any)?.parent?.sqlMessage ?? error));
    // ຂອງແຕ່ລະບໍລິສັດ: ເມນູ, ຕັ້ງຄ່າບັນຊີ, ຜັງບັນຊີ + ບົດບາດ (ສະເພາະທີ່ຍັງບໍ່ມີ) — ລົ້ມເຫຼວກໍ່ເປີດ server ຕໍ່
    await forEachCompany(async () => {
      await seedCompanyDefaults();
      await seedGlCompany();
    }, "seed company").catch((error) => console.error("❌ seed companies:", error));
    // ແຈ້ງວັນເກີດທຸກມື້ 08:00 (ເດັ້ງຂຶ້ນຈໍມືຖື)
    scheduleBirthdayNotifications();
    // ເຕືອນແຜນວຽກທີ່ຍັງບໍ່ສຳເລັດຂອງມື້ນີ້ທຸກມື້ 07:30 (ເດັ້ງຂຶ້ນຈໍມືຖື)
    scheduleWorkPlanReminders();
    // ຮອດເວລາເລີກວຽກ ເຕືອນຄົນທີ່ຍັງບໍ່ສະແກນອອກ (ສຽງເວົ້າ "ຢ່າລືມກົດອອກວຽກ")
    scheduleCheckoutReminders();
    // ການເຄື່ອນໄຫວພະນັກງານທີ່ອະນຸມັດແລ້ວ ແລະ ຮອດວັນມີຜົນ → ປ່ຽນຂໍ້ມູນພະນັກງານເອງ (ທຸກຊົ່ວໂມງ)
    scheduleMovementApply();
    // ການລາອອກທີ່ອະນຸມັດແລ້ວ ແລະ ຜ່ານມື້ສຸດທ້າຍ → ສະຖານະລາອອກ + ປິດບັນຊີ (ທຸກຊົ່ວໂມງ)
    scheduleResignationFinish();
    // CRM: ຮອດມື້ນັດຕິດຕາມໃບສະເໜີລາຄາ → ແຈ້ງເຈົ້າຂອງ + ຜູ້ຕິດຕາມ (ທຸກຊົ່ວໂມງ ຕັ້ງແຕ່ 08:00)
    scheduleCrmReminders();
    // ລູກໜີ້ / ເຈົ້າໜີ້ ເກີນກຳນົດ / ຄົບມື້ນີ້ / ໃກ້ຄົບ → ແຈ້ງຜູ້ໃຊ້ເວັບທີ່ມີເມນູນັ້ນ (ທຸກມື້ 08:00, ສະເພາະເວັບ)
    scheduleArApReminders();
    // ການປະຊຸມ: ເຕືອນຜູ້ເຂົ້າຮ່ວມ 1 ມື້ ແລະ 30 ນາທີ ກ່ອນເລີ່ມ (ເດັ້ງຂຶ້ນຈໍມືຖື)
    scheduleMeetingReminders();
    // ສະເໜີງົບ: ໄດ້ຮັບເງິນແລ້ວ ຍັງບໍ່ສະຫຼຸບ
    scheduleBudgetRequestReminders();
    app.listen(PORT, () => {
        console.log(`🚀 Server running at:`);
        console.log(`   Local:   http://localhost:${PORT}`);
        getLocalIpAddresses().forEach((ipAddress) => {
            console.log(`   Network: http://${ipAddress}:${PORT}`);
        });
    });
}

void startServer();
