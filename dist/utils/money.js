"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.round2 = void 0;
/** ປັດ 2 ຕຳແໜ່ງ — DECIMAL ຈາກ DB (string) ກໍ່ໄດ້; ບໍ່ແມ່ນຕົວເລກ = 0 */
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
exports.round2 = round2;
