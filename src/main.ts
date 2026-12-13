// 画面の入口。データの読み込みと、検索地点・選択・「満車だった」などの操作をまとめる。
// 表示の部品は src/ui/ にある（地図 map-view、カード cards、一覧 render、時間帯 plan-picker、駅名・住所 place-search-ui）。
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css'; // 地図の既定の見た目を上書きするので、maplibre-gl.css の後に読む
import './analytics'; // 利用状況の計測（設定したときだけ。Cookie なし）
import type { LngLat } from './types';
import { search, type Candidate, type Vehicle } from './search';
import { applyOverrides } from './overrides';
import { toJst } from './time';
import { loadSuspensions } from './suspensions';
import { createProvider } from './private-parking/providers';
import { $, esc } from './ui/dom';
import { fixedNow, nowDate, state, type PointSource } from './ui/state';
import { hideNotice, hideToast, showNotice } from './ui/notice';
import { fitToResults, flyToSelected, map, onSegmentSelect, updateMap } from './ui/map-view';
import { restrictionState } from './ui/plan-display';
import { render } from './ui/render';
import { renderInfo } from './ui/info';
import { initPlanPicker, syncPlanBar } from './ui/plan-picker';
import { initPlaceSearch } from './ui/place-search-ui';
import { registerServiceWorker } from './ui/service-worker';
import { initParkingTimer, startParking } from './ui/parking-timer-ui';
import { midpointOfLines } from './geo';

const provider = createProvider();

// ---------------------------------------------------------------- データ読み込み
async function loadData() {
  try {
    // 5つとも同時に取りに行く（順番に待つと、そのぶん表示が遅れる）
    const optional = (url: string) => fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const [seg, meta, hol, rs, ov] = await Promise.all([
      fetch('data/segments.geojson').then(r => { if (!r.ok) throw new Error(`segments ${r.status}`); return r.json(); }),
      fetch('data/meta.json').then(r => { if (!r.ok) throw new Error(`meta ${r.status}`); return r.json(); }),
      fetch('data/holidays.json').then(r => (r.ok ? r.json() : { dates: [], coverage: null })),
      optional('data/restrictions.json'), // 駐車禁止の照合データは任意（無くても動く）
      optional('data/overrides.json'),    // 利用者の報告をもとにした修正（確認済みのものだけ判定に反映）
    ]);
    state.overrides = ov;
    const applied = applyOverrides(seg.features, rs, state.overrides);
    state.restrictions = applied.restrictions;
    state.features = applied.features;
    state.meta = meta;
    state.holidays = hol;
  } catch (e) {
    showNotice(`区間データを読み込めませんでした（${esc((e as Error).message)}）。README の「公式データの更新」で public/data/ を生成してください。`, true);
  }
  // 読み込みが終わる前に検索地点が決まっていたら（開いてすぐ「現在地から探す」を押した場合など）、ここで候補を出す。
  // これが無いと、読み込みが終わっても「区間がありません」のままになる
  recompute();
  render();
  updateMap();
  if (state.point) fitToResults();
}

// ---------------------------------------------------------------- 検索
function recompute() {
  if (!state.point) { state.candidates = []; return; }
  const now = toJst(nowDate());
  const r = search(state.features, {
    point: state.point, now, holidays: state.holidays, excluded: new Set(state.excluded),
    radiusM: state.radiusM, includeClosed: true, vehicle: state.vehicle, durationMin: state.durationMin,
  });
  // 時間外の区間は、公開データで「駐車可」の時間帯なら候補に残す（それ以外は「時間外も表示」で出す）
  const keep = (c: Candidate) => c.plan.kind !== 'closed' || state.includeClosed || restrictionState(c.feature) === 'permitted';
  state.candidates = r.candidates.filter(keep);
  state.hiddenClosed = r.candidates.length - state.candidates.length;
  if (!state.candidates.length) {
    // 「近隣に無い」の説明用に、全区間での最寄り距離だけ求める
    const all = search(state.features, { point: state.point, now, holidays: state.holidays, excluded: new Set(), radiusM: Infinity, includeClosed: true, vehicle: state.vehicle, durationMin: state.durationMin });
    state.nearestAnyM = all.candidates[0]?.distanceM ?? Infinity;
  }
  if (state.selectedId == null || !state.candidates.some(c => c.feature.id === state.selectedId)) {
    state.selectedId = state.candidates[0]?.feature.id ?? null;
  }
}
/** 条件を変えたあとに、候補・一覧・地図を作り直す */
function refresh(fit = false) {
  recompute(); render(); updateMap();
  if (fit) fitToResults();
}

