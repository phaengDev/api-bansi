import { DataTypes, Model, Optional } from "sequelize";
import sequelize from "../config/database";
import { autoSync } from "../utils/autoSync";
import { companyScoped } from "../utils/tenant";
import TypeUser from "./typeUserModel";
import Employee from "./employee";
// ✅ Define attributes
interface UserAttributes {
    user_uuid: number;
    type_user: number;
    user_name: string;
    phones: string;
    password: string;
    employee_id?: number | null;
    status: number;
    deletes: number;
    updates: number;
    creates: number;
    approve_leave?: number;
    approve_correction?: number;
    approve_advance?: number;
    approve_movement?: number;
    approve_asset?: number;
    approve_overtime?: number;
    approve_budget?: number;
    crm_director?: number;
    credit_approve_limit?: string | number | null;
    menu_access?: string | null;
    branch_scope?: string | null;
    createdAt?: Date;
    updatedAt?: Date;
}
interface UserCreationAttributes extends Optional<UserAttributes, "user_uuid"> { }

class Users extends Model<UserAttributes, UserCreationAttributes>
    implements UserAttributes {
    public user_uuid!: number;
    public type_user!: number;
    public company_id_fk!: number;
    public user_name!: string;
    public phones!: string;
    public password!: string;
    /** ພະນັກງານເຈົ້າຂອງບັນຊີ (tbl_employee) — ບໍ່ບັງຄັບ, ໜຶ່ງພະນັກງານມີໄດ້ບັນຊີດຽວ */
    public employee_id!: number | null;
    public status!: number;
    public deletes!: number;
    public updates!: number;
    public creates!: number;
    /**
     * ສິດອະນຸມັດຜ່ານ app ຂອງພະນັກງານທີ່ຜູກ (1 = ໄດ້) — ໄດ້ຮັບແຈ້ງເຕືອນເມື່ອມີຄຳຂໍໃໝ່ ແລະ ອະນຸມັດ / ປະຕິເສດ ໃນ app:
     * ລາພັກ, ແຈ້ງລືມສະແກນ, ເບີກເງິນລ່ວງໜ້າ (ຈ່າຍເງິນຍັງຢູ່ເວັບ). ບໍ່ຜູກພະນັກງານ = 0 ສະເໝີ
     */
    public approve_leave!: number;
    public approve_correction!: number;
    public approve_advance!: number;
    /** ອະນຸມັດການເຄື່ອນໄຫວພະນັກງານ (ເລື່ອນຕຳແໜ່ງ, ຍ້າຍ, ປັບເງິນເດືອນ) */
    public approve_movement!: number;
    /** ອະນຸມັດຄຳຂໍເບີກຊັບສິນ / ອຸປະກອນ ຂອງພະນັກງານ */
    public approve_asset!: number;
    /** ອະນຸມັດຄຳຂໍ OT ແລະ ຄຳຂໍແລກກະ ຂອງພະນັກງານ (ຂັ້ນສຸດທ້າຍ ຫຼັງຫົວໜ້າທີມ) */
    public approve_overtime!: number;
    /** ອະນຸມັດໃບສະເໜີງົບ (ຈັດງານ / ຈັດຊື້) ທີ່ຫົວໜ້າສະເໜີ — ປົກກະຕິແມ່ນປະທານ */
    public approve_budget!: number;
    /**
     * 1 = ຜູ້ອຳນວຍການຝ່າຍຂາຍ (CRM): ເຫັນໃບ, ທີມຂາຍ ແລະ ເລືອກຄົນໄດ້ທັງບໍລິສັດ ລວມຜູ້ທີ່ຕຳແໜ່ງສູງກວ່າ (crm/crmPeople.ts).
     * ສະເພາະບັນຊີທີ່ຜູກພະນັກງານ ແລະ ເຫັນທຸກສາຂາ — ບໍ່ດັ່ງນັ້ນ = 0 ສະເໝີ
     */
    public crm_director!: number;
    /** ວົງເງິນອະນຸມັດສິນເຊື່ອ (ກີບ) ຂອງຜູ້ອະນຸມັດຂັ້ນສຸດທ້າຍ — null = ບໍ່ຈຳກັດ */
    public credit_approve_limit!: string | number | null;
    /**
     * ເມນູໜ້າ desktop ທີ່ບັນຊີນີ້ໃຊ້ໄດ້ — JSON array ຂອງ tbl_main_menu._uuid (types 2); NULL = ທຸກເມນູ (ລວມເມນູທີ່ເພີ່ມໃນອະນາຄົດ).
     * ອ່ານ/ກວດຜ່ານ readMenuAccess / parseMenuAccess (menuController)
     */
    public menu_access!: string | null;
    /**
     * ຂອບເຂດສາຂາ — NULL = ທຸກສາຂາ (admin ຫຼັກ), JSON array ຂອງ tbl_branch._uuid (0 = ສຳນັກງານໃຫຍ່) = ບັນຊີຂອງສາຂາ (ຫົວໜ້າ / ຜູ້ໃຊ້ທົ່ວໄປ):
     * ເຫັນ / ຈັດການໄດ້ສະເພາະພະນັກງານຂອງສາຂາເຫຼົ່ານັ້ນ (utils/branchScope, middleware/branchAccess)
     */
    public branch_scope!: string | null;
    public readonly createdAt!: Date;
    public readonly updatedAt!: Date;
}

