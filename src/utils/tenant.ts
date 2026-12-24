import { AsyncLocalStorage } from "node:async_hooks";
import { DataTypes, Op, type ModelStatic, type WhereOptions } from "sequelize";

/**
 * ຫຼາຍບໍລິສັດໃນ api + DB ດຽວ (multi-tenant) — ທຸກຕາຕະລາງຂອງບໍລິສັດມີຖັນ company_id (= tbl_company._uuid).
 *
 * ບໍລິສັດຂອງ request ມາຈາກ token (verifyToken → runAsCompany) ແລ້ວຢູ່ໃນ AsyncLocalStorage ຕະຫຼອດ request;
 * model ທີ່ເອີ້ນ companyScoped() ຖືກກັ່ນເອງທຸກ query — controller ບໍ່ຕ້ອງໃສ່ company_id ເອງ:
 *   - ອ່ານ / ນັບ / sum-max-min (aggregate) / increment → WHERE company_id = ບໍລິສັດປັດຈຸບັນ (ລວມທັງ include)
 *   - ສ້າງ → ໃສ່ company_id ເອງ (ສົ່ງມາຈາກ body ກໍ່ຖືກທັບ); ແກ້ / ລຶບ ແບບ bulk → ກັ່ນ WHERE ຄືກັນ; ຍ້າຍແຖວໄປບໍລິສັດອື່ນບໍ່ໄດ້
 * ບໍ່ມີບໍລິສັດໃນ context (login, ລິ້ງເຊັນ, script, ຕອນເປີດ server) = ບໍ່ກັ່ນ — ວຽກທີ່ເຮັດແທນບໍລິສັດ ຕ້ອງຫໍ່ດ້ວຍ runAsCompany.
 * SQL ດິບ (sequelize.query) ບໍ່ຜ່ານ hook — ຕ້ອງໃສ່ company_id ເອງ (companySql)
 *
 * ຕາຕະລາງກາງທີ່ໃຊ້ຮ່ວມກັນ (ບໍ່ມີ company_id): tbl_company, tbl_currency, tbl_banks, tbl_province, tbl_district,
 * tbl_otp, tbl_app_release, tbl_app_link, tbl_device_token, tbl_typeuser, tbl_welfare_item (ລາຍການສະຫວັດດີການທີ່ເຈົ້າຂອງລະບົບບັນທຶກ)
 */

type TenantContext = {
  companyId: number | null;
  /** ສາຂາທີ່ຜູ້ໃຊ້ຂອງ request ນີ້ຈັດການໄດ້ (utils/branchScope) — ບໍ່ມີ / null = ທຸກສາຂາ */
  branches?: number[] | null;
};

const store = new AsyncLocalStorage<TenantContext>();

/** ບໍລິສັດຂອງ request / ວຽກທີ່ກຳລັງເຮັດ — null = ລະບົບ (ບໍ່ກັ່ນ) */
export const currentCompanyId = (): number | null => store.getStore()?.companyId ?? null;

/** ເຮັດ fn ໃນນາມບໍລິສັດນີ້ (ທຸກ query ທີ່ເກີດຈາກ fn ລວມທັງ async ຖືກກັ່ນ) */
export const runAsCompany = <T>(companyId: number, fn: () => T): T => store.run({ companyId }, fn);

/** ເຮັດ fn ແບບລະບົບ (ບໍ່ກັ່ນບໍລິສັດ) — ໃຊ້ສະເພາະວຽກທີ່ຕ້ອງເຫັນທຸກບໍລິສັດແທ້ໆ */
export const runAsSystem = <T>(fn: () => T): T => store.run({ companyId: null }, fn);

/** ຂອບເຂດສາຂາຂອງ request ນີ້ — null = ທຸກສາຂາ */
export const currentBranches = (): number[] | null => store.getStore()?.branches ?? null;

/** ເຮັດ fn ໂດຍເຫັນສະເພາະພະນັກງານຂອງສາຂາເຫຼົ່ານີ້ (null = ທຸກສາຂາ) — ບໍລິສັດຄືເກົ່າ */
export const runInBranches = <T>(branches: number[] | null, fn: () => T): T => store.run({ companyId: currentCompanyId(), branches }, fn);

/** ເຮັດ fn ໂດຍເຫັນທຸກສາຂາຂອງບໍລິສັດ — ວຽກທີ່ຕ້ອງຮູ້ທັງບໍລິສັດ (ລະຫັດຖັດໄປ, ກວດຊ້ຳ, ຈຳນວນຕາມແພັກເກດ, ຄິດເງິນເດືອນ) */
export const acrossBranches = <T>(fn: () => T): T => runInBranches(null, fn);

/** ບໍລິສັດປັດຈຸບັນ ຫຼື error (ໃຊ້ໃນບ່ອນທີ່ຕ້ອງມີບໍລິສັດແນ່ນອນ ເຊັ່ນ SQL ດິບ) */
export const requireCompanyId = (): number => {
  const id = currentCompanyId();
  if (!id) throw new Error("No company in context");
  return id;
};

const scopedModels = new Set<ModelStatic<any>>();

export const isCompanyScoped = (model: ModelStatic<any>) => scopedModels.has(model);
export const companyScopedModels = () => [...scopedModels];

