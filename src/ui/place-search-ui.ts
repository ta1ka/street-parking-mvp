// 駅名・住所で探す（上部の入力欄と候補一覧）
// 駅名は端末内のデータ（stations.json、初めて入力したときに読む）で照合し、外部に送らない。
// 住所は入力が止まってから国土地理院の地名検索APIに送る（入力した文字だけ。現在地は送らない）。
import { looksLikeAddress, matchStations, searchAddress, type Place, type StationData } from '../place-search';
import { $, esc } from './dom';

/** 候補を選んだときの処理（onChoose）を登録し、入力欄を使えるようにする */
export function initPlaceSearch(onChoose: (p: Place) => void) {
  const input = $<HTMLInputElement>('place-q');
  const list = $<HTMLUListElement>('place-list');
  let stationData: StationData | null = null;
  let stationLoad: Promise<void> | null = null;
  const loadStations = () => (stationLoad ??= fetch('data/stations.json')
    .then(r => (r.ok ? r.json() : null)).then(d => { stationData = d; }).catch(() => { /* 駅データなしでも住所検索は使える */ }));
  let results: Place[] = [];
  let active = -1;
  let addrState: 'idle' | 'loading' | 'error' | 'done' = 'idle';
  let addrTimer = 0;
  let addrAbort: AbortController | null = null;
  // 番地・丁目・区市町村を含む入力は住所の候補を先に出す
  const addressFirst = (q: string) => /[0-9０-９]|丁目|番地?|区|市|町|村/.test(q);

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const draw = () => {
    const q = input.value.trim();
    if (!q) { close(); return; }
    const status = addrState === 'loading' ? '<li class="pl-status">住所を検索中…</li>'
      : addrState === 'error' ? '<li class="pl-status">住所を検索できませんでした（駅名は検索できます）</li>'
      : !results.length && (addrState === 'done' || !looksLikeAddress(q)) ? '<li class="pl-status">見つかりませんでした。駅名か、都内の住所（例: 中央区銀座4丁目）で試してください</li>' : '';
    list.innerHTML = results.map((p, i) => `<li role="option" id="pl-${i}" data-i="${i}" aria-selected="${i === active}">
        <span class="pl-label">${p.kind === 'station' ? '🚉' : '📍'} ${esc(p.label)}</span><span class="pl-detail">${esc(p.detail)}</span></li>`).join('')
      + status
      + (results.some(p => p.kind === 'address') ? '<li class="pl-note">住所: 国土地理院の地名検索（入力した文字だけを送信）</li>' : '');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) input.setAttribute('aria-activedescendant', `pl-${active}`); else input.removeAttribute('aria-activedescendant');
  };
  const merge = (q: string, st: Place[], ad: Place[]) => (addressFirst(q) ? [...ad, ...st] : [...st, ...ad]).slice(0, 8);

  async function update(immediate = false): Promise<void> {
    const q = input.value.trim();
    window.clearTimeout(addrTimer);
    addrAbort?.abort();
    active = -1;
    if (!q) { results = []; addrState = 'idle'; close(); return; }
    await loadStations();
    if (input.value.trim() !== q) return;
    const st = matchStations(q, stationData);
    results = st;
    addrState = looksLikeAddress(q) ? 'loading' : 'idle';
    draw();
    if (addrState !== 'loading') return;
    await new Promise<void>(res => { addrTimer = window.setTimeout(res, immediate ? 0 : 350); });
    if (input.value.trim() !== q) return;
    const ctrl = new AbortController();
    addrAbort = ctrl;
    try {
      const ad = await searchAddress(q, stationData?.bbox ?? null, ctrl.signal);
      if (ctrl.signal.aborted || input.value.trim() !== q) return;
      results = merge(q, st, ad);
      addrState = 'done';
    } catch (e) {
      if (ctrl.signal.aborted) return;
      console.warn('住所検索に失敗', e);
      addrState = 'error';
    }
    draw();
  }

  function choose(p: Place) {
    input.value = p.label;
    close();
    input.blur(); // スマホのキーボードを閉じて地図と候補を見せる
    onChoose(p);
  }

  input.addEventListener('focus', () => { void loadStations(); if (input.value.trim() && results.length) draw(); });
  input.addEventListener('input', () => { void update(); });
  input.addEventListener('keydown', e => {
    if (list.hidden || !results.length) { if (e.key === 'Escape') close(); return; }
    if (e.key === 'ArrowDown') { active = (active + 1) % results.length; draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = (active - 1 + results.length) % results.length; draw(); e.preventDefault(); }
    else if (e.key === 'Escape') close();
  });
  $('place-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!input.value.trim()) return;
    if (results[active]) { choose(results[active]); return; }
    // 候補がまだ無い（住所検索の待ち時間中など）ときは、すぐ検索して先頭を選ぶ
    if (!results.length || addrState === 'loading') await update(true);
    if (results[0]) choose(results[0]); else draw();
  });
  // 候補を押した瞬間に入力欄のフォーカスが外れて一覧が閉じないよう、mousedown の既定動作を止める
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-i]');
    if (li) choose(results[Number(li.dataset.i)]);
  });
  document.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('#place-form')) close(); });
}
