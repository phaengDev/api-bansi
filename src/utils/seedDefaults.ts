import { Op, QueryTypes } from "sequelize";
import { ensureTreasuryAccountCodes } from "../controllers/bansi/treasuryAcountController";
import { seedTreasuryTypes } from "../controllers/bansi/treasurySeed";
import { seedHrOptions } from "../controllers/hr/hrOptionController";
import { seedSkills } from "../controllers/hr/skillController";
import { seedWelfareItems } from "../controllers/hr/welfareSeed";
import { backfillDocTypes } from "../controllers/crm/crmDocTypes";
import { backfillProjects } from "../controllers/crm/crmProjects";
import { backfillCrmFiles } from "../controllers/crm/crmFiles";
import { backfillContacts } from "../controllers/bansi/partnerContacts";
import { backfillStageLogs } from "../controllers/crm/crmStages";
import moment from "moment";
import sequelize from "../config/database";
import { type IndexInfo, indexesInDb, indexesOfTable, tablesInDb } from "./schemaInfo";
import Currency from "../models/currencyModel";
import MainMenu from "../models/mainMenuModel";
import FiscalYear from "../models/fiscalYear";
import JournalType from "../models/journalType";
import DocNumbering from "../models/docNumbering";
import PaymentMethod from "../models/paymentMethod";
import TypeUser, { USER_TYPE } from "../models/typeUserModel";
import Province from "../models/province";
import District from "../models/district";
import { LAO_DISTRICTS, LAO_PROVINCES } from "./laoAddress";
import bcrypt from "bcryptjs";
import Employee from "../models/employee";
import { DEFAULT_APP_PASSWORD, phoneDigits } from "../controllers/hr/hrHelpers";
import { maxid } from "./index";
import { seedPackages } from "./plans";
import type { ModelStatic } from "sequelize";

/**
 * ເອີ້ນຫຼັງ runAutoSync (App.ts) — ໃສ່ສະເພາະສິ່ງທີ່ຍັງບໍ່ມີ, ແລ່ນທຸກເທື່ອທີ່ເປີດ server ກໍ່ບໍ່ທັບຂອງເກົ່າ:
 * - index / unique key / foreign key ທີ່ autoSync ບໍ່ສ້າງ (ຄືກັບໄຟລ໌ sql/ ຂອງ insurance) — ສ່ວນຂອງບັນຊີຄູ່ ແລະ
 *   ລູກໜີ້-ເຈົ້າໜີ້ ຢູ່ seedGlDefaults (controllers/bansi/glSeed.ts)
 * - ສະກຸນເງິນ (ເມື່ອ tbl_currency ຍັງຫວ່າງ) — LAK ເປັນສະກຸນຫຼັກ; ອັດຕາຂອງສະກຸນອື່ນ ແຕ່ລະບໍລິສັດຕັ້ງເອງ
 *   ຢູ່ໜ້າ ສະກຸນເງິນ ແລະ ອັດຕາແລກປ່ຽນ (ກ່ອນຕັ້ງ, ການລົງບັນຊີສະກຸນນັ້ນຈະແຈ້ງໃຫ້ຕັ້ງອັດຕາ)
 * - ເມນູໜ້າ desktop ບັນຊີ (tbl_main_menu types 2) — path ຕ້ອງກົງກັບໜ້າເວັບ (ຈັບຄູ່ດ້ວຍ path)
 * - ຕັ້ງຄ່າບັນຊີເລີ່ມຕົ້ນ ຄື sql/create_bansi_settings.sql ຂອງ insurance (ແຕ່ລະຕາຕະລາງ ໃສ່ສະເພາະຕອນຍັງຫວ່າງ):
 *   ປີການເງິນປີປັດຈຸບັນ, ປະເພດປຶ້ມບັນຊີ, ເລກທີເອກະສານ, ວິທີຊຳລະເງິນ, ໝວດ ແລະ ປະເພດບັນຊີເງິນ (treasurySeed.ts) — ອາກອນບໍ່ໃສ່ໃຫ້ ເພາະອັດຕາຂຶ້ນກັບນິຕິບຸກຄົນ
 */

const JOURNAL_TYPES = [
  { journal_code: "GJ", name: "ປຶ້ມລາຍວັນທົ່ວໄປ", journal_kind: 1 },
  { journal_code: "RV", name: "ປຶ້ມລາຍຮັບ", journal_kind: 2 },
  { journal_code: "PV", name: "ປຶ້ມລາຍຈ່າຍ", journal_kind: 3 },
  { journal_code: "CJ", name: "ປຶ້ມເງິນສົດ", journal_kind: 4 },
  { journal_code: "BJ", name: "ປຶ້ມທະນາຄານ", journal_kind: 5 },
];

/** doc_code ທີ່ລະບົບເອີ້ນ: RECEIPT (ລາຍຮັບ), PAYMENT (ລາຍຈ່າຍ), JOURNAL (ບັນທຶກບັນຊີ) — journal = journal_code ຂອງປຶ້ມ */
const DOC_NUMBERINGS = [
  { doc_code: "RECEIPT", name: "ໃບຮັບເງິນ", journal: "RV", prefix: "RV" },
  { doc_code: "PAYMENT", name: "ໃບຈ່າຍເງິນ", journal: "PV", prefix: "PV" },
  { doc_code: "JOURNAL", name: "ໃບບັນທຶກບັນຊີ", journal: "GJ", prefix: "JV" },
  { doc_code: "TRANSFER", name: "ໃບໂອນເງິນ", journal: "CJ", prefix: "TF" },
];