Users.init(
    {
        user_uuid: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true,
        },
        type_user: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        user_name: {
            type: DataTypes.STRING(100), // ຈຳກັດ 100 chars
            allowNull: true,
        },
        phones: {
            type: DataTypes.STRING(20), // ຈຳກັດ 20 chars
            allowNull: true,
            unique: true,
        },
        password: {
            type: DataTypes.STRING, // hash password ໄດ້
            allowNull: true,
        },
        employee_id: {
            type: DataTypes.INTEGER,
            allowNull: true,
        },
        status: {
            type: DataTypes.INTEGER, // ໃຊ້ສະເພາະຕົວເລກ ENUM (0=inactive,1=active)
            allowNull: false,
            defaultValue: 1,
        },
        deletes: {
            type: DataTypes.INTEGER, // ໃຊ້ສະເພາະຕົວເລກ ENUM (0=inactive,1=active)
            allowNull: false,
            defaultValue: 1,
        },
        updates: {
            type: DataTypes.INTEGER, // ໃຊ້ສະເພາະຕົວເລກ ENUM (0=inactive,1=active)
            allowNull: false,
            defaultValue: 1,
        },
        creates: {
            type: DataTypes.INTEGER, // ໃຊ້ສະເພາະຕົວເລກ ENUM (0=inactive,1=active)
            allowNull: false,
            defaultValue: 1,
        },
        approve_leave: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        approve_correction: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        approve_advance: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        approve_movement: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        approve_asset: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        approve_overtime: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        approve_budget: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        crm_director: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        credit_approve_limit: { type: DataTypes.DECIMAL(18, 2), allowNull: true, defaultValue: null },
        menu_access: { type: DataTypes.TEXT, allowNull: true, defaultValue: null },
        branch_scope: { type: DataTypes.TEXT, allowNull: true, defaultValue: null },
    },

    {
        sequelize,
        modelName: "Users",
        tableName: "tbl_users",
        timestamps: true,   // Sequelize จะสร้าง createdAt / updatedAt
        // underscored: true,  // แปลงเป็น createdAt / updatedAt
    }
);

Users.belongsTo(TypeUser, {
  foreignKey: "type_user",
  as: "typeuser",   // must match include
});
Users.belongsTo(Employee, { foreignKey: "employee_id", as: "employee", constraints: false });
// ✅ Export model
// ສ້າງ/ປັບຕາຕະລາງເອງຕອນເປີດ server (App.ts → runAutoSync)
companyScoped(Users);
autoSync(Users);

export default Users;
