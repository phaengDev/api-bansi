"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cashAccountOf = void 0;
const treasuryAcount_1 = __importDefault(require("../../models/treasuryAcount"));
const typeTreasury_1 = __importDefault(require("../../models/typeTreasury"));
const currencyModel_1 = __importDefault(require("../../models/currencyModel"));
const payCurrency_1 = require("./payCurrency");
/**
 * ບັນຊີເງິນຄັງທີ່ຮັບ / ຈ່າຍເງິນຂອງເອກະສານ HR (ເງິນເບີກ, ສະເໜີງົບ) — ລັອກແຖວ; ຕ້ອງເປີດໃຊ້ງານ ແລະ ເປັນສະກຸນດຽວກັບເອກະສານ.
 * what = ຊື່ເອກະສານໃນຂໍ້ຄວາມ
 */
const cashAccountOf = async (accountId, fx, what, t) => {
    const account = await treasuryAcount_1.default.findByPk(accountId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!account || Number(account.status) !== 1)
        return { error: "ບັນຊີເງິນຄັງບໍ່ມີ ຫຼື ປິດໃຊ້ງານແລ້ວ" };
    const type = await typeTreasury_1.default.findByPk(account.type_treasuryid, {
        include: [{ model: currencyModel_1.default, as: "currency", attributes: ["_id", "name"] }],
        transaction: t,
    });
    if ((await (0, payCurrency_1.currencyFx)(type?.currency?._id)).currency_id !== fx.currency_id) {
        return { error: `${what}ເປັນສະກຸນ ${fx.code} — ໃຊ້ໄດ້ສະເພາະບັນຊີສະກຸນ ${fx.code}` };
    }
    return account;
};
exports.cashAccountOf = cashAccountOf;
