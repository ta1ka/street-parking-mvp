import type { HolidayData, LngLat, SegmentFeature } from './types';
import { distanceToLines } from './geo';
import { evaluate, evaluatePlan, type Evaluation, type PlanResult } from './rules';
import type { JstParts } from './time';

export type Vehicle = 'car' | 'moto';

export interface Candidate {
  feature: SegmentFeature;
  distanceM: number;
  nearest: LngLat; // 区間上で検索地点に最も近い点（案内の目安。駐車枠の位置ではない）
  evaluation: Evaluation;
  plan: PlanResult;
}

export interface SearchOptions {
  point: LngLat;
  now: JstParts;
  holidays: HolidayData;
  excluded: ReadonlySet<number>;
  radiusM: number;
  includeClosed: boolean;
  vehicle: Vehicle;
  durationMin: number;
}



/** 検索地点から近い順に候補区間を返す（距離は区間形状への最短直線距離） */
export function search(features: SegmentFeature[], o: SearchOptions): { candidates: Candidate[]; hiddenClosed: number } {
  const out: Candidate[] = [];
  let hiddenClosed = 0;
  for (const f of features) {
    if (o.excluded.has(f.id)) continue;
    const p = f.properties;
    // 車種: 明示的に対象外（false）のものだけ除く。null（不明）は残す
    if (o.vehicle === 'car' && p.car === false) continue;
    if (o.vehicle === 'moto' && p.moto === false) continue;
    const { distanceM, nearest } = distanceToLines(o.point, f.geometry.coordinates);
    if (distanceM > o.radiusM) continue;
    const evaluation = evaluate(p, o.now, o.holidays);
    const plan = evaluatePlan(p, o.now, o.durationMin, o.holidays);
    if (!o.includeClosed && plan.kind === 'closed') { hiddenClosed++; continue; }
    out.push({ feature: f, distanceM, nearest, evaluation, plan });
  }
  out.sort((a, b) => a.distanceM - b.distanceM || a.feature.id - b.feature.id);
  return { candidates: out, hiddenClosed };
}
