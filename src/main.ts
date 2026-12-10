import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre v6 はワーカーを別ファイルで読み込む。バンドル後もURLが解決できるよう明示する
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './style.css';
import './analytics'; // 利用状況の計測（設定したときだけ。Cookie なし）
import type { DataMeta, HolidayData, LngLat, SegmentFeature } from './types';
import { bearingNear, formatDistance, midpointOfLines } from './geo';
import { search, type Candidate, type Vehicle } from './search';
import { evaluate, evaluatePlan, type PlanKind, type PlanResult } from './rules';
import { applyOverrides, type OverrideData } from './overrides';
import { restrictionDuring, restrictionSpans, ruleText, type RestrictionData, type RResult } from './restrictions';
import { fmtHm, fmtJst, parseJstLocal, toJst } from './time';
import { activeSuspensions, loadSuspensions, suspensionStore } from './suspensions';
import { REPORT_REPO, navLinks, privateParkingLinks, streetViewLink } from './private-parking/links';
import { createProvider } from './private-parking/providers';
import { AVAILABILITY_LABEL } from './private-parking/normalize';
import type { ProviderResult } from './private-parking/types';
import { looksLikeAddress, matchStations, searchAddress, type Place, type StationData } from './place-search';

// ---------------------------------------------------------------- 状態
// 位置情報は画面表示のためにメモリ上だけで使い、保存・送信しない。
type PointSource = 'gps' | 'center' | 'tap' | 'search';
const state = {
  features: [] as SegmentFeature[],
  meta: null as DataMeta | null,
  holidays: { dates: [], coverage: null } as HolidayData,
  restrictions: null as RestrictionData | null,
  overrides: null as OverrideData | null,      // 利用者の報告による修正（public/data/overrides.json） // 公開データ（JARTIC）から照合した駐車禁止等。読めなければ null
  point: null as LngLat | null,
  pointSource: null as PointSource | null,
  pointLabel: '',                    // 駅名・住所で指定したときの表示名
  accuracyM: null as number | null,
  excluded: [] as number[],          // 「満車だった」で外した区間（今回の検索のみ・取り消し可）
  lastFull: null as number | null,   // 直近に外した区間（バナー表示用）
  selectedId: null as number | null,
  radiusM: 1000,
  includeClosed: false,
  vehicle: 'car' as Vehicle,
  pickMode: false,
  candidates: [] as Candidate[],
  hiddenClosed: 0,
  nearestAnyM: Infinity,
  privateResult: { status: 'disabled' } as ProviderResult,
  planStart: null as Date | null,   // 利用開始（null = 今）
  durationMin: 60,                  // 停めたい時間（分）
};
const atParam = new URLSearchParams(location.search).get('at');
const fixedNow = parseJstLocal(atParam); // テスト・下見用に判定時刻を固定（?at=2026-12-08T10:00 日本時間）
const nowDate = () => state.planStart ?? fixedNow ?? new Date();
const provider = createProvider();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// ---------------------------------------------------------------- 地図
maplibregl.setWorkerUrl(workerUrl);

// 背景地図: OpenFreeMap（OpenStreetMap、登録・APIキー不要・利用無料）の Liberty スタイルを
// 2D化・日本語ラベル化して使う。取得できないときは国土地理院の標準地図（ラスター）に切り替える。
const PARKING_ATTRIBUTION = '駐車区間: <a href="https://parking-meter.jp/download" target="_blank" rel="noopener">警視庁</a>（CC BY 4.0, 加工あり）| 駐車規制: <a href="https://www.jartic.or.jp/service/opendata/" target="_blank" rel="noopener">JARTIC 交通規制情報</a>を加工して作成';
const GSI_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    gsi: {
      type: 'raster',
      tiles: ['https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png'],
      tileSize: 256, minzoom: 2, maxzoom: 18,
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#eef1f4' } },
    { id: 'gsi', type: 'raster', source: 'gsi' },
  ],
};
async function loadBaseStyle(): Promise<maplibregl.StyleSpecification> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch('https://tiles.openfreemap.org/styles/liberty', { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const st = (await res.json()) as maplibregl.StyleSpecification;
    st.layers = st.layers.filter(l => l.type !== 'fill-extrusion'); // 3D建物は見づらいので外す
    for (const l of st.layers) {
      const layout = (l as { layout?: Record<string, unknown> }).layout;
      if (layout?.['text-field'] && JSON.stringify(layout['text-field']).includes('name')) {
        layout['text-field'] = ['coalesce', ['get', 'name:ja'], ['get', 'name']]; // 日本語表記を優先
      }
    }
    return st;
  } catch (e) {
    console.warn('OpenFreeMap を読み込めないため地理院タイルを使用', e);
    return GSI_STYLE;
  }
}