const PAYMENT_METHODS = [
  { method_code: "CASH", name: "ເງິນສົດ", method_type: 1, require_ref: 0, sort: 1 },
  { method_code: "TRANSFER", name: "ໂອນຜ່ານທະນາຄານ", method_type: 2, require_ref: 1, sort: 2 },
  { method_code: "QR", name: "ສະແກນ QR", method_type: 3, require_ref: 1, sort: 3 },
  { method_code: "CHEQUE", name: "ເຊັກ", method_type: 4, require_ref: 1, sort: 4 },
];

/** _uuid ຕໍ່ຈາກເລກສູງສຸດຂອງທັງລະບົບ (ຄື maxid() — ທຸກບໍລິສັດໃຊ້ຕາຕະລາງດຽວກັນ); ໃຊ້ຕອນບໍລິສັດຍັງບໍ່ມີແຖວ */
const withIds = async <T extends object>(model: ModelStatic<any>, rows: T[], now: Date) => {
  const first = await maxid(model, "_uuid");
  return rows.map((row, i) => ({ _uuid: first + i, ...row, status: 1, createdAt: now, updatedAt: now }));
};

const seedAccountingSettings = async () => {
  const now = new Date();

  if ((await FiscalYear.count()) === 0) {
    const year = moment().utcOffset("+07:00").year();
    await FiscalYear.create({
      _uuid: await maxid(FiscalYear, "_uuid"), fiscal_code: String(year), fiscal_name: `ປີການເງິນ ${year}`,
      start_date: `${year}-01-01`, end_date: `${year}-12-31`, is_current: 1, status: 1, createdAt: now, updatedAt: now,
    } as any);
    console.log(`🌱 tbl_fiscal_year: ${year}`);
  }

  if ((await JournalType.count()) === 0) {
    await JournalType.bulkCreate(await withIds(JournalType, JOURNAL_TYPES, now) as any);
    console.log(`🌱 tbl_journal_type: ${JOURNAL_TYPES.length} rows`);
  }

  if ((await DocNumbering.count()) === 0) {
    const journals: any[] = await JournalType.findAll({ attributes: ["_uuid", "journal_code"], raw: true });
    const journalId = (code: string) => journals.find((j) => j.journal_code === code)?._uuid ?? null;
    const rows = DOC_NUMBERINGS.map(({ journal, ...doc }) => ({
      ...doc, journal_id: journalId(journal), sep: "-", year_format: 4, with_month: 0, digits: 5, reset_period: 1, next_number: 1,
    }));
    await DocNumbering.bulkCreate(await withIds(DocNumbering, rows, now) as any);
    console.log(`🌱 tbl_doc_numbering: ${rows.length} rows`);
  }

  if ((await PaymentMethod.count()) === 0) {
    await PaymentMethod.bulkCreate(await withIds(PaymentMethod, PAYMENT_METHODS, now) as any);
    console.log(`🌱 tbl_payment_method: ${PAYMENT_METHODS.length} rows`);
  }

  await seedTreasuryTypes();
};

/** ປະເພດຜູ້ໃຊ້ (tbl_typeuser) */
const USER_TYPES: [number, string][] = [
  [USER_TYPE.admin, "ຜູ້ດູແລລະບົບ"],
  [USER_TYPE.head, "ຫົວໜ້າສາຂາ"],
  [USER_TYPE.general, "ຜູ້ໃຊ້ທົ່ວໄປ"],
];
/** ຊື່ທີ່ seed ຮຸ່ນກ່ອນໃສ່ໄວ້ — ປ່ຽນເປັນຊື່ໃໝ່ ເທື່ອດຽວ; ຊື່ທີ່ແກ້ເອງບໍ່ແຕະ */
const OLD_TYPE_NAMES = ["ສູງສຸດ", "ທຳມະດາ", "ທົ່ວໄປ", "Admin"];

/** ປະເພດຜູ້ໃຊ້ທັງ 3 (ສ້າງອັນທີ່ຍັງບໍ່ມີ) ແລະ ແຂວງ/ເມືອງ ຂອງລາວ (ສະເພາະຕອນຕາຕະລາງຍັງຫວ່າງ) */
const seedHrDefaults = async () => {
  const now = new Date();
  for (const [id, name] of USER_TYPES) {
    const row = await TypeUser.findByPk(id);
    if (!row) {
      await TypeUser.create({ _uuid: id, names: name, status: 1, createdAt: now, updatedAt: now });
      console.log(`🌱 tbl_typeuser: ${id} ${name}`);
    } else if (OLD_TYPE_NAMES.includes(row.names) && row.names !== name) {
      await row.update({ names: name, updatedAt: now });
      console.log(`🛠️  tbl_typeuser: ${id} → ${name}`);
    }
  }
  if ((await Province.count()) === 0) {
    await Province.bulkCreate(LAO_PROVINCES.map(([_uuid, province_name, province_name_en, province_name_cn]) => (
      { _uuid, province_name, province_name_en, province_name_cn }
    )));
    console.log(`🌱 tbl_province: ${LAO_PROVINCES.length} rows`);
  } else {
    await fillForeignNames(Province, "province_name", new Map(LAO_PROVINCES.map(([id, , en, cn]) => [id, [en, cn]])));
  }
  if ((await District.count()) === 0) {
    await District.bulkCreate(LAO_DISTRICTS.map(([_uuid, province_id, district_name, district_name_en, district_name_cn]) => (
      { _uuid, province_id, district_name, district_name_en, district_name_cn }
    )));
    console.log(`🌱 tbl_district: ${LAO_DISTRICTS.length} rows`);
  } else {
    await fillForeignNames(District, "district_name", new Map(LAO_DISTRICTS.map(([id, , , en, cn]) => [id, [en, cn]])));
  }
};

