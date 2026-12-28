"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatMessage = exports.ChatMember = exports.Chat = exports.CHAT_GROUP = exports.CHAT_DIRECT = void 0;
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
/**
 * ແຊັດຂອງພະນັກງານ (app ແລະ ເວັບ "ຂອງຂ້ອຍ" — ຫ້ອງດຽວກັນ) — ລົມ 2 ຄົນ ຫຼື ເປັນກຸ່ມ ພາຍໃນບໍລິສັດດຽວກັນ.
 * - Chat: ຫ້ອງລົມ. direct_key = "<id ນ້ອຍ>:<id ໃຫຍ່>" ຂອງ 2 ຄົນ (UNIQUE — ຄູ່ດຽວກັນມີຫ້ອງດຽວ), ກຸ່ມ = null
 * - ChatMember: ໃຜຢູ່ໃນຫ້ອງ + ອ່ານຮອດຂໍ້ຄວາມໃດ. ອອກຈາກກຸ່ມ = left_at (ແຖວຍັງຢູ່ — ເພີ່ມຄືນໄດ້)
 * - ChatMessage: ຂໍ້ຄວາມ; ລຶບ = deleted_at (ເນື້ອໃນ ແລະ ໄຟລ໌ຖືກລຶບແທ້, ເຫຼືອແຕ່ແຖວ "ຖືກລຶບແລ້ວ")
 */
exports.CHAT_DIRECT = "direct";
exports.CHAT_GROUP = "group";
class Chat extends sequelize_1.Model {
}
exports.Chat = Chat;
Chat.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    /** direct | group */
    kind: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: false
    },
    /** ຊື່ກຸ່ມ */
    name: sequelize_1.DataTypes.STRING(100),
    direct_key: {
        type: sequelize_1.DataTypes.STRING(40),
        unique: true
    },
    /**
     * ຫ້ອງຂອງພະນັກງານກັບຜູ້ປະເມີນ: ທັງສອງຝ່າຍໄດ້ຮັບແຈ້ງແລ້ວວ່າ AI ອ່ານປະກອບການປະເມີນຜົນງານ — ອ່ານສະເພາະຂໍ້ຄວາມຫຼັງຈາກ id ນີ້
     * (hr/appraisalChat.ts). null = AI ບໍ່ອ່ານຫ້ອງນີ້
     */
    ai_after: sequelize_1.DataTypes.INTEGER,
    created_by: sequelize_1.DataTypes.INTEGER,
    /** ຂໍ້ຄວາມລ່າສຸດ (0 = ຍັງບໍ່ມີ) — ລຽງລາຍການຫ້ອງ */
    last_message_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
}, {
    sequelize: database_1.default,
    modelName: "Chat",
    tableName: "tbl_chat",
    timestamps: true
});
class ChatMember extends sequelize_1.Model {
}
exports.ChatMember = ChatMember;
const counter = { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 };
const flag = { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 0 };
ChatMember.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    chat_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    employee_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    /** 1 = ຜູ້ດູແລກຸ່ມ (ປ່ຽນຊື່, ເພີ່ມ / ເອົາຄົນອອກ) */
    admin: { ...flag },
    /** ອ່ານຮອດຂໍ້ຄວາມນີ້ (tbl_chat_message._uuid) — ✓✓ ສີຟ້າ */
    last_read_id: { ...counter },
    /** ຂໍ້ຄວາມມາຮອດແອັບແລ້ວຮອດອັນນີ້ — ✓✓ ສີເທົາ */
    last_delivered_id: { ...counter },
    /** ເຫັນສະເພາະຂໍ້ຄວາມຫຼັງຈາກນີ້ (ເຂົ້າກຸ່ມພາຍຫຼັງ / ລຶບແຊັດຂອງຕົນເອງ) */
    visible_from: { ...counter },
    /** 1 = ປິດສຽງ (ບໍ່ເດັ້ງຂຶ້ນຈໍ) */
    muted: { ...flag },
    /** 1 = ປັກໝຸດໄວ້ເທິງສຸດ */
    pinned: { ...flag },
    /** ອອກຈາກກຸ່ມແລ້ວ — null = ຍັງຢູ່ */
    left_at: sequelize_1.DataTypes.DATE,
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
}, {
    sequelize: database_1.default,
    modelName: "ChatMember",
    tableName: "tbl_chat_member",
    timestamps: true,
    indexes: [{ fields: ["chat_id", "employee_id"], unique: true }, { fields: ["employee_id"] }],
});
class ChatMessage extends sequelize_1.Model {
}
exports.ChatMessage = ChatMessage;
ChatMessage.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    chat_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    /** ຜູ້ສົ່ງ (system = ຄົນທີ່ເຮັດ ເຊັ່ນ ເພີ່ມຄົນເຂົ້າກຸ່ມ) */
    employee_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    /** text | image | file | voice | system (body = JSON ຂອງເຫດການໃນກຸ່ມ) */
    kind: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: false
    },
    /** ຂໍ້ຄວາມ / ຄຳບັນຍາຍຮູບ */
    body: sequelize_1.DataTypes.TEXT,
    /** ໄຟລ໌ໃນ private/chat-files (ບໍ່ມີ URL ສາທາລະນະ) */
    file_name: sequelize_1.DataTypes.STRING(255),
    original_name: sequelize_1.DataTypes.STRING(255),
    mime_type: sequelize_1.DataTypes.STRING(100),
    file_size: sequelize_1.DataTypes.INTEGER,
    /** ຂະໜາດຮູບ (pixel) — app ຈອງບ່ອນໄວ້ກ່ອນໂຫຼດ */
    width: sequelize_1.DataTypes.INTEGER,
    height: sequelize_1.DataTypes.INTEGER,
    /** ຄວາມຍາວຂໍ້ຄວາມສຽງ (ວິນາທີ) */
    duration: sequelize_1.DataTypes.INTEGER,
    reply_to_id: sequelize_1.DataTypes.INTEGER,
    /** ລະຫັດທີ່ app ສ້າງ — ສົ່ງຊ້ຳ (ເນັດຫຼຸດກ່ອນໄດ້ຄຳຕອບ) = ໄດ້ຂໍ້ຄວາມເກົ່າ ບໍ່ສ້າງຊ້ຳ */
    client_id: sequelize_1.DataTypes.STRING(40),
    deleted_at: sequelize_1.DataTypes.DATE,
    createdAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
    updatedAt: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW
    },
}, {
    sequelize: database_1.default,
    modelName: "ChatMessage",
    tableName: "tbl_chat_message",
    timestamps: true,
    indexes: [{ fields: ["chat_id", "_uuid"] }, { fields: ["chat_id", "employee_id", "client_id"], unique: true }],
});
for (const model of [Chat, ChatMember, ChatMessage]) {
    (0, tenant_1.companyScoped)(model);
    (0, autoSync_1.autoSync)(model);
}
