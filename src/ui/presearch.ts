// 検索前の画面: 下のシートを中身の高さまで縮め、地図をその分だけ広げる
import { $ } from './dom';

let sheetObserver: ResizeObserver | null = null;
function syncSheetHeight() {
  const root = document.documentElement;
  if (document.body.classList.contains('presearch') && window.matchMedia('(max-width: 899px)').matches) {
    root.style.setProperty('--sheet-h', `${$('sheet').offsetHeight}px`);
  } else {
    root.style.removeProperty('--sheet-h');
  }
}

/** 検索前（body.presearch）かどうかを切り替える。検索前は説明文を出さず、シートを小さくして地図を広く見せる */
export function setPresearch(on: boolean) {
  document.body.classList.toggle('presearch', on);
  if (!sheetObserver && typeof ResizeObserver !== 'undefined') {
    sheetObserver = new ResizeObserver(() => syncSheetHeight());
    sheetObserver.observe($('sheet'));
    window.addEventListener('resize', syncSheetHeight);
  }
  syncSheetHeight();
}