/**
 * ຊື່ອັງກິດ (<field>_en) / ຈີນ (<field>_cn) ຂອງແຂວງ/ເມືອງ ທີ່ seed ກ່ອນມີຟີວນີ້ — ເຕີມສະເພາະຟີວທີ່ຍັງຫວ່າງ
 * ຂອງ _uuid ທີ່ມີໃນ laoAddress (ຊື່ທີ່ແກ້ເອງ ແລະ ແຖວທີ່ເພີ່ມເອງບໍ່ແຕະ); ເຕີມຄົບແລ້ວ = query ດຽວ ບໍ່ໄດ້ແຖວ
 */
const fillForeignNames = async (model: ModelStatic<any>, field: string, names: Map<number, [string, string]>) => {
  const en = `${field}_en`;
  const cn = `${field}_cn`;
  const empty = { [Op.or]: [null, ""] };
  const rows: any[] = await model.findAll({
    where: { _uuid: { [Op.in]: [...names.keys()] }, [Op.or]: [{ [en]: empty }, { [cn]: empty }] },
    attributes: ["_uuid", en, cn],
  });
  for (const row of rows) {
    const [nameEn, nameCn] = names.get(Number(row.get("_uuid")))!;
    await row.update({ ...(row.get(en) ? {} : { [en]: nameEn }), ...(row.get(cn) ? {} : { [cn]: nameCn }) });
  }
  if (rows.length) console.log(`🛠️  ${model.tableName}: ຊື່ອັງກິດ/ຈີນ ${rows.length} rows`);
};

/**
 * ບັນຊີ app ຂອງພະນັກງານທີ່ສ້າງກ່ອນມີ app: ເບີ 8 ຕົວເລກ → ເຕີມ 20 ທາງໜ້າ (ເບີຮູບແບບອື່ນປະໄວ້ໃຫ້ HR ແກ້),
 * ຍັງບໍ່ມີລະຫັດຜ່ານ → ລະຫັດເລີ່ມຕົ້ນ (ຕ້ອງປ່ຽນເມື່ອເຂົ້າ app)
 */
const seedEmployeeAppAccounts = async () => {
  const rows = await Employee.scope("withPassword").findAll({ attributes: ["_uuid", "phone", "app_password"] });
  let phones = 0;
  let passwords = 0;
  const hash = bcrypt.hashSync(DEFAULT_APP_PASSWORD, 10);
  for (const row of rows) {
    const patch: Record<string, unknown> = {};
    const digits = phoneDigits(row.phone);
    if (/^\d{8}$/.test(digits) && !(await Employee.count({ where: { phone: `20${digits}` } }))) {
      patch.phone = `20${digits}`;
      phones++;
    }
    if (!row.app_password) {
      Object.assign(patch, { app_password: hash, must_change_password: 1 });
      passwords++;
    }
    if (Object.keys(patch).length) await row.update(patch);
  }
  if (phones || passwords) console.log(`🛠️  tbl_employee: ${phones} ເບີ → 20XXXXXXXX, ${passwords} ລະຫັດ app ເລີ່ມຕົ້ນ`);
};

