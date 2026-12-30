import { Router } from "express";
import { createUpload, createUploadFile } from "../utils/uploadFile";
import { verifyToken, login, checkSession } from "../middleware/auth";
import { createCompany, listCompanies, setCompanyStatus, updateCompanyInfo } from "../controllers/platformController";
import { cancelPayment, listPayments, recordPayment } from "../controllers/platformBilling";
import { createPackage, getMyPlan, listPackages, setCompanyPlan, updatePackage } from "../controllers/planController";
import { createAdmin, listAdmins, platformLogin, platformLoginWithOffice, platformMe, requirePlatformAdmin, updateAdmin } from "../controllers/platformAuth";
import { appExpiredGuard, moduleGate, requireActivePlan } from "../middleware/planAccess";
import { requirePermission } from "../middleware/permission";
import { hideSalaryFields, requireSalaryAccess } from "../middleware/salaryAccess";
import { AUDIT } from "../middleware/auditRoutes";
import { createRecurringFromExpense, deleteRecurringExpense, getRecurringExpenses, updateRecurringExpense } from "../controllers/bansi/recurringExpenseController";
import { requireMenu, requireUserAdmin } from "../middleware/menuAccess";
import { inChosenBranch } from "../middleware/branchAccess";
import {
  cancelLoanPayment, createLoan, deleteLoan, getAccrualRuns, getLoan, getLoans, payLoan, previewAccrual, previewLoan, runAccrual, undoAccrual, updateLoan,
} from "../controllers/bansi/loanController";
import {
  cancelApplication, routeApplication, createApplication, createCollateral, createCustomer, createProduct, decideApplication, deleteApplication, deleteCollateral,
  deleteCustomer, disburseApplication, getApplication, getApplications, getContract, getContracts, getCustomer, getCustomers, getProducts,
  previewApplication, saveClassRules, undoDisbursement, updateApplication, updateCollateral, updateCustomer, updateProduct, updateRepayment,
} from "../controllers/credit/creditController";
import { getRouteOptions } from "../controllers/credit/creditRouting";
import {
  collectContract, createCollection, decideWaiver, deleteCollection, getCollections, getDashboard, getDueCalendar, quoteContract, undoWaiver, waivePenalty,
} from "../controllers/credit/collectionController";
import {
  getClassification, postClassification, recoverContract, restructureContract, undoClassification, undoRestructure, undoWriteOff, writeOffContract,
} from "../controllers/credit/riskController";
import { createNotice, deleteDocument, downloadDocument, getDocuments, uploadDocuments } from "../controllers/credit/creditDocController";
import { getCreditReport } from "../controllers/credit/creditReportController";
import { getAuditLogs } from "../controllers/auditController";

// ເງິນເດືອນ / ເງິນເບີກ / ເງິນ OT ທີ່ຄິດຈາກເງິນເດືອນ — ຊ່ອນສຳລັບຜູ້ທີ່ບໍ່ມີສິດເມນູເງິນເດືອນ (middleware/salaryAccess)
// ເງິນເດືອນ + ສະກຸນເງິນເດືອນ: ຄົນທີ່ບໍ່ມີສິດເງິນເດືອນ ບໍ່ເຫັນ ແລະ ປ່ຽນບໍ່ໄດ້
const hideEmployeeSalary = hideSalaryFields("basic_salary", "currency_id", "pay_currency");
const hideSummaryMoney = hideSalaryFields("advance_balance", "last_payroll");
const hideOvertimeEstimate = hideSalaryFields("estimate");
import { getUsers, createUser, getUserById, updateUser, deleteUser, updatePassword, getTypeUser } from "../controllers/userController";
import { getcurrency, updateCurrency } from "../controllers/currencyController";
import { createBank, updateBank, deleteBank, fetchBank, getBankOption } from "../controllers/bankController";
import { USER_ADMIN_MENU_PATH, getAllMainMenus, getMainMenus } from "../controllers/menuController";
// ======== bansi (ບັນຊີ)
import { createTypeAcount, updateTypeAcount, getTypeAcount, getTypeAcountOption } from "../controllers/bansi/typeAcountController";
import { createTypeTreasury, updateTypeTreasury, deleteTypeTreasury, getTypeTreasury,getTypeTreasurOption, getTreasurbytype } from "../controllers/bansi/typeTreasuryController";
import { createTreasuryCategory, deleteTreasuryCategory, getTreasuryCategories, updateTreasuryCategory } from "../controllers/bansi/treasuryCategoryController";
import {
    createTreasuryAcount,
    updateTreasuryAcount,
    getTreasuryAcount,
    getAcountOption,
    getAcountOptionExcept,
    getTreasuryAcountOption,
    getTreasurtypeone,
    sortTreasuryAccounts,
} from "../controllers/bansi/treasuryAcountController";
import { createTransferMoney, getTransferMoney, getAccountStatement } from "../controllers/bansi/transferMoneyControlle";
import { getTypeInexp, getTypeInexpOption, createTypeInexp, updateTypeInexp, addSubCategory } from "../controllers/bansi/typeinexpController";
import {
    getFiscalYears, getFiscalYearOption, createFiscalYear, updateFiscalYear,
    setCurrentFiscalYear, closeFiscalYear, reopenFiscalYear, deleteFiscalYear,
} from "../controllers/bansi/fiscalYearController";
import { getExchangeRates, createExchangeRate, deleteExchangeRate } from "../controllers/bansi/exchangeRateController";
import { getOpeningBalances, saveOpeningBalances } from "../controllers/bansi/openingBalanceController";
import { getPaymentMethods, getPaymentMethodOption, createPaymentMethod, updatePaymentMethod } from "../controllers/bansi/paymentMethodController";
import { getJournalTypes, getJournalTypeOption, createJournalType, updateJournalType } from "../controllers/bansi/journalTypeController";
import { verifyMenuLock, saveMenuLock, removeMenuLock } from "../controllers/bansi/menuLockController";
import { getIncomes, createIncome, updateIncome, cancelIncome, downloadIncomeFile } from "../controllers/bansi/incomeController";
import { getExpenses, createExpense, updateExpense, cancelExpense, downloadExpenseFile } from "../controllers/bansi/expenseController";
import { getAccountMovements } from "../controllers/bansi/accountMovement";
import {
    getDocNumberings, getDocNumberingOption, createDocNumbering, updateDocNumbering, nextDocNumber,
} from "../controllers/bansi/docNumberingController";
import { getTaxes, getTaxOption, createTax, updateTax } from "../controllers/bansi/taxController";
import { getAccountSetting, updateAccountSetting } from "../controllers/bansi/accountSettingController";
import {
  cancelWithholding, createWithholding, getProfitTax, getVatReport, getWithholdings, postProfitTax,
} from "../controllers/bansi/taxReportController";
import { cancelTaxPayment, createTaxPayment, getTaxOutstanding, getTaxPayments } from "../controllers/bansi/taxPaymentController";
import { postFxReval, previewFxReval, undoFxReval } from "../controllers/bansi/fxRevalController";
import {
  closePeriod, deleteBankRec, getBankRecAccounts, getBankRecHistory, getPeriodCloseStatus, openBankRec, reopenPeriod, saveBankRec,
} from "../controllers/bansi/closingController";
import {
  createFixedAsset, deleteFixedAsset, disposeFixedAsset, getAssetSchedule, getDepreciationRuns, getFixedAssets, previewDepreciation,
  restoreFixedAsset, runDepreciation, undoDepreciation, updateFixedAsset,
} from "../controllers/bansi/fixedAssetController";
import {
  getChartAccounts, getChartAccountOption, createChartAccount, updateChartAccount, deleteChartAccount,
  getStandardChartPlan, importStandardChart,
  getGlMappings, saveGlMappings, getGlStatus, rebuildGl,
} from "../controllers/bansi/chartAccountController";
import {
  getJournalEntries, createJournalEntry, reverseJournalEntry, getGlBalances, getGlLedger,
} from "../controllers/bansi/journalController";
import {
  getPartners, createPartner, updatePartner, getPartnerDocs, createPartnerDoc,
  updatePartnerDoc, cancelPartnerDoc,
  getPartnerPayments, createPartnerPayment, cancelPartnerPayment,
} from "../controllers/bansi/arapController";
import { createPartnerContact, removePartnerContact, updatePartnerContact } from "../controllers/bansi/partnerContactController";
import {
  getBudgets, createBudget, updateBudget, deleteBudget, getBudgetExpenses, checkBudget,
} from "../controllers/bansi/budgetController";
// ======== ຂໍ້ມູນພື້ນຖານ (HR)
import {
  getDepartments, getDepartmentOption, createDepartment, updateDepartment, deleteDepartment, getProvinces,
} from "../controllers/hr/departmentController";
import {
  getEmployees, getEmployeeOption, getAttendanceModes, setAttendanceMode, getMyEmployee, updateMyProfilePhoto, createEmployee, updateEmployee, deleteEmployee,
  uploadEmployeeDocuments, updateEmployeeDocument, downloadEmployeeDocument, deleteEmployeeDocument, resetAppPassword,
} from "../controllers/hr/employeeController";
import { bulkUpdateEmployees, checkEmployeeImport, runEmployeeImport } from "../controllers/hr/employeeImportController";
import { getCompany, saveCompany, getScanQr, saveScanQr, resolveMapLink, saveUniformPhoto, removeUniformPhoto } from "../controllers/hr/companyController";
import { appLogin, changeAppPassword, requestAppOtp, verifyAppOtp } from "../controllers/hr/appAuthController";
import { aiChat, aiHello, aiSpeak, aiTranscribe, voiceQuestionUpload } from "../controllers/hr/aiController";
import { getWebAiStatus, webAiChat } from "../controllers/ai/webAiController";
import { webAiUpload } from "../controllers/ai/webAiFiles";
import { webAiSpeak, webAiTranscribe } from "../controllers/ai/webAiSpeech";
import { getAttendanceVoice } from "../controllers/hr/voiceController";
import { apkUpload, createAppRelease, deleteAppRelease, getAppReleases, getLatestAppRelease, ownCompanyOnly, requireReleaseKey, saveIphoneLink } from "../controllers/hr/appReleaseController";
import { addMyWorkPlanProgress, createMyWorkPlan, deleteMyWorkPlan, getMyWorkPlan, getMyWorkPlans, updateMyWorkPlan } from "../controllers/hr/myWorkPlanController";
import {
  createMyMoneyAccount, createMyMoneyCategory, createMyMoneyEntry, deleteMyMoneyAccount, deleteMyMoneyCategory, deleteMyMoneyEntry,
  getMyMoneyAccounts, getMyMoneyBanks, getMyMoneyCategories, getMyMoneyEntries, getMyMoneyEntryPhoto, getMyMoneySummary,
  updateMyMoneyAccount, updateMyMoneyCategory, updateMyMoneyEntry,
} from "../controllers/hr/myMoneyController";
import {
  createMyNote, createMyNoteFolder, deleteMyNote, deleteMyNoteFolder, getMyNotes, renameMyNoteFolder, updateMyNote,
} from "../controllers/hr/noteController";
import {
  scanAttendance, getMyAttendance, getDailyAttendance, getMonthlyAttendance, getEmployeeAttendance,
  saveAttendance, deleteAttendance, getHolidays, getMyHolidays, createHoliday, deleteHoliday,
} from "../controllers/hr/attendanceController";
import {
  getPayrollSetting, savePayrollSetting, getPayrolls, getPayroll, getMyPayslips, getMyPayrollPreview, createPayroll, recalcPayroll, setPayrollRate,
  previewPayrollLine, updatePayrollLine, deletePayrollLine, deletePayroll, payPayroll, unpayPayroll, getPayrollExpenseDefault, getPayrollTaxReport, getPayrollCycle,
  submitPayroll, recallPayroll, returnPayroll, getPayrollForAccounting } from "../controllers/hr/payrollController";
