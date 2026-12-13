import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { evaluate, evaluatePlan } from '../src/rules';
import { toJst, parseJstLocal } from '../src/time';
import { distanceToLines, formatDistance, haversine } from '../src/geo';
import { search } from '../src/search';
import { normalizeAvailability } from '../src/private-parking/normalize';
import { privateParkingLinks } from '../src/private-parking/links';
import type { HolidayData, SegmentFeature, SegmentProps } from '../src/types';

const hol: HolidayData = { dates: ['2026-11-23', '2027-01-11'], coverage: { from: '2024-01-01', to: '2027-12-31' } };
const base: SegmentProps = { id: 1, hoursText: '09:00-19:00', hours: [540, 1140], limitMin: 60, feeYen: 300, r1Text: '日曜・休日を除く', r1: 'SUN_HOL', r2Text: '１月１日〜３日を除く', r2: 'JAN1_3', kind: 'パーキング・メーター', car: true, cargo: false, moto: false, permitOnly: false };
const at = (s: string) => toJst(parseJstLocal(s)!);

describe('利用条件の判定（日本時間）', () => {
  it('平日の時間内は「案内上の利用時間内」', () => {
    const e = evaluate(base, at('2026-12-08T10:00'), hol); // 火曜
    expect(e.status).toBe('open');
    expect(e.minutesLeft).toBe(540);
  });
  it('時間外は closed_time（無料扱いにしない）', () => {
    expect(evaluate(base, at('2026-12-08T08:59'), hol).status).toBe('closed_time');
    expect(evaluate(base, at('2026-12-08T19:00'), hol).status).toBe('closed_time');
  });
  it('終了間際は制限時間より短い旨を出す', () => {
    const e = evaluate(base, at('2026-12-08T18:30'), hol);
    expect(e.status).toBe('open');
    expect(e.detail).toContain('30分');
  });
  it('日曜・祝日・正月三が日', () => {
    expect(evaluate(base, at('2026-12-06T10:00'), hol).status).toBe('closed_day'); // 日曜
    expect(evaluate(base, at('2026-11-23T10:00'), hol).status).toBe('closed_day'); // 勤労感謝の日
    expect(evaluate(base, at('2027-01-02T10:00'), hol).status).toBe('closed_day');
    expect(evaluate({ ...base, r1: 'NONE', r1Text: null }, at('2026-12-06T10:00'), hol).status).toBe('open');
  });
  it('土曜を除く区間', () => {
    expect(evaluate({ ...base, r1: 'SAT_SUN_HOL' }, at('2026-12-05T10:00'), hol).status).toBe('closed_day');
    expect(evaluate(base, at('2026-12-05T10:00'), hol).status).toBe('open');
  });
  it('祝日データ範囲外・未知の条件・時間欠損は「要確認」', () => {
    expect(evaluate(base, at('2028-03-01T10:00'), hol).status).toBe('unknown');
    expect(evaluate({ ...base, r1: 'NONE' }, at('2028-03-01T10:00'), hol).status).toBe('open'); // 休日条件なしなら判定可
    expect(evaluate({ ...base, r1: 'UNKNOWN', r1Text: '平日のみ' }, at('2026-12-08T10:00'), hol).status).toBe('unknown');
    expect(evaluate({ ...base, hours: null, hoursText: null }, at('2026-12-08T10:00'), hol).status).toBe('unknown');
  });
  it('UTCで日付が変わる境界でも日本時間で判定', () => {
    // 2026-12-07T15:30Z = 12/8(火) 0:30 JST
    const j = toJst(new Date('2026-12-07T15:30:00Z'));
    expect(j.iso).toBe('2026-12-08');
    expect(j.dow).toBe(2);
  });
});

