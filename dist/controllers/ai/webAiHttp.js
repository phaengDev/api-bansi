"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loopback = exports.withQuery = exports.queryOf = void 0;
const READ_TIMEOUT = 30 * 1000;
const queryOf = (params) => Object.entries(params).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&");
exports.queryOf = queryOf;
const withQuery = (path, query) => (query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path);
exports.withQuery = withQuery;
/** ຢຸດເມື່ອຜູ້ໃຊ້ຢຸດ ຫຼື ກາຍເວລາ (ບໍ່ໃຊ້ AbortSignal.any — Node ລຸ້ນເກົ່າບໍ່ມີ) */
const withTimeout = (parent, ms) => {
    const controller = new AbortController();
    const stop = () => controller.abort();
    if (parent.aborted)
        stop();
    else
        parent.addEventListener("abort", stop, { once: true });
    setTimeout(stop, ms).unref();
    return controller.signal;
};
/** GET: params → query string; POST: queryKeys → query string, ນອກນັ້ນ → body JSON */
const loopback = async (req, method, path, params, queryKeys, signal) => {
    const port = process.env.PORT || 8888;
    let url = `http://127.0.0.1:${port}/api`;
    let body;
    if (method === "GET") {
        url += (0, exports.withQuery)(path, (0, exports.queryOf)(params));
    }
    else {
        const query = {};
        const rest = { ...params };
        for (const key of queryKeys) {
            if (key in rest) {
                query[key] = rest[key];
                delete rest[key];
            }
        }
        url += (0, exports.withQuery)(path, (0, exports.queryOf)(query));
        body = JSON.stringify(rest);
    }
    const answer = await fetch(url, {
        method,
        headers: { Authorization: String(req.headers.authorization ?? ""), "Content-Type": "application/json", Accept: "application/json" },
        body,
        signal: withTimeout(signal, READ_TIMEOUT),
    });
    const text = await answer.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    }
    catch {
        data = null;
    }
    if (!answer.ok)
        return { ok: false, status: answer.status, message: String(data?.message ?? data?.error ?? `HTTP ${answer.status}`).slice(0, 300) };
    return { ok: true, data };
};
exports.loopback = loopback;