let privateAbort: AbortController | null = null;
async function refreshPrivate() {
  privateAbort?.abort();
  if (!state.point) return;
  privateAbort = new AbortController();
  state.privateResult = await provider.search(state.point, 800, privateAbort.signal);
  render();
}

function setPoint(p: LngLat, src: PointSource, accuracyM: number | null = null) {
  state.point = p;
  state.pointSource = src;
  if (src !== 'search') { state.pointLabel = ''; $<HTMLInputElement>('place-q').value = ''; }
  state.accuracyM = accuracyM;
  state.excluded = [];       // 検索地点を変えたら「今回の検索」をリセット
  state.lastFull = null;
  state.selectedId = null;
  state.radiusM = 1000;
  hideNotice();
  refresh(true);
  void refreshPrivate();
}

function selectSegment(id: number, o: { fly?: boolean; fromMap?: boolean } = {}) {
  state.selectedId = id;
  if (o.fromMap && !state.candidates.some(c => c.feature.id === id)) {
    // 候補外（時間外・範囲外など）の区間を地図から選んだ場合も詳細を表示する
    state.outsideCardId = id;
  }
  render();
  updateMap();
  if (o.fly !== false) flyToSelected();
  document.querySelector('.card.selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------------------------------------------------------------- 「満車だった」
function markFull(id: number) {
  state.excluded.push(id);
  state.lastFull = id;
  state.selectedId = null; // 次の最寄りを自動選択
  state.outsideCardId = null;
  refresh(true);
  $('sheet').scrollTo({ top: 0, behavior: 'smooth' });
}

function undoFull() {
  const id = state.excluded.pop();
  if (id == null) return;
  state.lastFull = state.excluded.at(-1) ?? null;
  state.selectedId = id;
  refresh();
  flyToSelected();
  hideToast();
}

function restoreAll() {
  state.excluded = [];
  state.lastFull = null;
  state.selectedId = null;
  refresh(true);
}

// ---------------------------------------------------------------- 駐車タイマー
function parkAt(id: number) {
  const f = state.features.find(x => x.id === id);
  if (!f) return;
  const c = state.candidates.find(x => x.feature.id === id);
  startParking(f, c?.nearest ?? midpointOfLines(f.geometry.coordinates));
  $('sheet').scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------- 現在地
function locate() {
  if (!('geolocation' in navigator)) {
    showNotice('この端末・ブラウザでは位置情報を利用できません。「タップで指定」または「地図の中心で探す」で検索地点を指定してください。', true);
    return;
  }
  if (!window.isSecureContext) {
    showNotice('位置情報は HTTPS（または localhost）でのみ使えます。「タップで指定」で地点を指定するか、README の HTTPS 起動方法を参照してください。', true);
    return;
  }
  const btn = $<HTMLButtonElement>('btn-locate');
  btn.disabled = true; btn.textContent = '取得中…';
  navigator.geolocation.getCurrentPosition(
    pos => {
      btn.disabled = false; btn.textContent = '📍 現在地から探す';
      setPoint([pos.coords.longitude, pos.coords.latitude], 'gps', pos.coords.accuracy);
    },
    err => {
      btn.disabled = false; btn.textContent = '📍 現在地から探す';
      const msg = err.code === err.PERMISSION_DENIED ? '位置情報の利用が許可されていません。'
        : err.code === err.TIMEOUT ? '位置情報の取得がタイムアウトしました。'
        : '現在地を取得できませんでした。';
      showNotice(`${msg}地図を動かして「地図の中心で探す」か、「タップで指定」で検索地点を指定してください。`, true);
      setPickMode(true);
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
  );
}

function setPickMode(on: boolean) {
  state.pickMode = on;
  const b = $('btn-pick');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? '地図をタップ…' : 'タップで指定';
  map.getCanvas().style.cursor = on ? 'crosshair' : '';
}

// ---------------------------------------------------------------- イベント
onSegmentSelect(selectSegment);
map.on('click', e => {
  if (!state.pickMode) return;
  setPoint([e.lngLat.lng, e.lngLat.lat], 'tap');
  setPickMode(false);
});

$('content').addEventListener('click', e => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-select],[data-full],[data-fly],[data-park],[data-undo],[data-restore],[data-radius],[data-closed]');
  if (!t) return;
  if (t.dataset.select) { state.outsideCardId = null; selectSegment(Number(t.dataset.select)); }
  else if (t.dataset.full) markFull(Number(t.dataset.full));
  else if (t.dataset.fly) { state.selectedId = Number(t.dataset.fly); updateMap(); flyToSelected(); }
  else if (t.dataset.park) parkAt(Number(t.dataset.park));
  else if (t.hasAttribute('data-undo')) undoFull();
  else if (t.hasAttribute('data-restore')) restoreAll();
  else if (t.dataset.radius) { state.radiusM = Number(t.dataset.radius); refresh(true); }
  else if (t.hasAttribute('data-closed')) { state.includeClosed = true; state.selectedId = null; refresh(true); }
});
$('content').addEventListener('keydown', e => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-select]');
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectSegment(Number(t.dataset.select)); }
});
$('content').addEventListener('change', e => {
  const t = e.target as HTMLInputElement;
  if (t.hasAttribute('data-toggle-closed')) state.includeClosed = t.checked;
  else if (t.hasAttribute('data-vehicle')) state.vehicle = t.value as Vehicle;
  else if (t.hasAttribute('data-radius-sel')) state.radiusM = Number(t.value);
  else return;
  refresh(true);
});
$('btn-locate').addEventListener('click', locate);
$('btn-center').addEventListener('click', () => { const c = map.getCenter(); setPickMode(false); setPoint([c.lng, c.lat], 'center'); });
$('btn-pick').addEventListener('click', () => setPickMode(!state.pickMode));
$('btn-info').addEventListener('click', () => { renderInfo(); $<HTMLDialogElement>('info').showModal(); });