describe('時間帯の判定（停められるか・料金）', () => {
  it('時間内で制限時間以内なら停められる・料金表示', () => {
    const r = evaluatePlan(base, at('2026-12-08T10:00'), 60, hol);
    expect(r.kind).toBe('ok');
    expect(r.fee).toBe('300円');
  });
  it('制限時間を超える', () => {
    const r = evaluatePlan(base, at('2026-12-08T10:00'), 90, hol);
    expect(r.kind).toBe('over_limit');
    expect(r.headline).toContain('最大60分');
  });
  it('途中で利用時間が終わる', () => {
    const r = evaluatePlan(base, at('2026-12-08T18:30'), 60, hol);
    expect(r.kind).toBe('runs_past_close');
    expect(r.headline).toContain('19:00');
  });
  it('時間外・休止日は無料と言わず標識確認', () => {
    const r = evaluatePlan(base, at('2026-12-08T20:00'), 30, hol);
    expect(r.kind).toBe('closed');
    expect(r.headline).toBe('時間外（標識を確認）');
    expect(r.fee).toBe('—');
    expect(evaluatePlan(base, at('2026-12-06T10:00'), 30, hol).headline).toContain('標識を確認');
  });
  it('料金欠損は推測しない', () => {
    expect(evaluatePlan({ ...base, feeYen: null }, at('2026-12-08T10:00'), 30, hol).fee).toContain('不明');
  });
});

describe('距離', () => {
  it('線分への最短距離（代表点ではない）', () => {
    const line: [number, number][] = [[139.7600, 35.6800], [139.7700, 35.6800]]; // 東西に約900m
    const p: [number, number] = [139.7650, 35.6809]; // 中央の約100m北
    const { distanceM, nearest } = distanceToLines(p, [line]);
    expect(distanceM).toBeGreaterThan(95);
    expect(distanceM).toBeLessThan(105);
    expect(nearest[0]).toBeCloseTo(139.765, 5);
    expect(Math.abs(distanceM - haversine(p, nearest))).toBeLessThan(0.5);
  });
  it('表示は「直線約」', () => {
    expect(formatDistance(123)).toBe('直線約120m');
    expect(formatDistance(1530)).toBe('直線約1.5km');
  });
});

describe('検索（実データ）', () => {
  const fc = JSON.parse(fs.readFileSync('public/data/segments.geojson', 'utf8')) as { features: SegmentFeature[] };
  const holidays = JSON.parse(fs.readFileSync('public/data/holidays.json', 'utf8')) as HolidayData;
  const ginza: [number, number] = [139.7671, 35.6717];
  it('近い順に並び、除外した区間は出ない', () => {
    const now = at('2026-12-08T10:00');
    const r1 = search(fc.features, { point: ginza, now, holidays, excluded: new Set(), radiusM: 1000, includeClosed: false, vehicle: 'car', durationMin: 60 });
    expect(r1.candidates.length).toBeGreaterThan(3);
    for (let i = 1; i < r1.candidates.length; i++) expect(r1.candidates[i].distanceM).toBeGreaterThanOrEqual(r1.candidates[i - 1].distanceM);
    const first = r1.candidates[0].feature.id;
    const r2 = search(fc.features, { point: ginza, now, holidays, excluded: new Set([first]), radiusM: 1000, includeClosed: false, vehicle: 'car', durationMin: 60 });
    expect(r2.candidates.some(c => c.feature.id === first)).toBe(false);
    expect(r2.candidates[0].feature.id).toBe(r1.candidates[1].feature.id);
  });
  it('深夜は時間外として隠れ、都外では候補なし', () => {
    const night = search(fc.features, { point: ginza, now: at('2026-12-08T23:30'), holidays, excluded: new Set(), radiusM: 1000, includeClosed: false, vehicle: 'car', durationMin: 60 });
    expect(night.candidates.length).toBe(0);
    expect(night.hiddenClosed).toBeGreaterThan(0);
    const osaka = search(fc.features, { point: [135.5, 34.69], now: at('2026-12-08T10:00'), holidays, excluded: new Set(), radiusM: 3000, includeClosed: true, vehicle: 'car', durationMin: 60 });
    expect(osaka.candidates.length).toBe(0);
  });
});

