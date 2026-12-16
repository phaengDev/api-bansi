import { Request } from "express";

/**
 * HTTP ຫາ API ຂອງ server ເອງ ດ້ວຍ Authorization ຂອງຄົນທີ່ຖາມ — ທຸກການອ່ານຂອງຜູ້ຊ່ວຍ AI ຜ່ານບ່ອນນີ້
 * (verifyToken, ການກັ່ນບໍລິສັດ, ແພັກເກດ, ສິດ ຄືກັບໜ້າເວັບທຸກຢ່າງ) — AI ບໍ່ອ່ານຖານຂໍ້ມູນເອງ
 */

export type Params = Record<string, string | number | boolean>;

const READ_TIMEOUT = 30 * 1000;

export const queryOf = (params: Params) =>
  Object.entries(params).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&");

export const withQuery = (path: string, query: string) => (query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path);

/** ຢຸດເມື່ອຜູ້ໃຊ້ຢຸດ ຫຼື ກາຍເວລາ (ບໍ່ໃຊ້ AbortSignal.any — Node ລຸ້ນເກົ່າບໍ່ມີ) */
const withTimeout = (parent: AbortSignal, ms: number) => {
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (parent.aborted) stop();
  else parent.addEventListener("abort", stop, { once: true });
  setTimeout(stop, ms).unref();
  return controller.signal;
};

export type Loaded = { ok: true; data: any } | { ok: false; status: number; message: string };

/** GET: params → query string; POST: queryKeys → query string, ນອກນັ້ນ → body JSON */
export const loopback = async (
  req: Request,
  method: "GET" | "POST",
  path: string,
  params: Params,
  queryKeys: string[],
  signal: AbortSignal,
): Promise<Loaded> => {
  const port = process.env.PORT || 8888;
  let url = `http://127.0.0.1:${port}/api`;
  let body: string | undefined;
  if (method === "GET") {
    url += withQuery(path, queryOf(params));
  } else {
    const query: Params = {};
    const rest: Params = { ...params };
    for (const key of queryKeys) {
      if (key in rest) {
        query[key] = rest[key];
        delete rest[key];
      }
    }
    url += withQuery(path, queryOf(query));
    body = JSON.stringify(rest);
  }
  const answer = await fetch(url, {
    method,
    headers: { Authorization: String(req.headers.authorization ?? ""), "Content-Type": "application/json", Accept: "application/json" },
    body,
    signal: withTimeout(signal, READ_TIMEOUT),
  });
  const text = await answer.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!answer.ok) return { ok: false, status: answer.status, message: String(data?.message ?? data?.error ?? `HTTP ${answer.status}`).slice(0, 300) };
  return { ok: true, data };
};
