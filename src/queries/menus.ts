import MainMenu from "../models/mainMenuModel";
import { remember, type RowOf } from "./remember";

/** ເມນູ desktop (tbl_main_menu types 2) — ບໍ່ມີ hash ລະຫັດ ມີແຕ່ locked */
const FIELDS = ["_uuid", "name_la", "name_en", "name_cn", "icons", "path", "status"] as const;
export type MenuRow = Pick<RowOf<MainMenu>, (typeof FIELDS)[number]> & { locked: boolean };

/** ທຸກເມນູຂອງບໍລິສັດ ລຽງຕາມ _uuid (ລວມທີ່ປິດ — ຜູ້ໃຊ້ກັ່ນ status ເອງ) */
export const menuRows = remember([MainMenu], async (): Promise<readonly MenuRow[]> => {
  const rows = await MainMenu.scope("withPassword").findAll({
    where: { types: 2 }, attributes: [...FIELDS, "password"], order: [["_uuid", "ASC"]], raw: true,
  }) as unknown as (MenuRow & { password: string | null })[];
  return rows.map(({ password, ...menu }) => ({ ...menu, locked: !!password }));
});

/** _uuid ຂອງເມນູ path ນີ້ — ບໍ່ມີແຖວ (ລຸ້ນເກົ່າ) = null */
export const menuIdOf = async (path: string) => {
  const menu = (await menuRows()).find((m) => m.path === path);
  return menu ? Number(menu._uuid) : null;
};
