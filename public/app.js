"use strict";

const API = "/api/items";
const GEOCODE = "/api/geocode";
const GRID = 100; // 使用者定位座標四捨五入到小數 2 位(約 1.1km),讓鄰近使用者共用快取,也不外洩精確位置
const MIN_R = 1000, MAX_R = 4000;
const $ = (sel) => document.querySelector(sel);

const FAV_KEY = "foodie:favs"; // 舊版:["brand:storeId", ...]
const FAV2_KEY = "foodie:favs2"; // 新版:{ "brand:storeId": { n: 店名, lat, lng } }
const state = {
  me: null,       // 使用者精確座標(僅存在瀏覽器端,不上傳)
  center: null,   // 查詢中心 {lat,lng,radius,label}
  stores: [],
  view: "list",
  map: null,
  markers: null,
  fitPending: false,  // 新查詢後,下次畫地圖時自動縮放到結果
  suppressMove: false,
  districts: null,
  favs: loadFavs(),
};

// ---- 最愛 ----
function storeKey(s) { return `${s.brand}:${s.storeId}`; }
function loadFavs() {
  try {
    const v2 = JSON.parse(localStorage.getItem(FAV2_KEY) || "null");
    if (v2 && typeof v2 === "object") return v2;
    const old = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    return Object.fromEntries(old.map((k) => [k, {}]));
  } catch { return {}; }
}
function saveFavs() {
  try {
    localStorage.setItem(FAV2_KEY, JSON.stringify(state.favs));
    localStorage.setItem(FAV_KEY, JSON.stringify(Object.keys(state.favs)));
  } catch { /* ignore */ }
}
function isFav(key) { return Object.prototype.hasOwnProperty.call(state.favs, key); }
function toggleFav(s) {
  const key = storeKey(s);
  if (isFav(key)) delete state.favs[key];
  else state.favs[key] = favMeta(s);
  saveFavs();
  render();
}
function favMeta(s) { return { n: s.storeName, lat: +s.lat.toFixed(5), lng: +s.lng.toFixed(5) }; }
// 看到門市時補上店名/座標(匯入的最愛只有代碼時)
function refreshFavMeta() {
  let changed = false;
  for (const s of state.stores) {
    const k = storeKey(s);
    if (isFav(k) && !state.favs[k].n) { state.favs[k] = favMeta(s); changed = true; }
  }
  if (changed) saveFavs();
}
// 匯出格式:brand:id@lat,lng~店名 以 ; 分隔(座標讓換裝置後也能直接跳到該店附近)
function encodeFavs() {
  return Object.entries(state.favs)
    .map(([k, m]) => {
      let s = k;
      if (m.lat != null) s += `@${m.lat},${m.lng}`;
      if (m.n) s += `~${String(m.n).replace(/[;~]/g, "")}`;
      return s;
    })
    .join(";");
}
function decodeFavs(text) {
  const out = {};
  for (const part of String(text).split(";")) {
    const m = part.trim().match(/^(family|seven):([\w-]+)(?:@(-?[\d.]+),(-?[\d.]+))?(?:~(.{1,40}))?$/);
    if (!m) continue;
    const meta = m[3] ? { lat: +m[3], lng: +m[4] } : {};
    if (m[5]) meta.n = m[5];
    out[`${m[1]}:${m[2]}`] = meta;
  }
  return out;
}
function mergeFavs(incoming) {
  let added = 0;
  for (const [k, v] of Object.entries(incoming)) {
    if (!isFav(k)) { state.favs[k] = v; added++; }
    else if (state.favs[k].lat == null && v.lat != null) state.favs[k] = { ...state.favs[k], ...v };
  }
  saveFavs();
  return added;
}
async function exportFavs() {
  const n = Object.keys(state.favs).length;
  if (!n) return setStatus("還沒有最愛門市。按門市左上角的 ☆ 加入。", true);
  const url = `${location.origin}/?favs=${encodeURIComponent(encodeFavs())}`;
  try {
    await navigator.clipboard.writeText(url);
    setStatus(`已複製含 ${n} 間最愛的連結,在其他裝置開啟即可匯入。`);
  } catch {
    window.prompt("複製這個連結,在其他裝置開啟即可匯入最愛:", url);
  }
}
function importFavs() {
  const text = window.prompt("貼上最愛連結或代碼:");
  if (!text) return;
  let code = text.trim();
  try { code = new URL(code).searchParams.get("favs") || code; } catch { /* 不是網址,當作代碼 */ }
  const incoming = decodeFavs(code);
  const total = Object.keys(incoming).length;
  if (!total) return setStatus("看不懂這個代碼,請貼上「分享最愛」產生的連結。", true);
  const added = mergeFavs(incoming);
  setStatus(`匯入完成:新增 ${added} 間最愛(共 ${total} 間)。`);
  render();
}

