// 背景地図: OpenFreeMap（OpenStreetMap、登録・APIキー不要・利用無料）の Liberty スタイルを
// 2D化・日本語ラベル化して使う。取得できないときは国土地理院の標準地図（ラスター）に切り替える。
import type * as maplibregl from 'maplibre-gl';

export const PARKING_ATTRIBUTION = '駐車区間: <a href="https://parking-meter.jp/download" target="_blank" rel="noopener">警視庁</a>（CC BY 4.0, 加工あり）| 駐車規制: <a href="https://www.jartic.or.jp/service/opendata/" target="_blank" rel="noopener">JARTIC 交通規制情報</a>を加工して作成';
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
export async function loadBaseStyle(): Promise<maplibregl.StyleSpecification> {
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