import { getAccountingPending, getAdvanceRepayments, getPaidAdvances, getPaidPayrolls } from "../controllers/hr/accountingDesk";
import { requireAccounting, requireBudgetPay, requirePayAccess, requireSalaryOrAccounting } from "../middleware/accountingAccess";
import {
  getMyLeaves, createMyLeave, cancelMyLeave, getLeaves, getLeaveBalance, createLeave, approveLeave, rejectLeave, revokeLeave, getLeaveQuota, setLeaveQuota,
  getMyLeaveFile, getMyLeaveFileLink, openLeaveFile, downloadLeaveFile,
} from "../controllers/hr/leaveController";
import { getLeaveTypes, createLeaveType, updateLeaveType, deleteLeaveType } from "../controllers/hr/leaveTypeController";
import { createOvertime, deleteOvertime, getMyOvertime, getOvertimes, updateOvertime } from "../controllers/hr/overtimeController";
import {
  approveOvertimeRequest, cancelMyOvertimeRequest, checkMyOvertimeRequest, createMyOvertimeRequest, getMyOvertimeRequests, getOffdayWork, getOvertimeRequests, skipOffdayWork,
  rejectOvertimeRequest,
} from "../controllers/hr/otRequestController";
import {
  answerMySwap, approveShiftSwap, cancelMySwap, createMySwap, getMySwapOptions, getMySwaps, getShiftSwaps, rejectShiftSwap,
} from "../controllers/hr/shiftSwapController";
import { getMyWorkHistory } from "../controllers/hr/historyController";
import { getMyColleagues } from "../controllers/hr/teamController";
import { autoAssignBosses, getMyOrg, getOrgChart, setBoss } from "../controllers/hr/orgController";
import { createPosition, deletePosition, getPositionOption, getPositions, updatePosition } from "../controllers/hr/positionController";
import {
  acknowledgeMyMeeting, answerMyMeeting, cancelMeeting, cancelMyMeeting, checkMeeting, checkMyMeeting, createMeeting, createMyMeeting, getMeeting, getMeetingOptions,
  getMeetings, getMyMeeting, getMyMeetingOptions, getMyMeetings, getMyPendingMeetings, updateMeeting, updateMyMeeting,
} from "../controllers/hr/meetingController";
import {
  addMeetingAction, addMeetingNote, addMyMeetingAction, addMyMeetingNote, approveMeeting, approveMyMeeting, deleteMeetingAction, deleteMeetingFile, deleteMeetingNote,
  deleteMyMeetingAction, deleteMyMeetingFile, deleteMyMeetingNote, downloadMeetingFile, downloadMyMeetingFile, reopenMeeting, reopenMyMeeting, returnMeeting,
  returnMyMeeting, saveMeetingMinutes, saveMyMeetingMinutes, setMeetingAttendance, setMyMeetingAttendance, endMeeting, endMyMeeting, startMeeting, startMyMeeting, submitMeeting, submitMyMeeting, updateMeetingNote,
  updateMyMeetingNote, uploadMeetingFiles, uploadMyMeetingFiles,
} from "../controllers/hr/meetingMinutesController";
import { getMyMeetingHistory } from "../controllers/hr/meetingHistoryController";
import { createMeetingRoom, deleteMeetingRoom, getMeetingRooms, saveMeetingSetting, updateMeetingRoom } from "../controllers/hr/meetingRoomController";
import { createBranch, deleteBranch, getBranchOptions, getBranchScanQr, getBranches, saveBranchScanQr, updateBranch } from "../controllers/hr/branchController";
import { getMySchedule } from "../controllers/hr/mySchedule";
import { createShift, deleteShift, getRoster, getShifts, saveRoster, updateShift } from "../controllers/hr/shiftController";
import {
  createAllowanceType, deleteAllowanceType, deleteEmployeeAllowance, endEmployeeAllowance, getAllowanceOverview, getAllowanceTypes, getEmployeeAllowances,
  saveEmployeeAllowance, updateAllowanceType,
} from "../controllers/hr/allowanceController";
import {
  deleteEmployeeWelfare, endEmployeeWelfare, getEmployeeWelfare, getMyWelfare, getWelfareItems, getWelfareOverview, saveEmployeeWelfare,
} from "../controllers/hr/welfareController";
import {
  createExtraPayItems, deleteExtraPayItem, getExtraPayItems, getExtraPayMonth, saveExtraPay, updateExtraPayItem,
} from "../controllers/hr/extraPayController";
import {
  approveMovement, cancelMovement, createMovement, downloadMovementFile, getMovementCurrent, getMovements, rejectMovement, updateMovement,
} from "../controllers/hr/movementController";
import {
  approveResignation, cancelMyResignation, cancelResignation, createMyResignation, createResignation, downloadResignationFile, getMyResignations,
  getResignationSetting, getResignations, previewResignation, rejectResignation, saveResignationSetting, updateResignation,
} from "../controllers/hr/resignationController";
import {
  acknowledgeMyAppraisal, addRoundPeople, analyzeAppraisalHr, analyzeMyTeamAppraisal, confirmAppraisal, createRound, deleteRound, excludeAppraisal, getAppraisal,
  getCriteria, getMyAppraisals, getMyTeamAppraisal, getMyTeamAppraisals, getRound, getRounds, returnAppraisal, saveAppraisalHr, saveCriteria,
  includeAppraisal, saveMyTeamAppraisal, unconfirmAppraisal, updateRound,
} from "../controllers/hr/appraisalController";
import { createHrOption, deleteHrOption, getHrOptionList, getHrOptions, updateHrOption } from "../controllers/hr/hrOptionController";
import { deleteSkill, deleteSkillType, getSkills, saveSkill, saveSkillType, setEmployeeSkills } from "../controllers/hr/skillController";
import { createResume, deleteResume, downloadResumeFile, updateResume } from "../controllers/hr/resumeController";
import {
  approveCorrection, cancelMyCorrection, createMyCorrection, getCorrections, getMyCorrections, rejectCorrection,
} from "../controllers/hr/correctionController";
import { companyDocUpload, companyLogoUpload, creditDocUpload, documentUpload, leaveFileUpload, budgetFileUpload, partnerLogoUpload, profileUpload, receiptUpload, taskFileUpload, uniformPhotoUpload, meetingFileUpload } from "../controllers/hr/hrHelpers";
import {
  approveAdvance, cancelAdvance, cancelMyAdvance, createAdvance, createMyAdvance, deleteAdvanceRepayment, getAdvance, getAdvances, getMyAdvances,
  confirmAdvanceRepayment, rejectAdvanceRepayment,
  payAdvance, rejectAdvance, repayAdvance, unpayAdvance, updateAdvanceSchedule,
} from "../controllers/hr/advanceController";
import {
  approveBudgetRequest, cancelBudgetRequest, cancelMyBudgetRequest, createBudgetFor, createMyBudgetRequest, deleteMyBudgetRequest, downloadBudgetFile, getBudgetOptions,
  getBudgetRequest, getBudgetRequests, getBudgetSetting, getMyBudgetFile, getMyBudgetFileLink, getMyBudgetOptions, getMyBudgetRequest, getMyBudgetRequests, openBudgetFile,
  recallMyBudgetRequest, rejectBudgetRequest, returnBudgetRequest, saveBudgetSetting, settleBudgetFor, settleMyBudgetRequest, updateBudgetFor, updateMyBudgetRequest,
} from "../controllers/hr/budgetRequestController";
import { confirmBudgetSettle, payBudgetRequest, returnBudgetSettle, undoBudgetSettle, unpayBudgetRequest } from "../controllers/hr/budgetRequestMoney";
import { decideMyApproval, getMyApprovalList, getMyApprovals } from "../controllers/hr/approvalController";
import { getEmployeeSummary, getExpiring, getHrPending, getSalaryHistory } from "../controllers/hr/hrSummaryController";
import { createCompanyDocument, deleteCompanyDocument, downloadCompanyDocument, getCompanyDocuments, updateCompanyDocument } from "../controllers/hr/companyDocumentController";
import {
  bulkTasks, createMyTaskComment, createTask, createTaskComment, createTaskProject, deleteMyTaskComment, deleteTaskComment, deleteTaskFile,
  deleteTaskProject, downloadTaskFile, getMyTaskComments, getMyTaskFileLink, getMyTasks, getTask, getTaskProjects, getTasks, openTaskFile,
  toggleTaskStar, updateMyTaskItem, updateMyTaskProgress, updateTask, updateTaskItem, updateTaskProject, updateTaskStatus, uploadTaskFiles,
  getMyAssignedTasks, createMyAssignedTask, updateMyAssignedTaskStatus, deleteMyAssignedTask, setMyTaskFollower,
} from "../controllers/hr/taskController";
import { getBirthdayWall, getMyBirthdayReplies, getMyBirthdays, getMyBirthdayWishes, replyBirthdayWish, sendBirthdayWish } from "../controllers/hr/birthdayController";
import { announce, getMyNotifications, readAllMyNotifications, readMyNotification, streamMyNotifications, registerDeviceToken } from "../controllers/hr/notificationController";
import { getMyWeather, getPublicWeather } from "../controllers/hr/weatherController";
import { translateMine } from "../controllers/hr/translateController";
import {
  addActivity, changeQuoteStatus, createQuote, deleteActivity, deleteQuote, getQuote, getQuotes,
  updateActivity, updateFollowers, updateQuote,
} from "../controllers/crm/crmController";
import { getCrmSummary } from "../controllers/crm/crmReport";
import { addMyQuoteActivity, changeMyQuoteStatus, getMyQuote, getMyQuoteFileLink, getMyQuotes, openCrmFile } from "../controllers/crm/crmAppController";
import { addQuoteFiles, deleteCrmFile, downloadCrmFile } from "../controllers/crm/crmFileController";
import { crmFilesUpload } from "../controllers/crm/crmFiles";
import { getDocTypes, saveDocTypes } from "../controllers/crm/crmDocTypeController";
import { addStage, createProject, deleteProject, getProjects, updateProject } from "../controllers/crm/crmProjectController";
import { createTeam, deleteTeam, getCrmPeople, getTeams, updateTeam } from "../controllers/crm/crmTeamController";
import {
  approveAssetRequest, cancelMyAssetRequest, confirmMyAsset, createAssetIssue, createAssetItem, createAssetItems, createMyAssetRequest, deleteAssetIssue, deleteAssetItem,
  getAssetIssues, getAssetRequests, getAssetReturnInfo, getAssets, getAssetSetting, getMyAssets, rejectAssetRequest, returnAssetIssue, saveAssetSetting,
  undoAssetReturn, updateAssetIssue, updateAssetItem,
} from "../controllers/hr/assetController";
import { saveAssetCategories } from "../controllers/hr/assetCategories";
import {
  addChatMembers, clearMyChat, createGroupChat, deleteChatMessage, getChatFile, getChatFileLink, getChatMessages, getMyChat, getMyChats, leaveGroupChat,
  openChatFile, openDirectChat, readMyChat, removeChatMember, renameGroupChat, sendChatMessage, setChatAdmin, setChatSettings, typingInChat,
} from "../controllers/hr/chatController";
import { chatFileUpload } from "../controllers/hr/hrHelpers";

const router = Router();

// ================= public — ທຸກ route ທີ່ຢູ່ເທິງ router.use(verifyToken) ບໍ່ຕ້ອງ login
router.post("/user/login", login);
router.get("/public/weather", getPublicWeather);

// ================= ເຈົ້າຂອງລະບົບ (Ensure Line Office) — ບັນຊີແຍກ (tbl_platform_admin), token ຂອງຕົນເອງ; ບໍ່ຜ່ານ verifyToken ຂອງບໍລິສັດ
router.post("/platform/auth/login", platformLogin);
router.post("/platform/auth/office", platformLoginWithOffice);
router.get("/platform/me", requirePlatformAdmin, platformMe);
router.get("/platform/admins", requirePlatformAdmin, listAdmins);
router.post("/platform/admins", requirePlatformAdmin, createAdmin);
router.put("/platform/admins/:id", requirePlatformAdmin, updateAdmin);
router.get("/platform/company", requirePlatformAdmin, listCompanies);
router.post("/platform/company", requirePlatformAdmin, createCompany);
router.put("/platform/company/:id/status", requirePlatformAdmin, setCompanyStatus);
router.put("/platform/company/:id", requirePlatformAdmin, companyLogoUpload, updateCompanyInfo);
router.get("/platform/address", requirePlatformAdmin, getProvinces);
router.post("/platform/map-link", requirePlatformAdmin, resolveMapLink);
router.put("/platform/company/:id/plan", requirePlatformAdmin, setCompanyPlan);
router.post("/platform/company/:id/payment", requirePlatformAdmin, recordPayment);
router.get("/platform/payments", requirePlatformAdmin, listPayments);
router.delete("/platform/payment/:id", requirePlatformAdmin, cancelPayment);
router.get("/platform/package", requirePlatformAdmin, listPackages);
router.post("/platform/package", requirePlatformAdmin, createPackage);
router.put("/platform/package/:id", requirePlatformAdmin, updatePackage);
// app ພະນັກງານ — ເຂົ້າດ້ວຍເບີໂທ (20XXXXXXXX) + ລະຫັດຜ່ານ; token ໃຊ້ໄດ້ສະເພາະ route ຂໍ້ມູນຂອງຕົນເອງ (/…/me, /attendance/scan, /app/…)
router.post("/app/login", appLogin);
// ລືມລະຫັດຜ່ານ — OTP ທາງ SMS ແລ້ວອອກລະຫັດຜ່ານໃໝ່
router.post("/app/otp/request", requestAppOtp);
router.post("/app/otp/verify", verifyAppOtp);
// Mac ທີ່ build ແອັບ ອັບໂຫຼດ APK ເອງຫຼັງ build — ກະແຈ APP_RELEASE_KEY ແທນ login
router.post("/app-release/publish", requireReleaseKey, apkUpload, createAppRelease);
// app ພະນັກງານເປີດເອກະສານຂອງວຽກໃນ browser — ລິ້ງເຊັນຊົ່ວຄາວແທນ login (ອອກໂດຍ GET /task/me/file/:id)
router.get("/task/file/open/:token", openTaskFile);
// ໃບລາທີ່ແນບກັບຄຳຂໍລາພັກ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /leave/me/file/:id/link)
router.get("/leave/file/open/:token", openLeaveFile);
// ໄຟລ໌ຂອງໃບສະເໜີງົບ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /budget-request/me/file/:id/link)
router.get("/budget-request/file/open/:token", openBudgetFile);
// ໄຟລ໌ຂອງໃບສະເໜີລາຄາ (CRM) ທີ່ app ພະນັກງານເປີດ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /crm/me/quote/:id/file)
router.get("/crm/file/open/:token", openCrmFile);
// ໄຟລ໌ໃນແຊັດ — ລິ້ງເຊັນຊົ່ວຄາວ (ອອກໂດຍ GET /chat/me/file/:id/link)
router.get("/chat/file/open/:token", openChatFile);
router.get("/user/type", getTypeUser);

router.use(verifyToken);
// ແພັກເກດຂອງບໍລິສັດ (utils/plans): API ຂອງໂມດູນທີ່ບໍ່ໄດ້ຊື້ = 403, app ພະນັກງານບັນທຶກບໍ່ໄດ້ເມື່ອໝົດອາຍຸ = 402
// (ຜູ້ໃຊ້ເວັບ: ໝົດອາຍຸ = 402 ຢູ່ requirePermission)
router.use(moduleGate, appExpiredGuard);

// ແພັກເກດຂອງບໍລິສັດຕົນເອງ (ໂມດູນ, ວັນໝົດອາຍຸ, ຈຳນວນທີ່ໃຊ້) — ໜ້າເວັບໃຊ້ຊ່ອນເມນູ ແລະ ແຈ້ງເຕືອນ
router.get("/company/plan", getMyPlan);

