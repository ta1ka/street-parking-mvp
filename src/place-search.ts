// 駅名・住所での検索地点の指定。
// - 駅名: 国土数値情報（鉄道データ）から作った public/data/stations.json を端末内で照合（外部に送らない）
// - 住所: 国土地理院の地名検索API（登録・APIキー不要）。入力した文字だけを送り、現在地は送らない
import type { LngLat } from './types';

export interface Station { n: string; l: string[]; o: string[]; p: LngLat }
export interface StationData {
  source: { name: string; publisher: string; page: string; license: string; licenseUrl: string; credit: string };
  bbox: [number, number, number, number];
  stations: Station[];
}
export interface Place {
  kind: 'station' | 'address';
  label: string;   // 表示名（例「渋谷駅」「東京都中央区銀座四丁目」）
  detail: string;  // 補足（路線名など）
  point: LngLat;
}

/** 照合用の正規化: 全角英数→半角（NFKC）、空白除去、ヶ/ケ・ヵ/カの揺れをそろえる、末尾の「駅」を外す */
export function normalizeQuery(q: string): string {
  return q.normalize('NFKC').replace(/\s+/g, '').replace(/[ヶヵ]/g, m => (m === 'ヶ' ? 'ケ' : 'カ')).replace(/駅$/, '');
}

/** 駅名の候補（完全一致 → 前方一致 → 部分一致、同順位は路線数の多い順） */
export function matchStations(q: string, data: StationData | null, limit = 5): Place[] {
  const nq = normalizeQuery(q);
  if (!data || !nq) return [];
  const scored: { s: Station; score: number }[] = [];
  for (const s of data.stations) {
    const nn = normalizeQuery(s.n);
    const score = nn === nq ? 0 : nn.startsWith(nq) ? 1 : nn.includes(nq) ? 2 : -1;
    if (score >= 0) scored.push({ s, score });
  }
  scored.sort((a, b) => a.score - b.score || b.s.l.length - a.s.l.length || a.s.n.length - b.s.n.length);
  return scored.slice(0, limit).map(({ s }) => ({
    kind: 'station',
    label: `${s.n}駅`,
    detail: s.l.slice(0, 4).join('・') + (s.l.length > 4 ? ` ほか${s.l.length - 4}路線` : ''),
    point: s.p,
  }));
}

/** 住所検索をする価値があるか（駅名だけで済む短い語・明らかな駅名検索は送らない） */
export function looksLikeAddress(q: string): boolean {
  const nq = q.normalize('NFKC').replace(/\s+/g, '');
  if (nq.length < 2 || /駅$/.test(nq)) return false;
  return true;
}

const GSI_ENDPOINT = 'https://msearch.gsi.go.jp/address-search/AddressSearch';

interface GsiFeature { geometry?: { coordinates?: unknown }; properties?: { title?: unknown; addressCode?: unknown } }

/** 地名検索APIの応答から、都内（区間データの範囲内）の結果だけを取り出す */
export function parseGsiResults(json: unknown, bbox: [number, number, number, number] | null, limit = 5): Place[] {
  if (!Array.isArray(json)) return [];
  const out: Place[] = [];
  const seen = new Set<string>();
  for (const f of json as GsiFeature[]) {
    const title = typeof f?.properties?.title === 'string' ? f.properties.title : '';
    const c = f?.geometry?.coordinates;
    if (!title || !Array.isArray(c) || c.length < 2) continue;
    const [x, y] = [Number(c[0]), Number(c[1])];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    // 都内だけ（タイトルが「東京都」で始まるか、市区町村コードが東京都の 13）
    const code = typeof f.properties?.addressCode === 'string' ? f.properties.addressCode : '';
    if (!title.startsWith('東京都') && !code.startsWith('13')) continue;
    if (bbox && (x < bbox[0] || x > bbox[2] || y < bbox[1] || y > bbox[3])) continue;
    if (seen.has(title)) continue;
    seen.add(title);
    out.push({ kind: 'address', label: title.replace(/^東京都/, ''), detail: title.startsWith('東京都') ? '住所' : '地名', point: [x, y] });
    if (out.length >= limit) break;
  }
  return out;
}

export async function searchAddress(q: string, bbox: [number, number, number, number] | null, signal?: AbortSignal): Promise<Place[]> {
  const res = await fetch(`${GSI_ENDPOINT}?q=${encodeURIComponent(q.trim())}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseGsiResults(await res.json(), bbox);
}
