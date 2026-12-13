import { describe, it, expect } from 'vitest';
import { STORAGE_KEY, createTimer, loadTimer, saveTimer, timerIcs, timerStatus } from '../src/parking-timer';

// 2026-12-08 10:00 日本時間 = 01:00 UTC
const T10 = Date.UTC(2026, 11, 8, 1, 0);
const base = { segmentId: 5, startMs: T10, fallbackMin: 30, point: [139.77, 35.68] as [number, number] };
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('駐車タイマー', () => {
  it('期限は停めた時刻＋区間の最大時間', () => {
    const t = createTimer({ ...base, limitMin: 60, hours: [540, 1140] });
    expect(t.deadlineMs - T10).toBe(60 * 60_000);
    expect(t.limitKnown).toBe(true);
    expect(t.meterEndMs).toBeNull();
  });

  it('最大時間が不明なら「停めたい時間」で代用し、その旨を持つ', () => {
    const t = createTimer({ ...base, limitMin: null, hours: null });
    expect(t.limitMin).toBe(30);
    expect(t.limitKnown).toBe(false);
  });

  it('最大時間より前にメーター時間が終わるときは、その時刻を期限にする', () => {
    // 18:30 に停める・最大60分・メーターは19:00まで
    const s = Date.UTC(2026, 11, 8, 9, 30);
    const t = createTimer({ ...base, startMs: s, limitMin: 60, hours: [540, 1140] });
    expect(t.meterEndMs).toBe(Date.UTC(2026, 11, 8, 10, 0));
    expect(t.deadlineMs).toBe(t.meterEndMs);
  });

  it('残り時間と段階（残り10分で soon、期限で over）', () => {
    const t = createTimer({ ...base, limitMin: 60, hours: null });
    expect(timerStatus(t, T10)).toEqual({ leftMin: 60, phase: 'ok' });
    expect(timerStatus(t, T10 + 50 * 60_000 + 1)).toEqual({ leftMin: 10, phase: 'soon' });
    expect(timerStatus(t, T10 + 60 * 60_000).phase).toBe('over');
    expect(timerStatus(t, T10 + 65 * 60_000)).toEqual({ leftMin: -5, phase: 'over' });
  });

  it('端末に保存して読み戻せる。期限から12時間過ぎたものは捨てる', () => {
    const s = mem();
    const t = createTimer({ ...base, limitMin: 60, hours: null });
    saveTimer(t, s);
    expect(loadTimer(T10 + 1000, s)).toEqual(t);
    expect(loadTimer(t.deadlineMs + 13 * 3600_000, s)).toBeNull();
    expect(s.getItem(STORAGE_KEY)).toBeNull();
  });

  it('カレンダー用ファイルは期限の時刻に予定を置き、10分前に通知する', () => {
    const ics = timerIcs(createTimer({ ...base, limitMin: 60, hours: null }), T10);
    expect(ics).toContain('DTSTART:20261208T020000Z');
    expect(ics).toContain('TRIGGER:-PT10M');
    expect(ics.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');
  });
});
