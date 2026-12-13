// 判定結果の見せ方（区間の色・バッジ）。メーター時間外・対象外の日は、公開データの駐車規制を重ねる
import type { SegmentFeature } from '../types';
import type { PlanKind, PlanResult } from '../rules';
import { restrictionDuring, ruleText, type RResult } from '../restrictions';
import { nowDate, state } from './state';

export type ShownPlan = PlanResult & { prohibited?: boolean; permitted?: boolean };
const PLAN_STATUS: Record<PlanKind, string> = { ok: 'open', over_limit: 'partial', runs_past_close: 'partial', closed: 'closed_time', unknown: 'unknown' };
const PLAN_BADGE: Record<PlanKind, string> = { ok: 'open', over_limit: 'partial', runs_past_close: 'partial', closed: 'closed_time', unknown: 'unknown' };

/** 指定の時間帯について、公開データの規制判定（メーター時間外のときのみ意味がある） */
export function restrictionState(f: SegmentFeature): RResult['state'] | null {
  if (!state.restrictions) return null;
  return restrictionDuring(state.restrictions.bySegment[String(f.id)], nowDate(), state.durationMin, state.holidays).state;
}
/** 推測で「停められる」とは言わない */
export function planWithRestriction(plan: PlanResult, f: SegmentFeature): ShownPlan {
  if (plan.kind !== 'closed') return plan;
  if (!state.restrictions) return plan;
  const r = restrictionDuring(state.restrictions.bySegment[String(f.id)], nowDate(), state.durationMin, state.holidays);
  const rules = r.rules.map(ruleText).join(' ／ ');
  const part = r.partial ? 'を含みます' : 'です';
  switch (r.state) {
    case 'prohibited':
      return { ...plan, prohibited: true, headline: `${r.rules.some(x => x.kind === '駐停車禁止') ? '駐停車禁止' : '駐車禁止'}の時間帯${part}`, note: `公開データ: ${rules}。現地の標識も確認してください` };
    case 'likely_prohibited':
      return { ...plan, prohibited: true, headline: `駐車禁止の可能性が高い時間帯${part}`, note: `公開データでは、この区間で駐車できるのは「${rules}」の時間だけです。標識を確認してください` };
    case 'permitted':
      return { ...plan, permitted: true, fee: '手数料なし', headline: '駐車可の時間帯です（公開データ）', note: `メーター時間外です。公開データ: ${rules}。空き状況は不明。必ず標識で確認してください` };
    case 'one_side':
      return { ...plan, headline: '時間外・道路の片側に駐車禁止あり（標識を確認）', note: `${rules}。公開データではどちら側か判別できません` };
    case 'unknown':
      if (r.reason) return { ...plan, headline: '時間外・駐車できるか不明（標識を確認）', note: `${r.reason}。公開データ: ${rules}` };
      return { ...plan, note: `${plan.note}。公開データの規制は自動判定できません（${rules}）` };
    case 'clear':
      return { ...plan, headline: '時間外・公開データでは駐車禁止の規制なし（標識を確認）', note: '交差点付近など法令による駐車禁止や、データに無い規制があり得ます。停められることを保証するものではありません' };
    default:
      return { ...plan, note: `${plan.note}。公開データではこの区間の駐車規制を照合できませんでした` };
  }
}
export const planClass = (p: ShownPlan) => (p.prohibited ? 'prohibited' : p.permitted ? 'permitted' : PLAN_BADGE[p.kind]);
/** 地図の線の色分け。メーター時間外は公開データで 駐車可＝青、駐（停）車禁止＝濃い灰色 */
export function mapStatus(f: SegmentFeature, kind: PlanKind): string {
  if (kind !== 'closed') return PLAN_STATUS[kind];
  const r = restrictionState(f);
  if (r === 'permitted') return 'permitted';
  if (r === 'prohibited' || r === 'likely_prohibited') return 'prohibited';
  return PLAN_STATUS[kind];
}
