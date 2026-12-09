#!/usr/bin/env node
// data/raw/jartic_matched.json（scripts/match-jartic.mjs の出力）を、アプリ用の public/data/restrictions.json に変換する。
//   npm run data:restrictions -- --data-month=2026-10 --used=2026-12-09
// 推測で埋めない: 解釈できない曜日コード・期間指定・文字条件は unknown に理由を残す。
import fs from 'node:fs';
import path from 'node:path';

const arg = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const raw = JSON.parse(fs.readFileSync(path.resolve('data/raw/jartic_matched.json'), 'utf8'));
const outPath = path.resolve('public/data/restrictions.json');
const prev = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : {};

const hm = v => { if (v == null) return null; const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 2400) return NaN; return Math.floor(n / 100) * 60 + (n % 100); };
const DOW = new Set([1, 2, 3, 4, 5, 6]);
const KIND = { 115: '駐車禁止', 65: '駐停車禁止', 70: '駐車可' };
// 対象車両 A=1 は「車両」（自動車・原付・軽車両等すべて）。それ以外は一部の車両だけが対象
const allVehicles = s => s[5] === '1' && s[6] == null && s[7] == null && s[8] == null;

let unknownCount = 0;
const rules = raw.t.map(([code, sets, ex, side, sideSpec, cond, content, note]) => {
  const unknown = [];
  let vehicleLimited = false;
  const windows = [];
  for (const s of sets) {
    // 時間も車両もなく曜日「その他」だけの行は、意味を判定できないので使わない
    if (s[2] == null && s[3] == null && s.slice(5).every(v => v == null)) continue;
    if (!allVehicles(s)) { vehicleLimited = true; if (code === 70) continue; }
    const from = hm(s[2]), to = hm(s[3]);
    const dow = s[4] == null ? null : Number(s[4]);
    if (s[0] != null || s[1] != null) unknown.push('期間指定あり');
    if (Number.isNaN(from) || Number.isNaN(to) || (from == null) !== (to == null)) unknown.push('規制時間を解釈できない');
    if (dow != null && !DOW.has(dow)) unknown.push('曜日がその他');
    windows.push({ from: Number.isNaN(from) ? null : from, to: Number.isNaN(to) ? null : to, dow });
  }
  // 車両指定つきの除外は、普通車に当てはまるか判別できない。
  //   曜日・時間の指定がなければ無視して「規制あり」の側に倒し、指定があればその時間帯だけ「要確認」にする。
  const vehicleExcluded = ex.some(x => x.slice(5).some(v => v != null));
  const excl = ex.filter(x => x.slice(2, 5).some(v => v != null)).map(x => {
    const xd = x[4] == null ? null : Number(x[4]);
    if (x[0] != null || x[1] != null) unknown.push('除外期間指定あり');
    if (xd != null && !DOW.has(xd)) unknown.push('除外曜日がその他');
    const from = hm(x[2]), to = hm(x[3]);
    return { from: Number.isNaN(from) ? null : from, to: Number.isNaN(to) ? null : to, dow: xd, vehicle: x.slice(5).some(v => v != null) };
  });
  if (cond || content) unknown.push('文字による条件あり');
  if (unknown.length) unknownCount++;
  return {
    kind: KIND[code],
    side: side === '2' ? 'one' : side === '3' ? 'both' : null,
    sideSpec: sideSpec === '47' ? '一方通行道路の左側' : sideSpec === '48' ? '一方通行道路の右側' : null,
    windows: windows.length ? windows : code === 70 ? [] : [{ from: null, to: null, dow: null }],
    excl,
    vehicleExcluded,
    vehicleLimited,
    unknown: unknown.length ? [...new Set(unknown)].join('、') : null,
    text: [cond, content, note].filter(Boolean).join(' ') || null,
  };
});

const bySegment = {};
for (const id of new Set([...Object.keys(raw.s), ...Object.keys(raw.l ?? {})])) {
  const list = [
    ...(raw.s[id] ?? []).map(i => rules[i]),
    // 15mでは見つからず、30m以内で最も近い駐車可を採用したもの（位置のずれが大きい照合）
    ...(raw.l?.[id] ?? []).map(i => ({ ...rules[i], loose: true })),
  ].filter(r => !(r.kind === '駐車可' && !r.windows.length));
  if (list.length) bySegment[id] = list;
}
const count = permit => Object.values(bySegment).filter(l => l.some(r => (r.kind === '駐車可') === permit)).length;

const out = {
  source: {
    name: '交通規制情報（拡張版標準フォーマット）東京都',
    publisher: '公益財団法人日本道路交通情報センター（JARTIC）',
    page: 'https://www.jartic.or.jp/service/opendata/',
    terms: 'https://www.jartic.or.jp/d/opendata/riyou_kiyaku.pdf',
    dataMonth: arg['data-month'] ?? prev.source?.dataMonth ?? null,
    usedOn: arg.used ?? prev.source?.usedOn ?? null,
  },
  method: '区間の線の半分以上が規制（駐車禁止・駐停車禁止・駐車可）の線から15m以内にあるものを照合。駐車可が見つからない区間は、30m以内で最も近い駐車可を「位置のずれ大」として採用（道路の反対側の規制を含む可能性あり）',
  counts: { segmentsWithRules: Object.keys(bySegment).length, segmentsWithPermit: count(true), segmentsWithProhibition: count(false), rulesNeedingCheck: unknownCount },
  bySegment,
};
fs.writeFileSync(outPath, JSON.stringify(out));
console.log(`restrictions.json: 区間 ${out.counts.segmentsWithRules}（駐車可 ${out.counts.segmentsWithPermit}・禁止 ${out.counts.segmentsWithProhibition}）、要確認の規制 ${unknownCount}`);
