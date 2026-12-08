// 全家「友善食光」資料轉接器
// 來源:非官方端點 POST https://stamp.family.com.tw/api/maps/MapProductInfo
// 回傳無價格、無取餐時間欄位;折扣依「友善食光」規則固定為約 7 折(效期前數小時),僅供參考。

const FAMILY_API = "https://stamp.family.com.tw/api/maps/MapProductInfo";
const PROJECT_CODE = "202106302"; // 兩個參考專案皆用此值;若失效需更新
const DISCOUNT_LABEL = "友善食光 約 7 折(參考)";
const DISCOUNT_RATE = 0.7;

/**
 * 查詢指定座標附近的全家友善食光門市。
 * @returns {Promise<{ok:boolean, brand:'family', stores?:Array, error?:string}>}
 */
export async function fetchFamily(lat, lng, { timeoutMs = 12000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(FAMILY_API, {
      method: "POST",
      headers: { "Content-Type": "application/json;charset=utf-8" },
      body: JSON.stringify({ ProjectCode: PROJECT_CODE, latitude: lat, longitude: lng }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { ok: false, brand: "family", error: `HTTP ${resp.status}` };
    }
    const js = await resp.json();
    if (js.code !== 1 || !Array.isArray(js.data)) {
      return { ok: false, brand: "family", error: `unexpected payload (code=${js.code})` };
    }
    return { ok: true, brand: "family", stores: js.data.map(mapStore).filter(Boolean) };
  } catch (err) {
    const msg = err.name === "AbortError" ? "timeout" : String(err.message || err);
    return { ok: false, brand: "family", error: msg };
  } finally {
    clearTimeout(timer);
  }
}

function mapStore(s) {
  if (!s || s.latitude == null || s.longitude == null) return null;
  const products = [];
  for (const cat of s.info || []) {
    const groupName = cat?.name || "";
    for (const sub of cat?.categories || []) {
      for (const p of sub?.products || []) {
        const qty = Number(p?.qty) || 0;
        if (qty <= 0) continue;
        products.push({
          name: String(p?.name || "").trim(),
          qty,
          category: sub?.name || groupName || "",
          group: groupName,
        });
      }
    }
  }
  const totalQty = products.reduce((n, p) => n + p.qty, 0);
  return {
    brand: "family",
    brandLabel: "全家",
    storeId: String(s.oldPKey || ""),
    storeName: String(s.name || "").trim(),
    address: String(s.address || "").trim(),
    tel: String(s.tel || "").trim(),
    lat: Number(s.latitude),
    lng: Number(s.longitude),
    updateDate: s.updateDate || null,
    discountLabel: DISCOUNT_LABEL,
    discountRate: DISCOUNT_RATE,
    totalQty,
    products,
  };
}