// ເວັບ bansi ກວດ token ທຸກເທື່ອທີ່ເປີດເວັບ (ກ່ອນ /user/:id)
router.get("/user/session", checkSession);
router.put("/app/password", changeAppPassword);
// ຂໍ້ມູນບໍລິສັດສຳລັບ app (token ພະນັກງານເຂົ້າ /company ບໍ່ໄດ້ — ໃຊ້ຂໍ້ມູນດຽວກັນ, ບໍ່ມີລະຫັດ QR)
router.get("/app/company", getCompany);
// ລຸ້ນລ່າສຸດຂອງແອັບ Android ທີ່ HR ອັບໂຫຼດ — ແອັບທຽບເລກ build ແລ້ວຂຶ້ນແຖບອັບເດດ
router.get("/app/release", getLatestAppRelease);
// ຜູ້ຊ່ວຍ AI ໃນເມນູແຜນວຽກ (Claude) — ວາງແຜນ, ສະຫຼຸບ, ຖາມ-ຕອບ ກ່ຽວກັບແຜນວຽກຂອງຕົນເອງ
router.post("/app/ai/chat", webAiUpload, aiChat);
router.post("/app/ai/hello", aiHello);
router.post("/app/ai/speak", aiSpeak);
router.post("/app/ai/transcribe", voiceQuestionUpload, aiTranscribe);
// ສຽງເວົ້າ "ເຂົ້າວຽກຊ້າ / ອອກກ່ອນເວລາ … ນາທີ" (Gemini TTS, ສຽງຕາມເພດ, ເກັບ cache)
router.get("/app/voice/attendance", getAttendanceVoice);

// ================= ເມນູໜ້າ desktop ບັນຊີ (types 2) + ສະຖານະລັອກ — main = ສະເພາະເມນູທີ່ຜູ້ໃຊ້ໄດ້ສິດ (tbl_users.menu_access),
// all = ທຸກເມນູ (ຟອມຜູ້ໃຊ້ຕິກສິດ)
router.get("/menu/main", getMainMenus);
router.get("/menu/all", getAllMainMenus);

// ================= ຜູ້ຊ່ວຍ AI ຂອງໜ້າເວັບ (Claude) — ວິທີໃຊ້ລະບົບ + ຖາມ / ສະຫຼຸບຂໍ້ມູນຂອງບໍລິສັດຕົນເອງ (ອ່ານຢ່າງດຽວ,
// ຜ່ານ API ດ້ວຍ token ຂອງຄົນຖາມ ແລະ ສະເພາະເມນູທີ່ມີສິດ); token app ພະນັກງານເຂົ້າບໍ່ໄດ້ (ບໍ່ແມ່ນ /me)
router.get("/ai/status", getWebAiStatus);
router.post("/ai/chat", webAiUpload, webAiChat);
router.post("/ai/speak", webAiSpeak);
router.post("/ai/transcribe", voiceQuestionUpload, webAiTranscribe);

// ================= ປະຫວັດການແກ້ໄຂ / ຍົກເລີກ / ລຶບ (ເລື່ອງສຳຄັນ) — ສະເພາະຜູ້ມີສິດເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ
router.get("/audit/fetch", requireMenu(USER_ADMIN_MENU_PATH, "ທ່ານບໍ່ມີສິດເບິ່ງປະຫວັດການແກ້ໄຂ"), getAuditLogs);

// ================= ສະກຸນເງິນ
router.get("/currency", getcurrency);
router.put("/currency/:id", requirePermission("updates"), updateCurrency);

// ========= ບັນຊີຜູ້ໃຊ້ — ສິດກວດຈາກ tbl_users (requirePermission); ປ່ຽນລະຫັດ: ຕົນເອງ (ໃສ່ລະຫັດເກົ່າ) ຫຼື ມີສິດແກ້ໄຂ
// ຈັດການບັນຊີຜູ້ໃຊ້ = ຜູ້ດູແລລະບົບ / ຫົວໜ້າສາຂາ ທີ່ມີເມນູ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ (ບໍ່ດັ່ງນັ້ນ ຜູ້ມີສິດແກ້ໄຂທຸກຄົນ ເພີ່ມສິດໃຫ້ຕົນເອງຜ່ານ API ໄດ້)
router.post("/user/create", requireUserAdmin, requirePermission("creates"), createUser);
router.post("/user/fetch", requireUserAdmin, getUsers);
router.get("/user/:id", requireUserAdmin, getUserById);
router.put("/user/password/:id", AUDIT.userPassword, updatePassword);
router.put("/user/:id", requireUserAdmin, requirePermission("updates"), AUDIT.userUpdate, updateUser);
router.delete("/user/:id", requireUserAdmin, requirePermission("deletes"), AUDIT.userDelete, deleteUser);

// ========= ທະນາຄານ — ໂລໂກ້ field "logo" ຫຼື "logos"
router.post("/bank/create", requirePermission("creates"), createUpload('logo').fields([{ name: "logo", maxCount: 1 }, { name: "logos", maxCount: 1 }]), createBank);
router.put("/bank/:id", requirePermission("updates"), createUpload('logo').fields([{ name: "logo", maxCount: 1 }, { name: "logos", maxCount: 1 }]), updateBank);
router.delete("/bank/:id", requirePermission("deletes"), deleteBank);
router.get("/bank/fetch", fetchBank);
router.get("/bank", getBankOption);

// ========= ໝວດບັນຊີ (bansi type account) routes
router.get("/type-account/fetch", getTypeAcount);
router.get("/type-account/option", getTypeAcountOption);
router.post("/type-account/create", requirePermission("creates"), createTypeAcount);
router.put("/type-account/:id", requirePermission("updates"), updateTypeAcount);
// ========= ປະເພດບັນຊີເງິນຄັງ (1021, 1022 … ບໍ່ຜູກສະກຸນເງິນ) — ສະກຸນເງິນຢູ່ /type-treasury ພາຍໃຕ້ມັນ
router.get("/treasury-category/fetch", getTreasuryCategories);
router.post("/treasury-category/create", requirePermission("creates"), createTreasuryCategory);
router.put("/treasury-category/:id", requirePermission("updates"), updateTreasuryCategory);
router.delete("/treasury-category/:id", requirePermission("deletes"), deleteTreasuryCategory);
// ========= ປະເພດບັນຊີ (bansi type treasury) routes — fetch ເປັນ POST ເພາະຮັບ filter { typeId, currencyId } ທາງ body
router.post("/type-treasury/fetch", getTypeTreasury);
router.post("/type-treasury/create", requirePermission("creates"), createTypeTreasury);
router.put("/type-treasury/:id", requirePermission("updates"), updateTypeTreasury);
router.delete("/type-treasury/:id", requirePermission("deletes"), deleteTypeTreasury);
router.get("/type-treasury/option", getTypeTreasurOption);
router.post("/type-treasury/option", getTypeTreasurOption);
router.get("/type-treasury/bytype/:id", getTreasurbytype);
// ========= ບັນຊີຄັງ (bansi treasury account) routes
router.post("/treasury-account/fetch", getTreasuryAcount);
router.get("/treasury-account/option", getAcountOption);
router.post("/treasury-account/option", getTreasuryAcountOption);
router.post("/treasury-account/option/except", getAcountOptionExcept);
router.post("/treasury-account/create", requirePermission("creates"), createTreasuryAcount);
router.get("/treasury-account/typeone/:id", getTreasurtypeone);
// ລາກຍ້າຍບັດ — ກ່ອນ /:id ບໍ່ດັ່ງນັ້ນ "sort" ຈະຖືກຈັບເປັນ :id
router.put("/treasury-account/sort", requirePermission("updates"), sortTreasuryAccounts);
router.put("/treasury-account/:id", requirePermission("updates"), updateTreasuryAcount);
// ========= ໂອນເງິນລະຫວ່າງບັນຊີ (bansi transfer money) routes
router.post("/transfer-money/fetch", getTransferMoney);
router.post("/transfer-money/create", requirePermission("creates"), createTransferMoney);
// ປະຫວັດເງິນເຂົ້າ-ອອກ ຂອງບັນຊີດຽວ (ໜ້າປຶ້ມບັນຊີໃຫຍ່)
router.post("/transfer-money/statement", getAccountStatement);
// ========= ປະເພດລາຍຮັບ-ລາຍຈ່າຍ (bansi finance categories) routes — :id ຂອງ fetch/option ແມ່ນ typestatus (1 ລາຍຮັບ, 2 ລາຍຈ່າຍ), ບໍ່ແມ່ນ base64
router.get("/finance-category/fetch/:id", getTypeInexp);
router.get("/finance-category/option/:id", getTypeInexpOption);
router.post("/finance-category/create", requirePermission("creates"), createTypeInexp);
router.put("/finance-category/:id", requirePermission("updates"), updateTypeInexp);
// ຟອມລາຍຮັບ/ລາຍຈ່າຍ ເພີ່ມລາຍການຍ່ອຍໃໝ່ໄດ້ເລີຍ (ບໍ່ຕ້ອງໄປໜ້າຕັ້ງຄ່າ)
router.post("/finance-category/sub/:id", requirePermission("creates", "updates"), addSubCategory);
// ========= ຕັ້ງຄ່າບັນຊີ (bansi settings)
// ປີການເງິນ
router.get("/fiscal-year/fetch", getFiscalYears);
router.get("/fiscal-year/option", getFiscalYearOption);
router.post("/fiscal-year/create", requirePermission("creates"), createFiscalYear);
router.put("/fiscal-year/current/:id", requirePermission("updates"), setCurrentFiscalYear);
router.put("/fiscal-year/close/:id", requirePermission("updates"), AUDIT.fiscalClose, closeFiscalYear);
router.put("/fiscal-year/reopen/:id", requirePermission("updates"), AUDIT.fiscalReopen, reopenFiscalYear);
router.put("/fiscal-year/:id", requirePermission("updates"), AUDIT.fiscalUpdate, updateFiscalYear);
router.delete("/fiscal-year/:id", requirePermission("deletes"), AUDIT.fiscalDelete, deleteFiscalYear);
// ອັດຕາແລກປ່ຽນ (ປະຫວັດ) ຂອງບໍລິສັດເອງ
router.post("/exchange-rate/fetch", getExchangeRates);
router.post("/exchange-rate/create", requirePermission("creates"), createExchangeRate);
router.delete("/exchange-rate/:id", requirePermission("deletes"), deleteExchangeRate);
// ຍອດຍົກມາ — body { fiscal_id } / { fiscal_id, items[] }
router.post("/opening-balance/fetch", getOpeningBalances);
router.post("/opening-balance/save", requirePermission("creates", "updates"), saveOpeningBalances);
// ວິທີຊຳລະເງິນ
router.get("/payment-method/fetch", getPaymentMethods);
router.get("/payment-method/option", getPaymentMethodOption);
router.post("/payment-method/create", requirePermission("creates"), createPaymentMethod);
router.put("/payment-method/:id", requirePermission("updates"), updatePaymentMethod);
// ປະເພດປຶ້ມບັນຊີ
router.get("/journal-type/fetch", getJournalTypes);
router.get("/journal-type/option", getJournalTypeOption);
router.post("/journal-type/create", requirePermission("creates"), createJournalType);
router.put("/journal-type/:id", requirePermission("updates"), updateJournalType);
// ເລກທີເອກະສານ — /next/:code ອອກເລກໃໝ່ (code ເປັນ doc_code ທຳມະດາ ບໍ່ແມ່ນ base64)
router.get("/doc-numbering/fetch", getDocNumberings);
router.get("/doc-numbering/option", getDocNumberingOption);
router.post("/doc-numbering/create", requirePermission("creates"), createDocNumbering);
router.post("/doc-numbering/next/:code", requirePermission("creates"), nextDocNumber);
router.put("/doc-numbering/:id", requirePermission("updates"), updateDocNumbering);
// ອາກອນ
router.get("/tax/fetch", getTaxes);
router.get("/tax/option", getTaxOption);
router.post("/tax/create", requirePermission("creates"), createTax);
router.put("/tax/:id", requirePermission("updates"), AUDIT.taxUpdate, updateTax);
// ລາຍງານອາກອນ (ຈາກສະໝຸດບັນຊີ)
router.post("/tax/vat-report", getVatReport);
router.post("/tax/profit-tax", getProfitTax);
router.post("/tax/profit-tax/post", requirePermission("creates", "updates"), postProfitTax);
// ອາກອນຫັກ ນ ທີ່ຈ່າຍ
router.post("/wht/fetch", getWithholdings);
router.post("/wht/create", requirePermission("creates"), createWithholding);
router.put("/wht/cancel/:id", requirePermission("deletes"), cancelWithholding);
// ນຳສົ່ງອາກອນໃຫ້ລັດ (ບັນຊີແບບຄົບຕາມມາດຕະຖານ)
router.post("/tax-payment/outstanding", getTaxOutstanding);
router.post("/tax-payment/fetch", getTaxPayments);
router.post("/tax-payment/create", requirePermission("creates"), createTaxPayment);
router.put("/tax-payment/cancel/:id", requirePermission("deletes"), cancelTaxPayment);
// ປັບມູນຄ່າເງິນຕາຕ່າງປະເທດທ້າຍເດືອນ
router.post("/fx-reval/preview", previewFxReval);
router.post("/fx-reval/post", requirePermission("creates"), postFxReval);
router.delete("/fx-reval/:month", requirePermission("deletes"), undoFxReval);
// ຕັ້ງຄ່າບັນຊີຂອງບໍລິສັດ — ຮູບແບບຕົວເລກ, ເລກອາກອນ, ຜູ້ເຊັນງົບ, ຟັງຊັນທີ່ໃຊ້, ນະໂຍບາຍບັນຊີ
router.get("/account-setting", getAccountSetting);
router.put("/account-setting", requirePermission("updates"), AUDIT.settingUpdate, updateAccountSetting);
// ປິດງວດປະຈຳເດືອນ (lock_date) + ລາຍການກວດ, ກະທົບຍອດທະນາຄານ
router.get("/period-close/status", getPeriodCloseStatus);
router.put("/period-close/close", requirePermission("updates"), AUDIT.periodClose, closePeriod);
router.put("/period-close/reopen", requirePermission("updates"), AUDIT.periodReopen, reopenPeriod);
router.get("/bank-rec/accounts", getBankRecAccounts);
router.post("/bank-rec/history", getBankRecHistory);
router.post("/bank-rec/open", openBankRec);
router.post("/bank-rec/save", requirePermission("creates", "updates"), saveBankRec);
router.delete("/bank-rec/:id", requirePermission("deletes"), deleteBankRec);
// ຊັບສົມບັດຄົງທີ່ — ທະບຽນ, ຄ່າຫຼຸ້ຍຫ້ຽນລາຍເດືອນ, ຈຳໜ່າຍ, ຕາຕະລາງ
// ================= CRM — ໃບສະເໜີລາຄາ ແລະ ການຕິດຕາມ (ຜູ້ມີເມນູ CRM ເຫັນທຸກໃບ; ຄົນອື່ນເຫັນສະເພາະໃບຂອງຕົນ / ທີ່ຕິດຕາມ)
router.get("/crm/summary", getCrmSummary);
// app ພະນັກງານ: ໃບທີ່ຮັບຜິດຊອບ / ຕິດຕາມ — ເບິ່ງ, ບັນທຶກການຕິດຕາມ / ຄອມເມັນ, ປິດ (ບໍ່ສ້າງ / ແກ້ໄຂ)
router.get("/crm/me/quotes", getMyQuotes);
router.get("/crm/me/quote/:id", getMyQuote);
router.post("/crm/me/quote/:id/activity", addMyQuoteActivity);
router.put("/crm/me/quote/:id/status", changeMyQuoteStatus);
router.get("/crm/me/quote/:id/file", getMyQuoteFileLink);
router.get("/crm/quote/fetch", getQuotes);
router.post("/crm/quote/create", requirePermission("creates"), crmFilesUpload, createQuote);
router.put("/crm/quote/:id/status", requirePermission("updates"), changeQuoteStatus);
router.put("/crm/quote/:id/followers", requirePermission("updates"), updateFollowers);
router.post("/crm/quote/:id/activity", requirePermission("creates", "updates"), addActivity);
// ແກ້ການຕິດຕາມ = ສະເພາະຂອງຕົນເອງ (ກວດໃນ updateActivity)
router.put("/crm/activity/:id", requirePermission("creates", "updates"), updateActivity);
// ລຶບການຕິດຕາມຂອງຕົນເອງ = ສິດບັນທຶກ; ຂອງຄົນອື່ນ = ສິດລຶບ (ກວດໃນ deleteActivity)
router.delete("/crm/activity/:id", requirePermission("creates", "updates", "deletes"), deleteActivity);
// ໄຟລ໌ທີ່ສົ່ງໃຫ້ລູກຄ້າ (ລຶບ: ຂອງຕົນເອງ ຫຼື ມີສິດລຶບ — ກວດໃນ crmFileController)
router.post("/crm/quote/:id/files", requirePermission("creates", "updates"), crmFilesUpload, addQuoteFiles);
router.get("/crm/file/:id", downloadCrmFile);
router.delete("/crm/file/:id", requirePermission("creates", "updates", "deletes"), deleteCrmFile);
router.get("/crm/quote/:id", getQuote);
router.put("/crm/quote/:id", requirePermission("updates"), updateQuote);
router.delete("/crm/quote/:id", requirePermission("deletes"), deleteQuote);
// ໂປຣເຈັກ + ຂັ້ນຕອນຂອງແຕ່ລະໂປຣເຈັກ, ປະເພດເອກະສານ — ຜູ້ມີເມນູ CRM ຕັ້ງເອງໄດ້ (ກວດໃນ controller)
router.get("/crm/project/fetch", getProjects);
router.post("/crm/project/create", requirePermission("creates"), createProject);
router.post("/crm/project/:id/stage", requirePermission("creates", "updates"), addStage);
router.put("/crm/project/:id", requirePermission("updates"), updateProject);
router.delete("/crm/project/:id", requirePermission("deletes"), deleteProject);
router.get("/crm/doc-type/fetch", getDocTypes);
router.put("/crm/doc-type/save", requirePermission("creates", "updates"), saveDocTypes);
// ທີມຂາຍ — ຜູ້ມີເມນູ CRM ສ້າງຈາກລູກທີມຂອງຕົນ; ແກ້ / ປິດ / ລຶບ = ຫົວໜ້າທີມ (ກວດໃນ crmTeamController)
router.get("/crm/people", getCrmPeople);
router.get("/crm/team/fetch", getTeams);
router.post("/crm/team/create", requirePermission("creates"), createTeam);
router.put("/crm/team/:id", requirePermission("updates"), updateTeam);
router.delete("/crm/team/:id", requirePermission("deletes"), deleteTeam);
// ================= ລະບົບສິນເຊື່ອ (sql/credit_system.sql) — ຜະລິດຕະພັນ, ລູກຄ້າ, ຫຼັກຊັບ, ຄຳຮ້ອງ → ອະນຸມັດ → ປ່ອຍກູ້, ສັນຍາ
router.get("/credit/product", getProducts);
router.post("/credit/product", requirePermission("creates"), createProduct);
router.put("/credit/product/:id", requirePermission("updates"), AUDIT.creditProductUpdate, updateProduct);
router.put("/credit/class-rule", requirePermission("updates"), saveClassRules);
router.get("/credit/customer", getCustomers);
router.get("/credit/customer/:id", getCustomer);
router.post("/credit/customer", requirePermission("creates"), createCustomer);
router.put("/credit/customer/:id", requirePermission("updates"), AUDIT.creditCustomerUpdate, updateCustomer);
router.delete("/credit/customer/:id", requirePermission("deletes"), AUDIT.creditCustomerDelete, deleteCustomer);
router.post("/credit/collateral", requirePermission("creates"), createCollateral);
router.put("/credit/collateral/:id", requirePermission("updates"), updateCollateral);
router.delete("/credit/collateral/:id", requirePermission("deletes"), deleteCollateral);
router.post("/credit/preview", previewApplication);
router.get("/credit/application", getApplications);
router.get("/credit/application/:id", getApplication);
router.post("/credit/application", requirePermission("creates"), createApplication);
router.put("/credit/application/:id", requirePermission("updates"), updateApplication);
router.post("/credit/application/:id/decide", requirePermission("updates"), AUDIT.creditAppDecide, decideApplication);
router.post("/credit/application/:id/cancel", requirePermission("updates"), AUDIT.creditAppCancel, cancelApplication);
// ສົ່ງໃຫ້ຜູ້ພິຈາລະນາ: ທາງເລືອກ (ອັດຕະໂນມັດ / ຄົນທີ່ຕຳແໜ່ງສູງກວ່າ) ແລະ ປ່ຽນ / ສົ່ງຕໍ່
router.get("/credit/route-options", getRouteOptions);
router.post("/credit/application/:id/route", requirePermission("updates"), AUDIT.creditAppRoute, routeApplication);
router.post("/credit/application/:id/disburse", requirePermission("creates"), AUDIT.creditDisburse, disburseApplication);
router.delete("/credit/application/:id", requirePermission("deletes"), AUDIT.creditAppDelete, deleteApplication);
router.get("/credit/contract", getContracts);
router.get("/credit/contract/:id", getContract);
router.post("/credit/contract/:id/undo-disburse", requirePermission("deletes"), AUDIT.creditUndoDisburse, undoDisbursement);
router.put("/credit/contract/:id/repayment", requirePermission("updates"), AUDIT.creditRepayment, updateRepayment);
// ຮັບຊຳລະ (ຄ່າປັບ → ດອກເບ້ຍ → ຕົ້ນທຶນ), ຍົກເວັ້ນຄ່າປັບ, ຕິດຕາມໜີ້, ພາບລວມ
router.post("/credit/contract/:id/quote", quoteContract);
router.post("/credit/contract/:id/collect", requirePermission("creates"), AUDIT.creditCollect, collectContract);
router.post("/credit/contract/:id/waive", requirePermission("updates"), AUDIT.creditWaive, waivePenalty);
router.post("/credit/contract/:id/waive/decide", requirePermission("updates"), AUDIT.creditWaiveDecide, decideWaiver);
router.delete("/credit/penalty/:id", requirePermission("deletes"), AUDIT.creditUndoWaiver, undoWaiver);
router.get("/credit/collections", getCollections);
router.post("/credit/collection", requirePermission("creates"), createCollection);
router.delete("/credit/collection/:id", requirePermission("deletes"), deleteCollection);
router.get("/credit/dashboard", getDashboard);
router.get("/credit/calendar", getDueCalendar);
// ໄລຍະ 3: ຈັດຊັ້ນໜີ້ + ເງິນແຮ, ຕັດໜີ້ສູນ / ເກັບຄືນ, ປັບໂຄງສ້າງ, ເອກະສານ, ແຈ້ງເຕືອນ, ລາຍງານ
router.get("/credit/classification", getClassification);
router.post("/credit/classification", requirePermission("creates"), AUDIT.creditClassify, postClassification);
router.delete("/credit/classification/:period", requirePermission("deletes"), AUDIT.creditUnclassify, undoClassification);
router.post("/credit/contract/:id/writeoff", requirePermission("deletes"), AUDIT.creditWriteOff, writeOffContract);
router.delete("/credit/writeoff/:id", requirePermission("deletes"), AUDIT.creditUndoWriteOff, undoWriteOff);
router.post("/credit/contract/:id/recover", requirePermission("creates"), AUDIT.creditRecover, recoverContract);
router.post("/credit/contract/:id/restructure", requirePermission("updates"), AUDIT.creditRestructure, restructureContract);
router.delete("/credit/restructure/:id", requirePermission("deletes"), AUDIT.creditUndoRestructure, undoRestructure);
router.get("/credit/document", getDocuments);
router.post("/credit/document", requirePermission("creates", "updates"), creditDocUpload, uploadDocuments);
router.get("/credit/document/download/:id", downloadDocument);
router.delete("/credit/document/:id", requirePermission("deletes"), deleteDocument);
router.post("/credit/notice", requirePermission("creates"), createNotice);
router.get("/credit/report/:type", getCreditReport);

