import bcrypt from "bcryptjs";
import sequelize from "../config/database";
import Users from "../models/userModel";
import TypeUser, { USER_TYPE } from "../models/typeUserModel";
import { runAutoSync } from "../utils/autoSync";
import { maxid } from "../utils";
import Company from "../models/company";
import { runAsCompany } from "../utils/tenant";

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

  await sequelize.authenticate();
  await runAutoSync();

  if (await Users.findOne({ where: { phones } })) {
    console.error(`❌ ເບີ ${phones} ມີຜູ້ໃຊ້ແລ້ວ`);
    process.exit(1);
  }

  // ຜູ້ດູແລລະບົບ — ສ້າງປະເພດໃຫ້ຖ້າຍັງບໍ່ມີ (ຄືກັບ seedDefaults)
  const [typeUser] = await TypeUser.findOrCreate({
    where: { _uuid: USER_TYPE.admin },
    defaults: { _uuid: USER_TYPE.admin, names: "ຜູ້ດູແລລະບົບ", status: 1 },
  });

  const company = companyArg
    ? await Company.findByPk(Number(companyArg))
    : await Company.findOne({ order: [["_uuid", "ASC"]] });
  if (!company) {
    console.error("❌ ບໍ່ພົບບໍລິສັດ — ເປີດ server ເທື່ອໜຶ່ງກ່ອນ (ສ້າງບໍລິສັດເລີ່ມຕົ້ນ) ຫຼື ກວດ company_id");
    process.exit(1);
  }

  const user = await runAsCompany(company._uuid, async () => Users.create({
    user_uuid: await maxid(Users, "user_uuid"),
    type_user: typeUser._uuid,
    user_name: userName,
    phones,
    password: bcrypt.hashSync(password, 10),
    status: 1,
    deletes: 1,
    updates: 1,
    creates: 1,
  }));
  console.log(`✅ ສ້າງຜູ້ໃຊ້ ${user.user_name} (${user.phones}) user_uuid=${user.user_uuid} ບໍລິສັດ #${company._uuid}`);
  await sequelize.close();
};

main().catch(async (error) => {
  console.error("❌", (error as any)?.parent?.sqlMessage ?? error);
  await sequelize.close();
  process.exit(1);
});
