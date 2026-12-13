#!/usr/bin/env node
// data/raw/kyushi.json に書き写した基番が、公表PDFの数字と一致するかを確かめる。
//   pdftotext -table -nopgbrk parking_meter_2.pdf pm-2.txt   （工事ごとに <id>.txt を作る。pdftotext は xpdf / poppler）
//   node scripts/verify-kyushi.mjs <txt を置いたフォルダ>
// PDFの日本語は取り出せないが、数字（一連番号・路線・基番）は取り出せるので、一連番号の行の基番を順に比べる。
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) { console.error('使い方: node scripts/verify-kyushi.mjs <pdftotext -table の出力フォルダ>'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(path.resolve('data/raw/kyushi.json'), 'utf8'));
let ng = 0;
for (const w of raw.works) {
  const file = path.join(dir, `${w.id}.txt`);
  if (!fs.existsSync(file)) { console.log(`${w.id}: ${file} がないため飛ばします`); continue; }
  const mine = w.sites.flatMap(s => s[2]);
  const pdf = [];
  let next = 1;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const nums = (line.match(/\d+/g) ?? []).map(Number);
    if (nums[0] !== next) continue;
    // チケット設備の表は「番号・警察署・基番・住所」の順で、住所の数字が後ろに続くため2番目を使う
    pdf.push(w.sites[0][1] === null ? nums[1] : nums[nums.length - 1]);
    next++;
  }
  const diff = [];
  for (let i = 0; i < Math.max(mine.length, pdf.length); i++) if (mine[i] !== pdf[i]) diff.push(`一連番号${i + 1}: 書き写し ${mine[i]} / PDF ${pdf[i]}`);
  console.log(`${w.id}: PDF ${pdf.length}基 / 書き写し ${mine.length}基 → ${diff.length ? '不一致' : '一致'}`);
  for (const d of diff) console.log('  ' + d);
  ng += diff.length;
}
process.exit(ng ? 1 : 0);
