/** ປັດ 2 ຕຳແໜ່ງ — DECIMAL ຈາກ DB (string) ກໍ່ໄດ້; ບໍ່ແມ່ນຕົວເລກ = 0 */
export const round2 = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100;