/** [ຕາຕະລາງ, ຊື່ index, ຖັນ, unique] — ລະຫັດທີ່ຫ້າມຊ້ຳພາຍໃນບໍລິສັດ ຢູ່ utils/tenantSchema (COMPANY_UNIQUES) */
const INDEXES: [string, string, string[], boolean][] = [
  // sql/create_bansi_settings.sql
  ["tbl_fiscal_year", "idx_fiscal_year_dates", ["start_date", "end_date"], false],
  ["tbl_exchange_rate", "idx_exchange_rate_currency_date", ["currencyId", "rate_date"], false],
  ["tbl_opening_balance", "uq_opening_balance_fiscal_account", ["fiscal_id", "account_id"], true],
  ["tbl_opening_balance", "idx_opening_balance_account", ["account_id"], false],
  // sql/create_tbl_account_movement.sql
  ["tbl_account_movement", "idx_account_movement_account_date", ["account_id", "movement_date"], false],
  ["tbl_account_movement", "idx_account_movement_source", ["source_type", "source_id"], false],
  // sql/create_tbl_transfer_money.sql
  ["tbl_transfer_money", "idx_tbl_transfer_money_out", ["account_outid"], false],
  ["tbl_transfer_money", "idx_tbl_transfer_money_in", ["account_inid"], false],
  ["tbl_transfer_money", "idx_tbl_transfer_money_created", ["createdAt"], false],
  // ປະຫວັດການແກ້ໄຂ — ອ່ານຕາມເດືອນ, ຕາມລາຍການ, ຕາມຜູ້ໃຊ້
  ["tbl_audit_log", "idx_tbl_audit_log_at", ["at"], false],
  ["tbl_audit_log", "idx_tbl_audit_log_entity", ["entity", "entity_id"], false],
  ["tbl_audit_log", "idx_tbl_audit_log_user", ["user_id", "at"], false],
  // sql/create_tbl_work_plan.sql
  ["tbl_work_plan", "idx_tbl_work_plan_userid", ["userid"], false],
  ["tbl_work_plan", "idx_tbl_work_plan_range", ["start_date", "end_date"], false],
  ["tbl_work_plan", "idx_tbl_work_plan_status", ["status"], false],
  // ງົບປະມານລາຍຈ່າຍ (controllers/bansi/budgetController.ts)
  ["tbl_budget", "uq_budget_fiscal_category_sub", ["fiscal_id", "category_id", "sub_category_id"], true],
  ["tbl_budget_month", "uq_budget_month_period", ["budget_id", "period"], true],
  // ຂໍ້ມູນພື້ນຖານ (HR) — controllers/hr/*
  ["tbl_district", "idx_district_province", ["province_id"], false],
  ["tbl_employee", "idx_employee_department", ["department_id"], false],
  ["tbl_employee", "uq_employee_phone", ["phone"], true],
  ["tbl_employee_document", "idx_employee_document_employee", ["employee_id"], false],
  ["tbl_users", "uq_users_employee", ["employee_id"], true],
  // ການເຂົ້າ-ອອກວຽກ ແລະ ເງິນເດືອນ — controllers/hr/attendanceController.ts, payrollController.ts
  ["tbl_attendance", "uq_attendance_employee_date", ["employee_id", "work_date"], true],
  ["tbl_attendance", "idx_attendance_date", ["work_date"], false],
  // ກະເຮັດວຽກ — 1 ແຖວ ຕໍ່ ຄົນ ຕໍ່ ມື້ (controllers/hr/shiftController.ts)
  ["tbl_shift_roster", "uq_shift_roster_employee_date", ["employee_id", "work_date"], true],
  ["tbl_shift_roster", "idx_shift_roster_date", ["work_date"], false],
  // ກະເພີ່ມ (2 ກະໃນມື້ດຽວ) — 1 ແຖວ ຕໍ່ ຄົນ ຕໍ່ ມື້
  ["tbl_shift_extra", "uq_shift_extra_employee_date", ["employee_id", "work_date"], true],
  ["tbl_shift_extra", "idx_shift_extra_date", ["work_date"], false],
  ["tbl_overtime", "idx_overtime_date", ["work_date", "employee_id"], false],
  ["tbl_payroll_line", "uq_payroll_line_employee", ["payroll_id", "employee_id"], true],
  // ມອບໝາຍວຽກ (controllers/hr/taskController.ts)
  ["tbl_task", "idx_task_archived_status", ["archived", "status"], false],
  ["tbl_task_assignee", "uq_task_assignee", ["task_id", "employee_id"], true],
  ["tbl_task_assignee", "idx_task_assignee_employee", ["employee_id"], false],
  ["tbl_task_item", "idx_task_item_task", ["task_id"], false],
  ["tbl_task_star", "uq_task_star", ["user_id", "task_id"], true],
  ["tbl_task_file", "idx_task_file_task", ["task_id"], false],
  ["tbl_task_comment", "idx_task_comment_task", ["task_id"], false],
  ["tbl_task_log", "idx_task_log_task", ["task_id"], false],
  ["tbl_finance_subcategory", "idx_finance_sub_category", ["category_id"], false],
  // ຂໍ້ມູນ ແລະ ຄຳຂໍຂອງພະນັກງານ — ອ່ານຕາມຄົນ (app ພະນັກງານ, ການອະນຸມັດ, ສິດລາພັກ, ສະລິບເງິນເດືອນ, ແຈ້ງເຕືອນ) (2026-12)
  ["tbl_leave_request", "idx_leave_request_employee", ["employee_id", "start_date"], false],
  ["tbl_leave_request", "idx_leave_request_lead", ["lead_id"], false],
  ["tbl_attendance_request", "idx_attendance_request_employee", ["employee_id", "work_date"], false],
  ["tbl_salary_advance", "idx_salary_advance_employee", ["employee_id", "status"], false],
  ["tbl_salary_advance_repayment", "idx_salary_advance_repayment_advance", ["advance_id"], false],
  ["tbl_salary_advance_repayment", "idx_salary_advance_repayment_payroll", ["payroll_id"], false],
  ["tbl_employee_movement", "idx_employee_movement_employee", ["employee_id", "effective_date"], false],
  ["tbl_resignation", "idx_resignation_employee", ["employee_id", "last_day"], false],
  ["tbl_resignation", "idx_resignation_status_day", ["status", "last_day"], false],
  ["tbl_appraisal", "idx_appraisal_reviewer_status", ["reviewer_employee_id", "status"], false],
  ["tbl_appraisal", "idx_appraisal_employee", ["employee_id", "status"], false],
  // ການປະຊຸມ (controllers/hr/meetingController.ts)
  ["tbl_meeting", "idx_meeting_room_date", ["room_id", "meeting_date"], false],
  ["tbl_meeting", "idx_meeting_series", ["series_id", "meeting_date"], false],
  ["tbl_meeting_person", "uq_meeting_person", ["meeting_id", "employee_id"], true],
  ["tbl_meeting_person", "idx_meeting_person_employee", ["employee_id"], false],
  ["tbl_meeting_guest", "idx_meeting_guest_meeting", ["meeting_id"], false],
  ["tbl_meeting_agenda", "idx_meeting_agenda_meeting", ["meeting_id"], false],
  ["tbl_meeting_note", "idx_meeting_note_meeting", ["meeting_id"], false],
  ["tbl_meeting_action", "idx_meeting_action_meeting", ["meeting_id"], false],
  ["tbl_meeting_file", "idx_meeting_file_meeting", ["meeting_id"], false],
  ["tbl_meeting_log", "idx_meeting_log_meeting", ["meeting_id"], false],
  ["tbl_payroll_line", "idx_payroll_line_employee", ["employee_id"], false],
  ["tbl_notification", "idx_notification_employee", ["employee_id", "createdAt"], false],
  ["tbl_task", "idx_task_assigned_by", ["assigned_by_employee_id"], false],
  ["tbl_crm_follower", "uq_crm_follower", ["quote_id", "employee_id"], true],
  ["tbl_crm_follower", "idx_crm_follower_employee", ["employee_id"], false],
  ["tbl_crm_activity", "idx_crm_activity_quote", ["quote_id", "happened_at"], false],
  // CRM: ເສັ້ນທາງຂອງໃບ ແລະ ທີມຂາຍ (2026-12-19)
  ["tbl_crm_stage_log", "idx_crm_stage_log_quote", ["quote_id", "left_at"], false],
  ["tbl_crm_stage", "idx_crm_stage_project", ["project_id", "sort_order"], false],
  ["tbl_crm_quote", "idx_crm_quote_stage", ["project_id", "stage_id"], false],
  ["tbl_crm_quote_file", "idx_crm_quote_file_quote", ["quote_id", "createdAt"], false],
  ["tbl_crm_team_member", "uq_crm_team_member", ["team_id", "employee_id"], true],
  ["tbl_crm_team_member", "idx_crm_team_member_employee", ["employee_id"], false],
  ["tbl_crm_quote", "idx_crm_quote_team", ["team_id", "status"], false],
  // ຊັບສິນທີ່ເບີກໃຫ້ພະນັກງານ: ໃຜຖືຫຍັງຢູ່ / ຫັກເງິນເດືອນຂອງເດືອນ
  ["tbl_asset_issue", "idx_asset_issue_employee", ["employee_id", "status"], false],
  ["tbl_asset_issue", "idx_asset_issue_item", ["item_id", "status"], false],
  ["tbl_asset_issue", "idx_asset_issue_deduct", ["deduct_period", "employee_id"], false],
  ["tbl_asset_request", "idx_asset_request_employee", ["employee_id", "status"], false],
  // ສະເໜີງົບ: ໃບຂອງຂ້ອຍ, ໃບທີ່ລໍ, ລາຍການ / ໄຟລ໌ / ເສັ້ນທາງຂອງໃບ
  ["tbl_budget_request", "idx_budget_request_employee", ["employee_id", "status"], false],
  ["tbl_budget_request", "idx_budget_request_status", ["status", "submittedAt"], false],
  ["tbl_budget_request_item", "idx_budget_request_item_request", ["request_id"], false],
  ["tbl_budget_request_file", "idx_budget_request_file_request", ["request_id"], false],
  ["tbl_budget_request_log", "idx_budget_request_log_request", ["request_id"], false],
  // ຄຳຂໍ OT / ແລກກະ ຈາກ app
  ["tbl_overtime_request", "idx_overtime_request_employee", ["employee_id", "work_date"], false],
  ["tbl_overtime_request", "idx_overtime_request_status", ["status", "lead_id"], false],
  ["tbl_shift_swap", "idx_shift_swap_employee", ["employee_id", "work_date"], false],
  ["tbl_shift_swap", "idx_shift_swap_partner", ["partner_id", "work_date"], false],
  // ລາຍໄດ້ເພີ່ມ: 1 ຄົນ + 1 ເດືອນ + 1 ລາຍການ = 1 ແຖວ (_uuid ຂອງພະນັກງານບໍ່ຊ້ຳກັນຂ້າມບໍລິສັດ)
  ["tbl_extra_pay", "uq_extra_pay_employee_month_item", ["employee_id", "period", "item_id"], true],
];

