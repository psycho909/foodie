// GET /api/items?lat=&lng=&radius=&q=&brand=
// 合併全家(可用)與 7-11(預留)。回傳統一結構供網頁與 Msue 使用。
// radius(公尺,預設 1000,上限 4000):全家端點單次只回約 1 km 內的門市,
//   radius > 1000 時以蜂巢格點分多次查詢再合併去重,讓整個行政區都查得到。
// q:比對品名;若店名或地址含關鍵字,則保留該店全部品項(可搜「力行」這類店名)。
// 快取:以座標網格為 key(由前端四捨五入座標達成),邊緣快取 15 分鐘 + SWR;
//   另有函式內記憶體快取(每個格點 5 分鐘),減少重複打上游。
import { fetchFamily } from "./_lib/family.js";
import { fetchSeven } from "./_lib/seven.js";
import { authorize, getQuery } from "./_lib/auth.js";
import { haversine, tilePoints, mapLimit } from "./_lib/geo.js";

const DEFAULT_RADIUS = 1000;
const MAX_RADIUS = 4000;
const TILE_SPACING = 1600; // 單點約涵蓋 1 km 半徑;蜂巢間距 1600 m 可無縫覆蓋
const CONCURRENCY = 6;
const MEM_TTL = 5 * 60 * 1000;
const memCache = new Map(); // key -> { t, value }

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
  let radius = Number(q.get("radius"));
  if (!isFinite(radius) || radius <= 0) radius = DEFAULT_RADIUS;
  radius = Math.min(Math.round(radius), MAX_RADIUS);
  const keyword = (q.get("q") || "").trim();
  const brandFilter = (q.get("brand") || "").trim().toLowerCase(); // "family" | "seven" | ""

  const wantFamily = !brandFilter || brandFilter === "family";
  const wantSeven = !brandFilter || brandFilter === "seven";
  const center = { lat, lng };

  const [fam, sev] = await Promise.all([
    wantFamily ? fetchFamilyArea(center, radius) : Promise.resolve(null),
    wantSeven ? cached(`seven:${lat.toFixed(3)},${lng.toFixed(3)}`, () => fetchSeven(lat, lng)) : Promise.resolve(null),
  ]);

  let stores = [];
  const brands = {};
  for (const r of [fam, sev]) {
    if (!r) continue;
    brands[r.brand] = { ok: r.ok, disabled: !!r.disabled, error: r.error || null };
    if (r.ok && r.stores) stores = stores.concat(r.stores);
  }

  // 多點查詢時,只保留查詢半徑內的門市(單點模式維持上游原本範圍)
  if (radius > DEFAULT_RADIUS) {
    stores = stores.filter((s) => haversine(center, s) <= radius);
  }

  if (keyword) stores = filterByKeyword(stores, keyword);

  // 僅同源(網頁)請求走共用邊緣快取;token 請求不快取,確保 Msue 拿到最新。
  if (auth.via === "same-origin") {
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=1800");
  } else {
    res.setHeader("Cache-Control", "private, no-store");
  }
  return send(res, 200, {
    updatedAt: new Date().toISOString(),
    query: { lat, lng, radius, q: keyword, brand: brandFilter || null },
    brands,
    storeCount: stores.length,
    stores,
  });
}

export function filterByKeyword(stores, keyword) {
  const kw = keyword.toLowerCase();
  return stores
    .map((s) => {
      const storeHit =
        s.storeName.toLowerCase().includes(kw) || s.address.toLowerCase().includes(kw);
      if (storeHit) return s;
      const products = s.products.filter((p) => p.name.toLowerCase().includes(kw));
      return { ...s, products, totalQty: products.reduce((n, p) => n + p.qty, 0) };
    })
    .filter((s) => s.products.length > 0);
}

async function fetchFamilyArea(center, radius) {
  const points = radius > DEFAULT_RADIUS ? tilePoints(center, radius, TILE_SPACING) : [center];
  const results = await mapLimit(points, CONCURRENCY, (p) =>
    cached(`family:${p.lat.toFixed(3)},${p.lng.toFixed(3)}`, () => fetchFamily(p.lat, p.lng))
  );
  const ok = results.filter((r) => r.ok);
  if (!ok.length) return results[0] || { ok: false, brand: "family", error: "no result" };
  const byId = new Map();
  for (const r of ok) for (const s of r.stores) byId.set(s.storeId || `${s.lat},${s.lng}`, s);
  const failed = results.length - ok.length;
  return {
    ok: true,
    brand: "family",
    stores: [...byId.values()],
    error: failed ? `${failed}/${results.length} 個查詢點失敗,結果可能不完整` : null,
  };
}

async function cached(key, fn) {
  const hit = memCache.get(key);
  if (hit && Date.now() - hit.t < MEM_TTL) return hit.value;
  const value = await fn();
  if (value?.ok) {
    memCache.set(key, { t: Date.now(), value });
    if (memCache.size > 2000) memCache.delete(memCache.keys().next().value);
  }
  return value;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
