# 即期食品地圖(全家友善食光 · 7-11 i珍食)

合併查詢你附近**全家「友善食光」**與 **7-11「i珍食」**的即期食品,依位置與品名搜尋。手機優先,附清單/地圖切換與「加入最愛」。個人使用,不對外宣傳。

> ⚠️ 資料來自各超商**非官方**端點,庫存可能與門市實際不符,折扣與到期時間僅供參考。

## 功能
- 用定位或選縣市查附近即期品(定位只在瀏覽器端計算距離,不上傳)
- 品名關鍵字搜尋、品牌篩選、距離/庫存排序
- 清單 ⇄ 地圖(Leaflet + OpenStreetMap)切換
- ⭐ 加入最愛門市(存在瀏覽器 localStorage)
- JSON API 供程式(如 Msue AI 小幫手)呼叫

## 目前狀態
- **全家:可用**(端點 `stamp.family.com.tw`,無需憑證)。
- **7-11:暫無資料**。端點需要 `MID_V` 憑證,公開的已過期;取得有效憑證需自 OpenPoint App 擷取。設定環境變數 `SEVEN_MID_V` 後即會啟用(見 `api/_lib/seven.js`)。

## 本機執行
```bash
node server.js          # 預設 http://localhost:3000
```
需 Node.js 18+(開發用 v22)。靜態檔在 `public/`,API 函式在 `api/`。

## 部署(Vercel)
1. 匯入此 repo 到 Vercel(框架選 Other,無需 build)。
2. 環境變數:
   - `API_TOKEN`(選填):設定後,外部程式需帶 `x-api-token` 標頭或 `?token=` 才能呼叫 `/api/items`;網頁本身同源免 token。
   - `SEVEN_MID_V`(選填):有效的 7-11 憑證,設定後啟用 7-11。
3. `public/` 自動為靜態網站,`api/*.js` 自動為 Serverless Functions。

## JSON API
```
GET /api/items?lat=<緯度>&lng=<經度>&q=<品名>&brand=<family|seven>
標頭 x-api-token: <API_TOKEN>   # 非同源呼叫時必帶
```
回傳 `{ updatedAt, brands, storeCount, stores:[{ brand, storeName, address, lat, lng, discountLabel, products:[{name,qty,category}] }] }`。

## 架構
- 前端:原生 HTML/CSS/JS(`public/`),DOMPurify 處理外部字串,`noindex` + `robots.txt`。
- 後端:Vercel Serverless Functions(`api/`),同一份程式用 `server.js` 可在本機跑。
- 快取:同源請求回 `s-maxage=900, stale-while-revalidate`;前端把座標四捨五入到小數 2 位,讓鄰近使用者共用邊緣快取。

詳見 [SPEC.md](SPEC.md)、[TICKETS.md](TICKETS.md)、[HANDOFF.md](HANDOFF.md)、[docs/endpoint-findings.md](docs/endpoint-findings.md)。
