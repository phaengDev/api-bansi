"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const database_1 = __importDefault(require("../config/database"));
const userModel_1 = __importDefault(require("../models/userModel"));
const typeUserModel_1 = __importStar(require("../models/typeUserModel"));
const autoSync_1 = require("../utils/autoSync");
const utils_1 = require("../utils");
const company_1 = __importDefault(require("../models/company"));
const tenant_1 = require("../utils/tenant");
/**
 * ສ້າງຜູ້ໃຊ້ຄົນທຳອິດ (route /user/create ຕ້ອງ login ກ່ອນ ຈຶ່ງໃຊ້ສ້າງຄົນທຳອິດບໍ່ໄດ້)
 * ໃຊ້: npm run create-admin -- <phones> <password> [user_name] [company_id]
 * company_id ບໍ່ໃສ່ = ບໍລິສັດທຳອິດ (ຕິດຕັ້ງບໍລິສັດດຽວ); ເບີໂທຫ້າມຊ້ຳທົ່ວລະບົບ
 */
const main = async () => {
    const [phones, password, userName = "admin", companyArg] = process.argv.slice(2);
    if (!phones || !password) {
        console.error("ໃຊ້: npm run create-admin -- <phones> <password> [user_name]");
        process.exit(1);
    }
    await database_1.default.authenticate();
    await (0, autoSync_1.runAutoSync)();
    if (await userModel_1.default.findOne({ where: { phones } })) {
        console.error(`❌ ເບີ ${phones} ມີຜູ້ໃຊ້ແລ້ວ`);
        process.exit(1);
    }
    // ຜູ້ດູແລລະບົບ — ສ້າງປະເພດໃຫ້ຖ້າຍັງບໍ່ມີ (ຄືກັບ seedDefaults)
    const [typeUser] = await typeUserModel_1.default.findOrCreate({
        where: { _uuid: typeUserModel_1.USER_TYPE.admin },
        defaults: { _uuid: typeUserModel_1.USER_TYPE.admin, names: "ຜູ້ດູແລລະບົບ", status: 1 },
    });
    const company = companyArg
        ? await company_1.default.findByPk(Number(companyArg))
        : await company_1.default.findOne({ order: [["_uuid", "ASC"]] });
    if (!company) {
        console.error("❌ ບໍ່ພົບບໍລິສັດ — ເປີດ server ເທື່ອໜຶ່ງກ່ອນ (ສ້າງບໍລິສັດເລີ່ມຕົ້ນ) ຫຼື ກວດ company_id");
        process.exit(1);
    }
    const user = await (0, tenant_1.runAsCompany)(company._uuid, async () => userModel_1.default.create({
        user_uuid: await (0, utils_1.maxid)(userModel_1.default, "user_uuid"),
        type_user: typeUser._uuid,
        user_name: userName,
        phones,
        password: bcryptjs_1.default.hashSync(password, 10),
        status: 1,
        deletes: 1,
        updates: 1,
        creates: 1,
    }));
    console.log(`✅ ສ້າງຜູ້ໃຊ້ ${user.user_name} (${user.phones}) user_uuid=${user.user_uuid} ບໍລິສັດ #${company._uuid}`);
    await database_1.default.close();
};
main().catch(async (error) => {
    console.error("❌", error?.parent?.sqlMessage ?? error);
    await database_1.default.close();
    process.exit(1);
});
