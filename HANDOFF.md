# HANDOFF — 即期食品地圖

最後更新:2026-12-08。給接手的開發者或下一個 session。

## 目標
不宣傳、供本人與 Msue AI 小幫手使用的網頁 + JSON API,合併查詢全家「友善食光」與 7-11「i珍食」即期食品,依位置與品名搜尋。只做查詢瀏覽,不做下單/會員/推播。完整需求見 [SPEC.md](SPEC.md)。

## 現況(可運作)
v1 完成並通過本機瀏覽器實測。**全家可用,7-11 暫停(缺憑證)。**

已實作並驗證:
- `GET /api/items?lat=&lng=&q=&brand=` — 合併全家+7-11,token/同源授權,同源快取。
- 全家轉接器(`api/_lib/family.js`):實測回傳 64 間門市(台北),欄位含店名/地址/座標/庫存更新時間/品項數量。
- 前端(`public/`):定位、縣市選單、品名搜尋、品牌篩選、距離/庫存排序、清單⇄地圖(Leaflet)、⭐加入最愛(localStorage)。
- 安全:DOMPurify 處理所有外部字串(已驗證 `<img onerror>` 被清除)、`noindex` meta + `robots.txt` + `X-Robots-Tag`。
- 本機實測結果:auth 401/401/200 正確;關鍵字「飯糰」「沙拉」篩選正確;地圖 markers 正常;最愛持久化正常;Console 無錯誤。

## v1.1 修正(2026-12-08,回饋清單 P0–P2)
- **P0 查不到整區**:全家端點單次只回約 1 km 內門市(實測 maxDist ≈ 990 m)。`/api/items` 新增 `radius`(公尺,預設 1000、上限 4000),>1000 時以蜂巢格點(間距 1600 m)多次查詢、合併去重,並只保留半徑內門市;函式內每格點記憶體快取 5 分鐘。實測三重中心半徑 3.5 km → 226 間,約 2.9 秒。
- **P0 行政區選單**:`public/data/districts.json`(22 縣市、368 個鄉鎮市區;中心與範圍半徑由 Nominatim 邊界框預先算好)。選行政區以 `min(區範圍×0.9, 4 km)` 查整區;只選縣市則查縣市中心 1.5 km。
- **P0 店名搜尋**:關鍵字同時比對品名、店名、地址;店名/地址命中時保留整店品項(前端與 API `q` 一致)。「力行」可查到全家三重力行店。
- **P0 地圖重查**:使用者拖曳/縮放/點地圖後出現「🔍 搜尋此區域」,以畫面中心、到最近邊緣距離為半徑重查,保持目前視野;查詢範圍以淡藍圓圈顯示。
- **P1 定位失敗備案**:新增「地址或地標」輸入 → `GET /api/geocode?q=`(轉接 OSM Nominatim,限台灣,同樣需授權,邊緣快取 30 天)。另可在地圖點選中心。
- **P1 網址參數**:支援 `?lat=&lng=&r=&q=&brand=`,每次查詢以 `replaceState` 寫回網址(定位來源只寫網格化座標)。
- **P2 7-11「暫無資料」**:原因確認是 Vercel/本機未設 `SEVEN_MID_V`,不是端點掛掉;提示改為「7-11:尚未接上(缺 i珍食 憑證)」。仍待使用者提供憑證。
- **P2 最愛跨裝置**:「分享最愛」複製 `?favs=brand:id@lat,lng~店名;...` 連結,開啟時詢問是否匯入;「匯入」可貼連結或代碼。最愛改存 `foodie:favs2`(含店名/座標,舊 `foodie:favs` 自動轉換並同步寫回)。勾「只看最愛」時,不在目前範圍的最愛會列出並可「前往」。
- 本機:此機器 3000 埠被 Windows 保留(EACCES),改用 `PORT=5173 node server.js`。

## 線上部署(已驗證,2026-12-08)
- 網址:https://foodie-lac-nine.vercel.app/ (Vercel,來源 GitHub `psycho909/foodie` 的 `main`,push 自動部署)。
- 線上實測結果(實際執行,非推測):
  - `/` 200;`/api/health` 200;`/robots.txt` 為 `Disallow: /`;回應標頭有 `X-Robots-Tag: noindex, nofollow`。
  - `/api/items` 無 token 且非同源 → **401**;同源 → **200**,台北回傳 64 間門市(API),頁面顯示 32 間(去除無庫存/篩選後)。
  - **全家端點沒有擋 Vercel 雲端 IP**(原本的未驗證風險已解除)。
  - 邊緣快取生效:重複請求 `x-vercel-cache: HIT`,約 57 ms。
  - 瀏覽器載入線上頁面:選縣市出清單、`DOMPurify` 與 `Leaflet` 載入、Console 無錯誤、7-11 顯示「暫無資料」。
