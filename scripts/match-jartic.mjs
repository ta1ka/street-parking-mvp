#!/usr/bin/env node
// JARTIC「交通規制情報（拡張版標準フォーマット）」東京都版の zip から、
// 時間制限駐車区間（public/data/segments.geojson）に重なる「駐車禁止」「駐停車禁止」「駐（停）車可」の線規制を抜き出す。
//   node scripts/match-jartic.mjs path/to/typeD_tokyo.zip
// 出力: data/raw/jartic_matched.json（区間id → 規制の配列）。その後 npm run data:restrictions で public/data/ に変換。
//
// 照合方法: 区間の線上の点（各辺を4等分）のうち半分以上が規制の線から15m以内にあれば「重なる」とみなす。
// 道路の反対側の規制を拾うことがあるため、片側規制はアプリ側で「どちら側か判別できない」と表示する。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const zipPath = process.argv[2];
if (!zipPath) { console.error('使い方: node scripts/match-jartic.mjs typeD_tokyo.zip'); process.exit(1); }

// ---- zip（中央ディレクトリを読んで最初の .csv を展開） ----
const b = fs.readFileSync(zipPath);
let e = b.length - 22;
while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
if (e < 0) throw new Error('zip の終端レコードが見つかりません');
const n = b.readUInt16LE(e + 10);
let p = b.readUInt32LE(e + 16);
let csv = null;
for (let i = 0; i < n; i++) {
  const method = b.readUInt16LE(p + 10), cs = b.readUInt32LE(p + 20), fl = b.readUInt16LE(p + 28), el = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), off = b.readUInt32LE(p + 42);
  const name = b.subarray(p + 46, p + 46 + fl).toString('latin1');
  p += 46 + fl + el + cl;
  if (!/\.csv$/i.test(name)) continue;
  const s = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28);
  const data = b.subarray(s, s + cs);
  csv = method === 8 ? zlib.inflateRawSync(data) : data;
  break;
}
if (!csv) throw new Error('zip 内に CSV がありません');
const text = new TextDecoder('shift_jis').decode(csv);

// ---- CSV ----
const parse = l => { const out = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
const lines = text.split(/\r?\n/);
const hdr = parse(lines[0]);
const col = name => { const i = hdr.indexOf(name); if (i < 0) throw new Error(`列がありません: ${name}`); return i; };
const C = { code: col('共通規制種別コード'), plc: col('点・線・面コード'), name: col('県別規制種別名称'), key: col('ユニークキー'), coords: col('規制場所の経度緯度'),
  set1: col('対象期間1_開始'), ex1: col('除外期間1_開始'), side: col('片側・両側コード'), sideSpec: col('側指定コード'), cond: col('規制条件'), content: col('規制内容'), note: col('備考') };
const TARGET = new Set(['115', '65', '70', '116']);
const rows = [];
for (const l of lines.slice(1)) { if (!l) continue; const f = parse(l); if (TARGET.has(f[C.code]) && f[C.plc] === '2' && f[C.coords]) rows.push(f); }

// ---- 照合 ----
const K = 111320, cos = Math.cos(35.68 * Math.PI / 180);
const P = ([x, y]) => [x * K * cos, y * K];
const polylines = rows.map(f => f[C.coords].split(';').map(s => P(s.trim().split(/\s+/).map(Number))).filter(q => Number.isFinite(q[0])));
const G = 200, grid = new Map();
polylines.forEach((L, i) => { const seen = new Set(); for (const [x, y] of L) { const k = `${Math.floor(x / G)},${Math.floor(y / G)}`; if (!seen.has(k)) { seen.add(k); (grid.get(k) ?? grid.set(k, []).get(k)).push(i); } } });
const dseg = (q, a, c) => { const dx = c[0] - a[0], dy = c[1] - a[1], l = dx * dx + dy * dy; let t = l ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]); };
const dline = (q, L) => { if (L.length === 1) return Math.hypot(q[0] - L[0][0], q[1] - L[0][1]); let m = Infinity; for (let i = 0; i < L.length - 1; i++) m = Math.min(m, dseg(q, L[i], L[i + 1])); return m; };
const nz = v => (v === '' || v == null ? null : v);
const seg = JSON.parse(fs.readFileSync(path.resolve('public/data/segments.geojson'), 'utf8'));
// 出力は重複をまとめた規制の表 t と、区間ごとの参照 s。
//   t[i] = [code(115駐車禁止/65駐停車禁止/70駐車可※116も70に統合), sets, ex, 片側両側, 側指定, 規制条件, 規制内容, 備考]
const table = [], uniq = new Map(), out = {}, loose = {};
const med = ds => [...ds].sort((x, y) => x - y)[Math.floor(ds.length / 2)];
for (const ft of seg.features) {
  const pts = [];
  for (const l of ft.geometry.coordinates) { const q = l.map(P); for (let i = 0; i < q.length - 1; i++) for (let t = 0; t <= 1; t += 0.25) pts.push([q[i][0] + (q[i + 1][0] - q[i][0]) * t, q[i][1] + (q[i + 1][1] - q[i][1]) * t]); }
  const cand = new Set();
  for (const [x, y] of pts) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of grid.get(`${Math.floor(x / G) + dx},${Math.floor(y / G) + dy}`) ?? []) cand.add(i);
  const idx = new Set();
  const permitNear = [];
  let permitHit = false;
  const add = f => {
    const pick = s => Array.from({ length: 9 }, (_, j) => nz(f[s + j]));
    const sets = [], ex = [];
    for (let k = 0; k < 5; k++) { const a = pick(C.set1 + k * 9); if (a.some(v => v != null)) sets.push(a); const x = pick(C.ex1 + k * 9); if (x.some(v => v != null)) ex.push(x); }
    const o = [f[C.code] === '116' ? 70 : +f[C.code], sets, ex, nz(f[C.side]), nz(f[C.sideSpec]), nz(f[C.cond]), nz(f[C.content]), nz(f[C.note])];
    const k = JSON.stringify(o);
    if (!uniq.has(k)) { uniq.set(k, table.length); table.push(o); }
    return uniq.get(k);
  };
  for (const i of cand) {
    const f = rows[i];
    const ds = pts.map(q => dline(q, polylines[i]));
    const isPermit = f[C.code] === '70' || f[C.code] === '116';
    if (ds.filter(d => d < 15).length / ds.length >= 0.5) { idx.add(add(f)); if (isPermit) permitHit = true; }
    else if (isPermit && med(ds) <= 30 && ds.filter(d => d < 30).length / ds.length >= 0.5) permitNear.push({ f, m: med(ds) });
  }
  const id = ft.id ?? ft.properties.id;
  if (idx.size) out[id] = [...idx];
  // 駐車可が15mで見つからなければ、30m以内で最も近い駐車可を「位置のずれ大」として採用
  if (!permitHit && permitNear.length) {
    const best = Math.min(...permitNear.map(x => x.m));
    loose[id] = [...new Set(permitNear.filter(x => x.m <= best + 1).map(x => add(x.f)))];
  }
}
fs.writeFileSync(path.resolve(process.argv[3] ?? 'data/raw/jartic_matched.json'), JSON.stringify({ t: table, s: out, l: loose }));
console.log(`規制行 ${rows.length} 件中、区間 ${Object.keys(out).length} / ${seg.features.length} に駐車禁止・駐停車禁止・駐車可を照合しました`);
