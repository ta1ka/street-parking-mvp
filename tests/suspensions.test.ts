import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { activeSuspensions, MARGIN_DAYS, type SuspensionData } from '../src/suspensions';

const data = JSON.parse(fs.readFileSync('public/data/suspensions.json', 'utf8')) as SuspensionData;
const raw = JSON.parse(fs.readFileSync('data/raw/kyushi.json', 'utf8'));
const segIds = new Set((JSON.parse(fs.readFileSync('public/data/segments.geojson', 'utf8')).features as { id: number }[]).map(f => f.id));

describe('工事休止（参考表示）', () => {
  it('書き写したデータの基数は公表資料の一連番号の最後と一致', () => {
    const count = (id: string) => raw.works.find((w: { id: string }) => w.id === id).sites.reduce((a: number, s: unknown[]) => a + (s[2] as number[]).length, 0);
    expect(count('pm-2')).toBe(123);
    expect(count('pm-3')).toBe(130);
    expect(count('pt-1')).toBe(20);
  });

  it('照合結果は実在する区間・工事だけを指す', () => {
    const works = new Set(data.works.map(w => w.id));
    for (const [id, hits] of Object.entries(data.segments)) {
      expect(segIds.has(Number(id))).toBe(true);
      for (const h of hits) { expect(works.has(h.w)).toBe(true); expect(h.d).toBeLessThanOrEqual(120); expect(h.n).toBeGreaterThan(0); }
    }
    expect(data.counts.matchedSites + data.counts.unmatched).toBe(data.counts.sites);
  });

  const fake: SuspensionData = {
    source: data.source, counts: data.counts,
    works: [{ id: 'x', name: '工事X', pdf: 'https://example.invalid/x.pdf', periodText: '12月1日〜12月中旬', from: '2026-12-01', toApprox: '2026-12-20' }],
    segments: { '5': [{ w: 'x', a: '中央区銀座4丁目6番', police: '築地', route: 1, n: 2, d: 30 }] },
  };

  it('期間中は during、開始前（余裕の範囲内）は soon', () => {
    expect(activeSuspensions(fake, 5, '2026-12-10')[0].phase).toBe('during');
    expect(activeSuspensions(fake, 5, '2026-11-26')[0].phase).toBe('soon');
  });

  it(`期間の前後 ${MARGIN_DAYS} 日を過ぎたら出さない`, () => {
    expect(activeSuspensions(fake, 5, '2026-11-23')).toEqual([]);
    expect(activeSuspensions(fake, 5, '2026-12-27')).toHaveLength(1); // 終了予定の7日後まで
    expect(activeSuspensions(fake, 5, '2026-12-28')).toEqual([]);
  });

  it('照合されていない区間・データなしは空', () => {
    expect(activeSuspensions(fake, 6, '2026-12-10')).toEqual([]);
    expect(activeSuspensions(null, 5, '2026-12-10')).toEqual([]);
  });
});
