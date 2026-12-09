// 報告フォームの受け口（Cloudflare Workers・無料プランで動く1ファイル）。
// 利用者は登録不要で送れ、届いた報告は GitHub Issue（タイトル「判定の間違い: …」）になる。
//
// 設定（Cloudflare のダッシュボード → この Worker → 設定 → 変数とシークレット）:
//   GITHUB_TOKEN  … シークレット。GitHub の fine-grained token（対象: ta1ka/street-parking-mvp だけ、権限: Issues = Read and write）
//   REPO          … 任意。既定 ta1ka/street-parking-mvp
//   ALLOWED_ORIGIN… 任意。既定 https://ta1ka.github.io
//
// 受け取るのは報告フォームが作る JSON だけ。本文はこの Worker で組み立て直す（送られてきた文章をそのまま信用しない）。
// 送信者のIPアドレスなどは Issue に書かない。

const KINDS = ['駐車可', '駐車禁止', '駐停車禁止'];
const DAYS = ['毎日', '平日', '日曜・休日を除く', '日曜・休日', '土曜・日曜・休日'];
const WHAT = { offhours: '時間外に停められるか', limit: '最大時間', fee: '料金', hours: 'メーターの利用時間', location: '場所・区間がない', other: 'その他' };
const HOW = ['現地', 'ストリートビュー'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const str = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const scrub = s => s
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '［メールアドレスは削除しました］')
  .replace(/0\d{1,4}-?\d{1,4}-?\d{3,4}/g, '［電話番号は削除しました］')
  .replace(/https?:\/\/\S+/g, '［URLは削除しました］');
const intOrNull = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** フォームのJSONを検査して、安全な形に作り直す。だめなら null */
export function sanitize(o) {
  if (!o || typeof o !== 'object' || o.v !== 1) return null;
  const segment = intOrNull(o.segment, 1, 99999);
  const what = Object.hasOwn(WHAT, o.what) ? o.what : null;
  if (!segment || !what) return null;
  const rules = (Array.isArray(o.rules) ? o.rules : []).slice(0, 6)
    .filter(r => r && KINDS.includes(r.kind) && DAYS.includes(r.days) && TIME.test(r.from) && TIME.test(r.to))
    .map(r => ({ kind: r.kind, from: r.from, to: r.to, days: r.days }));
  const hours = Array.isArray(o.hours) && TIME.test(o.hours[0]) && TIME.test(o.hours[1]) ? [o.hours[0], o.hours[1]] : null;
  const r = {
    v: 1, segment, what,
    when: scrub(str(o.when, 60)), shown: scrub(str(o.shown, 120)), rules,
    limitMin: intOrNull(o.limitMin, 1, 600), feeYen: intOrNull(o.feeYen, 0, 10000), hours,
    note: scrub(str(o.note, 1000)), how: HOW.includes(o.how) ? o.how : '現地',
    seenOn: /^\d{4}-\d{2}-\d{2}$/.test(o.seenOn ?? '') ? o.seenOn : '',
  };
  const empty = !r.rules.length && r.limitMin == null && r.feeYen == null && !r.hours && !r.note;
  return empty ? null : r;
}

export function issueOf(r) {
  const L = [`区間: No.${r.segment}`, `違う内容: ${WHAT[r.what]}`];
  if (r.when) L.push(`確認した時間帯: ${r.when}`);
  if (r.shown) L.push(`アプリの表示: ${r.shown}`);
  if (r.rules.length) L.push(`標識: ${r.rules.map(x => `${x.kind} ${x.from}〜${x.to}（${x.days}）`).join(' ／ ')}`);
  if (r.limitMin != null) L.push(`最大時間: ${r.limitMin}分`);
  if (r.feeYen != null) L.push(`料金: ${r.feeYen}円`);
  if (r.hours) L.push(`利用時間: ${r.hours[0]}〜${r.hours[1]}`);
  if (r.note) L.push(`補足: ${r.note}`);
  L.push(`確認方法: ${r.how}${r.seenOn ? `（${r.seenOn}）` : ''}`, '', '（報告フォームから登録なしで送信）', '', '<!-- 機械読み取り用（編集しないでください） -->', '```json', JSON.stringify(r), '```');
  return { title: `判定の間違い: 区間No.${r.segment}（${WHAT[r.what]}）`, body: L.join('\n') };
}

// 同じ送信元からの連続送信をゆるく抑える（Workerのインスタンスごと・ベストエフォート）
const recent = new Map();
function tooMany(key) {
  const now = Date.now();
  const list = (recent.get(key) ?? []).filter(t => now - t < 10 * 60 * 1000);
  list.push(now);
  recent.set(key, list);
  if (recent.size > 5000) recent.clear();
  return list.length > 5;
}

export default {
  async fetch(request, env) {
    const allowed = env.ALLOWED_ORIGIN || 'https://ta1ka.github.io';
    const origin = request.headers.get('origin') || '';
    const cors = { 'access-control-allow-origin': allowed, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' };
    const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'content-type': 'application/json; charset=utf-8' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json(405, { error: 'POST only' });
    if (origin !== allowed) return json(403, { error: 'origin' });
    if (!env.GITHUB_TOKEN) return json(500, { error: 'not configured' });
    const len = Number(request.headers.get('content-length') || 0);
    if (len > 20000) return json(413, { error: 'too large' });
    if (tooMany(request.headers.get('cf-connecting-ip') || 'unknown')) return json(429, { error: 'too many' });

    let payload;
    try { payload = await request.json(); } catch { return json(400, { error: 'json' }); }
    const r = sanitize(payload && payload.report);
    if (!r) return json(400, { error: 'invalid report' });

    const { title, body } = issueOf(r);
    const repo = env.REPO || 'ta1ka/street-parking-mvp';
    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'street-parking-report-worker',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ title, body, labels: ['判定の間違い'] }),
    });
    if (!res.ok) return json(502, { error: `github ${res.status}` });
    const issue = await res.json();
    return json(201, { ok: true, number: issue.number });
  },
};