initPlaceSearch(p => {
  setPickMode(false);
  state.pointLabel = p.label;
  setPoint(p.point, 'search');
});
// 「車の場所」: 停めた区間を選んで地図をそこへ寄せる
initParkingTimer(t => {
  const open = (triesLeft: number) => {
    // 開いてすぐ押されて区間データがまだ無いときは、読み込みが終わるのを少し待つ（最大10秒）
    if (!state.features.length) { if (triesLeft > 0) setTimeout(open, 250, triesLeft - 1); return; }
    if (!state.features.some(f => f.id === t.segmentId)) return;
    state.outsideCardId = t.segmentId;
    selectSegment(t.segmentId, { fromMap: true });
  };
  open(40);
});
initPlanPicker({
  onChange: () => refresh(),
  // 検索: 地点があればその地点で、なければ地図の中心で探す
  onSearch: () => { if (state.point) refresh(true); else $('btn-center').click(); },
});

// 上部バーの高さ（検索欄・文字サイズで変わる）に合わせて地図の位置をそろえる
{
  const topbar = $('topbar');
  const sync = () => { document.documentElement.style.setProperty('--top', `${topbar.offsetHeight}px`); map.resize(); };
  new ResizeObserver(sync).observe(topbar);
  sync();
}

// 時刻が進むと判定が変わるので、1分ごとに再判定（判定時刻を固定していない場合）
setInterval(() => { if (state.planStart || fixedNow) return; syncPlanBar(); if (state.point) refresh(); }, 60_000);

void loadData();
// 工事休止（参考）。無くても動く
void loadSuspensions().then(d => { if (d) render(); });

registerServiceWorker();
