// ホーム画面に追加・圏外でも開く（Service Worker）
// 本番ビルドのときだけ登録する（開発中は古い保存分が出ると紛らわしいため）。public/sw.js を参照。
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  // まだ Service Worker を通っていない表示（初回）かどうか
  const firstVisit = !navigator.serviceWorker.controller;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(async () => {
      const reg = await navigator.serviceWorker.ready;
      // 今回読み込んだ画面・スクリプト・データ・背景地図スタイルを渡して保存してもらう（一度渡したものは二度渡さない）
      const sent = new Set<string>();
      const send = () => {
        const urls = [location.origin + location.pathname, ...performance.getEntriesByType('resource').map(e => e.name)]
          .filter(u => (u.startsWith(location.origin) || u.startsWith('https://tiles.openfreemap.org/')) && !sent.has(u));
        urls.forEach(u => sent.add(u));
        if (urls.length) reg.active?.postMessage({ type: 'cache-urls', urls });
      };
      send();
      // 初回は、この時点でまだ読み込み中のファイル（遅い回線での区間データなど）が一覧に入らず、保存から漏れる。少し後にも渡す
      if (firstVisit) for (const ms of [3000, 10000, 30000]) setTimeout(send, ms);
    }).catch(e => console.warn('Service Worker を登録できませんでした', e));
  });
}
