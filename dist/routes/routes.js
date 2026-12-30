"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const uploadFile_1 = require("../utils/uploadFile");
const auth_1 = require("../middleware/auth");
const platformController_1 = require("../controllers/platformController");
const platformBilling_1 = require("../controllers/platformBilling");
const planController_1 = require("../controllers/planController");
const platformAuth_1 = require("../controllers/platformAuth");
const planAccess_1 = require("../middleware/planAccess");
const permission_1 = require("../middleware/permission");
const salaryAccess_1 = require("../middleware/salaryAccess");
const auditRoutes_1 = require("../middleware/auditRoutes");
const recurringExpenseController_1 = require("../controllers/bansi/recurringExpenseController");
const menuAccess_1 = require("../middleware/menuAccess");
const branchAccess_1 = require("../middleware/branchAccess");
const loanController_1 = require("../controllers/bansi/loanController");
const creditController_1 = require("../controllers/credit/creditController");
const creditRouting_1 = require("../controllers/credit/creditRouting");
const collectionController_1 = require("../controllers/credit/collectionController");
const riskController_1 = require("../controllers/credit/riskController");
const creditDocController_1 = require("../controllers/credit/creditDocController");
const creditReportController_1 = require("../controllers/credit/creditReportController");
const auditController_1 = require("../controllers/auditController");
// ເງິນເດືອນ / ເງິນເບີກ / ເງິນ OT ທີ່ຄິດຈາກເງິນເດືອນ — ຊ່ອນສຳລັບຜູ້ທີ່ບໍ່ມີສິດເມນູເງິນເດືອນ (middleware/salaryAccess)
// ເງິນເດືອນ + ສະກຸນເງິນເດືອນ: ຄົນທີ່ບໍ່ມີສິດເງິນເດືອນ ບໍ່ເຫັນ ແລະ ປ່ຽນບໍ່ໄດ້
const hideEmployeeSalary = (0, salaryAccess_1.hideSalaryFields)("basic_salary", "currency_id", "pay_currency");
const hideSummaryMoney = (0, salaryAccess_1.hideSalaryFields)("advance_balance", "last_payroll");
const hideOvertimeEstimate = (0, salaryAccess_1.hideSalaryFields)("estimate");
const userController_1 = require("../controllers/userController");
const currencyController_1 = require("../controllers/currencyController");
const bankController_1 = require("../controllers/bankController");
const menuController_1 = require("../controllers/menuController");
// ======== bansi (ບັນຊີ)
const typeAcountController_1 = require("../controllers/bansi/typeAcountController");
const typeTreasuryController_1 = require("../controllers/bansi/typeTreasuryController");
const treasuryCategoryController_1 = require("../controllers/bansi/treasuryCategoryController");
const treasuryAcountController_1 = require("../controllers/bansi/treasuryAcountController");
const transferMoneyControlle_1 = require("../controllers/bansi/transferMoneyControlle");
const typeinexpController_1 = require("../controllers/bansi/typeinexpController");
const fiscalYearController_1 = require("../controllers/bansi/fiscalYearController");
const exchangeRateController_1 = require("../controllers/bansi/exchangeRateController");
const openingBalanceController_1 = require("../controllers/bansi/openingBalanceController");
const paymentMethodController_1 = require("../controllers/bansi/paymentMethodController");
const journalTypeController_1 = require("../controllers/bansi/journalTypeController");
const menuLockController_1 = require("../controllers/bansi/menuLockController");
const incomeController_1 = require("../controllers/bansi/incomeController");
const expenseController_1 = require("../controllers/bansi/expenseController");
const accountMovement_1 = require("../controllers/bansi/accountMovement");
const docNumberingController_1 = require("../controllers/bansi/docNumberingController");
const taxController_1 = require("../controllers/bansi/taxController");
const accountSettingController_1 = require("../controllers/bansi/accountSettingController");
const taxReportController_1 = require("../controllers/bansi/taxReportController");
const taxPaymentController_1 = require("../controllers/bansi/taxPaymentController");
const fxRevalController_1 = require("../controllers/bansi/fxRevalController");
const closingController_1 = require("../controllers/bansi/closingController");
const fixedAssetController_1 = require("../controllers/bansi/fixedAssetController");
const chartAccountController_1 = require("../controllers/bansi/chartAccountController");
const journalController_1 = require("../controllers/bansi/journalController");
const arapController_1 = require("../controllers/bansi/arapController");
const partnerContactController_1 = require("../controllers/bansi/partnerContactController");
const budgetController_1 = require("../controllers/bansi/budgetController");
// ======== ຂໍ້ມູນພື້ນຖານ (HR)
const departmentController_1 = require("../controllers/hr/departmentController");
const employeeController_1 = require("../controllers/hr/employeeController");
const employeeImportController_1 = require("../controllers/hr/employeeImportController");
const companyController_1 = require("../controllers/hr/companyController");
const appAuthController_1 = require("../controllers/hr/appAuthController");
const aiController_1 = require("../controllers/hr/aiController");
const webAiController_1 = require("../controllers/ai/webAiController");
const webAiFiles_1 = require("../controllers/ai/webAiFiles");
const webAiSpeech_1 = require("../controllers/ai/webAiSpeech");
const voiceController_1 = require("../controllers/hr/voiceController");
const appReleaseController_1 = require("../controllers/hr/appReleaseController");
const myWorkPlanController_1 = require("../controllers/hr/myWorkPlanController");
const myMoneyController_1 = require("../controllers/hr/myMoneyController");
const noteController_1 = require("../controllers/hr/noteController");
const attendanceController_1 = require("../controllers/hr/attendanceController");
const payrollController_1 = require("../controllers/hr/payrollController");
const accountingDesk_1 = require("../controllers/hr/accountingDesk");
const accountingAccess_1 = require("../middleware/accountingAccess");
const leaveController_1 = require("../controllers/hr/leaveController");
const leaveTypeController_1 = require("../controllers/hr/leaveTypeController");
const overtimeController_1 = require("../controllers/hr/overtimeController");
const otRequestController_1 = require("../controllers/hr/otRequestController");
const shiftSwapController_1 = require("../controllers/hr/shiftSwapController");
const historyController_1 = require("../controllers/hr/historyController");
const teamController_1 = require("../controllers/hr/teamController");
const orgController_1 = require("../controllers/hr/orgController");
const positionController_1 = require("../controllers/hr/positionController");
const meetingController_1 = require("../controllers/hr/meetingController");
const meetingMinutesController_1 = require("../controllers/hr/meetingMinutesController");
const meetingHistoryController_1 = require("../controllers/hr/meetingHistoryController");
const meetingRoomController_1 = require("../controllers/hr/meetingRoomController");
const branchController_1 = require("../controllers/hr/branchController");
const mySchedule_1 = require("../controllers/hr/mySchedule");
const shiftController_1 = require("../controllers/hr/shiftController");
const allowanceController_1 = require("../controllers/hr/allowanceController");
const welfareController_1 = require("../controllers/hr/welfareController");
const extraPayController_1 = require("../controllers/hr/extraPayController");
const movementController_1 = require("../controllers/hr/movementController");
const resignationController_1 = require("../controllers/hr/resignationController");
const appraisalController_1 = require("../controllers/hr/appraisalController");
const hrOptionController_1 = require("../controllers/hr/hrOptionController");
const skillController_1 = require("../controllers/hr/skillController");
const resumeController_1 = require("../controllers/hr/resumeController");
const correctionController_1 = require("../controllers/hr/correctionController");
const hrHelpers_1 = require("../controllers/hr/hrHelpers");
const advanceController_1 = require("../controllers/hr/advanceController");
const budgetRequestController_1 = require("../controllers/hr/budgetRequestController");
const budgetRequestMoney_1 = require("../controllers/hr/budgetRequestMoney");
const approvalController_1 = require("../controllers/hr/approvalController");
const hrSummaryController_1 = require("../controllers/hr/hrSummaryController");
const companyDocumentController_1 = require("../controllers/hr/companyDocumentController");
const taskController_1 = require("../controllers/hr/taskController");
const birthdayController_1 = require("../controllers/hr/birthdayController");
const notificationController_1 = require("../controllers/hr/notificationController");
const weatherController_1 = require("../controllers/hr/weatherController");
const translateController_1 = require("../controllers/hr/translateController");
const crmController_1 = require("../controllers/crm/crmController");
const crmReport_1 = require("../controllers/crm/crmReport");
const crmAppController_1 = require("../controllers/crm/crmAppController");
const crmFileController_1 = require("../controllers/crm/crmFileController");
const crmFiles_1 = require("../controllers/crm/crmFiles");
const crmDocTypeController_1 = require("../controllers/crm/crmDocTypeController");
const crmProjectController_1 = require("../controllers/crm/crmProjectController");
const crmTeamController_1 = require("../controllers/crm/crmTeamController");
const assetController_1 = require("../controllers/hr/assetController");
const assetCategories_1 = require("../controllers/hr/assetCategories");
const chatController_1 = require("../controllers/hr/chatController");
const hrHelpers_2 = require("../controllers/hr/hrHelpers");
const router = (0, express_1.Router)();
// ================= public — ທຸກ route ທີ່ຢູ່ເທິງ router.use(verifyToken) ບໍ່ຕ້ອງ login
router.post("/user/login", auth_1.login);
router.get("/public/weather", weatherController_1.getPublicWeather);
// ================= ເຈົ້າຂອງລະບົບ (Ensure Line Office) — ບັນຊີແຍກ (tbl_platform_admin), token ຂອງຕົນເອງ; ບໍ່ຜ່ານ verifyToken ຂອງບໍລິສັດ
router.post("/platform/auth/login", platformAuth_1.platformLogin);
router.post("/platform/auth/office", platformAuth_1.platformLoginWithOffice);
router.get("/platform/me", platformAuth_1.requirePlatformAdmin, platformAuth_1.platformMe);
router.get("/platform/admins", platformAuth_1.requirePlatformAdmin, platformAuth_1.listAdmins);
router.post("/platform/admins", platformAuth_1.requirePlatformAdmin, platformAuth_1.createAdmin);
router.put("/platform/admins/:id", platformAuth_1.requirePlatformAdmin, platformAuth_1.updateAdmin);
router.get("/platform/company", platformAuth_1.requirePlatformAdmin, platformController_1.listCompanies);
router.post("/platform/company", platformAuth_1.requirePlatformAdmin, platformController_1.createCompany);
router.put("/platform/company/:id/status", platformAuth_1.requirePlatformAdmin, platformController_1.setCompanyStatus);
router.put("/platform/company/:id", platformAuth_1.requirePlatformAdmin, hrHelpers_1.companyLogoUpload, platformController_1.updateCompanyInfo);
router.get("/platform/address", platformAuth_1.requirePlatformAdmin, departmentController_1.getProvinces);
router.post("/platform/map-link", platformAuth_1.requirePlatformAdmin, companyController_1.resolveMapLink);
router.put("/platform/company/:id/plan", platformAuth_1.requirePlatformAdmin, planController_1.setCompanyPlan);
router.post("/platform/company/:id/payment", platformAuth_1.requirePlatformAdmin, platformBilling_1.recordPayment);
router.get("/platform/payments", platformAuth_1.requirePlatformAdmin, platformBilling_1.listPayments);
router.delete("/platform/payment/:id", platformAuth_1.requirePlatformAdmin, platformBilling_1.cancelPayment);
router.get("/platform/package", platformAuth_1.requirePlatformAdmin, planController_1.listPackages);
router.post("/platform/package", platformAuth_1.requirePlatformAdmin, planController_1.createPackage);
router.put("/platform/package/:id", platformAuth_1.requirePlatformAdmin, planController_1.updatePackage);
// app ພະນັກງານ — ເຂົ້າດ້ວຍເບີໂທ (20XXXXXXXX) + ລະຫັດຜ່ານ; token ໃຊ້ໄດ້ສະເພາະ route ຂໍ້ມູນຂອງຕົນເອງ (/…/me, /attendance/scan, /app/…)
router.post("/app/login", appAuthController_1.appLogin);
// ລືມລະຫັດຜ່ານ — OTP ທາງ SMS ແລ້ວອອກລະຫັດຜ່ານໃໝ່
router.post("/app/otp/request", appAuthController_1.requestAppOtp);
router.post("/app/otp/verify", appAuthController_1.verifyAppOtp);
// Mac ທີ່ build ແອັບ ອັບໂຫຼດ APK ເອງຫຼັງ build — ກະແຈ APP_RELEASE_KEY ແທນ login
router.post("/app-release/publish", appReleaseController_1.requireReleaseKey, appReleaseController_1.apkUpload, appReleaseController_1.createAppRelease);
// app ພະນັກງານເປີດເອກະສານຂອງວຽກໃນ browser — ລິ້ງເຊັນຊົ່ວຄາວແທນ login (ອອກໂດຍ GET /task/me/file/:id)
router.get("/task/file/open/:token", taskController_1.openTaskFile);
// ໃບລາທີ່ແນບກັບຄຳຂໍລາພັກ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /leave/me/file/:id/link)
router.get("/leave/file/open/:token", leaveController_1.openLeaveFile);
// ໄຟລ໌ຂອງໃບສະເໜີງົບ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /budget-request/me/file/:id/link)
router.get("/budget-request/file/open/:token", budgetRequestController_1.openBudgetFile);
// ໄຟລ໌ຂອງໃບສະເໜີລາຄາ (CRM) ທີ່ app ພະນັກງານເປີດ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /crm/me/quote/:id/file)
router.get("/crm/file/open/:token", crmAppController_1.openCrmFile);
// ໄຟລ໌ໃນແຊັດ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /chat/me/file/:id/link)
router.get("/chat/file/open/:token", chatController_1.openChatFile);
router.get("/user/type", userController_1.getTypeUser);
router.use(auth_1.verifyToken);
// ແພັກເກດຂອງບໍລິສັດ (utils/plans): API ຂອງໂມດູນທີ່ບໍ່ໄດ້ຊື້ = 403, app ພະນັກງານບັນທຶກບໍ່ໄດ້ເມື່ອໝົດອາຍຸ = 402
// (ຜູ້ໃຊ້ເວັບ: ໝົດອາຍຸ = 402 ຢູ່ requirePermission)
router.use(planAccess_1.moduleGate, planAccess_1.appExpiredGuard);
// ແພັກເກດຂອງບໍລິສັດຕົນເອງ (ໂມດູນ, ວັນໝົດອາຍຸ, ຈຳນວນທີ່ໃຊ້) — ໜ້າເວັບໃຊ້ຊ່ອນເມນູ ແລະ ແຈ້ງເຕືອນ
router.get("/company/plan", planController_1.getMyPlan);
// ເວັບ bansi ກວດ token ທຸກເທື່ອທີ່ເປີດເວັບ (ກ່ອນ /user/:id)
router.get("/user/session", auth_1.checkSession);
router.put("/app/password", appAuthController_1.changeAppPassword);
// ຂໍ້ມູນບໍລິສັດສຳລັບ app (token ພະນັກງານເຂົ້າ /company ບໍ່ໄດ້ — ໃຊ້ຂໍ້ມູນດຽວກັນ, ບໍ່ມີລະຫັດ QR)
router.get("/app/company", companyController_1.getCompany);
// ລຸ້ນລ່າສຸດຂອງແອັບ Android ທີ່ HR ອັບໂຫຼດ — ແອັບທຽບເລກ build ແລ້ວຂຶ້ນແຖບອັບເດດ
router.get("/app/release", appReleaseController_1.getLatestAppRelease);
// ຜູ້ຊ່ວຍ AI ໃນເມນູແຜນວຽກ (Claude) — ວາງແຜນ, ສະຫຼຸບ, ຖາມ-ຕອບ ກ່ຽວກັບແຜນວຽກຂອງຕົນເອງ
router.post("/app/ai/chat", webAiFiles_1.webAiUpload, aiController_1.aiChat);
router.post("/app/ai/hello", aiController_1.aiHello);
router.post("/app/ai/speak", aiController_1.aiSpeak);
router.post("/app/ai/transcribe", aiController_1.voiceQuestionUpload, aiController_1.aiTranscribe);
// ສຽງເວົ້າ "ເຂົ້າວຽກຊ້າ / ອອກກ່ອນເວລາ … ນາທີ" (Gemini TTS, ສຽງຕາມເພດ, ເກັບ cache)
router.get("/app/voice/attendance", voiceController_1.getAttendanceVoice);
// ================= ເມນູໜ້າ desktop ບັນຊີ (types 2) + ສະຖານະລັອກ — main = ສະເພາະເມນູທີ່ຜູ້ໃຊ້ໄດ້ສິດ (tbl_users.menu_access),
// all = ທຸກເມນູ (ຟອມຜູ້ໃຊ້ຕິກສິດ)
router.get("/menu/main", menuController_1.getMainMenus);
router.get("/menu/all", menuController_1.getAllMainMenus);
// ================= ຜູ້ຊ່ວຍ AI ຂອງໜ້າເວັບ (Claude) — ວິທີໃຊ້ລະບົບ + ຖາມ / ສະຫຼຸບຂໍ້ມູນຂອງບໍລິສັດຕົນເອງ (ອ່ານຢ່າງດຽວ,
// ຜ່ານ API ດ້ວຍ token ຂອງຄົນຖາມ ແລະ ສະເພາະເມນູທີ່ມີສິດ); token app ພະນັກງານເຂົ້າບໍ່ໄດ້ (ບໍ່ແມ່ນ /me)
router.get("/ai/status", webAiController_1.getWebAiStatus);
router.post("/ai/chat", webAiFiles_1.webAiUpload, webAiController_1.webAiChat);
router.post("/ai/speak", webAiSpeech_1.webAiSpeak);
router.post("/ai/transcribe", aiController_1.voiceQuestionUpload, webAiSpeech_1.webAiTranscribe);
// ================= ປະຫວັດການແກ້ໄຂ / ຍົກເລີກ / ລຶບ (ເລື່ອງສຳຄັນ) — ສະເພາະຜູ້ມີສິດເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ
router.get("/audit/fetch", (0, menuAccess_1.requireMenu)(menuController_1.USER_ADMIN_MENU_PATH, "ທ່ານບໍ່ມີສິດເບິ່ງປະຫວັດການແກ້ໄຂ"), auditController_1.getAuditLogs);
// ================= ສະກຸນເງິນ
router.get("/currency", currencyController_1.getcurrency);
router.put("/currency/:id", (0, permission_1.requirePermission)("updates"), currencyController_1.updateCurrency);
// ========= ບັນຊີຜູ້ໃຊ້ — ສິດກວດຈາກ tbl_users (requirePermission); ປ່ຽນລະຫັດ: ຕົນເອງ (ໃສ່ລະຫັດເກົ່າ) ຫຼື ມີສິດແກ້ໄຂ
// ຈັດການບັນຊີຜູ້ໃຊ້ = ຜູ້ດູແລລະບົບ / ຫົວໜ້າສາຂາ ທີ່ມີເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ (ບໍ່ດັ່ງນັ້ນ ຜູ້ມີສິດແກ້ໄຂທຸກຄົນ ເພີ່ມສິດໃຫ້ຕົນເອງຜ່ານ API ໄດ້)
router.post("/user/create", menuAccess_1.requireUserAdmin, (0, permission_1.requirePermission)("creates"), userController_1.createUser);
router.post("/user/fetch", menuAccess_1.requireUserAdmin, userController_1.getUsers);
router.get("/user/:id", menuAccess_1.requireUserAdmin, userController_1.getUserById);
router.put("/user/password/:id", auditRoutes_1.AUDIT.userPassword, userController_1.updatePassword);
router.put("/user/:id", menuAccess_1.requireUserAdmin, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.userUpdate, userController_1.updateUser);
router.delete("/user/:id", menuAccess_1.requireUserAdmin, (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.userDelete, userController_1.deleteUser);
// ========= ທະນາຄານ — ໂລໂກ້ field "logo" ຫຼື "logos"
router.post("/bank/create", (0, permission_1.requirePermission)("creates"), (0, uploadFile_1.createUpload)('logo').fields([{ name: "logo", maxCount: 1 }, { name: "logos", maxCount: 1 }]), bankController_1.createBank);
router.put("/bank/:id", (0, permission_1.requirePermission)("updates"), (0, uploadFile_1.createUpload)('logo').fields([{ name: "logo", maxCount: 1 }, { name: "logos", maxCount: 1 }]), bankController_1.updateBank);
router.delete("/bank/:id", (0, permission_1.requirePermission)("deletes"), bankController_1.deleteBank);
router.get("/bank/fetch", bankController_1.fetchBank);
router.get("/bank", bankController_1.getBankOption);
// ========= ໝວດບັນຊີ (bansi type account) routes
router.get("/type-account/fetch", typeAcountController_1.getTypeAcount);
router.get("/type-account/option", typeAcountController_1.getTypeAcountOption);
router.post("/type-account/create", (0, permission_1.requirePermission)("creates"), typeAcountController_1.createTypeAcount);
router.put("/type-account/:id", (0, permission_1.requirePermission)("updates"), typeAcountController_1.updateTypeAcount);
// ========= ປະເພດບັນຊີເງິນຄັງ (1021, 1022 … ບໍ່ຜູກສະກຸນເງິນ) — ສະກຸນເງິນຢູ່ /type-treasury ພາຍໃຕ້ມັນ
router.get("/treasury-category/fetch", treasuryCategoryController_1.getTreasuryCategories);
router.post("/treasury-category/create", (0, permission_1.requirePermission)("creates"), treasuryCategoryController_1.createTreasuryCategory);
router.put("/treasury-category/:id", (0, permission_1.requirePermission)("updates"), treasuryCategoryController_1.updateTreasuryCategory);
router.delete("/treasury-category/:id", (0, permission_1.requirePermission)("deletes"), treasuryCategoryController_1.deleteTreasuryCategory);
// ========= ປະເພດບັນຊີ (bansi type treasury) routes — fetch ເປັນ POST ເພາະຮັບ filter { typeId, currencyId } ທາງ body
router.post("/type-treasury/fetch", typeTreasuryController_1.getTypeTreasury);
router.post("/type-treasury/create", (0, permission_1.requirePermission)("creates"), typeTreasuryController_1.createTypeTreasury);
router.put("/type-treasury/:id", (0, permission_1.requirePermission)("updates"), typeTreasuryController_1.updateTypeTreasury);
router.delete("/type-treasury/:id", (0, permission_1.requirePermission)("deletes"), typeTreasuryController_1.deleteTypeTreasury);
router.get("/type-treasury/option", typeTreasuryController_1.getTypeTreasurOption);
router.post("/type-treasury/option", typeTreasuryController_1.getTypeTreasurOption);
router.get("/type-treasury/bytype/:id", typeTreasuryController_1.getTreasurbytype);
// ========= ບັນຊີຄັງ (bansi treasury account) routes
router.post("/treasury-account/fetch", treasuryAcountController_1.getTreasuryAcount);
router.get("/treasury-account/option", treasuryAcountController_1.getAcountOption);
router.post("/treasury-account/option", treasuryAcountController_1.getTreasuryAcountOption);
router.post("/treasury-account/option/except", treasuryAcountController_1.getAcountOptionExcept);
router.post("/treasury-account/create", (0, permission_1.requirePermission)("creates"), treasuryAcountController_1.createTreasuryAcount);
router.get("/treasury-account/typeone/:id", treasuryAcountController_1.getTreasurtypeone);
// ລາກຍ້າຍບັດ — ກ່ອນ /:id ບໍ່ດັ່ງນັ້ນ "sort" ຈະຖືກຈັບເປັນ :id
router.put("/treasury-account/sort", (0, permission_1.requirePermission)("updates"), treasuryAcountController_1.sortTreasuryAccounts);
router.put("/treasury-account/:id", (0, permission_1.requirePermission)("updates"), treasuryAcountController_1.updateTreasuryAcount);
// ========= ໂອນເງິນລະຫວ່າງບັນຊີ (bansi transfer money) routes
router.post("/transfer-money/fetch", transferMoneyControlle_1.getTransferMoney);
router.post("/transfer-money/create", (0, permission_1.requirePermission)("creates"), transferMoneyControlle_1.createTransferMoney);
// ປະຫວັດເງິນເຂົ້າ-ອອກ ຂອງບັນຊີດຽວ (ໜ້າປຶ້ມບັນຊີໃຫຍ່)
router.post("/transfer-money/statement", transferMoneyControlle_1.getAccountStatement);
// ========= ປະເພດລາຍຮັບ-ລາຍຈ່າຍ (bansi finance categories) routes — :id ຂອງ fetch/option ແມ່ນ typestatus (1 ລາຍຮັບ, 2 ລາຍຈ່າຍ), ບໍ່ແມ່ນ base64
router.get("/finance-category/fetch/:id", typeinexpController_1.getTypeInexp);
router.get("/finance-category/option/:id", typeinexpController_1.getTypeInexpOption);
router.post("/finance-category/create", (0, permission_1.requirePermission)("creates"), typeinexpController_1.createTypeInexp);
router.put("/finance-category/:id", (0, permission_1.requirePermission)("updates"), typeinexpController_1.updateTypeInexp);
// ຟອມລາຍຮັບ/ລາຍຈ່າຍ ເພີ່ມລາຍການຍ່ອຍໃໝ່ໄດ້ເລີຍ (ບໍ່ຕ້ອງໄປໜ້າຕັ້ງຄ່າ)
router.post("/finance-category/sub/:id", (0, permission_1.requirePermission)("creates", "updates"), typeinexpController_1.addSubCategory);
// ========= ຕັ້ງຄ່າບັນຊີ (bansi settings)
// ປີການເງິນ
router.get("/fiscal-year/fetch", fiscalYearController_1.getFiscalYears);
router.get("/fiscal-year/option", fiscalYearController_1.getFiscalYearOption);
router.post("/fiscal-year/create", (0, permission_1.requirePermission)("creates"), fiscalYearController_1.createFiscalYear);
router.put("/fiscal-year/current/:id", (0, permission_1.requirePermission)("updates"), fiscalYearController_1.setCurrentFiscalYear);
router.put("/fiscal-year/close/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.fiscalClose, fiscalYearController_1.closeFiscalYear);
router.put("/fiscal-year/reopen/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.fiscalReopen, fiscalYearController_1.reopenFiscalYear);
router.put("/fiscal-year/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.fiscalUpdate, fiscalYearController_1.updateFiscalYear);
router.delete("/fiscal-year/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.fiscalDelete, fiscalYearController_1.deleteFiscalYear);
// ອັດຕາແລກປ່ຽນ (ປະຫວັດ) ຂອງບໍລິສັດເອງ
router.post("/exchange-rate/fetch", exchangeRateController_1.getExchangeRates);
router.post("/exchange-rate/create", (0, permission_1.requirePermission)("creates"), exchangeRateController_1.createExchangeRate);
router.delete("/exchange-rate/:id", (0, permission_1.requirePermission)("deletes"), exchangeRateController_1.deleteExchangeRate);
// ຍອດຍົກມາ — body { fiscal_id } / { fiscal_id, items[] }
router.post("/opening-balance/fetch", openingBalanceController_1.getOpeningBalances);
router.post("/opening-balance/save", (0, permission_1.requirePermission)("creates", "updates"), openingBalanceController_1.saveOpeningBalances);
// ວິທີຊຳລະເງິນ
router.get("/payment-method/fetch", paymentMethodController_1.getPaymentMethods);
router.get("/payment-method/option", paymentMethodController_1.getPaymentMethodOption);
router.post("/payment-method/create", (0, permission_1.requirePermission)("creates"), paymentMethodController_1.createPaymentMethod);
router.put("/payment-method/:id", (0, permission_1.requirePermission)("updates"), paymentMethodController_1.updatePaymentMethod);
// ປະເພດປຶ້ມບັນຊີ
router.get("/journal-type/fetch", journalTypeController_1.getJournalTypes);
router.get("/journal-type/option", journalTypeController_1.getJournalTypeOption);
router.post("/journal-type/create", (0, permission_1.requirePermission)("creates"), journalTypeController_1.createJournalType);
router.put("/journal-type/:id", (0, permission_1.requirePermission)("updates"), journalTypeController_1.updateJournalType);
// ເລກທີເອກະສານ — /next/:code ອອກເລກໃໝ່ (code ເປັນ doc_code ທຳມະດາ ບໍ່ແມ່ນ base64)
router.get("/doc-numbering/fetch", docNumberingController_1.getDocNumberings);
router.get("/doc-numbering/option", docNumberingController_1.getDocNumberingOption);
router.post("/doc-numbering/create", (0, permission_1.requirePermission)("creates"), docNumberingController_1.createDocNumbering);
router.post("/doc-numbering/next/:code", (0, permission_1.requirePermission)("creates"), docNumberingController_1.nextDocNumber);
router.put("/doc-numbering/:id", (0, permission_1.requirePermission)("updates"), docNumberingController_1.updateDocNumbering);
// ອາກອນ
router.get("/tax/fetch", taxController_1.getTaxes);
router.get("/tax/option", taxController_1.getTaxOption);
router.post("/tax/create", (0, permission_1.requirePermission)("creates"), taxController_1.createTax);
router.put("/tax/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.taxUpdate, taxController_1.updateTax);
// ລາຍງານອາກອນ (ຈາກສະໝຸດບັນຊີ)
router.post("/tax/vat-report", taxReportController_1.getVatReport);
router.post("/tax/profit-tax", taxReportController_1.getProfitTax);
router.post("/tax/profit-tax/post", (0, permission_1.requirePermission)("creates", "updates"), taxReportController_1.postProfitTax);
// ອາກອນຫັກ ນ ທີ່ຈ່າຍ
router.post("/wht/fetch", taxReportController_1.getWithholdings);
router.post("/wht/create", (0, permission_1.requirePermission)("creates"), taxReportController_1.createWithholding);
router.put("/wht/cancel/:id", (0, permission_1.requirePermission)("deletes"), taxReportController_1.cancelWithholding);
// ນຳສົ່ງອາກອນໃຫ້ລັດ (ບັນຊີແບບຄົບຕາມມາດຕະຖານ)
router.post("/tax-payment/outstanding", taxPaymentController_1.getTaxOutstanding);
router.post("/tax-payment/fetch", taxPaymentController_1.getTaxPayments);
router.post("/tax-payment/create", (0, permission_1.requirePermission)("creates"), taxPaymentController_1.createTaxPayment);
router.put("/tax-payment/cancel/:id", (0, permission_1.requirePermission)("deletes"), taxPaymentController_1.cancelTaxPayment);
// ປັບມູນຄ່າເງິນຕາຕ່າງປະເທດທ້າຍເດືອນ
router.post("/fx-reval/preview", fxRevalController_1.previewFxReval);
router.post("/fx-reval/post", (0, permission_1.requirePermission)("creates"), fxRevalController_1.postFxReval);
router.delete("/fx-reval/:month", (0, permission_1.requirePermission)("deletes"), fxRevalController_1.undoFxReval);
// ຕັ້ງຄ່າບັນຊີຂອງບໍລິສັດ — ຮູບແບບຕົວເລກ, ເລກອາກອນ, ຜູ້ເຊັນງົບ, ຟັງຊັນທີ່ໃຊ້, ນະໂຍບາຍບັນຊີ
router.get("/account-setting", accountSettingController_1.getAccountSetting);
router.put("/account-setting", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.settingUpdate, accountSettingController_1.updateAccountSetting);
// ປິດງວດປະຈຳເດືອນ (lock_date) + ລາຍການກວດ, ກະທົບຍອດທະນາຄານ
router.get("/period-close/status", closingController_1.getPeriodCloseStatus);
router.put("/period-close/close", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.periodClose, closingController_1.closePeriod);
router.put("/period-close/reopen", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.periodReopen, closingController_1.reopenPeriod);
router.get("/bank-rec/accounts", closingController_1.getBankRecAccounts);
router.post("/bank-rec/history", closingController_1.getBankRecHistory);
router.post("/bank-rec/open", closingController_1.openBankRec);
router.post("/bank-rec/save", (0, permission_1.requirePermission)("creates", "updates"), closingController_1.saveBankRec);
router.delete("/bank-rec/:id", (0, permission_1.requirePermission)("deletes"), closingController_1.deleteBankRec);
// ຊັບສົມບັດຄົງທີ່ — ທະບຽນ, ຄ່າຫຼຸ້ຍຫ້ຽນລາຍເດືອນ, ຈຳໜ່າຍ, ຕາຕະລາງ
// ================= CRM — ໃບສະເໜີລາຄາ ແລະ ການຕິດຕາມ (ຜູ້ມີເມນູ CRM ເຫັນທຸກໃບ; ຄົນອື່ນເຫັນສະເພາະໃບຂອງຕົນ / ທີ່ຕິດຕາມ)
router.get("/crm/summary", crmReport_1.getCrmSummary);
// app ພະນັກງານ: ໃບທີ່ຮັບຜິດຊອບ / ຕິດຕາມ — ເບິ່ງ, ບັນທຶກການຕິດຕາມ / ຄອມເມັນ, ປິດ (ບໍ່ສ້າງ / ແກ້ໄຂ)
router.get("/crm/me/quotes", crmAppController_1.getMyQuotes);
router.get("/crm/me/quote/:id", crmAppController_1.getMyQuote);
router.post("/crm/me/quote/:id/activity", crmAppController_1.addMyQuoteActivity);
router.put("/crm/me/quote/:id/status", crmAppController_1.changeMyQuoteStatus);
router.get("/crm/me/quote/:id/file", crmAppController_1.getMyQuoteFileLink);
router.get("/crm/quote/fetch", crmController_1.getQuotes);
router.post("/crm/quote/create", (0, permission_1.requirePermission)("creates"), crmFiles_1.crmFilesUpload, crmController_1.createQuote);
router.put("/crm/quote/:id/status", (0, permission_1.requirePermission)("updates"), crmController_1.changeQuoteStatus);
router.put("/crm/quote/:id/followers", (0, permission_1.requirePermission)("updates"), crmController_1.updateFollowers);
router.post("/crm/quote/:id/activity", (0, permission_1.requirePermission)("creates", "updates"), crmController_1.addActivity);
// ແກ້ການຕິດຕາມ = ສະເພາະຂອງຕົນເອງ (ກວດໃນ updateActivity)
router.put("/crm/activity/:id", (0, permission_1.requirePermission)("creates", "updates"), crmController_1.updateActivity);
// ລຶບການຕິດຕາມຂອງຕົນເອງ = ສິດບັນທຶກ; ຂອງຄົນອື່ນ = ສິດລຶບ (ກວດໃນ deleteActivity)
router.delete("/crm/activity/:id", (0, permission_1.requirePermission)("creates", "updates", "deletes"), crmController_1.deleteActivity);
// ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ (ລຶບ: ຂອງຕົນເອງ ຫຼື ມີສິດລຶບ — ກວດໃນ crmFileController)
router.post("/crm/quote/:id/files", (0, permission_1.requirePermission)("creates", "updates"), crmFiles_1.crmFilesUpload, crmFileController_1.addQuoteFiles);
router.get("/crm/file/:id", crmFileController_1.downloadCrmFile);
router.delete("/crm/file/:id", (0, permission_1.requirePermission)("creates", "updates", "deletes"), crmFileController_1.deleteCrmFile);
router.get("/crm/quote/:id", crmController_1.getQuote);
router.put("/crm/quote/:id", (0, permission_1.requirePermission)("updates"), crmController_1.updateQuote);
router.delete("/crm/quote/:id", (0, permission_1.requirePermission)("deletes"), crmController_1.deleteQuote);
// ໂປຣເຈັກ + ຂັ້ນຕອນຂອງແຕ່ລະໂປຣເຈັກ, ປະເພດເອກະສານ — ຜູ້ມີເມນູ CRM ຕັ້ງເອງໄດ້ (ກວດໃນ controller)
router.get("/crm/project/fetch", crmProjectController_1.getProjects);
router.post("/crm/project/create", (0, permission_1.requirePermission)("creates"), crmProjectController_1.createProject);
router.post("/crm/project/:id/stage", (0, permission_1.requirePermission)("creates", "updates"), crmProjectController_1.addStage);
router.put("/crm/project/:id", (0, permission_1.requirePermission)("updates"), crmProjectController_1.updateProject);
router.delete("/crm/project/:id", (0, permission_1.requirePermission)("deletes"), crmProjectController_1.deleteProject);
router.get("/crm/doc-type/fetch", crmDocTypeController_1.getDocTypes);
router.put("/crm/doc-type/save", (0, permission_1.requirePermission)("creates", "updates"), crmDocTypeController_1.saveDocTypes);
// ທີມຂາຍ — ຜູ້ມີເມນູ CRM ສ້າງຈາກລູກທີມຂອງຕົນ; ແກ້ / ປິດ / ລຶບ = ຫົວໜ້າທີມ (ກວດໃນ crmTeamController)
router.get("/crm/people", crmTeamController_1.getCrmPeople);
router.get("/crm/team/fetch", crmTeamController_1.getTeams);
router.post("/crm/team/create", (0, permission_1.requirePermission)("creates"), crmTeamController_1.createTeam);
router.put("/crm/team/:id", (0, permission_1.requirePermission)("updates"), crmTeamController_1.updateTeam);
router.delete("/crm/team/:id", (0, permission_1.requirePermission)("deletes"), crmTeamController_1.deleteTeam);
// ================= ລະບົບສິນເຊື່ອ (sql/credit_system.sql) — ຜະລິດຕະພັນ, ລູກຄ້າ, ຫຼັກຊັບ, ຄຳຮ້ອງ → ອະນຸມັດ → ປ່ອຍກູ້, ສັນຍາ
router.get("/credit/product", creditController_1.getProducts);
router.post("/credit/product", (0, permission_1.requirePermission)("creates"), creditController_1.createProduct);
router.put("/credit/product/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditProductUpdate, creditController_1.updateProduct);
router.put("/credit/class-rule", (0, permission_1.requirePermission)("updates"), creditController_1.saveClassRules);
router.get("/credit/customer", creditController_1.getCustomers);
router.get("/credit/customer/:id", creditController_1.getCustomer);
router.post("/credit/customer", (0, permission_1.requirePermission)("creates"), creditController_1.createCustomer);
router.put("/credit/customer/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditCustomerUpdate, creditController_1.updateCustomer);
router.delete("/credit/customer/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditCustomerDelete, creditController_1.deleteCustomer);
router.post("/credit/collateral", (0, permission_1.requirePermission)("creates"), creditController_1.createCollateral);
router.put("/credit/collateral/:id", (0, permission_1.requirePermission)("updates"), creditController_1.updateCollateral);
router.delete("/credit/collateral/:id", (0, permission_1.requirePermission)("deletes"), creditController_1.deleteCollateral);
router.post("/credit/preview", creditController_1.previewApplication);
router.get("/credit/application", creditController_1.getApplications);
router.get("/credit/application/:id", creditController_1.getApplication);
router.post("/credit/application", (0, permission_1.requirePermission)("creates"), creditController_1.createApplication);
router.put("/credit/application/:id", (0, permission_1.requirePermission)("updates"), creditController_1.updateApplication);
router.post("/credit/application/:id/decide", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditAppDecide, creditController_1.decideApplication);
router.post("/credit/application/:id/cancel", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditAppCancel, creditController_1.cancelApplication);
// ສົ່ງໃຫ້ຜູ້ພິຈາລະນາ: ທາງເລືອກ (ອັດຕະໂນມັດ / ຄົນທີ່ຕຳແໜ່ງສູງກວ່າ) ແລະ ປ່ຽນ / ສົ່ງຕໍ່
router.get("/credit/route-options", creditRouting_1.getRouteOptions);
router.post("/credit/application/:id/route", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditAppRoute, creditController_1.routeApplication);
router.post("/credit/application/:id/disburse", (0, permission_1.requirePermission)("creates"), auditRoutes_1.AUDIT.creditDisburse, creditController_1.disburseApplication);
router.delete("/credit/application/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditAppDelete, creditController_1.deleteApplication);
router.get("/credit/contract", creditController_1.getContracts);
router.get("/credit/contract/:id", creditController_1.getContract);
router.post("/credit/contract/:id/undo-disburse", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditUndoDisburse, creditController_1.undoDisbursement);
router.put("/credit/contract/:id/repayment", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditRepayment, creditController_1.updateRepayment);
// ຮັບຊຳລະ (ຄ່າປັບ → ດອກເບ້ຍ → ຕົ້ນທຶນ), ຍົກເວັ້ນຄ່າປັບ, ຕິດຕາມໜີ້, ພາບລວມ
router.post("/credit/contract/:id/quote", collectionController_1.quoteContract);
router.post("/credit/contract/:id/collect", (0, permission_1.requirePermission)("creates"), auditRoutes_1.AUDIT.creditCollect, collectionController_1.collectContract);
router.post("/credit/contract/:id/waive", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditWaive, collectionController_1.waivePenalty);
router.post("/credit/contract/:id/waive/decide", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditWaiveDecide, collectionController_1.decideWaiver);
router.delete("/credit/penalty/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditUndoWaiver, collectionController_1.undoWaiver);
router.get("/credit/collections", collectionController_1.getCollections);
router.post("/credit/collection", (0, permission_1.requirePermission)("creates"), collectionController_1.createCollection);
router.delete("/credit/collection/:id", (0, permission_1.requirePermission)("deletes"), collectionController_1.deleteCollection);
router.get("/credit/dashboard", collectionController_1.getDashboard);
router.get("/credit/calendar", collectionController_1.getDueCalendar);
// ໄລຍະ 3: ຈັດຊັ້ນໜີ້ + ເງິນແຮ, ຕັດໜີ້ສູນ / ເກັບຄືນ, ປັບໂຄງສ້າງ, ເອກະສານ, ແຈ້ງເຕືອນ, ລາຍງານ
router.get("/credit/classification", riskController_1.getClassification);
router.post("/credit/classification", (0, permission_1.requirePermission)("creates"), auditRoutes_1.AUDIT.creditClassify, riskController_1.postClassification);
router.delete("/credit/classification/:period", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditUnclassify, riskController_1.undoClassification);
router.post("/credit/contract/:id/writeoff", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditWriteOff, riskController_1.writeOffContract);
router.delete("/credit/writeoff/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditUndoWriteOff, riskController_1.undoWriteOff);
router.post("/credit/contract/:id/recover", (0, permission_1.requirePermission)("creates"), auditRoutes_1.AUDIT.creditRecover, riskController_1.recoverContract);
router.post("/credit/contract/:id/restructure", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.creditRestructure, riskController_1.restructureContract);
router.delete("/credit/restructure/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.creditUndoRestructure, riskController_1.undoRestructure);
router.get("/credit/document", creditDocController_1.getDocuments);
router.post("/credit/document", (0, permission_1.requirePermission)("creates", "updates"), hrHelpers_1.creditDocUpload, creditDocController_1.uploadDocuments);
router.get("/credit/document/download/:id", creditDocController_1.downloadDocument);
router.delete("/credit/document/:id", (0, permission_1.requirePermission)("deletes"), creditDocController_1.deleteDocument);
router.post("/credit/notice", (0, permission_1.requirePermission)("creates"), creditDocController_1.createNotice);
router.get("/credit/report/:type", creditReportController_1.getCreditReport);
// ================= ເງິນກູ້ຢືມ / ເງິນໃຫ້ກູ້ — ຕາຕະລາງຜ່ອນ, ການຈ່າຍ/ຮັບຄືນ, ດອກເບ້ຍຄ້າງທ້າຍເດືອນ (bansi/loanController)
router.get("/loan/fetch", loanController_1.getLoans);
router.get("/loan/accrual-runs", loanController_1.getAccrualRuns);
router.post("/loan/preview", loanController_1.previewLoan);
router.post("/loan/accrual-preview", loanController_1.previewAccrual);
router.post("/loan/accrue", (0, permission_1.requirePermission)("creates"), loanController_1.runAccrual);
router.delete("/loan/accrue/:month", (0, permission_1.requirePermission)("deletes"), loanController_1.undoAccrual);
router.post("/loan/create", (0, permission_1.requirePermission)("creates"), loanController_1.createLoan);
router.post("/loan/pay/:id", (0, permission_1.requirePermission)("creates"), loanController_1.payLoan);
router.put("/loan/payment/cancel/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.loanPaymentCancel, loanController_1.cancelLoanPayment);
router.get("/loan/:id", loanController_1.getLoan);
router.put("/loan/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.loanUpdate, loanController_1.updateLoan);
router.delete("/loan/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.loanDelete, loanController_1.deleteLoan);
router.get("/fixed-asset/fetch", fixedAssetController_1.getFixedAssets);
router.get("/fixed-asset/runs", fixedAssetController_1.getDepreciationRuns);
router.post("/fixed-asset/schedule", fixedAssetController_1.getAssetSchedule);
router.post("/fixed-asset/depreciation-preview", fixedAssetController_1.previewDepreciation);
router.post("/fixed-asset/depreciate", (0, permission_1.requirePermission)("creates"), fixedAssetController_1.runDepreciation);
router.delete("/fixed-asset/depreciate/:month", (0, permission_1.requirePermission)("deletes"), fixedAssetController_1.undoDepreciation);
router.post("/fixed-asset/create", (0, permission_1.requirePermission)("creates"), fixedAssetController_1.createFixedAsset);
router.post("/fixed-asset/dispose/:id", (0, permission_1.requirePermission)("updates"), fixedAssetController_1.disposeFixedAsset);
router.put("/fixed-asset/restore/:id", (0, permission_1.requirePermission)("updates"), fixedAssetController_1.restoreFixedAsset);
router.put("/fixed-asset/:id", (0, permission_1.requirePermission)("updates"), fixedAssetController_1.updateFixedAsset);
router.delete("/fixed-asset/:id", (0, permission_1.requirePermission)("deletes"), fixedAssetController_1.deleteFixedAsset);
// ລະຫັດຜ່ານເຂົ້າເມນູ desktop ບັນຊີ (tbl_main_menu.password) — ລາຍການເມນູ + ສະຖານະລັອກ ຢູ່ GET /menu/main
router.post("/menu-lock/verify", menuLockController_1.verifyMenuLock);
router.post("/menu-lock/save", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.menuLock, menuLockController_1.saveMenuLock);
router.post("/menu-lock/remove", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.menuUnlock, menuLockController_1.removeMenuLock);
// ລາຍຮັບ (ບັນທຶກບັນຊີປະຈຳວັນ) — ບັນທຶກແລ້ວເງິນເຂົ້າບັນຊີເງິນຄັງທັນທີ, ຍົກເລີກ = ຫັກຄືນ; ໄຟລ໌ field "file_doct"
router.post("/income/fetch", incomeController_1.getIncomes);
router.post("/income/create", (0, permission_1.requirePermission)("creates"), (0, uploadFile_1.createUploadFile)("income").single("file_doct"), incomeController_1.createIncome);
router.put("/income/cancel/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.incomeCancel, incomeController_1.cancelIncome);
router.get("/income/download/:id", incomeController_1.downloadIncomeFile);
// ປະຫວັດການເຄື່ອນໄຫວຂອງບັນຊີເງິນຄັງ (tbl_account_movement) — ທຸກການປ່ຽນຍອດ: ຍອດກ່ອນ / ເຂົ້າ-ອອກ / ຍອດຫຼັງ
router.post("/account-movement/fetch", accountMovement_1.getAccountMovements);
router.put("/income/:id", (0, permission_1.requirePermission)("updates"), (0, uploadFile_1.createUploadFile)("income").single("file_doct"), auditRoutes_1.AUDIT.incomeUpdate, incomeController_1.updateIncome);
// ລາຍຈ່າຍ (ຫົວ + ລາຍການຍ່ອຍ) — /expense/:id ຢູ່ທ້າຍສຸດ ບໍ່ໃຫ້ທັບ /expense/cancel, /expense/download
router.post("/expense/fetch", expenseController_1.getExpenses);
router.post("/expense/create", (0, permission_1.requirePermission)("creates"), (0, uploadFile_1.createUploadFile)("expense").single("file_doct"), expenseController_1.createExpense);
// ລາຍຈ່າຍປະຈຳເດືອນ (ແມ່ແບບຈາກລາຍຈ່າຍທີ່ບັນທຶກແລ້ວ) — ບັນທຶກແທ້ຜ່ານ /expense/create (recurring_id)
router.get("/expense-recurring", recurringExpenseController_1.getRecurringExpenses);
router.post("/expense-recurring/from-expense/:id", (0, permission_1.requirePermission)("creates"), recurringExpenseController_1.createRecurringFromExpense);
router.put("/expense-recurring/:id", (0, permission_1.requirePermission)("updates"), recurringExpenseController_1.updateRecurringExpense);
router.delete("/expense-recurring/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.recurringDelete, recurringExpenseController_1.deleteRecurringExpense);
router.put("/expense/cancel/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.expenseCancel, expenseController_1.cancelExpense);
router.get("/expense/download/:id", expenseController_1.downloadExpenseFile);
router.put("/expense/:id", (0, permission_1.requirePermission)("updates"), (0, uploadFile_1.createUploadFile)("expense").single("file_doct"), auditRoutes_1.AUDIT.expenseUpdate, expenseController_1.updateExpense);
// ========= ບັນຊີຄູ່ (GL) — ຕາຕະລາງ ແລະ ຜັງບັນຊີເລີ່ມຕົ້ນ ສ້າງເອງຕອນເປີດ server (runAutoSync + seedGlDefaults)
// ຜັງບັນຊີ
router.get("/chart-account/fetch", chartAccountController_1.getChartAccounts);
router.get("/chart-account/option", chartAccountController_1.getChartAccountOption);
router.get("/chart-account/standard", chartAccountController_1.getStandardChartPlan);
router.post("/chart-account/standard", (0, permission_1.requirePermission)("creates"), chartAccountController_1.importStandardChart);
router.post("/chart-account/create", (0, permission_1.requirePermission)("creates"), chartAccountController_1.createChartAccount);
router.put("/chart-account/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.accountUpdate, chartAccountController_1.updateChartAccount);
router.delete("/chart-account/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.accountDelete, chartAccountController_1.deleteChartAccount);
// ຜູກບັນຊີ (ປະເພດລາຍຮັບ-ລາຍຈ່າຍ, ບັນຊີເງິນຄັງ, ບົດບາດຂອງລະບົບ)
router.get("/gl-mapping/fetch", chartAccountController_1.getGlMappings);
router.post("/gl-mapping/save", (0, permission_1.requirePermission)("updates"), chartAccountController_1.saveGlMappings);
// ສະຖານະ + ລົງບັນຊີຍ້ອນຫຼັງໃຫ້ເອກະສານເກົ່າ
router.get("/gl/status", chartAccountController_1.getGlStatus);
router.post("/gl/rebuild", (0, permission_1.requirePermission)("updates"), chartAccountController_1.rebuildGl);
// ສະໝຸດບັນຊີ: ລາຍການ, ບັນທຶກທົ່ວໄປ, ກັບລາຍການ
router.post("/journal-entry/fetch", journalController_1.getJournalEntries);
router.post("/journal-entry/create", (0, permission_1.requirePermission)("creates"), journalController_1.createJournalEntry);
router.put("/journal-entry/reverse/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.journalReverse, journalController_1.reverseJournalEntry);
// ຍອດຕາມບັນຊີ (ງົບທົດລອງ, ໃບສະຫຼຸບຊັບສົມບັດ) ແລະ ປຶ້ມບັນຊີໃຫຍ່ຂອງບັນຊີດຽວ
router.post("/gl/balances", journalController_1.getGlBalances);
router.post("/gl/ledger", journalController_1.getGlLedger);
// ========= ລູກໜີ້ (kind 1) / ເຈົ້າໜີ້ (kind 2)
router.get("/partner/fetch", arapController_1.getPartners);
router.post("/partner/create", (0, permission_1.requirePermission)("creates"), hrHelpers_1.partnerLogoUpload, arapController_1.createPartner);
router.put("/partner/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.partnerLogoUpload, arapController_1.updatePartner);
// ຜູ້ຕິດຕໍ່ທີລະຄົນ — ໃບສະເໜີລາຄາ (ຟອມຄູ່ຄ້າສົ່ງທັງລາຍຊື່)
router.post("/partner/:id/contact", (0, permission_1.requirePermission)("creates"), partnerContactController_1.createPartnerContact);
router.put("/partner/contact/:id", (0, permission_1.requirePermission)("updates"), partnerContactController_1.updatePartnerContact);
router.delete("/partner/contact/:id", (0, permission_1.requirePermission)("updates"), partnerContactController_1.removePartnerContact);
// ໃບແຈ້ງໜີ້ / ໃບບິນ — ແກ້ໄຂ/ຍົກເລີກໄດ້ສະເພາະໃບທີ່ຍັງບໍ່ໄດ້ຕັດໜີ້ (ສິດ ເພີ່ມ / ແກ້ໄຂ / ລຶບ ຂອງຜູ້ໃຊ້)
router.post("/partner-doc/fetch", arapController_1.getPartnerDocs);
router.post("/partner-doc/create", (0, permission_1.requirePermission)("creates"), arapController_1.createPartnerDoc);
router.put("/partner-doc/update/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.docUpdate, arapController_1.updatePartnerDoc);
router.put("/partner-doc/cancel/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.docCancel, arapController_1.cancelPartnerDoc);
// ຮັບ / ຈ່າຍຊຳລະ (ຕັດໜີ້ຫຼາຍໃບໄດ້) — ເງິນເຂົ້າ/ອອກ ບັນຊີເງິນຄັງ
router.post("/partner-payment/fetch", arapController_1.getPartnerPayments);
router.post("/partner-payment/create", (0, permission_1.requirePermission)("creates"), arapController_1.createPartnerPayment);
router.put("/partner-payment/cancel/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.paymentCancel, arapController_1.cancelPartnerPayment);
// ========= ງົບປະມານລາຍຈ່າຍ (ຕາມໝວດລາຍຈ່າຍ ຕໍ່ປີການເງິນ) — ຍອດໃຊ້ຈິງຄິດຈາກລາຍຈ່າຍ; /check ໃຫ້ຟອມລາຍຈ່າຍເຕືອນເກີນງົບ
router.post("/budget/fetch", budgetController_1.getBudgets);
router.post("/budget/expenses", budgetController_1.getBudgetExpenses);
router.post("/budget/check", budgetController_1.checkBudget);
router.post("/budget/create", (0, permission_1.requirePermission)("creates"), budgetController_1.createBudget);
router.put("/budget/:id", (0, permission_1.requirePermission)("updates"), budgetController_1.updateBudget);
router.delete("/budget/:id", (0, permission_1.requirePermission)("deletes"), budgetController_1.deleteBudget);
// ========= ຂໍ້ມູນພື້ນຖານ (HR): ແຂວງ/ເມືອງ, ພະແນກ + ຕຳແໜ່ງ, ພະນັກງານ + ເອກະສານ — ການແກ້ໄຂກວດສິດຂອງຜູ້ໃຊ້
router.get("/address/province", departmentController_1.getProvinces);
router.get("/department/fetch", departmentController_1.getDepartments);
router.get("/department/option", departmentController_1.getDepartmentOption);
router.post("/department/create", (0, permission_1.requirePermission)("creates"), departmentController_1.createDepartment);
router.put("/department/:id", (0, permission_1.requirePermission)("updates"), departmentController_1.updateDepartment);
router.delete("/department/:id", (0, permission_1.requirePermission)("deletes"), departmentController_1.deleteDepartment);
router.get("/position/fetch", positionController_1.getPositions);
router.get("/position/option", positionController_1.getPositionOption);
router.post("/position/create", (0, permission_1.requirePermission)("creates"), positionController_1.createPosition);
router.put("/position/:id", (0, permission_1.requirePermission)("updates"), positionController_1.updatePosition);
router.delete("/position/:id", (0, permission_1.requirePermission)("deletes"), positionController_1.deletePosition);
// ສາຂາ (ບໍລິສັດທີ່ເປີດ use_branches) — ຈຸດສະແກນ / QR / ເວລາຂອງແຕ່ລະສາຂາ; ລະຫັດລັບ QR ອ່ານສະເພາະ HR
router.get("/branch/fetch", branchController_1.getBranches);
router.get("/branch/option", branchController_1.getBranchOptions);
router.post("/branch/create", (0, permission_1.requirePermission)("creates"), branchController_1.createBranch);
router.get("/branch/scan-qr/:id", (0, permission_1.requirePermission)("updates"), branchController_1.getBranchScanQr);
router.put("/branch/scan-qr/:id", (0, permission_1.requirePermission)("updates"), branchController_1.saveBranchScanQr);
router.put("/branch/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.branchUpdate, branchController_1.updateBranch);
router.delete("/branch/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.branchDelete, branchController_1.deleteBranch);
router.get("/org/chart", orgController_1.getOrgChart);
router.get("/org/me", orgController_1.getMyOrg);
router.put("/org/boss/:id", (0, permission_1.requirePermission)("updates"), orgController_1.setBoss);
router.post("/org/auto-boss", (0, permission_1.requirePermission)("updates"), orgController_1.autoAssignBosses);
// ຂໍ້ມູນພະນັກງານເພີ່ມເຕີມ: ລາຍການຕັ້ງຄ່າ, ທັກສະ, ປະຫວັດຫຍໍ້
router.get("/hr-option/fetch", hrOptionController_1.getHrOptions);
router.get("/hr-option/option", hrOptionController_1.getHrOptionList);
router.post("/hr-option/create", (0, permission_1.requirePermission)("creates"), hrOptionController_1.createHrOption);
router.put("/hr-option/:id", (0, permission_1.requirePermission)("updates"), hrOptionController_1.updateHrOption);
router.delete("/hr-option/:id", (0, permission_1.requirePermission)("deletes"), hrOptionController_1.deleteHrOption);
router.get("/skill/fetch", skillController_1.getSkills);
router.post("/skill-type/create", (0, permission_1.requirePermission)("creates"), skillController_1.saveSkillType);
router.put("/skill-type/:id", (0, permission_1.requirePermission)("updates"), skillController_1.saveSkillType);
router.delete("/skill-type/:id", (0, permission_1.requirePermission)("deletes"), skillController_1.deleteSkillType);
router.post("/skill/create", (0, permission_1.requirePermission)("creates"), skillController_1.saveSkill);
router.put("/skill/:id", (0, permission_1.requirePermission)("updates"), skillController_1.saveSkill);
router.delete("/skill/:id", (0, permission_1.requirePermission)("deletes"), skillController_1.deleteSkill);
router.put("/employee/skills/:id", (0, permission_1.requirePermission)("updates"), hideEmployeeSalary, skillController_1.setEmployeeSkills);
router.post("/employee/resume/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.documentUpload, hideEmployeeSalary, resumeController_1.createResume);
router.put("/employee/resume-line/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.documentUpload, hideEmployeeSalary, resumeController_1.updateResume);
router.delete("/employee/resume-line/:id", (0, permission_1.requirePermission)("updates"), hideEmployeeSalary, resumeController_1.deleteResume);
router.get("/employee/resume-line/file/:id", resumeController_1.downloadResumeFile);
router.get("/employee/fetch", hideEmployeeSalary, employeeController_1.getEmployees);
router.get("/employee/expiring", hrSummaryController_1.getExpiring);
router.get("/employee/option", hideEmployeeSalary, employeeController_1.getEmployeeOption);
// ຮູບແບບການເຂົ້າວຽກລາຍຄົນ (ບໍ່ຕ້ອງສະແກນ / ສະແກນແຕ່ບໍ່ຫັກ) — HR ຕັ້ງ, ເກັບປະຫວັດຄືແກ້ພະນັກງານ
router.get("/employee/attendance-mode", employeeController_1.getAttendanceModes);
router.put("/employee/attendance-mode/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.employeeUpdate, employeeController_1.setAttendanceMode);
// ຂໍ້ມູນຂອງຕົນເອງ (app ມືຖືຂອງພະນັກງານ — ບັນຊີຕ້ອງຜູກກັບພະນັກງານ)
router.get("/employee/me", employeeController_1.getMyEmployee);
router.put("/employee/me/profile", hrHelpers_1.profileUpload, employeeController_1.updateMyProfilePhoto);
router.get("/employee/me/history", historyController_1.getMyWorkHistory);
router.get("/employee/me/colleagues", teamController_1.getMyColleagues);
// ແຜນວຽກສ່ວນຕົວຂອງພະນັກງານ (app) — ຕາຕະລາງດຽວກັບປະຕິທິນແຜນວຽກຂອງເວັບ
router.get("/employee/me/workplan", myWorkPlanController_1.getMyWorkPlans);
router.post("/employee/me/workplan", myWorkPlanController_1.createMyWorkPlan);
router.get("/employee/me/workplan/:id", myWorkPlanController_1.getMyWorkPlan);
router.put("/employee/me/workplan/:id", myWorkPlanController_1.updateMyWorkPlan);
router.post("/employee/me/workplan/:id/progress", myWorkPlanController_1.addMyWorkPlanProgress);
router.delete("/employee/me/workplan/:id", myWorkPlanController_1.deleteMyWorkPlan);
// ໂນດສ່ວນຕົວ (app → ເມນູ "ໂນດ") — ຂໍ້ຄວາມ + ຮູບຂີດແຕ້ມ, ສະເພາະຂອງຕົນເອງ
router.get("/note/me", noteController_1.getMyNotes);
router.post("/note/me", noteController_1.createMyNote);
router.post("/note/me/folders", noteController_1.createMyNoteFolder);
router.put("/note/me/folders/:id", noteController_1.renameMyNoteFolder);
router.delete("/note/me/folders/:id", noteController_1.deleteMyNoteFolder);
router.put("/note/me/:id", noteController_1.updateMyNote);
router.delete("/note/me/:id", noteController_1.deleteMyNote);
// ບັນຊີເງິນສ່ວນຕົວຂອງພະນັກງານ (app) — ເຫັນສະເພາະຂອງຕົນເອງ; ຮູບໃບບິນເປີດຜ່ານ API ນີ້ເທົ່ານັ້ນ
router.get("/money/me/accounts", myMoneyController_1.getMyMoneyAccounts);
router.post("/money/me/accounts", myMoneyController_1.createMyMoneyAccount);
router.put("/money/me/accounts/:id", myMoneyController_1.updateMyMoneyAccount);
router.delete("/money/me/accounts/:id", myMoneyController_1.deleteMyMoneyAccount);
router.get("/money/me/banks", myMoneyController_1.getMyMoneyBanks);
router.get("/money/me/categories", myMoneyController_1.getMyMoneyCategories);
router.post("/money/me/categories", myMoneyController_1.createMyMoneyCategory);
router.put("/money/me/categories/:id", myMoneyController_1.updateMyMoneyCategory);
router.delete("/money/me/categories/:id", myMoneyController_1.deleteMyMoneyCategory);
router.get("/money/me/entries", myMoneyController_1.getMyMoneyEntries);
router.post("/money/me/entries", hrHelpers_1.receiptUpload, myMoneyController_1.createMyMoneyEntry);
router.get("/money/me/entries/:id/photo", myMoneyController_1.getMyMoneyEntryPhoto);
router.put("/money/me/entries/:id", hrHelpers_1.receiptUpload, myMoneyController_1.updateMyMoneyEntry);
router.delete("/money/me/entries/:id", myMoneyController_1.deleteMyMoneyEntry);
router.get("/money/me/summary", myMoneyController_1.getMyMoneySummary);
router.get("/employee/summary/:id", hideSummaryMoney, hrSummaryController_1.getEmployeeSummary);
// ປະຫວັດເງິນເດືອນ (ຈາກໃບເງິນເດືອນທີ່ຈ່າຍແລ້ວ + ປະຫວັດການແກ້ໄຂ) — ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ
router.get("/employee/salary-history/:id", salaryAccess_1.requireSalaryAccess, hrSummaryController_1.getSalaryHistory);
router.post("/employee/create", (0, permission_1.requirePermission)("creates"), hrHelpers_1.profileUpload, hideEmployeeSalary, employeeController_1.createEmployee);
// ນຳເຂົ້າຈາກ Excel (ກວດກ່ອນ ແລ້ວບັນທຶກແຖວທີ່ຖືກ) ແລະ ຕັ້ງຄ່າດຽວໃຫ້ຫຼາຍຄົນ (ກ່ອນ /employee/:id)
router.post("/employee/import/check", (0, permission_1.requirePermission)("creates"), employeeImportController_1.checkEmployeeImport);
router.post("/employee/import", (0, permission_1.requirePermission)("creates"), employeeImportController_1.runEmployeeImport);
router.put("/employee/bulk", (0, permission_1.requirePermission)("updates"), employeeImportController_1.bulkUpdateEmployees);
// ເອກະສານ: POST :id = ພະນັກງານ, GET/DELETE :id = ເອກະສານ — ໄຟລ໌ບໍ່ມີ URL ສາທາລະນະ ດາວໂຫຼດຜ່ານນີ້ເທົ່ານັ້ນ
router.post("/employee/document/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.documentUpload, hideEmployeeSalary, employeeController_1.uploadEmployeeDocuments);
router.put("/employee/document/:id", (0, permission_1.requirePermission)("updates"), hideEmployeeSalary, employeeController_1.updateEmployeeDocument);
router.get("/employee/document/download/:id", employeeController_1.downloadEmployeeDocument);
router.delete("/employee/document/:id", (0, permission_1.requirePermission)("updates"), hideEmployeeSalary, employeeController_1.deleteEmployeeDocument);
// ຕັ້ງລະຫັດຜ່ານ app ຂອງພະນັກງານຄືນເປັນຄ່າເລີ່ມຕົ້ນ (ກ່ອນ /employee/:id)
router.put("/employee/app-password/:id", (0, permission_1.requirePermission)("updates"), hideEmployeeSalary, auditRoutes_1.AUDIT.employeeAppPassword, employeeController_1.resetAppPassword);
router.put("/employee/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.profileUpload, hideEmployeeSalary, auditRoutes_1.AUDIT.employeeUpdate, employeeController_1.updateEmployee);
router.delete("/employee/:id", (0, permission_1.requirePermission)("deletes"), hideEmployeeSalary, auditRoutes_1.AUDIT.employeeDelete, employeeController_1.deleteEmployee);
// ຂໍ້ມູນບໍລິສັດ (ແຖວດຽວ) — ພິກັດ + ໄລຍະສະແກນ, ເວລາເຂົ້າ-ອອກວຽກ, ວັນພັກ
router.get("/company", companyController_1.getCompany);
router.put("/company", (0, permission_1.requirePermission)("updates"), hrHelpers_1.companyLogoUpload, auditRoutes_1.AUDIT.companyUpdate, companyController_1.saveCompany);
// ຮູບເສື້ອເຄື່ອງແບບ 1 ໂປໂລບໍລິສັດ, 2 ເສື້ອເຊີດ, 3 ເສື້ອທຳມະດາ
// ເອກະສານບໍລິສັດ (ໃບທະບຽນ, ໃບອະນຸຍາດ…) ພ້ອມວັນໝົດອາຍຸ — ກ່ອນ /company/uniform
router.get("/company/document", companyDocumentController_1.getCompanyDocuments);
router.get("/company/document/download/:id", companyDocumentController_1.downloadCompanyDocument);
router.post("/company/document", (0, permission_1.requirePermission)("creates"), hrHelpers_1.companyDocUpload, companyDocumentController_1.createCompanyDocument);
router.put("/company/document/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.companyDocUpload, auditRoutes_1.AUDIT.companyDocUpdate, companyDocumentController_1.updateCompanyDocument);
router.delete("/company/document/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.companyDocDelete, companyDocumentController_1.deleteCompanyDocument);
router.put("/company/uniform/:type", (0, permission_1.requirePermission)("updates"), hrHelpers_1.uniformPhotoUpload, companyController_1.saveUniformPhoto);
router.delete("/company/uniform/:type", (0, permission_1.requirePermission)("updates"), companyController_1.removeUniformPhoto);
// QR ສະແກນເຂົ້າ-ອອກວຽກ (HR) — ລະຫັດລັບຂອງ QR ບໍ່ອອກທາງ GET /company
router.get("/company/scan-qr", (0, permission_1.requirePermission)("updates"), companyController_1.getScanQr);
router.put("/company/scan-qr", (0, permission_1.requirePermission)("updates"), companyController_1.saveScanQr);
// ລິ້ງສັ້ນ Google Maps → ລິ້ງເຕັມ (ມີພິກັດ) ສຳລັບຊ່ອງວາງພິກັດໃນ modal ທີ່ຕັ້ງບໍລິສັດ
router.post("/company/map-link", (0, permission_1.requirePermission)("updates"), companyController_1.resolveMapLink);
// ອັບເດດແອັບພະນັກງານ (Android) — HR ອັບໂຫຼດ APK, ແອັບດາວໂຫຼດຈາກ /image/app/…
router.get("/app-release/fetch", appReleaseController_1.getAppReleases);
router.post("/app-release/create", (0, permission_1.requirePermission)("creates"), appReleaseController_1.ownCompanyOnly, appReleaseController_1.apkUpload, appReleaseController_1.createAppRelease);
router.put("/app-release/iphone-link", (0, permission_1.requirePermission)("updates"), appReleaseController_1.ownCompanyOnly, appReleaseController_1.saveIphoneLink);
router.delete("/app-release/:id", (0, permission_1.requirePermission)("deletes"), appReleaseController_1.ownCompanyOnly, appReleaseController_1.deleteAppRelease);
// ========= ການເຂົ້າ-ອອກວຽກ — /scan, /me ສຳລັບ app ມືຖືຂອງພະນັກງານ (ບັນຊີຕ້ອງຜູກກັບພະນັກງານ); ອື່ນໆ ສຳລັບ HR
router.post("/attendance/scan", attendanceController_1.scanAttendance);
router.get("/attendance/me", attendanceController_1.getMyAttendance);
// ຕາຕະລາງວຽກຂອງຕົນເອງ ລາຍເດືອນ (ກະ, ມື້ພັກ, ວັນພັກ — ເບິ່ງເດືອນໜ້າໄດ້)
router.get("/attendance/me/schedule", mySchedule_1.getMySchedule);
// ອາກາດຕອນນີ້ ທີ່ຕັ້ງບໍລິສັດ (ຫົວໜ້າຫຼັກຂອງແອັບ) — MET Norway, ເກັບໄວ້ 30 ນາທີ
router.get("/weather/me", weatherController_1.getMyWeather);
// ແປຂໍ້ມູນຂອງບໍລິສັດ (ພະແນກ, ຕຳແໜ່ງ, ວັນພັກ…) ເປັນ English / 中文 ສຳລັບແອັບພະນັກງານ — AI ແປເທື່ອດຽວແລ້ວຈື່ໄວ້ (tbl_translation)
router.post("/translate/me", translateController_1.translateMine);
router.post("/attendance/daily", attendanceController_1.getDailyAttendance);
router.post("/attendance/monthly", attendanceController_1.getMonthlyAttendance);
router.post("/attendance/records", attendanceController_1.getEmployeeAttendance);
router.post("/attendance/save", (0, permission_1.requirePermission)("updates"), attendanceController_1.saveAttendance);
router.delete("/attendance/:id", (0, permission_1.requirePermission)("deletes"), attendanceController_1.deleteAttendance);
// ກະເຮັດວຽກ + ຕາຕະລາງໝູນກະ (ບໍລິສັດທີ່ເປີດ use_shifts)
router.get("/shift/fetch", shiftController_1.getShifts);
router.post("/shift/create", (0, permission_1.requirePermission)("creates"), shiftController_1.createShift);
router.post("/shift/roster", shiftController_1.getRoster);
router.post("/shift/roster/save", (0, permission_1.requirePermission)("updates"), shiftController_1.saveRoster);
// ແລກກະກັບເພື່ອນ ມື້ດຽວກັນ (app) → ເພື່ອນຮັບ → ຫົວໜ້າທີມ → ຜູ້ມີສິດ approve_overtime / HR → ຕາຕະລາງກະປ່ຽນ
router.get("/swap/me", shiftSwapController_1.getMySwaps);
router.get("/swap/me/options", shiftSwapController_1.getMySwapOptions);
router.post("/swap/me", shiftSwapController_1.createMySwap);
router.put("/swap/me/answer/:id", shiftSwapController_1.answerMySwap);
router.put("/swap/me/cancel/:id", shiftSwapController_1.cancelMySwap);
router.post("/swap/fetch", (0, permission_1.requirePermission)("updates"), branchAccess_1.inChosenBranch, shiftSwapController_1.getShiftSwaps);
router.put("/swap/approve/:id", (0, permission_1.requirePermission)("updates"), shiftSwapController_1.approveShiftSwap);
router.put("/swap/reject/:id", (0, permission_1.requirePermission)("updates"), shiftSwapController_1.rejectShiftSwap);
router.put("/shift/:id", (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.shiftUpdate, shiftController_1.updateShift);
router.delete("/shift/:id", (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.shiftDelete, shiftController_1.deleteShift);
// ເງິນອຸດໜູນ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ) — ປະເພດ + ຈຳນວນຕາມຕຳແໜ່ງ, ຈຳນວນລາຍຄົນ (ມີວັນເລີ່ມມີຜົນ)
router.get("/allowance/type/fetch", salaryAccess_1.requireSalaryAccess, allowanceController_1.getAllowanceTypes);
router.post("/allowance/type/create", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("creates"), allowanceController_1.createAllowanceType);
router.put("/allowance/type/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.allowanceTypeUpdate, allowanceController_1.updateAllowanceType);
router.delete("/allowance/type/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("deletes"), allowanceController_1.deleteAllowanceType);
router.get("/allowance/overview", salaryAccess_1.requireSalaryAccess, allowanceController_1.getAllowanceOverview);
router.get("/allowance/employee/:id", salaryAccess_1.requireSalaryAccess, allowanceController_1.getEmployeeAllowances);
router.post("/allowance/employee/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), allowanceController_1.saveEmployeeAllowance);
router.put("/allowance/employee/end/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), allowanceController_1.endEmployeeAllowance);
router.delete("/allowance/employee/row/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("deletes"), allowanceController_1.deleteEmployeeAllowance);
// ສະຫວັດດີການ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ) — ລາຍການຈາກເຈົ້າຂອງລະບົບ, ບໍລິສັດຕັ້ງຍອດຕໍ່ເດືອນລາຍຄົນ (ມີວັນເລີ່ມມີຜົນ)
// ສະຫວັດດີການຂອງຕົນເອງ (app ມືຖື, ເບິ່ງຢ່າງດຽວ) — ບໍ່ຕ້ອງມີສິດເມນູເງິນເດືອນ
router.get("/welfare/me", welfareController_1.getMyWelfare);
router.get("/welfare/item/fetch", salaryAccess_1.requireSalaryAccess, welfareController_1.getWelfareItems);
router.get("/welfare/overview", salaryAccess_1.requireSalaryAccess, welfareController_1.getWelfareOverview);
router.get("/welfare/employee/:id", salaryAccess_1.requireSalaryAccess, welfareController_1.getEmployeeWelfare);
router.post("/welfare/employee/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), welfareController_1.saveEmployeeWelfare);
router.put("/welfare/employee/end/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), welfareController_1.endEmployeeWelfare);
router.delete("/welfare/employee/row/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("deletes"), welfareController_1.deleteEmployeeWelfare);
// ລາຍໄດ້ເພີ່ມ — ລາຍການທີ່ບໍລິສັດຕັ້ງເອງ (ຄ່າເຄດ, ຄ່າຂາຍຢາ …) ແລະ ຍອດຂອງແຕ່ລະຄົນໃນແຕ່ລະເດືອນ → ໃບເງິນເດືອນ
router.get("/extra-pay/item/fetch", salaryAccess_1.requireSalaryAccess, extraPayController_1.getExtraPayItems);
router.post("/extra-pay/item/create", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("creates"), extraPayController_1.createExtraPayItems);
router.put("/extra-pay/item/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.extraPayItemUpdate, extraPayController_1.updateExtraPayItem);
router.delete("/extra-pay/item/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("deletes"), extraPayController_1.deleteExtraPayItem);
router.get("/extra-pay/month", salaryAccess_1.requireSalaryAccess, extraPayController_1.getExtraPayMonth);
router.post("/extra-pay/save", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), extraPayController_1.saveExtraPay);
// ການເຄື່ອນໄຫວພະນັກງານ — HR ສະເໜີ, ຜູ້ມີສິດ approve_movement ອະນຸມັດ (ເງິນເດືອນເຊື່ອງສຳລັບຜູ້ບໍ່ມີສິດເງິນເດືອນ)
router.get("/movement/fetch", movementController_1.getMovements);
router.get("/movement/file/:id", movementController_1.downloadMovementFile);
router.get("/movement/current/:id", movementController_1.getMovementCurrent);
router.post("/movement/create", (0, permission_1.requirePermission)("creates"), hrHelpers_1.documentUpload, movementController_1.createMovement);
router.put("/movement/approve/:id", movementController_1.approveMovement);
router.put("/movement/reject/:id", movementController_1.rejectMovement);
router.put("/movement/cancel/:id", (0, permission_1.requirePermission)("updates"), movementController_1.cancelMovement);
router.put("/movement/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.documentUpload, movementController_1.updateMovement);
// ການລາອອກ / ເລີກຈ້າງ — HR ບັນທຶກ ຫຼື ພະນັກງານຂໍຜ່ານ app, ຜູ້ມີສິດ approve_movement ອະນຸມັດ; ເງິນຊົດເຊີຍເຂົ້າເງິນເດືອນ (ເງິນເຊື່ອງສຳລັບຜູ້ບໍ່ມີສິດເງິນເດືອນ)
router.get("/resignation/fetch", resignationController_1.getResignations);
router.get("/resignation/preview", resignationController_1.previewResignation);
router.get("/resignation/file/:id", resignationController_1.downloadResignationFile);
router.get("/resignation/setting", resignationController_1.getResignationSetting);
router.put("/resignation/setting", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), resignationController_1.saveResignationSetting);
router.get("/resignation/me", resignationController_1.getMyResignations);
router.post("/resignation/me", resignationController_1.createMyResignation);
router.put("/resignation/me/cancel/:id", resignationController_1.cancelMyResignation);
router.post("/resignation/create", (0, permission_1.requirePermission)("creates"), hrHelpers_1.documentUpload, resignationController_1.createResignation);
router.put("/resignation/approve/:id", resignationController_1.approveResignation);
router.put("/resignation/reject/:id", resignationController_1.rejectResignation);
router.put("/resignation/cancel/:id", (0, permission_1.requirePermission)("updates"), resignationController_1.cancelResignation);
router.put("/resignation/:id", (0, permission_1.requirePermission)("updates"), hrHelpers_1.documentUpload, resignationController_1.updateResignation);
// ຊັບສິນ / ອຸປະກອນ ທີ່ເບີກໃຫ້ພະນັກງານ — HR ເບີກ / ຮັບຄືນ (ເສຍຫາຍ / ເສຍ ຫັກເງິນເດືອນ), ພະນັກງານຢືນຢັນຮັບ ແລະ ຂໍເບີກໃນ app,
// ຜູ້ມີສິດ approve_asset ອະນຸມັດຄຳຂໍ (ເງິນຫັກເຊື່ອງສຳລັບຜູ້ບໍ່ມີສິດເງິນເດືອນ)
router.get("/asset/me", assetController_1.getMyAssets);
router.put("/asset/me/confirm/:id", assetController_1.confirmMyAsset);
router.post("/asset/me/request", assetController_1.createMyAssetRequest);
router.put("/asset/me/cancel/:id", assetController_1.cancelMyAssetRequest);
router.get("/asset/fetch", assetController_1.getAssets);
router.get("/asset/issues", assetController_1.getAssetIssues);
router.get("/asset/requests", assetController_1.getAssetRequests);
router.get("/asset/setting", assetController_1.getAssetSetting);
router.put("/asset/setting", (0, permission_1.requirePermission)("updates"), assetController_1.saveAssetSetting);
router.put("/asset/category/save", (0, permission_1.requirePermission)("updates"), assetCategories_1.saveAssetCategories);
router.post("/asset/item", (0, permission_1.requirePermission)("creates"), assetController_1.createAssetItem);
router.post("/asset/item/bulk", (0, permission_1.requirePermission)("creates"), assetController_1.createAssetItems);
router.put("/asset/item/:id", (0, permission_1.requirePermission)("updates"), assetController_1.updateAssetItem);
router.delete("/asset/item/:id", (0, permission_1.requirePermission)("deletes"), assetController_1.deleteAssetItem);
router.post("/asset/issue", (0, permission_1.requirePermission)("creates"), assetController_1.createAssetIssue);
router.get("/asset/issue/:id/return-info", assetController_1.getAssetReturnInfo);
router.put("/asset/issue/:id/return", (0, permission_1.requirePermission)("updates"), assetController_1.returnAssetIssue);
router.put("/asset/issue/:id/undo-return", (0, permission_1.requirePermission)("updates"), assetController_1.undoAssetReturn);
router.put("/asset/issue/:id", (0, permission_1.requirePermission)("updates"), assetController_1.updateAssetIssue);
router.delete("/asset/issue/:id", (0, permission_1.requirePermission)("deletes"), assetController_1.deleteAssetIssue);
router.put("/asset/request/approve/:id", assetController_1.approveAssetRequest);
router.put("/asset/request/reject/:id", assetController_1.rejectAssetRequest);
// ການປະເມີນຜົນງານ — ພະນັກງານ (ຜົນຂອງຂ້ອຍ) / ຫົວໜ້າ (ລູກທີມ) ຜ່ານ /appraisal/me…; ສ່ວນ HR ຕ້ອງມີສິດເມນູ ປະເມີນຜົນງານ
const appraisalMenu = (0, menuAccess_1.requireMenu)("/hr/appraisals", "ທ່ານບໍ່ມີສິດເຂົ້າເມນູ ປະເມີນຜົນງານ");
router.get("/appraisal/me", appraisalController_1.getMyAppraisals);
router.put("/appraisal/me/ack/:id", appraisalController_1.acknowledgeMyAppraisal);
router.get("/appraisal/me/team", appraisalController_1.getMyTeamAppraisals);
router.get("/appraisal/me/team/:id", appraisalController_1.getMyTeamAppraisal);
router.post("/appraisal/me/team/:id/analyze", appraisalController_1.analyzeMyTeamAppraisal);
router.put("/appraisal/me/team/:id", appraisalController_1.saveMyTeamAppraisal);
router.get("/appraisal/criteria", appraisalMenu, appraisalController_1.getCriteria);
router.put("/appraisal/criteria", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.saveCriteria);
router.get("/appraisal/round", appraisalMenu, appraisalController_1.getRounds);
router.post("/appraisal/round", appraisalMenu, (0, permission_1.requirePermission)("creates"), appraisalController_1.createRound);
router.get("/appraisal/round/:id", appraisalMenu, appraisalController_1.getRound);
router.post("/appraisal/round/:id/people", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.addRoundPeople);
router.put("/appraisal/round/:id", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.updateRound);
router.delete("/appraisal/round/:id", appraisalMenu, (0, permission_1.requirePermission)("deletes"), appraisalController_1.deleteRound);
router.get("/appraisal/:id", appraisalMenu, appraisalController_1.getAppraisal);
router.post("/appraisal/:id/analyze", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.analyzeAppraisalHr);
router.put("/appraisal/:id/confirm", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.confirmAppraisal);
router.put("/appraisal/:id/return", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.returnAppraisal);
router.put("/appraisal/:id/unconfirm", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.unconfirmAppraisal);
router.put("/appraisal/:id/exclude", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.excludeAppraisal);
router.put("/appraisal/:id/include", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.includeAppraisal);
router.put("/appraisal/:id", appraisalMenu, (0, permission_1.requirePermission)("updates"), appraisalController_1.saveAppraisalHr);
// ການປະຊຸມ — /meeting/me… ພະນັກງານ (ສະເພາະປະຊຸມທີ່ກ່ຽວກັບຕົນ; ປະທານ / ເລຂາ / ຜູ້ນັດ ຈັດການໄດ້),
// /meeting… HR ທີ່ມີເມນູ "ການປະຊຸມ" (ປະຊຸມລັບເຫັນແຕ່ເວລາ ແລະ ການເຂົ້າ). ສິດຂອງແຕ່ລະປະຊຸມ ກວດໃນ meetingKit
const meetingMenu = (0, menuAccess_1.requireMenu)("/hr/meetings", "ທ່ານບໍ່ມີສິດເຂົ້າເມນູ ການປະຊຸມ");
const meetingCreate = [meetingMenu, (0, permission_1.requirePermission)("creates")];
const meetingEdit = [meetingMenu, (0, permission_1.requirePermission)("updates")];
const meetingMe = planAccess_1.requireActivePlan;
router.get("/meeting/me", meetingController_1.getMyMeetings);
router.get("/meeting/me/pending", meetingController_1.getMyPendingMeetings);
router.get("/meeting/me/options", meetingController_1.getMyMeetingOptions);
router.get("/meeting/me/history", meetingHistoryController_1.getMyMeetingHistory);
router.post("/meeting/me", meetingMe, meetingController_1.createMyMeeting);
router.post("/meeting/me/check", meetingController_1.checkMyMeeting);
router.get("/meeting/me/file/:id", meetingMinutesController_1.downloadMyMeetingFile);
router.delete("/meeting/me/file/:id", meetingMe, meetingMinutesController_1.deleteMyMeetingFile);
router.get("/meeting/me/:id", meetingController_1.getMyMeeting);
router.put("/meeting/me/:id", meetingMe, meetingController_1.updateMyMeeting);
router.put("/meeting/me/:id/cancel", meetingMe, meetingController_1.cancelMyMeeting);
router.put("/meeting/me/:id/rsvp", meetingMe, meetingController_1.answerMyMeeting);
router.put("/meeting/me/:id/ack", meetingMe, meetingController_1.acknowledgeMyMeeting);
router.put("/meeting/me/:id/start", meetingMe, meetingMinutesController_1.startMyMeeting);
router.put("/meeting/me/:id/end", meetingMe, meetingMinutesController_1.endMyMeeting);
router.put("/meeting/me/:id/attendance", meetingMe, meetingMinutesController_1.setMyMeetingAttendance);
router.put("/meeting/me/:id/minutes", meetingMe, meetingMinutesController_1.saveMyMeetingMinutes);
router.post("/meeting/me/:id/note", meetingMe, meetingMinutesController_1.addMyMeetingNote);
router.put("/meeting/me/:id/note/:noteId", meetingMe, meetingMinutesController_1.updateMyMeetingNote);
router.delete("/meeting/me/:id/note/:noteId", meetingMe, meetingMinutesController_1.deleteMyMeetingNote);
router.post("/meeting/me/:id/action", meetingMe, meetingMinutesController_1.addMyMeetingAction);
router.delete("/meeting/me/:id/action/:actionId", meetingMe, meetingMinutesController_1.deleteMyMeetingAction);
router.put("/meeting/me/:id/submit", meetingMe, meetingMinutesController_1.submitMyMeeting);
router.put("/meeting/me/:id/approve", meetingMe, meetingMinutesController_1.approveMyMeeting);
router.put("/meeting/me/:id/return", meetingMe, meetingMinutesController_1.returnMyMeeting);
router.put("/meeting/me/:id/reopen", meetingMe, meetingMinutesController_1.reopenMyMeeting);
router.post("/meeting/me/:id/file", meetingMe, hrHelpers_1.meetingFileUpload, meetingMinutesController_1.uploadMyMeetingFiles);
router.get("/meeting/fetch", meetingMenu, meetingController_1.getMeetings);
router.get("/meeting/options", meetingMenu, meetingController_1.getMeetingOptions);
router.post("/meeting/create", meetingCreate, meetingController_1.createMeeting);
router.post("/meeting/check", meetingMenu, meetingController_1.checkMeeting);
router.get("/meeting/room", meetingMenu, meetingRoomController_1.getMeetingRooms);
router.post("/meeting/room", meetingCreate, meetingRoomController_1.createMeetingRoom);
router.put("/meeting/room/:id", meetingEdit, meetingRoomController_1.updateMeetingRoom);
router.delete("/meeting/room/:id", meetingMenu, (0, permission_1.requirePermission)("deletes"), meetingRoomController_1.deleteMeetingRoom);
router.put("/meeting/setting", meetingEdit, meetingRoomController_1.saveMeetingSetting);
router.get("/meeting/file/:id", meetingMenu, meetingMinutesController_1.downloadMeetingFile);
router.delete("/meeting/file/:id", meetingEdit, meetingMinutesController_1.deleteMeetingFile);
router.get("/meeting/:id", meetingMenu, meetingController_1.getMeeting);
router.put("/meeting/:id", meetingEdit, meetingController_1.updateMeeting);
router.put("/meeting/:id/cancel", meetingEdit, meetingController_1.cancelMeeting);
router.put("/meeting/:id/start", meetingEdit, meetingMinutesController_1.startMeeting);
router.put("/meeting/:id/end", meetingEdit, meetingMinutesController_1.endMeeting);
router.put("/meeting/:id/attendance", meetingEdit, meetingMinutesController_1.setMeetingAttendance);
router.put("/meeting/:id/minutes", meetingEdit, meetingMinutesController_1.saveMeetingMinutes);
router.post("/meeting/:id/note", meetingEdit, meetingMinutesController_1.addMeetingNote);
router.put("/meeting/:id/note/:noteId", meetingEdit, meetingMinutesController_1.updateMeetingNote);
router.delete("/meeting/:id/note/:noteId", meetingEdit, meetingMinutesController_1.deleteMeetingNote);
router.post("/meeting/:id/action", meetingEdit, meetingMinutesController_1.addMeetingAction);
router.delete("/meeting/:id/action/:actionId", meetingEdit, meetingMinutesController_1.deleteMeetingAction);
router.put("/meeting/:id/submit", meetingEdit, meetingMinutesController_1.submitMeeting);
router.put("/meeting/:id/approve", meetingEdit, meetingMinutesController_1.approveMeeting);
router.put("/meeting/:id/return", meetingEdit, meetingMinutesController_1.returnMeeting);
router.put("/meeting/:id/reopen", meetingEdit, meetingMinutesController_1.reopenMeeting);
router.post("/meeting/:id/file", meetingEdit, hrHelpers_1.meetingFileUpload, meetingMinutesController_1.uploadMeetingFiles);
// ວັນພັກລັດຖະການ (ນອກຈາກວັນພັກປະຈຳອາທິດ) — ບໍ່ນັບເປັນມື້ເຮັດວຽກ
// ວັນພັກຂອງປີ + ຈຳນວນວັນພັກແຕ່ລະປີ ສຳລັບ app ມືຖື
router.get("/holiday/me", attendanceController_1.getMyHolidays);
router.get("/holiday/fetch", attendanceController_1.getHolidays);
router.post("/holiday/create", (0, permission_1.requirePermission)("creates"), attendanceController_1.createHoliday);
router.delete("/holiday/:id", (0, permission_1.requirePermission)("deletes"), attendanceController_1.deleteHoliday);
// ການເຮັດວຽກລ່ວງເວລາ (OT) — HR ບັນທຶກ; ເງິນເດືອນລວມໃຫ້ອັດຕະໂນມັດ
// OT ຂອງຕົນເອງ (app ມືຖື)
router.get("/overtime/me", overtimeController_1.getMyOvertime);
// ຄຳຂໍ OT ຈາກ app (ຂໍລ່ວງໜ້າ / ແຈ້ງຫຼັງເຮັດ) → ຫົວໜ້າທີມ → ຜູ້ມີສິດ approve_overtime (app) / HR (ເວັບ) → ສ້າງ OT ໃຫ້ເອງ
router.get("/overtime/me/requests", otRequestController_1.getMyOvertimeRequests);
router.post("/overtime/me/request/check", otRequestController_1.checkMyOvertimeRequest);
router.post("/overtime/me/request", otRequestController_1.createMyOvertimeRequest);
router.put("/overtime/me/request/cancel/:id", otRequestController_1.cancelMyOvertimeRequest);
router.post("/overtime/request/fetch", (0, permission_1.requirePermission)("updates"), branchAccess_1.inChosenBranch, otRequestController_1.getOvertimeRequests);
router.put("/overtime/request/approve/:id", (0, permission_1.requirePermission)("updates"), otRequestController_1.approveOvertimeRequest);
router.put("/overtime/request/reject/:id", (0, permission_1.requirePermission)("updates"), otRequestController_1.rejectOvertimeRequest);
// ມາວຽກວັນພັກ (ມີສະແກນ) ແຕ່ຍັງບໍ່ມີ OT — 45 ມື້ຫຼ້າສຸດ
router.get("/overtime/offday", (0, permission_1.requirePermission)("updates"), otRequestController_1.getOffdayWork);
router.put("/overtime/offday/skip", (0, permission_1.requirePermission)("updates"), otRequestController_1.skipOffdayWork);
router.post("/overtime/fetch", (0, permission_1.requirePermission)("updates"), hideOvertimeEstimate, overtimeController_1.getOvertimes);
router.post("/overtime/create", (0, permission_1.requirePermission)("creates"), overtimeController_1.createOvertime);
router.put("/overtime/:id", (0, permission_1.requirePermission)("updates"), overtimeController_1.updateOvertime);
router.delete("/overtime/:id", (0, permission_1.requirePermission)("deletes"), overtimeController_1.deleteOvertime);
// ========= ວັນເກີດ (app ມືຖື) — ເພື່ອນທີ່ມີວັນເກີດມື້ນີ້, ສົ່ງຄຳອວຍພອນ, ຄຳອວຍພອນທີ່ໄດ້ຮັບ
router.get("/birthday/me", birthdayController_1.getMyBirthdays);
router.post("/birthday/me/wish", birthdayController_1.sendBirthdayWish);
router.get("/birthday/me/wishes", birthdayController_1.getMyBirthdayWishes);
router.post("/birthday/me/wishes/:id/reply", birthdayController_1.replyBirthdayWish);
router.get("/birthday/me/replies", birthdayController_1.getMyBirthdayReplies);
router.get("/birthday/me/wall", birthdayController_1.getBirthdayWall);
// ========= ແຈ້ງເຕືອນ — /me ສຳລັບ app ມືຖື (ກະດິ່ງ); HR ແຈ້ງການໃຫ້ພະນັກງານທຸກຄົນ
router.get("/notification/me", notificationController_1.getMyNotifications);
router.get("/notification/me/stream", notificationController_1.streamMyNotifications);
router.put("/notification/me/read", notificationController_1.readAllMyNotifications);
router.put("/notification/me/read/:id", notificationController_1.readMyNotification);
// ເຄື່ອງຮັບແຈ້ງເຕືອນເດັ້ງຂຶ້ນຈໍ (Firebase) ຂອງ app ພະນັກງານ
router.post("/app/device-token", notificationController_1.registerDeviceToken);
// ========= ແຊັດ — ພະນັກງານລົມກັນ (2 ຄົນ / ກຸ່ມ); ຂໍ້ຄວາມສົດຜ່ານ /notification/me/stream
router.get("/chat/me", chatController_1.getMyChats);
router.post("/chat/me/direct", chatController_1.openDirectChat);
router.post("/chat/me/group", chatController_1.createGroupChat);
router.get("/chat/me/file/:id", chatController_1.getChatFile);
router.get("/chat/me/file/:id/link", chatController_1.getChatFileLink);
router.delete("/chat/me/message/:id", chatController_1.deleteChatMessage);
router.get("/chat/me/:id", chatController_1.getMyChat);
router.put("/chat/me/:id", chatController_1.renameGroupChat);
router.delete("/chat/me/:id", chatController_1.clearMyChat);
router.get("/chat/me/:id/messages", chatController_1.getChatMessages);
router.post("/chat/me/:id/messages", hrHelpers_2.chatFileUpload, chatController_1.sendChatMessage);
router.put("/chat/me/:id/read", chatController_1.readMyChat);
router.post("/chat/me/:id/typing", chatController_1.typingInChat);
router.put("/chat/me/:id/settings", chatController_1.setChatSettings);
router.post("/chat/me/:id/members", chatController_1.addChatMembers);
router.put("/chat/me/:id/members/:employee", chatController_1.setChatAdmin);
router.delete("/chat/me/:id/members/:employee", chatController_1.removeChatMember);
router.post("/chat/me/:id/leave", chatController_1.leaveGroupChat);
router.post("/notification/announce", (0, permission_1.requirePermission)("creates"), notificationController_1.announce);
// ========= ຄຳຂໍລາພັກ — /me ສຳລັບ app ມືຖືຂອງພະນັກງານ; HR (ຕ້ອງມີສິດແກ້ໄຂ ທັງເບິ່ງລາຍການ) ອະນຸມັດ = ບັນທຶກລາພັກລົງການເຂົ້າວຽກ
router.get("/leave/me", leaveController_1.getMyLeaves);
router.post("/leave/me", hrHelpers_1.leaveFileUpload, leaveController_1.createMyLeave);
router.put("/leave/me/cancel/:id", leaveController_1.cancelMyLeave);
// ໃບລາທີ່ແນບ — ເຈົ້າຂອງ + ຜູ້ມີສິດອະນຸມັດລາພັກ (app); HR ເປີດໃນເວັບ
router.get("/leave/me/file/:id", leaveController_1.getMyLeaveFile);
router.get("/leave/me/file/:id/link", leaveController_1.getMyLeaveFileLink);
router.get("/leave/file/download/:id", (0, permission_1.requirePermission)("updates"), leaveController_1.downloadLeaveFile);
router.post("/leave/fetch", (0, permission_1.requirePermission)("updates"), branchAccess_1.inChosenBranch, leaveController_1.getLeaves);
router.post("/leave/balance", (0, permission_1.requirePermission)("updates"), leaveController_1.getLeaveBalance);
// HR ບັນທຶກລາພັກແທນ (ໃບລາເຈ້ຍທີ່ພະນັກງານເຊັນ) — ອະນຸມັດທັນທີ; ແນບຮູບໃບລາໄດ້ (field "files")
router.post("/leave/create", (0, permission_1.requirePermission)("creates"), hrHelpers_1.leaveFileUpload, leaveController_1.createLeave);
router.get("/leave/quota/:id", leaveController_1.getLeaveQuota);
router.put("/leave/quota/:id", (0, permission_1.requirePermission)("updates"), leaveController_1.setLeaveQuota);
router.put("/leave/approve/:id", (0, permission_1.requirePermission)("updates"), leaveController_1.approveLeave);
router.put("/leave/reject/:id", (0, permission_1.requirePermission)("updates"), leaveController_1.rejectLeave);
router.put("/leave/revoke/:id", (0, permission_1.requirePermission)("updates"), leaveController_1.revokeLeave);
// ປະເພດການລາພັກ (HR) — ຊື່, ໄດ້/ບໍ່ໄດ້ເງິນເດືອນ, ຂີດຈຳກັດມື້ຕໍ່ປີ / ຕໍ່ຄັ້ງ
router.get("/leave-type/fetch", leaveTypeController_1.getLeaveTypes);
router.post("/leave-type/create", (0, permission_1.requirePermission)("creates"), leaveTypeController_1.createLeaveType);
router.put("/leave-type/:id", (0, permission_1.requirePermission)("updates"), leaveTypeController_1.updateLeaveType);
router.delete("/leave-type/:id", (0, permission_1.requirePermission)("deletes"), leaveTypeController_1.deleteLeaveType);
// ========= ແຈ້ງລືມສະແກນ / ຂໍແກ້ເວລາ — /me ສຳລັບ app ມືຖື; HR ອະນຸມັດ = ບັນທຶກເວລາລົງການເຂົ້າວຽກ
router.get("/correction/me", correctionController_1.getMyCorrections);
router.post("/correction/me", correctionController_1.createMyCorrection);
router.put("/correction/me/cancel/:id", correctionController_1.cancelMyCorrection);
router.post("/correction/fetch", (0, permission_1.requirePermission)("updates"), branchAccess_1.inChosenBranch, correctionController_1.getCorrections);
router.put("/correction/approve/:id", (0, permission_1.requirePermission)("updates"), correctionController_1.approveCorrection);
router.put("/correction/reject/:id", (0, permission_1.requirePermission)("updates"), correctionController_1.rejectCorrection);
// ========= ເງິນເດືອນ — /setting ແລະ /line/:id ກ່ອນ /:id; ຈ່າຍ = ເງິນອອກຈາກບັນຊີເງິນຄັງ + ລົງບັນຊີຄູ່
// ================= ເງິນເບີກລ່ວງໜ້າ — ພະນັກງານຂໍຜ່ານ app; HR ອະນຸມັດ, ຈ່າຍເງິນ, ຫັກຄືນຜ່ານເງິນເດືອນ
router.get("/advance/me", advanceController_1.getMyAdvances);
router.post("/advance/me", advanceController_1.createMyAdvance);
router.put("/advance/me/cancel/:id", advanceController_1.cancelMyAdvance);
// ອະນຸມັດຜ່ານ app — ພະນັກງານທີ່ຜູກບັນຊີຜູ້ໃຊ້ ແລະ ໄດ້ສິດແຕ່ລະປະເພດ (ສິດກວດໃນ controller)
router.get("/approve/me", approvalController_1.getMyApprovals);
router.get("/approve/me/:kind", approvalController_1.getMyApprovalList);
router.put("/approve/me/:kind/:id/:action", approvalController_1.decideMyApproval);
router.post("/advance/fetch", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), branchAccess_1.inChosenBranch, advanceController_1.getAdvances);
router.post("/advance/create", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("creates"), advanceController_1.createAdvance);
router.put("/advance/approve/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), advanceController_1.approveAdvance);
router.put("/advance/reject/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), advanceController_1.rejectAdvance);
router.put("/advance/cancel/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.advanceCancel, advanceController_1.cancelAdvance);
router.put("/advance/pay/:id", accountingAccess_1.requirePayAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.advancePay, advanceController_1.payAdvance);
router.put("/advance/unpay/:id", accountingAccess_1.requirePayAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.advanceUnpay, advanceController_1.unpayAdvance);
router.put("/advance/repayment/confirm/:id", accountingAccess_1.requirePayAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.advanceRepayConfirm, advanceController_1.confirmAdvanceRepayment);
router.put("/advance/repayment/reject/:id", accountingAccess_1.requirePayAccess, (0, permission_1.requirePermission)("updates"), advanceController_1.rejectAdvanceRepayment);
router.put("/advance/schedule/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), advanceController_1.updateAdvanceSchedule);
router.post("/advance/repay/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), advanceController_1.repayAdvance);
// ປະຫວັດການສົ່ງຄືນ ແລະ ລາຍລະອຽດເງິນເບີກ — HR ແລະ ບັນຊີ ເຫັນທັງສອງ; ລຶບການຮັບຄືນທີ່ເງິນເຂົ້າບັນຊີແລ້ວ = ສະເພາະຜູ້ຈ່າຍ (ກວດໃນ controller)
router.post("/advance/repayment/fetch", accountingAccess_1.requireSalaryOrAccounting, accountingDesk_1.getAdvanceRepayments);
router.delete("/advance/repayment/:id", accountingAccess_1.requireSalaryOrAccounting, (0, permission_1.requirePermission)("deletes"), advanceController_1.deleteAdvanceRepayment);
router.get("/advance/:id", accountingAccess_1.requireSalaryOrAccounting, (0, permission_1.requirePermission)("updates"), advanceController_1.getAdvance);
// ================= ສະເໜີງົບ (ຈັດງານ / ຈັດຊື້) — ຫົວໜ້າສະເໜີ (app + ຂອງຂ້ອຍ), ປະທານອະນຸມັດ (approve_budget), ບັນຊີຈ່າຍ, ຫົວໜ້າສະຫຼຸບ
router.get("/budget-request/me", budgetRequestController_1.getMyBudgetRequests);
router.get("/budget-request/me/options", budgetRequestController_1.getMyBudgetOptions);
router.get("/budget-request/me/file/:id", budgetRequestController_1.getMyBudgetFile);
router.get("/budget-request/me/file/:id/link", budgetRequestController_1.getMyBudgetFileLink);
router.post("/budget-request/me", planAccess_1.requireActivePlan, hrHelpers_1.budgetFileUpload, budgetRequestController_1.createMyBudgetRequest);
router.put("/budget-request/me/:id/recall", planAccess_1.requireActivePlan, budgetRequestController_1.recallMyBudgetRequest);
router.put("/budget-request/me/:id/cancel", planAccess_1.requireActivePlan, budgetRequestController_1.cancelMyBudgetRequest);
router.put("/budget-request/me/:id/settle", planAccess_1.requireActivePlan, hrHelpers_1.budgetFileUpload, budgetRequestController_1.settleMyBudgetRequest);
router.get("/budget-request/me/:id", budgetRequestController_1.getMyBudgetRequest);
router.put("/budget-request/me/:id", planAccess_1.requireActivePlan, hrHelpers_1.budgetFileUpload, budgetRequestController_1.updateMyBudgetRequest);
router.delete("/budget-request/me/:id", planAccess_1.requireActivePlan, budgetRequestController_1.deleteMyBudgetRequest);
// HR / ບັນຊີ / ຜູ້ອະນຸມັດ (ໃຜເປີດໄດ້ ກວດໃນ controller)
const budgetMenu = (0, menuAccess_1.requireMenu)("/hr/budget-requests", "ທ່ານບໍ່ມີສິດເຂົ້າເມນູ ສະເໜີງົບ");
router.post("/budget-request/fetch", branchAccess_1.inChosenBranch, budgetRequestController_1.getBudgetRequests);
router.get("/budget-request/file/download/:id", budgetRequestController_1.downloadBudgetFile);
// HR ສະເໜີແທນຫົວໜ້າ / ແກ້ໃບທີ່ຖືກສົ່ງກັບແທນ
router.get("/budget-request/options", budgetMenu, budgetRequestController_1.getBudgetOptions);
router.post("/budget-request/create", planAccess_1.requireActivePlan, budgetMenu, (0, permission_1.requirePermission)("creates"), hrHelpers_1.budgetFileUpload, budgetRequestController_1.createBudgetFor);
router.put("/budget-request/update/:id", planAccess_1.requireActivePlan, budgetMenu, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.budgetUpdate, hrHelpers_1.budgetFileUpload, budgetRequestController_1.updateBudgetFor);
router.get("/budget-request/setting", budgetMenu, budgetRequestController_1.getBudgetSetting);
router.put("/budget-request/setting", budgetMenu, (0, permission_1.requirePermission)("updates"), budgetRequestController_1.saveBudgetSetting);
router.put("/budget-request/approve/:id", planAccess_1.requireActivePlan, auditRoutes_1.AUDIT.budgetDecide, budgetRequestController_1.approveBudgetRequest);
router.put("/budget-request/reject/:id", planAccess_1.requireActivePlan, auditRoutes_1.AUDIT.budgetDecide, budgetRequestController_1.rejectBudgetRequest);
router.put("/budget-request/return/:id", planAccess_1.requireActivePlan, auditRoutes_1.AUDIT.budgetDecide, budgetRequestController_1.returnBudgetRequest);
router.put("/budget-request/cancel/:id", budgetMenu, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.budgetCancel, budgetRequestController_1.cancelBudgetRequest);
router.put("/budget-request/pay/:id", accountingAccess_1.requireBudgetPay, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.budgetPay, budgetRequestMoney_1.payBudgetRequest);
router.put("/budget-request/unpay/:id", accountingAccess_1.requireBudgetPay, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.budgetUnpay, budgetRequestMoney_1.unpayBudgetRequest);
router.put("/budget-request/settle/confirm/:id", accountingAccess_1.requireBudgetPay, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.budgetConfirm, budgetRequestMoney_1.confirmBudgetSettle);
router.put("/budget-request/settle/return/:id", accountingAccess_1.requireBudgetPay, (0, permission_1.requirePermission)("updates"), budgetRequestMoney_1.returnBudgetSettle);
router.put("/budget-request/settle/undo/:id", accountingAccess_1.requireBudgetPay, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.budgetUndo, budgetRequestMoney_1.undoBudgetSettle);
// HR ສະຫຼຸບແທນຜູ້ສະເໜີ (ເຊັ່ນ ລາອອກແລ້ວ)
router.put("/budget-request/settle/:id", budgetMenu, (0, permission_1.requirePermission)("updates"), hrHelpers_1.budgetFileUpload, budgetRequestController_1.settleBudgetFor);
router.get("/budget-request/:id", budgetRequestController_1.getBudgetRequest);
// ================= ມອບໝາຍວຽກ — HR ມອບໝາຍໃນເວັບ (ແຈ້ງເຕືອນເດັ້ງຂຶ້ນຈໍ), ພະນັກງານອັບເດດໃນ app
router.get("/task/me", taskController_1.getMyTasks);
router.put("/task/me/item/:id", taskController_1.updateMyTaskItem);
router.put("/task/me/progress/:id", taskController_1.updateMyTaskProgress);
router.get("/task/me/file/:id", taskController_1.getMyTaskFileLink);
router.get("/task/me/comment/:id", taskController_1.getMyTaskComments);
router.post("/task/me/comment/:id", taskController_1.createMyTaskComment);
router.delete("/task/me/comment/:id", taskController_1.deleteMyTaskComment);
router.get("/task/me/assigned", taskController_1.getMyAssignedTasks);
router.post("/task/me/assigned", taskController_1.createMyAssignedTask);
router.put("/task/me/assigned/:id/status", taskController_1.updateMyAssignedTaskStatus);
router.put("/task/me/assigned/:id/follower", taskController_1.setMyTaskFollower);
router.delete("/task/me/assigned/:id", taskController_1.deleteMyAssignedTask);
router.get("/task/project/fetch", taskController_1.getTaskProjects);
router.post("/task/project/create", (0, permission_1.requirePermission)("creates"), taskController_1.createTaskProject);
router.put("/task/project/:id", (0, permission_1.requirePermission)("updates"), taskController_1.updateTaskProject);
router.delete("/task/project/:id", (0, permission_1.requirePermission)("deletes"), taskController_1.deleteTaskProject);
router.post("/task/file/:id", (0, permission_1.requirePermission)("creates", "updates"), hrHelpers_1.taskFileUpload, taskController_1.uploadTaskFiles);
router.get("/task/file/download/:id", taskController_1.downloadTaskFile);
router.delete("/task/file/:id", (0, permission_1.requirePermission)("updates"), taskController_1.deleteTaskFile);
router.post("/task/comment/:id", taskController_1.createTaskComment);
router.delete("/task/comment/:id", taskController_1.deleteTaskComment);
router.post("/task/fetch", taskController_1.getTasks);
router.post("/task/create", (0, permission_1.requirePermission)("creates"), taskController_1.createTask);
router.post("/task/bulk", (0, permission_1.requirePermission)("updates"), taskController_1.bulkTasks);
router.put("/task/status/:id", (0, permission_1.requirePermission)("updates"), taskController_1.updateTaskStatus);
router.put("/task/star/:id", taskController_1.toggleTaskStar);
router.put("/task/item/:id", (0, permission_1.requirePermission)("updates"), taskController_1.updateTaskItem);
router.get("/task/:id", taskController_1.getTask);
router.put("/task/:id", (0, permission_1.requirePermission)("updates"), taskController_1.updateTask);
// ຄຳຮ້ອງທີ່ລໍຖ້າ HR (ໜ້າ desktop)
router.get("/hr/pending", (0, permission_1.requirePermission)("updates"), hrSummaryController_1.getHrPending);
// ເດືອນເງິນເດືອນປັດຈຸບັນ + ຮອບ (ວັນຕັດຮອບ) — ທຸກຄົນທີ່ເຂົ້າລະບົບ (ບໍ່ມີຕົວເລກເງິນ); ກ່ອນ /payroll/:id
router.get("/payroll/cycle", payrollController_1.getPayrollCycle);
router.get("/payroll/setting", salaryAccess_1.requireSalaryAccess, payrollController_1.getPayrollSetting);
router.get("/payroll/expense-default", accountingAccess_1.requireSalaryOrAccounting, payrollController_1.getPayrollExpenseDefault);
router.put("/payroll/setting", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), payrollController_1.savePayrollSetting);
router.post("/payroll/fetch", salaryAccess_1.requireSalaryAccess, payrollController_1.getPayrolls);
router.post("/payroll/tax-report", salaryAccess_1.requireSalaryAccess, payrollController_1.getPayrollTaxReport);
router.post("/payroll/create", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("creates"), payrollController_1.createPayroll);
router.put("/payroll/recalc/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), payrollController_1.recalcPayroll);
router.put("/payroll/rate/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.payrollRate, payrollController_1.setPayrollRate);
router.post("/payroll/line/preview/:id", salaryAccess_1.requireSalaryAccess, payrollController_1.previewPayrollLine);
router.put("/payroll/line/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.payrollLineUpdate, payrollController_1.updatePayrollLine);
router.delete("/payroll/line/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.payrollLineDelete, payrollController_1.deletePayrollLine);
// HR ສົ່ງໃຫ້ບັນຊີ / ດຶງຄືນ; ບັນຊີ (ຜູ້ມີເມນູ ບັນທຶກບັນຊີປະຈຳວັນ) ຈ່າຍ / ຍົກເລີກການຈ່າຍ / ສົ່ງຄືນ HR — HR ບໍ່ແຕະເງິນ
router.put("/payroll/submit/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.payrollSubmit, payrollController_1.submitPayroll);
router.put("/payroll/recall/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.payrollRecall, payrollController_1.recallPayroll);
router.put("/payroll/return/:id", accountingAccess_1.requireAccounting, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.payrollReturn, payrollController_1.returnPayroll);
router.put("/payroll/pay/:id", accountingAccess_1.requirePayAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.payrollPay, payrollController_1.payPayroll);
router.put("/payroll/unpay/:id", accountingAccess_1.requirePayAccess, (0, permission_1.requirePermission)("updates"), auditRoutes_1.AUDIT.payrollUnpay, payrollController_1.unpayPayroll);
router.get("/accounting/pending", accountingAccess_1.requireAccounting, accountingDesk_1.getAccountingPending);
router.post("/accounting/payroll/fetch", accountingAccess_1.requireAccounting, accountingDesk_1.getPaidPayrolls);
router.post("/accounting/advance/fetch", accountingAccess_1.requireAccounting, accountingDesk_1.getPaidAdvances);
router.get("/accounting/payroll/:id", accountingAccess_1.requireAccounting, payrollController_1.getPayrollForAccounting);
// ສະລິບເງິນເດືອນຂອງຕົນເອງ (app ມືຖື) — ກ່ອນ /payroll/:id
router.get("/payroll/me", payrollController_1.getMyPayslips);
// ກວດເງິນເດືອນຫຼວງໜ້າ (ເດືອນທີ່ຍັງບໍ່ຈ່າຍ) — ຄິດຈາກການເຂົ້າວຽກເຖິງມື້ນີ້ + ເງິນເພີ່ມ/ຫັກໃນໃບຮ່າງ
router.get("/payroll/me/preview", payrollController_1.getMyPayrollPreview);
router.get("/payroll/:id", salaryAccess_1.requireSalaryAccess, payrollController_1.getPayroll);
router.delete("/payroll/:id", salaryAccess_1.requireSalaryAccess, (0, permission_1.requirePermission)("deletes"), auditRoutes_1.AUDIT.payrollDelete, payrollController_1.deletePayroll);
exports.default = router;
