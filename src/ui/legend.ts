// 地図の左上の「色の意味」（線の色の凡例）。押すと開き、もう一度押すか地図を触ると閉じる
import type * as maplibregl from 'maplibre-gl';
import { LINE_LEGEND } from './line-colors';
import { esc } from './dom';

// 地図がこれより低いと、パネルを開いても地図の中に収まらない（横向きのスマホなど）。そのときはボタンごと出さない
const MIN_MAP_HEIGHT = 130;

export class LegendControl implements maplibregl.IControl {
  private el: HTMLElement | null = null;
  private map: maplibregl.Map | null = null;
  private close = () => {};
  private fit = () => {};

  onAdd(map: maplibregl.Map): HTMLElement {
    const el = document.createElement('div');
    el.className = 'maplibregl-ctrl legend';
    el.innerHTML = `<button type="button" class="lg-toggle" aria-expanded="false" aria-controls="legend-panel">色の意味</button>
      <div id="legend-panel" class="lg-panel" hidden>
        <ul>${LINE_LEGEND.map(i => `<li><i style="background:${esc(i.color)}"></i>${esc(i.label)}</li>`).join('')}</ul>
        <p>線は公式データの区間で、空きは分かりません。番号の丸は近い順の候補、＋の赤い丸は検索地点です。</p>
      </div>`;
    const toggle = el.querySelector<HTMLButtonElement>('.lg-toggle')!;
    const panel = el.querySelector<HTMLElement>('.lg-panel')!;
    let isOpen = false;
    const maxPanelHeight = () => `${Math.max(80, map.getContainer().clientHeight - toggle.offsetHeight - 28)}px`;
    const setOpen = (open: boolean) => {
      isOpen = open;
      // 地図が小さいときは、地図の中に収まる高さにしてパネルの中をスクロールできるようにする
      if (open) panel.style.maxHeight = maxPanelHeight();
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      document.body.classList.toggle('legend-open', open); // 開いている間は、地図中央の十字がパネルに重ならないよう隠す
    };
    this.close = () => setOpen(false);
    // 地図の高さが変わったら、ボタンを出すかどうかと、開いているパネルの高さを合わせ直す
    this.fit = () => {
      el.hidden = map.getContainer().clientHeight < MIN_MAP_HEIGHT;
      if (!isOpen) return;
      if (el.hidden) setOpen(false);
      else panel.style.maxHeight = maxPanelHeight();
    };
    toggle.addEventListener('click', () => setOpen(!isOpen));
    el.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen) { setOpen(false); toggle.focus(); } });
    map.on('click', this.close);
    map.on('dragstart', this.close);
    map.on('resize', this.fit);
    this.fit();
    this.el = el;
    this.map = map;
    return el;
  }

  onRemove(): void {
    this.map?.off('click', this.close);
    this.map?.off('dragstart', this.close);
    this.map?.off('resize', this.fit);
    this.el?.remove();
    document.body.classList.remove('legend-open');
    this.el = this.map = null;
  }
}
