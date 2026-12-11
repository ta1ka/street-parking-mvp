// 選んだ区間の「共有」ボタン。端末の共有メニュー（LINE・メール等）を開き、共有メニューが無い端末ではリンクをコピーする。
// このサイトからは何も送信しない（渡すのは区間No.だけのリンクで、送り先は利用者が共有メニューで選ぶ）
import { segmentShareText, segmentShareUrl } from '../share';
import { $ } from './dom';
import { state } from './state';

function flash(btn: HTMLElement, text: string) {
  const before = btn.textContent;
  btn.textContent = text;
  setTimeout(() => { if (btn.isConnected) btn.textContent = before; }, 2500);
}

async function shareSegment(btn: HTMLElement, id: number) {
  const url = segmentShareUrl(location.href, id);
  const title = `路上パーキング No.${id}`;
  const text = segmentShareText(id, state.features.find(f => f.id === id)?.properties ?? null);
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ title, text, url }); return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; /* 共有メニューを閉じただけ。それ以外の失敗はコピーに切り替える */ }
  }
  try {
    await navigator.clipboard.writeText(url);
    flash(btn, 'コピーしました ✓');
  } catch {
    window.prompt('このリンクをコピーして送ってください', url);
  }
}

/** カードの「共有」ボタン（data-share="区間No."）を使えるようにする */
export function initShare() {
  $('content').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-share]');
    if (b) void shareSegment(b, Number(b.dataset.share));
  });
}
