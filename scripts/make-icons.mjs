#!/usr/bin/env node
// ホーム画面用アイコン（青地に白の「P」）を PNG で書き出す。依存なし（zlib のみ）。
//   node scripts/make-icons.mjs  → public/icons/icon-192.png, icon-512.png, apple-touch-icon.png
// マスク可能アイコンとして使えるよう、「P」は中心から半径40%の安全領域に収める。
import fs from 'node:fs';
import zlib from 'node:zlib';

const BG = [0x0b, 0x5c, 0xad];
const FG = [0xff, 0xff, 0xff];

/** 512x512 座標系で「P」の内側かどうか */
function inP(x, y) {
  if (x >= 150 && x <= 232 && y >= 90 && y <= 412) return true;            // 縦棒
  const cx = 268, cy = 205, ro = 115, ri = 58;                             // 丸い部分
  if (x <= cx) return (y >= cy - ro && y <= cy - ri && x >= 150) || (y >= cy + ri && y <= cy + ro && x >= 150);
  const d = Math.hypot(x - cx, y - cy);
  return d <= ro && d >= ri;
}

function render(size) {
  const SS = 4; // 4x4 のスーパーサンプリングで縁をなめらかに
  const rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let px = 0; px < size; px++) {
      let hit = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = ((px + (sx + 0.5) / SS) / size) * 512, y = ((py + (sy + 0.5) / SS) / size) * 512;
        if (inP(x, y)) hit++;
      }
      const a = hit / (SS * SS);
      for (let c = 0; c < 3; c++) row[1 + px * 3 + c] = Math.round(BG[c] * (1 - a) + FG[c] * a);
    }
    rows.push(row);
  }
  return png(size, size, Buffer.concat(rows));
}

function png(w, h, raw) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync('public/icons', { recursive: true });
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  fs.writeFileSync(`public/icons/${name}`, render(size));
  console.log(`public/icons/${name} (${size}x${size})`);
}
