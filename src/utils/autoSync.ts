import { ModelStatic, QueryTypes } from "sequelize";
import sequelize from "../config/database";
import { limiter, tablesInDb } from "./schemaInfo";

/**
 * ສ້າງ/ປັບຕາຕະລາງໃຫ້ກົງກັບ model ເອງຕອນເປີດ server — ໃຊ້ແທນ Model.sync() (MySQL/MariaDB):
 * - ຍັງບໍ່ມີຕາຕະລາງ → ສ້າງໃໝ່; ມີແລ້ວ → ບໍ່ສ້າງຊ້ຳ ແລະ ບໍ່ລຶບຂໍ້ມູນ
 * - rename { ຊື່ເກົ່າ: "ຊື່ໃໝ່" } → ປ່ຽນຊື່ຖັນໃນ DB (ຂໍ້ມູນຢູ່ຄືເດີມ) — ຕ້ອງບອກເອງ ເພາະລະບົບແຍກບໍ່ອອກວ່າ
 *   ປ່ຽນຊື່ ຫຼື ລຶບຟີວເກົ່າແລ້ວເພີ່ມຟີວໃໝ່
 * - ຟີວໃໝ່ໃນ model → ເພີ່ມຖັນ ຢູ່ຕຳແໜ່ງດຽວກັບໃນ model
 * - ຍ້າຍລຳດັບຟີວໃນ model → ຍ້າຍຖັນໃນ DB ໃຫ້ລຽງຕາມ
 * - retype ["ຖັນ"] → ປ່ຽນ type ຂອງຖັນທີ່ມີແລ້ວໃຫ້ຄື model ເມື່ອບໍ່ກົງ (ສະເພາະຖັນທີ່ບອກ — ໃຊ້ຂະຫຍາຍເທົ່ານັ້ນ ເຊັ່ນ INT → DECIMAL)
 * ບໍ່ລຶບຖັນທີ່ເອົາອອກຈາກ model, ບໍ່ປ່ຽນ type ຂອງຖັນອື່ນທີ່ມີແລ້ວ, ບໍ່ສ້າງ foreign key constraint
 * (ຄື sql/create_bansi_settings.sql — ກັນສ້າງບໍ່ໄດ້ເພາະຕາຕະລາງປາຍທາງຍັງບໍ່ມີ ຫຼື type ບໍ່ກົງ)
 *
 * ໃຊ້: ທ້າຍໄຟລ໌ model ຂຽນ autoSync(Tax) ຫຼື autoSync(Tax, { rename: { name_la: "name" } })
 */
type AutoSyncOptions = { rename?: Record<string, string>; retype?: string[] };

const registry: { model: ModelStatic<any>; options: AutoSyncOptions }[] = [];

export const autoSync = (model: ModelStatic<any>, options: AutoSyncOptions = {}) => {
  registry.push({ model, options });
};

const q = (name: string) => `\`${name}\``;

