// 下部パネルの高さを変える「つまみ」（スマホ幅で、検索したあとに出す。検索前はパネルが中身の高さまで縮むので出さない）。
// 選んだ高さは CSS の --sheet-size に入れる（style.css で --sheet-h に反映）。
// 押すと「地図を広く ⇔ 標準」を切り替える。上下に引いて離すと、近い段階（地図を広く・標準・一覧を広く）に合わせる。
import { SHEET_LABEL, nextSheetSize, snapSheetSize, stepSheetSize, type SheetSize } from '../sheet-size';
import { $ } from './dom';

// 割合は src/sheet-size.ts の SHEET_RATIO と同じ。「一覧を広く」でも上部バーの下に地図を少し残す
const CSS_HEIGHT: Record<SheetSize, string> = {
  low: '30vh',
  mid: '50vh',
  high: 'min(82vh, calc(100vh - var(--top) - 64px))',
};
const DRAG_START_PX = 6;   // これより小さい動きは「押した」とみなす
const MIN_RATIO = 0.18;    // 引いている間の下限（これより小さくはしない）

/**
 * 段階を切り替えたときの処理（onResize: 地図の大きさを合わせる）を登録し、つまみを使えるようにする。
 * 引いている最中は呼ばない（地図は表示枠の大きさの変化に自分で追従する）。
 */
export function initSheetHandle(onResize: () => void) {
  const handle = $<HTMLButtonElement>('sheet-handle');
  const sheet = $('sheet');
  const root = document.documentElement;
  let size: SheetSize = 'mid';

  const apply = (s: SheetSize) => {
    size = s;
    root.style.setProperty('--sheet-size', CSS_HEIGHT[s]);
    root.dataset.sheet = s; // style.css から段階を見分ける用（「一覧を広く」のときに地図のボタンを隠す）
    // 「一覧を広く」では地図が細い帯になる。開いたままの出典表示は帯を覆ってしまうので、たたむ（「i」を押せばまた開ける。地図を動かしたときの MapLibre の動きと同じ）
    if (s === 'high') document.querySelector('#map .maplibregl-ctrl-attrib.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
    handle.dataset.size = s;
    handle.setAttribute('aria-label', `パネルの高さを変える（今: ${SHEET_LABEL[s]}。押すと「${SHEET_LABEL[nextSheetSize(s)]}」にします。上下に引いても変えられます）`);
    onResize();
  };

  // 引いて変える
  let drag: { y: number; h: number; moved: boolean } | null = null;
  let dragEndedAt = -Infinity;
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    drag = { y: e.clientY, h: sheet.offsetHeight, moved: false };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', e => {
    if (!drag) return;
    const dy = drag.y - e.clientY;
    if (!drag.moved && Math.abs(dy) < DRAG_START_PX) return;
    drag.moved = true;
    const vh = window.innerHeight;
    const max = vh - $('topbar').offsetHeight - 64;
    const h = Math.max(vh * MIN_RATIO, Math.min(max, drag.h + dy));
    root.style.setProperty('--sheet-size', `${Math.round(h)}px`);
  });
  const endDrag = (e: PointerEvent) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
    if (!moved) return; // 動かしていなければ、このあとの click で切り替える
    dragEndedAt = performance.now();
    apply(snapSheetSize(sheet.offsetHeight, window.innerHeight));
  };
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);

  // 押して切り替える（キーボードの Enter・スペースもここに来る）
  handle.addEventListener('click', () => {
    if (performance.now() - dragEndedAt < 350) return; // 引いて離した直後の click では切り替えない
    apply(nextSheetSize(size));
  });
  handle.addEventListener('keydown', e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    apply(stepSheetSize(size, e.key === 'ArrowUp' ? 1 : -1));
  });

  apply('mid');
}