/** [ຕາຕະລາງ, ຊື່ constraint, ຖັນ, ຕາຕະລາງປາຍທາງ, ຖັນປາຍທາງ] — sql/fix_tbl_transfer_money_fk.sql */
const FOREIGN_KEYS: [string, string, string, string, string][] = [
  ["tbl_transfer_money", "tbl_transfer_money_ibfk_1", "account_outid", "tbl_treasury_account", "_uuid"],
  ["tbl_transfer_money", "tbl_transfer_money_ibfk_2", "account_inid", "tbl_treasury_account", "_uuid"],
];

const count = async (sql: string, replacements: Record<string, string>) => {
  const [row] = await sequelize.query<{ n: number }>(sql, { type: QueryTypes.SELECT, replacements });
  return Number(row?.n) || 0;
};

/** ໂຄງສ້າງ DB ທີ່ອ່ານໄວ້ເທື່ອດຽວ (schemaInfo) — ຕາຕະລາງ + index ຂອງທຸກຕາຕະລາງ */
type Schema = { tables: Map<string, string>; indexes: Map<string, Map<string, IndexInfo>> };
const hasTable = (schema: Schema, table: string) => schema.tables.has(table.toLowerCase());

const ensureIndexes = async (schema: Schema) => {
  for (const [table, name, columns, unique] of INDEXES) {
    if (!hasTable(schema, table)) continue;
    const indexes = indexesOfTable(schema.indexes, table);
    if (indexes.has(name)) continue;
    // ສ້າງບໍ່ໄດ້ = ບັນທຶກ log ແລ້ວເຮັດອັນອື່ນຕໍ່ (index ອັນດຽວບໍ່ໃຫ້ຢຸດການຕັ້ງຄ່າທີ່ເຫຼືອ)
    try {
      await sequelize.query(`CREATE ${unique ? "UNIQUE " : ""}INDEX \`${name}\` ON \`${table}\` (${columns.map((c) => `\`${c}\``).join(", ")})`);
      indexes.set(name, { unique, columns });
      console.log(`🛠️  ${table}: index ${name}`);
    } catch (error) {
      console.error(`❌ ${table}: index ${name}:`, (error as any)?.parent?.sqlMessage ?? error);
    }
  }
};

/** [ຕາຕະລາງ, ຊື່ index] ທີ່ຖືກແທນແລ້ວ — ລຶບຫຼັງສ້າງອັນໃໝ່ (ເຊັ່ນ ງົບແຍກຕາມປະເພດຍ່ອຍ ແທນ unique ປີ + ປະເພດ) */
const OBSOLETE_INDEXES: [string, string][] = [
  ["tbl_budget", "uq_budget_fiscal_category"],
];

const dropObsoleteIndexes = async (schema: Schema) => {
  for (const [table, name] of OBSOLETE_INDEXES) {
    if (!hasTable(schema, table)) continue;
    const indexes = indexesOfTable(schema.indexes, table);
    if (!indexes.has(name)) continue;
    await sequelize.query(`DROP INDEX \`${name}\` ON \`${table}\``);
    indexes.delete(name);
    console.log(`🛠️  ${table}: drop index ${name}`);
  }
};

