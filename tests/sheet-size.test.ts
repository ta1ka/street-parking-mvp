import { describe, it, expect } from 'vitest';
import { SHEET_RATIO, nextSheetSize, snapSheetSize, stepSheetSize } from '../src/sheet-size';

describe('下部パネルの高さ', () => {
  it('押すと「地図を広く」と「標準」を行き来する', () => {
    expect(nextSheetSize('mid')).toBe('low');
    expect(nextSheetSize('low')).toBe('mid');
    expect(nextSheetSize('high')).toBe('mid');
  });

  it('矢印キーは一段階ずつ。端ではそのまま', () => {
    expect(stepSheetSize('low', 1)).toBe('mid');
    expect(stepSheetSize('mid', 1)).toBe('high');
    expect(stepSheetSize('high', 1)).toBe('high');
    expect(stepSheetSize('mid', -1)).toBe('low');
    expect(stepSheetSize('low', -1)).toBe('low');
  });

  it('引いて離した高さに一番近い段階に合わせる', () => {
    const vh = 800;
    expect(snapSheetSize(vh * SHEET_RATIO.low, vh)).toBe('low');
    expect(snapSheetSize(150, vh)).toBe('low');   // 下限より下まで引いても「地図を広く」
    expect(snapSheetSize(330, vh)).toBe('mid');   // 0.41 → 標準（0.5）の方が近い
    expect(snapSheetSize(310, vh)).toBe('low');   // 0.39 → 地図を広く（0.3）の方が近い
    expect(snapSheetSize(560, vh)).toBe('high');  // 0.70 → 一覧を広く（0.82）の方が近い
    expect(snapSheetSize(500, vh)).toBe('mid');   // 0.625 → 標準
  });
});
