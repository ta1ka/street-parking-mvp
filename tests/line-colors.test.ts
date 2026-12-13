import { describe, it, expect } from 'vitest';
import { LINE_COLOR, LINE_COLOR_OTHER, LINE_LEGEND } from '../src/ui/line-colors';

describe('地図の線の色と「色の意味」', () => {
  const colors = [...Object.values(LINE_COLOR), LINE_COLOR_OTHER];

  it('色はすべて別で、#rrggbb の形', () => {
    expect(new Set(colors).size).toBe(colors.length);
    for (const c of colors) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('地図で使う色は、すべて「色の意味」に載っている（載せ忘れ・色違いがない）', () => {
    expect(LINE_LEGEND.map(i => i.color).sort()).toEqual([...colors].sort());
    for (const i of LINE_LEGEND) expect(i.label.length).toBeGreaterThan(0);
  });
});
