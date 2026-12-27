"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.openChatLine = exports.chatTo = exports.isOnline = exports.onPresence = void 0;
const tenant_1 = require("./tenant");
const lines = new Map();
/** ຕັດສາຍແລ້ວຖ້າດົນເທົ່ານີ້ ຈຶ່ງນັບວ່າອອຟລາຍ (ເນັດມືຖືຫຼຸດແລ້ວຕໍ່ໃໝ່ = ບໍ່ກະພິບ) */
const OFFLINE_AFTER_MS = 5000;
let presence = null;
/** ເອີ້ນເມື່ອພະນັກງານອອນໄລນ໌ / ອອຟລາຍ (ໃນນາມບໍລິສັດຂອງເຂົາ) — chatKit ຕັ້ງເທື່ອດຽວ */
const onPresence = (listener) => {
    presence = listener;
};
exports.onPresence = onPresence;
const isOnline = (employeeId) => lines.has(Number(employeeId));
exports.isOnline = isOnline;
/** ສົ່ງຫາທຸກເຄື່ອງທີ່ເປີດແອັບຢູ່ຂອງຄົນນີ້ — ບໍ່ມີ = false */
const chatTo = (employeeId, data) => {
    const open = lines.get(Number(employeeId));
    open?.forEach((send) => send(data));
    return !!open;
};
exports.chatTo = chatTo;
/** ເປີດສາຍ — ຄືນຟັງຊັນປິດສາຍ */
const openChatLine = (employeeId, send) => {
    const id = Number(employeeId);
    const company = (0, tenant_1.currentCompanyId)();
    const tell = (online) => {
        if (company && presence)
            (0, tenant_1.runAsCompany)(company, () => presence(id, online));
    };
    const open = lines.get(id);
    if (open)
        open.add(send);
    else {
        lines.set(id, new Set([send]));
        tell(true);
    }
    return () => {
        const mine = lines.get(id);
        if (!mine?.delete(send) || mine.size)
            return;
        lines.delete(id);
        setTimeout(() => {
            if (!lines.has(id))
                tell(false);
        }, OFFLINE_AFTER_MS).unref();
    };
};
exports.openChatLine = openChatLine;
