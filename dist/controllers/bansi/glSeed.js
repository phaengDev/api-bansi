"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedGlCompany = exports.seedGlDefaults = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../../config/database"));
const chartAccount_1 = __importDefault(require("../../models/chartAccount"));
const glMapping_1 = __importDefault(require("../../models/glMapping"));
const loanCredit_1 = require("../../models/loanCredit");
const schemaInfo_1 = require("../../utils/schemaInfo");
const chartStandard_1 = require("./chartStandard");
const financeSeed_1 = require("./financeSeed");
/**
 * ເອີ້ນຫຼັງ runAutoSync (App.ts) — ຕາຕະລາງບັນຊີຄູ່/ລູກໜີ້-ເຈົ້າໜີ້ ຖືກສ້າງດ້ວຍ autoSync ແຕ່ autoSync ບໍ່ສ້າງ index
 * ແລະ ບໍ່ໃສ່ຂໍ້ມູນ. ຢູ່ນີ້ໃສ່ສະເພາະສິ່ງທີ່ຍັງບໍ່ມີ (ແລ່ນທຸກເທື່ອທີ່ເປີດ server ກໍ່ບໍ່ທັບຂອງເກົ່າ):
 * - index ຂອງ sql/create_gl_accounting.sql ແລະ sql/create_gl_ar_ap.sql
 * - ຜັງບັນຊີມາດຕະຖານລາວ 7 ໝວດ (laoStandardChart.ts, 501 ບັນຊີ) ເມື່ອຜັງຂອງບໍລິສັດຍັງຫວ່າງ
 * - ບົດບາດຂອງລະບົບ → ບັນຊີຕາມປື້ນ (ບົດບາດທີ່ຍັງບໍ່ໄດ້ຜູກ)
 * - ປະເພດລາຍຮັບ-ລາຍຈ່າຍ + ລາຍການຍ່ອຍ ທີ່ຜູກບັນຊີແລ້ວ (financeSeed.ts) ເມື່ອບໍລິສັດຍັງບໍ່ມີຈັກປະເພດ
 * ຖ້າບໍ່ມີຜັງບັນຊີ ແລະ ບົດບາດ, ການບັນທຶກລາຍຮັບ-ລາຍຈ່າຍ ຈະລົງບັນຊີບໍ່ໄດ້
 */
