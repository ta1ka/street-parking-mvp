// 駐車タイマー（「ここに停めた」から最大時間までの残り）。計算・保存・カレンダー登録用ファイルの生成。
// 保存するのは区間No.・停めた時刻・期限・区間上の点だけで、この端末のブラウザの中だけに置く（送信しない）。
import type { LngLat } from './types';
import { toJst } from './time';

export interface ParkingTimer {
  segmentId: number;
  startMs: number;
  deadlineMs: number;          // 期限: 最大時間の終わりと、メーター時間の終わりの早い方
  limitMin: number;
  limitKnown: boolean;         // false = 最大時間がデータに無く、指定した「停めたい時間」で代用
  meterEndMs: number | null;   // 最大時間より前にメーター時間が終わる場合、その時刻（＝期限）
  point: LngLat;               // 区間上の点（車の場所の目安）
}
export type TimerPhase = 'ok' | 'soon' | 'over';
export const SOON_MIN = 10;
export const STORAGE_KEY = 'sp-parking-timer';
/** 期限からこれだけ過ぎたタイマーは、次に開いたときに捨てる */
const STALE_MS = 12 * 3600_000;

/**
 * 停めた時刻と区間の条件から期限を求める。メーター時間が先に終わるときは、それ以降は駐車禁止の場合があるので
 * メーター時間の終わりを期限にする（安全側）。
 */
export function createTimer(o: { segmentId: number; startMs: number; limitMin: number | null; fallbackMin: number; hours: [number, number] | null; point: LngLat }): ParkingTimer {
  const limitKnown = o.limitMin != null;
  const limitMin = o.limitMin ?? o.fallbackMin;
  const limitEndMs = o.startMs + limitMin * 60_000;
  let meterEndMs: number | null = null;
  if (o.hours) {
    const j = toJst(new Date(o.startMs));
    const midnight = o.startMs - j.minutes * 60_000 - (o.startMs % 60_000);
    const end = midnight + o.hours[1] * 60_000;
    if (j.minutes >= o.hours[0] && j.minutes < o.hours[1] && end < limitEndMs) meterEndMs = end;
  }
  const deadlineMs = meterEndMs ?? limitEndMs;
  return { segmentId: o.segmentId, startMs: o.startMs, deadlineMs, limitMin, limitKnown, meterEndMs, point: o.point };
}

/** 残り時間（分、切り上げ）と段階。期限を過ぎると leftMin は負（超過分） */
export function timerStatus(t: ParkingTimer, nowMs: number): { leftMin: number; phase: TimerPhase } {
  const leftMs = t.deadlineMs - nowMs;
  const leftMin = leftMs >= 0 ? Math.ceil(leftMs / 60_000) : -Math.ceil(-leftMs / 60_000);
  return { leftMin, phase: leftMs <= 0 ? 'over' : leftMin <= SOON_MIN ? 'soon' : 'ok' };
}

export function saveTimer(t: ParkingTimer | null, store: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  try { if (t) store.setItem(STORAGE_KEY, JSON.stringify(t)); else store.removeItem(STORAGE_KEY); } catch { /* 保存できない端末では、開いている間だけ使う */ }
}
export function loadTimer(nowMs: number, store: Pick<Storage, 'getItem' | 'removeItem'> = localStorage): ParkingTimer | null {
  try {
    const t = JSON.parse(store.getItem(STORAGE_KEY) ?? 'null') as ParkingTimer | null;
    if (!t || typeof t.deadlineMs !== 'number' || !Array.isArray(t.point)) return null;
    if (nowMs - t.deadlineMs > STALE_MS) { store.removeItem(STORAGE_KEY); return null; }
    return t;
  } catch { return null; }
}

const icsTime = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** カレンダーに登録するファイル（.ics）。期限の時刻に予定を置き、10分前と期限に通知する */
export function timerIcs(t: ParkingTimer, nowMs: number): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//street-parking-mvp//parking-timer//JA', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:parking-${t.segmentId}-${t.startMs}@street-parking-mvp`,
    `DTSTAMP:${icsTime(nowMs)}`,
    `DTSTART:${icsTime(t.deadlineMs)}`,
    `DTEND:${icsTime(t.deadlineMs + 5 * 60_000)}`,
    `SUMMARY:路上パーキングの最大時間（No.${t.segmentId}）`,
    `DESCRIPTION:${t.meterEndMs ? 'メーター時間の終わり。それ以降は駐車禁止の場合があります' : `停めた時刻から${t.limitMin}分。延長はできません`}。現地の標識の時間を優先してください。`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:最大時間まで残り10分', 'TRIGGER:-PT10M', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:最大時間です', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}
