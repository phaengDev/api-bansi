"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.bulkUpdateEmployees = exports.BULK_FIELDS = exports.runEmployeeImport = exports.checkEmployeeImport = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const sequelize_1 = require("sequelize");
const employee_1 = __importDefault(require("../../models/employee"));
const department_1 = __importDefault(require("../../models/department"));
const position_1 = __importDefault(require("../../models/position"));
const branch_1 = __importDefault(require("../../models/branch"));
const shift_1 = __importDefault(require("../../models/shift"));
const bankModel_1 = __importDefault(require("../../models/bankModel"));
const province_1 = __importDefault(require("../../models/province"));
const district_1 = __importDefault(require("../../models/district"));
const auditLog_1 = __importDefault(require("../../models/auditLog"));
const planAccess_1 = require("../../middleware/planAccess");
const auditRoutes_1 = require("../../middleware/auditRoutes");
const tenant_1 = require("../../utils/tenant");
const numbers_1 = require("../../queries/numbers");
const bansiHelpers_1 = require("../bansi/bansiHelpers");
const hrHelpers_1 = require("./hrHelpers");
const movementController_1 = require("./movementController");
const hrOptionController_1 = require("./hrOptionController");
const workCalendar_1 = require("./workCalendar");
const payrollController_1 = require("./payrollController");
/**
 * ນຳເຂົ້າພະນັກງານຈາກ Excel + ແກ້ໄຂຫຼາຍຄົນເທື່ອດຽວ.
 * - ແບບຟອມມີແຕ່ຂໍ້ມູນພື້ນຖານ ແລະ ລາຍການທີ່ຄືກັນທຸກບໍລິສັດ (ເພດ, ແຂວງ, ເມືອງ) — ພະແນກ, ຕຳແໜ່ງ, ກະ, ທະນາຄານ… ເປັນຂອງແຕ່ລະບໍລິສັດ
 *   ຕັ້ງຫຼັງນຳເຂົ້າ ດ້ວຍ PUT /employee/bulk
 * - ໜ້າເວັບອ່ານໄຟລ໌ແລ້ວສົ່ງແຖວມາ (ຊື່ ຫຼື ລະຫັດ ຂອງ ເພດ/ແຂວງ/ເມືອງ) — server ແປ ແລະ ກວດທຸກຢ່າງເອງ ດ້ວຍກົດດຽວກັບຟອມເພີ່ມພະນັກງານ
 * - ເບີໂທຫ້າມຊ້ຳທົ່ວລະບົບ (ທຸກບໍລິສັດ), ຈຳນວນຄົນບໍ່ເກີນແພັກເກດ, ບັນທຶກສະເພາະແຖວທີ່ຖືກ
 */
const MAX_ROWS = 5000;
const WORKING = 1;
const CODE_PREFIX = "EMP-";
const PENDING_DEPARTMENT = "ລໍຈັດພະແນກ";
const PENDING_CODE = "WAIT";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCOUNT_NO = /^\d[\d-]{3,48}\d$/;
/** ແຖວຕົວຢ່າງ (ສີເຫຼືອງ) ໃນແບບຟອມ — ລືມລຶບ = ບໍ່ນຳເຂົ້າ */
const EXAMPLES = new Set(["ສົມພອນ|2055551234", "ມະນີວອນ|2099998888"]);
const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;
/**
 * ທຽບຊື່ລາວ: ໍາ = ຳ, ຫຼ = ຫລ, ໜ = ຫນ, ໝ = ຫມ, ຍະຫວ່າງ/ຕົວພິມໃຫຍ່ບໍ່ນັບ, ຄຳນຳໜ້າ "ແຂວງ"/"ເມືອງ"/"ນະຄອນ" ບໍ່ນັບ
 * (ຊື່ໃນລະບົບມີ "ເມືອງ ສີສະຕະນາກ" — ຄົນພິມ "ສີສະຕະນາກ" ກໍໄດ້)
 */
