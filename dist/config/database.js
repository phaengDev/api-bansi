"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const dbPort = Number(process.env.DB_PORT || 3306);
const connectTimeout = Number(process.env.DB_CONNECT_TIMEOUT_MS || 10000);
/**
 * ຈຳນວນເຊື່ອມຕໍ່ DB ພ້ອມກັນສູງສຸດ — ຄ່າເລີ່ມຕົ້ນຂອງ Sequelize ແມ່ນ 5 ແລະ ປິດທຸກ 10 ວິນາທີທີ່ວ່າງ: ຫຼາຍຄົນໃຊ້ພ້ອມກັນຕ້ອງຕໍ່ຄິວ
 * ແລະ ທຸກເທື່ອທີ່ກັບມາໃຊ້ຕ້ອງເຊື່ອມຕໍ່ໃໝ່
 */
const maxConnections = Number(process.env.DB_POOL_MAX || 20);
const sequelize = new sequelize_1.Sequelize(process.env.DB_NAME, process.env.DB_USER, process.env.DB_PASS, {
    host: process.env.DB_HOST,
    port: dbPort,
    dialect: process.env.DB_DIALECT,
    logging: false,
    pool: { max: maxConnections, min: 2, idle: 300000, acquire: 30000, evict: 30000 },
    dialectOptions: {
        connectTimeout,
        keepAliveInitialDelay: 30000,
    },
});
exports.default = sequelize;