// ---- 安全:所有外部字串渲染前都經 DOMPurify(去除任何標籤) ----
function clean(s) {
  const str = s == null ? "" : String(s);
  if (window.DOMPurify) return DOMPurify.sanitize(str, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
  return str.replace(/[<>&"']/g, ""); // 萬一 CDN 載入失敗的保底
}

function roundGrid(n) { return Math.round(n * GRID) / GRID; }
function round3(n) { return Math.round(n * 1000) / 1000; }
function clampR(r) { return Math.max(MIN_R, Math.min(MAX_R, Math.round(r || MIN_R))); }

function haversine(a, b) {
  const R = 6371000, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}
function fmtDist(m) {
  if (m == null) return "";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}
function fmtTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---- 查詢 ----
let querySeq = 0;
/**
 * @param {{lat:number,lng:number,radius?:number,label:string,fromMe?:boolean,fit?:boolean}} c
 */
async function query(c) {
  const seq = ++querySeq;
  const radius = clampR(c.radius);
  // 定位來源用網格化座標(不送精確位置),其他來源取小數 3 位
  const lat = c.fromMe ? roundGrid(c.lat) : round3(c.lat);
  const lng = c.fromMe ? roundGrid(c.lng) : round3(c.lng);
  state.center = { lat, lng, radius, label: c.label };
  if (!c.fromMe) state.me = null;
  state.fitPending = c.fit !== false;
  writeUrl();
  setStatus(`查詢中…(${c.label},半徑 ${fmtDist(radius)})`);
  try {
    const resp = await fetch(`${API}?lat=${lat}&lng=${lng}&radius=${radius}`, { headers: { Accept: "application/json" } });
    if (!resp.ok) throw new Error(`伺服器回應 ${resp.status}`);
    const data = await resp.json();
    if (seq !== querySeq) return; // 已有更新的查詢
    const origin = state.me || { lat, lng };
    state.stores = (data.stores || []).map((s) => ({ ...s, distance: haversine(origin, s) }));
    refreshFavMeta();
    renderBrandStatus(data.brands);
    const t = fmtTime(data.updatedAt);
    setStatus(`${c.label}:找到 ${state.stores.length} 間門市(半徑 ${fmtDist(radius)})· 更新於 ${t || "剛剛"}`);
    render();
  } catch (err) {
    if (seq !== querySeq) return;
    state.stores = [];
    render();
    setStatus(`查詢失敗:${clean(err.message)}`, true);
  }
}

function setStatus(text, isError) {
  const el = $("#status-text");
  el.textContent = text;
  el.style.color = isError ? "#b91c1c" : "";
}
function renderBrandStatus(brands) {
  if (!brands) return ($("#brand-status").textContent = "");
  const msgs = [];
  if (brands.seven?.disabled) msgs.push("7-11:尚未接上(缺 i珍食 憑證)");
  else if (brands.seven && !brands.seven.ok) msgs.push("7-11:查詢失敗");
  if (brands.family && !brands.family.ok) msgs.push("全家:查詢失敗");
  else if (brands.family?.error) msgs.push(`全家:${brands.family.error}`);
  $("#brand-status").textContent = msgs.join("　");
}

// ---- 網址參數:?lat=&lng=&r=&q=&brand= 可分享/外部串接;?favs= 匯入最愛 ----
function writeUrl() {
  const p = new URLSearchParams();
  if (state.center) {
    p.set("lat", state.center.lat);
    p.set("lng", state.center.lng);
    if (state.center.radius !== MIN_R) p.set("r", state.center.radius);
  }
  const kw = $("#keyword").value.trim();
  if (kw) p.set("q", kw);
  const brand = $("#brand-filter").value;
  if (brand) p.set("brand", brand);
  const qs = p.toString();
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}
function readUrl() {
  const p = new URLSearchParams(location.search);
  if (p.get("q")) $("#keyword").value = p.get("q");
  if (["family", "seven"].includes(p.get("brand"))) $("#brand-filter").value = p.get("brand");
  const favs = p.get("favs");
  if (favs) {
    const incoming = decodeFavs(favs);
    const n = Object.keys(incoming).length;
    if (n && window.confirm(`要匯入連結中的 ${n} 間最愛門市嗎?`)) {
      const added = mergeFavs(incoming);
      setStatus(`已匯入 ${added} 間新的最愛。勾選「只看最愛」可快速前往。`);
      $("#only-fav").checked = true;
    }
  }
  const lat = parseFloat(p.get("lat")), lng = parseFloat(p.get("lng"));
  if (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    query({ lat, lng, radius: Number(p.get("r")) || MIN_R, label: "連結位置" });
    return true;
  }
  if (favs) writeUrl(); // 拿掉 favs 參數,避免重新整理時重複詢問
  return false;
}

// ---- 篩選 / 排序 ----
function currentList() {
  const kw = $("#keyword").value.trim().toLowerCase();
  const brand = $("#brand-filter").value;
  const sort = $("#sort").value;
  const onlyFav = $("#only-fav").checked;
  let list = state.stores.map((s) => ({ ...s }));
  if (brand) list = list.filter((s) => s.brand === brand);
  if (onlyFav) list = list.filter((s) => isFav(storeKey(s)));
  if (kw) {
    list = list
      .map((s) => {
        const storeHit = s.storeName.toLowerCase().includes(kw) || s.address.toLowerCase().includes(kw);
        return storeHit ? s : { ...s, products: s.products.filter((p) => p.name.toLowerCase().includes(kw)) };
      })
      .filter((s) => s.products.length > 0);
  }
  list.forEach((s) => (s.totalQty = s.products.reduce((n, p) => n + p.qty, 0)));
  list.sort((a, b) =>
    sort === "qty" ? b.totalQty - a.totalQty : (a.distance ?? Infinity) - (b.distance ?? Infinity)
  );
  return list;
}

// ---- 清單渲染 ----
function render() {
  const list = currentList();
  renderListView(list);
  if (state.view === "map") renderMap(list);
}

function renderListView(list) {
  const root = $("#list-view");
  root.replaceChildren();
  if (!list.length) {
    const d = document.createElement("div");
    d.className = "empty";
    const kw = $("#keyword").value.trim();
    d.textContent = $("#only-fav").checked
      ? "這個範圍內沒有你收藏的最愛門市。"
      : state.stores.length
      ? `這個範圍內沒有符合「${kw}」的品名或店名。可換個關鍵字,或選行政區/在地圖上「搜尋此區域」擴大範圍。`
      : state.center
      ? "這個範圍目前查無即期食品。可選行政區或在地圖上換個區域再查。"
      : "尚未查詢。";
    root.appendChild(d);
    if ($("#only-fav").checked) root.appendChild(favJumpList());
    return;
  }
  for (const s of list) root.appendChild(storeCard(s));
  if ($("#only-fav").checked) {
    const extra = favJumpList(new Set(list.map(storeKey)));
    if (extra.childElementCount) root.appendChild(extra);
  }
}

// 不在目前結果中的最愛,提供「前往」按鈕(以該店座標重查)
function favJumpList(shown = new Set()) {
  const box = document.createElement("div");
  box.className = "fav-jump";
  const items = Object.entries(state.favs).filter(([k]) => !shown.has(k));
  if (!items.length) {
    if (!Object.keys(state.favs).length) {
      const p = document.createElement("p");
      p.textContent = "還沒有最愛。按門市左上角的 ☆ 加入,或按「匯入」貼上其他裝置分享的最愛。";
      box.appendChild(p);
    }
    return box;
  }
  const h = document.createElement("p");
  h.className = "fav-jump-title";
  h.textContent = "其他最愛門市(不在目前範圍):";
  box.appendChild(h);
  for (const [k, m] of items) {
    const row = document.createElement("div");
    row.className = "fav-jump-row";
    const name = document.createElement("span");
    name.textContent = clean(m.n || k.replace(/^family:/, "全家 #").replace(/^seven:/, "7-11 #"));
    row.appendChild(name);
    if (m.lat != null) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-small";
      b.textContent = "前往";
      b.addEventListener("click", () => query({ lat: m.lat, lng: m.lng, radius: MIN_R, label: m.n || "最愛門市" }));
      row.appendChild(b);
    }
    box.appendChild(row);
  }
  return box;
}

function storeCard(s) {
  const card = document.createElement("article");
  card.className = `store brand-${s.brand === "seven" ? "seven" : "family"}`;

  const head = document.createElement("div");
  head.className = "store-head";
  const badge = document.createElement("span");
  badge.className = `badge ${s.brand === "seven" ? "seven" : "family"}`;
  badge.textContent = clean(s.brandLabel || (s.brand === "seven" ? "7-11" : "全家"));
  const name = document.createElement("span");
  name.className = "store-name";
  name.textContent = clean(s.storeName);
  const dist = document.createElement("span");
  dist.className = "store-dist";
  dist.textContent = fmtDist(s.distance);
  const key = storeKey(s);
  const on = isFav(key);
  const fav = document.createElement("button");
  fav.type = "button";
  fav.className = "fav-btn" + (on ? " on" : "");
  fav.textContent = on ? "★" : "☆";
  fav.setAttribute("aria-label", on ? "取消最愛" : "加入最愛");
  fav.setAttribute("aria-pressed", String(on));
  fav.addEventListener("click", () => toggleFav(s));
  head.append(fav, badge, name, dist);

  const meta = document.createElement("div");
  meta.className = "store-meta";
  meta.textContent = clean(s.address);
  if (s.discountLabel) {
    const dc = document.createElement("span");
    dc.className = "discount";
    dc.textContent = clean(s.discountLabel);
    meta.appendChild(dc);
  }

  const ul = document.createElement("ul");
  ul.className = "prod-list";
  for (const p of s.products) {
    const li = document.createElement("li");
    li.className = "prod";
    const left = document.createElement("span");
    const nm = document.createElement("span");
    nm.textContent = clean(p.name);
    left.appendChild(nm);
    if (p.category) {
      const c = document.createElement("span");
      c.className = "cat";
      c.textContent = " · " + clean(p.category);
      left.appendChild(c);
    }
    const qty = document.createElement("span");
    qty.className = "qty";
    qty.textContent = `剩 ${p.qty}`;
    li.append(left, qty);
    ul.appendChild(li);
  }

  card.append(head, meta, ul);
  return card;
}

// ---- 地圖 ----
function ensureMap() {
  if (state.map) return;
  const c = state.center || { lat: 25.0375, lng: 121.5637 };
  state.map = L.map($("#map-view")).setView([c.lat, c.lng], 15);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap",
  }).addTo(state.map);
  state.markers = L.layerGroup().addTo(state.map);
  // 使用者移動地圖後顯示「搜尋此區域」;程式自己縮放時不顯示
  state.map.on("moveend", () => {
    if (state.suppressMove) return;
    $("#btn-search-area").hidden = false;
  });
  // 點地圖(非 marker)把該點設為中心
  state.map.on("click", (e) => {
    state.map.panTo(e.latlng);
    $("#btn-search-area").hidden = false;
  });
}
function programmaticMove(fn) {
  state.suppressMove = true;
  fn();
  clearTimeout(programmaticMove.t);
  programmaticMove.t = setTimeout(() => (state.suppressMove = false), 900);
}