const norm = (value) => String(value ?? "")
    .normalize("NFC")
    .replace(/\u0ECD\u0EB2/g, "\u0EB3")
    .replace(/\u0EDC/g, "\u0EAB\u0EA5")
    .replace(/\u0EDD/g, "\u0EAB\u0E99")
    .replace(/\u0EDE/g, "\u0EAB\u0EA1")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/^\s*(ແຂວງ|ເມືອງ|ນະຄອນ(?!ຫລວງ))\s*/u, "")
    .replace(/^(province|district|city)\s+/, "")
    .replace(/\s+/g, "");
/** ເບີ: 20XXXXXXXX, 020XXXXXXXX ແລະ 85620XXXXXXXX → 20XXXXXXXX */
const cleanPhone = (value) => {
    let phone = (0, hrHelpers_1.phoneDigits)(value);
    if (phone.length === 13 && phone.startsWith("856"))
        phone = phone.slice(3);
    if (phone.length === 11 && phone.startsWith("0"))
        phone = phone.slice(1);
    return phone;
};
/** ວັນທີ: YYYY-MM-DD (ໜ້າເວັບແປວັນທີຂອງ Excel ໃຫ້ແລ້ວ), DD/MM/YYYY ຫຼື D/M/YYYY, ຂີດ ຫຼື ຈຸດ ກໍໄດ້ */
const cleanDate = (value) => {
    const raw = String(value ?? "").trim();
    if (!raw)
        return { value: null };
    const dmy = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    const date = (0, bansiHelpers_1.toDateOnly)(dmy ? `${dmy[1].padStart(2, "0")}/${dmy[2].padStart(2, "0")}/${dmy[3]}` : raw.slice(0, 10));
    return date ? { value: date } : { value: null, wrong: true };
};
const GENDER_WORDS = { "1": 1, "ຊາຍ": 1, "ທ້າວ": 1, m: 1, male: 1, "2": 2, "ຍິງ": 2, "ນາງ": 2, f: 2, female: 2 };
/** ແຂວງ ແລະ ເມືອງ (ຄືກັນທຸກບໍລິສັດ) — ຊອກດ້ວຍລະຫັດ ຫຼື ຊື່ (ລາວ / ອັງກິດ) */
const loadAddress = async () => {
    const [provinces, districts] = await Promise.all([
        province_1.default.findAll({ attributes: ["_uuid", "province_name", "province_name_en"], raw: true }),
        district_1.default.findAll({ attributes: ["_uuid", "province_id", "district_name", "district_name_en"], raw: true }),
    ]);
    const provinceById = new Map(provinces.map((p) => [Number(p._uuid), p]));
    const provinceByName = new Map();
    for (const p of provinces)
        for (const name of [p.province_name, p.province_name_en])
            if (name)
                provinceByName.set(norm(name), p);
    const districtById = new Map(districts.map((d) => [Number(d._uuid), d]));
    /** ຊື່ → ເມືອງທັງໝົດທີ່ມີຊື່ນີ້ (4 ຊື່ຊ້ຳກັນຕ່າງແຂວງ ເຊັ່ນ ໄຊເສດຖາ) */
    const districtsByName = new Map();
    for (const d of districts) {
        for (const name of new Set([d.district_name, d.district_name_en].filter(Boolean).map(norm))) {
            districtsByName.set(name, [...(districtsByName.get(name) ?? []), d]);
        }
    }
    const province = (value) => {
        const raw = String(value ?? "").trim();
        if (!raw)
            return { id: null };
        const hit = /^\d+$/.test(raw) ? provinceById.get(Number(raw)) : provinceByName.get(norm(raw));
        return hit ? { id: Number(hit._uuid) } : { id: null, error: `ບໍ່ພົບແຂວງ "${raw}"` };
    };
    const district = (value, provinceId) => {
        const raw = String(value ?? "").trim();
        if (!raw)
            return { id: null };
        const found = /^\d+$/.test(raw)
            ? [districtById.get(Number(raw))].filter(Boolean)
            : districtsByName.get(norm(raw)) ?? [];
        if (!found.length)
            return { id: null, error: `ບໍ່ພົບເມືອງ "${raw}"` };
        const inProvince = provinceId ? found.filter((d) => Number(d.province_id) === provinceId) : found;
        if (!inProvince.length)
            return { id: null, error: `ເມືອງ "${raw}" ບໍ່ຢູ່ໃນແຂວງທີ່ເລືອກ` };
        if (inProvince.length > 1)
            return { id: null, error: `ມີເມືອງ "${raw}" ຫຼາຍແຂວງ — ເລືອກແຂວງນຳ` };
        return { id: Number(inProvince[0]._uuid) };
    };
    return { province, district };
};
/** ກວດທຸກແຖວ (ບໍ່ບັນທຶກ) — ກົດດຽວກັບ POST /employee/create */
const checkRows = async (req, raw) => {
    const address = await loadAddress();
    const checked = raw.map((r, index) => {
        const errors = [];
        const row = Number(r.row) || index + 1;
        const firstName = text(r.first_name, 100);
        const lastName = text(r.last_name, 100);
        const phone = cleanPhone(r.phone);
        if (!firstName)
            errors.push("ບໍ່ມີຊື່");
        const genderRaw = String(r.gender ?? "").trim();
        const gender = GENDER_WORDS[genderRaw.toLowerCase()] ?? GENDER_WORDS[genderRaw];
        if (!genderRaw)
            errors.push("ບໍ່ມີເພດ");
        else if (!gender)
            errors.push(`ເພດ "${genderRaw}" ບໍ່ຖືກ (ຊາຍ / ຍິງ)`);
        if (!phone)
            errors.push("ບໍ່ມີເບີໂທ");
        else if (!hrHelpers_1.APP_PHONE.test(phone))
            errors.push(`ເບີ ${String(r.phone ?? "").trim()} ບໍ່ຖືກ — ຕ້ອງເປັນ 20 + 8 ຕົວເລກ`);
        if (firstName && EXAMPLES.has(`${firstName}|${phone}`))
            errors.push("ແຖວຕົວຢ່າງ — ລຶບອອກຈາກໄຟລ໌");
        const birthday = cleanDate(r.birthday);
        if (birthday.wrong)
            errors.push(`ວັນເດືອນປີເກີດ "${String(r.birthday)}" ບໍ່ຖືກ (ວັນ/ເດືອນ/ປີ)`);
        else if (birthday.value && (birthday.value < "1900-01-01" || birthday.value > new Date().toISOString().slice(0, 10)))
            errors.push("ວັນເດືອນປີເກີດບໍ່ຖືກ");
        const startDate = cleanDate(r.start_date);
        if (startDate.wrong)
            errors.push(`ວັນເຂົ້າວຽກ "${String(r.start_date)}" ບໍ່ຖືກ (ວັນ/ເດືອນ/ປີ)`);
        else if (startDate.value && startDate.value < "1950-01-01")
            errors.push("ວັນເຂົ້າວຽກບໍ່ຖືກ");
        const email = text(r.email, 150);
        if (email && !EMAIL.test(email))
            errors.push(`ອີເມວ "${email}" ບໍ່ຖືກ`);
        const accountNo = String(r.bank_account_no ?? "").replace(/\s+/g, "");
        if (accountNo && !ACCOUNT_NO.test(accountNo))
            errors.push(`ເລກບັນຊີ "${accountNo}" ບໍ່ຖືກ (ຕົວເລກ ແລະ ຂີດ -)`);
        const province = address.province(r.province);
        if (province.error)
            errors.push(province.error);
        const district = address.district(r.district, province.id);
        if (district.error && !province.error)
            errors.push(district.error);
        return {
            row,
            first_name: firstName ?? "",
            last_name: lastName,
            phone,
            errors,
            data: errors.length ? null : {
                first_name: firstName,
                last_name: lastName,
                gender,
                birthday: birthday.value,
                phone,
                email,
                start_date: startDate.value,
                district_id: district.id,
                // ທະນາຄານຕັ້ງຕາມຫຼັງ (ແກ້ໄຂຫຼາຍຄົນ) — ເກັບເລກ ແລະ ຊື່ບັນຊີໄວ້ກ່ອນ
                bank_account_no: accountNo || null,
                bank_account_name: text(r.bank_account_name, 150),
                nationality: text(r.nationality, 60),
                ethnicity: text(r.ethnicity, 60),
                religion: text(r.religion, 60),
            },
        };
    });
    // ເບີຊ້ຳໃນໄຟລ໌ — ແຖວທຳອິດຜ່ານ, ແຖວຕໍ່ມາຜິດ
    const firstRowOf = new Map();
    for (const c of checked) {
        if (!hrHelpers_1.APP_PHONE.test(c.phone))
            continue;
        const first = firstRowOf.get(c.phone);
        if (first)
            c.errors.push(`ເບີຊ້ຳກັບແຖວ ${first}`);
        else
            firstRowOf.set(c.phone, c.row);
    }
    // ເບີທີ່ມີໃນລະບົບແລ້ວ (ທຸກບໍລິສັດ) — ບໍລິສັດຕົນເອງບອກວ່າເປັນໃຜ (ນຳເຂົ້າໄຟລ໌ເກົ່າຊ້ຳ), ບໍລິສັດອື່ນບໍ່ບອກຊື່
    const phones = [...firstRowOf.keys()];
    const taken = [];
    for (let i = 0; i < phones.length; i += 1000) {
        const chunk = phones.slice(i, i + 1000);
        taken.push(...await (0, tenant_1.runAsSystem)(() => employee_1.default.findAll({
            where: { phone: { [sequelize_1.Op.in]: chunk } },
            attributes: ["phone", "emp_code", "first_name", "company_id"],
            raw: true,
        })));
    }
    const owner = new Map(taken.map((e) => [String(e.phone), e]));
    for (const c of checked) {
        const hit = owner.get(c.phone);
        if (!hit)
            continue;
        c.errors.push(Number(hit.company_id) === Number(req.companyId)
            ? `ເບີ ${c.phone} ມີແລ້ວ: ${hit.emp_code} ${hit.first_name}`
            : `ເບີ ${c.phone} ມີພະນັກງານອື່ນໃຊ້ແລ້ວ`);
    }
    for (const c of checked)
        if (c.errors.length)
            c.data = null;
    return checked;
};
/** ພະແນກຂອງຄົນທີ່ນຳເຂົ້າ — id ທີ່ເລືອກ ຫຼື ວ່າງ = "ລໍຈັດພະແນກ" (ມີແລ້ວໃຊ້ອັນເກົ່າ, ບໍ່ມີ = ສ້າງຕອນບັນທຶກ) */
const departmentOf = async (raw, create, transaction) => {
    const id = Number(raw) || null;
    if (id) {
        const row = await department_1.default.findByPk(id, { attributes: ["_uuid", "depart_name", "status"], transaction });
        if (!row || Number(row.status) !== 1)
            return { error: "ບໍ່ພົບພະແນກທີ່ເລືອກ" };
        return { id: row._uuid, name: row.depart_name, created: false };
    }
    const existing = await department_1.default.findOne({ where: { depart_name: PENDING_DEPARTMENT }, attributes: ["_uuid", "status"], transaction });
    if (existing) {
        if (create && Number(existing.status) !== 1)
            await existing.update({ status: 1 }, { transaction });
        return { id: existing._uuid, name: PENDING_DEPARTMENT, created: false };
    }
    if (!create)
        return { id: null, name: PENDING_DEPARTMENT, created: true };
    const used = new Set((await department_1.default.findAll({ where: { depart_code: { [sequelize_1.Op.like]: `${PENDING_CODE}%` } }, attributes: ["depart_code"], raw: true, transaction }))
        .map((d) => String(d.depart_code)));
    let code = PENDING_CODE;
    for (let n = 2; used.has(code); n++)
        code = `${PENDING_CODE}${n}`;
    const row = await department_1.default.create({
        depart_code: code, depart_name: PENDING_DEPARTMENT, description: "ພະນັກງານທີ່ນຳເຂົ້າຈາກ Excel ລໍຈັດເຂົ້າພະແນກ", sort: 999, status: 1, executive: 0,
    }, { transaction });
    return { id: row._uuid, name: PENDING_DEPARTMENT, created: true };
};
const readRows = (req) => {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || !rows.length)
        return { error: "ບໍ່ມີແຖວຂໍ້ມູນໃນໄຟລ໌" };
    if (rows.length > MAX_ROWS)
        return { error: `ນຳເຂົ້າໄດ້ເທື່ອລະບໍ່ເກີນ ${MAX_ROWS.toLocaleString("en-US")} ຄົນ (ໃນໄຟລ໌ມີ ${rows.length.toLocaleString("en-US")})` };
    return rows.filter((r) => r && typeof r === "object");
};
/** ຈຳນວນທີ່ນຳເຂົ້າເກີນແພັກເກດບໍ — ຂໍ້ຄວາມ ຫຼື null */
const overPlan = (seats, count) => seats && count > seats.left
    ? `ແພັກເກດມີພະນັກງານໄດ້ ${seats.max} ຄົນ (ເຮັດວຽກຢູ່ ${seats.used}) — ເພີ່ມໄດ້ອີກ ${seats.left} ຄົນ, ໃນໄຟລ໌ມີ ${count} ຄົນທີ່ຖືກຕ້ອງ`
    : null;
