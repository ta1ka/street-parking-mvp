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