// ================= ເງິນກູ້ຢືມ / ເງິນໃຫ້ກູ້ — ຕາຕະລາງຜ່ອນ, ການຈ່າຍ/ຮັບຄືນ, ດອກເບ້ຍຄ້າງທ້າຍເດືອນ (bansi/loanController)
router.get("/loan/fetch", getLoans);
router.get("/loan/accrual-runs", getAccrualRuns);
router.post("/loan/preview", previewLoan);
router.post("/loan/accrual-preview", previewAccrual);
router.post("/loan/accrue", requirePermission("creates"), runAccrual);
router.delete("/loan/accrue/:month", requirePermission("deletes"), undoAccrual);
router.post("/loan/create", requirePermission("creates"), createLoan);
router.post("/loan/pay/:id", requirePermission("creates"), payLoan);
router.put("/loan/payment/cancel/:id", requirePermission("deletes"), AUDIT.loanPaymentCancel, cancelLoanPayment);
router.get("/loan/:id", getLoan);
router.put("/loan/:id", requirePermission("updates"), AUDIT.loanUpdate, updateLoan);
router.delete("/loan/:id", requirePermission("deletes"), AUDIT.loanDelete, deleteLoan);

router.get("/fixed-asset/fetch", getFixedAssets);
router.get("/fixed-asset/runs", getDepreciationRuns);
router.post("/fixed-asset/schedule", getAssetSchedule);
router.post("/fixed-asset/depreciation-preview", previewDepreciation);
router.post("/fixed-asset/depreciate", requirePermission("creates"), runDepreciation);
router.delete("/fixed-asset/depreciate/:month", requirePermission("deletes"), undoDepreciation);
router.post("/fixed-asset/create", requirePermission("creates"), createFixedAsset);
router.post("/fixed-asset/dispose/:id", requirePermission("updates"), disposeFixedAsset);
router.put("/fixed-asset/restore/:id", requirePermission("updates"), restoreFixedAsset);
router.put("/fixed-asset/:id", requirePermission("updates"), updateFixedAsset);
router.delete("/fixed-asset/:id", requirePermission("deletes"), deleteFixedAsset);
// ລະຫັດຜ່ານເຂົ້າເມນູ desktop ບັນຊີ (tbl_main_menu.password) — ລາຍການເມນູ + ສະຖານະລັອກ ຢູ່ GET /menu/main
router.post("/menu-lock/verify", verifyMenuLock);
router.post("/menu-lock/save", requirePermission("updates"), AUDIT.menuLock, saveMenuLock);
router.post("/menu-lock/remove", requirePermission("updates"), AUDIT.menuUnlock, removeMenuLock);
// ລາຍຮັບ (ບັນທຶກບັນຊີປະຈຳວັນ) — ບັນທຶກແລ້ວເງິນເຂົ້າບັນຊີເງິນຄັງທັນທີ, ຍົກເລີກ = ຫັກຄືນ; ໄຟລ໌ field "file_doct"
router.post("/income/fetch", getIncomes);
router.post("/income/create", requirePermission("creates"), createUploadFile("income").single("file_doct"), createIncome);
router.put("/income/cancel/:id", requirePermission("deletes"), AUDIT.incomeCancel, cancelIncome);
router.get("/income/download/:id", downloadIncomeFile);
// ປະຫວັດການເຄື່ອນໄຫວຂອງບັນຊີເງິນຄັງ (tbl_account_movement) — ທຸກການປ່ຽນຍອດ: ຍອດກ່ອນ / ເຂົ້າ-ອອກ / ຍອດຫຼັງ
router.post("/account-movement/fetch", getAccountMovements);
router.put("/income/:id", requirePermission("updates"), createUploadFile("income").single("file_doct"), AUDIT.incomeUpdate, updateIncome);
// ລາຍຈ່າຍ (ຫົວ + ລາຍການຍ່ອຍ) — /expense/:id ຢູ່ທ້າຍສຸດ ບໍ່ໃຫ້ທັບ /expense/cancel, /expense/download
router.post("/expense/fetch", getExpenses);
router.post("/expense/create", requirePermission("creates"), createUploadFile("expense").single("file_doct"), createExpense);
// ລາຍຈ່າຍປະຈຳເດືອນ (ແມ່ແບບຈາກລາຍຈ່າຍທີ່ບັນທຶກແລ້ວ) — ບັນທຶກແທ້ຜ່ານ /expense/create (recurring_id)
router.get("/expense-recurring", getRecurringExpenses);
router.post("/expense-recurring/from-expense/:id", requirePermission("creates"), createRecurringFromExpense);
router.put("/expense-recurring/:id", requirePermission("updates"), updateRecurringExpense);
router.delete("/expense-recurring/:id", requirePermission("deletes"), AUDIT.recurringDelete, deleteRecurringExpense);
router.put("/expense/cancel/:id", requirePermission("deletes"), AUDIT.expenseCancel, cancelExpense);
router.get("/expense/download/:id", downloadExpenseFile);
router.put("/expense/:id", requirePermission("updates"), createUploadFile("expense").single("file_doct"), AUDIT.expenseUpdate, updateExpense);
// ========= ບັນຊີຄູ່ (GL) — ຕາຕະລາງ ແລະ ຜັງບັນຊີເລີ່ມຕົ້ນ ສ້າງເອງຕອນເປີດ server (runAutoSync + seedGlDefaults)
// ຜັງບັນຊີ
router.get("/chart-account/fetch", getChartAccounts);
router.get("/chart-account/option", getChartAccountOption);
router.get("/chart-account/standard", getStandardChartPlan);
router.post("/chart-account/standard", requirePermission("creates"), importStandardChart);
router.post("/chart-account/create", requirePermission("creates"), createChartAccount);
router.put("/chart-account/:id", requirePermission("updates"), AUDIT.accountUpdate, updateChartAccount);
router.delete("/chart-account/:id", requirePermission("deletes"), AUDIT.accountDelete, deleteChartAccount);
// ຜູກບັນຊີ (ປະເພດລາຍຮັບ-ລາຍຈ່າຍ, ບັນຊີເງິນຄັງ, ບົດບາດຂອງລະບົບ)
router.get("/gl-mapping/fetch", getGlMappings);
router.post("/gl-mapping/save", requirePermission("updates"), saveGlMappings);
// ສະຖານະ + ລົງບັນຊີຍ້ອນຫຼັງໃຫ້ເອກະສານເກົ່າ
router.get("/gl/status", getGlStatus);
router.post("/gl/rebuild", requirePermission("updates"), rebuildGl);
// ສະໝຸດບັນຊີ: ລາຍການ, ບັນທຶກທົ່ວໄປ, ກັບລາຍການ
router.post("/journal-entry/fetch", getJournalEntries);
router.post("/journal-entry/create", requirePermission("creates"), createJournalEntry);
router.put("/journal-entry/reverse/:id", requirePermission("deletes"), AUDIT.journalReverse, reverseJournalEntry);
// ຍອດຕາມບັນຊີ (ງົບທົດລອງ, ໃບສະຫຼຸບຊັບສົມບັດ) ແລະ ປຶ້ມບັນຊີໃຫຍ່ຂອງບັນຊີດຽວ
router.post("/gl/balances", getGlBalances);
router.post("/gl/ledger", getGlLedger);
// ========= ລູກໜີ້ (kind 1) / ເຈົ້າໜີ້ (kind 2)
router.get("/partner/fetch", getPartners);
router.post("/partner/create", requirePermission("creates"), partnerLogoUpload, createPartner);
router.put("/partner/:id", requirePermission("updates"), partnerLogoUpload, updatePartner);
// ຜູ້ຕິດຕໍ່ທີລະຄົນ — ໃບສະເໜີລາຄາ (ຟອມຄູ່ຄ້າສົ່ງທັງລາຍຊື່)
router.post("/partner/:id/contact", requirePermission("creates"), createPartnerContact);
router.put("/partner/contact/:id", requirePermission("updates"), updatePartnerContact);
router.delete("/partner/contact/:id", requirePermission("updates"), removePartnerContact);
// ໃບແຈ້ງໜີ້ / ໃບບິນ — ແກ້ໄຂ/ຍົກເລີກໄດ້ສະເພາະໃບທີ່ຍັງບໍ່ໄດ້ຕັດໜີ້ (ສິດ ເພີ່ມ / ແກ້ໄຂ / ລຶບ ຂອງຜູ້ໃຊ້)
router.post("/partner-doc/fetch", getPartnerDocs);
router.post("/partner-doc/create", requirePermission("creates"), createPartnerDoc);
router.put("/partner-doc/update/:id", requirePermission("updates"), AUDIT.docUpdate, updatePartnerDoc);
router.put("/partner-doc/cancel/:id", requirePermission("deletes"), AUDIT.docCancel, cancelPartnerDoc);
// ຮັບ / ຈ່າຍຊຳລະ (ຕັດໜີ້ຫຼາຍໃບໄດ້) — ເງິນເຂົ້າ/ອອກ ບັນຊີເງິນຄັງ
router.post("/partner-payment/fetch", getPartnerPayments);
router.post("/partner-payment/create", requirePermission("creates"), createPartnerPayment);
router.put("/partner-payment/cancel/:id", requirePermission("deletes"), AUDIT.paymentCancel, cancelPartnerPayment);
// ========= ງົບປະມານລາຍຈ່າຍ (ຕາມໝວດລາຍຈ່າຍ ຕໍ່ປີການເງິນ) — ຍອດໃຊ້ຈິງຄິດຈາກລາຍຈ່າຍ; /check ໃຫ້ຟອມລາຍຈ່າຍເຕືອນເກີນງົບ
router.post("/budget/fetch", getBudgets);
router.post("/budget/expenses", getBudgetExpenses);
router.post("/budget/check", checkBudget);
router.post("/budget/create", requirePermission("creates"), createBudget);
router.put("/budget/:id", requirePermission("updates"), updateBudget);
router.delete("/budget/:id", requirePermission("deletes"), deleteBudget);
// ========= ຂໍ້ມູນພື້ນຖານ (HR): ແຂວງ/ເມືອງ, ພະແນກ + ຕຳແໜ່ງ, ພະນັກງານ + ເອກະສານ — ການແກ້ໄຂກວດສິດຂອງຜູ້ໃຊ້
router.get("/address/province", getProvinces);
router.get("/department/fetch", getDepartments);
router.get("/department/option", getDepartmentOption);
router.post("/department/create", requirePermission("creates"), createDepartment);
router.put("/department/:id", requirePermission("updates"), updateDepartment);
router.delete("/department/:id", requirePermission("deletes"), deleteDepartment);
router.get("/position/fetch", getPositions);
router.get("/position/option", getPositionOption);
router.post("/position/create", requirePermission("creates"), createPosition);
router.put("/position/:id", requirePermission("updates"), updatePosition);
router.delete("/position/:id", requirePermission("deletes"), deletePosition);
// ສາຂາ (ບໍລິສັດທີ່ເປີດ use_branches) — ຈຸດສະແກນ / QR / ເວລາຂອງແຕ່ລະສາຂາ; ລະຫັດລັບ QR ອ່ານສະເພາະ HR
router.get("/branch/fetch", getBranches);
router.get("/branch/option", getBranchOptions);
router.post("/branch/create", requirePermission("creates"), createBranch);
router.get("/branch/scan-qr/:id", requirePermission("updates"), getBranchScanQr);
router.put("/branch/scan-qr/:id", requirePermission("updates"), saveBranchScanQr);
router.put("/branch/:id", requirePermission("updates"), AUDIT.branchUpdate, updateBranch);
router.delete("/branch/:id", requirePermission("deletes"), AUDIT.branchDelete, deleteBranch);
router.get("/org/chart", getOrgChart);
router.get("/org/me", getMyOrg);
router.put("/org/boss/:id", requirePermission("updates"), setBoss);
router.post("/org/auto-boss", requirePermission("updates"), autoAssignBosses);
// ຂໍ້ມູນພະນັກງານເພີ່ມເຕີມ: ລາຍການຕັ້ງຄ່າ, ທັກສະ, ປະຫວັດຫຍໍ້
router.get("/hr-option/fetch", getHrOptions);
router.get("/hr-option/option", getHrOptionList);
router.post("/hr-option/create", requirePermission("creates"), createHrOption);
router.put("/hr-option/:id", requirePermission("updates"), updateHrOption);
router.delete("/hr-option/:id", requirePermission("deletes"), deleteHrOption);
router.get("/skill/fetch", getSkills);
router.post("/skill-type/create", requirePermission("creates"), saveSkillType);
router.put("/skill-type/:id", requirePermission("updates"), saveSkillType);
router.delete("/skill-type/:id", requirePermission("deletes"), deleteSkillType);
router.post("/skill/create", requirePermission("creates"), saveSkill);
router.put("/skill/:id", requirePermission("updates"), saveSkill);
router.delete("/skill/:id", requirePermission("deletes"), deleteSkill);
router.put("/employee/skills/:id", requirePermission("updates"), hideEmployeeSalary, setEmployeeSkills);
router.post("/employee/resume/:id", requirePermission("updates"), documentUpload, hideEmployeeSalary, createResume);
router.put("/employee/resume-line/:id", requirePermission("updates"), documentUpload, hideEmployeeSalary, updateResume);
router.delete("/employee/resume-line/:id", requirePermission("updates"), hideEmployeeSalary, deleteResume);
router.get("/employee/resume-line/file/:id", downloadResumeFile);
router.get("/employee/fetch", hideEmployeeSalary, getEmployees);
router.get("/employee/expiring", getExpiring);
router.get("/employee/option", hideEmployeeSalary, getEmployeeOption);
// ຮູບແບບການເຂົ້າວຽກລາຍຄົນ (ບໍ່ຕ້ອງສະແກນ / ສະແກນແຕ່ບໍ່ຫັກ) — HR ຕັ້ງ, ເກັບປະຫວັດຄືແກ້ພະນັກງານ
router.get("/employee/attendance-mode", getAttendanceModes);
router.put("/employee/attendance-mode/:id", requirePermission("updates"), AUDIT.employeeUpdate, setAttendanceMode);
// ຂໍ້ມູນຂອງຕົນເອງ (app ມືຖືຂອງພະນັກງານ — ບັນຊີຕ້ອງຜູກກັບພະນັກງານ)
router.get("/employee/me", getMyEmployee);
router.put("/employee/me/profile", profileUpload, updateMyProfilePhoto);
router.get("/employee/me/history", getMyWorkHistory);
router.get("/employee/me/colleagues", getMyColleagues);
// ແຜນວຽກສ່ວນຕົວຂອງພະນັກງານ (app) — ຕາຕະລາງດຽວກັບປະຕິທິນແຜນວຽກຂອງເວັບ
router.get("/employee/me/workplan", getMyWorkPlans);
router.post("/employee/me/workplan", createMyWorkPlan);
router.get("/employee/me/workplan/:id", getMyWorkPlan);
router.put("/employee/me/workplan/:id", updateMyWorkPlan);
router.post("/employee/me/workplan/:id/progress", addMyWorkPlanProgress);
router.delete("/employee/me/workplan/:id", deleteMyWorkPlan);
// ໂນດສ່ວນຕົວ (app → ເມນູ "ໂນດ") — ຂໍ້ຄວາມ + ຮູບຂີດແຕ້ມ, ສະເພາະຂອງຕົນເອງ
router.get("/note/me", getMyNotes);
router.post("/note/me", createMyNote);
router.post("/note/me/folders", createMyNoteFolder);
router.put("/note/me/folders/:id", renameMyNoteFolder);
router.delete("/note/me/folders/:id", deleteMyNoteFolder);
router.put("/note/me/:id", updateMyNote);
router.delete("/note/me/:id", deleteMyNote);
// ບັນຊີເງິນສ່ວນຕົວຂອງພະນັກງານ (app) — ເຫັນສະເພາະຂອງຕົນເອງ; ຮູບໃບບິນເປີດຜ່ານ API ນີ້ເທົ່ານັ້ນ
router.get("/money/me/accounts", getMyMoneyAccounts);
router.post("/money/me/accounts", createMyMoneyAccount);
router.put("/money/me/accounts/:id", updateMyMoneyAccount);
router.delete("/money/me/accounts/:id", deleteMyMoneyAccount);
router.get("/money/me/banks", getMyMoneyBanks);
router.get("/money/me/categories", getMyMoneyCategories);
router.post("/money/me/categories", createMyMoneyCategory);
router.put("/money/me/categories/:id", updateMyMoneyCategory);
router.delete("/money/me/categories/:id", deleteMyMoneyCategory);
router.get("/money/me/entries", getMyMoneyEntries);
router.post("/money/me/entries", receiptUpload, createMyMoneyEntry);
router.get("/money/me/entries/:id/photo", getMyMoneyEntryPhoto);
router.put("/money/me/entries/:id", receiptUpload, updateMyMoneyEntry);
router.delete("/money/me/entries/:id", deleteMyMoneyEntry);
router.get("/money/me/summary", getMyMoneySummary);
router.get("/employee/summary/:id", hideSummaryMoney, getEmployeeSummary);
// ປະຫວັດເງິນເດືອນ (ຈາກໃບເງິນເດືອນທີ່ຈ່າຍແລ້ວ + ປະຫວັດການແກ້ໄຂ) — ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ
router.get("/employee/salary-history/:id", requireSalaryAccess, getSalaryHistory);
router.post("/employee/create", requirePermission("creates"), profileUpload, hideEmployeeSalary, createEmployee);
// ນຳເຂົ້າຈາກ Excel (ກວດກ່ອນ ແລ້ວບັນທຶກແຖວທີ່ຖືກ) ແລະ ຕັ້ງຄ່າດຽວໃຫ້ຫຼາຍຄົນ (ກ່ອນ /employee/:id)
router.post("/employee/import/check", requirePermission("creates"), checkEmployeeImport);
router.post("/employee/import", requirePermission("creates"), runEmployeeImport);
router.put("/employee/bulk", requirePermission("updates"), bulkUpdateEmployees);
// ເອກະສານ: POST :id = ພະນັກງານ, GET/DELETE :id = ເອກະສານ — ໄຟລ໌ບໍ່ມີ URL ສາທາລະນະ ດາວໂຫຼດຜ່ານນີ້ເທົ່ານັ້ນ
router.post("/employee/document/:id", requirePermission("updates"), documentUpload, hideEmployeeSalary, uploadEmployeeDocuments);
router.put("/employee/document/:id", requirePermission("updates"), hideEmployeeSalary, updateEmployeeDocument);
router.get("/employee/document/download/:id", downloadEmployeeDocument);
router.delete("/employee/document/:id", requirePermission("updates"), hideEmployeeSalary, deleteEmployeeDocument);
// ຕັ້ງລະຫັດຜ່ານ app ຂອງພະນັກງານຄືນເປັນຄ່າເລີ່ມຕົ້ນ (ກ່ອນ /employee/:id)
router.put("/employee/app-password/:id", requirePermission("updates"), hideEmployeeSalary, AUDIT.employeeAppPassword, resetAppPassword);
router.put("/employee/:id", requirePermission("updates"), profileUpload, hideEmployeeSalary, AUDIT.employeeUpdate, updateEmployee);
router.delete("/employee/:id", requirePermission("deletes"), hideEmployeeSalary, AUDIT.employeeDelete, deleteEmployee);
// ຂໍ້ມູນບໍລິສັດ (ແຖວດຽວ) — ພິກັດ + ໄລຍະສະແກນ, ເວລາເຂົ້າ-ອອກວຽກ, ວັນພັກ
router.get("/company", getCompany);
router.put("/company", requirePermission("updates"), companyLogoUpload, AUDIT.companyUpdate, saveCompany);
// ຮູບເສື້ອເຄື່ອງແບບ 1 ໂປໂລບໍລິສັດ, 2 ເສື້ອເຊີດ, 3 ເສື້ອທຳມະດາ
// ເອກະສານບໍລິສັດ (ໃບທະບຽນ, ໃບອະນຸຍາດ…) ພ້ອມວັນໝົດອາຍຸ — ກ່ອນ /company/uniform
router.get("/company/document", getCompanyDocuments);
router.get("/company/document/download/:id", downloadCompanyDocument);
router.post("/company/document", requirePermission("creates"), companyDocUpload, createCompanyDocument);
router.put("/company/document/:id", requirePermission("updates"), companyDocUpload, AUDIT.companyDocUpdate, updateCompanyDocument);
router.delete("/company/document/:id", requirePermission("deletes"), AUDIT.companyDocDelete, deleteCompanyDocument);
router.put("/company/uniform/:type", requirePermission("updates"), uniformPhotoUpload, saveUniformPhoto);
router.delete("/company/uniform/:type", requirePermission("updates"), removeUniformPhoto);
// QR ສະແກນເຂົ້າ-ອອກວຽກ (HR) — ລະຫັດລັບຂອງ QR ບໍ່ອອກທາງ GET /company
router.get("/company/scan-qr", requirePermission("updates"), getScanQr);
router.put("/company/scan-qr", requirePermission("updates"), saveScanQr);
// ລິ້ງສັ້ນ Google Maps → ລິ້ງເຕັມ (ມີພິກັດ) ສຳລັບຊ່ອງວາງພິກັດໃນ modal ທີ່ຕັ້ງບໍລິສັດ
router.post("/company/map-link", requirePermission("updates"), resolveMapLink);
// ອັບເດດແອັບພະນັກງານ (Android) — HR ອັບໂຫຼດ APK, ແອັບດາວໂຫຼດຈາກ /image/app/…
router.get("/app-release/fetch", getAppReleases);
router.post("/app-release/create", requirePermission("creates"), ownCompanyOnly, apkUpload, createAppRelease);
router.put("/app-release/iphone-link", requirePermission("updates"), ownCompanyOnly, saveIphoneLink);
router.delete("/app-release/:id", requirePermission("deletes"), ownCompanyOnly, deleteAppRelease);
// ========= ການເຂົ້າ-ອອກວຽກ — /scan, /me ສຳລັບ app ມືຖືຂອງພະນັກງານ (ບັນຊີຕ້ອງຜູກກັບພະນັກງານ); ອື່ນໆ ສຳລັບ HR
router.post("/attendance/scan", scanAttendance);
router.get("/attendance/me", getMyAttendance);
// ຕາຕະລາງວຽກຂອງຕົນເອງ ລາຍເດືອນ (ກະ, ມື້ພັກ, ວັນພັກ — ເບິ່ງເດືອນໜ້າໄດ້)
router.get("/attendance/me/schedule", getMySchedule);
// ອາກາດຕອນນີ້ ທີ່ຕັ້ງບໍລິສັດ (ຫົວໜ້າຫຼັກຂອງແອັບ) — MET Norway, ເກັບໄວ້ 30 ນາທີ
router.get("/weather/me", getMyWeather);
// ແປຂໍ້ມູນຂອງບໍລິສັດ (ພະແນກ, ຕຳແໜ່ງ, ວັນພັກ…) ເປັນ English / 中文 ສຳລັບແອັບພະນັກງານ — AI ແປເທື່ອດຽວແລ້ວຈື່ໄວ້ (tbl_translation)
router.post("/translate/me", translateMine);
router.post("/attendance/daily", getDailyAttendance);
router.post("/attendance/monthly", getMonthlyAttendance);
router.post("/attendance/records", getEmployeeAttendance);
router.post("/attendance/save", requirePermission("updates"), saveAttendance);
router.delete("/attendance/:id", requirePermission("deletes"), deleteAttendance);
// ກະເຮັດວຽກ + ຕາຕະລາງໝູນກະ (ບໍລິສັດທີ່ເປີດ use_shifts)
router.get("/shift/fetch", getShifts);
router.post("/shift/create", requirePermission("creates"), createShift);
router.post("/shift/roster", getRoster);
router.post("/shift/roster/save", requirePermission("updates"), saveRoster);
// ແລກກະກັບເພື່ອນ ມື້ດຽວກັນ (app) → ເພື່ອນຮັບ → ຫົວໜ້າທີມ → ຜູ້ມີສິດ approve_overtime / HR → ຕາຕະລາງກະປ່ຽນ
router.get("/swap/me", getMySwaps);
router.get("/swap/me/options", getMySwapOptions);
router.post("/swap/me", createMySwap);
router.put("/swap/me/answer/:id", answerMySwap);
router.put("/swap/me/cancel/:id", cancelMySwap);
router.post("/swap/fetch", requirePermission("updates"), inChosenBranch, getShiftSwaps);
router.put("/swap/approve/:id", requirePermission("updates"), approveShiftSwap);
router.put("/swap/reject/:id", requirePermission("updates"), rejectShiftSwap);
router.put("/shift/:id", requirePermission("updates"), AUDIT.shiftUpdate, updateShift);
router.delete("/shift/:id", requirePermission("deletes"), AUDIT.shiftDelete, deleteShift);
// ເງິນອຸດໜູນ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ) — ປະເພດ + ຈຳນວນຕາມຕຳແໜ່ງ, ຈຳນວນລາຍຄົນ (ມີວັນເລີ່ມມີຜົນ)
router.get("/allowance/type/fetch", requireSalaryAccess, getAllowanceTypes);
router.post("/allowance/type/create", requireSalaryAccess, requirePermission("creates"), createAllowanceType);
router.put("/allowance/type/:id", requireSalaryAccess, requirePermission("updates"), AUDIT.allowanceTypeUpdate, updateAllowanceType);
router.delete("/allowance/type/:id", requireSalaryAccess, requirePermission("deletes"), deleteAllowanceType);
router.get("/allowance/overview", requireSalaryAccess, getAllowanceOverview);
router.get("/allowance/employee/:id", requireSalaryAccess, getEmployeeAllowances);
router.post("/allowance/employee/:id", requireSalaryAccess, requirePermission("updates"), saveEmployeeAllowance);
router.put("/allowance/employee/end/:id", requireSalaryAccess, requirePermission("updates"), endEmployeeAllowance);
router.delete("/allowance/employee/row/:id", requireSalaryAccess, requirePermission("deletes"), deleteEmployeeAllowance);
// ສະຫວັດດີການ (ສະເພາະຜູ້ມີສິດເມນູເງິນເດືອນ) — ລາຍການຈາກເຈົ້າຂອງລະບົບ, ບໍລິສັດຕັ້ງຍອດຕໍ່ເດືອນລາຍຄົນ (ມີວັນເລີ່ມມີຜົນ)
// ສະຫວັດດີການຂອງຕົນເອງ (app ມືຖື, ເບິ່ງຢ່າງດຽວ) — ບໍ່ຕ້ອງມີສິດເມນູເງິນເດືອນ
router.get("/welfare/me", getMyWelfare);
router.get("/welfare/item/fetch", requireSalaryAccess, getWelfareItems);
router.get("/welfare/overview", requireSalaryAccess, getWelfareOverview);
router.get("/welfare/employee/:id", requireSalaryAccess, getEmployeeWelfare);
router.post("/welfare/employee/:id", requireSalaryAccess, requirePermission("updates"), saveEmployeeWelfare);
router.put("/welfare/employee/end/:id", requireSalaryAccess, requirePermission("updates"), endEmployeeWelfare);
router.delete("/welfare/employee/row/:id", requireSalaryAccess, requirePermission("deletes"), deleteEmployeeWelfare);

