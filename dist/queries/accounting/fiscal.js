"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.currentFiscalYear = void 0;
const fiscalYear_1 = __importDefault(require("../../models/fiscalYear"));
/** ປີການເງິນປັດຈຸບັນ (is_current 1) — ບໍ່ມີ = ປີຫຼ້າສຸດ; ຍັງບໍ່ມີປີການເງິນ = null */
const currentFiscalYear = () => fiscalYear_1.default.findOne({ order: [["is_current", "DESC"], ["start_date", "DESC"]] });
exports.currentFiscalYear = currentFiscalYear;