const map = new maplibregl.Map({
  container: 'map',
  // 背景スタイルの取得を待たずに操作できるよう、まず空の地図で起動し、取得後に差し替える
  style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef1f4' } }] },
  center: [139.7671, 35.6812],
  zoom: 12,
  attributionControl: { compact: true, customAttribution: PARKING_ATTRIBUTION },
});
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

// スマホ幅では出典表示が地図の大部分を覆うため、起動時に数秒見せてから「ⓘ」ボタンにたたむ
// （MapLibre の compact 表示は地図をドラッグするまで開いたままになる）。利用者が自分で開閉したら以後は触らない。
{
  const COLLAPSE_AFTER_MS = 5000;
  let userToggled = false;
  const attribEl = () => map.getContainer().querySelector<HTMLElement>('.maplibregl-ctrl-attrib.maplibregl-compact');
  const collapse = () => { if (!userToggled) attribEl()?.classList.remove('maplibregl-compact-show'); };
  map.getContainer().addEventListener('click', e => {
    if ((e.target as HTMLElement).closest('.maplibregl-ctrl-attrib-button')) userToggled = true;
  });
  map.once('load', () => setTimeout(collapse, COLLAPSE_AFTER_MS));
}

const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] as never[] };
let mapReady = false;

function addOverlay() {
  if (map.getSource('segments')) return;
  map.addSource('segments', { type: 'geojson', data: EMPTY_FC });
  map.addSource('point', { type: 'geojson', data: EMPTY_FC });
  map.addSource('nearest', { type: 'geojson', data: EMPTY_FC });
  const w = (base: number) => ['interpolate', ['linear'], ['zoom'], 11, base * 0.5, 15, base, 18, base * 1.6] as unknown as number;
  map.addLayer({ id: 'seg-selected', type: 'line', source: 'segments', filter: ['==', ['get', 'selected'], true],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b5cad', 'line-width': w(18), 'line-opacity': 0.45 } });
  map.addLayer({ id: 'seg-casing', type: 'line', source: 'segments',
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': w(10), 'line-opacity': 0.95 } });
  map.addLayer({ id: 'seg-line', type: 'line', source: 'segments',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['match', ['get', 'status'], 'open', '#0a8f3c', 'partial', '#d19a00', 'unknown', '#e07b00', 'excluded', '#9ca3af', 'permitted', '#1d6ff2', 'prohibited', '#4b5563', '#9ca3af'],
      'line-width': w(6),
      'line-opacity': ['match', ['get', 'status'], 'excluded', 0.5, 'closed_time', 0.7, 'closed_day', 0.7, 1],
    } });
  map.addLayer({ id: 'seg-hit', type: 'line', source: 'segments', paint: { 'line-color': '#000', 'line-width': 22, 'line-opacity': 0 } });
  map.addLayer({ id: 'nearest', type: 'circle', source: 'nearest',
    paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': '#0b5cad', 'circle-stroke-width': 3 } });
  map.addLayer({ id: 'point', type: 'circle', source: 'point',
    paint: { 'circle-radius': 9, 'circle-color': '#e11d48', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });

  mapReady = true;
  updateMap();
}
// 背景スタイルを差し替えると独自レイヤーも消えるため、style.load のたびに載せ直す
map.on('style.load', addOverlay);
void loadBaseStyle().then(st => map.setStyle(st, { diff: false }));
{
  map.on('click', 'seg-hit', (e: maplibregl.MapLayerMouseEvent) => {
    if (state.pickMode) return;
    const id = Number(e.features?.[0]?.properties?.id);
    if (Number.isFinite(id)) selectSegment(id, { fly: false, fromMap: true });
  });
  map.on('mouseenter', 'seg-hit', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'seg-hit', () => { map.getCanvas().style.cursor = ''; });
}
// 背景タイルが取得できなくても区間の線と候補一覧は使えるようにする
map.on('error', (e: maplibregl.ErrorEvent) => console.warn('map error', e.error?.message));

map.on('click', (e: maplibregl.MapMouseEvent) => {
  if (!state.pickMode) return;
  setPoint([e.lngLat.lng, e.lngLat.lat], 'tap');
  setPickMode(false);
});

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
  render();
  updateMap();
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
  recompute();
  render();
  updateMap();
  fitToResults();
  void refreshPrivate();
}

function selectSegment(id: number, o: { fly?: boolean; fromMap?: boolean } = {}) {
  state.selectedId = id;
  if (o.fromMap && !state.candidates.some(c => c.feature.id === id)) {
    // 候補外（時間外・範囲外など）の区間を地図から選んだ場合も詳細を表示する
    showOutsideCard(id);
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
  outsideCardId = null;
  recompute();
  render();
  updateMap();
  fitToResults();
  $('sheet').scrollTo({ top: 0, behavior: 'smooth' });
}

function undoFull() {
  const id = state.excluded.pop();
  if (id == null) return;
  state.lastFull = state.excluded.at(-1) ?? null;
  state.selectedId = id;
  recompute();
  render();
  updateMap();
  flyToSelected();
  hideToast();
}

function restoreAll() {
  state.excluded = [];
  state.lastFull = null;
  state.selectedId = null;
  recompute(); render(); updateMap(); fitToResults();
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

// ---------------------------------------------------------------- 地図更新
const PLAN_STATUS: Record<PlanKind, string> = { ok: 'open', over_limit: 'partial', runs_past_close: 'partial', closed: 'closed_time', unknown: 'unknown' };
const PLAN_BADGE: Record<PlanKind, string> = { ok: 'open', over_limit: 'partial', runs_past_close: 'partial', closed: 'closed_time', unknown: 'unknown' };

/** メーター時間外・対象外の日について、公開データの駐車禁止を重ねる（推測で「停められる」とは言わない） */
/** 指定の時間帯について、公開データの規制判定（メーター時間外のときのみ意味がある） */
function restrictionState(f: SegmentFeature): RResult['state'] | null {
  if (!state.restrictions) return null;
  return restrictionDuring(state.restrictions.bySegment[String(f.id)], nowDate(), state.durationMin, state.holidays).state;
}
function planWithRestriction(plan: PlanResult, f: SegmentFeature): PlanResult & { prohibited?: boolean; permitted?: boolean } {
  if (plan.kind !== 'closed') return plan;
  if (!state.restrictions) return plan;
  const r = restrictionDuring(state.restrictions.bySegment[String(f.id)], nowDate(), state.durationMin, state.holidays);
  const rules = r.rules.map(ruleText).join(' ／ ');
  const part = r.partial ? 'を含みます' : 'です';
  switch (r.state) {
    case 'prohibited':
      return { ...plan, prohibited: true, headline: `${r.rules.some(x => x.kind === '駐停車禁止') ? '駐停車禁止' : '駐車禁止'}の時間帯${part}`, note: `公開データ: ${rules}。現地の標識も確認してください` };
    case 'likely_prohibited':
      return { ...plan, prohibited: true, headline: `駐車禁止の可能性が高い時間帯${part}`, note: `公開データでは、この区間で駐車できるのは「${rules}」の時間だけです。標識を確認してください` };
    case 'permitted':
      return { ...plan, permitted: true, fee: '手数料なし', headline: '駐車可の時間帯です（公開データ）', note: `メーター時間外です。公開データ: ${rules}。空き状況は不明。必ず標識で確認してください` };
    case 'one_side':
      return { ...plan, headline: '時間外・道路の片側に駐車禁止あり（標識を確認）', note: `${rules}。公開データではどちら側か判別できません` };
    case 'unknown':
      return { ...plan, note: `${plan.note}。公開データの規制は自動判定できません（${rules}）` };
    case 'clear':
      return { ...plan, headline: '時間外・公開データでは駐車禁止の規制なし（標識を確認）', note: '交差点付近など法令による駐車禁止や、データに無い規制があり得ます。停められることを保証するものではありません' };
    default:
      return { ...plan, note: `${plan.note}。公開データではこの区間の駐車規制を照合できませんでした` };
  }
}
const planClass = (p: PlanResult & { prohibited?: boolean; permitted?: boolean }) => (p.prohibited ? 'prohibited' : p.permitted ? 'permitted' : PLAN_BADGE[p.kind]);

// 候補のピン（順位・料金）。タップで吹き出しを出し、カードを選択する
let pins: maplibregl.Marker[] = [];
function pinPos(c: Candidate): LngLat { return c.nearest; }
/** ピンの料金表示は区間ごとの料金／最大時間（例 100円/20分） */
function pinFee(c: Candidate): string {
  const p = c.feature.properties;
  if (c.plan.kind === 'closed') return restrictionState(c.feature) === 'permitted' ? '手数料なし' : '時間外';
  return p.feeYen != null && p.limitMin != null ? `${p.feeYen}円/${p.limitMin}分` : c.plan.fee;
}
function updatePins() {
  pins.forEach(m => m.remove());
  pins = [];
  state.candidates.slice(0, 10).forEach((c, i) => {
    const sel = c.feature.id === state.selectedId;
    const el = document.createElement('button');
    el.className = `pin ${planClass(planWithRestriction(c.plan, c.feature))} ${sel ? 'sel' : ''}`;
    el.dataset.rank = String(i);
    // 選択中の1件だけ料金と距離を出し、それ以外は順位の小さな丸にする
    el.innerHTML = sel
      ? `<b>${i + 1}</b><span>${esc(pinFee(c))}・${esc(formatDistance(c.distanceM).replace('直線約', ''))}</span>`
      : `<b>${i + 1}</b>`;
    el.setAttribute('aria-label', `${i + 1}位 No.${c.feature.id} ${c.plan.fee}`);
    el.addEventListener('click', ev => {
      ev.stopPropagation();
      selectSegment(c.feature.id, { fly: false });
    });
    pins.push(new maplibregl.Marker({ element: el, anchor: sel ? 'bottom' : 'center' }).setLngLat(pinPos(c)).addTo(map));
  });
  declutterPins();
}
// 重なったピンは順位の低い方を隠す（選択中は常に表示）
function declutterPins() {
  const placed: { x: number; y: number }[] = [];
  const order = pins.map((m, i) => ({ m, i, sel: m.getElement().classList.contains('sel') })).sort((a, b) => Number(b.sel) - Number(a.sel) || a.i - b.i);
  for (const { m, sel } of order) {
    const pt = map.project(m.getLngLat());
    const clash = placed.some(q => Math.abs(q.x - pt.x) < 26 && Math.abs(q.y - pt.y) < 26);
    m.getElement().style.visibility = clash && !sel ? 'hidden' : 'visible';
    if (!clash || sel) placed.push(pt);
  }
}
map.on('zoomend', declutterPins);
/** 地図の線の色分け。メーター時間外は公開データで 駐車可＝青、駐（停）車禁止＝濃い灰色 */
function mapStatus(f: SegmentFeature, kind: PlanKind): string {
  if (kind !== 'closed') return PLAN_STATUS[kind];
  const r = restrictionState(f);
  if (r === 'permitted') return 'permitted';
  if (r === 'prohibited' || r === 'likely_prohibited') return 'prohibited';
  return PLAN_STATUS[kind];
}
function updateMap() {
  if (!mapReady || !map.getSource('segments')) return; // 背景スタイルの切り替え中はソースが無い
  const now = toJst(nowDate());
  const rank = new Map(state.candidates.slice(0, 9).map((c, i) => [c.feature.id, i + 1]));
  const excluded = new Set(state.excluded);
  const fc = {
    type: 'FeatureCollection' as const,
    features: state.features.map(f => ({
      type: 'Feature' as const,
      geometry: f.geometry,
      properties: {
        id: f.id,
        status: excluded.has(f.id) ? 'excluded' : mapStatus(f, evaluatePlan(f.properties, now, state.durationMin, state.holidays).kind),
        selected: f.id === state.selectedId,
        rank: rank.get(f.id) ?? 0,
      },
    })),
  };
  (map.getSource('segments') as maplibregl.GeoJSONSource).setData(fc);
  updatePins();
  (map.getSource('point') as maplibregl.GeoJSONSource).setData(state.point
    ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: state.point }, properties: {} }] }
    : EMPTY_FC);
  const sel = state.candidates.find(c => c.feature.id === state.selectedId);
  (map.getSource('nearest') as maplibregl.GeoJSONSource).setData(sel
    ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: sel.nearest }, properties: {} }] }
    : EMPTY_FC);
}

