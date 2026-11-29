import bcrypt from "bcryptjs";
import sequelize from "../config/database";
import PlatformAdmin from "../models/platformAdmin";
import { runAutoSync } from "../utils/autoSync";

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

  await sequelize.authenticate();
  await runAutoSync();

  const hash = bcrypt.hashSync(password, 10);
  const existing = await PlatformAdmin.findOne({ where: { phone } });
  if (existing) {
    await existing.update({ password: hash, status: 1, updatedAt: new Date() } as any);
    console.log(`✅ ຕັ້ງລະຫັດໃໝ່ ແລະ ເປີດບັນຊີ ${existing.name} (${phone})`);
  } else {
    const row = await PlatformAdmin.create({ name, phone, password: hash, status: 1 } as any);
    console.log(`✅ ສ້າງບັນຊີເຈົ້າຂອງລະບົບ ${row.name} (${phone}) #${row._uuid}`);
  }
  await sequelize.close();
};

main().catch(async (error) => {
  console.error("❌", (error as any)?.parent?.sqlMessage ?? error);
  await sequelize.close().catch(() => undefined);
  process.exit(1);
});
