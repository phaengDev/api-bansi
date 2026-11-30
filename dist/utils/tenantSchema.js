"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.forEachCompany = exports.activeCompanyIds = exports.ensureTenantSchema = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const company_1 = __importDefault(require("../models/company"));
const tenant_1 = require("./tenant");
/**
 * ໂຄງສ້າງ DB ສຳລັບຫຼາຍບໍລິສັດ — ເອີ້ນຫຼັງ runAutoSync (autoSync ເພີ່ມຖັນ company_id ໃຫ້ແລ້ວ), ກ່ອນ seed.
 * ແລ່ນທຸກເທື່ອທີ່ເປີດ server ກໍ່ໄດ້ (ເຮັດສະເພາະສິ່ງທີ່ຍັງບໍ່ມີ):
 * 1. ຍັງບໍ່ມີບໍລິສັດ → ສ້າງບໍລິສັດເລີ່ມຕົ້ນ (ຕິດຕັ້ງໃໝ່ / ຕິດຕັ້ງໃຫ້ບໍລິສັດດຽວໃນໂດເມນຂອງເຂົາເອງ)
 * 2. ມີບໍລິສັດດຽວ → ແຖວເກົ່າທີ່ company_id ຍັງຫວ່າງ (ກ່ອນມີຫຼາຍບໍລິສັດ) ເປັນຂອງບໍລິສັດນັ້ນ
 * 3. ລະຫັດທີ່ຫ້າມຊ້ຳ → ຫ້າມຊ້ຳພາຍໃນບໍລິສັດ (ລຶບ unique ເກົ່າທີ່ທັງລະບົບ, ສ້າງ (company_id, …))
 * 4. index company_id ທຸກຕາຕະລາງຂອງບໍລິສັດ + (company_id, ວັນທີ) ຂອງຕາຕະລາງໃຫຍ່ — ລາຍງານ/ລາຍການຕາມຊ່ວງບໍ່ຊ້າເມື່ອຂໍ້ມູນຫຼາຍປີ
 */
