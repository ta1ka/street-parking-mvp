/**
 * 民間駐車場データの取得層（画面から分離）。
 * 初版は許諾済みAPIが無いため DisabledProvider（何も返さない）を使い、画面は外部リンクのみを出す。
 * 将来、許諾済みAPIを契約したら HttpProxyProvider でサーバー側プロキシ（APIキーはサーバーで保持）につなぐ。
 */
import type { LngLat } from '../types';

export type Availability = 'vacant' | 'full' | 'unknown'; // 空車／満車／不明

export interface PrivateParkingLot {
  id: string;
  name: string;
  position: LngLat;
  availability: Availability;
  priceText: string | null; // 料金の要約（取得元の表記）。不明なら null
  source: string;           // 情報元（例: "○○駐車場API"）
  updatedAt: string | null; // 情報元の更新時刻（ISO8601）。不明なら null
}

export type ProviderResult =
  | { status: 'disabled' }                                    // 許諾済みAPI未設定
  | { status: 'ok'; lots: PrivateParkingLot[]; fetchedAt: string }
  | { status: 'error'; message: string; fetchedAt: string };  // 取得失敗（空車扱いにしない）

export interface PrivateParkingProvider {
  readonly id: string;
  search(point: LngLat, radiusM: number, signal?: AbortSignal): Promise<ProviderResult>;
}
