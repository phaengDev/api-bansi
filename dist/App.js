"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const server_1 = __importDefault(require("./server"));
const database_1 = __importDefault(require("./config/database"));
const autoSync_1 = require("./utils/autoSync");
const seedDefaults_1 = require("./utils/seedDefaults");
const tenantSchema_1 = require("./utils/tenantSchema");
const glSeed_1 = require("./controllers/bansi/glSeed");
const notificationController_1 = require("./controllers/hr/notificationController");
const myWorkPlanController_1 = require("./controllers/hr/myWorkPlanController");
const checkoutReminder_1 = require("./controllers/hr/checkoutReminder");
const movementController_1 = require("./controllers/hr/movementController");
const resignationController_1 = require("./controllers/hr/resignationController");
const crmController_1 = require("./controllers/crm/crmController");
const arapReminder_1 = require("./controllers/bansi/arapReminder");
const meetingReminder_1 = require("./controllers/hr/meetingReminder");
const budgetRequestReminder_1 = require("./controllers/hr/budgetRequestReminder");
const os_1 = require("os");
const PORT = process.env.PORT || 8888;
const getPositiveNumber = (value, fallback) => {
    const parsedValue = Number(value);
    return Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : fallback;
};
const retryDelay = getPositiveNumber(process.env.DB_RETRY_DELAY_MS, 5000);
const wait = (milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
});
const getLocalIpAddresses = () => {
    const addresses = Object.values((0, os_1.networkInterfaces)()).flatMap((networkInterface) => (networkInterface ?? [])
        .filter(({ family, internal }) => family === "IPv4" && !internal)
        .map(({ address }) => address));
    return [...new Set(addresses)];
};
async function connectDatabase() {
    let attempt = 1;
    while (true) {
        try {
            await database_1.default.authenticate();
            console.log("✅ Database connected");
            return;
        }
        catch (error) {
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
    await (0, autoSync_1.runAutoSync)();
    // ຫຼາຍບໍລິສັດ: ບໍລິສັດເລີ່ມຕົ້ນ, ແຖວເກົ່າ → ບໍລິສັດດຽວ, unique/index ຕໍ່ບໍລິສັດ (utils/tenantSchema)
    await (0, tenantSchema_1.ensureTenantSchema)().catch((error) => console.error("❌ ensureTenantSchema:", error?.parent?.sqlMessage ?? error));
    // ສ່ວນກາງ: index, ສະກຸນເງິນ, ລະດັບຜູ້ໃຊ້, ແຂວງ/ເມືອງ (ສະເພາະທີ່ຍັງບໍ່ມີ)
    await (0, seedDefaults_1.seedDefaults)().catch((error) => console.error("❌ seedDefaults:", error?.parent?.sqlMessage ?? error));
    await (0, glSeed_1.seedGlDefaults)().catch((error) => console.error("❌ seedGlDefaults:", error?.parent?.sqlMessage ?? error));
    // ຂອງແຕ່ລະບໍລິສັດ: ເມນູ, ຕັ້ງຄ່າບັນຊີ, ຜັງບັນຊີ + ບົດບາດ (ສະເພາະທີ່ຍັງບໍ່ມີ) — ລົ້ມເຫຼວກໍ່ເປີດ server ຕໍ່
    await (0, tenantSchema_1.forEachCompany)(async () => {
        await (0, seedDefaults_1.seedCompanyDefaults)();
        await (0, glSeed_1.seedGlCompany)();
    }, "seed company").catch((error) => console.error("❌ seed companies:", error));
    // ແຈ້ງວັນເກີດທຸກມື້ 08:00 (ເດັ້ງຂຶ້ນຈໍມືຖື)
    (0, notificationController_1.scheduleBirthdayNotifications)();
    // ເຕືອນແຜນວຽກທີ່ຍັງບໍ່ສຳເລັດຂອງມື້ນີ້ທຸກມື້ 07:30 (ເດັ້ງຂຶ້ນຈໍມືຖື)
    (0, myWorkPlanController_1.scheduleWorkPlanReminders)();
    // ຮອດເວລາເລີກວຽກ ເຕືອນຄົນທີ່ຍັງບໍ່ສະແກນອອກ (ສຽງເວົ້າ "ຢ່າລືມກົດອອກວຽກ")
    (0, checkoutReminder_1.scheduleCheckoutReminders)();
    // ການເຄື່ອນໄຫວພະນັກງານທີ່ອະນຸມັດແລ້ວ ແລະ ຮອດວັນມີຜົນ → ປ່ຽນຂໍ້ມູນພະນັກງານເອງ (ທຸກຊົ່ວໂມງ)
    (0, movementController_1.scheduleMovementApply)();
    // ການລາອອກທີ່ອະນຸມັດແລ້ວ ແລະ ຜ່ານມື້ສຸດທ້າຍ → ສະຖານະລາອອກ + ປິດບັນຊີ (ທຸກຊົ່ວໂມງ)
    (0, resignationController_1.scheduleResignationFinish)();
    // CRM: ຮອດມື້ນັດຕິດຕາມໃບສະເໜີລາຄາ → ແຈ້ງເຈົ້າຂອງ + ຜູ້ຕິດຕາມ (ທຸກຊົ່ວໂມງ ຕັ້ງແຕ່ 08:00)
    (0, crmController_1.scheduleCrmReminders)();
    // ລູກໜີ້ / ເຈົ້າໜີ້ ເກີນກຳນົດ / ຄົບມື້ນີ້ / ໃກ້ຄົບ → ແຈ້ງຜູ້ໃຊ້ເວັບທີ່ມີເມນູນັ້ນ (ທຸກມື້ 08:00, ສະເພາະເວັບ)
    (0, arapReminder_1.scheduleArApReminders)();
    // ການປະຊຸມ: ເຕືອນຜູ້ເຂົ້າຮ່ວມ 1 ມື້ ແລະ 30 ນາທີ ກ່ອນເລີ່ມ (ເດັ້ງຂຶ້ນຈໍມືຖື)
    (0, meetingReminder_1.scheduleMeetingReminders)();
    // ສະເໜີງົບ: ໄດ້ຮັບເງິນແລ້ວ ຍັງບໍ່ສະຫຼຸບ
    (0, budgetRequestReminder_1.scheduleBudgetRequestReminders)();
    server_1.default.listen(PORT, () => {
        console.log(`🚀 Server running at:`);
        console.log(`   Local:   http://localhost:${PORT}`);
        getLocalIpAddresses().forEach((ipAddress) => {
            console.log(`   Network: http://${ipAddress}:${PORT}`);
        });
    });
}
void startServer();
