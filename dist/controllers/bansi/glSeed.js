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
const tenant_1 = require("../../utils/tenant");
const schemaInfo_1 = require("../../utils/schemaInfo");
const CHART = [
    [1, "1000", "ຊັບສິນ", "Assets", "资产", null, 1, "CURRENT_ASSET", 1, 0, 1],
    [2, "1100", "ຊັບສິນໝູນວຽນ", "Current assets", "流动资产", 1, 1, "CURRENT_ASSET", 1, 0, 1],
    [3, "1110", "ເງິນສົດ", "Cash on hand", "库存现金", 2, 1, "CASH", 1, 1, 1],
    [4, "1120", "ເງິນຝາກທະນາຄານ", "Cash at bank", "银行存款", 2, 1, "CASH", 1, 1, 1],
    [5, "1130", "ລູກໜີ້ການຄ້າ", "Accounts receivable", "应收账款", 2, 1, "RECEIVABLE", 1, 1, 1],
    [6, "1140", "ຄ່ານາຍໜ້າຄ້າງຮັບ", "Commission receivable", "应收佣金", 2, 1, "RECEIVABLE", 1, 1, 0],
    [7, "1150", "ອາກອນມູນຄ່າເພີ່ມຂາເຂົ້າ", "VAT input", "进项增值税", 2, 1, "CURRENT_ASSET", 1, 1, 1],
    [8, "1160", "ລາຍຈ່າຍຈ່າຍລ່ວງໜ້າ", "Prepaid expenses", "预付费用", 2, 1, "CURRENT_ASSET", 1, 1, 0],
    [9, "1170", "ເງິນລ່ວງໜ້າພະນັກງານ", "Employee advances", "员工借支", 2, 1, "CURRENT_ASSET", 1, 1, 0],
    [10, "1190", "ຊັບສິນໝູນວຽນອື່ນ", "Other current assets", "其他流动资产", 2, 1, "CURRENT_ASSET", 1, 1, 0],
    [11, "1200", "ຊັບສິນບໍ່ໝູນວຽນ", "Non-current assets", "非流动资产", 1, 1, "FIXED_ASSET", 1, 0, 1],
    [12, "1210", "ທີ່ດິນ", "Land", "土地", 11, 1, "FIXED_ASSET", 1, 1, 0],
    [13, "1220", "ອາຄານ", "Buildings", "房屋建筑", 11, 1, "FIXED_ASSET", 1, 1, 0],
    [14, "1230", "ພາຫະນະ", "Vehicles", "运输工具", 11, 1, "FIXED_ASSET", 1, 1, 0],
    [15, "1240", "ອຸປະກອນຫ້ອງການ ແລະ ຄອມພິວເຕີ", "Office & computer equipment", "办公及电脑设备", 11, 1, "FIXED_ASSET", 1, 1, 0],
    [16, "1250", "ເຟີນິເຈີ", "Furniture & fixtures", "家具", 11, 1, "FIXED_ASSET", 1, 1, 0],
    [17, "1260", "ເງິນມັດຈຳ", "Deposits", "押金", 11, 1, "NONCURRENT_ASSET", 1, 1, 0],
    [18, "1290", "ຄ່າຫຼຸ້ຍຫ້ຽນສະສົມ", "Accumulated depreciation", "累计折旧", 11, 1, "FIXED_ASSET", 2, 1, 1],
    [19, "2000", "ໜີ້ສິນ", "Liabilities", "负债", null, 2, "CURRENT_LIABILITY", 2, 0, 1],
    [20, "2100", "ໜີ້ສິນໝູນວຽນ", "Current liabilities", "流动负债", 19, 2, "CURRENT_LIABILITY", 2, 0, 1],
    [21, "2110", "ເຈົ້າໜີ້ການຄ້າ", "Accounts payable", "应付账款", 20, 2, "PAYABLE", 2, 1, 1],
    [22, "2120", "ເບ້ຍປະກັນຄ້າງຈ່າຍບໍລິສັດປະກັນໄພ", "Premiums payable to insurers", "应付保险公司保费", 20, 2, "PAYABLE", 2, 1, 0],
    [23, "2130", "ອາກອນມູນຄ່າເພີ່ມຂາອອກ", "VAT output", "销项增值税", 20, 2, "CURRENT_LIABILITY", 2, 1, 1],
    [24, "2140", "ອາກອນຄ້າງຈ່າຍອື່ນ", "Other taxes payable", "其他应交税费", 20, 2, "CURRENT_LIABILITY", 2, 1, 0],
    [25, "2150", "ເງິນເດືອນຄ້າງຈ່າຍ", "Salaries payable", "应付工资", 20, 2, "CURRENT_LIABILITY", 2, 1, 0],
    [26, "2160", "ລາຍຈ່າຍຄ້າງຈ່າຍ", "Accrued expenses", "应计费用", 20, 2, "CURRENT_LIABILITY", 2, 1, 0],
    [27, "2170", "ລາຍຮັບຮັບລ່ວງໜ້າ", "Unearned revenue", "预收收入", 20, 2, "CURRENT_LIABILITY", 2, 1, 0],
    [28, "2180", "ເງິນກູ້ໄລຍະສັ້ນ", "Short-term loans", "短期借款", 20, 2, "CURRENT_LIABILITY", 2, 1, 0],
    [29, "2200", "ໜີ້ສິນບໍ່ໝູນວຽນ", "Non-current liabilities", "非流动负债", 19, 2, "NONCURRENT_LIABILITY", 2, 0, 1],
    [30, "2210", "ເງິນກູ້ໄລຍະຍາວ", "Long-term loans", "长期借款", 29, 2, "NONCURRENT_LIABILITY", 2, 1, 0],
    [31, "3000", "ທຶນ", "Equity", "所有者权益", null, 3, "EQUITY", 2, 0, 1],
    [32, "3100", "ທຶນຈົດທະບຽນ", "Share capital", "实收资本", 31, 3, "EQUITY", 2, 1, 1],
    [33, "3200", "ກຳໄລສະສົມ", "Retained earnings", "留存收益", 31, 3, "EQUITY", 2, 1, 1],
    [34, "3300", "ທຶນຍອດຍົກມາ", "Opening balance equity", "期初余额权益", 31, 3, "EQUITY", 2, 1, 1],
    [35, "3400", "ເງິນປັນຜົນ ແລະ ຖອນທຶນ", "Dividends & drawings", "分红及提款", 31, 3, "EQUITY", 1, 1, 0],
    [36, "4000", "ລາຍຮັບ", "Revenue", "收入", null, 4, "REVENUE", 2, 0, 1],
    [37, "4100", "ລາຍຮັບຈາກການດຳເນີນງານ", "Operating revenue", "营业收入", 36, 4, "REVENUE", 2, 0, 1],
    [38, "4110", "ລາຍຮັບຄ່ານາຍໜ້າປະກັນໄພ", "Insurance commission income", "保险佣金收入", 37, 4, "REVENUE", 2, 1, 0],
    [39, "4120", "ລາຍຮັບຄ່າບໍລິການ", "Service income", "服务收入", 37, 4, "REVENUE", 2, 1, 1],
    [40, "4200", "ລາຍຮັບອື່ນ", "Other income", "其他收入", 36, 4, "OTHER_INCOME", 2, 0, 1],
    [41, "4210", "ດອກເບ້ຍຮັບ", "Interest income", "利息收入", 40, 4, "OTHER_INCOME", 2, 1, 0],
    [42, "4220", "ກຳໄລຈາກອັດຕາແລກປ່ຽນ", "Foreign exchange gain", "汇兑收益", 40, 4, "OTHER_INCOME", 2, 1, 1],
    [43, "4290", "ລາຍຮັບອື່ນໆ", "Miscellaneous income", "其他杂项收入", 40, 4, "OTHER_INCOME", 2, 1, 0],
    [44, "5000", "ລາຍຈ່າຍ", "Expenses", "费用", null, 5, "EXPENSE", 1, 0, 1],
    [45, "5100", "ລາຍຈ່າຍໃນການດຳເນີນງານ", "Operating expenses", "营业费用", 44, 5, "EXPENSE", 1, 0, 1],
    [46, "5110", "ເງິນເດືອນ ແລະ ສະຫວັດດີການ", "Salaries & benefits", "工资及福利", 45, 5, "EXPENSE", 1, 1, 0],
    [47, "5120", "ຄ່າເຊົ່າ", "Rent", "租金", 45, 5, "EXPENSE", 1, 1, 0],
    [48, "5130", "ຄ່ານ້ຳ ຄ່າໄຟ ແລະ ຄ່າສື່ສານ", "Utilities & communication", "水电及通讯费", 45, 5, "EXPENSE", 1, 1, 0],
    [49, "5140", "ເຄື່ອງໃຊ້ຫ້ອງການ", "Office supplies", "办公用品", 45, 5, "EXPENSE", 1, 1, 0],
    [50, "5150", "ຄ່ານ້ຳມັນ ແລະ ຄ່າເດີນທາງ", "Fuel & travel", "燃油及差旅费", 45, 5, "EXPENSE", 1, 1, 0],
    [51, "5160", "ຄ່າໂຄສະນາ ແລະ ການຕະຫຼາດ", "Advertising & marketing", "广告及市场费", 45, 5, "EXPENSE", 1, 1, 0],
    [52, "5170", "ຄ່ານາຍໜ້າຈ່າຍຕົວແທນ", "Agent commission expense", "代理佣金支出", 45, 5, "EXPENSE", 1, 1, 0],
    [53, "5180", "ຄ່າບຳລຸງຮັກສາ ແລະ ສ້ອມແປງ", "Repairs & maintenance", "维修保养费", 45, 5, "EXPENSE", 1, 1, 0],
    [54, "5190", "ຄ່າຫຼຸ້ຍຫ້ຽນ", "Depreciation expense", "折旧费用", 45, 5, "EXPENSE", 1, 1, 0],
    [55, "5199", "ລາຍຈ່າຍດຳເນີນງານອື່ນໆ", "Other operating expenses", "其他营业费用", 45, 5, "EXPENSE", 1, 1, 1],
    [56, "5200", "ລາຍຈ່າຍອື່ນ", "Other expenses", "其他费用", 44, 5, "OTHER_EXPENSE", 1, 0, 1],
    [57, "5210", "ຄ່າທຳນຽມທະນາຄານ", "Bank charges", "银行手续费", 56, 5, "OTHER_EXPENSE", 1, 1, 0],
    [58, "5220", "ດອກເບ້ຍຈ່າຍ", "Interest expense", "利息支出", 56, 5, "OTHER_EXPENSE", 1, 1, 0],
    [59, "5230", "ຂາດທຶນຈາກອັດຕາແລກປ່ຽນ", "Foreign exchange loss", "汇兑损失", 56, 5, "OTHER_EXPENSE", 1, 1, 1],
    [60, "5300", "ອາກອນກຳໄລ", "Income tax expense", "所得税费用", 44, 5, "TAX_EXPENSE", 1, 1, 0],
];
/** ບົດບາດ → ລະຫັດບັນຊີເລີ່ມຕົ້ນ */
const ROLE_CODES = {
    DEFAULT_CASH: "1110",
    DEFAULT_BANK: "1120",
    AR: "1130",
    VAT_INPUT: "1150",
    AP: "2110",
    VAT_OUTPUT: "2130",
    RETAINED_EARNINGS: "3200",
    OPENING_EQUITY: "3300",
    DEFAULT_REVENUE: "4120",
    FX_GAIN: "4220",
    DEFAULT_EXPENSE: "5199",
    FX_LOSS: "5230",
    SALARY_EXPENSE: "5110",
    SSO_EXPENSE: "5110",
    SSO_PAYABLE: "2145",
    SALARY_PAYABLE: "2150",
    PIT_PAYABLE: "2140",
    PAYROLL_DEDUCTION: "1170",
    EMPLOYEE_ADVANCE: "1170",
    ACCUM_DEPRECIATION: "1290",
    DEPRECIATION_EXPENSE: "5190",
    ASSET_DISPOSAL_LOSS: "5240",
    INCOME_TAX_EXPENSE: "5300",
    PROFIT_TAX_PAYABLE: "2146",
    WHT_PAYABLE: "2147",
    LOAN_PAYABLE: "2210",
    LOAN_RECEIVABLE: "1180",
    INTEREST_EXPENSE: "5220",
    INTEREST_INCOME: "4210",
    INTEREST_PAYABLE: "2165",
    INTEREST_RECEIVABLE: "1185",
    LOAN_FEE_EXPENSE: "5210",
    LOAN_FEE_INCOME: "4290",
    CREDIT_FEE_INCOME: "4230",
    CREDIT_PENALTY_INCOME: "4240",
    LOAN_RECOVERY_INCOME: "4250",
    LOAN_PROVISION_EXPENSE: "5250",
    LOAN_ALLOWANCE: "1186",
};
/**
 * ບັນຊີທີ່ເພີ່ມພາຍຫຼັງ — ຜັງທີ່ສ້າງໄປແລ້ວບໍ່ມີ: ໃສ່ໃຕ້ບັນຊີຫົວ (parent) ເມື່ອຍັງບໍ່ມີລະຫັດນີ້ ແລະ ມີບັນຊີຫົວ
 * [ລະຫັດ, ລາວ, ອັງກິດ, ຈີນ, ລະຫັດບັນຊີຫົວ, ກຸ່ມ, ໝວດ, ຝັ່ງ]
 */
