import AccountSetting from "../models/accountSetting";
import Company from "../models/company";
import PayrollSetting from "../models/payrollSetting";
import { ownCompanyWhere } from "../utils/tenant";
import { remember, rowOf, type RowOf } from "./remember";

/**
 * ຕັ້ງຄ່າຂອງບໍລິສັດ (ອ່ານຢ່າງດຽວ) — ຂໍ້ມູນບໍລິສັດ, ຕັ້ງຄ່າບັນຊີ, ຕັ້ງຄ່າເງິນເດືອນ. ບ່ອນທີ່ຈະແກ້ ຫຼື ຢູ່ໃນ transaction:
 * findCompany(t) / loadAccountSetting(t) / findPayrollSetting(t). ວັນທີປິດງວດ (lockDateOf) ອ່ານສົດສະເໝີ
 */
export type CompanyRow = RowOf<Company>;
export type AccountSettingRow = RowOf<AccountSetting>;
export type PayrollSettingRow = RowOf<PayrollSetting>;

export const companyRow = remember([Company], async () => rowOf(await Company.findOne({ where: ownCompanyWhere(), order: [["_uuid", "ASC"]] })));
export const accountSettingRow = remember([AccountSetting], async () => rowOf(await AccountSetting.findOne({ order: [["_uuid", "ASC"]] })));
export const payrollSettingRow = remember([PayrollSetting], async () => rowOf(await PayrollSetting.findOne({ order: [["_uuid", "ASC"]] })));
