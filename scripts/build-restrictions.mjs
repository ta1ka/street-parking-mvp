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

const bySegment = {};
let unknownCount = 0;
for (const [id, rules] of Object.entries(raw)) {
  bySegment[id] = rules.map(r => {
    const unknown = [];
    const windows = r.sets.map(s => {
      const from = hm(s[2]), to = hm(s[3]);
      const dow = s[4] == null ? null : Number(s[4]);
      if (s[0] != null || s[1] != null) unknown.push('期間指定あり');
      if (Number.isNaN(from) || Number.isNaN(to) || (from == null) !== (to == null)) unknown.push('規制時間を解釈できない');
      if (dow != null && !DOW.has(dow)) unknown.push('規制曜日がその他');
      return { from: Number.isNaN(from) ? null : from, to: Number.isNaN(to) ? null : to, dow };
    });
    // 車両指定つきの除外（例: 一部車両を除く）は、普通車に当てはまるか判別できない。
    //   曜日・時間の指定がなければ無視して「規制あり」の側に倒し、指定があればその時間帯だけ「要確認」にする。
    const vehicleExcluded = r.ex.some(x => x.slice(5).some(v => v != null));
    const excl = r.ex.filter(x => x.slice(2, 5).some(v => v != null)).map(x => {
      const dow = x[4] == null ? null : Number(x[4]);
      if (x[0] != null || x[1] != null) unknown.push('除外期間指定あり');
      if (dow != null && !DOW.has(dow)) unknown.push('除外曜日がその他');
      const from = hm(x[2]), to = hm(x[3]);
      return { from: Number.isNaN(from) ? null : from, to: Number.isNaN(to) ? null : to, dow, vehicle: x.slice(5).some(v => v != null) };
    });
    if (r.cond || r.content) unknown.push('文字による条件あり');
    if (unknown.length) unknownCount++;
    return {
      kind: r.code === 65 ? '駐停車禁止' : '駐車禁止',
      key: r.key,
      side: r.side === '2' ? 'one' : r.side === '3' ? 'both' : null,
      windows: windows.length ? windows : [{ from: null, to: null, dow: null }],
      excl,
      vehicleExcluded,
      unknown: unknown.length ? [...new Set(unknown)].join('、') : null,
      text: [r.cond, r.content, r.note].filter(Boolean).join(' ') || null,
    };
  });
}

const out = {
  source: {
    name: '交通規制情報（拡張版標準フォーマット）東京都',
    publisher: '公益財団法人日本道路交通情報センター（JARTIC）',
    page: 'https://www.jartic.or.jp/service/opendata/',
    terms: 'https://www.jartic.or.jp/d/opendata/riyou_kiyaku.pdf',
    dataMonth: arg['data-month'] ?? prev.source?.dataMonth ?? null,
    usedOn: arg.used ?? prev.source?.usedOn ?? null,
  },
  method: '区間の線の半分以上が規制の線から15m以内にあるものを「重なる規制」として照合（道路の反対側の規制を含む可能性あり）',
  counts: { segmentsWithRules: Object.keys(bySegment).length, rulesNeedingCheck: unknownCount },
  bySegment,
};
fs.writeFileSync(outPath, JSON.stringify(out));
console.log(`restrictions.json: 区間 ${out.counts.segmentsWithRules}、要確認の規制 ${unknownCount}`);
