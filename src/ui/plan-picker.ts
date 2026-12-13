// 時間帯（利用開始と停めたい時間）の表示・入力。上部の時間帯バーとドラム式ピッカー
import { fmtHm, fmtJst, toJst } from '../time';
import { $, esc } from './dom';
import { nowDate, realNow, state } from './state';

/** 「12/8(火) 10:00〜11:00（60分）」のような判定する時間帯の表記 */
export function planRangeText(): string {
  const st = toJst(nowDate());
  const endMin = st.minutes + state.durationMin;
  const endText = endMin >= 1440 ? `翌${fmtHm(endMin - 1440)}` : fmtHm(endMin);
  return `${fmtJst(st)}〜${endText}（${state.durationMin}分）`;
}
const DOW_JA = ['日', '月', '火', '水', '木', '金', '土'];
/** 開始時刻を10分単位に丸めた Date（日本時間基準） */
function roundTo10(d: Date): Date { return new Date(Math.ceil(d.getTime() / 600000) * 600000); }
function dayOffset(d: Date): number {
  const a = toJst(d), b = toJst(realNow());
  return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86400000);
}
const durText = (m: number) => (m % 60 === 0 ? `${m / 60}時間` : m > 60 ? `${Math.floor(m / 60)}時間${m % 60}分` : `${m}分`);
export function syncPlanBar() {
  const st = toJst(nowDate());
  const endMin = st.minutes + state.durationMin;
  $('plan-start-text').textContent = fmtHm(st.minutes);
  $('plan-end').textContent = endMin >= 1440 ? `翌${fmtHm(endMin - 1440)}` : fmtHm(endMin);
  $('plan-dur-text').textContent = durText(state.durationMin);
  const off = dayOffset(nowDate());
  $('plan-date').textContent = `${off === 0 ? '今日' : off === 1 ? '明日' : ''} ${st.m}/${st.d}(${DOW_JA[st.dow]})${state.planStart == null ? '・今すぐ' : ''}`.trim();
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

/** 時間帯を変えたとき（onChange）・「検索」を押したとき（onSearch）の処理を登録し、ピッカーを使えるようにする */
export function initPlanPicker(h: { onChange: () => void; onSearch: () => void }) {
  const changed = () => { h.onChange(); syncPlanBar(); };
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
    changed();
  });
  $('pk-ok').addEventListener('click', () => {
    const st = pickerStart();
    state.durationMin = drums.dur.values[drumIndex(drums.dur)];
    state.planStart = st.getTime() <= realNow().getTime() ? null : st; // 過去・現在は「今すぐ」
    ($('picker') as HTMLDialogElement).close();
    changed();
  });
  // 検索: 地点があればその地点で、なければ地図の中心で探す
  $('plan-search').addEventListener('click', h.onSearch);
  syncPlanBar();
}