// ລາຍໄດ້ເພີ່ມ — ລາຍການທີ່ບໍລິສັດຕັ້ງເອງ (ຄ່າເຄດ, ຄ່າຂາຍຢາ …) ແລະ ຍອດຂອງແຕ່ລະຄົນໃນແຕ່ລະເດືອນ → ໃບເງິນເດືອນ
router.get("/extra-pay/item/fetch", requireSalaryAccess, getExtraPayItems);
router.post("/extra-pay/item/create", requireSalaryAccess, requirePermission("creates"), createExtraPayItems);
router.put("/extra-pay/item/:id", requireSalaryAccess, requirePermission("updates"), AUDIT.extraPayItemUpdate, updateExtraPayItem);
router.delete("/extra-pay/item/:id", requireSalaryAccess, requirePermission("deletes"), deleteExtraPayItem);
router.get("/extra-pay/month", requireSalaryAccess, getExtraPayMonth);
router.post("/extra-pay/save", requireSalaryAccess, requirePermission("updates"), saveExtraPay);
// ການເຄື່ອນໄຫວພະນັກງານ — HR ສະເໜີ, ຜູ້ມີສິດ approve_movement ອະນຸມັດ (ເງິນເດືອນເຊື່ອງສຳລັບຜູ້ບໍ່ມີສິດເງິນເດືອນ)
router.get("/movement/fetch", getMovements);
router.get("/movement/file/:id", downloadMovementFile);
router.get("/movement/current/:id", getMovementCurrent);
router.post("/movement/create", requirePermission("creates"), documentUpload, createMovement);
router.put("/movement/approve/:id", approveMovement);
router.put("/movement/reject/:id", rejectMovement);
router.put("/movement/cancel/:id", requirePermission("updates"), cancelMovement);
router.put("/movement/:id", requirePermission("updates"), documentUpload, updateMovement);
// ການລາອອກ / ເລີກຈ້າງ — HR ບັນທຶກ ຫຼື ພະນັກງານຂໍຜ່ານ app, ຜູ້ມີສິດ approve_movement ອະນຸມັດ; ເງິນຊົດເຊີຍເຂົ້າເງິນເດືອນ (ເງິນເຊື່ອງສຳລັບຜູ້ບໍ່ມີສິດເງິນເດືອນ)
router.get("/resignation/fetch", getResignations);
router.get("/resignation/preview", previewResignation);
router.get("/resignation/file/:id", downloadResignationFile);
router.get("/resignation/setting", getResignationSetting);
router.put("/resignation/setting", requireSalaryAccess, requirePermission("updates"), saveResignationSetting);
router.get("/resignation/me", getMyResignations);
router.post("/resignation/me", createMyResignation);
router.put("/resignation/me/cancel/:id", cancelMyResignation);
router.post("/resignation/create", requirePermission("creates"), documentUpload, createResignation);
router.put("/resignation/approve/:id", approveResignation);
router.put("/resignation/reject/:id", rejectResignation);
router.put("/resignation/cancel/:id", requirePermission("updates"), cancelResignation);
router.put("/resignation/:id", requirePermission("updates"), documentUpload, updateResignation);
// ຊັບສິນ / ອຸປະກອນ ທີ່ເບີກໃຫ້ພະນັກງານ — HR ເບີກ / ຮັບຄືນ (ເສຍຫາຍ / ເສຍ ຫັກເງິນເດືອນ), ພະນັກງານຢືນຢັນຮັບ ແລະ ຂໍເບີກໃນ app,
// ຜູ້ມີສິດ approve_asset ອະນຸມັດຄຳຂໍ (ເງິນຫັກເຊື່ອງສຳລັບຜູ້ບໍ່ມີສິດເງິນເດືອນ)
router.get("/asset/me", getMyAssets);
router.put("/asset/me/confirm/:id", confirmMyAsset);
router.post("/asset/me/request", createMyAssetRequest);
router.put("/asset/me/cancel/:id", cancelMyAssetRequest);
router.get("/asset/fetch", getAssets);
router.get("/asset/issues", getAssetIssues);
router.get("/asset/requests", getAssetRequests);
router.get("/asset/setting", getAssetSetting);
router.put("/asset/setting", requirePermission("updates"), saveAssetSetting);
router.put("/asset/category/save", requirePermission("updates"), saveAssetCategories);
router.post("/asset/item", requirePermission("creates"), createAssetItem);
router.post("/asset/item/bulk", requirePermission("creates"), createAssetItems);
router.put("/asset/item/:id", requirePermission("updates"), updateAssetItem);
router.delete("/asset/item/:id", requirePermission("deletes"), deleteAssetItem);
router.post("/asset/issue", requirePermission("creates"), createAssetIssue);
router.get("/asset/issue/:id/return-info", getAssetReturnInfo);
router.put("/asset/issue/:id/return", requirePermission("updates"), returnAssetIssue);
router.put("/asset/issue/:id/undo-return", requirePermission("updates"), undoAssetReturn);
router.put("/asset/issue/:id", requirePermission("updates"), updateAssetIssue);
router.delete("/asset/issue/:id", requirePermission("deletes"), deleteAssetIssue);
router.put("/asset/request/approve/:id", approveAssetRequest);
router.put("/asset/request/reject/:id", rejectAssetRequest);

