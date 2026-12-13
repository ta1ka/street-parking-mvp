import { describe, it, expect } from 'vitest';
import { segmentShareText, segmentShareUrl, sharedSegmentId } from '../src/share';

describe('区間の共有リンク', () => {
  it('リンクに入れるのは区間No.だけ（時刻の指定や # は落とす）', () => {
    expect(segmentShareUrl('https://example.github.io/street-parking-mvp/?at=2026-12-08T10:00#x', 241)).toBe('https://example.github.io/street-parking-mvp/?seg=241');
    expect(segmentShareUrl('http://localhost:4173/', 5)).toBe('http://localhost:4173/?seg=5');
  });

  it('?seg= から区間No.を読む。数字でなければ無視する', () => {
    expect(sharedSegmentId('?seg=241')).toBe(241);
    expect(sharedSegmentId('?at=2026-12-08T10:00&seg=7')).toBe(7);
    expect(sharedSegmentId('')).toBeNull();
    expect(sharedSegmentId('?seg=abc')).toBeNull();
    expect(sharedSegmentId('?seg=-1')).toBeNull();
    expect(sharedSegmentId('?seg=1234567')).toBeNull();
  });

  it('説明文は料金・最大時間・利用時間帯。欠けている項目は標識で確認と書く', () => {
    expect(segmentShareText(241, { feeYen: 300, limitMin: 60, hoursText: '09:00-19:00' })).toBe('路上パーキング No.241（300円／最大60分・09:00-19:00）※空きは分かりません');
    expect(segmentShareText(3, { feeYen: null, limitMin: null, hoursText: null })).toBe('路上パーキング No.3（料金は標識で確認／最大時間は標識で確認）※空きは分かりません');
    expect(segmentShareText(9, null)).toBe('路上パーキング No.9');
  });
});