const andCompany = (where: WhereOptions | undefined, companyId: number): WhereOptions =>
  where && (typeof where !== "object" || Object.keys(where).length || Object.getOwnPropertySymbols(where).length)
    ? { [Op.and]: [where, { company_id: companyId }] }
    : { company_id: companyId };

/** include ທີ່ເປັນຕາຕະລາງຂອງບໍລິສັດ → ກັ່ນໃນ ON ເຊັ່ນກັນ (LEFT JOIN ຍັງເປັນ LEFT JOIN) */
const scopeIncludes = (includes: any[] | undefined, companyId: number) => {
  for (const include of includes ?? []) {
    if (include?.model && scopedModels.has(include.model)) {
      const hadWhere = include.where !== undefined;
      include.where = andCompany(include.where, companyId);
      if (include.required === undefined) include.required = hadWhere;
    }
    scopeIncludes(include?.include, companyId);
  }
};

/**
 * ໝາຍ model ເປັນຂໍ້ມູນຂອງບໍລິສັດ: ເພີ່ມຖັນ company_id (ທ້າຍຕາຕະລາງ — autoSync ເພີ່ມຖັນໃໝ່ຕໍ່ທ້າຍ ບໍ່ຍ້າຍຖັນເດີມ)
 * ແລະ hook ກັ່ນທຸກ query. ເອີ້ນກ່ອນ autoSync(Model) ໃນໄຟລ໌ model
 */
export const companyScoped = <M extends ModelStatic<any>>(model: M): M => {
  if (scopedModels.has(model)) return model;
  scopedModels.add(model);

  const raw = (model as any).rawAttributes as Record<string, any>;
  if (!raw.company_id) {
    raw.company_id = { type: DataTypes.INTEGER, allowNull: true, comment: "ບໍລິສັດ (tbl_company._uuid)" };
    (model as any).refreshAttributes();
  }

  model.addHook("beforeFind", "company", (options: any) => {
    const id = currentCompanyId();
    if (id) options.where = andCompany(options.where, id);
  });
  model.addHook("beforeFindAfterExpandIncludeAll", "company", (options: any) => {
    const id = currentCompanyId();
    if (id) scopeIncludes(options.include, id);
  });
  model.addHook("beforeCount", "company", (options: any) => {
    const id = currentCompanyId();
    if (id) options.where = andCompany(options.where, id);
  });
  model.addHook("beforeCreate", "company", (instance: any) => {
    const id = currentCompanyId();
    if (id) instance.set("company_id", id);
  });
  model.addHook("beforeBulkCreate", "company", (instances: any[]) => {
    const id = currentCompanyId();
    if (id) instances.forEach((instance) => instance.set("company_id", id));
  });
  model.addHook("beforeUpdate", "company", (instance: any) => {
    // ຍ້າຍແຖວໄປບໍລິສັດອື່ນບໍ່ໄດ້
    if (currentCompanyId() && instance.changed("company_id")) instance.set("company_id", instance.previous("company_id"));
  });
  model.addHook("beforeBulkUpdate", "company", (options: any) => {
    const id = currentCompanyId();
    if (!id) return;
    options.where = andCompany(options.where, id);
    if (options.attributes) delete options.attributes.company_id;
  });
  model.addHook("beforeBulkDestroy", "company", (options: any) => {
    const id = currentCompanyId();
    if (id) options.where = andCompany(options.where, id);
  });
  model.addHook("beforeUpsert", "company", (values: any) => {
    const id = currentCompanyId();
    if (id) values.company_id = id;
  });

  // sum / max / min ແລະ increment / decrement ບໍ່ຜ່ານ hook → ຫໍ່ໃຫ້ກັ່ນ
  const aggregate = (model as any).aggregate.bind(model);
  (model as any).aggregate = (field: string, fn: string, options: any = {}) => {
    const id = currentCompanyId();
    return aggregate(field, fn, id ? { ...options, where: andCompany(options.where, id) } : options);
  };
  const increment = (model as any).increment.bind(model);
  (model as any).increment = (fields: any, options: any = {}) => {
    const id = currentCompanyId();
    return increment(fields, id ? { ...options, where: andCompany(options.where, id) } : options);
  };
  return model;
};

/**
 * ເງື່ອນໄຂ company_id ສຳລັບ SQL ດິບ: `${companySql("e")}` → "e.company_id = 7" (ບໍ່ມີບໍລິສັດ = "1=1").
 * ຕົວເລກມາຈາກ token ທີ່ກວດແລ້ວ (ບໍ່ແມ່ນ input ຂອງຜູ້ໃຊ້) ຈຶ່ງໃສ່ກົງໄດ້
 */
export const companySql = (alias?: string) => {
  const id = currentCompanyId();
  if (!id) return "1=1";
  return `${alias ? `${alias}.` : ""}\`company_id\` = ${Number(id)}`;
};

/** ເງື່ອນໄຂຂອງແຖວ tbl_company ຂອງບໍລິສັດປັດຈຸບັນ — ບໍ່ມີ context (script / ລະບົບ) = ບໍ່ກັ່ນ (ໃຊ້ຄູ່ກັບ order _uuid ASC = ບໍລິສັດທຳອິດ) */
export const ownCompanyWhere = () => {
  const id = currentCompanyId();
  return id ? { _uuid: id } : {};
};
