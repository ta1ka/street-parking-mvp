#!/usr/bin/env node
// 警視庁「パーキング・メーター等工事休止関連情報」（data/raw/kyushi.json に書き写したもの）を、
// 住所 → 位置 → 近くの区間、の順に結び付けて public/data/suspensions.json を作る。
//   npm run data:suspensions
// - 住所の位置は国土地理院の地名検索で調べ、data/raw/kyushi_geocode.json に保存する（2回目からは保存分を使う）
// - 公式資料には区間No.が無いため、位置での照合は「参考」。番地（◯番）まで特定できた住所だけを使い、
//   最も近い区間（号まで分かれば60m、番までなら120m以内）と、それとほぼ同じ距離（+25m）の区間に付ける。
//   番の位置は街区の中心なので道路から離れることがある。丁目までしか分からない住所は使わない（unmatched に残す）
import fs from 'node:fs';
import path from 'node:path';
import { distanceToLines } from '../src/geo.ts';

const LIMIT_M = { go: 60, ban: 120 };
const TIE_M = 25;
const RAW = path.resolve('data/raw/kyushi.json');
const CACHE = path.resolve('data/raw/kyushi_geocode.json');
const OUT = path.resolve('public/data/suspensions.json');
const GSI = 'https://msearch.gsi.go.jp/address-search/AddressSearch?q=';

const raw = JSON.parse(fs.readFileSync(RAW, 'utf8'));
const seg = JSON.parse(fs.readFileSync(path.resolve('public/data/segments.geojson'), 'utf8'));
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

// 「阿佐谷北一丁目５番」と「阿佐谷北1丁目5番」を同じ形にそろえる
const KANJI = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function kanjiNum(s) {
  if (s.includes('十')) { const [a, b] = s.split('十'); return (a ? KANJI[a] : 1) * 10 + (b ? KANJI[b] : 0); }
  return Number([...s].map(c => KANJI[c]).join(''));
}
export function normAddr(s) {
  return s.normalize('NFKC').replace(/^東京都/, '').replace(/\s+/g, '').replace(/[ヶヵ]/g, 'ケ')
    .replace(/([〇一二三四五六七八九十]+)丁目/g, (_, k) => `${kanjiNum(k)}丁目`).replace(/番地/g, '番').replace(/先$/, '');
}
/** 地名検索の結果がどこまで一致したか: 'go'（号）| 'ban'（番）| 'chome' 以下 | null */
function level(query, title) {
  const q = normAddr(query), t = normAddr(title);
  if (q === t) return /号$/.test(q) ? 'go' : /番$/.test(q) ? 'ban' : 'chome';
  if (q.startsWith(t)) return /番$/.test(t) ? 'ban' : /丁目$|町$/.test(t) ? 'chome' : 'town';
  return null;
}

async function geocode(addr) {
  if (cache[addr]) return cache[addr];
  const res = await fetch(GSI + encodeURIComponent(`東京都${addr}`));
  if (!res.ok) throw new Error(`地名検索 HTTP ${res.status}`);
  const list = await res.json();
  let best = null;
  for (const f of list) {
    const title = f?.properties?.title ?? '';
    const lv = level(addr, title);
    if (!lv) continue;
    const rank = { go: 3, ban: 2, chome: 1, town: 0 }[lv];
    if (!best || rank > best.rank) best = { rank, title, level: lv, p: f.geometry.coordinates.map(Number) };
  }
  cache[addr] = best ? { title: best.title, level: best.level, p: best.p } : { title: null, level: null, p: null };
  await new Promise(r => setTimeout(r, 200)); // 連続で叩かない
  return cache[addr];
}

const works = raw.works.map(({ sites, ...w }) => w);
const segments = {};
const unmatched = [];
let matchedSites = 0, siteCount = 0;
for (const w of raw.works) {
  for (const [police, route, meters, addr] of w.sites) {
    siteCount++;
    const g = await geocode(addr);
    if (!g.p || (g.level !== 'ban' && g.level !== 'go')) { unmatched.push({ work: w.id, address: addr, reason: g.p ? `位置が${g.level}までしか分からない` : '住所が見つからない' }); continue; }
    const limit = LIMIT_M[g.level];
    const near = seg.features
      .map(f => ({ id: f.id, d: Math.round(distanceToLines(g.p, f.geometry.coordinates).distanceM) }))
      .filter(x => x.d <= limit).sort((a, b) => a.d - b.d);
    const hits = near.filter(x => x.d <= near[0]?.d + TIE_M);
    if (!hits.length) { unmatched.push({ work: w.id, address: addr, reason: `${limit}m以内に区間がない` }); continue; }
    matchedSites++;
    for (const h of hits) {
      (segments[h.id] ??= []).push({ w: w.id, a: addr, police, route, n: meters.length, d: h.d });
    }
  }
}
// 同じ区間・同じ工事・同じ住所の重複（基番違いで2行ある場合）をまとめる
for (const [id, list] of Object.entries(segments)) {
  const m = new Map();
  for (const x of list) { const k = `${x.w}|${x.a}`; const y = m.get(k); if (y) y.n += x.n; else m.set(k, { ...x }); }
  segments[id] = [...m.values()].sort((a, b) => a.d - b.d);
}

fs.writeFileSync(CACHE, JSON.stringify(cache, null, 1) + '\n');
const out = {
  source: {
    name: '警視庁「パーキング・メーター等工事休止関連情報」',
    page: raw.page,
    pageUpdated: raw.pageUpdated,
    transcribedOn: raw.transcribedOn,
    method: `公表資料の設置場所（住所）を国土地理院の地名検索で位置にし、最も近い区間（号まで分かる住所は${LIMIT_M.go}m、番までの住所は${LIMIT_M.ban}m以内）に付けた参考情報。番地まで特定できない住所は使っていない`,
    notCovered: '緊急工事、警視庁以外が発注した工事、イベント・災害・故障等による休止は含まれない',
  },
  works,
  counts: { sites: siteCount, matchedSites, segments: Object.keys(segments).length, unmatched: unmatched.length },
  segments,
  unmatched,
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`suspensions.json: 設置場所 ${siteCount}件中 ${matchedSites}件を ${out.counts.segments}区間に照合（未照合 ${unmatched.length}件）`);
for (const u of unmatched) console.log(`  未照合: [${u.work}] ${u.address} — ${u.reason}`);