const LATER_ACCOUNTS = [
    ["2145", "ເງິນປະກັນສັງຄົມຄ້າງຈ່າຍ", "Social security payable", "应付社会保险", "2100", 2, "CURRENT_LIABILITY", 2],
    // ມາດຕະຖານບັນຊີລາວ (2026-11-13): ອາກອນກຳໄລ, ອາກອນຫັກ ນ ທີ່ຈ່າຍ, ການຈຳໜ່າຍຊັບສົມບັດ
    ["2146", "ອາກອນກຳໄລຄ້າງຈ່າຍ", "Profit tax payable", "应交利润税", "2100", 2, "CURRENT_LIABILITY", 2],
    ["2147", "ອາກອນຫັກ ນ ທີ່ຈ່າຍ ຄ້າງນຳສົ່ງ", "Withholding tax payable", "应交代扣税", "2100", 2, "CURRENT_LIABILITY", 2],
    ["5240", "ຂາດທຶນຈາກການຈຳໜ່າຍຊັບສົມບັດ", "Loss on disposal of fixed assets", "固定资产处置损失", "5200", 5, "OTHER_EXPENSE", 1],
    // ເງິນກູ້ (2026-11-25): ເງິນໃຫ້ກູ້, ດອກເບ້ຍຄ້າງຮັບ / ຄ້າງຈ່າຍ
    ["1180", "ເງິນໃຫ້ກູ້ຢືມ", "Loans receivable", "应收贷款", "1100", 1, "CURRENT_ASSET", 1],
    ["1185", "ດອກເບ້ຍຄ້າງຮັບ", "Interest receivable", "应收利息", "1100", 1, "CURRENT_ASSET", 1],
    ["2165", "ດອກເບ້ຍຄ້າງຈ່າຍ", "Interest payable", "应付利息", "2100", 2, "CURRENT_LIABILITY", 2],
    // ລະບົບສິນເຊື່ອ (sql/credit_system.sql ຂໍ້ 16)
    ["1186", "ເງິນແຮໜີ້ສົງໄສຈະສູນ (ເງິນໃຫ້ກູ້)", "Allowance for loan losses", "贷款损失准备", "1100", 1, "CURRENT_ASSET", 2],
    ["4230", "ລາຍຮັບຄ່າທຳນຽມສິນເຊື່ອ", "Loan fee income", "贷款手续费收入", "4200", 4, "OTHER_INCOME", 2],
    ["4240", "ລາຍຮັບຄ່າປັບຊ້າ", "Late payment penalty income", "逾期罚息收入", "4200", 4, "OTHER_INCOME", 2],
    ["4250", "ລາຍຮັບຈາກໜີ້ທີ່ຕັດສູນແລ້ວເກັບຄືນໄດ້", "Recovery of written-off loans", "已核销贷款收回", "4200", 4, "OTHER_INCOME", 2],
    ["5250", "ຄ່າໃຊ້ຈ່າຍເງິນແຮໜີ້ສົງໄສຈະສູນ", "Loan loss provision expense", "贷款损失准备费用", "5200", 5, "OTHER_EXPENSE", 1],
];
const ensureLaterAccounts = async () => {
    // ລະຫັດທີ່ມີແລ້ວ ອ່ານເທື່ອດຽວ (ແທນນັບທີລະລະຫັດ)
    const have = new Set((await chartAccount_1.default.findAll({
        where: { account_code: { [sequelize_1.Op.in]: LATER_ACCOUNTS.map(([code]) => code) } }, attributes: ["account_code"], raw: true,
    })).map((a) => String(a.account_code)));
    for (const [code, la, en, cn, parentCode, group, type, side] of LATER_ACCOUNTS) {
        if (have.has(code))
            continue;
        const parent = await chartAccount_1.default.findOne({ where: { account_code: parentCode } });
        if (!parent)
            continue;
        await chartAccount_1.default.create({
            account_code: code, name_la: la, name_en: en, name_cn: cn, parent_id: parent._uuid,
            account_group: group, account_type: type, normal_side: side, is_postable: 1, is_system: 0, status: 1,
        });
        have.add(code);
        console.log(`🛠️  tbl_chart_account: ${code} ${la}`);
    }
};
/** [ຕາຕະລາງ, ຊື່ index, ຖັນ, unique] — ຄືກັບໄຟລ໌ SQL */
const INDEXES = [
    ["tbl_chart_account", "idx_chart_account_parent", ["parent_id"], false],
    ["tbl_journal_entry", "idx_journal_entry_date", ["entry_date"], false],
    ["tbl_journal_entry", "idx_journal_entry_source", ["source_type", "source_id"], false],
    ["tbl_journal_line", "idx_journal_line_entry", ["entry_id"], false],
    ["tbl_journal_line", "idx_journal_line_account", ["account_id"], false],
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
/**
 * ຜັງບັນຊີເລີ່ມຕົ້ນ + ບົດບາດ ຂອງບໍລິສັດ (ເອີ້ນພາຍໃນ runAsCompany). ບໍລິສັດທຳອິດໄດ້ _uuid ຄືເດີມ (1, 2, …);
 * ບໍລິສັດຕໍ່ໄປ ເລກຕໍ່ຈາກສູງສຸດຂອງທັງລະບົບ (parent ເລື່ອນຕາມ) — primary key ບໍ່ຊ້ຳກັນ
 */
const seedGlCompany = async () => {
    if ((await chartAccount_1.default.count()) === 0) {
        const base = Number(await (0, tenant_1.runAsSystem)(() => chartAccount_1.default.max("_uuid"))) || 0;
        const idOf = (id) => base + id;
        await chartAccount_1.default.bulkCreate(CHART.map(([id, code, la, en, cn, parent, group, type, side, postable, system]) => ({
            _uuid: idOf(id), account_code: code, name_la: la, name_en: en, name_cn: cn, parent_id: parent === null ? null : idOf(parent),
            account_group: group, account_type: type, normal_side: side, is_postable: postable, is_system: system, status: 1,
        })));
        console.log(`🛠️  tbl_chart_account: seeded ${CHART.length} accounts`);
    }
    await ensureLaterAccounts();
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
