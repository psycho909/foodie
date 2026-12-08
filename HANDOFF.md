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
api/_lib/family.js    全家轉接器(可用)
api/_lib/seven.js     7-11 轉接器(預留,需 SEVEN_MID_V)
api/_lib/auth.js      token / 同源授權
server.js             本機開發伺服器(與 Vercel 共用同一份 handler)
public/index.html     頁面
public/app.js         前端邏輯(查詢/篩選/地圖/最愛)
public/styles.css     樣式(手機優先)
public/data/city-centers.json  22 縣市中心座標(拒絕定位時用)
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

## 待辦 / 下一步
1. **接上 7-11**:取得有效 `MID_V`(攔 OpenPoint App 自身封包),設為環境變數 `SEVEN_MID_V`,補完 `seven.js` 的 `GetStoreDetail`(目前只做到門市清單,逐品項未實作)。
2. **Vercel 環境變數**:專案已部署。待在 Vercel → Settings → Environment Variables 設 `API_TOKEN`(給 Msue 呼叫;設定後需 Redeploy 才生效)與 `SEVEN_MID_V`(選填)。
3. **驗證待確認項**(標 NOT VERIFIED):
   - 全家搜尋半徑與門市數量上限;`periodType` 欄位意義未知。
   - FamilyMart 端點回傳是否**只含即期品**(假設是,因來源是友善地圖),未逐一比對 App。
   - Msue 實際呼叫 API 的整合(假設走 JSON API,使用者未最終確認)。
4. 可選:縣市→行政區更細的選單;折扣排序(等 7-11 不同折扣率加入後才有意義)。

## 怎麼跑 / 怎麼測
```bash
node server.js   # http://localhost:3000
```
瀏覽器選「臺北市」即可看到資料(定位在無 HTTPS/權限環境可能不作用,用縣市選單測)。
