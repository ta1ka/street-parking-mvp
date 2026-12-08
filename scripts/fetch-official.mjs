#!/usr/bin/env node
// 公式データを data/raw/ にダウンロードする。
//   npm run data:fetch
// 取得できない環境では、README「手動で取り込む」の手順でファイルを data/raw/ に置き、
// npm run data:build だけを実行する。
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './lib.mjs';

const RAW = path.resolve('data/raw');
const SOURCES = [
  { file: 'parkingmeter.geojson', url: 'https://parking-meter.jp/parkingmeter.geojson' },
  { file: 'parkingmeter_attr.csv', url: 'https://parking-meter.jp/parkingmeter_attr.csv' },
  { file: 'syukujitsu.csv', url: 'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv' },
];

fs.mkdirSync(RAW, { recursive: true });
const log = { fetchedAt: new Date().toISOString(), files: [] };
let failed = 0;
for (const s of SOURCES) {
  const dest = path.join(RAW, s.file);
  try {
    const res = await fetch(s.url, { headers: { 'User-Agent': 'street-parking-mvp data fetch' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) throw new Error(`サイズが小さすぎます (${buf.length} bytes)`);
    // 一時ファイルに書いてから置き換え（途中失敗で既存ファイルを壊さない）
    fs.writeFileSync(dest + '.tmp', buf);
    fs.renameSync(dest + '.tmp', dest);
    log.files.push({ file: s.file, url: s.url, bytes: buf.length, sha256: sha256(dest), lastModified: res.headers.get('last-modified') });
    console.log(`OK  ${s.file} (${buf.length} bytes)`);
  } catch (e) {
    failed++;
    console.error(`NG  ${s.file}: ${e.message}\n    手動で ${s.url} をダウンロードし ${dest} に置いてください。`);
  }
}
fs.writeFileSync(path.join(RAW, 'fetch-log.json'), JSON.stringify(log, null, 2));
if (failed) {
  console.error(`\n${failed} 件取得できませんでした。既存の data/raw/ のファイルはそのまま残しています。`);
  process.exit(1);
}
