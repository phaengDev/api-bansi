import { DataTypes, Model } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";

/**
 * ແຊັດຂອງພະນັກງານ (app ແລະ ເວັບ "ຂອງຂ້ອຍ" — ຫ້ອງດຽວກັນ) — ລົມ 2 ຄົນ ຫຼື ເປັນກຸ່ມ ພາຍໃນບໍລິສັດດຽວກັນ.
 * - Chat: ຫ້ອງລົມ. direct_key = "<id ນ້ອຍ>:<id ໃຫຍ່>" ຂອງ 2 ຄົນ (UNIQUE — ຄູ່ດຽວກັນມີຫ້ອງດຽວ), ກຸ່ມ = null
 * - ChatMember: ໃຜຢູ່ໃນຫ້ອງ + ອ່ານຮອດຂໍ້ຄວາມໃດ. ອອກຈາກກຸ່ມ = left_at (ແຖວຍັງຢູ່ — ເພີ່ມຄືນໄດ້)
 * - ChatMessage: ຂໍ້ຄວາມ; ລຶບ = deleted_at (ເນື້ອໃນ ແລະ ໄຟລ໌ຖືກລຶບແທ້, ເຫຼືອແຕ່ແຖວ "ຖືກລຶບແລ້ວ")
 */

export const CHAT_DIRECT = "direct";
export const CHAT_GROUP = "group";

export class Chat extends Model {
  public _uuid!: number;
  public kind!: string;
  public name!: string | null;
  public direct_key!: string | null;
  public ai_after!: number | null;
  public created_by!: number | null;
  public last_message_id!: number;
  public createdAt!: Date;
  public updatedAt!: Date;
}

Chat.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    /** direct | group */
    kind: {
      type: DataTypes.STRING(10),
      allowNull: false
    },
    /** ຊື່ກຸ່ມ */
    name: DataTypes.STRING(100),
    direct_key: {
      type: DataTypes.STRING(40),
      unique: true
    },
    /**
     * ຫ້ອງຂອງພະນັກງານກັບຜູ້ປະເມີນ: ທັງສອງຝ່າຍໄດ້ຮັບແຈ້ງແລ້ວວ່າ AI ອ່ານປະກອບການປະເມີນຜົນງານ — ອ່ານສະເພາະຂໍ້ຄວາມຫຼັງຈາກ id ນີ້
     * (hr/appraisalChat.ts). null = AI ບໍ່ອ່ານຫ້ອງນີ້
     */
    ai_after: DataTypes.INTEGER,
    created_by: DataTypes.INTEGER,
    /** ຂໍ້ຄວາມລ່າສຸດ (0 = ຍັງບໍ່ມີ) — ລຽງລາຍການຫ້ອງ */
    last_message_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
  },
  {
    sequelize,
    modelName: "Chat",
    tableName: "tbl_chat",
    timestamps: true
  }
);

export class ChatMember extends Model {
  public _uuid!: number;
  public chat_id!: number;
  public employee_id!: number;
  public admin!: number;
  public last_read_id!: number;
  public last_delivered_id!: number;
  public visible_from!: number;
  public muted!: number;
  public pinned!: number;
  public left_at!: Date | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

const counter = { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 };
const flag = { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 };

ChatMember.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    chat_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    employee_id: {
      type: DataTypes.INTEGER,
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
    left_at: DataTypes.DATE,
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
  },
  {
    sequelize,
    modelName: "ChatMember",
    tableName: "tbl_chat_member",
    timestamps: true,
    indexes: [{ fields: ["chat_id", "employee_id"], unique: true }, { fields: ["employee_id"] }],
  }
);

export class ChatMessage extends Model {
  public _uuid!: number;
  public chat_id!: number;
  public employee_id!: number;
  public kind!: string;
  public body!: string | null;
  public file_name!: string | null;
  public original_name!: string | null;
  public mime_type!: string | null;
  public file_size!: number | null;
  public width!: number | null;
  public height!: number | null;
  public duration!: number | null;
  public reply_to_id!: number | null;
  public client_id!: string | null;
  public deleted_at!: Date | null;
  public createdAt!: Date;
  public updatedAt!: Date;
}

ChatMessage.init(
  {
    _uuid: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true
    },
    chat_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    /** ຜູ້ສົ່ງ (system = ຄົນທີ່ເຮັດ ເຊັ່ນ ເພີ່ມຄົນເຂົ້າກຸ່ມ) */
    employee_id: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    /** text | image | file | voice | system (body = JSON ຂອງເຫດການໃນກຸ່ມ) */
    kind: {
      type: DataTypes.STRING(10),
      allowNull: false
    },
    /** ຂໍ້ຄວາມ / ຄຳບັນຍາຍຮູບ */
    body: DataTypes.TEXT,
    /** ໄຟລ໌ໃນ private/chat-files (ບໍ່ມີ URL ສາທາລະນະ) */
    file_name: DataTypes.STRING(255),
    original_name: DataTypes.STRING(255),
    mime_type: DataTypes.STRING(100),
    file_size: DataTypes.INTEGER,
    /** ຂະໜາດຮູບ (pixel) — app ຈອງບ່ອນໄວ້ກ່ອນໂຫຼດ */
    width: DataTypes.INTEGER,
    height: DataTypes.INTEGER,
    /** ຄວາມຍາວຂໍ້ຄວາມສຽງ (ວິນາທີ) */
    duration: DataTypes.INTEGER,
    reply_to_id: DataTypes.INTEGER,
    /** ລະຫັດທີ່ app ສ້າງ — ສົ່ງຊ້ຳ (ເນັດຫຼຸດກ່ອນໄດ້ຄຳຕອບ) = ໄດ້ຂໍ້ຄວາມເກົ່າ ບໍ່ສ້າງຊ້ຳ */
    client_id: DataTypes.STRING(40),
    deleted_at: DataTypes.DATE,
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    },
  },
  {
    sequelize,
    modelName: "ChatMessage",
    tableName: "tbl_chat_message",
    timestamps: true,
    indexes: [{ fields: ["chat_id", "_uuid"] }, { fields: ["chat_id", "employee_id", "client_id"], unique: true }],
  }
);

for (const model of [Chat, ChatMember, ChatMessage]) {
  companyScoped(model);
  autoSync(model);
}
