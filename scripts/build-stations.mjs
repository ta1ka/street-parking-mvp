#!/usr/bin/env node
// 国土数値情報（鉄道データ N02）の駅を、駅名検索用の public/data/stations.json に変換する。
//   npm run data:stations -- <N02-XX_Station.geojson のパス> --version=N02-24
// 取得: https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html の N02-24_GML.zip を展開し、
//       UTF-8/N02-24_Station.geojson を指定する（12MBあるため data/raw/ には置かない）。
// 範囲: 警視庁の区間データ（public/data/segments.geojson）の範囲に約3kmの余白を足した矩形内の駅だけを残す。
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './lib.mjs';

const args = process.argv.slice(2);
const input = args.find(a => !a.startsWith('--'));
const opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => a.replace(/^--/, '').split('=')));
if (!input) {
  console.error('使い方: npm run data:stations -- <N02-XX_Station.geojson> --version=N02-24');
  process.exit(1);
}
const version = opt.version ?? path.basename(input).replace(/_Station\.geojson$/i, '');

const src = JSON.parse(fs.readFileSync(input, 'utf8'));
const need = ['N02_003', 'N02_004', 'N02_005', 'N02_005g'];
const missing = need.filter(k => !(k in (src.features[0]?.properties ?? {})));
if (missing.length) {
  console.error(`想定した列がありません: ${missing.join(', ')}。実ファイルの列: ${Object.keys(src.features[0]?.properties ?? {}).join(', ')}`);
  process.exit(1);
}

// 区間データの範囲 + 余白（約3km）
const seg = JSON.parse(fs.readFileSync(path.resolve('public/data/segments.geojson'), 'utf8'));
let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
for (const f of seg.features) for (const line of f.geometry.coordinates) for (const [x, y] of line) {
  w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
}
const M = 0.03;
const bbox = [w - M, s - M, e + M, n + M].map(v => Math.round(v * 1e4) / 1e4);
const inBox = ([x, y]) => x >= bbox[0] && x <= bbox[2] && y >= bbox[1] && y <= bbox[3];

const OPERATOR = { 東日本旅客鉄道: 'JR東日本', 東海旅客鉄道: 'JR東海', 東京地下鉄: '東京メトロ', 東京都: '都営' };
const lineName = (l) => l.replace(/^\d+号線/, ''); // 「3号線銀座線」→「銀座線」
const center = (coords) => {
  const pts = coords.flat(Infinity).length === coords.length * 2 ? coords : coords.flat();
  const sx = pts.reduce((a, p) => a + p[0], 0), sy = pts.reduce((a, p) => a + p[1], 0);
  return [sx / pts.length, sy / pts.length];
};

// 同じグループコード（乗換駅など）をまとめる
const groups = new Map();
for (const f of src.features) {
  const p = f.properties;
  const c = center(f.geometry.coordinates);
  if (!inBox(c)) continue;
  const key = p.N02_005g || `${p.N02_005}@${p.N02_005c}`;
  const g = groups.get(key) ?? { name: p.N02_005, pts: [], lines: new Set(), ops: new Set() };
  g.pts.push(c);
  g.lines.add(lineName(p.N02_003));
  g.ops.add(OPERATOR[p.N02_004] ?? p.N02_004);
  groups.set(key, g);
}

// グループコードが別でも、同名で 700m 以内なら1駅にまとめる（同名の別の駅は残す）
const R = 6371008.8, RAD = Math.PI / 180;
const dist = (a, b) => {
  const x = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD), y = b[1] - a[1];
  return Math.hypot(x, y) * RAD * R;
};
const merged = [];
for (const g of groups.values()) {
  const c = center(g.pts);
  const hit = merged.find(m => m.name === g.name && dist(center(m.pts), c) < 700);
  if (hit) { hit.pts.push(...g.pts); g.lines.forEach(l => hit.lines.add(l)); g.ops.forEach(o => hit.ops.add(o)); }
  else merged.push({ ...g, pts: [...g.pts], lines: new Set(g.lines), ops: new Set(g.ops) });
}

const stations = merged
  .map(m => {
    const [x, y] = center(m.pts);
    return { n: m.name, l: [...m.lines].sort(), o: [...m.ops].sort(), p: [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5] };
  })
  .sort((a, b) => a.n.localeCompare(b.n, 'ja'));

const out = {
  source: {
    name: `国土数値情報（鉄道データ）${version}`,
    publisher: '国土交通省',
    page: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/deed.ja',
    credit: `「国土数値情報（鉄道データ）」（国土交通省）（${version}）を加工して作成`,
    sha256: sha256(input),
    builtAt: new Date().toISOString(),
  },
  processing: [
    '駅のホームの線の中心を駅の位置とし、同じグループコード（乗換駅）と、同名で700m以内の駅を1つにまとめた',
    `警視庁の区間データの範囲に約3kmの余白を足した矩形（${bbox.join(', ')}）内の駅だけを収録`,
    '路線名の「◯号線」を省き、事業者名を短縮（例: 東京地下鉄→東京メトロ）',
  ],
  bbox,
  stations,
};
const outPath = path.resolve('public/data/stations.json');
fs.writeFileSync(outPath, JSON.stringify(out));
console.log(`stations.json: ${stations.length}駅（元の駅 ${src.features.length}件、範囲 ${bbox.join(',')}）→ ${outPath}`);
