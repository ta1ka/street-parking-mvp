// 画面全体で共有する状態。位置情報は画面表示のためにメモリ上だけで使い、保存・送信しない。
import type { DataMeta, HolidayData, LngLat, SegmentFeature } from '../types';
import type { Candidate, Vehicle } from '../search';
import type { OverrideData } from '../overrides';
import type { RestrictionData } from '../restrictions';
import type { ProviderResult } from '../private-parking/types';
import { parseJstLocal } from '../time';

export type PointSource = 'gps' | 'center' | 'tap' | 'search';

export const state = {
  features: [] as SegmentFeature[],
  meta: null as DataMeta | null,
  holidays: { dates: [], coverage: null } as HolidayData,
  restrictions: null as RestrictionData | null, // 公開データ（JARTIC）から照合した駐車禁止等。読めなければ null
  overrides: null as OverrideData | null,      // 利用者の報告による修正（public/data/overrides.json）
  point: null as LngLat | null,
  pointSource: null as PointSource | null,
  pointLabel: '',                    // 駅名・住所で指定したときの表示名
  accuracyM: null as number | null,
  excluded: [] as number[],          // 「満車だった」で外した区間（今回の検索のみ・取り消し可）
  lastFull: null as number | null,   // 直近に外した区間（バナー表示用）
  selectedId: null as number | null,
  outsideCardId: null as number | null, // 候補外（時間外・範囲外など）の区間を地図から選んだときの詳細表示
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
/** テスト・下見用に判定時刻を固定（?at=2026-12-08T10:00 日本時間） */
export const fixedNow = parseJstLocal(atParam);
/** 判定に使う時刻（利用開始を指定していればその時刻） */
export const nowDate = () => state.planStart ?? fixedNow ?? new Date();
/** 実際の現在時刻（?at= で固定していればその時刻） */
export const realNow = (): Date => fixedNow ?? new Date();
