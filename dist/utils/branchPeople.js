"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ownPeople = void 0;
const employee_1 = __importDefault(require("../models/employee"));
const tenant_1 = require("./tenant");
const ownPeople = async () => {
    if (!(0, tenant_1.currentBranches)())
        return null;
    // Employee ຖືກກັ່ນຕາມສາຂາເອງ (branchScoped)
    const rows = await employee_1.default.findAll({ attributes: ["_uuid"], raw: true });
    return new Set(rows.map((row) => Number(row._uuid)));
};
exports.ownPeople = ownPeople;