/** [ຕາຕະລາງ, ຊື່ index ໃໝ່, ຖັນ] — unique ເກົ່າ (ຖັນດຽວກັນ ແຕ່ບໍ່ມີ company_id) ຖືກລຶບ */
const COMPANY_UNIQUES = [
    ["tbl_fiscal_year", "uq_fiscal_year_company_code", ["company_id", "fiscal_code"]],
    ["tbl_payment_method", "uq_payment_method_company_code", ["company_id", "method_code"]],
    ["tbl_journal_type", "uq_journal_type_company_code", ["company_id", "journal_code"]],
    ["tbl_doc_numbering", "uq_doc_numbering_company_code", ["company_id", "doc_code"]],
    ["tbl_tax", "uq_tax_company_code", ["company_id", "tax_code"]],
    ["tbl_department", "uq_department_company_code", ["company_id", "depart_code"]],
    ["tbl_employee", "uq_employee_company_code", ["company_id", "emp_code"]],
    ["tbl_branch", "uq_branch_company_code", ["company_id", "branch_code"]],
    ["tbl_shift", "uq_shift_company_code", ["company_id", "code"]],
    ["tbl_holiday", "uq_holiday_company_date", ["company_id", "holiday_date"]],
    ["tbl_payroll", "uq_payroll_company_period", ["company_id", "period"]],
    ["tbl_gl_mapping", "uq_gl_mapping_company_source", ["company_id", "source_type", "source_key"]],
    ["tbl_chart_account", "uq_chart_account_company_code", ["company_id", "account_code"]],
    ["tbl_journal_entry", "uq_journal_entry_company_number", ["company_id", "entry_number"]],
    ["tbl_partner", "uq_partner_company_code", ["company_id", "partner_code"]],
    ["tbl_partner_payment", "uq_partner_payment_company_number", ["company_id", "pay_number"]],
    ["tbl_partner_doc", "uq_partner_doc_company_number", ["company_id", "doc_number"]],
    // ລະບົບສິນເຊື່ອ — ລູກຄ້າ CUS-000001, ຜະລິດຕະພັນ, ຄຳຮ້ອງ APP-000001, ຊັ້ນໜີ້ A–E ຂອງແຕ່ລະບໍລິສັດ
    ["tbl_loan_customer", "uq_loan_customer_company_code", ["company_id", "customer_code"]],
    ["tbl_loan_product", "uq_loan_product_company_code", ["company_id", "product_code"]],
    ["tbl_loan_application", "uq_loan_application_company_no", ["company_id", "application_no"]],
    ["tbl_loan_class_rule", "uq_loan_class_rule_company", ["company_id", "loan_class"]],
];
/** [ຕາຕະລາງ, ຊື່ index, ຖັນ] — ຕາຕະລາງທີ່ເຕີບໂຕໄວ ຖືກຄົ້ນຕາມບໍລິສັດ + ຊ່ວງວັນທີ */
const COMPANY_INDEXES = [
    ["tbl_incomes", "idx_incomes_company_date", ["company_id", "income_date"]],
    ["tbl_expenses", "idx_expenses_company_date", ["company_id", "expense_date"]],
    ["tbl_journal_entry", "idx_journal_entry_company_date", ["company_id", "entry_date"]],
    ["tbl_journal_line", "idx_journal_line_company_account", ["company_id", "account_id"]],
    ["tbl_attendance", "idx_attendance_company_date", ["company_id", "work_date"]],
    ["tbl_transfer_money", "idx_transfer_money_company_created", ["company_id", "createdAt"]],
    ["tbl_account_movement", "idx_account_movement_company_date", ["company_id", "movement_date"]],
    ["tbl_partner_doc", "idx_partner_doc_company_due", ["company_id", "doc_kind", "status", "due_date"]],
    ["tbl_notification", "idx_notification_company_created", ["company_id", "createdAt"]],
];
const select = (sql, replacements = {}) => database_1.default.query(sql, { type: sequelize_1.QueryTypes.SELECT, replacements });
const tableExists = async (table) => {
    const [row] = await select("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = :table", { table });
    return Number(row?.n) > 0;
};
/** index ຂອງຕາຕະລາງ: ຊື່ → { unique, ຖັນຕາມລຳດັບ } */
const indexesOf = async (table) => {
    const rows = await select(`SELECT index_name AS index_name, non_unique AS non_unique, column_name AS column_name, seq_in_index AS seq
     FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = :table ORDER BY index_name, seq_in_index`, { table });
    const map = new Map();
    for (const r of rows) {
        const entry = map.get(r.index_name) ?? { unique: Number(r.non_unique) === 0, columns: [] };
        entry.columns.push(r.column_name);
        map.set(r.index_name, entry);
    }
    return map;
};
const createIndex = async (table, name, columns, unique) => {
    await database_1.default.query(`CREATE ${unique ? "UNIQUE " : ""}INDEX \`${name}\` ON \`${table}\` (${columns.map((c) => `\`${c}\``).join(", ")})`);
    console.log(`🏢 ${table}: index ${name} (${columns.join(", ")})`);
};
/** ບໍລິສັດເລີ່ມຕົ້ນ + ແຖວເກົ່າທີ່ຍັງບໍ່ມີບໍລິສັດ */
const ensureCompanyRows = async () => {
    let companies = await company_1.default.findAll({ attributes: ["_uuid"], order: [["_uuid", "ASC"]] });
    if (!companies.length) {
        await company_1.default.create({ name_la: process.env.COMPANY_NAME?.trim() || "ບໍລິສັດຂອງຂ້ອຍ" });
        companies = await company_1.default.findAll({ attributes: ["_uuid"], order: [["_uuid", "ASC"]] });
        console.log(`🏢 tbl_company: ສ້າງບໍລິສັດເລີ່ມຕົ້ນ #${companies[0]._uuid}`);
    }
    if (companies.length !== 1)
        return;
    const id = companies[0]._uuid;
    for (const model of (0, tenant_1.companyScopedModels)()) {
        const table = model.tableName;
        if (!(await tableExists(table)))
            continue;
        const [, meta] = await database_1.default.query(`UPDATE \`${table}\` SET company_id = :id WHERE company_id IS NULL`, { replacements: { id } });
        const changed = Number(meta?.affectedRows ?? meta ?? 0);
        if (changed)
            console.log(`🏢 ${table}: ${changed} ແຖວເກົ່າ → ບໍລິສັດ #${id}`);
    }
};
const ensureCompanyIndexes = async () => {
    const composite = new Set(COMPANY_INDEXES.map(([table]) => table));
    for (const model of (0, tenant_1.companyScopedModels)()) {
        const table = model.tableName;
        if (!(await tableExists(table)))
            continue;
        const indexes = await indexesOf(table);
        // unique ເກົ່າທີ່ທັງລະບົບ → ຕໍ່ບໍລິສັດ
        for (const [, name, columns] of COMPANY_UNIQUES.filter(([t]) => t === table)) {
            if (indexes.has(name))
                continue;
            const old = columns.filter((c) => c !== "company_id").join(",");
            for (const [oldName, info] of indexes) {
                if (info.unique && oldName !== "PRIMARY" && info.columns.join(",") === old) {
                    await database_1.default.query(`ALTER TABLE \`${table}\` DROP INDEX \`${oldName}\``);
                    console.log(`🏢 ${table}: ລຶບ unique ເກົ່າ ${oldName} (${old})`);
                }
            }
            await createIndex(table, name, columns, true);
        }
        for (const [, name, columns] of COMPANY_INDEXES.filter(([t]) => t === table)) {
            if (!indexes.has(name))
                await createIndex(table, name, columns, false);
        }
        // ຕາຕະລາງອື່ນ: index company_id ຢ່າງດຽວ (ຕາຕະລາງທີ່ມີ unique / composite ຂຶ້ນຕົ້ນດ້ວຍ company_id ແລ້ວບໍ່ຕ້ອງ)
        const covered = composite.has(table) || COMPANY_UNIQUES.some(([t]) => t === table)
            || [...indexes.values()].some((info) => info.columns[0] === "company_id");
        if (!covered)
            await createIndex(table, "idx_company", ["company_id"], false);
    }
};
const ensureTenantSchema = async () => {
    await ensureCompanyRows();
    await ensureCompanyIndexes();
};
exports.ensureTenantSchema = ensureTenantSchema;
/** ບໍລິສັດທີ່ເປີດໃຊ້ທັງໝົດ — seed / ວຽກຕາມເວລາ ວົນເຮັດທີລະບໍລິສັດ */
const activeCompanyIds = async () => (await company_1.default.findAll({ where: { status: 1 }, attributes: ["_uuid"], order: [["_uuid", "ASC"]] })).map((c) => c._uuid);
exports.activeCompanyIds = activeCompanyIds;
/** ເຮັດ fn ທີລະບໍລິສັດ (ທີ່ເປີດໃຊ້) ໃນນາມບໍລິສັດນັ້ນ — ບໍລິສັດໜຶ່ງລົ້ມ ບໍລິສັດອື່ນຍັງເຮັດຕໍ່ */
const forEachCompany = async (fn, label = "job") => {
    for (const id of await (0, exports.activeCompanyIds)()) {
        await (0, tenant_1.runAsCompany)(id, fn).catch((error) => console.error(`❌ ${label} (ບໍລິສັດ #${id}):`, error));
    }
};
exports.forEachCompany = forEachCompany;
