// Service Worker: 一度開いた画面・データ・見た範囲の背景地図を端末に保存し、電波が弱い・圏外でも開けるようにする。
// - 画面（HTML）と data/ は「ネットを優先」（4秒で応答がなければ保存分）→ 公式データや修正が反映されやすい
// - assets/（ファイル名にハッシュ入り）は「保存分を優先」
// - 背景地図（OpenFreeMap・地理院タイル）は保存分をすぐ出し、裏で更新（最大 600 件）
// - 住所検索（国土地理院）など、ほかの外部サイトへの通信には関与しない。位置情報は扱わない
const VERSION = 'v1';
const APP = `sp-app-${VERSION}`;
const TILES = `sp-tiles-${VERSION}`;
const MAX_TILES = 600;
const NET_TIMEOUT_MS = 4000;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(APP).then(c => c.addAll(['./', './manifest.webmanifest', './icons/icon-192.png'])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('sp-') && k !== APP && k !== TILES) await caches.delete(k);
    await self.clients.claim();
  })());
});

// 画面から「今回読み込んだファイル」を受け取って保存する（初回訪問の直後から圏外で開けるように）。
// 一覧は何回かに分けて届くことがある（初回は、読み込みが遅いファイルを後から渡してくる）。
self.addEventListener('message', event => {
  const d = event.data;
  if (!d || d.type !== 'cache-urls' || !Array.isArray(d.urls)) return;
  event.waitUntil((async () => {
    const app = await caches.open(APP), tiles = await caches.open(TILES);
    const urls = d.urls.filter(u => typeof u === 'string');
    await Promise.all(urls.map(async u => {
      const url = new URL(u, self.location.href);
      const sameOrigin = url.origin === self.location.origin;
      if (!sameOrigin && !isTileHost(url)) return;
      if (sameOrigin) url.search = ''; // ?at= などは除いて保存
      const cache = sameOrigin ? app : tiles;
      if (await cache.match(url.href)) return;
      try { const res = await fetch(url.href, { mode: sameOrigin ? 'same-origin' : 'cors' }); if (res.ok) await cache.put(url.href, res); } catch { /* 取れなければ次回 */ }
    }));
    // 古いハッシュの assets/ を消す。消すのは「今回読み込んだファイルと名前が同じでハッシュだけ違い、サーバーにもう無い」ものだけ。
    // 「今回の一覧に無い」だけでは消さない（後から読み込む地図ライブラリや、別のページのファイルまで消えて、圏外で地図が出なくなるため）
    const latest = new Map();
    for (const u of urls) { const p = new URL(u, self.location.href).pathname, n = assetName(p); if (n) latest.set(n, p); }
    for (const req of await app.keys()) {
      const p = new URL(req.url).pathname, n = assetName(p);
      if (n && latest.has(n) && latest.get(n) !== p && await isGone(req.url)) await app.delete(req);
    }
  })());
});

// assets/名前-ハッシュ(8文字).拡張子 → 「名前.拡張子」。この形でなければ null（消す対象にしない）
function assetName(pathname) {
  const m = /\/assets\/(.+)-[\w-]{8}\.(\w+)$/.exec(pathname);
  return m ? `${m[1]}.${m[2]}` : null;
}

// サーバーにもう無いファイルか。404/410 のほか、無いパスに画面（HTML）を返すサーバーもあるので、HTML が返れば無いものとみなす。
// 通信できなかったときは「ある」とみなす（消さない）
async function isGone(url) {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    if (res.status === 404 || res.status === 410) return true;
    return res.ok && (res.headers.get('content-type') ?? '').includes('text/html');
  } catch { return false; }
}

function isTileHost(url) {
  return url.hostname === 'tiles.openfreemap.org' || url.hostname === 'cyberjapandata.gsi.go.jp';
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') event.respondWith(networkFirst(req, true));
    else if (url.pathname.includes('/assets/')) event.respondWith(cacheFirst(req));
    else event.respondWith(networkFirst(req, false));
  } else if (isTileHost(url)) {
    event.respondWith(staleWhileRevalidate(req));
  }
  // それ以外（住所検索・外部リンク等）は Service Worker を通さない
});

async function networkFirst(req, isPage) {
  const cache = await caches.open(APP);
  const key = isPage ? pageKey(req.url) : stripSearch(req.url);
  const network = fetch(req).then(res => {
    if (res.ok) void cache.put(key, res.clone());
    return res;
  });
  network.catch(() => {}); // 保存分で応答した後に失敗しても警告を出さない
  const timeout = new Promise(resolve => setTimeout(resolve, NET_TIMEOUT_MS, null));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
    const cached = await cache.match(key);
    return cached ?? await network; // 保存分が無ければネットを待つ
  } catch (e) {
    const cached = await cache.match(key);
    if (cached) return cached;
    throw e;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(APP);
  const key = stripSearch(req.url);
  const cached = await cache.match(key);
  if (cached) return cached;
  const res = await fetch(req);
  if (res.ok) void cache.put(key, res.clone());
  return res;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(TILES);
  const cached = await cache.match(req);
  const update = fetch(req).then(async res => {
    if (res.ok) { await cache.put(req, res.clone()); void trim(cache); }
    return res;
  });
  if (cached) { update.catch(() => {}); return cached; }
  return update;
}

let trimming = false;
async function trim(cache) {
  if (trimming) return;
  trimming = true;
  try {
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]); // 古い順に消す
  } finally { trimming = false; }
}

function stripSearch(u) { const url = new URL(u); url.search = ''; return url.href; }
// 画面（HTML）はページごとに保存する（?at= などは除く）。トップは ./ と index.html を同じものとして扱う。
// すべての画面を ./ に保存すると、報告フォームなど別のページを開いたときにトップの保存分が置き換わり、圏外でトップを開くとそのページが出てしまう
function pageKey(u) {
  const url = new URL(u);
  url.search = '';
  url.hash = '';
  if (url.pathname.endsWith('/index.html')) url.pathname = url.pathname.slice(0, -'index.html'.length);
  return url.href;
}