const ensureForeignKeys = async (schema: Schema) => {
  for (const [table, name, column, refTable, refColumn] of FOREIGN_KEYS) {
    if (!hasTable(schema, table) || !hasTable(schema, refTable)) continue;
    if (await count(
      "SELECT COUNT(*) AS n FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = :table AND constraint_name = :name",
      { table, name }
    )) continue;
    await sequelize.query(
      `ALTER TABLE \`${table}\` ADD CONSTRAINT \`${name}\` FOREIGN KEY (\`${column}\`) REFERENCES \`${refTable}\` (\`${refColumn}\`) ON DELETE RESTRICT ON UPDATE CASCADE`
    );
    console.log(`🛠️  ${table}: foreign key ${name}`);
  }
};

const CURRENCIES = [
  { name: "LAK", laos: "ກີບ", genus: "₭", icon: "flag-LA" },
  { name: "THB", laos: "ບາດ", genus: "฿", icon: "flag-TH" },
  { name: "USD", laos: "ໂດລາ", genus: "$", icon: "flag-US" },
  { name: "CNY", laos: "ຢວນ", genus: "¥", icon: "flag-CN" },
];

const ACCOUNT_MENUS = [
  { name_la: "ບັນທຶກບັນຊີປະຈຳວັນ", name_en: "Journal Entries", name_cn: "日记账", icons: "fa-solid fa-pen-to-square", path: "/account/journal" },
  { name_la: "ຜັງບັນຊີ", name_en: "Chart of Accounts", name_cn: "会计科目表", icons: "fa-solid fa-sitemap", path: "/account/chart" },
  { name_la: "ປຶ້ມບັນຊີໃຫຍ່", name_en: "General Ledger", name_cn: "总分类账", icons: "fa-solid fa-book", path: "/account/ledger" },
  { name_la: "ເງິນສົດ ແລະ ທະນາຄານ", name_en: "Cash & Bank", name_cn: "现金与银行", icons: "fa-solid fa-building-columns", path: "/account/cash-bank" },
  { name_la: "ລູກໜີ້", name_en: "Receivables", name_cn: "应收账款", icons: "fa-solid fa-hand-holding-dollar", path: "/account/receivable" },
  { name_la: "ເຈົ້າໜີ້", name_en: "Payables", name_cn: "应付账款", icons: "fa-solid fa-file-invoice-dollar", path: "/account/payable" },
  { name_la: "ງົບທົດລອງ", name_en: "Trial Balance", name_cn: "试算平衡表", icons: "fa-solid fa-scale-balanced", path: "/account/trial-balance" },
  { name_la: "ລາຍງານການເງິນ", name_en: "Financial Statements", name_cn: "财务报表", icons: "fa-solid fa-chart-pie", path: "/account/statements" },
  { name_la: "ງົບປະມານ", name_en: "Budget", name_cn: "预算", icons: "fa-solid fa-bullseye", path: "/account/budget" },
  { name_la: "ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ", name_en: "Master Data (HR)", name_cn: "基础资料（人事）", icons: "fa-solid fa-users-gear", path: "/hr" },
  { name_la: "ການເຂົ້າ-ອອກວຽກ", name_en: "Attendance", name_cn: "考勤", icons: "fa-solid fa-user-clock", path: "/hr/attendance" },
  { name_la: "ເງິນເດືອນ", name_en: "Payroll", name_cn: "工资", icons: "fa-solid fa-money-check-dollar", path: "/hr/payroll" },
  // ແຍກອອກຈາກໜ້າຕ່າງ ຕັ້ງຄ່າຂໍ້ມູນພື້ນຖານ (2026-10-13) — DB ທີ່ມີເມນູແລ້ວ ໄດ້ແຖວນີ້ຕໍ່ທ້າຍ (ລຳດັບ _uuid)
  { name_la: "ພະນັກງານ", name_en: "Employees", name_cn: "员工", icons: "fa-solid fa-id-card", path: "/hr/employees" },
  // ມອບໝາຍວຽກ (2026-11-04) — ເພີ່ມຕໍ່ທ້າຍໃນ DB ທີ່ມີເມນູແລ້ວ
  { name_la: "ມອບໝາຍວຽກ", name_en: "Task Assignment", name_cn: "任务分配", icons: "fa-solid fa-list-check", path: "/hr/tasks" },
  { name_la: "ປະຕິທິນ", name_en: "Calendar", name_cn: "日历", icons: "fa-solid fa-calendar-days", path: "/calendar" },
  { name_la: "ຕັ້ງຄ່າບັນຊີ", name_en: "Accounting Settings", name_cn: "会计设置", icons: "fa-solid fa-gears", path: "/account/setting" },
  // ມາດຕະຖານບັນຊີລາວ (2026-11-13) — ຊັບສົມບັດຄົງທີ່ (ປິດໄດ້ຢູ່ ຕັ້ງຄ່າບັນຊີ → ຕັ້ງຄ່າທົ່ວໄປ) ແລະ ວຽກທ້າຍເດືອນ/ທ້າຍປີ
  { name_la: "ຊັບສົມບັດຄົງທີ່", name_en: "Fixed Assets", name_cn: "固定资产", icons: "fa-solid fa-building", path: "/account/fixed-assets" },
  { name_la: "ປິດງວດບັນຊີ", name_en: "Period Closing", name_cn: "期末结账", icons: "fa-solid fa-clipboard-check", path: "/account/closing" },
  // ເງິນກູ້ (2026-11-25) — ເງິນກູ້ຢືມ / ເງິນໃຫ້ກູ້, ຕາຕະລາງຜ່ອນ, ດອກເບ້ຍຄ້າງ
  { name_la: "ເງິນກູ້", name_en: "Loans", name_cn: "借贷款", icons: "fa-solid fa-sack-dollar", path: "/account/loans" },
  // ລະບົບສິນເຊື່ອ (2026-11-26) — ຂຶ້ນສະເພາະບໍລິສັດທີ່ເປີດ use_credit
  { name_la: "ລູກຄ້າສິນເຊື່ອ", name_en: "Borrowers", name_cn: "借款客户", icons: "fa-solid fa-address-card", path: "/credit/customers" },
  { name_la: "ສັນຍາສິນເຊື່ອ", name_en: "Credit contracts", name_cn: "信贷合同", icons: "fa-solid fa-file-signature", path: "/credit/contracts" },
  { name_la: "ຕັ້ງຄ່າສິນເຊື່ອ", name_en: "Credit settings", name_cn: "信贷设置", icons: "fa-solid fa-sliders", path: "/credit/settings" },
  // ການເຄື່ອນໄຫວພະນັກງານ (2026-11-30) — ເລື່ອນຕຳແໜ່ງ, ຍ້າຍ, ປັບເງິນເດືອນ (ມີຜູ້ອະນຸມັດ)
  { name_la: "ການເຄື່ອນໄຫວພະນັກງານ", name_en: "Employee movements", name_cn: "人事异动", icons: "fa-solid fa-right-left", path: "/hr/movements" },
  // ລະບົບສິນເຊື່ອ — ແຕ່ລະສ່ວນເປັນເມນູຂອງຕົນເອງ (ໃຫ້ສິດແຍກຕາມຜູ້ໃຊ້ໄດ້: ພະນັກງານເກັບເງິນ ເຫັນແຕ່ ຕິດຕາມໜີ້ …)
  { name_la: "ພາບລວມສິນເຊື່ອ", name_en: "Credit overview", name_cn: "信贷概览", icons: "fa-solid fa-chart-pie", path: "/credit/overview" },
  { name_la: "ຄຳຮ້ອງຂໍກູ້", name_en: "Loan applications", name_cn: "贷款申请", icons: "fa-solid fa-file-pen", path: "/credit/applications" },
  { name_la: "ຕິດຕາມໜີ້ ແລະ ຮັບຊຳລະ", name_en: "Collections", name_cn: "催收与收款", icons: "fa-solid fa-phone-volume", path: "/credit/collections" },
  { name_la: "ຈັດຊັ້ນໜີ້ ແລະ ເງິນແຮ", name_en: "Classification & provisions", name_cn: "分类与拨备", icons: "fa-solid fa-layer-group", path: "/credit/classification" },
  { name_la: "ລາຍງານສິນເຊື່ອ", name_en: "Credit reports", name_cn: "信贷报表", icons: "fa-solid fa-chart-column", path: "/credit/reports" },
  // CRM (2026-12-10) — ໃບສະເໜີລາຄາ ແລະ ການຕິດຕາມລູກຄ້າ
  { name_la: "ໃບສະເໜີລາຄາ", name_en: "Quotations", name_cn: "报价单", icons: "fa-solid fa-file-signature", path: "/crm/quotations" },
  // ການລາອອກ (2026-12-18) — ຄຳຂໍຈາກ app / HR ບັນທຶກ, ເງິນຊົດເຊີຍ, ຈ່າຍຄືນມື້ລາ (ມີຜູ້ອະນຸມັດ)
  { name_la: "ການລາອອກ", name_en: "Resignations", name_cn: "离职", icons: "fa-solid fa-door-open", path: "/hr/resignations" },
  { name_la: "ຊັບສິນ / ອຸປະກອນ", name_en: "Assets & equipment", name_cn: "资产设备", icons: "fa-solid fa-laptop", path: "/hr/assets" },
  // ການປະເມີນຜົນງານ (2026-12-18) — ຮອບປະເມີນ, AI ວິເຄາະຂໍ້ມູນຈິງ, ຫົວໜ້າໃຫ້ຄະແນນ → HR ຢືນຢັນ
  { name_la: "ປະເມີນຜົນງານ", name_en: "Performance appraisal", name_cn: "绩效考核", icons: "fa-solid fa-ranking-star", path: "/hr/appraisals" },
  // ການປະຊຸມ (2026-12-19) — ນັດປະຊຸມ, ຫ້ອງປະຊຸມ, ການເຂົ້າ, ບົດບັນທຶກ → ປະທານອະນຸມັດ, ວຽກເຂົ້າກະດານມອບໝາຍວຽກ
  { name_la: "ການປະຊຸມ", name_en: "Meetings", name_cn: "会议", icons: "fa-solid fa-people-arrows", path: "/hr/meetings" },
  // ສະເໜີງົບ (2026-12-30) — ຫົວໜ້າວາງແຜນ + ລວມລາຍການ, ປະທານອະນຸມັດ, ບັນຊີຈ່າຍ, ສະຫຼຸບການໃຊ້
  { name_la: "ສະເໜີງົບ", name_en: "Budget requests", name_cn: "预算申请", icons: "fa-solid fa-hand-holding-dollar", path: "/hr/budget-requests" },
];

