#!/usr/bin/env node
// data/raw/ の公式ファイルを結合・検証し、アプリ用の public/data/*.json を生成する。
//   npm run data:build [-- --source-updated=2026-04-01]
// --source-updated: ダウンロードページに表示されている「最終更新日」（ファイル自体には含まれない）
import fs from 'node:fs';
import path from 'node:path';
import { readText, parseCsv, sha256 } from './lib.mjs';

const RAW = path.resolve('data/raw');
const OUT = path.resolve('public/data');
const arg = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const prevMeta = fs.existsSync(path.join(OUT, 'meta.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'meta.json'), 'utf8')) : {};

const geoPath = path.join(RAW, 'parkingmeter.geojson');
const csvPath = path.join(RAW, 'parkingmeter_attr.csv');
const holPath = path.join(RAW, 'syukujitsu.csv');
for (const p of [geoPath, csvPath]) {
  if (!fs.existsSync(p)) { console.error(`見つかりません: ${p}\nREADME の「公式データの更新」を参照してください。`); process.exit(1); }
}

const warnings = [];
const geo = JSON.parse(readText(geoPath));

// ---- 属性CSV ----
const rows = parseCsv(readText(csvPath));
const header = rows[0].map(h => h.trim());
const EXPECTED = ['識別id', '利用時間', '制限時間', '手数料', '制限事項1', '制限事項2', '種別', '普通車', '貨物用有り', '二輪車', '標章車専用有り'];
const missingCols = EXPECTED.filter(c => !header.includes(c));
if (missingCols.length) { console.error(`CSVに想定列がありません: ${missingCols.join(', ')}\n実ファイルの列: ${header.join(', ')}`); process.exit(1); }
const attr = new Map();
for (const r of rows.slice(1)) {
  const o = Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()]));
  const id = Number(o['識別id']);
  if (!Number.isInteger(id)) { warnings.push(`識別idが数値でない行: ${r.join(',')}`); continue; }
  if (attr.has(id)) warnings.push(`CSVで識別id重複: ${id}`);
  attr.set(id, o);
}

// ---- 正規化（推測で埋めない） ----
const intOrNull = v => (v === '' || v == null || !/^\d+$/.test(String(v).trim())) ? null : Number(v);
const strOrNull = v => (v == null || String(v).trim() === '') ? null : String(v).trim();
const boolOrNull = v => (v === '1' || v === 1 || v === true) ? true : (v === '0' || v === 0 || v === false) ? false : null;
function parseHours(s) {
  const m = /^(\d{1,2}):(\d{2})\s*[-－〜~]\s*(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
  if (a >= b || b > 24 * 60) return null; // 日跨ぎは現データに無いため「要確認」扱い
  return [a, b];
}
const KNOWN_R1 = { '日曜・休日を除く': 'SUN_HOL', '土・日曜、休日を除く': 'SAT_SUN_HOL' };
const KNOWN_R2 = { '１月１日〜３日を除く': 'JAN1_3', '1月1日〜3日を除く': 'JAN1_3' };

const seen = new Set();
const features = [];
let diffCount = 0;
for (const f of geo.features) {
  const gp = f.properties ?? {};
  const id = Number(gp['識別id']);
  if (seen.has(id)) warnings.push(`GeoJSONで識別id重複: ${id}`);
  seen.add(id);
  const a = attr.get(id);
  if (!a) { warnings.push(`CSVに無い識別id（GeoJSONのみ）: ${id} → 属性はGeoJSONの値を使用`); }
  const src = a ?? Object.fromEntries(EXPECTED.map(k => [k, gp[k] == null ? '' : typeof gp[k] === 'boolean' ? (gp[k] ? '1' : '0') : String(gp[k])]));
  // GeoJSON内の属性とCSVの差分を記録（属性はCSVを正とする）
  if (a) for (const k of EXPECTED) {
    const gv = gp[k] == null ? '' : typeof gp[k] === 'boolean' ? (gp[k] ? '1' : '0') : String(gp[k]);
    if (gv !== src[k]) { diffCount++; if (diffCount <= 10) warnings.push(`属性差分 id=${id} ${k}: GeoJSON="${gv}" CSV="${src[k]}"`); }
  }
  const r1 = strOrNull(src['制限事項1']);
  const r2 = strOrNull(src['制限事項2']);
  const geom = f.geometry;
  if (!geom || !['LineString', 'MultiLineString'].includes(geom.type)) { warnings.push(`線以外の形状 id=${id}: ${geom?.type}`); continue; }
  const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.coordinates;
  features.push({
    type: 'Feature',
    id,
    properties: {
      id,
      hoursText: strOrNull(src['利用時間']),
      hours: parseHours(src['利用時間']),              // [開始分, 終了分] または null(要確認)
      limitMin: intOrNull(src['制限時間']),
      feeYen: intOrNull(src['手数料']),
      r1Text: r1, r1: r1 == null ? 'NONE' : (KNOWN_R1[r1] ?? 'UNKNOWN'),
      r2Text: r2, r2: r2 == null ? 'NONE' : (KNOWN_R2[r2] ?? 'UNKNOWN'),
      kind: strOrNull(src['種別']),
      car: boolOrNull(src['普通車']),
      cargo: boolOrNull(src['貨物用有り']),
      moto: boolOrNull(src['二輪車']),
      permitOnly: boolOrNull(src['標章車専用有り']),
    },
    geometry: { type: 'MultiLineString', coordinates: lines.map(l => l.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6])) },
  });
}
for (const id of attr.keys()) if (!seen.has(id)) warnings.push(`GeoJSONに無い識別id（CSVのみ・形状なしのため除外）: ${id}`);
if (diffCount > 10) warnings.push(`属性差分 ほか ${diffCount - 10} 件`);
const unknownRules = features.filter(f => f.properties.r1 === 'UNKNOWN' || f.properties.r2 === 'UNKNOWN' || !f.properties.hours).length;
if (unknownRules) warnings.push(`利用条件を機械判定できない区間: ${unknownRules} 件（画面では「要確認」）`);

