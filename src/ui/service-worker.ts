// ホーム画面に追加・圏外でも開く（Service Worker）
// 本番ビルドのときだけ登録する（開発中は古い保存分が出ると紛らわしいため）。public/sw.js を参照。
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(async () => {
      const reg = await navigator.serviceWorker.ready;
      // 今回読み込んだ画面・スクリプト・データ・背景地図スタイルを渡して保存してもらう
      const urls = performance.getEntriesByType('resource').map(e => e.name)
        .filter(u => u.startsWith(location.origin) || u.startsWith('https://tiles.openfreemap.org/'));
      reg.active?.postMessage({ type: 'cache-urls', urls: [location.origin + location.pathname, ...urls] });
    }).catch(e => console.warn('Service Worker を登録できませんでした', e));
  });
}
