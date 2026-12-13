import { describe, it, expect } from 'vitest';
// ---------------------------------------------------------------- 利用状況の計測（読み込む条件）
import { analyticsDecision } from '../src/analytics';

describe('利用状況の計測を読み込む条件', () => {
  const ok = { token: '0123456789abcdef0123456789abcdef', prod: true, doNotTrack: null, globalPrivacyControl: false, optedOut: false };
  it('トークンがあり、拒否設定がなければ読み込む', () => {
    expect(analyticsDecision(ok).load).toBe(true);
  });
  it('トークン未設定・形式不正・開発中は読み込まない', () => {
    expect(analyticsDecision({ ...ok, token: undefined }).load).toBe(false);
    expect(analyticsDecision({ ...ok, token: '' }).load).toBe(false);
    expect(analyticsDecision({ ...ok, token: '"><script>' }).load).toBe(false);
    expect(analyticsDecision({ ...ok, prod: false }).load).toBe(false);
  });
  it('Do Not Track・Global Privacy Control・この端末で計測しない、のどれかで読み込まない', () => {
    expect(analyticsDecision({ ...ok, doNotTrack: '1' }).reason).toBe('Do Not Track');
    expect(analyticsDecision({ ...ok, globalPrivacyControl: true }).reason).toBe('Global Privacy Control');
    expect(analyticsDecision({ ...ok, optedOut: true }).load).toBe(false);
    expect(analyticsDecision({ ...ok, doNotTrack: '0' }).load).toBe(true);
  });
});
