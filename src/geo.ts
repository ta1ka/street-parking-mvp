import type { LngLat } from './types';

const R = 6371008.8;
const RAD = Math.PI / 180;

/** 2点間の直線距離（m, ハーバーサイン） */
export function haversine(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/**
 * 点から折れ線群（区間の形状）への最短直線距離と、区間上の最寄り点を返す。
 * 都内スケール（数km）では基準点まわりの正距円筒近似で十分な精度（誤差は数cm〜数十cm）。
 * 最寄り点は「案内用の目安」であり、1台分の駐車枠の位置ではない。
 */
export function distanceToLines(p: LngLat, lines: LngLat[][]): { distanceM: number; nearest: LngLat } {
  const kx = Math.cos(p[1] * RAD) * R * RAD;
  const ky = R * RAD;
  const toXY = (q: LngLat) => [(q[0] - p[0]) * kx, (q[1] - p[1]) * ky] as const;
  let best = Infinity;
  let bestXY: readonly [number, number] = [0, 0];
  for (const line of lines) {
    if (line.length === 1) {
      const a = toXY(line[0]);
      const d = Math.hypot(a[0], a[1]);
      if (d < best) { best = d; bestXY = a; }
      continue;
    }
    for (let i = 0; i < line.length - 1; i++) {
      const a = toXY(line[i]), b = toXY(line[i + 1]);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      let t = len2 === 0 ? 0 : -(a[0] * dx + a[1] * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const x = a[0] + t * dx, y = a[1] + t * dy;
      const d = Math.hypot(x, y);
      if (d < best) { best = d; bestXY = [x, y]; }
    }
  }
  return { distanceM: best, nearest: [p[0] + bestXY[0] / kx, p[1] + bestXY[1] / ky] };
}

/** 表示用: 「直線約○m」 */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return '距離不明';
  if (m < 1000) return `直線約${Math.max(10, Math.round(m / 10) * 10)}m`;
  return `直線約${(m / 1000).toFixed(1)}km`;
}
