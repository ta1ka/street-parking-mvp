import type { Availability, PrivateParkingLot } from './types';

/** これより古い満空情報は「不明」に落とす（分） */
export const MAX_AGE_MIN = 15;

/**
 * 取得元の値を安全側に正規化する。
 * - 更新時刻が無い／古い／未来すぎる → 不明
 * - 想定外の値 → 不明
 * 古いデータや取得失敗を「空車」にしないための唯一の入口。
 */
export function normalizeAvailability(raw: unknown, updatedAt: string | null, now: Date, maxAgeMin = MAX_AGE_MIN): Availability {
  const v: Availability = raw === 'vacant' ? 'vacant' : raw === 'full' ? 'full' : 'unknown';
  if (v === 'unknown') return v;
  if (!updatedAt) return 'unknown';
  const t = Date.parse(updatedAt);
  if (Number.isNaN(t)) return 'unknown';
  const ageMin = (now.getTime() - t) / 60000;
  if (ageMin > maxAgeMin || ageMin < -5) return 'unknown';
  return v;
}

export function normalizeLot(lot: PrivateParkingLot, now: Date): PrivateParkingLot {
  return { ...lot, availability: normalizeAvailability(lot.availability, lot.updatedAt, now) };
}

export const AVAILABILITY_LABEL: Record<Availability, string> = { vacant: '空車', full: '満車', unknown: '不明' };
