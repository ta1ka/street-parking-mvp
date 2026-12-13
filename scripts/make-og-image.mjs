// リンクを貼ったとき（LINE・X・Slack など）に出る画像 public/og.png（1200×630）を作る。
// 下の HTML をブラウザで描いて撮影するので、E2E と同じく Playwright と Chrome が要る:
//   npm i --no-save playwright
//   CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" node scripts/make-og-image.mjs
// 文字は、実行した端末に入っている日本語フォントで描かれる。できた画像はコミットする（ビルドのたびには作らない）。
// 画像の大きさを変えたら src/og-tags.ts の OG_IMAGE も合わせること。
import { chromium } from 'playwright';

const OUT = 'public/og.png';
const W = 1200;
const H = 630;

// 色はアプリと同じ（青 = ボタン、緑 = 停められる区間、赤 = 候補のピン）。ファイルを小さく保つため、ぼかし・グラデーションは使わない
const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; background: #0b5cad; color: #fff;
    font-family: "Yu Gothic UI", "Meiryo UI", Meiryo, "Hiragino Sans", "Noto Sans JP", sans-serif; font-weight: 700; }
  .brand { position: absolute; left: 72px; top: 64px; display: flex; align-items: center; gap: 22px; font-size: 36px; }
  .mark { width: 84px; height: 84px; border-radius: 20px; background: #fff; color: #0b5cad; text-align: center; font: 800 62px/84px Arial, Helvetica, sans-serif; }
  h1 { position: absolute; left: 72px; top: 196px; font-size: 58px; line-height: 1.32; white-space: nowrap; }
  .chips { position: absolute; left: 72px; top: 394px; display: flex; gap: 14px; }
  .chips span { background: #2b78c4; border-radius: 999px; padding: 10px 26px; font-size: 27px; }
  .note { position: absolute; left: 72px; bottom: 60px; font-size: 23px; font-weight: 400; color: #d5e6f7; white-space: nowrap; }
  .phone { position: absolute; right: 72px; top: 60px; width: 344px; height: 510px; border: 6px solid #fff; border-radius: 30px; overflow: hidden; background: #f3f1ec; }
  .phone svg { display: block; }
  .result { position: absolute; left: 0; right: 0; bottom: 0; height: 168px; padding: 16px 16px 0; background: #fff; color: #111; }
  .result .row { display: flex; align-items: center; gap: 10px; font-size: 25px; }
  .result .near { background: #0b5cad; color: #fff; border-radius: 999px; padding: 3px 12px; font-size: 16px; }
  .result .ok { margin-top: 14px; border: 2px solid #a7e3bf; background: #eafaf1; border-radius: 12px; padding: 12px 14px; font-size: 23px; line-height: 1.25; }
  .result .ok small { display: block; margin-top: 4px; font-size: 15px; font-weight: 400; color: #4b5563; }
</style></head><body>
  <div class="brand"><div class="mark">P</div>路上パーキング案内</div>
  <h1>東京の路上パーキングを<br>場所と時間帯から探す</h1>
  <div class="chips"><span>料金</span><span>最大時間</span><span>使える時間帯</span></div>
  <div class="note">警視庁の公開データをもとに表示します（空き状況は分かりません）</div>
  <div class="phone">
    <svg width="332" height="330" viewBox="0 0 332 330" xmlns="http://www.w3.org/2000/svg" stroke-linecap="round" fill="none">
      <rect width="332" height="330" fill="#f3f1ec"/>
      <g stroke="#fff" stroke-width="15">
        <path d="M-10 70 L340 30"/><path d="M-10 250 L340 205"/><path d="M60 -10 L95 340"/><path d="M285 -10 L310 340"/>
      </g>
      <path d="M-10 160 L340 118" stroke="#f6dc9b" stroke-width="24"/>
      <path d="M182 -10 L210 340" stroke="#f6dc9b" stroke-width="24"/>
      <path d="M92 150 L176 140" stroke="#9bbce0" stroke-width="20"/>
      <g stroke="#0a8f3c" stroke-width="9">
        <path d="M92 150 L176 140"/><path d="M226 134 L300 125"/><path d="M190 60 L199 150"/><path d="M203 190 L208 270"/><path d="M20 246 L84 238"/>
      </g>
      <path d="M100 55 L168 47" stroke="#9ca3af" stroke-width="9"/>
      <g font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="19" text-anchor="middle" fill="#fff" stroke="none">
        <circle cx="134" cy="145" r="18" fill="#d93025" stroke="#fff" stroke-width="3"/><text x="134" y="152">1</text>
        <circle cx="263" cy="129" r="18" fill="#d93025" stroke="#fff" stroke-width="3"/><text x="263" y="136">2</text>
        <circle cx="205" cy="230" r="18" fill="#d93025" stroke="#fff" stroke-width="3"/><text x="205" y="237">3</text>
      </g>
      <g stroke="#0b5cad" stroke-width="3"><path d="M150 196 L170 196"/><path d="M160 186 L160 206"/></g>
    </svg>
    <div class="result">
      <div class="row"><span class="near">最寄り</span>直線約170m</div>
      <div class="ok">停められます（案内上）<small>最大60分・空き状況は不明です</small></div>
    </div>
  </div>
</body></html>`;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: OUT, type: 'png' });
await browser.close();
console.log(`${OUT} を作りました（${W}×${H}）`);
