// 公開データ（JARTIC 交通規制情報）から照合した「駐車禁止」「駐停車禁止」の判定。
// 照合は近さによる推定なので、片側規制はどちら側か判別できない。結果は「参考」として扱い、
// 規制が見つからないことを「停められる」とは表示しない。
import type { HolidayData } from './types';
import { fmtHm, toJst, type JstParts } from './time';

export interface RWindow { from: number | null; to: number | null; dow: number | null }
export interface RExcl extends RWindow { vehicle: boolean }
export interface Restriction {
  kind: '駐車禁止' | '駐停車禁止';
  key: string;
  side: 'one' | 'both' | null;
  windows: RWindow[];
  excl: RExcl[];
  vehicleExcluded: boolean;
  unknown: string | null;
  text: string | null;
}
export interface RestrictionData {
  source: { name: string; publisher: string; page: string; terms: string; dataMonth: string | null; usedOn: string | null };
  method: string;
  counts: { segmentsWithRules: number; rulesNeedingCheck: number };
  bySegment: Record<string, Restriction[]>;
}

/** 曜日の判定に使う日の種類。holiday が null なら祝日データの範囲外（判定不能） */
export interface DayType { dow: number; holiday: boolean | null }
type Tri = boolean | null;

export function dayTypeOf(t: JstParts, hol: HolidayData): DayType {
  const cov = hol.coverage;
  const inCov = !!cov && t.iso >= cov.from && t.iso <= cov.to;
  return { dow: t.dow, holiday: inCov ? hol.dates.includes(t.iso) : null };
}

// 共通コード: 1 土曜・日曜 / 2 土曜・日曜・休日 / 3 日曜・休日 / 4 土曜日 / 5 日曜日 / 6 休日
function dowMatch(code: number | null, d: DayType): Tri {
  if (code == null) return true;
  const sat = d.dow === 6, sun = d.dow === 0;
  const or = (a: boolean, h: boolean): Tri => (a ? true : h ? (d.holiday == null ? null : d.holiday) : false);
  switch (code) {
    case 1: return sat || sun;
    case 2: return or(sat || sun, true);
    case 3: return or(sun, true);
    case 4: return sat;
    case 5: return sun;
    case 6: return or(false, true);
    default: return null;
  }
}
function timeIn(w: RWindow, m: number): boolean {
  if (w.from == null || w.to == null) return true;
  if (w.from === w.to) return true;
  return w.from < w.to ? m >= w.from && m < w.to : m >= w.from || m < w.to; // 日をまたぐ（例 21:00〜1:00）
}
const and = (a: Tri, b: Tri): Tri => (a === false || b === false ? false : a == null || b == null ? null : true);
const or = (a: Tri, b: Tri): Tri => (a === true || b === true ? true : a == null || b == null ? null : false);

/** その時刻に規制がかかるか。true / false / null（判定できない） */
export function ruleActive(r: Restriction, d: DayType, minutes: number): Tri {
  if (r.unknown) return null;
  let on: Tri = false;
  for (const w of r.windows) on = or(on, and(dowMatch(w.dow, d), timeIn(w, minutes)));
  if (on !== true) return on;
  for (const x of r.excl) {
    const hit = and(dowMatch(x.dow, d), timeIn(x, minutes));
    if (hit === true) return x.vehicle ? null : false; // 車両限定の除外は普通車に当てはまるか不明
    if (hit == null) return null;
  }
  return true;
}

export type RState = 'prohibited' | 'one_side' | 'unknown' | 'clear' | 'nodata';
export interface RResult { state: RState; rules: Restriction[]; partial?: boolean }

/** 区間の規制（複数）をまとめて判定。片側規制だけが当たる場合は one_side */
export function restrictionAt(rules: Restriction[] | undefined, d: DayType, minutes: number): RResult {
  if (!rules || !rules.length) return { state: 'nodata', rules: [] };
  const hit = rules.filter(r => ruleActive(r, d, minutes) === true);
  if (hit.some(r => r.side !== 'one')) return { state: 'prohibited', rules: hit };
  if (rules.some(r => ruleActive(r, d, minutes) == null)) return { state: 'unknown', rules: rules.filter(r => ruleActive(r, d, minutes) == null) };
  if (hit.length) return { state: 'one_side', rules: hit };
  return { state: 'clear', rules: [] };
}

const RANK: Record<RState, number> = { prohibited: 4, unknown: 3, one_side: 2, clear: 1, nodata: 0 };
/** 時間帯（開始〜開始+分）の中で最も厳しい判定。10分ごとに確認し、日付をまたぐ場合も日本時間で判定 */
export function restrictionDuring(rules: Restriction[] | undefined, start: Date, durMin: number, hol: HolidayData): RResult {
  let worst: RResult = restrictionAt(rules, dayTypeOf(toJst(start), hol), toJst(start).minutes);
  for (let k = 10; k < durMin; k += 10) {
    const t = toJst(new Date(start.getTime() + k * 60000));
    const r = restrictionAt(rules, dayTypeOf(t, hol), t.minutes);
    if (RANK[r.state] > RANK[worst.state]) worst = r;
  }
  return worst;
}

/** 1日のうち [a,b) 分の範囲について、指定の日の種類での判定（10分刻みの最も厳しいもの） */
export function restrictionInRange(rules: Restriction[] | undefined, d: DayType, a: number, b: number): RResult {
  let worst: RResult = restrictionAt(rules, d, a);
  let all = worst.state === 'prohibited';
  for (let m = a + 10; m < b; m += 10) {
    const r = restrictionAt(rules, d, m);
    if (r.state !== 'prohibited') all = false;
    if (RANK[r.state] > RANK[worst.state]) worst = r;
  }
  return worst.state === 'prohibited' && !all ? { ...worst, partial: true } : worst;
}

const DOW_TEXT: Record<number, string> = { 1: '土曜・日曜', 2: '土曜・日曜・休日', 3: '日曜・休日', 4: '土曜', 5: '日曜', 6: '休日' };
function windowText(w: RWindow): string {
  const t = w.from == null || w.to == null || w.from === w.to ? '終日' : `${fmtHm(w.from)}〜${w.to <= w.from ? '翌' : ''}${fmtHm(w.to)}`;
  return w.dow != null ? `${DOW_TEXT[w.dow] ?? '曜日指定あり'}の${t}` : t;
}
/** 例: 「駐車禁止 21:00〜翌1:00（日曜・休日を除く）・片側のみ」 */
export function ruleText(r: Restriction): string {
  const notes: string[] = [];
  for (const x of r.excl) {
    if (x.vehicle) notes.push(`${x.dow != null ? DOW_TEXT[x.dow] + 'は' : ''}一部車両を除く`);
    else notes.push(`${x.dow != null ? DOW_TEXT[x.dow] : windowText(x)}を除く`);
  }
  if (r.vehicleExcluded && !r.excl.some(x => x.vehicle)) notes.push('一部車両を除く');
  if (r.unknown) notes.push(`要確認: ${r.unknown}`);
  const side = r.side === 'one' ? '・片側のみ（どちら側か不明）' : '';
  return `${r.kind} ${r.windows.map(windowText).join('、')}${notes.length ? `（${notes.join('、')}）` : ''}${side}`;
}
