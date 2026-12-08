#!/usr/bin/env node
// 【雛形・未使用】許諾済みの民間駐車場APIを契約したときのサーバー側プロキシ例。
// - APIキーはこのサーバーの環境変数 PRIVATE_PARKING_API_KEY にだけ置く（ブラウザへ渡さない）
// - 応答は src/private-parking/types.ts の PrivateParkingLot[] 形式に変換して返す
// - 満空は「空車／満車／不明」のみ。更新時刻が無い・古い場合はクライアント側でも「不明」に落とす
// 起動例: PRIVATE_PARKING_API_KEY=xxx node server/private-parking-proxy.example.mjs
//   + .env に VITE_PRIVATE_PARKING_ENDPOINT=http://localhost:8787/api/private-parking
import http from 'node:http';

const KEY = process.env.PRIVATE_PARKING_API_KEY;
const PORT = Number(process.env.PORT ?? 8787);

/** 契約したAPIの仕様に合わせて実装する。スクレイピングや非公開APIは使わないこと。 */
async function fetchFromLicensedApi(lat, lng, radius) {
  throw new Error('未実装: 許諾済みAPIの仕様に合わせて実装してください');
  // 例:
  // const res = await fetch(`https://api.example.com/parkings?lat=${lat}&lng=${lng}&r=${radius}`, { headers: { Authorization: `Bearer ${KEY}` } });
  // const json = await res.json();
  // return json.items.map(it => ({
  //   id: String(it.id), name: it.name, position: [it.lng, it.lat],
  //   availability: it.status === 'EMPTY' ? 'vacant' : it.status === 'FULL' ? 'full' : 'unknown',
  //   priceText: it.price_summary ?? null, source: 'Example API', updatedAt: it.updated_at ?? null,
  // }));
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname !== '/api/private-parking') { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  const lat = Number(u.searchParams.get('lat')), lng = Number(u.searchParams.get('lng')), radius = Math.min(Number(u.searchParams.get('radius') ?? 800), 2000);
  if (!KEY) { res.writeHead(503).end(JSON.stringify({ error: 'APIキー未設定' })); return; }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) { res.writeHead(400).end(JSON.stringify({ error: 'lat/lng が不正' })); return; }
  try {
    const lots = await fetchFromLicensedApi(lat, lng, radius);
    res.end(JSON.stringify({ lots }));
  } catch (e) {
    // 失敗を「空車」にしない: エラーとして返し、画面は外部リンクにフォールバックする
    res.writeHead(502).end(JSON.stringify({ error: String(e.message ?? e) }));
  }
}).listen(PORT, () => console.log(`private parking proxy on :${PORT}`));