function searchMapArea() {
  const m = state.map;
  const c = m.getCenter();
  const b = m.getBounds();
  // 以畫面中心到最近邊緣的距離當半徑
  const r = Math.min(
    haversine({ lat: c.lat, lng: c.lng }, { lat: b.getNorth(), lng: c.lng }),
    haversine({ lat: c.lat, lng: c.lng }, { lat: c.lat, lng: b.getEast() })
  );
  $("#btn-search-area").hidden = true;
  query({ lat: c.lat, lng: c.lng, radius: r, label: "地圖區域", fit: false });
}

function renderMap(list) {
  ensureMap();
  state.markers.clearLayers();
  const c = state.center;
  if (c) {
    L.circle([c.lat, c.lng], {
      radius: c.radius, color: "#2563eb", weight: 1, fillOpacity: 0.04, interactive: false,
    }).addTo(state.markers);
  }
  if (state.me) {
    L.circleMarker([state.me.lat, state.me.lng], {
      radius: 7, color: "#2563eb", fillColor: "#3b82f6", fillOpacity: 1, weight: 2,
    }).bindPopup("你的位置").addTo(state.markers);
  }
  for (const s of list) {
    const color = s.brand === "seven" ? "#e8730c" : "#0a8a3f";
    const top = s.products.slice(0, 6).map((p) => `${clean(p.name)}（剩 ${p.qty}）`).join("<br>");
    const html = `<b>${clean(s.brandLabel)} ${clean(s.storeName)}</b><br>${clean(s.address)}<br>${clean(s.discountLabel || "")}<br>${top}`;
    L.circleMarker([s.lat, s.lng], {
      radius: 8, color, fillColor: color, fillOpacity: 0.85, weight: 2,
    }).bindPopup(html).addTo(state.markers);
  }
  setTimeout(() => state.map.invalidateSize(), 50);
  if (state.fitPending && c) {
    state.fitPending = false;
    $("#btn-search-area").hidden = true;
    const bounds = L.latLng(c.lat, c.lng).toBounds(c.radius * 2);
    programmaticMove(() => state.map.fitBounds(bounds, { padding: [20, 20], maxZoom: 16 }));
  }
}