// ການປະເມີນຜົນງານ — ພະນັກງານ (ຜົນຂອງຂ້ອຍ) / ຫົວໜ້າ (ລູກທີມ) ຜ່ານ /appraisal/me…; ສ່ວນ HR ຕ້ອງມີສິດເມນູ ປະເມີນຜົນງານ
const appraisalMenu = requireMenu("/hr/appraisals", "ທ່ານບໍ່ມີສິດເຂົ້າເມນູ ປະເມີນຜົນງານ");
router.get("/appraisal/me", getMyAppraisals);
router.put("/appraisal/me/ack/:id", acknowledgeMyAppraisal);
router.get("/appraisal/me/team", getMyTeamAppraisals);
router.get("/appraisal/me/team/:id", getMyTeamAppraisal);
router.post("/appraisal/me/team/:id/analyze", analyzeMyTeamAppraisal);
router.put("/appraisal/me/team/:id", saveMyTeamAppraisal);
router.get("/appraisal/criteria", appraisalMenu, getCriteria);
router.put("/appraisal/criteria", appraisalMenu, requirePermission("updates"), saveCriteria);
router.get("/appraisal/round", appraisalMenu, getRounds);
router.post("/appraisal/round", appraisalMenu, requirePermission("creates"), createRound);
router.get("/appraisal/round/:id", appraisalMenu, getRound);
router.post("/appraisal/round/:id/people", appraisalMenu, requirePermission("updates"), addRoundPeople);
router.put("/appraisal/round/:id", appraisalMenu, requirePermission("updates"), updateRound);
router.delete("/appraisal/round/:id", appraisalMenu, requirePermission("deletes"), deleteRound);
router.get("/appraisal/:id", appraisalMenu, getAppraisal);
router.post("/appraisal/:id/analyze", appraisalMenu, requirePermission("updates"), analyzeAppraisalHr);
router.put("/appraisal/:id/confirm", appraisalMenu, requirePermission("updates"), confirmAppraisal);
router.put("/appraisal/:id/return", appraisalMenu, requirePermission("updates"), returnAppraisal);
router.put("/appraisal/:id/unconfirm", appraisalMenu, requirePermission("updates"), unconfirmAppraisal);
router.put("/appraisal/:id/exclude", appraisalMenu, requirePermission("updates"), excludeAppraisal);
router.put("/appraisal/:id/include", appraisalMenu, requirePermission("updates"), includeAppraisal);
router.put("/appraisal/:id", appraisalMenu, requirePermission("updates"), saveAppraisalHr);
// ການປະຊຸມ — /meeting/me… ພະນັກງານ (ສະເພາະປະຊຸມທີ່ກ່ຽວກັບຕົນ; ປະທານ / ເລຂາ / ຜູ້ນັດ ຈັດການໄດ້),
// /meeting… HR ທີ່ມີເມນູ "ການປະຊຸມ" (ປະຊຸມລັບເຫັນແຕ່ເວລາ ແລະ ການເຂົ້າ). ສິດຂອງແຕ່ລະປະຊຸມ ກວດໃນ meetingKit
const meetingMenu = requireMenu("/hr/meetings", "ທ່ານບໍ່ມີສິດເຂົ້າເມນູ ການປະຊຸມ");
const meetingCreate = [meetingMenu, requirePermission("creates")];
const meetingEdit = [meetingMenu, requirePermission("updates")];
const meetingMe = requireActivePlan;
router.get("/meeting/me", getMyMeetings);
router.get("/meeting/me/pending", getMyPendingMeetings);
router.get("/meeting/me/options", getMyMeetingOptions);
router.get("/meeting/me/history", getMyMeetingHistory);
router.post("/meeting/me", meetingMe, createMyMeeting);
router.post("/meeting/me/check", checkMyMeeting);
router.get("/meeting/me/file/:id", downloadMyMeetingFile);
router.delete("/meeting/me/file/:id", meetingMe, deleteMyMeetingFile);
router.get("/meeting/me/:id", getMyMeeting);
router.put("/meeting/me/:id", meetingMe, updateMyMeeting);
router.put("/meeting/me/:id/cancel", meetingMe, cancelMyMeeting);
router.put("/meeting/me/:id/rsvp", meetingMe, answerMyMeeting);
router.put("/meeting/me/:id/ack", meetingMe, acknowledgeMyMeeting);
router.put("/meeting/me/:id/start", meetingMe, startMyMeeting);
router.put("/meeting/me/:id/end", meetingMe, endMyMeeting);
router.put("/meeting/me/:id/attendance", meetingMe, setMyMeetingAttendance);
router.put("/meeting/me/:id/minutes", meetingMe, saveMyMeetingMinutes);
router.post("/meeting/me/:id/note", meetingMe, addMyMeetingNote);
router.put("/meeting/me/:id/note/:noteId", meetingMe, updateMyMeetingNote);
router.delete("/meeting/me/:id/note/:noteId", meetingMe, deleteMyMeetingNote);
router.post("/meeting/me/:id/action", meetingMe, addMyMeetingAction);
router.delete("/meeting/me/:id/action/:actionId", meetingMe, deleteMyMeetingAction);
router.put("/meeting/me/:id/submit", meetingMe, submitMyMeeting);
router.put("/meeting/me/:id/approve", meetingMe, approveMyMeeting);
router.put("/meeting/me/:id/return", meetingMe, returnMyMeeting);
router.put("/meeting/me/:id/reopen", meetingMe, reopenMyMeeting);
router.post("/meeting/me/:id/file", meetingMe, meetingFileUpload, uploadMyMeetingFiles);
router.get("/meeting/fetch", meetingMenu, getMeetings);
router.get("/meeting/options", meetingMenu, getMeetingOptions);
router.post("/meeting/create", meetingCreate, createMeeting);
router.post("/meeting/check", meetingMenu, checkMeeting);
router.get("/meeting/room", meetingMenu, getMeetingRooms);
router.post("/meeting/room", meetingCreate, createMeetingRoom);
router.put("/meeting/room/:id", meetingEdit, updateMeetingRoom);
router.delete("/meeting/room/:id", meetingMenu, requirePermission("deletes"), deleteMeetingRoom);
router.put("/meeting/setting", meetingEdit, saveMeetingSetting);
router.get("/meeting/file/:id", meetingMenu, downloadMeetingFile);
router.delete("/meeting/file/:id", meetingEdit, deleteMeetingFile);
router.get("/meeting/:id", meetingMenu, getMeeting);
router.put("/meeting/:id", meetingEdit, updateMeeting);
router.put("/meeting/:id/cancel", meetingEdit, cancelMeeting);
router.put("/meeting/:id/start", meetingEdit, startMeeting);
router.put("/meeting/:id/end", meetingEdit, endMeeting);
router.put("/meeting/:id/attendance", meetingEdit, setMeetingAttendance);
router.put("/meeting/:id/minutes", meetingEdit, saveMeetingMinutes);
router.post("/meeting/:id/note", meetingEdit, addMeetingNote);
router.put("/meeting/:id/note/:noteId", meetingEdit, updateMeetingNote);
router.delete("/meeting/:id/note/:noteId", meetingEdit, deleteMeetingNote);
router.post("/meeting/:id/action", meetingEdit, addMeetingAction);
router.delete("/meeting/:id/action/:actionId", meetingEdit, deleteMeetingAction);
router.put("/meeting/:id/submit", meetingEdit, submitMeeting);
router.put("/meeting/:id/approve", meetingEdit, approveMeeting);
router.put("/meeting/:id/return", meetingEdit, returnMeeting);
router.put("/meeting/:id/reopen", meetingEdit, reopenMeeting);
router.post("/meeting/:id/file", meetingEdit, meetingFileUpload, uploadMeetingFiles);
// ວັນພັກລັດຖະການ (ນອກຈາກວັນພັກປະຈຳອາທິດ) — ບໍ່ນັບເປັນມື້ເຮັດວຽກ
// ວັນພັກຂອງປີ + ຈຳນວນວັນພັກແຕ່ລະປີ ສຳລັບ app ມືຖື
router.get("/holiday/me", getMyHolidays);
router.get("/holiday/fetch", getHolidays);
router.post("/holiday/create", requirePermission("creates"), createHoliday);
router.delete("/holiday/:id", requirePermission("deletes"), deleteHoliday);
// ການເຮັດວຽກລ່ວງເວລາ (OT) — HR ບັນທຶກ; ເງິນເດືອນລວມໃຫ້ອັດຕະໂນມັດ
// OT ຂອງຕົນເອງ (app ມືຖື)
router.get("/overtime/me", getMyOvertime);
// ຄຳຂໍ OT ຈາກ app (ຂໍລ່ວງໜ້າ / ແຈ້ງຫຼັງເຮັດ) → ຫົວໜ້າທີມ → ຜູ້ມີສິດ approve_overtime (app) / HR (ເວັບ) → ສ້າງ OT ໃຫ້ເອງ
router.get("/overtime/me/requests", getMyOvertimeRequests);
router.post("/overtime/me/request/check", checkMyOvertimeRequest);
router.post("/overtime/me/request", createMyOvertimeRequest);
router.put("/overtime/me/request/cancel/:id", cancelMyOvertimeRequest);
router.post("/overtime/request/fetch", requirePermission("updates"), inChosenBranch, getOvertimeRequests);
router.put("/overtime/request/approve/:id", requirePermission("updates"), approveOvertimeRequest);
router.put("/overtime/request/reject/:id", requirePermission("updates"), rejectOvertimeRequest);
// ມາວຽກວັນພັກ (ມີສະແກນ) ແຕ່ຍັງບໍ່ມີ OT — 45 ມື້ຫຼ້າສຸດ
router.get("/overtime/offday", requirePermission("updates"), getOffdayWork);
router.put("/overtime/offday/skip", requirePermission("updates"), skipOffdayWork);
router.post("/overtime/fetch", requirePermission("updates"), hideOvertimeEstimate, getOvertimes);
router.post("/overtime/create", requirePermission("creates"), createOvertime);
router.put("/overtime/:id", requirePermission("updates"), updateOvertime);
router.delete("/overtime/:id", requirePermission("deletes"), deleteOvertime);
// ========= ວັນເກີດ (app ມືຖື) — ເພື່ອນທີ່ມີວັນເກີດມື້ນີ້, ສົ່ງຄຳອວຍພອນ, ຄຳອວຍພອນທີ່ໄດ້ຮັບ
router.get("/birthday/me", getMyBirthdays);
router.post("/birthday/me/wish", sendBirthdayWish);
router.get("/birthday/me/wishes", getMyBirthdayWishes);
router.post("/birthday/me/wishes/:id/reply", replyBirthdayWish);
router.get("/birthday/me/replies", getMyBirthdayReplies);
router.get("/birthday/me/wall", getBirthdayWall);
// ========= ແຈ້ງເຕືອນ — /me ສຳລັບ app ມືຖື (ກະດິ່ງ); HR ແຈ້ງການໃຫ້ພະນັກງານທຸກຄົນ
router.get("/notification/me", getMyNotifications);
router.get("/notification/me/stream", streamMyNotifications);
router.put("/notification/me/read", readAllMyNotifications);
router.put("/notification/me/read/:id", readMyNotification);
// ເຄື່ອງຮັບແຈ້ງເຕືອນເດັ້ງຂຶ້ນຈໍ (Firebase) ຂອງ app ພະນັກງານ
router.post("/app/device-token", registerDeviceToken);