// ---- 祝日 ----
let holidays = { dates: [], coverage: null, source: null };
if (fs.existsSync(holPath)) {
  const hrows = parseCsv(readText(holPath)).slice(1);
  const dates = hrows.map(r => {
    const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(r[0].trim());
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
  }).filter(Boolean).sort();
  const years = dates.map(d => +d.slice(0, 4));
  holidays = {
    dates,
    // 掲載されている最初の年の1/1〜最後の年の12/31を判定可能範囲とする。範囲外は「要確認」
    coverage: dates.length ? { from: `${Math.min(...years)}-01-01`, to: `${Math.max(...years)}-12-31` } : null,
    source: { name: '内閣府「国民の祝日について」syukujitsu.csv', url: 'https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html', sha256: sha256(holPath) },
  };
} else warnings.push('祝日CSVがありません。休日を含む条件はすべて「要確認」になります。');

const fetchLog = fs.existsSync(path.join(RAW, 'fetch-log.json')) ? JSON.parse(fs.readFileSync(path.join(RAW, 'fetch-log.json'), 'utf8')) : null;
const meta = {
  dataset: 'official',
  builtAt: new Date().toISOString(),
  source: {
    name: '警視庁 時間制限駐車区間案内地図 オープンデータ',
    publisher: '警視庁',
    downloadPage: 'https://parking-meter.jp/download',
    guidePage: 'https://www.keishicho.metro.tokyo.lg.jp/kotsu/hairyo/tadashi_pking/index.html',
    usagePage: 'https://www.keishicho.metro.tokyo.lg.jp/kotsu/hairyo/tadashi_pking/shiyohoho.html',
    suspensionPage: 'https://www.keishicho.metro.tokyo.lg.jp/kotsu/hairyo/tadashi_pking/kyushi.html',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/deed.ja',
    sourceUpdated: arg['source-updated'] ?? prevMeta?.source?.sourceUpdated ?? null,
    geojsonName: geo.name ?? null,
    files: [
      { file: 'parkingmeter.geojson', sha256: sha256(geoPath) },
      { file: 'parkingmeter_attr.csv', sha256: sha256(csvPath) },
    ],
    fetchedAt: fetchLog?.fetchedAt ?? prevMeta?.source?.fetchedAt ?? null,
  },
  processing: [
    '属性CSVとGeoJSONを「識別id」で結合（属性はCSVを正、形状はGeoJSON）',
    '座標を小数点以下6桁に丸め（約0.1m）',
    '利用時間・制限時間・手数料・制限事項を正規化。値が欠損・解釈不能なものは推測で埋めず null／要確認',
    '工事休止情報（PDF）は未反映',
  ],
  counts: { segments: features.length, csvRows: attr.size, unknownRules },
  holidays: { coverage: holidays.coverage, source: holidays.source },
  warnings,
  notes: arg.note ? [arg.note] : (prevMeta.notes ?? []),
};

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'segments.geojson'), JSON.stringify({ type: 'FeatureCollection', features }));
fs.writeFileSync(path.join(OUT, 'holidays.json'), JSON.stringify(holidays));
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2));
console.log(`区間 ${features.length} 件 / CSV ${attr.size} 行 / 要確認 ${unknownRules} 件`);
if (warnings.length) console.log('警告:\n  ' + warnings.join('\n  '));
console.log(`出力: ${OUT}`);
