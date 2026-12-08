// GET /api/geocode?q=地址或地標
// 轉接 OpenStreetMap Nominatim(限台灣),回傳 { lat, lng, label, radius }。
// 經自己的端點轉發:可設 User-Agent、走邊緣快取,並避免前端直連第三方。
import { authorize, getQuery } from "./_lib/auth.js";
import { haversine } from "./_lib/geo.js";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";

export default async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
  const auth = authorize(req);
  if (!auth.ok) return send(res, 401, { error: "unauthorized" });

  const text = (getQuery(req).get("q") || "").trim().slice(0, 120);
  if (!text) return send(res, 400, { error: "q required" });

  const url = `${NOMINATIM}?format=jsonv2&countrycodes=tw&limit=1&accept-language=zh-TW&q=${encodeURIComponent(text)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "foodie-expiring-map/1.0 (personal use)" },
      signal: controller.signal,
    });
    if (!resp.ok) return send(res, 502, { error: `geocoder HTTP ${resp.status}` });
    const js = await resp.json();
    const r = Array.isArray(js) ? js[0] : null;
    if (!r) return send(res, 404, { error: "not found" });
    const lat = Number(r.lat), lng = Number(r.lon);
    // 以邊界框估算範圍半徑(行政區、路名等較大的結果會比較大)
    let radius = 0;
    if (Array.isArray(r.boundingbox)) {
      const [s, n, w, e] = r.boundingbox.map(Number);
      radius = Math.round(haversine({ lat: s, lng: w }, { lat: n, lng: e }) / 2);
    }
    res.setHeader("Cache-Control", "public, s-maxage=2592000, stale-while-revalidate=86400");
    return send(res, 200, { lat, lng, label: String(r.display_name || text), radius });
  } catch (err) {
    return send(res, 502, { error: err.name === "AbortError" ? "timeout" : "geocoder error" });
  } finally {
    clearTimeout(timer);
  }
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
