# T1 端點驗證結果(進行中)

驗證日期:2026-12-08。測試位置:台北車站(25.0478, 121.5170)。測試環境:本機,非 Vercel IP。

## 全家 `POST https://stamp.family.com.tw/api/maps/MapProductInfo` — 可用(本機實測)
- 請求:`{"ProjectCode":"202106302","latitude":25.0478,"longitude":121.5170}`,`Content-Type: application/json`。
- 回應 HTTP 200,`{"code":1,"data":[...]}`。無需登入、token 或特殊標頭。
- 每間門市欄位:`oldPKey`(店號)、`name`、`tel`、`address`、`latitude`、`longitude`、`distance`(公尺)、`updateDate`(門市庫存更新時間)、`info[]`。
- `info[]` 結構:大類(飯糰手卷、三明治沙拉等)→ `categories[]` → `products[]`(`code`、`name`、`qty`)。
- 沒有價格、折扣、取餐時間欄位,與先前調查一致。`updateDate` 可作為「最後更新時間」來源。
- CORS:回應 `Access-Control-Allow-Origin` 會回射請求的 Origin,且 `Allow-Credentials: true`。理論上瀏覽器可直連,但仍走自己的代理,以便快取並隱藏來源。
- Vercel 雲端 IP:**已驗證不被擋**(2026-12-08,https://foodie-lac-nine.vercel.app/api/items 回 64 間門市)。
- 未驗證:回傳門市數量上限與搜尋半徑;`ProjectCode` 是否長期有效。
- 7-11 另補充:`Alan-Cheng/Friendly-Cat` 的 Worker 以 `MALL_KEY`/`MID`/`GID` 用 AES-GCM 動態產生 `MID_V`,這三個機密來自 App 逆向,未採用。`taiwan-7-11` 寫死的 `MID_V` 已過期。第一版決定 7-11 停用。

## 7-11 實測結果(2026-12-08):不可用
用參考專案公開的 `MID_V` 呼叫一次 `AccessToken`,回 `{"message":"登入憑證已過期","isSuccess":false}`。取不到 token,後續端點未測。
結論:該 `MID_V` 已失效。取得新的 `MID_V` 需要從 7-11 App 擷取,依先前約定不做;第一版先只上全家,7-11 顯示「暫無資料」。

## 7-11 `lovefood.openpoint.com.tw` — 原先計畫(保留供參考)
- 流程:`POST /Auth/FrontendAuth/AccessToken?mid_v=<MID_V>` 取 token,再 `POST /Search/FrontendStoreItemStock/GetNearbyStoreList?token=`。
- 需要 `MID_V`。參考專案 `tbdavid2019/taiwan-7-11` 在原始碼中寫死了一組,另有註解說會過期。
- 暫停原因:`MID_V` 是從 7-11 App 擷取的憑證,不是我們自己的。使用他人公開的這組是否可接受,需使用者決定。