/** ບົດບາດ → ລະຫັດໃນຜັງມາດຕະຖານລາວ (ບັນຊີລົງລາຍການ); ນັກບັນຊີປ່ຽນໄດ້ໃນ ຕັ້ງຄ່າບັນຊີ → ຜູກບັນຊີ */
const ROLE_CODES = {
    DEFAULT_CASH: "1011",
    DEFAULT_BANK: "1021",
    AR: "1213",
    VAT_INPUT: "166",
    AP: "402",
    VAT_OUTPUT: "432",
    RETAINED_EARNINGS: "321",
    OPENING_EQUITY: "321",
    DEFAULT_REVENUE: "708",
    FX_GAIN: "763",
    DEFAULT_EXPENSE: "658",
    FX_LOSS: "663",
    SALARY_EXPENSE: "631",
    SSO_EXPENSE: "635",
    SSO_PAYABLE: "4221",
    SALARY_PAYABLE: "4201",
    PIT_PAYABLE: "430",
    PAYROLL_DEDUCTION: "1601",
    EMPLOYEE_ADVANCE: "1601",
    ACCUM_DEPRECIATION: "2841",
    DEPRECIATION_EXPENSE: "682",
    ASSET_DISPOSAL_LOSS: "652",
    INCOME_TAX_EXPENSE: "691",
    PROFIT_TAX_PAYABLE: "431",
    WHT_PAYABLE: "430",
    LOAN_PAYABLE: "473",
    LOAN_RECEIVABLE: "1111",
    INTEREST_EXPENSE: "661",
    INTEREST_INCOME: "7612",
    INTEREST_PAYABLE: "417",
    INTEREST_RECEIVABLE: "1118",
    LOAN_FEE_EXPENSE: "627",
    LOAN_FEE_INCOME: "758",
    CREDIT_FEE_INCOME: "768",
    CREDIT_PENALTY_INCOME: "758",
    LOAN_RECOVERY_INCOME: "787",
    LOAN_PROVISION_EXPENSE: "687",
    LOAN_ALLOWANCE: "1191",
};
/** [ຕາຕະລາງ, ຊື່ index, ຖັນ, unique] — ຄືກັບໄຟລ໌ SQL */
const INDEXES = [
    ["tbl_chart_account", "idx_chart_account_parent", ["parent_id"], false],
    ["tbl_journal_entry", "idx_journal_entry_date", ["entry_date"], false],
    ["tbl_journal_entry", "idx_journal_entry_source", ["source_type", "source_id"], false],
    ["tbl_journal_line", "idx_journal_line_entry", ["entry_id"], false],
    ["tbl_journal_line", "idx_journal_line_account", ["account_id"], false],
    ["tbl_partner_contact", "idx_partner_contact_partner", ["partner_id"], false],
    ["tbl_partner_doc", "idx_partner_doc_partner", ["doc_kind", "partner_id"], false],
    ["tbl_partner_doc", "idx_partner_doc_due", ["doc_kind", "status", "due_date"], false],
    ["tbl_partner_doc_line", "idx_partner_doc_line_doc", ["doc_id"], false],
    ["tbl_partner_payment", "idx_partner_payment_partner", ["pay_kind", "partner_id"], false],
    ["tbl_partner_payment", "idx_partner_payment_date", ["pay_date"], false],
    ["tbl_partner_allocation", "idx_partner_allocation_payment", ["payment_id"], false],
    ["tbl_partner_allocation", "idx_partner_allocation_doc", ["doc_id"], false],
    // ລະບົບສິນເຊື່ອ — ຄື sql/credit_system.sql (ລະຫັດທີ່ຫ້າມຊ້ຳ ຢູ່ COMPANY_UNIQUES ຂອງ tenantSchema — ຫ້າມຊ້ຳພາຍໃນບໍລິສັດ)
    ["tbl_loan_customer", "idx_loan_customer_id_no", ["id_no"], false],
    ["tbl_loan_customer", "idx_loan_customer_phone", ["phone"], false],
    ["tbl_loan_application", "idx_loan_application_customer", ["customer_id"], false],
    ["tbl_loan_application", "idx_loan_application_status", ["status"], false],
    ["tbl_loan_approval", "idx_loan_approval_application", ["application_id"], false],
    ["tbl_loan_guarantor", "idx_loan_guarantor_application", ["application_id"], false],
    ["tbl_loan_guarantor", "idx_loan_guarantor_loan", ["loan_id"], false],
    ["tbl_loan_collateral", "idx_loan_collateral_application", ["application_id"], false],
    ["tbl_loan_collateral", "idx_loan_collateral_loan", ["loan_id"], false],
    ["tbl_loan_collateral", "idx_loan_collateral_doc", ["document_no"], false],
    ["tbl_loan_document", "idx_loan_document_owner", ["owner_type", "owner_id"], false],
    ["tbl_loan_penalty", "idx_loan_penalty_loan", ["loan_id", "installment_no"], false],
    ["tbl_loan_classification", "uq_loan_classification", ["period", "loan_id"], true],
    ["tbl_loan_classification", "idx_loan_classification_class", ["period", "loan_class"], false],
    ["tbl_loan_restructure", "idx_loan_restructure_loan", ["loan_id"], false],
    ["tbl_loan_writeoff", "idx_loan_writeoff_loan", ["loan_id"], false],
    ["tbl_loan_collection", "idx_loan_collection_loan", ["loan_id"], false],
    ["tbl_loan_collection", "idx_loan_collection_promise", ["promise_date"], false],
    ["tbl_loan_notice", "idx_loan_notice_loan", ["loan_id", "installment_no", "notice_type"], false],
    // ເງິນກູ້ / ສັນຍາສິນເຊື່ອ — ຕາຕະລາງຜ່ອນ, ການຊຳລະ, ດອກເບ້ຍຄ້າງ ອ່ານຕາມສັນຍາ; ສັນຍາຂອງລູກຄ້າ (2026-12)
    ["tbl_loan", "idx_loan_customer", ["customer_id"], false],
    ["tbl_loan_installment", "idx_loan_installment_loan", ["loan_id", "no"], false],
    ["tbl_loan_payment", "idx_loan_payment_loan", ["loan_id", "pay_date"], false],
    ["tbl_loan_accrual", "idx_loan_accrual_loan", ["loan_id", "period"], false],
];
const ensureIndexes = async () => {
    // ຕາຕະລາງ ແລະ index ທັງ DB ອ່ານເທື່ອດຽວ (ແທນ 2 query ຕໍ່ index)
    const [tables, allIndexes] = await Promise.all([(0, schemaInfo_1.tablesInDb)(), (0, schemaInfo_1.indexesInDb)()]);
    for (const [table, name, columns, unique] of INDEXES) {
        const indexes = (0, schemaInfo_1.indexesOfTable)(allIndexes, table);
        if (indexes.has(name))
            continue;
        if (!tables.has(table.toLowerCase()))
            continue;
        // ສ້າງບໍ່ໄດ້ = ບັນທຶກ log ແລ້ວເຮັດອັນອື່ນຕໍ່ (index ອັນດຽວບໍ່ໃຫ້ຢຸດການຕັ້ງຄ່າທີ່ເຫຼືອ)
        try {
            await database_1.default.query(`CREATE ${unique ? "UNIQUE " : ""}INDEX \`${name}\` ON \`${table}\` (${columns.map((c) => `\`${c}\``).join(", ")})`);
            indexes.set(name, { unique, columns });
            console.log(`🛠️  ${table}: index ${name}`);
        }
        catch (error) {
            console.error(`❌ ${table}: index ${name}:`, error?.parent?.sqlMessage ?? error);
        }
    }
};
/** index ຂອງບັນຊີຄູ່ (ສ່ວນກາງ — ເອີ້ນເທື່ອດຽວຕອນເປີດ server) */
const seedGlDefaults = async () => {
    await ensureIndexes();
};
exports.seedGlDefaults = seedGlDefaults;
/** ຜັງບັນຊີມາດຕະຖານລາວ + ບົດບາດ ຂອງບໍລິສັດ (ເອີ້ນພາຍໃນ runAsCompany) — ຜັງໃສ່ສະເພາະບໍລິສັດທີ່ຍັງບໍ່ມີບັນຊີຈັກອັນ */
const seedGlCompany = async () => {
    if ((await chartAccount_1.default.count()) === 0) {
        const plan = await database_1.default.transaction((t) => (0, chartStandard_1.applyStandardChart)(t));
        console.log(`🛠️  tbl_chart_account: seeded the Lao standard chart (${plan.create.length} accounts)`);
    }
    // ບົດບາດທີ່ຜູກບັນຊີແລ້ວ ອ່ານເທື່ອດຽວ (ແທນນັບທີລະບົດບາດ)
    const mapped = new Set((await glMapping_1.default.findAll({
        where: { source_type: "ROLE", source_key: { [sequelize_1.Op.in]: Object.keys(ROLE_CODES) } }, attributes: ["source_key"], raw: true,
    })).map((m) => String(m.source_key)));
    for (const [role, code] of Object.entries(ROLE_CODES)) {
        if (mapped.has(role))
            continue;
        const account = await chartAccount_1.default.findOne({ where: { account_code: code } });
        if (!account)
            continue;
        await glMapping_1.default.create({ source_type: "ROLE", source_key: role, account_id: account._uuid });
        console.log(`🛠️  tbl_gl_mapping: ${role} → ${code}`);
    }
    await (0, financeSeed_1.seedFinanceCategories)();
    await seedLoanClassRules();
};
exports.seedGlCompany = seedGlCompany;
/**
 * ເກນຈັດຊັ້ນໜີ້ A–E ຕັ້ງຕົ້ນ (sql/credit_system.sql ຂໍ້ 9) — ສະເພາະຕອນຕາຕະລາງຍັງຫວ່າງ.
 * ** ຈຳນວນວັນ ແລະ ອັດຕາເງິນແຮເປັນຕົວຢ່າງ: ກວດກັບລະບຽບທະນາຄານແຫ່ງ ສປປ ລາວ ຂອງໃບອະນຸຍາດ ແລ້ວແກ້ໃນ ຕັ້ງຄ່າສິນເຊື່ອ **
 */
const seedLoanClassRules = async () => {
    if ((await loanCredit_1.LoanClassRule.count()) > 0)
        return;
    const rows = [
        [1, "A", "ປົກກະຕິ", "Pass", 0, 29, 1, 0],
        [2, "B", "ຕ້ອງເອົາໃຈໃສ່", "Special mention", 30, 89, 3, 0],
        [3, "C", "ຕ່ຳກວ່າມາດຕະຖານ", "Substandard", 90, 179, 20, 1],
        [4, "D", "ສົງໄສ", "Doubtful", 180, 359, 50, 1],
        [5, "E", "ສູນເສຍ", "Loss", 360, null, 100, 1],
    ];
    await loanCredit_1.LoanClassRule.bulkCreate(rows.map(([loan_class, class_code, name_la, name_en, min_days, max_days, provision_rate, is_npl]) => ({
        loan_class, class_code, name_la, name_en, min_days, max_days, provision_rate, is_npl,
    })));
    console.log("🛠️  tbl_loan_class_rule: A–E");
};