// ========= ແຊັດ — ພະນັກງານລົມກັນ (2 ຄົນ / ກຸ່ມ); ຂໍ້ຄວາມສົດຜ່ານ /notification/me/stream
router.get("/chat/me", getMyChats);
router.post("/chat/me/direct", openDirectChat);
router.post("/chat/me/group", createGroupChat);
router.get("/chat/me/file/:id", getChatFile);
router.get("/chat/me/file/:id/link", getChatFileLink);
router.delete("/chat/me/message/:id", deleteChatMessage);
router.get("/chat/me/:id", getMyChat);
router.put("/chat/me/:id", renameGroupChat);
router.delete("/chat/me/:id", clearMyChat);
router.get("/chat/me/:id/messages", getChatMessages);
router.post("/chat/me/:id/messages", chatFileUpload, sendChatMessage);
router.put("/chat/me/:id/read", readMyChat);
router.post("/chat/me/:id/typing", typingInChat);
router.put("/chat/me/:id/settings", setChatSettings);
router.post("/chat/me/:id/members", addChatMembers);
router.put("/chat/me/:id/members/:employee", setChatAdmin);
router.delete("/chat/me/:id/members/:employee", removeChatMember);
router.post("/chat/me/:id/leave", leaveGroupChat);
router.post("/notification/announce", requirePermission("creates"), announce);
// ========= ຄຳຂໍລາພັກ — /me ສຳລັບ app ມືຖືຂອງພະນັກງານ; HR (ຕ້ອງມີສິດແກ້ໄຂ ທັງເບິ່ງລາຍການ) ອະນຸມັດ = ບັນທຶກລາພັກລົງການເຂົ້າວຽກ
router.get("/leave/me", getMyLeaves);
router.post("/leave/me", leaveFileUpload, createMyLeave);
router.put("/leave/me/cancel/:id", cancelMyLeave);
// ໃບລາທີ່ແນບ — ເຈົ້າຂອງ + ຜູ້ມີສິດອະນຸມັດລາພັກ (app); HR ເປີດໃນເວັບ
router.get("/leave/me/file/:id", getMyLeaveFile);
router.get("/leave/me/file/:id/link", getMyLeaveFileLink);
router.get("/leave/file/download/:id", requirePermission("updates"), downloadLeaveFile);
router.post("/leave/fetch", requirePermission("updates"), inChosenBranch, getLeaves);
router.post("/leave/balance", requirePermission("updates"), getLeaveBalance);
// HR ບັນທຶກລາພັກແທນ (ໃບລາເຈ້ຍທີ່ພະນັກງານເຊັນ) — ອະນຸມັດທັນທີ; ແນບຮູບໃບລາໄດ້ (field "files")
router.post("/leave/create", requirePermission("creates"), leaveFileUpload, createLeave);
router.get("/leave/quota/:id", getLeaveQuota);
router.put("/leave/quota/:id", requirePermission("updates"), setLeaveQuota);
router.put("/leave/approve/:id", requirePermission("updates"), approveLeave);
router.put("/leave/reject/:id", requirePermission("updates"), rejectLeave);
router.put("/leave/revoke/:id", requirePermission("updates"), revokeLeave);
// ປະເພດການລາພັກ (HR) — ຊື່, ໄດ້/ບໍ່ໄດ້ເງິນເດືອນ, ຂີດຈຳກັດມື້ຕໍ່ປີ / ຕໍ່ຄັ້ງ
router.get("/leave-type/fetch", getLeaveTypes);
router.post("/leave-type/create", requirePermission("creates"), createLeaveType);
router.put("/leave-type/:id", requirePermission("updates"), updateLeaveType);
router.delete("/leave-type/:id", requirePermission("deletes"), deleteLeaveType);
// ========= ແຈ້ງລືມສະແກນ / ຂໍແກ້ເວລາ — /me ສຳລັບ app ມືຖື; HR ອະນຸມັດ = ບັນທຶກເວລາລົງການເຂົ້າວຽກ
router.get("/correction/me", getMyCorrections);
router.post("/correction/me", createMyCorrection);
router.put("/correction/me/cancel/:id", cancelMyCorrection);
router.post("/correction/fetch", requirePermission("updates"), inChosenBranch, getCorrections);
router.put("/correction/approve/:id", requirePermission("updates"), approveCorrection);
router.put("/correction/reject/:id", requirePermission("updates"), rejectCorrection);
// ========= ເງິນເດືອນ — /setting ແລະ /line/:id ກ່ອນ /:id; ຈ່າຍ = ເງິນອອກຈາກບັນຊີເງິນຄັງ + ລົງບັນຊີຄູ່
// ================= ເງິນເບີກລ່ວງໜ້າ — ພະນັກງານຂໍຜ່ານ app; HR ອະນຸມັດ, ຈ່າຍເງິນ, ຫັກຄືນຜ່ານເງິນເດືອນ
router.get("/advance/me", getMyAdvances);
router.post("/advance/me", createMyAdvance);
router.put("/advance/me/cancel/:id", cancelMyAdvance);
// ອະນຸມັດຜ່ານ app — ພະນັກງານທີ່ຜູກບັນຊີຜູ້ໃຊ້ ແລະ ໄດ້ສິດແຕ່ລະປະເພດ (ສິດກວດໃນ controller)
router.get("/approve/me", getMyApprovals);
router.get("/approve/me/:kind", getMyApprovalList);
router.put("/approve/me/:kind/:id/:action", decideMyApproval);
router.post("/advance/fetch", requireSalaryAccess, requirePermission("updates"), inChosenBranch, getAdvances);
router.post("/advance/create", requireSalaryAccess, requirePermission("creates"), createAdvance);
router.put("/advance/approve/:id", requireSalaryAccess, requirePermission("updates"), approveAdvance);
router.put("/advance/reject/:id", requireSalaryAccess, requirePermission("updates"), rejectAdvance);
router.put("/advance/cancel/:id", requireSalaryAccess, requirePermission("updates"), AUDIT.advanceCancel, cancelAdvance);
router.put("/advance/pay/:id", requirePayAccess, requirePermission("updates"), AUDIT.advancePay, payAdvance);
router.put("/advance/unpay/:id", requirePayAccess, requirePermission("updates"), AUDIT.advanceUnpay, unpayAdvance);
router.put("/advance/repayment/confirm/:id", requirePayAccess, requirePermission("updates"), AUDIT.advanceRepayConfirm, confirmAdvanceRepayment);
router.put("/advance/repayment/reject/:id", requirePayAccess, requirePermission("updates"), rejectAdvanceRepayment);
router.put("/advance/schedule/:id", requireSalaryAccess, requirePermission("updates"), updateAdvanceSchedule);
router.post("/advance/repay/:id", requireSalaryAccess, requirePermission("updates"), repayAdvance);
// ປະຫວັດການສົ່ງຄືນ ແລະ ລາຍລະອຽດເງິນເບີກ — HR ແລະ ບັນຊີ ເຫັນທັງສອງ; ລຶບການຮັບຄືນທີ່ເງິນເຂົ້າບັນຊີແລ້ວ = ສະເພາະຜູ້ຈ່າຍ (ກວດໃນ controller)
router.post("/advance/repayment/fetch", requireSalaryOrAccounting, getAdvanceRepayments);
router.delete("/advance/repayment/:id", requireSalaryOrAccounting, requirePermission("deletes"), deleteAdvanceRepayment);
router.get("/advance/:id", requireSalaryOrAccounting, requirePermission("updates"), getAdvance);
// ================= ສະເໜີງົບ (ຈັດງານ / ຈັດຊື້) — ຫົວໜ້າສະເໜີ (app + ຂອງຂ້ອຍ), ປະທານອະນຸມັດ (approve_budget), ບັນຊີຈ່າຍ, ຫົວໜ້າສະຫຼຸບ
router.get("/budget-request/me", getMyBudgetRequests);
router.get("/budget-request/me/options", getMyBudgetOptions);
router.get("/budget-request/me/file/:id", getMyBudgetFile);
router.get("/budget-request/me/file/:id/link", getMyBudgetFileLink);
router.post("/budget-request/me", requireActivePlan, budgetFileUpload, createMyBudgetRequest);
router.put("/budget-request/me/:id/recall", requireActivePlan, recallMyBudgetRequest);
router.put("/budget-request/me/:id/cancel", requireActivePlan, cancelMyBudgetRequest);
router.put("/budget-request/me/:id/settle", requireActivePlan, budgetFileUpload, settleMyBudgetRequest);
router.get("/budget-request/me/:id", getMyBudgetRequest);
router.put("/budget-request/me/:id", requireActivePlan, budgetFileUpload, updateMyBudgetRequest);
router.delete("/budget-request/me/:id", requireActivePlan, deleteMyBudgetRequest);
// HR / ບັນຊີ / ຜູ້ອະນຸມັດ (ໃຜເປີດໄດ້ ກວດໃນ controller)
const budgetMenu = requireMenu("/hr/budget-requests", "ທ່ານບໍ່ມີສິດເຂົ້າເມນູ ສະເໜີງົບ");
router.post("/budget-request/fetch", inChosenBranch, getBudgetRequests);
router.get("/budget-request/file/download/:id", downloadBudgetFile);
// HR ສະເໜີແທນຫົວໜ້າ / ແກ້ໃບທີ່ຖືກສົ່ງກັບແທນ
router.get("/budget-request/options", budgetMenu, getBudgetOptions);
router.post("/budget-request/create", requireActivePlan, budgetMenu, requirePermission("creates"), budgetFileUpload, createBudgetFor);
router.put("/budget-request/update/:id", requireActivePlan, budgetMenu, requirePermission("updates"), AUDIT.budgetUpdate, budgetFileUpload, updateBudgetFor);
router.get("/budget-request/setting", budgetMenu, getBudgetSetting);
router.put("/budget-request/setting", budgetMenu, requirePermission("updates"), saveBudgetSetting);
router.put("/budget-request/approve/:id", requireActivePlan, AUDIT.budgetDecide, approveBudgetRequest);
router.put("/budget-request/reject/:id", requireActivePlan, AUDIT.budgetDecide, rejectBudgetRequest);
router.put("/budget-request/return/:id", requireActivePlan, AUDIT.budgetDecide, returnBudgetRequest);
router.put("/budget-request/cancel/:id", budgetMenu, requirePermission("updates"), AUDIT.budgetCancel, cancelBudgetRequest);
router.put("/budget-request/pay/:id", requireBudgetPay, requirePermission("updates"), AUDIT.budgetPay, payBudgetRequest);
router.put("/budget-request/unpay/:id", requireBudgetPay, requirePermission("updates"), AUDIT.budgetUnpay, unpayBudgetRequest);
router.put("/budget-request/settle/confirm/:id", requireBudgetPay, requirePermission("updates"), AUDIT.budgetConfirm, confirmBudgetSettle);
router.put("/budget-request/settle/return/:id", requireBudgetPay, requirePermission("updates"), returnBudgetSettle);
router.put("/budget-request/settle/undo/:id", requireBudgetPay, requirePermission("updates"), AUDIT.budgetUndo, undoBudgetSettle);
// HR ສະຫຼຸບແທນຜູ້ສະເໜີ (ເຊັ່ນ ລາອອກແລ້ວ)
router.put("/budget-request/settle/:id", budgetMenu, requirePermission("updates"), budgetFileUpload, settleBudgetFor);
router.get("/budget-request/:id", getBudgetRequest);
// ================= ມອບໝາຍວຽກ — HR ມອບໝາຍໃນເວັບ (ແຈ້ງເຕືອນເດັ້ງຂຶ້ນຈໍ), ພະນັກງານອັບເດດໃນ app
router.get("/task/me", getMyTasks);
router.put("/task/me/item/:id", updateMyTaskItem);
router.put("/task/me/progress/:id", updateMyTaskProgress);
router.get("/task/me/file/:id", getMyTaskFileLink);
router.get("/task/me/comment/:id", getMyTaskComments);
router.post("/task/me/comment/:id", createMyTaskComment);
router.delete("/task/me/comment/:id", deleteMyTaskComment);
router.get("/task/me/assigned", getMyAssignedTasks);
router.post("/task/me/assigned", createMyAssignedTask);
router.put("/task/me/assigned/:id/status", updateMyAssignedTaskStatus);
router.put("/task/me/assigned/:id/follower", setMyTaskFollower);
router.delete("/task/me/assigned/:id", deleteMyAssignedTask);
router.get("/task/project/fetch", getTaskProjects);
router.post("/task/project/create", requirePermission("creates"), createTaskProject);
router.put("/task/project/:id", requirePermission("updates"), updateTaskProject);
router.delete("/task/project/:id", requirePermission("deletes"), deleteTaskProject);
router.post("/task/file/:id", requirePermission("creates", "updates"), taskFileUpload, uploadTaskFiles);
router.get("/task/file/download/:id", downloadTaskFile);
router.delete("/task/file/:id", requirePermission("updates"), deleteTaskFile);
router.post("/task/comment/:id", createTaskComment);
router.delete("/task/comment/:id", deleteTaskComment);
router.post("/task/fetch", getTasks);
router.post("/task/create", requirePermission("creates"), createTask);
router.post("/task/bulk", requirePermission("updates"), bulkTasks);
router.put("/task/status/:id", requirePermission("updates"), updateTaskStatus);
router.put("/task/star/:id", toggleTaskStar);
router.put("/task/item/:id", requirePermission("updates"), updateTaskItem);
router.get("/task/:id", getTask);
router.put("/task/:id", requirePermission("updates"), updateTask);
// ຄຳຮ້ອງທີ່ລໍຖ້າ HR (ໜ້າ desktop)
router.get("/hr/pending", requirePermission("updates"), getHrPending);