describe('民間駐車場の満空（将来のAPI用）', () => {
  const now = new Date('2026-12-08T01:00:00Z');
  it('新しい情報だけ空車/満車として扱う', () => {
    expect(normalizeAvailability('vacant', '2026-12-08T00:55:00Z', now)).toBe('vacant');
    expect(normalizeAvailability('full', '2026-12-08T00:55:00Z', now)).toBe('full');
  });
  it('古い・時刻なし・想定外の値は「不明」', () => {
    expect(normalizeAvailability('vacant', '2026-12-08T00:30:00Z', now)).toBe('unknown');
    expect(normalizeAvailability('vacant', null, now)).toBe('unknown');
    expect(normalizeAvailability('maybe', '2026-12-08T00:59:00Z', now)).toBe('unknown');
  });
  it('外部リンクに検索地点を渡す', () => {
    const l = privateParkingLinks([139.7671, 35.6717]);
    expect(l[0].url).toBe('https://pppark.com/search/?@35.671700,139.767100');
    expect(l[1].url).toContain('sll=35.671700,139.767100');
  });
});

import { restrictionAt, restrictionDuring, restrictionSpans, ruleText, type Restriction } from '../src/restrictions';
describe('時間外の駐車規制（公開データ）', () => {
  const rule = (o: Partial<Restriction>): Restriction => ({ kind: '駐車禁止', side: 'both', windows: [{ from: null, to: null, dow: null }], excl: [], vehicleExcluded: false, unknown: null, text: null, ...o });
  const WD = { dow: 2, holiday: false };
  it('終日の駐車禁止は prohibited', () => {
    expect(restrictionAt([rule({})], WD, 20 * 60).state).toBe('prohibited');
  });
  it('日をまたぐ時間帯（21:00〜1:00）', () => {
    const r = [rule({ windows: [{ from: 1260, to: 60, dow: null }] })];
    expect(restrictionAt(r, WD, 1300).state).toBe('prohibited');
    expect(restrictionAt(r, WD, 30).state).toBe('prohibited');
    expect(restrictionAt(r, WD, 1200).state).toBe('clear');
    expect(ruleText(r[0])).toContain('21:00〜翌1:00');
  });
  it('日曜・休日を除く', () => {
    const r = [rule({ excl: [{ from: null, to: null, dow: 3, vehicle: false }] })];
    expect(restrictionAt(r, { dow: 0, holiday: false }, 600).state).toBe('clear');
    expect(restrictionAt(r, { dow: 1, holiday: true }, 600).state).toBe('clear');
    expect(restrictionAt(r, { dow: 1, holiday: null }, 600).state).toBe('unknown');
    expect(restrictionAt(r, WD, 600).state).toBe('prohibited');
  });
  it('車両限定の除外が当たる日は要確認', () => {
    const r = [rule({ excl: [{ from: null, to: null, dow: 3, vehicle: true }], vehicleExcluded: true })];
    expect(restrictionAt(r, { dow: 0, holiday: false }, 600).state).toBe('unknown');
    expect(restrictionAt(r, WD, 600).state).toBe('prohibited');
  });
  it('片側規制だけなら one_side、データなしは nodata（停められるとは言わない）', () => {
    expect(restrictionAt([rule({ side: 'one' })], WD, 600).state).toBe('one_side');
    expect(restrictionAt(undefined, WD, 600).state).toBe('nodata');
  });
  it('時間帯の途中で規制が始まれば prohibited（partial）', () => {
    const r = [rule({ windows: [{ from: 20 * 60, to: 7 * 60, dow: null }] })];
    const d = restrictionDuring(r, parseJstLocal('2026-12-08T19:30')!, 60, hol);
    expect(d.state).toBe('prohibited');
    expect(d.partial).toBe(true);
    expect(restrictionDuring(r, parseJstLocal('2026-12-08T19:00')!, 30, hol).state).toBe('clear');
  });
  it('駐車可（パーキング設置）は駐車禁止の例外として優先し、指定時間外は「可能性が高い」', () => {
    const r = [rule({ windows: [{ from: 0, to: 1440, dow: null }] }), rule({ kind: '駐車可', windows: [{ from: 0, to: 540, dow: null }] })];
    expect(restrictionAt(r, WD, 300).state).toBe('permitted');
    expect(restrictionAt(r, WD, 1200).state).toBe('prohibited');
    const only = [rule({ kind: '駐車可', windows: [{ from: 1140, to: 540, dow: null }] })];
    expect(restrictionAt(only, WD, 600).state).toBe('likely_prohibited');
    // 0時〜朝だけの駐車可: 朝の後は「可能性が高い」、夕方〜24時は判断できない（0時で切られた夜間指定の可能性）
    const midnight = [rule({ kind: '駐車可', windows: [{ from: 0, to: 540, dow: null }] })];
    expect(restrictionAt(midnight, WD, 600).state).toBe('likely_prohibited');
    const u = restrictionAt(midnight, WD, 1200);
    expect(u.state).toBe('unknown');
    expect(u.reason).toContain('0時から');
    const sp = restrictionSpans(midnight, WD, 1140, 1440);
    expect(sp.map(x => [x.from, x.to, x.state])).toEqual([[1140, 1440, 'unknown']]);
    // 0時〜朝と夜〜24時の両方がある指定は、その間だけ「可能性が高い」
    const both = [rule({ kind: '駐車可', windows: [{ from: 0, to: 480, dow: null }, { from: 1200, to: 1440, dow: null }] })];
    expect(restrictionAt(both, WD, 1170).state).toBe('likely_prohibited');
    const sp2 = restrictionSpans([rule({ kind: '駐車可', windows: [{ from: 1200, to: 1440, dow: null }] })], WD, 1140, 1440);
    expect(sp2.map(x => [x.from, x.to, x.state])).toEqual([[1140, 1200, 'likely_prohibited'], [1200, 1440, 'permitted']]);
  });
  it('駐停車禁止は駐車可より優先', () => {
    const r = [rule({ kind: '駐停車禁止', windows: [{ from: 450, to: 540, dow: null }] }), rule({ kind: '駐車可', windows: [{ from: 0, to: 540, dow: null }] })];
    expect(restrictionAt(r, WD, 480).state).toBe('prohibited');
    expect(restrictionAt(r, WD, 300).state).toBe('permitted');
  });
});
describe('区間ごとの最大時間（20分・40分区間）', () => {
  it('20分区間で60分を指定すると「最大20分まで」', () => {
    const p20 = { ...base, limitMin: 20, feeYen: 100 };
    const r = evaluatePlan(p20, at('2026-12-08T10:00'), 60, hol);
    expect(r.kind).toBe('over_limit');
    expect(r.headline).toContain('最大20分まで');
    expect(r.fee).toContain('100円');
    expect(evaluatePlan(p20, at('2026-12-08T10:00'), 20, hol).kind).toBe('ok');
  });
});
import { streetViewLink } from '../src/private-parking/links';
import { bearingNear } from '../src/geo';
describe('ストリートビューのリンク（Maps URLs・APIキー不要）', () => {
  it('pano 形式で地点と向きを渡す', () => {
    const h = bearingNear([[[139.76, 35.67], [139.76, 35.68]]], [139.7601, 35.675]);
    expect(Math.round(h!)).toBe(0);
    const l = streetViewLink([139.7601, 35.675], h);
    expect(l.url).toBe('https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=35.675000%2C139.760100&heading=0&pitch=0&fov=80');
    expect(l.url).not.toContain('key=');
  });
});
import { githubIssueUrl, parseReport, reportBody, scrub, validate, type Report } from '../src/report-core';
import { applyOverrides, toRestriction } from '../src/overrides';
describe('報告フォームと修正データ', () => {
  const rep: Report = { v: 1, segment: 13, what: 'offhours', when: '12/9(水) 20:00〜21:00', shown: '駐車禁止の可能性が高い', rules: [{ kind: '駐車可', from: '20:00', to: '00:00', days: '毎日' }], limitMin: null, feeYen: null, hours: null, note: '', how: '現地', seenOn: '' };
  it('本文に機械読み取り用JSONが入り、読み戻せる', () => {
    expect(parseReport(reportBody(rep))).toEqual(rep);
    expect(githubIssueUrl('ta1ka/street-parking-mvp', rep)).toContain('/issues/new?labels=');
  });
  it('入力チェックと個人情報の削除', () => {
    expect(validate({ ...rep, segment: 0 })).toContain('区間No.を入れてください');
    expect(validate({ ...rep, rules: [], note: '' }).length).toBe(1);
    expect(scrub('連絡は a.b@example.com か 090-1234-5678')).not.toMatch(/example|5678/);
  });
  it('確認済みの修正は判定に反映、確認中は反映しない', () => {
    const f = { type: 'Feature' as const, id: 13, properties: { ...base, id: 13 }, geometry: { type: 'MultiLineString' as const, coordinates: [[[139.76, 35.67], [139.761, 35.671]]] as [number, number][][] } };
    const rs = { source: {} as never, method: '', counts: { segmentsWithRules: 0, rulesNeedingCheck: 0 }, bySegment: {} };
    const ov = { updatedAt: '2026-12-10', segments: { '13': { status: 'verified' as const, issues: [1], note: '駐車可 20:00〜24:00', rules: rep.rules, limitMin: 20, updatedAt: '2026-12-10' } } };
    const a = applyOverrides([f], rs, ov);
    expect(a.features[0].properties.limitMin).toBe(20);
    expect(restrictionAt(a.restrictions!.bySegment['13'], { dow: 2, holiday: false }, 21 * 60).state).toBe('permitted');
    const b = applyOverrides([f], rs, { ...ov, segments: { '13': { ...ov.segments['13'], status: 'reported' } } });
    expect(b.features[0].properties.limitMin).toBe(60);
    expect(toRestriction({ kind: '駐車禁止', from: '19:00', to: '24:00', days: '日曜・休日を除く' }).excl[0].dow).toBe(3);
  });
});
// @ts-expect-error JSファイル（Cloudflare Workers 用）
import worker, { sanitize, issueOf } from '../server/report-worker.js';
describe('報告の受け口（Worker）', () => {
  const rep = { v: 1, segment: 13, what: 'offhours', when: '12/9 20:00', shown: 'x', rules: [{ kind: '駐車可', from: '20:00', to: '23:50', days: '毎日' }, { kind: 'ハック', from: '1', to: '2', days: '毎日' }], limitMin: null, feeYen: null, hours: null, note: '連絡 a@b.com https://evil.example', how: '現地', seenOn: '' };
  it('不正な値を落とし、本文はサーバーで組み立てる', () => {
    const r = sanitize(rep)!;
    expect(r.rules.length).toBe(1);
    expect(r.note).not.toMatch(/a@b\.com|evil/);
    const { title, body } = issueOf(r);
    expect(title).toBe('判定の間違い: 区間No.13（時間外に停められるか）');
    expect(parseReport(body)?.segment).toBe(13);
    expect(sanitize({ ...rep, segment: 'x' })).toBeNull();
    expect(sanitize({ ...rep, rules: [], note: '' })).toBeNull();
  });
  it('許可していない送信元は拒否、正しい送信はGitHubに渡す', async () => {
    const env = { GITHUB_TOKEN: 't' };
    const bad = await worker.fetch(new Request('https://w.example', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' }), env);
    expect(bad.status).toBe(403);
    const calls: { url: string; init: RequestInit }[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ number: 7 }), { status: 201 }); }) as typeof fetch;
    try {
      const ok = await worker.fetch(new Request('https://w.example', { method: 'POST', headers: { origin: 'https://ta1ka.github.io', 'content-type': 'application/json' }, body: JSON.stringify({ report: rep }) }), env);
      expect(ok.status).toBe(201);
      expect(calls[0].url).toBe('https://api.github.com/repos/ta1ka/street-parking-mvp/issues');
      expect(String(calls[0].init.body)).not.toContain('a@b.com');
    } finally { globalThis.fetch = orig; }
  });
});

