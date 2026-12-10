// 画面下部（候補一覧・状態の行）の描画
import { fmtJst, toJst } from '../time';
import { $, esc } from './dom';
import { fixedNow, nowDate, state } from './state';
import { cardHtml, externalHtml } from './cards';

export function render() {
  const now = toJst(nowDate());
  const srcLabel = { gps: `現在地${state.accuracyM ? `（誤差約${Math.round(state.accuracyM)}m）` : ''}`, center: '地図の中心', tap: '指定した地点', search: `「${esc(state.pointLabel)}」付近` };
  $('statusline').innerHTML = [
    `<span class="${fixedNow ? 'override' : ''}">判定時刻 ${fmtJst(now)} 日本時間${fixedNow ? '（指定）' : ''}</span>`,
    state.point ? `<span>検索地点: ${srcLabel[state.pointSource!]}</span>` : '',
    state.meta?.dataset === 'demo' ? '<span class="override">デモデータ</span>' : '',
  ].join('');

  const content = $('content');
  if (!state.features.length) { content.innerHTML = ''; return; }
  if (!state.point && state.outsideCardId != null) {
    // 検索前に地図の区間をタップした場合も、その区間の詳細を必ず出す
    const f = state.features.find(x => x.id === state.outsideCardId);
    if (f) {
      content.innerHTML = cardHtml(null, f, null, true) + '<p class="fine">近い順の候補を見るには「現在地から探す」か「地図の中心で」を押してください。</p>';
      return;
    }
  }
  if (!state.point) {
    content.innerHTML = `<div class="intro">
      <p><b>「現在地から探す」</b>で、指定した時間帯（初期値は今から60分）に停められそうな路上の時間制限駐車区間（パーキング・メーター／チケット）を近い順に表示します。</p>
      <p>目的地の近くで探すときは、上の欄に<b>駅名・住所</b>を入れるか、地図を動かして<b>「地図の中心で探す」</b>、または<b>「タップで指定」</b>を使ってください。</p>
      <p class="fine">位置情報はボタンを押したときだけ取得し、保存・送信しません。データ: 警視庁オープンデータ（${esc(state.meta?.source.sourceUpdated ?? '更新日不明')}更新）。</p>
      <p class="fine"><a href="privacy.html">プライバシーと外部送信</a></p>
    </div>`;
    return;
  }

  const parts: string[] = [];
  const justMarked = state.lastFull != null && state.excluded.length > 0;
  if (justMarked) {
    parts.push(`<div class="banner"><div class="bannerrow"><span><b>No.${state.lastFull} を外しました。</b>${state.candidates.length ? '次の候補です' : ''}<br><small>この端末の今回の検索だけに反映（他の人には表示されません）</small></span>
      <button data-undo>取り消す</button></div>${state.excluded.length > 1 ? `<button data-restore class="linkish">外した${state.excluded.length}件を全て戻す</button>` : ''}</div>`);
  }

  // 地図から候補外の区間を選んだとき
  if (state.outsideCardId != null && state.selectedId === state.outsideCardId && !state.candidates.some(c => c.feature.id === state.outsideCardId)) {
    const f = state.features.find(x => x.id === state.outsideCardId);
    if (f) parts.push(cardHtml(null, f, null, true));
  }

  const sel = state.candidates.findIndex(c => c.feature.id === state.selectedId);
  if (state.candidates.length) {
    // 満車直後は、次の候補カードのすぐ下に外部リンクを出す（調べ直し不要にする）
    const top = state.candidates.slice(0, 6);
    top.forEach((c, i) => {
      parts.push(cardHtml(c, c.feature, i, i === sel, justMarked));
      if (justMarked && i === Math.max(0, sel)) parts.push(externalHtml(true));
    });
    if (state.candidates.length > 6) parts.push(`<p class="fine">ほか ${state.candidates.length - 6} 区間（半径${state.radiusM / 1000}km以内）。地図上の線からも選べます。</p>`);
    if (!state.includeClosed && state.hiddenClosed) parts.push(`<p class="fine">時間外・休止日の区間が ${state.hiddenClosed} 件あります（駐車禁止の可能性が高い区間など）。 <button data-closed class="sm">時間外も表示</button></p>`);
  } else {
    const far = state.nearestAnyM > 20000;
    parts.push(`<div class="empty">
      <b>半径${state.radiusM / 1000}km以内に${state.includeClosed ? '' : 'この時間帯に案内上停められそうな'}区間がありません。</b>
      ${state.hiddenClosed ? `<p class="detail">時間外・休止日の区間が ${state.hiddenClosed} 件あります（利用時間外は駐車禁止の場合があります）。</p>` : ''}
      ${far ? '<p class="detail">このデータは東京都内（警視庁管内）の時間制限駐車区間のみです。</p>' : ''}
      <div class="btnrow">
        ${state.radiusM < 3000 ? '<button data-radius="3000">範囲を3kmに広げる</button>' : ''}
        ${!state.includeClosed && state.hiddenClosed ? '<button data-closed>時間外も表示</button>' : ''}
      </div></div>`);
    parts.push(externalHtml(true));
  }
  if (state.candidates.length && !justMarked) parts.push(externalHtml(false));

  parts.push(`<div class="toggles">
    <label><input type="checkbox" data-toggle-closed ${state.includeClosed ? 'checked' : ''}> 時間外・休止日の区間も表示</label>
    <label>車種 <select data-vehicle><option value="car" ${state.vehicle === 'car' ? 'selected' : ''}>普通車</option><option value="moto" ${state.vehicle === 'moto' ? 'selected' : ''}>二輪車</option></select></label>
    <label>範囲 <select data-radius-sel>${[500, 1000, 3000].map(r => `<option value="${r}" ${state.radiusM === r ? 'selected' : ''}>${r >= 1000 ? r / 1000 + 'km' : r + 'm'}</option>`).join('')}</select></label>
    ${state.excluded.length && !justMarked ? `<button data-restore>外した${state.excluded.length}件を戻す</button>` : ''}
  </div>
  <p class="fine">「案内上の利用時間内」は公式データ上の条件で、空いているかは分かりません（満空不明）。利用時間外は無料で停められるという意味ではなく、駐車禁止の場合があります。最終的には現地の標識・路面表示に従ってください。</p>`);
  content.innerHTML = parts.join('');
}
