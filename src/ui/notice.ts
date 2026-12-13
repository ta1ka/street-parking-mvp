// 画面上部のお知らせと、下部のトースト
import { $, esc } from './dom';

export function showNotice(html: string, error = false) { const n = $('notice'); n.innerHTML = html; n.hidden = false; n.classList.toggle('error', error); }
export function hideNotice() { $('notice').hidden = true; }
let toastTimer: number | undefined;
export function showToast(text: string, action: string, onAction: () => void) {
  const t = $('toast');
  t.innerHTML = `<span>${esc(text)}</span><button>${esc(action)}</button>`;
  t.querySelector('button')!.addEventListener('click', onAction, { once: true });
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, 8000);
}
export function hideToast() { $('toast').hidden = true; }
