import type { HolidayData, SegmentProps } from './types';
import { fmtHm, type JstParts } from './time';

export type AvailStatus = 'open' | 'closed_time' | 'closed_day' | 'unknown';

export interface Evaluation {
  status: AvailStatus;
  label: string;          // バッジ表示
  detail: string;         // 補足（1行）
  minutesLeft: number | null; // 利用時間終了までの分（open のときのみ）
}

/**
 * 公式データの利用条件から「案内上の利用時間内か」を日本時間で判定する。
 * 空車かどうかは判定しない（満空データは無い）。判定できない要素があれば unknown（要確認）。
 */
export function evaluate(p: SegmentProps, now: JstParts, hol: HolidayData): Evaluation {
  const unknown = (detail: string): Evaluation => ({ status: 'unknown', label: '要確認', detail, minutesLeft: null });
  const closedDay = (detail: string): Evaluation => ({ status: 'closed_day', label: '本日は利用対象外', detail: `${detail}。現地の標識を確認してください`, minutesLeft: null });

  if (p.r1 === 'UNKNOWN') return unknown(`制限事項「${p.r1Text}」を自動判定できません`);
  if (p.r2 === 'UNKNOWN') return unknown(`制限事項「${p.r2Text}」を自動判定できません`);

  if (p.r2 === 'JAN1_3' && now.m === 1 && now.d <= 3) return closedDay('1月1日〜3日は利用できない区間');

  if (p.r1 === 'SAT_SUN_HOL' && now.dow === 6) return closedDay('土曜日は利用できない区間');
  if (p.r1 === 'SUN_HOL' || p.r1 === 'SAT_SUN_HOL') {
    if (now.dow === 0) return closedDay('日曜日は利用できない区間');
    const cov = hol.coverage;
    if (!cov || now.iso < cov.from || now.iso > cov.to) return unknown('祝日データの範囲外の日付のため休日か判定できません');
    if (hol.dates.includes(now.iso)) return closedDay('休日（祝日等）は利用できない区間');
  }

  if (!p.hours) return unknown(p.hoursText ? `利用時間「${p.hoursText}」を解釈できません` : '利用時間のデータがありません');
  const [s, e] = p.hours;
  if (now.minutes < s) return { status: 'closed_time', label: '利用時間外', detail: `${fmtHm(s)}から利用時間。時間外は駐車禁止の場合があります`, minutesLeft: null };
  if (now.minutes >= e) return { status: 'closed_time', label: '利用時間外', detail: `本日の利用時間（〜${fmtHm(e)}）は終了。時間外は駐車禁止の場合があります`, minutesLeft: null };
  const left = e - now.minutes;
  const short = p.limitMin != null && left < p.limitMin;
  return {
    status: 'open',
    label: '案内上の利用時間内',
    detail: short ? `利用時間終了まであと${left}分（制限時間より短い）` : `利用時間は${fmtHm(e)}まで`,
    minutesLeft: left,
  };
}

export type PlanKind = 'ok' | 'over_limit' | 'runs_past_close' | 'closed' | 'unknown';
export interface PlanResult {
  kind: PlanKind;
  headline: string; // 例: 「停められます（案内上）」
  fee: string;      // 例: 「300円」
  note: string;
}

const feeText = (p: SegmentProps) => (p.feeYen == null ? '料金不明（標識で確認）' : `${p.feeYen.toLocaleString()}円`);

/**
 * 「開始時刻から○分停めたい」に対する判定（案内上。空き状況は含まない）。
 * 時間外・利用対象外の日は「無料」とは言わず、標識の確認を促す。
 */
export function evaluatePlan(p: SegmentProps, start: JstParts, durMin: number, hol: HolidayData): PlanResult {
  const ev = evaluate(p, start, hol);
  if (ev.status === 'unknown') return { kind: 'unknown', headline: '要確認', fee: feeText(p), note: ev.detail };
  if (ev.status === 'closed_day') {
    return { kind: 'closed', headline: '利用対象外の日（標識を確認）', fee: '—', note: `${ev.detail}。メーター等は使えず、駐車禁止の場合があります` };
  }
  if (ev.status === 'closed_time') {
    return { kind: 'closed', headline: '時間外（標識を確認）', fee: '—', note: `${ev.detail}。無料で停められるという意味ではありません` };
  }
  const left = ev.minutesLeft ?? 0;
  const end = start.minutes + left;
  if (p.limitMin == null) {
    return { kind: 'unknown', headline: '利用時間内（最大時間は要確認）', fee: feeText(p), note: '最大駐車時間のデータがありません。標識で確認してください' };
  }
  if (durMin > p.limitMin) {
    return { kind: 'over_limit', headline: `最大${p.limitMin}分まで（${durMin}分は不可）`, fee: `${feeText(p)}（${p.limitMin}分まで）`, note: '延長できません。長く停めるならコインパーキングを検討してください' };
  }
  if (durMin > left) {
    return { kind: 'runs_past_close', headline: `${fmtHm(end)}で利用時間終了`, fee: feeText(p), note: `使えるのは${left}分です。終了後は駐車禁止の場合があります` };
  }
  return { kind: 'ok', headline: '停められます（案内上）', fee: feeText(p), note: `最大${p.limitMin}分・延長不可。空き状況は不明です` };
}
