// 地理小工具:距離、蜂巢格點、限制並行數的 map。

const R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;

export function haversine(a, b) {
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/** 以 center 為中心、半徑 radius(公尺)內的蜂巢格點,間距 spacing(公尺)。 */
export function tilePoints(center, radius, spacing) {
  const mPerLat = 111320;
  const mPerLng = 111320 * Math.cos(toRad(center.lat));
  const dy = (spacing * Math.sqrt(3)) / 2;
  const reach = radius + spacing / 2; // 邊緣多放一圈,確保圓周也被覆蓋
  const rows = Math.ceil(reach / dy);
  const pts = [];
  for (let j = -rows; j <= rows; j++) {
    const y = j * dy;
    const offset = Math.abs(j) % 2 ? spacing / 2 : 0;
    const cols = Math.ceil(reach / spacing) + 1;
    for (let i = -cols; i <= cols; i++) {
      const x = i * spacing + offset;
      if (Math.hypot(x, y) > reach) continue;
      pts.push({ lat: center.lat + y / mPerLat, lng: center.lng + x / mPerLng });
    }
  }
  return pts;
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
