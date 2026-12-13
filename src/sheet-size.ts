// 下部パネル（候補一覧）の高さの段階。画面に依存しない計算だけを置く（表示は src/ui/sheet-handle.ts）
export type SheetSize = 'low' | 'mid' | 'high';

/** 各段階の高さ（画面の高さに対する割合） */
export const SHEET_RATIO: Record<SheetSize, number> = { low: 0.3, mid: 0.5, high: 0.82 };
export const SHEET_LABEL: Record<SheetSize, string> = { low: '地図を広く', mid: '標準', high: '一覧を広く' };
const ORDER: SheetSize[] = ['low', 'mid', 'high'];

/** つまみを押したときの次の段階: 「地図を広く」と「標準」を行き来する（「一覧を広く」からは標準へ） */
export function nextSheetSize(s: SheetSize): SheetSize { return s === 'mid' ? 'low' : 'mid'; }

/** 一段階だけ広げる（+1）・狭める（-1）。端ではそのまま（矢印キー用） */
export function stepSheetSize(s: SheetSize, dir: 1 | -1): SheetSize {
  return ORDER[Math.max(0, Math.min(ORDER.length - 1, ORDER.indexOf(s) + dir))];
}

/** 引いて離したときの高さ（px）に一番近い段階 */
export function snapSheetSize(heightPx: number, viewportPx: number): SheetSize {
  const r = heightPx / viewportPx;
  return ORDER.reduce((best, s) => (Math.abs(SHEET_RATIO[s] - r) < Math.abs(SHEET_RATIO[best] - r) ? s : best), 'mid' as SheetSize);
}
