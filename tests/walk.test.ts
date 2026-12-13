import { describe, it, expect } from 'vitest';
import { formatWalk, walkMinutes } from '../src/geo';

describe('徒歩の目安', () => {
  it('直線距離の1.3倍を分速80mで歩く（切り上げ・最低1分）', () => {
    expect(walkMinutes(0)).toBe(1);
    expect(walkMinutes(61)).toBe(1);    // 79.3m → 1分
    expect(walkMinutes(62)).toBe(2);    // 80.6m → 2分
    expect(walkMinutes(200)).toBe(4);   // 260m → 3.25 → 4分
    expect(walkMinutes(1000)).toBe(17); // 1300m → 16.25 → 17分
  });

  it('距離が分からないときは出さない', () => {
    expect(walkMinutes(Infinity)).toBeNull();
    expect(walkMinutes(NaN)).toBeNull();
    expect(formatWalk(Infinity)).toBe('');
  });

  it('表示は「徒歩約○分」', () => {
    expect(formatWalk(200)).toBe('徒歩約4分');
  });
});
