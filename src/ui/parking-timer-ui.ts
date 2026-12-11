// 駐車タイマーの表示（画面下部の一番上に固定するバー）
import { fmtHm, toJst } from '../time';
import { createTimer, loadTimer, saveTimer, timerIcs, timerStatus, type ParkingTimer, type TimerPhase } from '../parking-timer';
import type { LngLat, SegmentFeature } from '../types';
import { $, esc } from './dom';
import { realNow, state } from './state';

let timer: ParkingTimer | null = null;
let lastPhase: TimerPhase | null = null;
let tick = 0;
let onFind: (t: ParkingTimer) => void = () => {};
const baseTitle = document.title;

const hm = (ms: number) => fmtHm(toJst(new Date(ms)).minutes);
export const activeTimer = () => timer;

function draw() {
  const el = $('ptimer');
  if (!timer) { el.hidden = true; el.innerHTML = ''; document.title = baseTitle; return; }
  const { leftMin, phase } = timerStatus(timer, realNow().getTime());
  const left = phase === 'over' ? `<b>最大時間を${-leftMin}分過ぎています</b>` : `残り <b>${leftMin}分</b>`;
  const notes = [
    timer.limitKnown ? '' : `最大時間がデータに無いため、指定した${timer.limitMin}分で計っています。標識の時間を優先してください。`,
    timer.meterEndMs ? `最大${timer.limitMin}分より先にメーター時間（${hm(timer.meterEndMs)}まで）が終わるため、${hm(timer.meterEndMs)}までで計っています。それ以降は駐車禁止の場合があります（標識を確認）。` : '',
  ].filter(Boolean).join('');
  el.className = `pt ${phase}`;
  el.innerHTML = `<div class="pt-row"><span class="pt-main">🅿️ No.${timer.segmentId} ${left}<small>${hm(timer.startMs)}に停めた → ${hm(timer.deadlineMs)}まで（${timer.meterEndMs ? 'メーター時間の終わり' : `最大${timer.limitMin}分`}・延長不可）</small></span>
    <button data-pt="find" class="sm">車の場所</button></div>
    ${notes ? `<p class="pt-note">${esc(notes)}</p>` : ''}
    <div class="pt-row pt-actions"><button data-pt="ics" class="sm">カレンダーに登録（10分前に通知）</button><button data-pt="end" class="sm linkish">終了</button></div>`;
  el.hidden = false;
  document.title = phase === 'over' ? `⚠️ 最大時間を超過 - ${baseTitle}` : phase === 'soon' ? `⏰ 残り${leftMin}分 - ${baseTitle}` : baseTitle;
  // 残り10分・期限で一度だけ知らせる（画面を開いている間だけ。確実に知らせたいときはカレンダー登録）
  if (lastPhase && phase !== lastPhase && phase !== 'ok') navigator.vibrate?.(phase === 'over' ? [300, 100, 300] : 200);
  lastPhase = phase;
}

function start(t: ParkingTimer | null) {
  timer = t;
  lastPhase = t ? timerStatus(t, realNow().getTime()).phase : null;
  saveTimer(t);
  clearInterval(tick);
  if (t) tick = window.setInterval(draw, 15_000);
  draw();
}

/** 区間で停めた（今の時刻から、区間の最大時間で計る） */
export function startParking(f: SegmentFeature, point: LngLat) {
  start(createTimer({ segmentId: f.id, startMs: realNow().getTime(), limitMin: f.properties.limitMin, fallbackMin: state.durationMin, hours: f.properties.hours, point }));
}

function downloadIcs(t: ParkingTimer) {
  const url = URL.createObjectURL(new Blob([timerIcs(t, realNow().getTime())], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url; a.download = `parking-${t.segmentId}.ics`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** 「車の場所」を押したときの処理（onFindCar）を登録し、前回のタイマーがあれば再開する */
export function initParkingTimer(onFindCar: (t: ParkingTimer) => void) {
  onFind = onFindCar;
  $('ptimer').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pt]');
    if (!b || !timer) return;
    if (b.dataset.pt === 'find') onFind(timer);
    else if (b.dataset.pt === 'ics') downloadIcs(timer);
    else if (b.dataset.pt === 'end') start(null);
  });
  // 画面に戻ったとき（スマホで他のアプリから戻る等）にすぐ残り時間を直す
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  start(loadTimer(realNow().getTime()));
}