/**
 * ສ່ວນກາງຂອງລະບົບ (ເອີ້ນເທື່ອດຽວຕອນເປີດ server, ບໍ່ມີບໍລິສັດໃນ context): index, ສະກຸນເງິນ, ລະດັບຜູ້ໃຊ້,
 * ແຂວງ/ເມືອງ, ລາຍການສະຫວັດດີການເລີ່ມຕົ້ນ (ຕອນຍັງຫວ່າງ), ບັນຊີ app ຂອງພະນັກງານເກົ່າ (ທຸກບໍລິສັດ)
 */
export const seedDefaults = async () => {
  // ຕາຕະລາງ ແລະ index ທັງ DB ອ່ານເທື່ອດຽວ (ແທນ 2 query ຕໍ່ index)
  const [tables, indexes] = await Promise.all([tablesInDb(), indexesInDb()]);
  const schema: Schema = { tables, indexes };
  await ensureIndexes(schema);
  await dropObsoleteIndexes(schema);
  await ensureForeignKeys(schema);

  if ((await Currency.count()) === 0) {
    const now = new Date();
    await Currency.bulkCreate(CURRENCIES.map((c) => ({ ...c, createdAt: now, updatedAt: now })) as any);
    console.log(`🌱 tbl_currency: ${CURRENCIES.length} rows`);
  }
  await seedHrDefaults();
  await seedWelfareItems();
  await seedEmployeeAppAccounts();
  await seedPackages();
};

