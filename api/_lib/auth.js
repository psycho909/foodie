// 請求授權:
// - 帶正確 token(標頭 x-api-token 或 query token)→ 放行(供 Msue 等程式呼叫)
// - 同源請求(Referer / Origin 的 host 等於本站 host)→ 放行(供網頁本身呼叫,token 不寫進前端)
// - 其餘 → 擋下
// API_TOKEN 未設定時(例如本機開發),僅允許同源請求。

export function authorize(req) {
  const token = req.headers["x-api-token"] || getQuery(req).get("token");
  const expected = process.env.API_TOKEN;
  if (expected && token && safeEqual(token, expected)) {
    return { ok: true, via: "token" };
  }
  if (isSameOrigin(req)) {
    return { ok: true, via: "same-origin" };
  }
  return { ok: false };
}

export function getQuery(req) {
  const host = req.headers.host || "localhost";
  return new URL(req.url, `http://${host}`).searchParams;
}

function isSameOrigin(req) {
  const host = (req.headers.host || "").toLowerCase();
  if (!host) return false;
  const src = req.headers.origin || req.headers.referer || "";
  if (!src) return false;
  try {
    return new URL(src).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
