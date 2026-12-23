"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const autoSync_1 = require("../utils/autoSync");
const tenant_1 = require("../utils/tenant");
const branchScope_1 = require("../utils/branchScope");
const employee_1 = __importDefault(require("./employee"));
/**
 * ເອກະສານຄັດຕິດຂອງພະນັກງານ — doc_type: id_card (ບັດປະຈຳຕົວ/Passport), driving_license (ໃບຂັບຂີ່), cv,
 * contract (ສັນຍາຈ້າງ), certificate (ໃບປະກາດ/ໃບຢັ້ງຢືນ), other (null = ຂໍ້ມູນເກົ່າ — ຄິດເປັນ cv/other ຕາມຊື່ໄຟລ໌).
 * file_name = ຊື່ໄຟລ໌ໃນ src/private/employee-docs
 * (ບໍ່ຢູ່ໃຕ້ /image), original_name = ຊື່ເດີມຕອນອັບໂຫຼດ ໃຊ້ຕອນດາວໂຫຼດ
 */
class EmployeeDocument extends sequelize_1.Model {
}
EmployeeDocument.init({
    _uuid: {
        type: sequelize_1.DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    employee_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false
    },
    file_name: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false
    },
    original_name: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false
    },
    mime_type: sequelize_1.DataTypes.STRING(100),
    doc_type: sequelize_1.DataTypes.STRING(20),
    file_size: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    createdbyid: sequelize_1.DataTypes.INTEGER,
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
    modelName: "EmployeeDocument",
    tableName: "tbl_employee_document",
    timestamps: true
});
employee_1.default.hasMany(EmployeeDocument, { foreignKey: "employee_id", as: "documents" });
(0, tenant_1.companyScoped)(EmployeeDocument);
(0, branchScope_1.branchScoped)(EmployeeDocument);
(0, autoSync_1.autoSync)(EmployeeDocument);
exports.default = EmployeeDocument;