// ---- 檢視切換 ----
function setView(v) {
  state.view = v;
  const isMap = v === "map";
  $("#map-wrap").hidden = !isMap;
  $("#list-view").hidden = isMap;
  $("#tab-map").classList.toggle("active", isMap);
  $("#tab-list").classList.toggle("active", !isMap);
  $("#tab-map").setAttribute("aria-selected", String(isMap));
  $("#tab-list").setAttribute("aria-selected", String(!isMap));
  if (isMap) {
    if (!state.center) state.fitPending = false;
    renderMap(currentList());
  }
}

// ---- 定位 ----
function locate() {
  if (!navigator.geolocation) return locateFailed("此瀏覽器不支援定位。");
  setStatus("取得位置中…");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const me = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      state.me = me; // 精確位置只留在瀏覽器,用來算距離
      query({ ...me, radius: MIN_R, label: "我的位置", fromMe: true });
    },
    () => locateFailed("無法取得位置(可能被拒絕)。"),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}
function locateFailed(msg) {
  setStatus(`${msg}請改選縣市/行政區、輸入地址或地標,或切到地圖點選位置。`, true);
  $("#place").focus();
}

// ---- 地址/地標 ----
async function goPlace(e) {
  e.preventDefault();
  const text = $("#place").value.trim();
  if (!text) return;
  setStatus(`尋找「${text}」…`);
  try {
    const resp = await fetch(`${GEOCODE}?q=${encodeURIComponent(text)}`);
    if (resp.status === 404) return setStatus(`找不到「${text}」,試著加上縣市或改用地標名稱。`, true);
    if (!resp.ok) throw new Error(`伺服器回應 ${resp.status}`);
    const g = await resp.json();
    query({ lat: g.lat, lng: g.lng, radius: Math.min(g.radius || 0, 3000), label: text });
  } catch (err) {
    setStatus(`地址查詢失敗:${clean(err.message)}`, true);
  }
}

