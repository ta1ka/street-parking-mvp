// 報告フォームの内容 → 報告データ（人が読む本文＋機械で読めるJSON）。送信手段とは切り離してある。
export type RuleKind = '駐車可' | '駐車禁止' | '駐停車禁止';
export type DayRule = '毎日' | '平日' | '日曜・休日を除く' | '日曜・休日' | '土曜・日曜・休日';
export interface ReportedRule { kind: RuleKind; from: string; to: string; days: DayRule }
export type What = 'offhours' | 'limit' | 'fee' | 'hours' | 'location' | 'other';
export interface Report {
  v: 1;
  segment: number;
  what: What;
  when: string;
  shown: string;
  rules: ReportedRule[];
  limitMin: number | null;
  feeYen: number | null;
  hours: [string, string] | null;
  note: string;
  how: string;
  seenOn: string;
}

export const WHAT_LABEL: Record<What, string> = {
  offhours: '時間外に停められるか', limit: '最大時間', fee: '料金', hours: 'メーターの利用時間', location: '場所・区間がない', other: 'その他',
};

/** 本文に紛れ込みやすい個人情報らしき文字列（メール・電話番号）を伏せる */
export function scrub(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '［メールアドレスは削除しました］')
    .replace(/0\d{1,4}-?\d{1,4}-?\d{3,4}/g, '［電話番号は削除しました］')
    .slice(0, 1000);
}

export function validate(r: Report): string[] {
  const e: string[] = [];
  if (!Number.isInteger(r.segment) || r.segment <= 0) e.push('区間No.を入れてください');
  if (r.what === 'offhours' && !r.rules.length && !r.note.trim()) e.push('標識の時間帯か、補足を入れてください');
  if (r.what === 'offhours') r.rules.forEach((x, i) => { if (!/^\d{2}:\d{2}$/.test(x.from) || !/^\d{2}:\d{2}$/.test(x.to)) e.push(`${i + 1}行目の時刻を入れてください`); });
  if (r.what === 'limit' && r.limitMin == null && !r.note.trim()) e.push('最大時間か補足を入れてください');
  if (r.what === 'fee' && r.feeYen == null && !r.note.trim()) e.push('料金か補足を入れてください');
  if (r.what === 'hours' && !r.hours && !r.note.trim()) e.push('利用時間か補足を入れてください');
  if ((r.what === 'location' || r.what === 'other') && !r.note.trim()) e.push('補足に内容を書いてください');
  return e;
}

export function reportTitle(r: Report): string { return `判定の間違い: 区間No.${r.segment}（${WHAT_LABEL[r.what]}）`; }

export function reportBody(r: Report): string {
  const L: string[] = [`区間: No.${r.segment}`, `違う内容: ${WHAT_LABEL[r.what]}`];
  if (r.when) L.push(`確認した時間帯: ${r.when}`);
  if (r.shown) L.push(`アプリの表示: ${r.shown}`);
  if (r.rules.length) L.push(`標識: ${r.rules.map(x => `${x.kind} ${x.from}〜${x.to}（${x.days}）`).join(' ／ ')}`);
  if (r.limitMin != null) L.push(`最大時間: ${r.limitMin}分`);
  if (r.feeYen != null) L.push(`料金: ${r.feeYen}円`);
  if (r.hours) L.push(`利用時間: ${r.hours[0]}〜${r.hours[1]}`);
  if (r.note) L.push(`補足: ${r.note}`);
  L.push(`確認方法: ${r.how}${r.seenOn ? `（${r.seenOn}）` : ''}`, '', '<!-- 機械読み取り用（編集しないでください） -->', '```json', JSON.stringify(r), '```');
  return L.join('\n');
}

export function githubIssueUrl(repo: string, r: Report): string {
  return `https://github.com/${repo}/issues/new?labels=${encodeURIComponent('判定の間違い')}&title=${encodeURIComponent(reportTitle(r))}&body=${encodeURIComponent(reportBody(r))}`;
}

/** 本文の ```json ブロックから報告を取り出す（定期確認で使う） */
export function parseReport(body: string): Report | null {
  const m = body.match(/```json\s*([\s\S]*?)```/);
  if (!m) return null;
  try { const o = JSON.parse(m[1]); return o && o.v === 1 && Number.isInteger(o.segment) ? o as Report : null; } catch { return null; }
}
