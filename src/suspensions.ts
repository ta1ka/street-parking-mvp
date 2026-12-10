// 工事休止（警視庁の公表資料を位置で照合した参考情報、public/data/suspensions.json）。
// 公表資料には区間No.が無いので「この区間の近くのメーターが工事で休止する可能性」として出し、判定（停められる等）は変えない。

export interface SuspensionWork { id: string; name: string; pdf: string; periodText: string; from: string; toApprox: string }
export interface SuspensionHit { w: string; a: string; police: string; route: number | null; n: number; d: number }
export interface SuspensionData {
  source: { name: string; page: string; pageUpdated: string; transcribedOn: string; method: string; notCovered: string };
  works: SuspensionWork[];
  counts: { sites: number; matchedSites: number; segments: number; unmatched: number };
  segments: Record<string, SuspensionHit[]>;
}
export interface ActiveSuspension { work: SuspensionWork; hit: SuspensionHit; phase: 'during' | 'soon' }

/** 公表期間の前後にこれだけ余裕を持たせて表示する（「期間は前後する場合がある」ため） */
export const MARGIN_DAYS = 7;

const dayNum = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };

/** 指定日（日本時間の YYYY-MM-DD）に表示すべき工事休止。期間の前（MARGIN_DAYS 以内）は 'soon'、期間中と終了予定の直後は 'during' */
export function activeSuspensions(data: SuspensionData | null, segmentId: number, ymd: string): ActiveSuspension[] {
  const hits = data?.segments[String(segmentId)];
  if (!hits?.length) return [];
  const today = dayNum(ymd);
  const out: ActiveSuspension[] = [];
  for (const hit of hits) {
    const work = data!.works.find(w => w.id === hit.w);
    if (!work) continue;
    const from = dayNum(work.from), to = dayNum(work.toApprox);
    if (today < from - MARGIN_DAYS || today > to + MARGIN_DAYS) continue;
    out.push({ work, hit, phase: today < from ? 'soon' : 'during' });
  }
  return out;
}

/** 読み込んだデータ（画面側から参照する。読み込み前・失敗時は null） */
export const suspensionStore: { data: SuspensionData | null } = { data: null };

export async function loadSuspensions(): Promise<SuspensionData | null> {
  try {
    const r = await fetch('data/suspensions.json');
    suspensionStore.data = r.ok ? await r.json() : null;
  } catch { suspensionStore.data = null; }
  return suspensionStore.data;
}
