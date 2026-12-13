// 区間のカード（一覧の1行・選択中の詳細）と、周辺のコインパーキング欄のHTML
import type { SegmentFeature } from '../types';
import type { Candidate } from '../search';
import { bearingNear, formatDistance, formatWalk, midpointOfLines } from '../geo';
import { evaluate, evaluatePlan } from '../rules';
import { restrictionSpans, ruleText, type RResult } from '../restrictions';
import { fmtHm, toJst } from '../time';
import { activeSuspensions, suspensionStore } from '../suspensions';
import { REPORT_REPO, navLinks, privateParkingLinks, streetViewLink } from '../private-parking/links';
import { AVAILABILITY_LABEL } from '../private-parking/normalize';
import { esc } from './dom';
import { nowDate, state } from './state';
import { planClass, planWithRestriction } from './plan-display';
import { planRangeText } from './plan-picker';

const yen = (v: number | null) => (v == null ? '不明（標識で確認）' : `${v.toLocaleString()}円`);
const min = (v: number | null) => (v == null ? '不明（標識で確認）' : `${v}分`);
/** 1日の料金スケジュール（公式データの条件をそのまま時間帯に展開） */
function scheduleHtml(f: SegmentFeature): string {
  const p = f.properties;
  const OFF0 = 'メーター時間外：手数料はかかりませんが、駐車禁止の場合があります（標識を確認）';
  const rules = state.restrictions?.bySegment[String(f.id)];
  // 時間外の行: 公開データの駐車禁止・駐車可を重ね、判定が変わる時刻で行を分ける（平日は月曜・日曜休日は日曜として判定）
  const spanText = (r: RResult): string => {
    const list = esc(r.rules.map(ruleText).join(' ／ '));
    switch (r.state) {
      case 'prohibited': return `<b class="ng">${r.rules.some(x => x.kind === '駐停車禁止') ? '駐停車禁止' : '駐車禁止'}</b><small>${list}</small>`;
      case 'likely_prohibited': return `<b class="ng">駐車禁止の可能性が高い</b><small>駐車可の指定時間外</small>`;
      case 'permitted': return `<b class="okp">駐車可</b><small>手数料なし・${list}</small>`;
      case 'one_side': return `道路の片側に駐車禁止<small>${list}</small>`;
      case 'unknown': return r.reason ? `<b>不明</b><small>${esc(r.reason)}。${list}</small>` : `要確認<small>${list}</small>`;
      case 'clear': return `公開データでは駐車禁止の規制なし<small>標識を確認</small>`;
      default: return `${OFF0}<small>公開データでは規制を照合できない区間です</small>`;
    }
  };
  const WEEKDAY = { dow: 1, holiday: false }, SUNDAY = { dow: 0, holiday: false };
  const hm24 = (m: number) => (m === 1440 ? '24:00' : fmtHm(m));
  const offRows = (d: typeof WEEKDAY, a: number, b: number, label = ''): string[] => {
    if (!state.restrictions) return [`<li class="off"><span class="t">${label || `${fmtHm(a)}〜${hm24(b)}`}</span><span>${label ? '終日メーター対象外：手数料はかかりませんが、駐車禁止の場合があります（標識を確認）' : OFF0}</span></li>`];
    const spans = restrictionSpans(rules, d, a, b);
    return spans.map(sp => `<li class="off ${sp.state}"><span class="t">${label ? `${esc(label)}<br>` : ''}${fmtHm(sp.from)}〜${hm24(sp.to)}</span><span>${spanText(sp)}</span></li>`);
  };
  const offRow = (a: number, b: number) => offRows(WEEKDAY, a, b).join('');
  const feeRule = `${p.feeYen != null ? p.feeYen.toLocaleString() + '円' : '料金不明'}／最大${p.limitMin != null ? p.limitMin + '分' : '時間不明'}（先払い・延長不可）`;
  const rows: string[] = [];
  if (!p.hours) {
    rows.push(`<li><span class="t">終日</span><span>利用時間が不明です（標識で確認）</span></li>`);
  } else {
    const [a, b] = p.hours;
    if (a > 0) rows.push(offRow(0, a));
    rows.push(`<li class="on"><span class="t">${fmtHm(a)}〜${fmtHm(b)}</span><span><b>${esc(feeRule)}</b></span></li>`);
    if (b < 1440) rows.push(offRow(b, 1440));
  }
  const days: string[] = [];
  if (p.r1 === 'SUN_HOL') days.push('日曜・休日');
  if (p.r1 === 'SAT_SUN_HOL') days.push('土曜・日曜・休日');
  if (p.r2 === 'JAN1_3') days.push('1月1日〜3日');
  const dayRow = days.length ? offRows(SUNDAY, 0, 1440, days.join('、')).join('') : '';
  const unk = p.r1 === 'UNKNOWN' || p.r2 === 'UNKNOWN' ? `<li><span class="t">要確認</span><span>${esc([p.r1Text, p.r2Text].filter(Boolean).join('、'))}</span></li>` : '';
  const weekdayLabel = p.r1 === 'SAT_SUN_HOL' ? '平日' : p.r1 === 'SUN_HOL' ? '月〜土（休日を除く）' : '毎日';
  const rs = state.restrictions;
  const ruleList = rs && rules?.length
    ? `<div class="rules"><b>この区間に重なる駐車規制（公開データ・参考）</b><ul>${rules.map(r => `<li>${esc(ruleText(r))}</li>`).join('')}</ul></div>` : '';
  const srcNote = rs ? `<p class="fine">駐車規制は${esc(rs.source.publisher)}「${esc(rs.source.name)}」（${esc(rs.source.dataMonth ?? '')}版）を加工して照合した参考情報です。区間の近くの規制を位置で突き合わせているため、道路の反対側の規制を含むことがあります。交差点付近など法令による駐車禁止はデータにありません。</p>` : '';
  return `<section class="sched"><h3>料金と時間帯（${weekdayLabel}）</h3><ul>${rows.join('')}</ul>${dayRow || unk ? `<ul>${dayRow}${unk}</ul>` : ''}${ruleList}${srcNote}</section>`;
}