// ---------------------------------------------------------------- 駅名・住所検索
import { looksLikeAddress, matchStations, normalizeQuery, parseGsiResults, type StationData } from '../src/place-search';

describe('駅名・住所検索', () => {
  const stations = JSON.parse(fs.readFileSync('public/data/stations.json', 'utf8')) as StationData;
  const box = stations.bbox;

  it('正規化: 全角英数・空白・末尾の「駅」・ヶ', () => {
    expect(normalizeQuery(' 渋谷駅 ')).toBe('渋谷');
    expect(normalizeQuery('市ヶ谷')).toBe('市ケ谷');
    expect(normalizeQuery('銀座４丁目')).toBe('銀座4丁目');
  });

  it('「渋谷駅」で渋谷駅が先頭（乗換駅は1件にまとまる）', () => {
    const r = matchStations('渋谷駅', stations);
    expect(r[0].label).toBe('渋谷駅');
    expect(r.filter(p => p.label === '渋谷駅')).toHaveLength(1);
    expect(r[0].point[0]).toBeCloseTo(139.70, 1);
    expect(r[0].point[1]).toBeCloseTo(35.66, 1);
  });

  it('前方一致・部分一致も出す（完全一致が先）', () => {
    const r = matchStations('新宿', stations, 10).map(p => p.label);
    expect(r[0]).toBe('新宿駅');
    expect(r).toContain('新宿三丁目駅');
    expect(r).toContain('西新宿駅');
    expect(r.indexOf('新宿三丁目駅')).toBeLessThan(r.indexOf('西新宿駅'));
  });

  it('ヶ/ケの表記揺れでも見つかる', () => {
    const a = matchStations('市ヶ谷', stations).map(p => p.label);
    const b = matchStations('市ケ谷', stations).map(p => p.label);
    expect(a[0]).toBe(b[0]);
    expect(a.length).toBeGreaterThan(0);
  });

  it('空や該当なしは空配列', () => {
    expect(matchStations('', stations)).toEqual([]);
    expect(matchStations('存在しない駅名ですよ', stations)).toEqual([]);
    expect(matchStations('渋谷', null)).toEqual([]);
  });

  it('住所検索に送るかどうか（「〜駅」と1文字は送らない）', () => {
    expect(looksLikeAddress('渋谷駅')).toBe(false);
    expect(looksLikeAddress('港')).toBe(false);
    expect(looksLikeAddress('銀座4丁目')).toBe(true);
  });

  it('地名検索APIの応答: 都内だけ・重複なし・壊れた行は捨てる', () => {
    const json = [
      { geometry: { coordinates: [139.398788, 36.139694] }, properties: { title: '埼玉県熊谷市銀座四丁目', addressCode: '' } },
      { geometry: { coordinates: [139.766251, 35.671169] }, properties: { title: '東京都中央区銀座四丁目', addressCode: '' } },
      { geometry: { coordinates: [139.766251, 35.671169] }, properties: { title: '東京都中央区銀座四丁目', addressCode: '' } },
      { geometry: { coordinates: [139.72889148, 35.66033449] }, properties: { title: '六本木ヒルズ郵便局', addressCode: '13103' } },
      { geometry: { coordinates: ['x', 35] }, properties: { title: '東京都壊れた行' } },
      { properties: { title: '東京都座標なし' } },
      { geometry: { coordinates: [139.48, 34.08] }, properties: { title: '東京都三宅村', addressCode: '' } }, // 島しょ部は範囲外
    ];
    const r = parseGsiResults(json, box);
    expect(r.map(p => p.label)).toEqual(['中央区銀座四丁目', '六本木ヒルズ郵便局']);
    expect(r[0].detail).toBe('住所');
    expect(r[1].detail).toBe('地名');
    expect(parseGsiResults({ error: 'x' }, box)).toEqual([]);
  });
});
