"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.creditNames = void 0;
const employee_1 = __importDefault(require("../../models/employee"));
const loanCredit_1 = require("../../models/loanCredit");
const group_1 = require("../group");
/** ຊື່ ລູກຄ້າ / ຜະລິດຕະພັນ / ພະນັກງານສິນເຊື່ອ ທີ່ແຖວຂອງລາຍງານໃຊ້ (ສະເພາະ id ທີ່ມີ) */
const creditNames = async ({ customers = [], products = [], officers = [] }) => {
    const [customer, product, employee] = await Promise.all([
        (0, group_1.rowsById)(loanCredit_1.LoanCustomer, customers, ["customer_code", "full_name", "phone"]),
        (0, group_1.rowsById)(loanCredit_1.LoanProduct, products, ["product_code", "name_la"]),
        (0, group_1.rowsById)(employee_1.default, officers, ["first_name", "last_name"]),
    ]);
    return {
        customer, product,
        officer: (id) => {
            const e = employee(id);
            return e ? [e.first_name, e.last_name].filter(Boolean).join(" ") : null;
        },
    };
};
exports.creditNames = creditNames;
