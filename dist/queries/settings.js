"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.payrollSettingRow = exports.accountSettingRow = exports.companyRow = void 0;
const accountSetting_1 = __importDefault(require("../models/accountSetting"));
const company_1 = __importDefault(require("../models/company"));
const payrollSetting_1 = __importDefault(require("../models/payrollSetting"));
const tenant_1 = require("../utils/tenant");
const remember_1 = require("./remember");
exports.companyRow = (0, remember_1.remember)([company_1.default], async () => (0, remember_1.rowOf)(await company_1.default.findOne({ where: (0, tenant_1.ownCompanyWhere)(), order: [["_uuid", "ASC"]] })));
exports.accountSettingRow = (0, remember_1.remember)([accountSetting_1.default], async () => (0, remember_1.rowOf)(await accountSetting_1.default.findOne({ order: [["_uuid", "ASC"]] })));
exports.payrollSettingRow = (0, remember_1.remember)([payrollSetting_1.default], async () => (0, remember_1.rowOf)(await payrollSetting_1.default.findOne({ order: [["_uuid", "ASC"]] })));
