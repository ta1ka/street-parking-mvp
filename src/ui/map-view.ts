// 地図（MapLibre）: 背景地図、区間の線、検索地点、候補のピン、表示範囲の移動
import * as maplibregl from 'maplibre-gl';
// MapLibre v6 はワーカーを別ファイルで読み込む。バンドル後もURLが解決できるよう明示する
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { LngLat } from '../types';
import type { Candidate } from '../search';
import { formatDistance } from '../geo';
import { evaluatePlan } from '../rules';
import { toJst } from '../time';
import { esc } from './dom';
import { nowDate, state } from './state';
import { PARKING_ATTRIBUTION, loadBaseStyle } from './basemap';
import { mapStatus, planClass, planWithRestriction, restrictionState } from './plan-display';

type SelectHandler = (id: number, o: { fly?: boolean; fromMap?: boolean }) => void;
let onSelect: SelectHandler = () => {};
/** 地図の区間・ピンを押したときの処理を登録する */
export function onSegmentSelect(fn: SelectHandler) { onSelect = fn; }

maplibregl.setWorkerUrl(workerUrl);

export const map = new maplibregl.Map({
  container: 'map',
  // 背景スタイルの取得を待たずに操作できるよう、まず空の地図で起動し、取得後に差し替える
  style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef1f4' } }] },
  center: [139.7671, 35.6812],
  zoom: 12,
  // 地図のボタンの説明（マウスを載せたときに出る文字・読み上げ）を日本語にする。指定しないと英語（Zoom in など）になる
  locale: {
    'Map.Title': '地図',
    'NavigationControl.ZoomIn': '拡大',
    'NavigationControl.ZoomOut': '縮小',
    'AttributionControl.ToggleAttribution': '出典の表示を切り替える',
    'Marker.Title': '地図上のピン',
  },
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
    if (Number.isFinite(id)) onSelect(id, { fly: false, fromMap: true });
  });
  map.on('mouseenter', 'seg-hit', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'seg-hit', () => { map.getCanvas().style.cursor = ''; });
}
// 背景タイルが取得できなくても区間の線と候補一覧は使えるようにする
map.on('error', (e: maplibregl.ErrorEvent) => console.warn('map error', e.error?.message));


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
      onSelect(c.feature.id, { fly: false });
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
export function updateMap() {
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
export function fitToResults() {
  if (!state.point) return;
  const coords: LngLat[] = [state.point, ...state.candidates.slice(0, 5).map(c => c.nearest)];
  const cam = map.cameraForBounds(boundsOf(coords), { padding: { top: 50, bottom: 30, left: 40, right: 40 }, maxZoom: 17 });
  const zoom = Math.max(15, Math.min(17, cam?.zoom ?? 16));
  map.easeTo({ center: state.point, zoom, duration: 600 });
}

export function flyToSelected() {
  const f = state.features.find(x => x.id === state.selectedId);
  if (!f) return;
  const coords = f.geometry.coordinates.flat();
  if (state.point) coords.push(state.point);
  map.fitBounds(boundsOf(coords), { padding: fitPadding(), maxZoom: 18, duration: 600 });
}