/** ຖັນໃນ DB ຕາມລຳດັບ → ຄຳນິຍາມເຕັມຈາກ SHOW CREATE TABLE (ໃຊ້ຕອນຍ້າຍ/ປ່ຽນຊື່ ໃຫ້ type, default, collation ຄືເດີມ) */
const readColumns = async (table: string) => {
  const [row] = await sequelize.query<Record<string, string>>(`SHOW CREATE TABLE ${q(table)}`, {
    type: QueryTypes.SELECT,
  });
  const columns = new Map<string, string>();
  for (const line of row["Create Table"].split("\n")) {
    const match = line.match(/^\s+`([^`]+)` (.+?),?$/);
    if (match) columns.set(match[1], match[2]);
  }
  return columns;
};

/** ຟີວຂອງ model ຕາມລຳດັບທີ່ປະກາດ (ບໍ່ລວມ VIRTUAL) ໂດຍຕັດ references ຂອງ belongsTo ອອກ */
const modelColumns = (model: ModelStatic<any>) =>
  Object.entries(model.getAttributes())
    .filter(([, attr]) => (attr.type as any)?.key !== "VIRTUAL")
    .map(([key, attr]) => {
      const { references, onDelete, onUpdate, ...rest } = attr as any;
      return { field: (attr.field ?? key) as string, attr: rest };
    });

/** ຕາຕະລາງ (ຕົວພິມນ້ອຍ) → ປະເພດ — ຈາກ tablesInDb ຕອນເລີ່ມ + ຕາຕະລາງທີ່ສ້າງໃນຮອບນີ້ */
type Tables = Map<string, string>;
const isBaseTable = (tables: Tables, table: string) => tables.get(table.toLowerCase()) === "BASE TABLE";

/** known = ຖັນທີ່ອ່ານລ່ວງໜ້າ (SHOW CREATE TABLE) ຂອງຕາຕະລາງນີ້ — ບໍ່ມີ = ອ່ານເອງ */
const syncTable = async (model: ModelStatic<any>, { rename = {}, retype = [] }: AutoSyncOptions, tables: Tables, known?: Promise<Map<string, string>>) => {
  const qi = sequelize.getQueryInterface();
  const table = model.tableName;
  const fields = modelColumns(model);
  const log = (change: string) => console.log(`🛠️  ${table}: ${change}`);

  if (!isBaseTable(tables, table)) {
    await qi.createTable(table, Object.fromEntries(fields.map(({ field, attr }) => [field, attr])), {
      charset: "utf8mb4",
    });
    tables.set(table.toLowerCase(), "BASE TABLE");
    log("created");
    // ດັດຊະນີທີ່ປະກາດໃນ model (indexes) — ສ້າງພ້ອມຕາຕະລາງໃໝ່ເທົ່ານັ້ນ (ຕາຕະລາງເກົ່າບໍ່ແຕະ)
    for (const index of model.options.indexes ?? []) {
      await qi.addIndex(table, { fields: index.fields as string[], unique: index.unique });
    }
    return;
  }

  let columns = await (known ?? readColumns(table));

  for (const [from, to] of Object.entries(rename)) {
    const definition = columns.get(from);
    if (!definition || columns.has(to)) continue;
    await sequelize.query(`ALTER TABLE ${q(table)} CHANGE COLUMN ${q(from)} ${q(to)} ${definition}`);
    log(`rename ${from} → ${to}`);
    columns = await readColumns(table);
  }

  // ຍ້າຍຖັນທີ່ມີແລ້ວໃຫ້ລຽງຕາມ model — ຖັນທີ່ບໍ່ຢູ່ໃນ model ປະໄວ້ບ່ອນເດີມ
  const wanted = fields.map((f) => f.field).filter((f) => columns.has(f));
  const current = [...columns.keys()].filter((c) => wanted.includes(c));
  for (let i = 0; i < wanted.length; i++) {
    if (current[i] === wanted[i]) continue;
    const position = i === 0 ? "FIRST" : `AFTER ${q(wanted[i - 1])}`;
    await sequelize.query(`ALTER TABLE ${q(table)} MODIFY COLUMN ${q(wanted[i])} ${columns.get(wanted[i])} ${position}`);
    log(`move ${wanted[i]} ${position.replace(/`/g, "")}`);
    current.splice(current.indexOf(wanted[i]), 1);
    current.splice(i, 0, wanted[i]);
  }

  // ເພີ່ມຖັນໃໝ່ຕໍ່ຈາກຟີວກ່ອນໜ້າໃນ model
  for (let i = 0; i < fields.length; i++) {
    const { field, attr } = fields[i];
    if (columns.has(field)) continue;
    await qi.addColumn(table, field, { ...attr, ...(i === 0 ? { first: true } : { after: fields[i - 1].field }) });
    log(`add ${field}`);
  }

  // ປ່ຽນ type ຂອງຖັນທີ່ບອກໄວ້ (retype) ເມື່ອ DB ຍັງເປັນ type ເກົ່າ — ຂໍ້ມູນເດີມຢູ່ຄືເກົ່າ (ຂະຫຍາຍເທົ່ານັ້ນ)
  for (const field of retype) {
    const definition = columns.get(field);
    const attr = fields.find((f) => f.field === field)?.attr;
    if (!definition || !attr) continue;
    const wantedType = String((attr.type as any).toSql?.() ?? attr.type).toLowerCase().replace(/\s+/g, "");
    const currentType = definition.split(" ")[0].toLowerCase();
    if (currentType === wantedType) continue;
    await qi.changeColumn(table, field, attr);
    log(`retype ${field} ${currentType} → ${wantedType}`);
  }

  // ຖັນເກົ່າທີ່ເອົາອອກຈາກ model ແລ້ວ (autoSync ບໍ່ລຶບ) ແຕ່ຍັງ NOT NULL ແລະ ບໍ່ມີຄ່າຕັ້ງຕົ້ນ — model ບໍ່ສົ່ງຖັນນີ້ຕອນເພີ່ມແຖວ
  // ຈຶ່ງ error "Field 'x' doesn't have a default value" (ເຊັ່ນ tbl_position.department_id ຫຼັງຕຳແໜ່ງບໍ່ຂຶ້ນກັບພະແນກ)
  // → ໃຫ້ວ່າງໄດ້ (NULL); ຂໍ້ມູນເດີມບໍ່ປ່ຽນ
  const modelFields = new Set(fields.map((f) => f.field));
  for (const [column, definition] of columns) {
    if (modelFields.has(column)) continue;
    if (!/\bNOT NULL\b/i.test(definition) || /\b(DEFAULT|AUTO_INCREMENT|GENERATED)\b/i.test(definition)) continue;
    try {
      await sequelize.query(`ALTER TABLE ${q(table)} MODIFY COLUMN ${q(column)} ${definition.replace(/\bNOT NULL\b/i, "NULL")}`);
      log(`allow NULL in unused column ${column}`);
    } catch (error) {
      console.error(`❌ autoSync ${table}.${column} → NULL:`, (error as any)?.parent?.sqlMessage ?? error);
    }
  }
};

