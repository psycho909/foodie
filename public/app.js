"use strict";

const API = "/api/items";
const GRID = 100; // 座標四捨五入到小數 2 位(約 1.1km),讓鄰近使用者共用快取
const $ = (sel) => document.querySelector(sel);

const FAV_KEY = "foodie:favs";
const state = {
  user: null,     // 使用者精確座標 {lat,lng}(僅存在瀏覽器端)
  stores: [],     // 原始回傳門市
  view: "list",
  map: null,
  markers: null,
  favs: loadFavs(), // 最愛門市 key 集合(brand:storeId),存在瀏覽器 localStorage
};

function storeKey(s) { return `${s.brand}:${s.storeId}`; }
function loadFavs() {
  try { return new Set(JSON.parse(localStorage.getItem(FAV_KEY) || "[]")); }
  catch { return new Set(); }
}
function saveFavs() {
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...state.favs])); } catch { /* ignore */ }
}
function toggleFav(key) {
  if (state.favs.has(key)) state.favs.delete(key);
  else state.favs.add(key);
  saveFavs();
  render();
}

// ---- 安全:所有外部字串渲染前都經 DOMPurify(去除任何標籤) ----
function clean(s) {
  const str = s == null ? "" : String(s);
  if (window.DOMPurify) return DOMPurify.sanitize(str, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
  return str.replace(/[<>&"']/g, ""); // 萬一 CDN 載入失敗的保底
}

function roundGrid(n) { return Math.round(n * GRID) / GRID; }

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
async function query(center, label) {
  state.user = center;
  setStatus(`查詢中…(${label})`);
  const lat = roundGrid(center.lat), lng = roundGrid(center.lng);
  try {
    const resp = await fetch(`${API}?lat=${lat}&lng=${lng}`, { headers: { Accept: "application/json" } });
    if (!resp.ok) throw new Error(`伺服器回應 ${resp.status}`);
    const data = await resp.json();
    state.stores = (data.stores || []).map((s) => ({
      ...s,
      distance: state.user ? haversine(state.user, { lat: s.lat, lng: s.lng }) : null,
    }));
    renderBrandStatus(data.brands);
    const t = fmtTime(data.updatedAt);
    setStatus(`找到 ${state.stores.length} 間門市 · 更新於 ${t || "剛剛"}`);
    render();
  } catch (err) {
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
  if (brands.seven?.disabled) msgs.push("7-11:暫無資料");
  else if (brands.seven && !brands.seven.ok) msgs.push("7-11:查詢失敗");
  if (brands.family && !brands.family.ok) msgs.push("全家:查詢失敗");
  $("#brand-status").textContent = msgs.join("　");
}

// ---- 篩選 / 排序 ----
function currentList() {
  const kw = $("#keyword").value.trim().toLowerCase();
  const brand = $("#brand-filter").value;
  const sort = $("#sort").value;
  const onlyFav = $("#only-fav").checked;
  let list = state.stores.map((s) => ({ ...s }));
  if (brand) list = list.filter((s) => s.brand === brand);
  if (onlyFav) list = list.filter((s) => state.favs.has(storeKey(s)));
  if (kw) {
    list = list
      .map((s) => ({ ...s, products: s.products.filter((p) => p.name.toLowerCase().includes(kw)) }))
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
    d.textContent = $("#only-fav").checked && state.stores.length
      ? "這個範圍內沒有你收藏的最愛門市。按門市左上角的 ☆ 可加入最愛。"
      : state.stores.length
      ? "沒有符合條件的即期品。試試清空關鍵字或換個品牌。"
      : "附近目前查無即期食品,或尚未查詢。";
    root.appendChild(d);
    return;
  }
  for (const s of list) root.appendChild(storeCard(s));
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
  const fav = document.createElement("button");
  fav.type = "button";
  fav.className = "fav-btn" + (state.favs.has(key) ? " on" : "");
  fav.textContent = state.favs.has(key) ? "★" : "☆";
  fav.setAttribute("aria-label", state.favs.has(key) ? "取消最愛" : "加入最愛");
  fav.setAttribute("aria-pressed", String(state.favs.has(key)));
  fav.addEventListener("click", () => toggleFav(key));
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

// ---- 地圖渲染 ----
function renderMap(list) {
  const el = $("#map-view");
  if (!state.map) {
    state.map = L.map(el).setView([state.user?.lat || 25.0375, state.user?.lng || 121.5637], 15);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
    }).addTo(state.map);
    state.markers = L.layerGroup().addTo(state.map);
  }
  state.markers.clearLayers();
  if (state.user) {
    L.circleMarker([state.user.lat, state.user.lng], {
      radius: 7, color: "#2563eb", fillColor: "#3b82f6", fillOpacity: 1, weight: 2,
    }).bindPopup("你的位置").addTo(state.markers);
  }
  const pts = [];
  for (const s of list) {
    const color = s.brand === "seven" ? "#e8730c" : "#0a8a3f";
    const top = s.products.slice(0, 6).map((p) => `${clean(p.name)}（剩 ${p.qty}）`).join("<br>");
    const html = `<b>${clean(s.brandLabel)} ${clean(s.storeName)}</b><br>${clean(s.address)}<br>${clean(s.discountLabel || "")}<br>${top}`;
    L.circleMarker([s.lat, s.lng], {
      radius: 8, color, fillColor: color, fillOpacity: 0.85, weight: 2,
    }).bindPopup(html).addTo(state.markers);
    pts.push([s.lat, s.lng]);
  }
  if (state.user) pts.push([state.user.lat, state.user.lng]);
  if (pts.length) state.map.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
  setTimeout(() => state.map.invalidateSize(), 50);
}

// ---- 檢視切換 ----
function setView(v) {
  state.view = v;
  const isMap = v === "map";
  $("#map-view").hidden = !isMap;
  $("#list-view").hidden = isMap;
  $("#tab-map").classList.toggle("active", isMap);
  $("#tab-list").classList.toggle("active", !isMap);
  $("#tab-map").setAttribute("aria-selected", String(isMap));
  $("#tab-list").setAttribute("aria-selected", String(!isMap));
  if (isMap) renderMap(currentList());
}

// ---- 定位 ----
function locate() {
  if (!navigator.geolocation) return setStatus("此瀏覽器不支援定位,請改選縣市。", true);
  setStatus("取得位置中…");
  navigator.geolocation.getCurrentPosition(
    (pos) => query({ lat: pos.coords.latitude, lng: pos.coords.longitude }, "我的位置"),
    () => setStatus("無法取得位置(可能被拒絕)。請改選縣市。", true),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

// ---- 初始化 ----
async function initCities() {
  try {
    const cities = await fetch("/data/city-centers.json").then((r) => r.json());
    const sel = $("#city-select");
    for (const c of cities) {
      const opt = document.createElement("option");
      opt.value = `${c.lat},${c.lng}`;
      opt.textContent = c.name;
      opt.dataset.name = c.name;
      sel.appendChild(opt);
    }
    sel.addEventListener("change", () => {
      if (!sel.value) return;
      const [lat, lng] = sel.value.split(",").map(Number);
      const name = sel.options[sel.selectedIndex].dataset.name;
      query({ lat, lng }, name);
    });
  } catch { /* 忽略 */ }
}

function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

$("#btn-locate").addEventListener("click", locate);
$("#keyword").addEventListener("input", debounce(render, 200));
$("#brand-filter").addEventListener("change", render);
$("#sort").addEventListener("change", render);
$("#only-fav").addEventListener("change", render);
$("#tab-list").addEventListener("click", () => setView("list"));
$("#tab-map").addEventListener("click", () => setView("map"));

initCities();