- 尚未驗證:帶 `API_TOKEN` 的呼叫(不確定 Vercel 是否已設此環境變數);手機真機定位(只測了縣市選單,瀏覽器窗格無法授權定位)。

## 檔案地圖
```
api/items.js          主端點(合併、篩選、快取、授權)
api/health.js         健康檢查
api/geocode.js        地址/地標 → 座標(Nominatim 轉接)
api/_lib/geo.js       距離、蜂巢格點、限並行
api/_lib/family.js    全家轉接器(可用)
api/_lib/seven.js     7-11 轉接器(預留,需 SEVEN_MID_V)
api/_lib/auth.js      token / 同源授權
server.js             本機開發伺服器(與 Vercel 共用同一份 handler)
public/index.html     頁面
public/app.js         前端邏輯(查詢/篩選/地圖/最愛)
public/styles.css     樣式(手機優先)
public/data/city-centers.json  22 縣市中心座標(拒絕定位時用)
public/data/districts.json     368 鄉鎮市區中心座標與範圍半徑
public/robots.txt
vercel.json           X-Robots-Tag 標頭
docs/endpoint-findings.md  端點驗證紀錄
SPEC.md / TICKETS.md
```

## 關鍵決策
- 只用非官方端點;7-11 需從 OpenPoint App 擷取 `MID_V`(會過期),不反組譯 App。
- 端點無價格、無到期時間 → 只顯示固定折扣標籤(全家「約 7 折 參考」),不顯示推估價格。
- 「全台」= 任意座標即時查,不預先爬資料。距離在前端用精確座標重算(送 API 的座標已網格化以利快取)。
- 位置不上傳伺服器(僅送網格化座標供查詢)。

## 等待使用者提供(全部暫緩,2026-12-08)
| 項目 | 狀態 | 拿到後要做的事 |
|---|---|---|
| Vercel `API_TOKEN` | 使用者尚未設定 | 依下方待辦 2 的路徑設定 → Redeploy → 使用者自行用 `curl.exe` 驗證,只回報 200/401,不貼 token |
| 7-11 | **已實測,此路不通** | 使用者 2026-12-08 提供有效 `MID_V`,實測:可換到 token,但那不是查門市用的 member token(App 內部另換,效期僅 10 分鐘),門市端點一律 401。光有 `MID_V` 無法在伺服器查 7-11。詳見 docs/endpoint-findings.md。決定維持停用,除非日後願意還原 App 內部換發邏輯(專案不做) |
| Msue 取資料方式 | 未確認,目前假設呼叫 JSON API | 若 Msue 是讀網頁或其他方式,需調整介面 |

## 範圍變更紀錄
- 「加入最愛」原不在 SPEC,使用者實作中途提出,已加入:門市卡片 ☆/★、「只看最愛」篩選、存在 localStorage(`foodie:favs`,key 為 `brand:storeId`),已實測持久化。
- 價格篩選與折扣排序未做:端點無價格,全家折扣率單一,排序改為「距離」與「庫存多到少」。

## 待辦 / 下一步
1. **接上 7-11**:取得有效 `MID_V`(攔 OpenPoint App 自身封包),設為環境變數 `SEVEN_MID_V`,補完 `seven.js` 的 `GetStoreDetail`(目前只做到門市清單,逐品項未實作)。
2. **Vercel 環境變數(暫緩,使用者尚未設定)**:專案已部署。新版 Vercel 介面左側選單沒有獨立的「Environment Variables」,要從 Settings → Environments → 點「Production」那列進去,在該頁的 Environment Variables 區塊新增 `API_TOKEN`(給 Msue 呼叫)與 `SEVEN_MID_V`(選填)。設定後需到 Deployments → 最新一筆 ⋯ → Redeploy 才生效。驗證:帶 `x-api-token` 呼叫 `/api/items` 應回 200,錯 token 回 401。token 值不要貼進對話。
3. **驗證待確認項**(標 NOT VERIFIED):
   - 全家搜尋半徑與門市數量上限;`periodType` 欄位意義未知。
   - FamilyMart 端點回傳是否**只含即期品**(假設是,因來源是友善地圖),未逐一比對 App。
   - Msue 實際呼叫 API 的整合(假設走 JSON API,使用者未最終確認)。
4. 可選:縣市→行政區更細的選單;折扣排序(等 7-11 不同折扣率加入後才有意義)。

## 怎麼跑 / 怎麼測
```bash
node server.js   # http://localhost:3000(3000 被佔用時:PORT=5173 node server.js)
```
瀏覽器選「臺北市」即可看到資料(定位在無 HTTPS/權限環境可能不作用,用縣市選單測)。