/** POST /employee/import/check { rows, department_id } — ຜົນກວດທຸກແຖວ (ບໍ່ບັນທຶກ) */
const checkEmployeeImport = async (req, res) => {
    try {
        const raw = readRows(req);
        if ("error" in raw) {
            res.status(400).json({ message: raw.error });
            return;
        }
        const [checked, department, seats] = await Promise.all([checkRows(req, raw), departmentOf(req.body?.department_id, false), (0, planAccess_1.seatsLeft)(req, "employees")]);
        if ("error" in department) {
            res.status(400).json({ message: department.error });
            return;
        }
        const valid = checked.filter((c) => c.data).length;
        res.status(200).json({
            data: {
                total: checked.length,
                valid,
                department: { id: department.id, name: department.name, created: department.created },
                seats,
                plan_error: overPlan(seats, valid),
                rows: checked.map(({ row, first_name, last_name, phone, errors }) => ({ row, first_name, last_name, phone, errors })),
            },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error checking employee import");
    }
};
exports.checkEmployeeImport = checkEmployeeImport;
/** POST /employee/import { rows, department_id } — ບັນທຶກແຖວທີ່ຖືກ (ແຖວຜິດຂ້າມ), ລະຫັດ EMP- ຕໍ່ກັນ, ເຂົ້າ app ດ້ວຍເບີ + ລະຫັດເລີ່ມຕົ້ນ */
const runEmployeeImport = async (req, res) => {
    try {
        const raw = readRows(req);
        if ("error" in raw) {
            res.status(400).json({ message: raw.error });
            return;
        }
        const checked = await checkRows(req, raw);
        const valid = checked.filter((c) => c.data);
        if (!valid.length) {
            res.status(400).json({ message: "ບໍ່ມີແຖວທີ່ຖືກຕ້ອງໃຫ້ນຳເຂົ້າ" });
            return;
        }
        const planError = overPlan(await (0, planAccess_1.seatsLeft)(req, "employees"), valid.length);
        if (planError) {
            res.status(403).json({ code: "PLAN_LIMIT", message: planError });
            return;
        }
        // ລະຫັດຜ່ານ app ເລີ່ມຕົ້ນຄືກັນທຸກຄົນ (ບັງຄັບປ່ຽນຕອນເຂົ້າເທື່ອທຳອິດ) — hash ເທື່ອດຽວ, ບໍ່ດັ່ງນັ້ນ 5,000 ຄົນໃຊ້ເວລາຫຼາຍນາທີ
        const appPassword = bcryptjs_1.default.hashSync(hrHelpers_1.DEFAULT_APP_PASSWORD, 10);
        const actor = Number((0, bansiHelpers_1.actorOf)(req)) || null;
        const t = await employee_1.default.sequelize.transaction();
        try {
            const department = await departmentOf(req.body?.department_id, true, t);
            if ("error" in department) {
                await t.rollback();
                res.status(400).json({ message: department.error });
                return;
            }
            const first = Number((await (0, numbers_1.nextNumber)(employee_1.default, "emp_code", CODE_PREFIX, 4, t)).slice(CODE_PREFIX.length));
            const now = new Date();
            const records = valid.map((c, i) => ({
                ...c.data,
                emp_code: `${CODE_PREFIX}${String(first + i).padStart(4, "0")}`,
                department_id: department.id,
                work_status: WORKING,
                wage_type: 1,
                app_password: appPassword,
                must_change_password: 1,
                createdbyid: actor,
                imported_at: now,
                createdAt: now,
                updatedAt: now,
            }));
            for (let i = 0; i < records.length; i += 500)
                await employee_1.default.bulkCreate(records.slice(i, i + 500), { transaction: t });
            await t.commit();
            const codes = records.map((r) => r.emp_code);
            const ids = [];
            for (let i = 0; i < codes.length; i += 1000) {
                const rows = await employee_1.default.findAll({ where: { emp_code: { [sequelize_1.Op.in]: codes.slice(i, i + 1000) } }, attributes: ["_uuid"], raw: true });
                ids.push(...rows.map((r) => Number(r._uuid)));
            }
            res.status(200).json({
                message: "Successfully imported employees",
                data: { created: records.length, skipped: checked.length - valid.length, ids, department: { id: department.id, name: department.name, created: department.created } },
            });
        }
        catch (error) {
            await t.rollback();
            throw error;
        }
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error importing employees");
    }
};
exports.runEmployeeImport = runEmployeeImport;
// ======================= ແກ້ໄຂຫຼາຍຄົນເທື່ອດຽວ =======================
/** ຊ່ອງທີ່ຕັ້ງຫຼາຍຄົນພ້ອມກັນໄດ້ — ສ່ວນອື່ນ (ເງິນເດືອນ, ສະກຸນເງິນ, ເລກບັດ, ສັນຍາ…) ແກ້ທີລະຄົນໃນຟອມ */
exports.BULK_FIELDS = [
    "department_id", "position_id", "branch_id", "scan_any_branch", "shift_id", "attendance_mode",
    "reports_to_id", "employee_type_id", "start_date", "bank_id", "wage_type",
];
/** ກວດຄ່າທີ່ຈະຕັ້ງ (ຄືກັນທຸກຄົນ) — ຄືນຄ່າທີ່ສະອາດ ຫຼື error */
const bulkValue = async (field, raw) => {
    const id = Number(raw) || null;
    const active = async (model, label) => {
        if (!id)
            return { value: null };
        const row = await model.findByPk(id, { attributes: ["_uuid", "status"] });
        if (!row)
            return { error: `ບໍ່ພົບ${label}` };
        if (Number(row.status) !== 1)
            return { error: `${label}ນີ້ຖືກປິດແລ້ວ` };
        return { value: id };
    };
    switch (field) {
        case "department_id":
            if (!id)
                return { error: "ກະລຸນາເລືອກພະແນກ" };
            return active(department_1.default, "ພະແນກ");
        case "position_id": return active(position_1.default, "ຕຳແໜ່ງ");
        case "branch_id": return active(branch_1.default, "ສາຂາ");
        case "shift_id": return active(shift_1.default, "ກະ");
        case "scan_any_branch": return { value: Number(raw) === 1 ? 1 : 0 };
        case "attendance_mode": {
            const mode = Number(raw) || workCalendar_1.ATT_NORMAL;
            return workCalendar_1.ATT_MODES.includes(mode) ? { value: mode } : { error: "ຮູບແບບການເຂົ້າວຽກບໍ່ຖືກຕ້ອງ" };
        }
        case "reports_to_id": {
            if (!id)
                return { value: null };
            const boss = await employee_1.default.findByPk(id, { attributes: ["_uuid", "work_status"] });
            return boss && Number(boss.work_status) === WORKING ? { value: id } : { error: "ຫົວໜ້າຕ້ອງເປັນພະນັກງານທີ່ເຮັດວຽກຢູ່" };
        }
        case "employee_type_id": {
            const error = await (0, hrOptionController_1.optionError)("employee_type", id);
            return error ? { error } : { value: id };
        }
        case "start_date": {
            const date = (0, bansiHelpers_1.toDateOnly)(raw);
            return date ? { value: date } : { error: "ກະລຸນາເລືອກວັນເຂົ້າວຽກ" };
        }
        case "bank_id": {
            if (!id)
                return { error: "ກະລຸນາເລືອກທະນາຄານ" };
            return (await bankModel_1.default.findByPk(id, { attributes: ["_uuid"] })) ? { value: id } : { error: "ບໍ່ພົບທະນາຄານທີ່ເລືອກ" };
        }
        case "wage_type": return { value: Number(raw) === 2 ? 2 : 1 };
    }
};
/** ຄ່າເກົ່າ = ຄ່າໃໝ່ບໍ (ຕົວເລກ / ວັນທີ / null) */
const sameValue = (a, b) => String(a ?? "") === String(b ?? "");
/**
 * PUT /employee/bulk { ids, field, value } — ຕັ້ງຄ່າດຽວໃຫ້ຫຼາຍຄົນ.
 * ພະແນກ / ຕຳແໜ່ງ / ສາຂາ: ສະເພາະຜູ້ມີສິດອະນຸມັດການເຄື່ອນໄຫວ (ຄືກັບແກ້ໃນຟອມ) ແລະ ເກັບປະຫວັດລາຍຄົນ.
 * ຄົນທີ່ຕັ້ງບໍ່ໄດ້ (ເຊັ່ນ ບໍ່ມີເລກບັນຊີ, ສາຍລາຍງານວົນ) ຂ້າມ ແລະ ບອກເຫດຜົນ; ໃບເງິນເດືອນຮ່າງຄິດໃໝ່ທັນທີ
 */
const bulkUpdateEmployees = async (req, res) => {
    try {
        const field = String(req.body?.field ?? "");
        if (!exports.BULK_FIELDS.includes(field)) {
            res.status(400).json({ message: "ຊ່ອງນີ້ແກ້ຫຼາຍຄົນພ້ອມກັນບໍ່ໄດ້ — ແກ້ທີລະຄົນໃນຟອມພະນັກງານ" });
            return;
        }
        const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (!ids.length) {
            res.status(400).json({ message: "ກະລຸນາເລືອກພະນັກງານ" });
            return;
        }
        if (movementController_1.LOCKED_EMPLOYEE_FIELDS.includes(field) && !(await (0, movementController_1.approverUser)(req))) {
            res.status(403).json({ message: "ພະແນກ / ຕຳແໜ່ງ / ສາຂາ ຕັ້ງຫຼາຍຄົນໄດ້ສະເພາະຜູ້ມີສິດອະນຸມັດການເຄື່ອນໄຫວພະນັກງານ" });
            return;
        }
        const checked = await bulkValue(field, req.body?.value);
        if ("error" in checked) {
            res.status(400).json({ message: checked.error });
            return;
        }
        const value = checked.value;
        const rows = await employee_1.default.findAll({
            where: { _uuid: { [sequelize_1.Op.in]: ids } },
            attributes: ["_uuid", "emp_code", "first_name", "last_name", "work_status", "end_date", "bank_account_no", field],
            raw: true,
        });
        // ສາຍລາຍງານ: ຫົວໜ້າ ແລະ ຫົວໜ້າຂອງຫົວໜ້າ… — ຄົນທີ່ຢູ່ໃນສາຍນີ້ລາຍງານຕໍ່ຫົວໜ້າຄົນນີ້ບໍ່ໄດ້ (ວົນກັນ)
        const chain = new Set();
        if (field === "reports_to_id" && value) {
            const all = await employee_1.default.findAll({ attributes: ["_uuid", "reports_to_id"], raw: true });
            const up = new Map(all.map((r) => [Number(r._uuid), Number(r.reports_to_id) || null]));
            for (let id = Number(value); id && !chain.has(id); id = up.get(id) ?? null)
                chain.add(id);
        }
        const skipped = [];
        const changed = [];
        let unchanged = 0;
        for (const row of rows) {
            const name = [row.emp_code, row.first_name, row.last_name].filter(Boolean).join(" ");
            const skip = (reason) => skipped.push({ id: row._uuid, name, reason });
            if (field === "reports_to_id" && value && chain.has(Number(row._uuid))) {
                skip(Number(row._uuid) === Number(value) ? "ລາຍງານຕໍ່ຕົນເອງບໍ່ໄດ້" : "ສາຍລາຍງານວົນກັນ — ຫົວໜ້າທີ່ເລືອກຢູ່ໃຕ້ຄົນນີ້");
                continue;
            }
            if (field === "attendance_mode" && value !== workCalendar_1.ATT_NORMAL && Number(row.work_status) !== WORKING) {
                skip("ລາອອກແລ້ວ");
                continue;
            }
            if (field === "start_date" && row.end_date && String(row.end_date) < String(value)) {
                skip("ວັນເຂົ້າວຽກຫຼັງວັນລາອອກ");
                continue;
            }
            if (field === "bank_id" && !row.bank_account_no) {
                skip("ບໍ່ມີເລກບັນຊີ — ປ້ອນເລກບັນຊີໃນຟອມກ່ອນ");
                continue;
            }
            if (sameValue(row[field], value)) {
                unchanged++;
                continue;
            }
            changed.push(row);
        }
        const changedIds = changed.map((r) => Number(r._uuid));
        if (changedIds.length) {
            await employee_1.default.update({ [field]: value, updatedAt: new Date() }, { where: { _uuid: { [sequelize_1.Op.in]: changedIds } } });
            // ປະຫວັດການແກ້ໄຂລາຍຄົນ (ຊ່ອງດຽວກັບທີ່ເກັບຕອນແກ້ໃນຟອມ)
            if (auditRoutes_1.EMPLOYEE_FIELDS.includes(field)) {
                const user = Number(req.user?.sub) || null;
                const at = new Date();
                await auditLog_1.default.bulkCreate(changed.map((r) => ({
                    at, user_id: user, action: "update", entity: "employee", entity_id: Number(r._uuid),
                    label: [r.emp_code, r.first_name, r.last_name].filter(Boolean).join(" ").slice(0, 150) || null,
                    changes: JSON.stringify({ [field]: [r[field] ?? null, value] }),
                })));
            }
            // ພະແນກ / ສາຂາ / ກະ / ຮູບແບບການເຂົ້າວຽກ / ວັນເຂົ້າວຽກ / ທະນາຄານ / ປະເພດຄ່າຈ້າງ ມີຜົນກັບໃບເງິນເດືອນຮ່າງ
            if (field !== "reports_to_id" && field !== "employee_type_id")
                await (0, payrollController_1.syncDraftPayrolls)(changedIds);
        }
        res.status(200).json({
            message: "Successfully updated employees",
            data: { updated: changedIds.length, unchanged, skipped, missing: ids.length - rows.length },
        });
    }
    catch (error) {
        (0, bansiHelpers_1.sendError)(res, error, "Error updating employees");
    }
};
exports.bulkUpdateEmployees = bulkUpdateEmployees;
