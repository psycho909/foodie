// 7-11「i珍食」資料轉接器(預留,第一版停用)
// 端點 https://lovefood.openpoint.com.tw/LoveFood/api 需要 MID_V 憑證。
// 公開可取得的 MID_V 已過期,取得有效憑證需自 OpenPoint App 擷取,故第一版停用。
// 未來若取得有效 MID_V,將其設為環境變數 SEVEN_MID_V,並在此實作 token + GetNearbyStoreList。

const BASE = "https://lovefood.openpoint.com.tw/LoveFood/api";
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

export async function fetchSeven(lat, lng, { timeoutMs = 12000 } = {}) {
  const midv = process.env.SEVEN_MID_V;
  if (!midv) {
    return { ok: false, brand: "seven", disabled: true, error: "未設定 SEVEN_MID_V 憑證" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // 1) 取 token
    const tokenResp = await fetch(
      `${BASE}/Auth/FrontendAuth/AccessToken?mid_v=${encodeURIComponent(midv)}`,
      { method: "POST", headers: { "user-agent": UA }, body: "", signal: controller.signal }
    );
    const tokenJs = await tokenResp.json();
    if (!tokenJs?.isSuccess || !tokenJs?.element) {
      return { ok: false, brand: "seven", error: `token 失敗:${tokenJs?.message || "unknown"}` };
    }
    const token = tokenJs.element;
    // 2) 附近門市
    const listResp = await fetch(
      `${BASE}/Search/FrontendStoreItemStock/GetNearbyStoreList?token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "user-agent": UA, "content-type": "application/json" },
        body: JSON.stringify({
          CurrentLocation: { Latitude: lat, Longitude: lng },
          SearchLocation: { Latitude: lat, Longitude: lng },
        }),
        signal: controller.signal,
      }
    );
    const listJs = await listResp.json();
    if (!listJs?.isSuccess) {
      return { ok: false, brand: "seven", error: `門市查詢失敗:${listJs?.message || "unknown"}` };
    }
    const list = listJs.element?.StoreStockItemList || [];
    return { ok: true, brand: "seven", stores: list.map(mapStore).filter(Boolean) };
  } catch (err) {
    const msg = err.name === "AbortError" ? "timeout" : String(err.message || err);
    return { ok: false, brand: "seven", error: msg };
  } finally {
    clearTimeout(timer);
  }
}

// 門市清單只含分類彙總;逐品項需另呼叫 GetStoreDetail(第一版未實作)。
function mapStore(s) {
  if (!s) return null;
  const lat = Number(s.Latitude ?? s.latitude);
  const lng = Number(s.Longitude ?? s.longitude);
  if (!lat || !lng) return null;
  const products = [];
  for (const it of s.StoreStockItemList || s.ItemList || []) {
    const qty = Number(it?.RemainQty ?? it?.Qty) || 0;
    if (qty <= 0) continue;
    products.push({ name: String(it?.ItemName || it?.Name || "").trim(), qty, category: "", group: "" });
  }
  return {
    brand: "seven",
    brandLabel: "7-11",
    storeId: String(s.StoreNo || s.StoreNO || ""),
    storeName: String(s.StoreName || "").trim(),
    address: String(s.Address || "").trim(),
    tel: "",
    lat,
    lng,
    updateDate: null,
    discountLabel: "i珍食(參考)",
    discountRate: null,
    totalQty: products.reduce((n, p) => n + p.qty, 0),
    products,
  };
}