// ເດືອນເງິນເດືອນປັດຈຸບັນ + ຮອບ (ວັນຕັດຮອບ) — ທຸກຄົນທີ່ເຂົ້າລະບົບ (ບໍ່ມີຕົວເລກເງິນ); ກ່ອນ /payroll/:id
router.get("/payroll/cycle", getPayrollCycle);
router.get("/payroll/setting", requireSalaryAccess, getPayrollSetting);
router.get("/payroll/expense-default", requireSalaryOrAccounting, getPayrollExpenseDefault);
router.put("/payroll/setting", requireSalaryAccess, requirePermission("updates"), savePayrollSetting);
router.post("/payroll/fetch", requireSalaryAccess, getPayrolls);
router.post("/payroll/tax-report", requireSalaryAccess, getPayrollTaxReport);
router.post("/payroll/create", requireSalaryAccess, requirePermission("creates"), createPayroll);
router.put("/payroll/recalc/:id", requireSalaryAccess, requirePermission("updates"), recalcPayroll);
router.put("/payroll/rate/:id", requireSalaryAccess, requirePermission("updates"), AUDIT.payrollRate, setPayrollRate);
router.post("/payroll/line/preview/:id", requireSalaryAccess, previewPayrollLine);
router.put("/payroll/line/:id", requireSalaryAccess, requirePermission("updates"), AUDIT.payrollLineUpdate, updatePayrollLine);
router.delete("/payroll/line/:id", requireSalaryAccess, requirePermission("deletes"), AUDIT.payrollLineDelete, deletePayrollLine);
// HR ສົ່ງໃຫ້ບັນຊີ / ດຶງຄືນ; ບັນຊີ (ຜູ້ມີເມນູ ບັນທຶກບັນຊີປະຈຳວັນ) ຈ່າຍ / ຍົກເລີກການຈ່າຍ / ສົ່ງຄືນ HR — HR ບໍ່ແຕະເງິນ
router.put("/payroll/submit/:id", requireSalaryAccess, requirePermission("updates"), AUDIT.payrollSubmit, submitPayroll);
router.put("/payroll/recall/:id", requireSalaryAccess, requirePermission("updates"), AUDIT.payrollRecall, recallPayroll);
router.put("/payroll/return/:id", requireAccounting, requirePermission("updates"), AUDIT.payrollReturn, returnPayroll);
router.put("/payroll/pay/:id", requirePayAccess, requirePermission("updates"), AUDIT.payrollPay, payPayroll);
router.put("/payroll/unpay/:id", requirePayAccess, requirePermission("updates"), AUDIT.payrollUnpay, unpayPayroll);
router.get("/accounting/pending", requireAccounting, getAccountingPending);
router.post("/accounting/payroll/fetch", requireAccounting, getPaidPayrolls);
router.post("/accounting/advance/fetch", requireAccounting, getPaidAdvances);
router.get("/accounting/payroll/:id", requireAccounting, getPayrollForAccounting);
// ສະລິບເງິນເດືອນຂອງຕົນເອງ (app ມືຖື) — ກ່ອນ /payroll/:id
router.get("/payroll/me", getMyPayslips);
// ກວດເງິນເດືອນຫຼວງໜ້າ (ເດືອນທີ່ຍັງບໍ່ຈ່າຍ) — ຄິດຈາກການເຂົ້າວຽກເຖິງມື້ນີ້ + ເງິນເພີ່ມ/ຫັກໃນໃບຮ່າງ
router.get("/payroll/me/preview", getMyPayrollPreview);
router.get("/payroll/:id", requireSalaryAccess, getPayroll);
router.delete("/payroll/:id", requireSalaryAccess, requirePermission("deletes"), AUDIT.payrollDelete, deletePayroll);

export default router;
