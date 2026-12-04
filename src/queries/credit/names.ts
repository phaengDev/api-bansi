import Employee from "../../models/employee";
import { LoanCustomer, LoanProduct } from "../../models/loanCredit";
import { rowsById } from "../group";

type Ids = (number | null | undefined)[];
export type CustomerName = { _uuid: number; customer_code: string; full_name: string; phone: string | null };
export type ProductName = { _uuid: number; product_code: string; name_la: string };

/** ຊື່ ລູກຄ້າ / ຜະລິດຕະພັນ / ພະນັກງານສິນເຊື່ອ ທີ່ແຖວຂອງລາຍງານໃຊ້ (ສະເພາະ id ທີ່ມີ) */
export const creditNames = async ({ customers = [], products = [], officers = [] }: { customers?: Ids; products?: Ids; officers?: Ids }) => {
  const [customer, product, employee] = await Promise.all([
    rowsById<CustomerName>(LoanCustomer, customers, ["customer_code", "full_name", "phone"]),
    rowsById<ProductName>(LoanProduct, products, ["product_code", "name_la"]),
    rowsById<{ first_name: string | null; last_name: string | null }>(Employee, officers, ["first_name", "last_name"]),
  ]);
  return {
    customer, product,
    officer: (id: unknown) => {
      const e = employee(id);
      return e ? [e.first_name, e.last_name].filter(Boolean).join(" ") : null;
    },
  };
};
