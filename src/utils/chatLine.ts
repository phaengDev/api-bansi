import { currentCompanyId, runAsCompany } from "./tenant";

/**
 * ສາຍສົດຂອງແຊັດ (ໃນ process ດຽວ) — app ແລະ ໜ້າເວັບທີ່ເປີດຢູ່ ເຊື່ອມ GET /notification/me/stream ໄວ້ແລ້ວ: ໃຊ້ສາຍດຽວກັນ
 * ສົ່ງ `event: chat` (ຂໍ້ຄວາມໃໝ່, ອ່ານແລ້ວ, ກຳລັງພິມ, ອອນໄລນ໌…). ມີສາຍເປີດຢູ່ = "ອອນໄລນ໌"
 */
type Send = (data: object) => void;
const lines = new Map<number, Set<Send>>();

/** ຕັດສາຍແລ້ວຖ້າດົນເທົ່ານີ້ ຈຶ່ງນັບວ່າອອຟລາຍ (ເນັດມືຖືຫຼຸດແລ້ວຕໍ່ໃໝ່ = ບໍ່ກະພິບ) */
const OFFLINE_AFTER_MS = 5_000;

type Presence = (employeeId: number, online: boolean) => unknown;
let presence: Presence | null = null;
/** ເອີ້ນເມື່ອພະນັກງານອອນໄລນ໌ / ອອຟລາຍ (ໃນນາມບໍລິສັດຂອງເຂົາ) — chatKit ຕັ້ງເທື່ອດຽວ */
export const onPresence = (listener: Presence) => {
  presence = listener;
};

export const isOnline = (employeeId: number) => lines.has(Number(employeeId));

/** ສົ່ງຫາທຸກເຄື່ອງທີ່ເປີດແອັບຢູ່ຂອງຄົນນີ້ — ບໍ່ມີ = false */
export const chatTo = (employeeId: number, data: object) => {
  const open = lines.get(Number(employeeId));
  open?.forEach((send) => send(data));
  return !!open;
};

/** ເປີດສາຍ — ຄືນຟັງຊັນປິດສາຍ */
export const openChatLine = (employeeId: number, send: Send) => {
  const id = Number(employeeId);
  const company = currentCompanyId();
  const tell = (online: boolean) => {
    if (company && presence) runAsCompany(company, () => presence!(id, online));
  };
  const open = lines.get(id);
  if (open) open.add(send);
  else {
    lines.set(id, new Set([send]));
    tell(true);
  }
  return () => {
    const mine = lines.get(id);
    if (!mine?.delete(send) || mine.size) return;
    lines.delete(id);
    setTimeout(() => {
      if (!lines.has(id)) tell(false);
    }, OFFLINE_AFTER_MS).unref();
  };
};