/**
 * ຂອງແຕ່ລະບໍລິສັດ — ເອີ້ນພາຍໃນ runAsCompany (ຕອນເປີດ server ວົນທຸກບໍລິສັດ, ແລະ ຕອນສ້າງບໍລິສັດໃໝ່):
 * ເມນູ desktop (ລະຫັດລັອກເມນູແຍກຕາມບໍລິສັດ), ຕັ້ງຄ່າບັນຊີເລີ່ມຕົ້ນ, ຕົວເລືອກ HR, ທັກສະ
 */
export const seedCompanyDefaults = async () => {

  const existing = await MainMenu.findAll({
    where: { types: 2, path: { [Op.in]: ACCOUNT_MENUS.map((m) => m.path) } },
    attributes: ["path"],
    raw: true,
  });
  const have = new Set(existing.map((m) => m.path));
  const missing = ACCOUNT_MENUS.filter((m) => !have.has(m.path));
  if (missing.length) {
    const now = new Date();
    // ລຽງຕາມ ACCOUNT_MENUS ເພາະໜ້າເວັບລຽງເມນູຕາມ _uuid
    for (const menu of missing) {
      await MainMenu.create({ ...menu, types: 2, password: null, status: 1, createdAt: now, updatedAt: now });
    }
    console.log(`🌱 tbl_main_menu: ${missing.length} account menus`);
  }
  // ຊື່ເກົ່າ "ຄຳຮ້ອງ ແລະ ສັນຍາ" → "ສັນຍາສິນເຊື່ອ" (ຄຳຮ້ອງແຍກເປັນເມນູຂອງຕົນເອງແລ້ວ) — ສະເພາະເມື່ອຍັງເປັນຊື່ເດີມ
  await MainMenu.update({ name_la: "ສັນຍາສິນເຊື່ອ", name_en: "Credit contracts", name_cn: "信贷合同" } as any,
    { where: { types: 2, path: "/credit/contracts", name_la: "ຄຳຮ້ອງ ແລະ ສັນຍາ" } });
  // ເມນູ "ພາບລວມ CRM" ຖືກຖອນ (2026-12-20) — ຊ້ຳກັບແທັບ ລາຍງານການຂາຍ ໃນໜ້າຕ່າງ ໃບສະເໜີລາຄາ (_uuid ເກົ່າໃນ menu_access ຖືກຂ້າມເອງ)
  const dropped = await MainMenu.destroy({ where: { types: 2, path: "/crm/overview" } });
  if (dropped) console.log(`🧹 tbl_main_menu: removed ${dropped} CRM overview menu`);

  await seedAccountingSettings();
  // ລະຫັດບັນຊີເງິນຄັງທີ່ຍັງຫວ່າງ — ຂອງແຕ່ລະບໍລິສັດ (seedHrDefaults ເປັນຂອງກາງ ຢູ່ seedDefaults)
  await ensureTreasuryAccountCodes();
  await seedHrOptions();
  await seedSkills();
  // ຄູ່ຄ້າທີ່ມີຜູ້ຕິດຕໍ່ຊື່ດຽວ (contact_person) → ຄົນທຳອິດຂອງລາຍຊື່ຜູ້ຕິດຕໍ່
  const contacts = await backfillContacts();
  if (contacts) console.log(`🌱 tbl_partner_contact: ${contacts} contacts`);
  // CRM: ໃບທີ່ສ້າງກ່ອນມີເສັ້ນທາງ (tbl_crm_stage_log) → ສ້າງຈາກປະຫວັດການຕິດຕາມ (ເທື່ອດຽວຕໍ່ໃບ)
  const backfilled = await backfillStageLogs();
  if (backfilled) console.log(`🌱 tbl_crm_stage_log: ${backfilled} quotes`);
  // CRM: ໂປຣເຈັກທົ່ວໄປ + ຂັ້ນຕອນ, ປະເພດເອກະສານ ຂອງບໍລິສັດ; ໃບທີ່ມີກ່ອນແລ້ວ → ໂປຣເຈັກທົ່ວໄປ (ຕ້ອງຫຼັງ backfillStageLogs)
  const inProject = await backfillProjects();
  if (inProject) console.log(`🌱 tbl_crm_project: ${inProject} quotes → default project`);
  await backfillDocTypes();
  // CRM: ໄຟລ໌ Excel ຂອງລຸ້ນເກົ່າ (tbl_crm_quote.file_name) → ລາຍການໄຟລ໌ຂອງໃບ
  const oldFiles = await backfillCrmFiles();
  if (oldFiles) console.log(`🌱 tbl_crm_quote_file: ${oldFiles} files`);
};
