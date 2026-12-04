import { Sequelize } from "sequelize";
import dotenv from "dotenv";
dotenv.config();

const dbPort = Number(process.env.DB_PORT || 3306);
const connectTimeout = Number(process.env.DB_CONNECT_TIMEOUT_MS || 10000);
/**
 * ຈຳນວນເຊື່ອມຕໍ່ DB ພ້ອມກັນສູງສຸດ — ຄ່າເລີ່ມຕົ້ນຂອງ Sequelize ແມ່ນ 5 ແລະ ປິດທຸກ 10 ວິນາທີທີ່ວ່າງ: ຫຼາຍຄົນໃຊ້ພ້ອມກັນຕ້ອງຕໍ່ຄິວ
 * ແລະ ທຸກເທື່ອທີ່ກັບມາໃຊ້ຕ້ອງເຊື່ອມຕໍ່ໃໝ່
 */
const maxConnections = Number(process.env.DB_POOL_MAX || 20);

const sequelize = new Sequelize(
  process.env.DB_NAME as string,
  process.env.DB_USER as string,
  process.env.DB_PASS as string,
  {
    host: process.env.DB_HOST,
    port: dbPort,
    dialect: process.env.DB_DIALECT as any,
    logging: false,
    pool: { max: maxConnections, min: 2, idle: 300000, acquire: 30000, evict: 30000 },
    dialectOptions: {
      connectTimeout,
      keepAliveInitialDelay: 30000,
    },
  }
);

export default sequelize;
