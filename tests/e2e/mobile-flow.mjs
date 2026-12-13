import { chromium } from 'playwright';
import fs from 'node:fs';
const SHOTS = process.env.SHOTS_DIR ?? 'tests/e2e/screenshots';
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.BASE_URL ?? 'http://localhost:4173/';
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
const check = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`); };
async function ctx(opts = {}) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ja-JP', ...opts });
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/cyberjapandata|Failed to load resource|ERR_/.test(m.text())) errors.push(m.text()); });
  return { c, p, errors };
}
// 19) データの読み込みが終わる前に検索しても、読み込みが終わったら候補を出す（遅い回線を想定して、区間データを止めておく）
{
  const { c, p, errors } = await ctx({ geolocation: { latitude: 35.6717, longitude: 139.7671, accuracy: 25 }, permissions: ['geolocation'] });
  let release;
  const held = new Promise(res => { release = res; });
  await c.route('**/data/segments.geojson', async r => { await held; await r.continue().catch(() => {}); });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.click('#btn-locate');
  await p.waitForFunction(() => document.getElementById('statusline').textContent.includes('現在地'));
  check('読み込み前の検索: まだ候補は出ていない', !(await p.$('.card')) && !(await p.$('.empty')));
  release();
  await p.waitForSelector('.card.selected', { timeout: 10000 }).catch(() => {});
  check('読み込み前に検索しても、読み込みが終わったら候補を出す', !!(await p.$('.card.selected')) && !(await p.$('.empty')), ((await p.textContent('#content')) ?? '').trim().slice(0, 40));
  check('JSエラーなし(読み込み前の検索)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 1) 現在地 → 最寄り → 満車だった → 次 → 取り消し
{
  const { c, p, errors } = await ctx({ geolocation: { latitude: 35.6717, longitude: 139.7671, accuracy: 25 }, permissions: ['geolocation'] });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.waitForSelector('body.presearch');
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/01-start.png` });
  await p.click('#btn-locate');
  await p.waitForSelector('.card.selected');
  await p.waitForTimeout(800);
  const firstId = await p.getAttribute('.card.selected', 'data-id');
  const firstDist = await p.textContent('.card.selected .dist');
  check('現在地取得後に最寄りカード', !!firstId, `No.${firstId} ${firstDist}`);
  check('距離は直線約表記', /直線約/.test(firstDist));
  check('満空不明の表示', (await p.textContent('.card.selected')).includes('満空不明'));
  check('料金スケジュール表示', (await p.textContent('.card.selected .sched')).includes('料金と時間帯'));
  const compact = await p.$$('.card.compact');
  check('次点カードも表示', compact.length >= 2, `次点${compact.length}件`);
  check('時間帯の判定「停められます」と料金', (await p.textContent('.card.selected .plan')).includes('停められます') && (await p.textContent('.card.selected .planfee')).includes('円'));
  check('地図に順位ピン', (await p.$$('.pin')).length >= 3, `${(await p.$$('.pin')).length}個`);
  await p.locator('.pin').nth(1).click().catch(() => {});
  await p.waitForTimeout(300);
  check('ピンで選択・料金表示', (await p.textContent('.pin.sel')).includes('円'));
  // ドラム式ピッカー: 日付・時・分・停める時間（各列 40px 刻み）
  const drum = async (id, idx) => { await p.evaluate(([i, k]) => { document.getElementById(i).scrollTop = k * 40; }, [id, idx]); await p.waitForTimeout(250); };
  const DUR = [10, 20, 30, 40, 60, 90, 120, 180, 240];
  check('時間帯バー（開始・時間・終了）', (await p.textContent('#plan-start-text')) === '10:00' && (await p.textContent('#plan-dur-text')) === '1時間' && (await p.textContent('#plan-end')) === '11:00');
  await p.click('#plan-open'); await p.waitForTimeout(300);
  check('タップでピッカーが開く', await p.evaluate(() => document.getElementById('picker').open));
  await p.screenshot({ path: `${SHOTS}/03-picker.png` });
  await drum('dr-dur', DUR.indexOf(90));
  await p.click('#pk-ok'); await p.waitForTimeout(300);
  check('90分にすると最大時間超過の表示', (await p.textContent('#content')).includes('分は不可'));
  await p.click('#plan-open'); await p.waitForTimeout(300);
  await drum('dr-dur', DUR.indexOf(60)); await drum('dr-m', 1);
  check('ピッカーのプレビュー', (await p.textContent('#pk-preview')).includes('10:10 → 11:10'), await p.textContent('#pk-preview'));
  await p.click('#pk-ok'); await p.waitForTimeout(300);
  check('10:10開始に変更', (await p.textContent('#plan-start-text')) === '10:10' && (await p.textContent('#plan-end')) === '11:10');
  await p.click('#plan-open'); await p.waitForTimeout(300);
  await drum('dr-day', 1); await p.click('#pk-ok'); await p.waitForTimeout(300);
  check('明日に切替', (await p.textContent('#plan-date')).includes('明日 12/9'), await p.textContent('#plan-date'));
  await p.click('#plan-open'); await p.waitForTimeout(300);
  await p.click('#pk-now'); await p.waitForTimeout(300);
  check('今すぐで戻る', (await p.textContent('#plan-start-text')) === '10:00' && (await p.textContent('#plan-date')).includes('今すぐ'));
  check('検索ボタン', !!(await p.$('#plan-search')));
  await p.locator('.card.compact').first().click(); await p.waitForTimeout(200);
  await p.locator(`.card.compact[data-select="${firstId}"]`).click().catch(() => {}); await p.waitForTimeout(300);
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/02-nearest.png` });
  await p.click(`[data-full="${firstId}"]`);
  await p.waitForSelector('.banner');
  await p.waitForTimeout(800);
  const nextId = await p.getAttribute('.card.selected', 'data-id');
  check('満車だった → 次の区間を選択', nextId && nextId !== firstId, `No.${firstId} → No.${nextId}`);
  check('満車後に外部リンクが同じ画面', (await p.$$('.ext.highlight a')).length === 3);
  const ppp = await p.getAttribute('.ext.highlight a', 'href');
  check('PPPark!リンクに検索地点', ppp === 'https://pppark.com/search/?@35.671700,139.767100', ppp);
  check('取り消しボタン表示', await p.isVisible('.banner [data-undo]'));
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/03-after-full.png` });
  await p.click('.banner [data-undo]');
  await p.waitForTimeout(500);
  check('取り消しで元の区間に戻る', (await p.getAttribute('.card.selected', 'data-id')) === firstId);
  check('バナーが消える', !(await p.$('.banner')));
  await p.click(`[data-full="${firstId}"]`); await p.waitForTimeout(200);
  const n2 = await p.getAttribute('.card.selected', 'data-id');
  await p.click(`[data-full="${n2}"]`); await p.waitForTimeout(200);
  check('2件外すと「全て戻す」', (await p.textContent('.banner')).includes('外した2件'));
  await p.click('.banner [data-restore]'); await p.waitForTimeout(300);
  check('全て戻すと最寄りに戻る', (await p.getAttribute('.card.selected', 'data-id')) === firstId);
  const tapId = await p.getAttribute('.card.compact', 'data-select');
  await p.click('.card.compact'); await p.waitForTimeout(300);
  check('次点カードをタップで選択', (await p.getAttribute('.card.selected', 'data-id')) === tapId);
  await p.click('#btn-info'); await p.waitForTimeout(200);
  const info = await p.textContent('#info-body');
  check('出典・ライセンス・更新日の表示', info.includes('CC BY 4.0') && info.includes('2026-04-01') && info.includes('加工内容'));
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/04-info.png` });
  check('地図キャンバス生成', !!(await p.$('.maplibregl-canvas')));
  check('JSエラーなし', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 12) プライバシーと外部送信のページ・計測（トークン未設定のビルドでは計測しない）
{
  const { c, p, errors } = await ctx();
  const beacon = [];
  p.on('request', r => { if (r.url().includes('cloudflareinsights')) beacon.push(r.url()); });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.waitForSelector('body.presearch');
  check('最初の画面からプライバシーページへのリンク', (await p.getAttribute('#statusline a[href="privacy.html"]', 'href')) === 'privacy.html');
  await p.click('#btn-info');
  check('ⓘ（データと注意事項）からもプライバシーページへのリンク', !!(await p.$('#info[open] a[href="privacy.html"]')));
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  check('トークン未設定なら計測しない', beacon.length === 0 && !(await p.$('script[src*="cloudflareinsights"]')), beacon.join(','));
  await p.goto(BASE + 'privacy.html');
  const t = await p.textContent('main');
  check('外部送信先の一覧', ['GitHub Pages', 'OpenFreeMap', '国土地理院', 'Cloudflare', 'Google マップ', 'Apple マップ', 'PPPark!'].every(k => t.includes(k)));
  check('Cookie を使わない旨', t.includes('Cookie を使いません'));
  await p.click('#optout');
  check('この端末では計測しない', (await p.textContent('#optout-state')).includes('計測しません') && (await p.evaluate(() => localStorage.getItem('sp-analytics-optout'))) === '1');
  await p.click('#optin');
  check('計測を許可に戻せる', (await p.textContent('#optout-state')).includes('許可') && (await p.evaluate(() => localStorage.getItem('sp-analytics-optout'))) === null);
  await p.screenshot({ path: `${SHOTS}/15-privacy.png`, fullPage: true });
  check('JSエラーなし(プライバシー)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 2) 位置情報拒否 → タップで指定
{
  const { c, p, errors } = await ctx({ permissions: [] });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.waitForSelector('body.presearch');
  await p.click('#btn-locate');
  await p.waitForSelector('#notice:not([hidden])');
  const t = await p.textContent('#notice');
  check('拒否時のメッセージ', /許可されていません|取得できません/.test(t), t.slice(0, 40));
  check('拒否後は指定モード', (await p.getAttribute('#btn-pick', 'aria-pressed')) === 'true');
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/05-denied.png` });
  const box = await (await p.$('#map')).boundingBox();
  await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await p.waitForSelector('.card.selected, .empty');
  check('タップ地点で検索', (await p.textContent('#statusline')).includes('指定した地点'));
  check('JSエラーなし(拒否)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 13) 工事休止（警視庁の公表資料を住所で照合した参考表示）: 台東区上野1丁目10番の付近
{
  const { c, p, errors } = await ctx({ geolocation: { latitude: 35.7061, longitude: 139.771729, accuracy: 10 }, permissions: ['geolocation'] });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.waitForSelector('body.presearch');
  await p.click('#btn-locate');
  await p.waitForSelector('.card.selected');
  await p.waitForTimeout(500);
  const t = await p.textContent('#content');
  check('工事休止の可能性を表示', t.includes('工事で休止している可能性') || t.includes('工事休止?'), t.slice(0, 60));
  if (!(await p.$('.card.selected .susp'))) await p.locator('.card.compact:has(.susp-b)').first().click();
  await p.waitForSelector('.card.selected .susp', { timeout: 3000 }).catch(() => {});
  const note = (await p.textContent('.card.selected .susp').catch(() => '')) ?? '';
  check('住所・期間・資料へのリンク', note.includes('台東区上野1丁目') && note.includes('12月中旬') && !!(await p.$('.card.selected .susp a[href$=".pdf"]')), note.slice(0, 80));
  check('工事休止でも判定は変えない（参考扱い）', note.includes('参考') && note.includes('確定できません'));
  await p.screenshot({ path: `${SHOTS}/16-suspension.png` });
  await p.goto(BASE + '?at=2026-10-01T10:00');
  await p.waitForSelector('body.presearch');
  await p.click('#btn-locate');
  await p.waitForSelector('.card.selected');
  await p.waitForTimeout(300);
  check('期間外は工事休止を出さない', !(await p.$('.susp')) && !(await p.$('.susp-b')));
  check('JSエラーなし(工事休止)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 3) 時間外（深夜）
{
  const { c, p, errors } = await ctx({ geolocation: { latitude: 35.6717, longitude: 139.7671 }, permissions: ['geolocation'] });
  await p.goto(BASE + '?at=2026-12-08T23:30');
  await p.click('#btn-locate');
  await p.waitForSelector('.empty, .card.selected');
  // 深夜は「駐車可（公開データ）」の区間だけが候補に残る。無ければ候補なし表示
  const t = await p.textContent('#content');
  check('深夜は駐車可の区間だけ or 候補なし', (await p.$('.empty')) ? t.includes('区間がありません') : t.includes('駐車可の時間帯です'), t.slice(0, 60));
  check('深夜でも外部リンク', (await p.$$('.ext a')).length === 3);
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/06-night.png` });
  await p.click('[data-closed]'); await p.waitForTimeout(300);
  const badge = await p.textContent('.card.selected .plan');
  check('時間外も表示 → 公開データの規制判定', /駐車禁止|駐車可|時間外（標識を確認）/.test(badge), badge);
  check('時間外に「無料で駐車可」と出さない', !(await p.textContent('#content')).includes('無料で駐車可'));
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/07-night-closed.png` });
  check('JSエラーなし(深夜)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 4) 祝日データ範囲外
{
  const { c, p } = await ctx({ geolocation: { latitude: 35.672987, longitude: 139.762199 }, permissions: ['geolocation'] });
  await p.goto(BASE + '?at=2028-03-01T10:00');
  await p.click('#btn-locate');
  await p.waitForSelector('.card.selected, .empty');
  check('祝日範囲外は「要確認」', (await p.textContent('#content')).includes('要確認'));
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/08-unknown.png` });
  await c.close();
}
// 15) 下部パネルの高さを変えるつまみ: 押すと「地図を広く ⇔ 標準」、引くと近い段階に合わせる
{
  const { c, p, errors } = await ctx();
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.waitForSelector('body.presearch');
  // 検索前はパネルが中身の高さまで縮んでいるので、つまみは出さない。検索すると出る
  check('つまみ: 検索前は出さない', await p.isHidden('#sheet-handle'));
  await p.click('#btn-center');
  await p.waitForSelector('.card.selected');
  await p.waitForTimeout(300);
  check('つまみ: 検索すると出る', await p.isVisible('#sheet-handle'));
  const sizes = () => p.evaluate(() => {
    const h = id => Math.round(document.getElementById(id).getBoundingClientRect().height);
    return { vh: innerHeight, top: h('topbar'), map: h('map'), sheet: h('sheet'), canvas: Math.round(document.querySelector('#map canvas').getBoundingClientRect().height) };
  });
  const near = (a, b) => Math.abs(a - b) <= 2;
  const s0 = await sizes();
  check('つまみ: 初期は標準（画面の半分）', near(s0.sheet, s0.vh * 0.5) && near(s0.map + s0.sheet + s0.top, s0.vh), JSON.stringify(s0));
  await p.click('#sheet-handle');
  await p.waitForTimeout(300);
  const s1 = await sizes();
  check('つまみ: 押すと地図が広くなる', near(s1.sheet, s1.vh * 0.3) && s1.map > s0.map + 100 && near(s1.canvas, s1.map), JSON.stringify(s1));
  await p.screenshot({ path: `${SHOTS}/18-sheet-low.png` });
  await p.click('#sheet-handle');
  await p.waitForTimeout(300);
  const s2 = await sizes();
  check('つまみ: もう一度押すと標準に戻る', near(s2.sheet, s2.vh * 0.5) && near(s2.canvas, s2.map), JSON.stringify(s2));
  // 上に引いて離す → 一覧を広く（上部バーの下に地図を少し残す）
  const box = await p.locator('#sheet-handle').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x, y - 150, { steps: 6 });
  const mid = await sizes();
  await p.mouse.move(x, y - 240, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(300);
  const s3 = await sizes();
  check('つまみ: 引いている間は指に付いてくる', near(mid.sheet, s2.sheet + 150), JSON.stringify(mid));
  check('つまみ: 上に引いて離すと一覧が広くなる', s3.sheet > s3.vh * 0.7 && s3.map >= 60 && near(s3.canvas, s3.map), JSON.stringify(s3));
  check('つまみ: 一覧を広くしている間は、細い地図に収まらない拡大・縮小ボタンを隠し、出典表示をたたむ', (await p.isHidden('#map .maplibregl-ctrl-zoom-in')) && !(await p.$('#map .maplibregl-ctrl-attrib.maplibregl-compact-show')) && (await p.isVisible('#map .maplibregl-ctrl-attrib-button')));
  await p.screenshot({ path: `${SHOTS}/18-sheet-high.png` });
  await p.focus('#sheet-handle');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('ArrowDown');
  await p.waitForTimeout(200);
  const s4 = await sizes();
  check('つまみ: 矢印キーでも変えられる', near(s4.sheet, s4.vh * 0.3) && (await p.getAttribute('#sheet-handle', 'aria-label')).includes('今: 地図を広く'), JSON.stringify(s4));
  check('つまみ: 地図を広げると拡大・縮小ボタンが戻る', await p.isVisible('#map .maplibregl-ctrl-zoom-in'));
  check('JSエラーなし(つまみ)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 5) 都外（候補なし）
{
  const { c, p, errors } = await ctx({ geolocation: { latitude: 34.69, longitude: 135.5 }, permissions: ['geolocation'] });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.click('#btn-locate');
  await p.waitForSelector('.empty');
  check('都外は都内限定の説明', (await p.textContent('.empty')).includes('東京都内'));
  await p.click('[data-radius="3000"]'); await p.waitForTimeout(300);
  check('範囲拡大後も壊れない', !!(await p.$('.empty')));
  await p.waitForTimeout(1500); await p.screenshot({ path: `${SHOTS}/09-outside.png` });
  check('JSエラーなし(都外)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 7) 時間外の駐車禁止（公開データ照合）: No.4 は 21:00〜翌1:00 駐車禁止
{
  const { c, p, errors } = await ctx({ geolocation: { latitude: 35.671231, longitude: 139.760509, accuracy: 10 }, permissions: ['geolocation'] });
  await p.goto(BASE + '?at=2026-12-08T22:00');
  await p.click('#btn-locate');
  await p.waitForSelector('.empty, .card');
  if (await p.$('[data-closed]')) { await p.click('[data-closed]'); await p.waitForTimeout(300); }
  if ((await p.getAttribute('.card.selected', 'data-id').catch(() => null)) !== '4') { await p.click('[data-select="4"]'); await p.waitForTimeout(300); }
  const card = await p.textContent('.card.selected');
  check('時間外の駐車禁止を表示', card.includes('駐車禁止の時間帯です') && card.includes('21:00〜翌1:00'), card.slice(0, 80));
  check('出典（JARTIC）を表示', card.includes('日本道路交通情報センター'));
  check('間違いの報告リンク（現在地を含めない）', await (async () => { const h = await p.getAttribute('.card.selected .report a', 'href'); return h.startsWith('report.html?seg=4') && !h.includes('35.671231'); })());
  check('ストリートビューのリンク', /map_action=pano&viewpoint=/.test(await p.getAttribute('.card.selected a.sv', 'href')));
  await p.waitForTimeout(1200); await p.screenshot({ path: `${SHOTS}/09-prohibited.png` });
  check('JSエラーなし(駐車禁止)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 8) 深夜の駐車可（公開データ）: 時間外でも駐車可の区間は候補に出て、青で表示
{
  const { c, p, errors } = await ctx({ geolocation: { latitude: 35.6717, longitude: 139.7671, accuracy: 25 }, permissions: ['geolocation'] });
  await p.goto(BASE + '?at=2026-12-08T02:00');
  await p.click('#btn-locate');
  await p.waitForSelector('.card.selected', { timeout: 8000 }).catch(() => {});
  const card = (await p.textContent('#content')) ?? '';
  check('深夜に駐車可の区間を候補に表示', card.includes('駐車可の時間帯です'), card.slice(0, 100));
  check('駐車可のピンは青', (await p.$$('.pin.permitted')).length > 0);
  await p.waitForTimeout(1200); await p.screenshot({ path: `${SHOTS}/11-night-permitted.png` });
  check('JSエラーなし(深夜駐車可)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 9) 報告フォーム: 区間No等が入った状態で開き、送信でGitHubの報告画面（下書き入り）を開く
{
  const { c, p, errors } = await ctx();
  await p.goto(BASE + 'report.html?seg=4&when=' + encodeURIComponent('12/8(火) 22:00〜23:00') + '&shown=' + encodeURIComponent('駐車禁止の時間帯です'));
  await p.waitForTimeout(800);
  check('報告フォームに区間情報', (await p.textContent('#f-seg-info')).includes('300円'), await p.textContent('#f-seg-info'));
  await p.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await p.click('.rp-submit'); await p.waitForTimeout(200);
  check('未入力ならエラー', (await p.textContent('#rp-result')).includes('補足'));
  await p.fill('#rules .f', '19:00'); await p.fill('#rules .t', '21:00');
  await p.selectOption('#rules .k', '駐車禁止');
  await p.fill('textarea[name=note]', 'Pの看板の下に駐車禁止の標識 連絡 a@b.com');
  await p.screenshot({ path: `${SHOTS}/12-report-form.png`, fullPage: true });
  await p.click('.rp-submit'); await p.waitForTimeout(300);
  const opened = await p.evaluate(() => window.__opened[0] ?? '');
  const body = decodeURIComponent(opened.split('body=')[1] ?? '');
  check('GitHubの報告画面を下書き入りで開く', opened.startsWith('https://github.com/ta1ka/street-parking-mvp/issues/new?') && body.includes('駐車禁止 19:00〜21:00') && body.includes('```json'), opened.slice(0, 80));
  check('メールアドレスは送らない', !body.includes('a@b.com'));
  check('JSエラーなし(報告フォーム)', errors.length === 0, errors.join(' | '));
  await c.close();
}
// 10) 駅名・住所で探す（住所検索APIは差し替えて外部に送らない）
{
  const { c, p, errors } = await ctx();
  const gsiQueries = [];
  let gsiFail = false;
  await p.route('https://msearch.gsi.go.jp/**', r => {
    gsiQueries.push(decodeURIComponent(new URL(r.request().url()).searchParams.get('q') ?? ''));
    if (gsiFail) return r.fulfill({ status: 503, body: '' });
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([
      { geometry: { coordinates: [139.398788, 36.139694], type: 'Point' }, type: 'Feature', properties: { addressCode: '', title: '埼玉県熊谷市銀座四丁目' } },
      { geometry: { coordinates: [139.766251, 35.671169], type: 'Point' }, type: 'Feature', properties: { addressCode: '', title: '東京都中央区銀座四丁目' } },
    ]) });
  });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.waitForSelector('body.presearch');
  await p.fill('#place-q', '渋谷駅');
  await p.waitForSelector('#place-list li[data-i]');
  check('駅名の候補', (await p.textContent('#place-list li[data-i]')).includes('渋谷駅'));
  await p.screenshot({ path: `${SHOTS}/13-place-suggest.png` });
  await p.click('#place-list li[data-i="0"]');
  await p.waitForSelector('.card.selected');
  check('駅を選ぶとその付近で検索', (await p.textContent('#statusline')).includes('「渋谷駅」付近'));
  check('「〜駅」は住所検索に送らない', gsiQueries.length === 0, gsiQueries.join(','));
  check('候補一覧は閉じる', await p.isHidden('#place-list'));
  await p.fill('#place-q', '銀座4丁目');
  await p.press('#place-q', 'Enter');
  await p.waitForFunction(() => document.getElementById('statusline').textContent.includes('銀座四丁目'));
  check('住所をEnterで検索（都内の結果だけ）', (await p.textContent('#statusline')).includes('「中央区銀座四丁目」付近'));
  check('住所検索に送るのは入力した文字だけ', gsiQueries.at(-1) === '銀座4丁目', gsiQueries.join(','));
  await p.click('#btn-center');
  await p.waitForTimeout(300);
  check('地図の中心で探すと検索欄は空に', (await p.inputValue('#place-q')) === '' && (await p.textContent('#statusline')).includes('地図の中心'));
  gsiFail = true;
  await p.fill('#place-q', '丸の内1丁目');
  await p.waitForSelector('#place-list .pl-status');
  await p.waitForFunction(() => document.querySelector('#place-list .pl-status')?.textContent.includes('できませんでした'));
  check('住所検索の失敗を表示', (await p.textContent('#place-list')).includes('住所を検索できませんでした'));
  await p.fill('#place-q', 'zzzz駅');
  await p.waitForTimeout(300);
  check('該当なしの説明', (await p.textContent('#place-list')).includes('見つかりませんでした'));
  check('JSエラーなし(駅名・住所検索)', errors.filter(e => !/住所検索に失敗/.test(e)).length === 0, errors.join(' | '));
  await c.close();
}
// 6) データ欠損
{
  const { c, p } = await ctx();
  await p.route('**/data/segments.geojson', r => r.fulfill({ status: 404, body: '' }));
  await p.goto(BASE);
  await p.waitForSelector('#notice:not([hidden])');
  check('データ欠損時のメッセージ', (await p.textContent('#notice')).includes('読み込めませんでした'));
  await c.close();
}
// 11) ホーム画面に追加・一度開けば圏外でも開ける（Service Worker）
{
  const { c, p, errors } = await ctx();
  // ページ内の async な条件が真になるまで待つ（waitForFunction は async の関数を1回しか調べないので使えない）
  const until = async (fn, arg, timeout = 20000) => {
    for (const end = Date.now() + timeout; ;) {
      const v = await p.evaluate(fn, arg).catch(() => null);
      if (v || Date.now() > end) return v;
      await p.waitForTimeout(200);
    }
  };
  // 遅い回線を想定: 初回、区間データは Service Worker が動き始めた少し後に届く（この場合も保存されること）
  let slow = true;
  await c.route('**/data/segments.geojson', async r => {
    if (slow) { slow = false; await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(500); }
    await r.continue().catch(() => {});
  });
  await p.goto(BASE + '?at=2026-12-08T10:00');
  await p.waitForSelector('body.presearch');
  const mfHref = await p.getAttribute('link[rel=manifest]', 'href');
  const mf = await (await p.request.get(new URL(mfHref, BASE).href)).json();
  check('マニフェスト（名前・アイコン）', !!mf.short_name && mf.display === 'standalone' && mf.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
  check('ホーム画面用アイコンが取れる', (await p.request.get(new URL('icons/apple-touch-icon.png', BASE).href)).ok());
  const saved = (await until(async () => {
    if (!(await caches.keys()).includes('sp-app-v1')) return false;
    const urls = (await (await caches.open('sp-app-v1')).keys()).map(r => r.url);
    return urls.some(u => u.endsWith('/data/segments.geojson')) && urls.some(u => /\/assets\/.*\.js$/.test(u)) ? urls.length : false;
  })) || 0;
  check('Service Workerが画面・データを保存（遅れて届いた区間データも）', saved > 0, `${saved}件`);
  // 古いファイルの掃除: 「今回のファイルと名前が同じでハッシュだけ違い、サーバーにもう無いもの」だけ消す。
  // 今回の一覧に無いだけのファイル（後から読み込む地図ライブラリ・別のページのファイル）は消さない
  const names = await p.evaluate(async () => {
    const cache = await caches.open('sp-app-v1');
    const js = new URL(document.querySelector('script[type=module][src]').src).pathname;
    const stale = js.replace(/-[\w-]{8}\.js$/, '-OLDOLD00.js'), other = js.replace(/[^/]+$/, 'another-page-AAAAAAAA.js');
    await cache.put(stale, new Response('old'));
    await cache.put(other, new Response('other'));
    return { js, stale, other };
  });
  await p.reload();
  await p.waitForSelector('body.presearch');
  await until(async s => !(await (await caches.open('sp-app-v1')).match(s)), names.stale, 10000);
  const kept = await p.evaluate(async n => { const cache = await caches.open('sp-app-v1'); return { stale: !!(await cache.match(n.stale)), other: !!(await cache.match(n.other)), js: !!(await cache.match(n.js)) }; }, names);
  check('古いハッシュのファイルだけを消す（一覧に無いだけのファイルは残す）', names.stale !== names.js && !kept.stale && kept.other && kept.js, JSON.stringify(kept));
  // 別のページ（報告フォーム）を開いた直後に圏外になっても、トップにはトップの画面が出ること（画面はページごとに保存する）
  await p.goto(BASE + 'report.html?seg=1');
  await until(async () => (await (await caches.open('sp-app-v1')).keys()).some(r => r.url.endsWith('/report.html')), null, 10000);
  await c.setOffline(true);
  await p.goto(BASE + '?at=2026-12-08T10:00').catch(() => {});
  await p.waitForSelector('body.presearch', { timeout: 15000 }).catch(() => {});
  check('圏外でも開ける（別のページを開いたあとでも、トップにはトップの画面）', !!(await p.$('body.presearch')) && (await p.getAttribute('#notice', 'hidden')) !== null, await p.title());
  await p.click('#btn-center', { timeout: 5000 }).catch(() => {});
  await p.waitForSelector('.card.selected', { timeout: 5000 }).catch(() => {});
  check('圏外でも保存済みデータで検索できる', !!(await p.$('.card.selected')));
  await p.screenshot({ path: `${SHOTS}/14-offline.png` });
  await p.goto(BASE + 'report.html?seg=1').catch(() => {});
  check('圏外でも、開いたことのある別のページはそのページが出る', (await p.title()).includes('報告'), await p.title());
  check('JSエラーなし(圏外)', errors.length === 0, errors.join(' | '));
  await c.close();
}
await browser.close();
console.log(results.join('\n'));
console.log(results.filter(r => r.startsWith('FAIL')).length ? 'SOME FAILED' : 'ALL PASS');
