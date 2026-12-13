// 利用状況の計測（Cloudflare Web Analytics。Cookie を使わず、個人を追跡しない）。
// - ビルド時に VITE_CF_ANALYTICS_TOKEN（Cloudflare が発行するサイトトークン）があるときだけ読み込む。無ければ何もしない
// - 送られるのは、開いたページのURL・参照元・ブラウザの種類・表示速度など。位置情報・検索地点・入力内容は送らない
//   （このアプリは検索地点をURLに入れないので、URLにも含まれない。共有リンク ?seg=区間No. で開いたときは、区間No.がURLに含まれる）
// - 「トラッキング拒否（Do Not Track / Global Privacy Control）」の設定、
//   またはプライバシーページの「この端末では計測しない」を選んだ端末では読み込まない
// 設定手順は docs/ANALYTICS.md

export const OPTOUT_KEY = 'sp-analytics-optout';
const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

export interface AnalyticsEnv {
  token: string | undefined;
  prod: boolean;
  doNotTrack: string | null | undefined;
  globalPrivacyControl: boolean | undefined;
  optedOut: boolean;
}

/** 計測スクリプトを読み込むかどうか（理由つき）。トークンの形式が違うときも読み込まない */
export function analyticsDecision(e: AnalyticsEnv): { load: boolean; reason: string } {
  if (!e.token) return { load: false, reason: 'トークン未設定' };
  if (!/^[0-9a-f]{32}$/i.test(e.token)) return { load: false, reason: 'トークンの形式が不正' };
  if (!e.prod) return { load: false, reason: '開発中' };
  if (e.doNotTrack === '1' || e.doNotTrack === 'yes') return { load: false, reason: 'Do Not Track' };
  if (e.globalPrivacyControl) return { load: false, reason: 'Global Privacy Control' };
  if (e.optedOut) return { load: false, reason: 'この端末では計測しない設定' };
  return { load: true, reason: '' };
}

function optedOut(): boolean {
  try { return localStorage.getItem(OPTOUT_KEY) === '1'; } catch { return false; }
}

export function startAnalytics(): void {
  const token = import.meta.env.VITE_CF_ANALYTICS_TOKEN as string | undefined;
  if (!token) return; // 未設定なら端末の設定も読まない
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const d = analyticsDecision({
    token, prod: import.meta.env.PROD, doNotTrack: nav.doNotTrack,
    globalPrivacyControl: nav.globalPrivacyControl, optedOut: optedOut(),
  });
  if (!d.load) return;
  const s = document.createElement('script');
  s.defer = true;
  s.src = BEACON_SRC;
  s.dataset.cfBeacon = JSON.stringify({ token });
  document.head.appendChild(s);
}

startAnalytics();
