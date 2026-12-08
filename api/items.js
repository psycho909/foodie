// GET /api/items?lat=&lng=&q=&brand=
// 合併全家(可用)與 7-11(預留)。回傳統一結構供網頁與 Msue 使用。
// 快取:以座標網格為 key(由前端四捨五入座標達成),邊緣快取 15 分鐘 + SWR。
import { fetchFamily } from "./_lib/family.js";
import { fetchSeven } from "./_lib/seven.js";
import { authorize, getQuery } from "./_lib/auth.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });

  const auth = authorize(req);
  if (!auth.ok) return send(res, 401, { error: "unauthorized" });

  const q = getQuery(req);
  const lat = Number(q.get("lat"));
  const lng = Number(q.get("lng"));
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return send(res, 400, { error: "lat/lng required" });
  }
  const keyword = (q.get("q") || "").trim();
  const brandFilter = (q.get("brand") || "").trim().toLowerCase(); // "family" | "seven" | ""

  const wantFamily = !brandFilter || brandFilter === "family";
  const wantSeven = !brandFilter || brandFilter === "seven";

  const [fam, sev] = await Promise.all([
    wantFamily ? fetchFamily(lat, lng) : Promise.resolve(null),
    wantSeven ? fetchSeven(lat, lng) : Promise.resolve(null),
  ]);

  let stores = [];
  const brands = {};
  for (const r of [fam, sev]) {
    if (!r) continue;
    brands[r.brand] = { ok: r.ok, disabled: !!r.disabled, error: r.error || null };
    if (r.ok && r.stores) stores = stores.concat(r.stores);
  }

  if (keyword) {
    const kw = keyword.toLowerCase();
    stores = stores
      .map((s) => ({ ...s, products: s.products.filter((p) => p.name.toLowerCase().includes(kw)) }))
      .filter((s) => s.products.length > 0)
      .map((s) => ({ ...s, totalQty: s.products.reduce((n, p) => n + p.qty, 0) }));
  }

  // 僅同源(網頁)請求走共用邊緣快取;token 請求不快取,確保 Msue 拿到最新。
  if (auth.via === "same-origin") {
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=1800");
  } else {
    res.setHeader("Cache-Control", "private, no-store");
  }
  return send(res, 200, {
    updatedAt: new Date().toISOString(),
    query: { lat, lng, q: keyword, brand: brandFilter || null },
    brands,
    storeCount: stores.length,
    stores,
  });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
