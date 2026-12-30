import { Transaction } from "sequelize";
import TreasuryAccount from "../../models/treasuryAcount";
import TypeTreasury from "../../models/typeTreasury";
import Currency from "../../models/currencyModel";
import { PayFx, currencyFx } from "./payCurrency";

/**
 * ບັນຊີເງິນຄັງທີ່ຮັບ / ຈ່າຍເງິນຂອງເອກະສານ HR (ເງິນເບີກ, ສະເໜີງົບ) — ລັອກແຖວ; ຕ້ອງເປີດໃຊ້ງານ ແລະ ເປັນສະກຸນດຽວກັບເອກະສານ.
 * what = ຊື່ເອກະສານໃນຂໍ້ຄວາມ
 */
export const cashAccountOf = async (accountId: number, fx: PayFx, what: string, t: Transaction): Promise<any | { error: string }> => {
  const account: any = await TreasuryAccount.findByPk(accountId, { transaction: t, lock: t.LOCK.UPDATE });
  if (!account || Number(account.status) !== 1) return { error: "ບັນຊີເງິນຄັງບໍ່ມີ ຫຼື ປິດໃຊ້ງານແລ້ວ" };
  const type: any = await TypeTreasury.findByPk(account.type_treasuryid, {
    include: [{ model: Currency, as: "currency", attributes: ["_id", "name"] }],
    transaction: t,
  });
  if ((await currencyFx(type?.currency?._id)).currency_id !== fx.currency_id) {
    return { error: `${what}ເປັນສະກຸນ ${fx.code} — ໃຊ້ໄດ້ສະເພາະບັນຊີສະກຸນ ${fx.code}` };
  }
  return account;
};