function closedDaysText(f: SegmentFeature) {
  const p = f.properties;
  const parts: string[] = [];
  if (p.r1 === 'SUN_HOL') parts.push('日曜・休日');
  else if (p.r1 === 'SAT_SUN_HOL') parts.push('土・日曜・休日');
  else if (p.r1 === 'UNKNOWN') parts.push(`要確認（${p.r1Text}）`);
  if (p.r2 === 'JAN1_3') parts.push('1月1日〜3日');
  else if (p.r2 === 'UNKNOWN') parts.push(`要確認（${p.r2Text}）`);
  return parts.length ? parts.join('、') : 'データ上の記載なし';
}

/** 利用者の報告による修正・確認中の注記 */
function overrideNote(f: SegmentFeature): string {
  const o = state.overrides?.segments[String(f.id)];
  if (!o) return '';
  const links = o.issues.map(n => `<a href="https://github.com/${REPORT_REPO}/issues/${n}" target="_blank" rel="noopener">#${n}</a>`).join(' ');
  return o.status === 'verified'
    ? `<p class="ovr ok">利用者の報告をもとに修正済み（${esc(o.updatedAt)}）：${esc(o.note)} ${links}</p>`
    : `<p class="ovr">利用者から報告あり（確認中）：${esc(o.note)} ${links}</p>`;
}
/** 工事休止（警視庁の公表資料を住所で照合した参考情報）。判定は変えず、注意として出す */
function suspensionsFor(f: SegmentFeature) {
  const t = toJst(nowDate());
  const ymd = `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`;
  return activeSuspensions(suspensionStore.data, f.id, ymd);
}
function suspensionNote(f: SegmentFeature): string {
  const list = suspensionsFor(f);
  if (!list.length) return '';
  const items = list.map(({ work, hit, phase }) =>
    `<li>${phase === 'soon' ? '<b>予定</b> ' : ''}${esc(hit.a)}（この区間から約${hit.d}m）のメーター等${hit.n}基：${esc(work.periodText)}。<a href="${esc(work.pdf)}" target="_blank" rel="noopener">${esc(work.name)}（PDF）</a></li>`).join('');
  return `<div class="susp"><b>🚧 工事で休止している可能性があります（参考）</b><ul>${items}</ul>
    <small>警視庁の公表資料の住所を地図上で照合したもので、この区間かどうかは確定できません。期間は前後することがあります。現地の表示を確認してください。</small></div>`;
}
export function cardHtml(c: Candidate | null, f: SegmentFeature, idx: number | null, selected: boolean, afterFull = false): string {
  const p = f.properties;
  const ev = c?.evaluation ?? evaluate(p, toJst(nowDate()), state.holidays);
  const plan0 = c?.plan ?? evaluatePlan(p, toJst(nowDate()), state.durationMin, state.holidays);
  const plan = plan0 ? planWithRestriction(plan0, f) : plan0;
  const rankLabel = idx === 0 ? `<span class="rank">${afterFull ? '次の候補' : '最寄り'}</span>` : idx != null ? `<span class="rank next">${idx + 1}番目</span>` : `<span class="rank next">${state.point ? '候補外' : '選択中'}</span>`;
  const dist = c ? formatDistance(c.distanceM) : '';
  // 目的地（駅名・住所・地図で指定した地点）から探したときは、そこまで歩く時間の目安も出す。現在地からのときは出さない（車で向かうため）
  const walk = c && state.pointSource !== 'gps' ? formatWalk(c.distanceM) : '';
  if (!selected) {
    // aria-label は付けない: 付けると読み上げが「No.○を選択」だけになり、順位・距離・徒歩の目安・判定・料金が伝わらない（中の文字がそのまま読まれる）
    return `<div class="card compact" data-select="${f.id}" role="button" tabindex="0">
      ${rankLabel}<div class="grow"><b>${esc(dist)}</b>${walk ? `<span class="walk">${esc(walk)}</span>` : ''} ・ No.${f.id} ${esc(p.kind ?? '')}<br>
      ${c ? (() => { const pl = planWithRestriction(c.plan, f); return `<span class="badge ${planClass(pl)}">${esc(pl.headline)}</span>`; })() : `<span class="badge ${ev.status}">${esc(ev.label)}</span>`} <span class="detail">${yen(p.feeYen)}/${min(p.limitMin)}</span>${suspensionsFor(f).length ? ' <span class="badge susp-b">🚧 工事休止?</span>' : ''}</div><span aria-hidden="true">›</span></div>`;
  }
  const extras = [
    p.cargo ? '<span class="badge occ">貨物車用の枠あり</span>' : '',
    p.permitOnly ? '<span class="badge occ">標章車専用の枠あり</span>' : '',
    p.moto ? '<span class="badge occ">二輪車可</span>' : '',
    p.car === false ? '<span class="badge occ">普通車は対象外</span>' : '',
  ].join('');
  const nearest = c?.nearest ?? midpointOfLines(f.geometry.coordinates);
  return `<article class="card selected" data-id="${f.id}">
    <h2>${rankLabel}<span class="dist">${esc(dist)}</span>${walk ? `<span class="walk">${esc(walk)}</span>` : ''}<span class="badge occ">満空不明</span></h2>
    ${plan ? `<div class="plan ${planClass(plan)}"><div class="planhead"><span class="planfee">${esc(plan.fee)}</span><span class="planwhen">${esc(planRangeText())}</span></div><b>${esc(plan.headline)}</b><div class="detail">${esc(plan.note)}</div></div>` : ''}
    <p class="detail">${esc(ev.detail)}</p>
    ${overrideNote(f)}
    ${suspensionNote(f)}
    ${scheduleHtml(f)}
    <dl class="facts">
      <dt>手数料</dt><dd>${yen(p.feeYen)}</dd>
      <dt>最大</dt><dd>${min(p.limitMin)}（延長不可）</dd>
      <dt>利用時間帯</dt><dd>${esc(p.hoursText ?? '不明（標識で確認）')}</dd>
      <dt>休止日</dt><dd>${esc(closedDaysText(f))}</dd>
      <dt>区間</dt><dd>No.${f.id} ${esc(p.kind ?? '種別不明')}</dd>
    </dl>
    ${extras ? `<div class="extras">${extras}</div>` : ''}
    <div class="btnrow">
      <button class="danger" data-full="${f.id}">満車だった</button>
      <button data-fly="${f.id}" class="sm">地図で見る</button>
    </div>
    <div class="btnrow">
      ${navLinks(nearest).map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener" class="nav">${esc(l.label)}</a>`).join('')}
    </div>
    <div class="btnrow">
      ${(() => { const l = streetViewLink(nearest, bearingNear(f.geometry.coordinates, nearest)); return `<a href="${esc(l.url)}" target="_blank" rel="noopener" class="nav sv">👀 ${esc(l.label)}</a>`; })()}
    </div>
    <p class="fine">標識（Pの看板に駐車禁止・駐車可の時間が書かれていることがあります）はストリートビューで確認できる場合があります。撮影時期が古いことがあるので、最終的には現地の標識に従ってください。</p>
    <p class="report"><a href="report.html?${esc(new URLSearchParams({ seg: String(f.id), when: planRangeText(), shown: plan ? `${plan.headline}（${plan.fee}）` : ev.label }).toString())}">表示が標識と違う？ 間違いを報告する</a><span>報告フォームが開きます。現在地は送られません。</span></p>
    <p class="fine">線は公式データの区間です。ナビの目的地は区間上で検索地点に近い点（目安）で、1台分の枠の位置ではありません。進入方向は現地で確認してください。工事休止は警視庁が公表した工事の分だけを参考に表示しています（<a href="${esc(state.meta?.source.suspensionPage ?? '#')}" target="_blank" rel="noopener">工事休止情報</a>）。必ず現地の標識・路面表示を確認してください。</p>
  </article>`;
}

export function externalHtml(highlight: boolean): string {
  if (!state.point) return '';
  const links = privateParkingLinks(state.point).map(l =>
    `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}<small>${esc(l.sub)}</small></a>`).join('');
  const r = state.privateResult;
  let inApp = '';
  if (r.status === 'ok') {
    inApp = r.lots.length ? `<ul>${r.lots.map(l => `<li>${esc(l.name)}：${AVAILABILITY_LABEL[l.availability]}${l.priceText ? ` ・ ${esc(l.priceText)}` : ''}<br><small>情報元 ${esc(l.source)} / 更新 ${esc(l.updatedAt ?? '不明')}</small></li>`).join('')}</ul>` : '<p class="fine">連携先に周辺の駐車場はありませんでした。</p>';
  } else if (r.status === 'error') {
    inApp = `<p class="fine">民間駐車場情報を取得できませんでした（${esc(r.message)}）。下の外部サイトで確認してください。</p>`;
  }
  return `<section class="ext ${highlight ? 'highlight' : ''}">
    <h3>周辺のコインパーキング（外部サイト）</h3>
    ${inApp}
    ${links}
    <p class="fine">空き・料金は外部サイトで確認してください。このアプリは民間駐車場の満空・料金を表示していません。地点（検索地点）だけをリンクで渡します。</p>
  </section>`;
}
