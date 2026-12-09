// 利用者の報告をもとにした修正データ（public/data/overrides.json）。
// status: 'verified' … 確認して反映した修正（公開データより優先）
//         'reported' … 報告はあるが未確認（判定は変えず、カードに注記だけ出す）
import type { SegmentFeature } from './types';
import type { Restriction, RestrictionData } from './restrictions';
import type { DayRule, ReportedRule } from './report-core';

export interface SegmentOverride {
  status: 'verified' | 'reported';
  issues: number[];          // 元になった報告（GitHub Issue 番号）
  note: string;              // カードに出す説明
  rules?: ReportedRule[];    // 時間外の駐車可・駐車禁止（verified のとき、公開データの照合結果を置き換える）
  limitMin?: number;
  feeYen?: number;
  hours?: [string, string];
  updatedAt: string;
}
export interface OverrideData { updatedAt: string | null; segments: Record<string, SegmentOverride> }

const toMin = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/** 報告フォームの時間帯 → アプリの規制形式 */
export function toRestriction(r: ReportedRule): Restriction {
  const w = { from: toMin(r.from), to: r.to === '24:00' || r.to === '00:00' && r.from !== '00:00' ? 1440 : toMin(r.to), dow: null as number | null };
  const excl: Restriction['excl'] = [];
  const DAY: Record<DayRule, () => void> = {
    '毎日': () => {},
    '平日': () => { excl.push({ from: null, to: null, dow: 2, vehicle: false }); },
    '日曜・休日を除く': () => { excl.push({ from: null, to: null, dow: 3, vehicle: false }); },
    '日曜・休日': () => { w.dow = 3; },
    '土曜・日曜・休日': () => { w.dow = 2; },
  };
  DAY[r.days]();
  return { kind: r.kind, side: 'both', windows: [w], excl, vehicleExcluded: false, unknown: null, text: '利用者の報告で修正' };
}

/** 修正データを区間・規制データに適用する（verified のみ）。元データは変更しない */
export function applyOverrides(features: SegmentFeature[], rs: RestrictionData | null, ov: OverrideData | null): { features: SegmentFeature[]; restrictions: RestrictionData | null } {
  if (!ov) return { features, restrictions: rs };
  const bySegment = rs ? { ...rs.bySegment } : {};
  const out = features.map(f => {
    const o = ov.segments[String(f.id)];
    if (!o || o.status !== 'verified') return f;
    if (o.rules?.length) bySegment[String(f.id)] = o.rules.map(toRestriction);
    const p = { ...f.properties };
    if (o.limitMin != null) p.limitMin = o.limitMin;
    if (o.feeYen != null) p.feeYen = o.feeYen;
    if (o.hours) { p.hours = [toMin(o.hours[0]), toMin(o.hours[1])]; p.hoursText = `${o.hours[0]}-${o.hours[1]}`; }
    return { ...f, properties: p };
  });
  return { features: out, restrictions: rs ? { ...rs, bySegment } : rs };
}
