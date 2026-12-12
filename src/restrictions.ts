// 公開データ（JARTIC 交通規制情報）から照合した「駐車禁止」「駐停車禁止」の判定。
// 照合は近さによる推定なので、片側規制はどちら側か判別できない。結果は「参考」として扱い、
// 規制が見つからないことを「停められる」とは表示しない。
import type { HolidayData } from './types';
import { fmtHm, toJst, type JstParts } from './time';

export interface RWindow { from: number | null; to: number | null; dow: number | null }
export interface RExcl extends RWindow { vehicle: boolean }
export interface Restriction {
  kind: '駐車禁止' | '駐停車禁止' | '駐車可';
  side: 'one' | 'both' | null;
  sideSpec?: string | null;
  vehicleLimited?: boolean;
  loose?: boolean; // 位置のずれが大きい照合（30m以内）
  windows: RWindow[];
  excl: RExcl[];
  vehicleExcluded: boolean;
  unknown: string | null;
  text: string | null;
}
export interface RestrictionData {
  source: { name: string; publisher: string; page: string; terms: string; dataMonth: string | null; usedOn: string | null };
  method: string;
  counts: { segmentsWithRules: number; segmentsWithPermit?: number; segmentsWithProhibition?: number; rulesNeedingCheck: number };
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

export type RState = 'permitted' | 'prohibited' | 'likely_prohibited' | 'one_side' | 'unknown' | 'clear' | 'nodata';
export interface RResult { state: RState; rules: Restriction[]; partial?: boolean; reason?: string }

/**
 * 駐車可が「0:00〜朝」だけで、前日夜の分（例 19:00〜24:00）が無い指定。
 * 夜から朝まで続く標識（例 19-9）を0時で切って登録した可能性があり、夕方〜24時は公開データだけでは判断できない。
 */
export const NIGHT_GAP_REASON = '公開データの駐車可は0時からのため、この時間は判断できません（標識を確認）';
function midnightOnlyPermit(r: Restriction): boolean {
  if (r.kind !== '駐車可' || r.unknown) return false;
  const ws = r.windows.filter(w => w.from != null && w.to != null);
  return ws.some(w => w.from === 0 && w.to! < 720) && !ws.some(w => w.to === 1440 || w.to! <= w.from! || w.to === 0);
}


/**
 * 区間の規制（複数）をまとめて判定する。
 * - 駐車可（パーキング設置の区間に付く「駐（停）車可」）は駐車禁止の例外なので、駐車禁止より優先する。
 *   ただし駐停車禁止（通学路の時間帯など）が当たる場合はそちらを優先する。
 * - 駐車可の指定があるのにその時間に当たらない → 駐車可の時間外（＝駐車禁止の可能性が高い）。
 * - 片側だけの駐車禁止は、どちら側か判別できないので one_side。
 */
export function restrictionAt(rules: Restriction[] | undefined, d: DayType, minutes: number): RResult {
  if (!rules || !rules.length) return { state: 'nodata', rules: [] };
  const act = rules.map(r => ({ r, a: ruleActive(r, d, minutes) }));
  const permits = act.filter(x => x.r.kind === '駐車可'), pros = act.filter(x => x.r.kind !== '駐車可');
  const stopBan = pros.filter(x => x.a === true && x.r.kind === '駐停車禁止' && x.r.side !== 'one');
  if (stopBan.length) return { state: 'prohibited', rules: stopBan.map(x => x.r) };
  const pOn = permits.filter(x => x.a === true);
  if (pOn.length) return { state: 'permitted', rules: pOn.map(x => x.r) };
  const proOn = pros.filter(x => x.a === true && x.r.side !== 'one');
  if (proOn.length) return { state: 'prohibited', rules: proOn.map(x => x.r) };
  const unk = act.filter(x => x.a == null);
  if (unk.length) return { state: 'unknown', rules: unk.map(x => x.r) };
  if (permits.length) {
    if (minutes >= 720 && permits.every(x => midnightOnlyPermit(x.r))) return { state: 'unknown', rules: permits.map(x => x.r), reason: NIGHT_GAP_REASON };
    return { state: 'likely_prohibited', rules: permits.map(x => x.r) };
  }
  const one = pros.filter(x => x.a === true);
  if (one.length) return { state: 'one_side', rules: one.map(x => x.r) };
  return { state: 'clear', rules: [] };
}

const RANK: Record<RState, number> = { prohibited: 6, likely_prohibited: 5, unknown: 4, one_side: 3, clear: 2, permitted: 1, nodata: 0 };
/** 時間帯（開始〜開始+分）の中で最も厳しい判定。10分ごとに確認し、日付をまたぐ場合も日本時間で判定 */
export function restrictionDuring(rules: Restriction[] | undefined, start: Date, durMin: number, hol: HolidayData): RResult {
  const t0 = toJst(start);
  let worst: RResult = restrictionAt(rules, dayTypeOf(t0, hol), t0.minutes);
  let mixed = false;
  for (let k = 10; k < durMin; k += 10) {
    const t = toJst(new Date(start.getTime() + k * 60000));
    const r = restrictionAt(rules, dayTypeOf(t, hol), t.minutes);
    if (r.state !== worst.state) mixed = true;
    if (RANK[r.state] > RANK[worst.state]) worst = r;
  }
  return mixed ? { ...worst, partial: true } : worst;
}

export interface RSpan extends RResult { from: number; to: number }
/** 1日のうち [a,b) 分を、判定が変わるところで区切る（10分刻み） */
export function restrictionSpans(rules: Restriction[] | undefined, d: DayType, a: number, b: number): RSpan[] {
  const out: RSpan[] = [];
  for (let m = a; m < b; m += 10) {
    const r = restrictionAt(rules, d, m);
    const last = out[out.length - 1];
    if (last && last.state === r.state && last.rules.map(x => ruleText(x)).join() === r.rules.map(x => ruleText(x)).join()) last.to = Math.min(m + 10, b);
    else out.push({ ...r, from: m, to: Math.min(m + 10, b) });
  }
  return out;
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
  if (r.vehicleLimited) notes.push('一部車両のみの指定あり');
  if (r.loose) notes.push('位置のずれ大・参考');
  const side = r.side === 'one' && r.kind !== '駐車可' ? '・片側のみ（どちら側か不明）' : '';
  return `${r.kind} ${r.windows.map(windowText).join('、')}${notes.length ? `（${notes.join('、')}）` : ''}${side}`;
}
