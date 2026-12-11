import './style.css';
import './report.css';
import './analytics'; // 利用状況の計測（設定したときだけ。Cookie なし）
import { githubIssueUrl, reportBody, reportTitle, scrub, validate, type DayRule, type Report, type ReportedRule, type RuleKind, type What } from './report-core';
import { REPORT_REPO } from './private-parking/links';

// 送信先: VITE_REPORT_ENDPOINT（登録不要で受け付けるサーバー）があればそこへPOST、
// なければ GitHub の報告画面を下書き入りで開く（送信にはGitHubアカウントが必要）。
const ENDPOINT = (import.meta.env.VITE_REPORT_ENDPOINT as string | undefined) || '';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('report-form');
const q = new URLSearchParams(location.search);
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

($('f-seg') as HTMLInputElement).value = q.get('seg') ?? '';
($('f-when') as HTMLInputElement).value = q.get('when') ?? '';
($('f-shown') as HTMLInputElement).value = q.get('shown') ?? '';
$('rp-route').textContent = ENDPOINT
  ? '「報告する」を押すと送信されます（登録不要）。'
  : '「報告する」を押すと、内容が入った GitHub の報告画面が開きます。最後に GitHub で「Submit new issue」を押すと届きます（GitHubアカウントが必要です）。';

// 区間情報（料金・最大・利用時間）を表示して、No.の打ち間違いに気づけるようにする
let segs: Map<number, { feeYen: number | null; limitMin: number | null; hoursText: string | null }> = new Map();
fetch('data/segments.geojson').then(r => r.json()).then(g => {
  segs = new Map(g.features.map((f: { properties: { id: number; feeYen: number | null; limitMin: number | null; hoursText: string | null } }) => [f.properties.id, f.properties]));
  showSeg();
}).catch(() => {});
function showSeg() {
  const id = Number(($('f-seg') as HTMLInputElement).value);
  const p = segs.get(id);
  $('f-seg-info').textContent = !id ? '' : p ? `アプリのデータ: ${p.feeYen ?? '?'}円／最大${p.limitMin ?? '?'}分・利用時間 ${p.hoursText ?? '不明'}` : 'この番号の区間は見つかりません';
}
$('f-seg').addEventListener('input', showSeg);

// 「何が違う？」で入力欄を切り替え
const groups: Record<string, string> = { offhours: 'g-offhours', limit: 'g-limit', fee: 'g-fee', hours: 'g-hours' };
function syncWhat() {
  const what = (form.elements.namedItem('what') as RadioNodeList).value;
  Object.entries(groups).forEach(([k, id]) => { $(id).hidden = k !== what; });
}
form.addEventListener('change', e => { if ((e.target as HTMLInputElement).name === 'what') syncWhat(); });

// 標識の時間帯の行
const KINDS: RuleKind[] = ['駐車禁止', '駐車可', '駐停車禁止'];
const DAYS: DayRule[] = ['毎日', '平日', '日曜・休日を除く', '日曜・休日', '土曜・日曜・休日'];
function addRule(r: Partial<ReportedRule> = {}) {
  const row = document.createElement('div');
  row.className = 'rp-rule';
  row.innerHTML = `
    <select class="k" aria-label="種類">${KINDS.map(k => `<option${k === r.kind ? ' selected' : ''}>${k}</option>`).join('')}</select>
    <span class="tt"><input class="f" type="time" step="600" aria-label="開始" value="${esc(r.from ?? '')}" />〜<input class="t" type="time" step="600" aria-label="終了" value="${esc(r.to ?? '')}" /></span>
    <select class="d" aria-label="曜日">${DAYS.map(d => `<option${d === r.days ? ' selected' : ''}>${d}</option>`).join('')}</select>
    <button type="button" class="x" aria-label="この行を削除">×</button>`;
  row.querySelector('.x')!.addEventListener('click', () => row.remove());
  $('rules').appendChild(row);
}
$('add-rule').addEventListener('click', () => addRule());
addRule();
syncWhat();

function collect(): Report {
  const fd = new FormData(form);
  const s = (k: string) => String(fd.get(k) ?? '').trim();
  const n = (k: string) => (/^\d+$/.test(s(k)) ? Number(s(k)) : null);
  const what = s('what') as What;
  const rules: ReportedRule[] = what !== 'offhours' ? [] : [...$('rules').querySelectorAll<HTMLElement>('.rp-rule')].map(row => ({
    kind: (row.querySelector('.k') as HTMLSelectElement).value as RuleKind,
    from: (row.querySelector('.f') as HTMLInputElement).value,
    to: (row.querySelector('.t') as HTMLInputElement).value,
    days: (row.querySelector('.d') as HTMLSelectElement).value as DayRule,
  })).filter(x => x.from || x.to);
  return {
    v: 1, segment: Number(s('segment')), what, when: scrub(s('when')), shown: scrub(s('shown')), rules,
    limitMin: what === 'limit' ? n('limit') : null,
    feeYen: what === 'fee' ? n('fee') : null,
    hours: what === 'hours' && s('hoursFrom') && s('hoursTo') ? [s('hoursFrom'), s('hoursTo')] : null,
    note: scrub(s('note')), how: s('how'), seenOn: s('seenOn'),
  };
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const r = collect();
  const errs = validate(r);
  const out = $('rp-result');
  out.hidden = false;
  if (errs.length) { out.className = 'rp-result err'; out.textContent = errs.join('／'); return; }
  if (ENDPOINT) {
    out.className = 'rp-result'; out.textContent = '送信中…';
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: reportTitle(r), body: reportBody(r), report: r }) });
      if (!res.ok) throw new Error(String(res.status));
      out.className = 'rp-result ok'; out.textContent = '報告を受け付けました。ありがとうございます。内容を確認してデータを直します。';
      form.querySelector<HTMLButtonElement>('.rp-submit')!.disabled = true;
    } catch (err) {
      out.className = 'rp-result err'; out.textContent = `送信できませんでした（${(err as Error).message}）。時間をおいて試してください。`;
    }
    return;
  }
  window.open(githubIssueUrl(REPORT_REPO, r), '_blank', 'noopener');
  out.className = 'rp-result ok';
  out.textContent = 'GitHub の報告画面を開きました。そちらで「Submit new issue」を押すと届きます。';
});
