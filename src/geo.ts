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

/** 直線距離を道のりの目安に直す係数（街路を折れて歩くぶん） */
export const WALK_DETOUR = 1.3;
/** 徒歩の速さ（分速80m。不動産広告の「徒歩○分」と同じ基準） */
export const WALK_M_PER_MIN = 80;
/** 徒歩の所要時間の目安（分、切り上げ・最低1分）。信号・階段・実際の道のりは考慮しない */
export function walkMinutes(m: number): number | null {
  if (!Number.isFinite(m) || m < 0) return null;
  return Math.max(1, Math.ceil((m * WALK_DETOUR) / WALK_M_PER_MIN));
}
export function formatWalk(m: number): string {
  const min = walkMinutes(m);
  return min == null ? '' : `徒歩約${min}分`;
}

/** 区間の線（最長の部分）の中間点。ピン表示用の代表点で、駐車枠の位置ではない */
export function midpointOfLines(lines: LngLat[][]): LngLat {
  let best: LngLat[] = lines[0];
  let bestLen = -1;
  const lenOf = (l: LngLat[]) => l.slice(1).reduce((s, q, i) => s + haversine(l[i], q), 0);
  for (const l of lines) { const L = lenOf(l); if (L > bestLen) { bestLen = L; best = l; } }
  if (best.length === 1 || bestLen <= 0) return best[0];
  let half = bestLen / 2;
  for (let i = 0; i < best.length - 1; i++) {
    const d = haversine(best[i], best[i + 1]);
    if (half <= d) {
      const t = d === 0 ? 0 : half / d;
      return [best[i][0] + (best[i + 1][0] - best[i][0]) * t, best[i][1] + (best[i + 1][1] - best[i][1]) * t];
    }
    half -= d;
  }
  return best[best.length - 1];
}

/** 点に最も近い辺の向き（度、北から時計回り）。区間の線の向きをストリートビューのカメラ方向に使う */
export function bearingNear(lines: LngLat[][], [lng, lat]: LngLat): number | null {
  const k = Math.cos((lat * Math.PI) / 180);
  let best = Infinity, out: number | null = null;
  for (const l of lines) for (let i = 0; i < l.length - 1; i++) {
    const [ax, ay] = l[i], [bx, by] = l[i + 1];
    const dx = (bx - ax) * k, dy = by - ay, px = (lng - ax) * k, py = lat - ay;
    const len = dx * dx + dy * dy;
    if (!len) continue;
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len));
    const d = Math.hypot(px - t * dx, py - t * dy);
    if (d < best) { best = d; out = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360; }
  }
  return out;
}