// ---- 縣市 / 行政區 ----
async function initCities() {
  try {
    const [cities, districts] = await Promise.all([
      fetch("/data/city-centers.json").then((r) => r.json()),
      fetch("/data/districts.json").then((r) => r.json()).catch(() => ({})),
    ]);
    state.districts = districts;
    const sel = $("#city-select");
    for (const c of cities) {
      const opt = document.createElement("option");
      opt.value = `${c.lat},${c.lng}`;
      opt.textContent = c.name;
      opt.dataset.name = c.name;
      sel.appendChild(opt);
    }
    sel.addEventListener("change", () => {
      fillDistricts();
      if (!sel.value) return;
      const [lat, lng] = sel.value.split(",").map(Number);
      const name = sel.options[sel.selectedIndex].dataset.name;
      query({ lat, lng, radius: 1500, label: `${name}中心(選行政區可查整區)` });
    });
    $("#district-select").addEventListener("change", () => {
      const ds = $("#district-select");
      const opt = ds.options[ds.selectedIndex];
      if (!ds.value) return;
      const city = sel.options[sel.selectedIndex].dataset.name;
      query({ lat: +opt.dataset.lat, lng: +opt.dataset.lng, radius: +opt.dataset.r, label: `${city}${opt.textContent}` });
    });
  } catch { /* 忽略 */ }
}
function fillDistricts() {
  const sel = $("#city-select");
  const ds = $("#district-select");
  ds.replaceChildren(new Option("行政區…", ""));
  const name = sel.value ? sel.options[sel.selectedIndex].dataset.name : "";
  const list = (state.districts && state.districts[name]) || [];
  for (const d of list) {
    if (d.lat == null) continue;
    const opt = new Option(d.name, `${d.lat},${d.lng}`);
    opt.dataset.lat = d.lat;
    opt.dataset.lng = d.lng;
    opt.dataset.r = clampR(d.r * 0.9);
    ds.appendChild(opt);
  }
  ds.disabled = ds.options.length <= 1;
}

function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

$("#btn-locate").addEventListener("click", locate);
$("#place-form").addEventListener("submit", goPlace);
$("#keyword").addEventListener("input", debounce(() => { render(); writeUrl(); }, 200));
$("#brand-filter").addEventListener("change", () => { render(); writeUrl(); });
$("#sort").addEventListener("change", render);
$("#only-fav").addEventListener("change", render);
$("#tab-list").addEventListener("click", () => setView("list"));
$("#tab-map").addEventListener("click", () => setView("map"));
$("#btn-search-area").addEventListener("click", searchMapArea);
$("#btn-fav-export").addEventListener("click", exportFavs);
$("#btn-fav-import").addEventListener("click", importFavs);

initCities();
if (!readUrl()) render();