/** ເອີ້ນເທື່ອດຽວຫຼັງເຊື່ອມ DB ໄດ້ (App.ts) — ຕາຕະລາງໃດຜິດພາດ ບັນທຶກ log ແລ້ວເຮັດຕາຕະລາງອື່ນຕໍ່ */
export const runAutoSync = async () => {
  if (!["mysql", "mariadb"].includes(sequelize.getDialect())) {
    console.warn(`⚠️  autoSync ຮອງຮັບສະເພາະ MySQL/MariaDB — ຂ້າມ (${sequelize.getDialect()})`);
    return;
  }
  // ຕາຕະລາງທີ່ມີໃນ DB (query ດຽວ) + ໂຄງສ້າງຂອງແຕ່ລະຕາຕະລາງອ່ານລ່ວງໜ້າພ້ອມກັນ (ຄັ້ງລະ 8) — ການປ່ຽນແປງຍັງເຮັດທີລະຕາຕະລາງຄືເກົ່າ
  const tables = await tablesInDb();
  const limit = limiter(8);
  const ahead = new Map<string, Promise<Map<string, string>>>();
  for (const { model } of registry) {
    const table = model.tableName;
    if (!isBaseTable(tables, table) || ahead.has(table)) continue;
    const columns = limit(() => readColumns(table));
    // error ສະແດງຕອນ sync ຕາຕະລາງນັ້ນ (ຄືເກົ່າ) — ບໍ່ໃຫ້ເປັນ unhandled rejection ລະຫວ່າງລໍ
    columns.catch(() => undefined);
    ahead.set(table, columns);
  }
  for (const { model, options } of registry) {
    try {
      // model ທີສອງຂອງຕາຕະລາງດຽວກັນ ອ່ານໃໝ່ (ອັນທຳອິດອາດປ່ຽນຖັນແລ້ວ)
      const known = ahead.get(model.tableName);
      ahead.delete(model.tableName);
      await syncTable(model, options, tables, known);
    } catch (error) {
      console.error(`❌ autoSync ${model.tableName}:`, (error as any)?.parent?.sqlMessage ?? error);
    }
  }
};