function boundsOf(coords: LngLat[]): maplibregl.LngLatBounds {
  const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
  coords.forEach(c => b.extend(c));
  return b;
}
const fitPadding = () => ({ top: 30, bottom: 30, left: 30, right: 30 });

// 検索地点の周辺（数百m）に寄せる。区間全体ではなく、上位候補の「区間上の最寄り点」が入る範囲にする
function fitToResults() {
  if (!state.point) return;
  const coords: LngLat[] = [state.point, ...state.candidates.slice(0, 5).map(c => c.nearest)];
  const cam = map.cameraForBounds(boundsOf(coords), { padding: { top: 50, bottom: 30, left: 40, right: 40 }, maxZoom: 17 });
  const zoom = Math.max(15, Math.min(17, cam?.zoom ?? 16));
  map.easeTo({ center: state.point, zoom, duration: 600 });
}

function flyToSelected() {
  const f = state.features.find(x => x.id === state.selectedId);
  if (!f) return;
  const coords = f.geometry.coordinates.flat();
  if (state.point) coords.push(state.point);
  map.fitBounds(boundsOf(coords), { padding: fitPadding(), maxZoom: 18, duration: 600 });
}

// ---------------------------------------------------------------- 描画
let outsideCardId: number | null = null;
function showOutsideCard(id: number) { outsideCardId = id; }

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
      case 'unknown': return `要確認<small>${list}</small>`;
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
function cardHtml(c: Candidate | null, f: SegmentFeature, idx: number | null, selected: boolean, afterFull = false): string {
  const p = f.properties;
  const ev = c?.evaluation ?? evaluate(p, toJst(nowDate()), state.holidays);
  const plan0 = c?.plan ?? evaluatePlan(p, toJst(nowDate()), state.durationMin, state.holidays);
  const plan = plan0 ? planWithRestriction(plan0, f) : plan0;
  const rankLabel = idx === 0 ? `<span class="rank">${afterFull ? '次の候補' : '最寄り'}</span>` : idx != null ? `<span class="rank next">${idx + 1}番目</span>` : `<span class="rank next">${state.point ? '候補外' : '選択中'}</span>`;
  const dist = c ? formatDistance(c.distanceM) : '';
  if (!selected) {
    return `<div class="card compact" data-select="${f.id}" role="button" tabindex="0" aria-label="No.${f.id}を選択">
      ${rankLabel}<div class="grow"><b>${esc(dist)}</b> ・ No.${f.id} ${esc(p.kind ?? '')}<br>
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
    <h2>${rankLabel}<span class="dist">${esc(dist)}</span><span class="badge occ">満空不明</span></h2>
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

function externalHtml(highlight: boolean): string {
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

function render() {
  const now = toJst(nowDate());
  const srcLabel = { gps: `現在地${state.accuracyM ? `（誤差約${Math.round(state.accuracyM)}m）` : ''}`, center: '地図の中心', tap: '指定した地点', search: `「${esc(state.pointLabel)}」付近` };
  $('statusline').innerHTML = [
    `<span class="${fixedNow ? 'override' : ''}">判定時刻 ${fmtJst(now)} 日本時間${fixedNow ? '（指定）' : ''}</span>`,
    state.point ? `<span>検索地点: ${srcLabel[state.pointSource!]}</span>` : '',
    state.meta?.dataset === 'demo' ? '<span class="override">デモデータ</span>' : '',
  ].join('');

  const content = $('content');
  if (!state.features.length) { content.innerHTML = ''; return; }
  if (!state.point && outsideCardId != null) {
    // 検索前に地図の区間をタップした場合も、その区間の詳細を必ず出す
    const f = state.features.find(x => x.id === outsideCardId);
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
  if (outsideCardId != null && state.selectedId === outsideCardId && !state.candidates.some(c => c.feature.id === outsideCardId)) {
    const f = state.features.find(x => x.id === outsideCardId);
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

// ---------------------------------------------------------------- イベント
$('content').addEventListener('click', e => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-select],[data-full],[data-fly],[data-undo],[data-restore],[data-radius],[data-closed]');
  if (!t) return;
  if (t.dataset.select) { outsideCardId = null; selectSegment(Number(t.dataset.select)); }
  else if (t.dataset.full) markFull(Number(t.dataset.full));
  else if (t.dataset.fly) { state.selectedId = Number(t.dataset.fly); updateMap(); flyToSelected(); }
  else if (t.hasAttribute('data-undo')) undoFull();
  else if (t.hasAttribute('data-restore')) restoreAll();
  else if (t.dataset.radius) { state.radiusM = Number(t.dataset.radius); recompute(); render(); updateMap(); fitToResults(); }
  else if (t.hasAttribute('data-closed')) { state.includeClosed = true; state.selectedId = null; recompute(); render(); updateMap(); fitToResults(); }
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
  recompute(); render(); updateMap(); fitToResults();
});
$('btn-locate').addEventListener('click', locate);
$('btn-center').addEventListener('click', () => { const c = map.getCenter(); setPickMode(false); setPoint([c.lng, c.lat], 'center'); });
$('btn-pick').addEventListener('click', () => setPickMode(!state.pickMode));

// ---------------------------------------------------------------- 駅名・住所で探す
// 駅名は端末内のデータ（stations.json、初めて入力したときに読む）で照合し、外部に送らない。
// 住所は入力が止まってから国土地理院の地名検索APIに送る（入力した文字だけ。現在地は送らない）。
{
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
    setPickMode(false);
    state.pointLabel = p.label;
    setPoint(p.point, 'search');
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

// 上部バーの高さ（検索欄・文字サイズで変わる）に合わせて地図の位置をそろえる
{
  const topbar = $('topbar');
  const sync = () => { document.documentElement.style.setProperty('--top', `${topbar.offsetHeight}px`); map.resize(); };
  new ResizeObserver(sync).observe(topbar);
  sync();
}
$('btn-info').addEventListener('click', () => { renderInfo(); $<HTMLDialogElement>('info').showModal(); });

// 時刻が進むと判定が変わるので、1分ごとに再判定（判定時刻を固定していない場合）
setInterval(() => { if (state.planStart || fixedNow) return; syncPlanBar(); if (state.point) { recompute(); render(); updateMap(); } }, 60_000);

// ---------------------------------------------------------------- 通知
function showNotice(html: string, error = false) { const n = $('notice'); n.innerHTML = html; n.hidden = false; n.classList.toggle('error', error); }
function hideNotice() { $('notice').hidden = true; }
let toastTimer: number | undefined;
function showToast(text: string, action: string, onAction: () => void) {
  const t = $('toast');
  t.innerHTML = `<span>${esc(text)}</span><button>${esc(action)}</button>`;
  t.querySelector('button')!.addEventListener('click', onAction, { once: true });
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, 8000);
}
function hideToast() { $('toast').hidden = true; }

function renderInfo() {
  const m = state.meta;
  const s = m?.source;
  $('info-body').innerHTML = !m || !s ? '<p>データ情報を読み込めていません。</p>' : `
    <h2>データと注意事項</h2>
    <h3>出典</h3>
    <p>${esc(s.publisher)}「${esc(s.name)}」（<a href="${esc(s.downloadPage)}" target="_blank" rel="noopener">ダウンロードページ</a>）<br>
    ライセンス: <a href="${esc(s.licenseUrl)}" target="_blank" rel="noopener">${esc(s.license)}</a><br>
    データ更新日（公式ページ表記）: ${esc(s.sourceUpdated ?? '不明')} ／ ファイル内名称: ${esc(s.geojsonName ?? '不明')}<br>
    取り込み: ${esc(s.fetchedAt ?? '不明')} ／ 変換: ${esc(m.builtAt)}<br>
    区間数: ${m.counts.segments}（${m.dataset === 'demo' ? '<b>デモデータ</b>' : '公式データ'}）</p>
    <h3>加工内容</h3><ul>${m.processing.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
    ${m.notes.length ? `<h3>備考</h3><ul>${m.notes.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    ${state.restrictions ? `<h3>駐車規制（時間外の駐車禁止）</h3><p>出典：「${esc(state.restrictions.source.name)}」（${esc(state.restrictions.source.publisher)}）（<a href="${esc(state.restrictions.source.page)}" target="_blank" rel="noopener">${esc(state.restrictions.source.page)}</a>）（${esc(state.restrictions.source.usedOn ?? '')}に利用）を加工して作成。データの版: ${esc(state.restrictions.source.dataMonth ?? '不明')}。<a href="${esc(state.restrictions.source.terms)}" target="_blank" rel="noopener">利用規約</a></p>
    <ul><li>照合方法: ${esc(state.restrictions.method)}。照合できたのは ${state.restrictions.counts.segmentsWithRules} / ${m.counts.segments} 区間です。</li>
    <li>片側だけの規制は、データ上どちら側か分からないため「片側のみ（どちら側か不明）」と表示します。</li>
    <li>規制が見つからない場合も「停められる」とは表示しません。交差点・横断歩道付近など法令による駐車禁止はデータにありません。</li></ul>` : ''}
    <h3>祝日</h3><p>${esc(m.holidays.source?.name ?? '祝日データなし')}。判定できる範囲: ${esc(m.holidays.coverage ? `${m.holidays.coverage.from}〜${m.holidays.coverage.to}` : 'なし')}。範囲外の日は「要確認」と表示します。</p>
    <h3>表示の意味</h3><ul>
      <li>「案内上の利用時間内」は公式データの利用時間・曜日条件を日本時間で判定したものです。空車かどうかは分かりません（満空不明）。</li>
      <li>利用時間外は駐車禁止の場合があります。「無料で駐車可」ではありません。</li>
      <li>距離は検索地点から区間の線までの直線距離です。車での所要時間や進入できる道路側は推定していません。</li>
      <li>工事休止: 警視庁の<a href="${esc(s.suspensionPage)}" target="_blank" rel="noopener">工事休止関連情報</a>（PDF）の設置場所の住所を、国土地理院の地名検索で地図上の位置にし、近くの区間に「休止している可能性（参考）」として表示しています${suspensionStore.data ? `（${esc(suspensionStore.data.source.pageUpdated)}更新分、${suspensionStore.data.counts.matchedSites}/${suspensionStore.data.counts.sites}か所を照合）` : ''}。緊急工事・警視庁以外の工事・イベント・故障等による休止は含まれません。</li>
      <li>使い方・注意事項は<a href="${esc(s.usagePage)}" target="_blank" rel="noopener">警視庁「使用方法と注意事項」</a>を参照してください。最終的には現地の標識・路面表示に従ってください。</li>
      <li>「満車だった」はこの端末での今回の検索にだけ反映され、他の利用者には共有されません。</li>
      <li>位置情報はボタンを押したときだけ取得し、保存・送信しません（外部サイトのリンクを開いた場合は、その検索地点がリンク先に渡ります）。外部に送られる情報の一覧は<a href="privacy.html">プライバシーと外部送信</a>にあります。</li>
    </ul>
    <h3>駅名・住所で探す</h3><ul>
      <li>駅の位置: 「<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html" target="_blank" rel="noopener">国土数値情報（鉄道データ）</a>」（国土交通省）（<a href="https://creativecommons.org/licenses/by/4.0/deed.ja" target="_blank" rel="noopener">CC BY 4.0</a>）を加工して作成。駅のホームの中心を駅の位置としています（出入口の位置ではありません）。駅名の照合は端末内で行い、外部には送りません。</li>
      <li>住所: 国土地理院の地名検索（地理院地図の検索で使われているもの。<a href="https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html" target="_blank" rel="noopener">国土地理院コンテンツ利用規約</a>）。入力した文字だけを国土地理院に送ります（現在地は送りません）。都内の結果だけを表示します。使えないときも駅名検索は使えます。</li>
    </ul>
    <h3>背景地図</h3><p><a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>（© OpenMapTiles, Data from OpenStreetMap）。取得できない場合は<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院 地理院タイル（標準地図）</a>。</p><h3>ナビ</h3><p>「Googleマップでナビ」「Appleマップでナビ」の目的地は、区間上で検索地点に近い点（目安）です。1台分の枠の位置や進入できる方向は保証しません。</p>`;
}

void loadData();
// 工事休止（参考）。無くても動く
void loadSuspensions().then(d => { if (d) render(); });

// ---------------------------------------------------------------- 時間帯の入力
function planRangeText(): string {
  const st = toJst(nowDate());
  const endMin = st.minutes + state.durationMin;
  const endText = endMin >= 1440 ? `翌${fmtHm(endMin - 1440)}` : fmtHm(endMin);
  return `${fmtJst(st)}〜${endText}（${state.durationMin}分）`;
}
const DOW_JA = ['日', '月', '火', '水', '木', '金', '土'];
/** 開始時刻を10分単位に丸めた Date（日本時間基準） */
function roundTo10(d: Date): Date { return new Date(Math.ceil(d.getTime() / 600000) * 600000); }
function realNow(): Date { return fixedNow ?? new Date(); }
function dayOffset(d: Date): number {
  const a = toJst(d), b = toJst(realNow());
  return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86400000);
}
const durText = (m: number) => (m % 60 === 0 ? `${m / 60}時間` : m > 60 ? `${Math.floor(m / 60)}時間${m % 60}分` : `${m}分`);
function syncPlanBar() {
  const st = toJst(nowDate());
  const endMin = st.minutes + state.durationMin;
  $('plan-start-text').textContent = fmtHm(st.minutes);
  $('plan-end').textContent = endMin >= 1440 ? `翌${fmtHm(endMin - 1440)}` : fmtHm(endMin);
  $('plan-dur-text').textContent = durText(state.durationMin);
  const off = dayOffset(nowDate());
  $('plan-date').textContent = `${off === 0 ? '今日' : off === 1 ? '明日' : ''} ${st.m}/${st.d}(${DOW_JA[st.dow]})${state.planStart == null ? '・今すぐ' : ''}`.trim();
}
function onPlanChange() {
  recompute(); render(); updateMap(); syncPlanBar();
}

// ---- ドラム式ピッカー（日付・時・分・停める時間） ----
const ITEM_H = 40;
const DUR_OPTIONS = [10, 20, 30, 40, 60, 90, 120, 180, 240];
const MIN_OPTIONS = [0, 10, 20, 30, 40, 50];
interface Drum { el: HTMLElement; values: number[]; labels: string[] }
const drums: Record<'day' | 'h' | 'm' | 'dur', Drum> = {
  day: { el: $('dr-day'), values: [], labels: [] },
  h: { el: $('dr-h'), values: [...Array(24).keys()], labels: [...Array(24).keys()].map(h => String(h)) },
  m: { el: $('dr-m'), values: MIN_OPTIONS, labels: MIN_OPTIONS.map(m => String(m).padStart(2, '0')) },
  dur: { el: $('dr-dur'), values: DUR_OPTIONS, labels: DUR_OPTIONS.map(durText) },
};
function fillDrum(d: Drum) {
  d.el.innerHTML = `<div class="pad"></div>${d.labels.map((l, i) => `<div class="it" data-i="${i}">${esc(l)}</div>`).join('')}<div class="pad"></div>`;
}
const drumIndex = (d: Drum) => Math.max(0, Math.min(d.values.length - 1, Math.round(d.el.scrollTop / ITEM_H)));
function setDrum(d: Drum, value: number) {
  let i = d.values.indexOf(value);
  if (i < 0) i = d.values.reduce((best, v, k) => (Math.abs(v - value) < Math.abs(d.values[best] - value) ? k : best), 0);
  d.el.scrollTop = i * ITEM_H;
  markDrum(d);
}
function markDrum(d: Drum) {
  const i = drumIndex(d);
  d.el.querySelectorAll<HTMLElement>('.it').forEach(x => x.classList.toggle('cur', Number(x.dataset.i) === i));
}
/** ピッカーの値 → 開始時刻（日本時間）。今日の0時（JST）からの分で組み立てる */
function pickerStart(): Date {
  const today = toJst(realNow());
  const midnight = realNow().getTime() - today.minutes * 60000 - (realNow().getTime() % 60000);
  return new Date(midnight + drums.day.values[drumIndex(drums.day)] * 86400000 + (drums.h.values[drumIndex(drums.h)] * 60 + drums.m.values[drumIndex(drums.m)]) * 60000);
}
function updatePreview() {
  Object.values(drums).forEach(markDrum);
  const st = pickerStart();
  const dur = drums.dur.values[drumIndex(drums.dur)];
  const past = st.getTime() < roundTo10(realNow()).getTime() - 10 * 60000;
  const j = toJst(st), e = toJst(new Date(st.getTime() + dur * 60000));
  $('pk-preview').textContent = past ? '過去の時刻です。決定すると「今すぐ」になります' : `${j.m}/${j.d}(${DOW_JA[j.dow]}) ${fmtHm(j.minutes)} → ${e.d !== j.d ? '翌' : ''}${fmtHm(e.minutes)}（${durText(dur)}）`;
}
function openPicker() {
  drums.day.values = [0, 1, 2, 3, 4, 5, 6];
  drums.day.labels = drums.day.values.map(k => {
    const t = toJst(new Date(realNow().getTime() + k * 86400000));
    return `${k === 0 ? '今日' : k === 1 ? '明日' : ''} ${t.m}/${t.d}(${DOW_JA[t.dow]})`.trim();
  });
  Object.values(drums).forEach(fillDrum);
  const st = state.planStart ?? roundTo10(realNow());
  const j = toJst(st);
  ($('picker') as HTMLDialogElement).showModal();
  setDrum(drums.day, dayOffset(st));
  setDrum(drums.h, Math.floor(j.minutes / 60));
  setDrum(drums.m, Math.floor((j.minutes % 60) / 10) * 10);
  setDrum(drums.dur, state.durationMin);
  updatePreview();
}
Object.values(drums).forEach(d => {
  let t = 0;
  d.el.addEventListener('scroll', () => { clearTimeout(t); t = window.setTimeout(updatePreview, 80); });
  d.el.addEventListener('click', e => {
    const it = (e.target as HTMLElement).closest<HTMLElement>('.it');
    if (it) { d.el.scrollTo({ top: Number(it.dataset.i) * ITEM_H, behavior: 'smooth' }); }
  });
  d.el.addEventListener('keydown', e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    d.el.scrollTop = (drumIndex(d) + (e.key === 'ArrowUp' ? -1 : 1)) * ITEM_H;
  });
});
$('plan-open').addEventListener('click', openPicker);
$('pk-cancel').addEventListener('click', () => ($('picker') as HTMLDialogElement).close());
$('pk-now').addEventListener('click', () => {
  ($('picker') as HTMLDialogElement).close();
  state.planStart = null;
  state.durationMin = drums.dur.values[drumIndex(drums.dur)];
  onPlanChange();
});
$('pk-ok').addEventListener('click', () => {
  const st = pickerStart();
  state.durationMin = drums.dur.values[drumIndex(drums.dur)];
  state.planStart = st.getTime() <= realNow().getTime() ? null : st; // 過去・現在は「今すぐ」
  ($('picker') as HTMLDialogElement).close();
  onPlanChange();
});
// 検索: 地点があればその地点で、なければ地図の中心で探す
$('plan-search').addEventListener('click', () => {
  if (state.point) { recompute(); render(); updateMap(); fitToResults(); }
  else $('btn-center').click();
});
syncPlanBar();

// ---------------------------------------------------------------- ホーム画面に追加・圏外でも開く（Service Worker）
// 本番ビルドのときだけ登録する（開発中は古い保存分が出ると紛らわしいため）。public/sw.js を参照。
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then(async () => {
      const reg = await navigator.serviceWorker.ready;
      // 今回読み込んだ画面・スクリプト・データ・背景地図スタイルを渡して保存してもらう
      const urls = performance.getEntriesByType('resource').map(e => e.name)
        .filter(u => u.startsWith(location.origin) || u.startsWith('https://tiles.openfreemap.org/'));
      reg.active?.postMessage({ type: 'cache-urls', urls: [location.origin + location.pathname, ...urls] });
    }).catch(e => console.warn('Service Worker を登録できませんでした', e));
  });
}
