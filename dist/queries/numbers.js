"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.nextNumber = void 0;
const sequelize_1 = require("sequelize");
/** ລະຫັດຖັດໄປແບບ PREFIX000001 = ເລກສູງສຸດທີ່ມີ + 1 (ລະຫັດທີ່ພິມເອງ ແລະ ບໍ່ແມ່ນຕົວເລກ ບໍ່ນັບ) */
const nextNumber = async (model, field, prefix, digits = 6, t) => {
    const tail = (0, sequelize_1.fn)("SUBSTRING", (0, sequelize_1.col)(field), prefix.length + 1);
    const row = await model.findOne({
        attributes: [[(0, sequelize_1.fn)("MAX", (0, sequelize_1.cast)(tail, "UNSIGNED")), "last"]],
        where: { [sequelize_1.Op.and]: [{ [field]: { [sequelize_1.Op.like]: `${prefix}%` } }, (0, sequelize_1.where)(tail, { [sequelize_1.Op.regexp]: "^[0-9]+$" })] },
        raw: true, transaction: t,
    });
    return `${prefix}${String((Number(row?.last) || 0) + 1).padStart(digits, "0")}`;
};
exports.nextNumber = nextNumber;
