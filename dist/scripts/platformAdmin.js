"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const database_1 = __importDefault(require("../config/database"));
const platformAdmin_1 = __importDefault(require("../models/platformAdmin"));
const autoSync_1 = require("../utils/autoSync");
/**
 * ສ້າງ / ຕັ້ງລະຫັດໃໝ່ ບັນຊີເຈົ້າຂອງລະບົບ (Ensure Line Office) — ບັນຊີທຳອິດສ້າງໃນ office ບໍ່ໄດ້ (ຕ້ອງ login ກ່ອນ)
 * ໃຊ້: npm run platform-admin -- <ເບີໂທ> <ລະຫັດຜ່ານ> [ຊື່]
 * ເບີມີແລ້ວ = ຕັ້ງລະຫັດໃໝ່ ແລະ ເປີດບັນຊີຄືນ (ກູ້ບັນຊີເມື່ອລືມລະຫັດ)
 */
const main = async () => {
    const [rawPhone, password, name = "Owner"] = process.argv.slice(2);
    const phone = String(rawPhone ?? "").replace(/[\s-]/g, "");
    if (!/^\d{6,20}$/.test(phone) || !password || password.length < 8) {
        console.error("ໃຊ້: npm run platform-admin -- <ເບີໂທ 6–20 ຕົວເລກ> <ລະຫັດຜ່ານ ຢ່າງໜ້ອຍ 8 ຕົວ> [ຊື່]");
        process.exit(1);
    }
    await database_1.default.authenticate();
    await (0, autoSync_1.runAutoSync)();
    const hash = bcryptjs_1.default.hashSync(password, 10);
    const existing = await platformAdmin_1.default.findOne({ where: { phone } });
    if (existing) {
        await existing.update({ password: hash, status: 1, updatedAt: new Date() });
        console.log(`✅ ຕັ້ງລະຫັດໃໝ່ ແລະ ເປີດບັນຊີ ${existing.name} (${phone})`);
    }
    else {
        const row = await platformAdmin_1.default.create({ name, phone, password: hash, status: 1 });
        console.log(`✅ ສ້າງບັນຊີເຈົ້າຂອງລະບົບ ${row.name} (${phone}) #${row._uuid}`);
    }
    await database_1.default.close();
};
main().catch(async (error) => {
    console.error("❌", error?.parent?.sqlMessage ?? error);
    await database_1.default.close().catch(() => undefined);
    process.exit(1);
});
