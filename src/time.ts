/** 日本時間（JST, UTC+9・夏時間なし）の暦情報 */
export interface JstParts { y: number; m: number; d: number; dow: number; minutes: number; iso: string }

export function toJst(date: Date): JstParts {
  const t = new Date(date.getTime() + 9 * 3600 * 1000);
  const y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, d = t.getUTCDate();
  return {
    y, m, d, dow: t.getUTCDay(), minutes: t.getUTCHours() * 60 + t.getUTCMinutes(),
    iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
  };
}

/** "2026-12-08T10:00" を日本時間として解釈（URLの ?at= 指定用）。不正なら null */
export function parseJstLocal(s: string | null): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(s);
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)) - 9 * 3600 * 1000;
  return Number.isNaN(ms) ? null : new Date(ms);
}

export const fmtHm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
const DOW = ['日', '月', '火', '水', '木', '金', '土'];
export const fmtJst = (p: JstParts) => `${p.m}/${p.d}(${DOW[p.dow]}) ${fmtHm(p.minutes)}`;
