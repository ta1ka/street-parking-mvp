// 地図の区間の線の色と、その意味。地図の描画（map-view）と「色の意味」（legend）の両方がここを使うので、
// 色を変えるときはここだけ直せばよい。画面に依存しない定数だけを置く。

/** 判定ごとの線の色（updateMap が区間に付ける status の値がキー） */
export const LINE_COLOR = {
  open: '#0a8f3c',        // 指定の時間帯に停められる（案内上）
  partial: '#d19a00',     // 一部だけ（最大時間を超える・途中で利用時間が終わる）
  unknown: '#e07b00',     // 要確認
  permitted: '#1d6ff2',   // メーター時間外だが、公開データで駐車可
  prohibited: '#4b5563',  // 公開データで駐（停）車禁止
} as const;
/** 上記以外（時間外・休止日、「満車だった」で外した区間） */
export const LINE_COLOR_OTHER = '#9ca3af';

export interface LegendItem { color: string; label: string }
/** 「色の意味」に出す順 */
export const LINE_LEGEND: LegendItem[] = [
  { color: LINE_COLOR.open, label: '停められます（案内上）' },
  { color: LINE_COLOR.partial, label: '一部だけ（最大時間・終了時刻に注意）' },
  { color: LINE_COLOR.unknown, label: '要確認（標識を確認）' },
  { color: LINE_COLOR_OTHER, label: '時間外・休止日／外した区間' },
  { color: LINE_COLOR.permitted, label: '時間外でも駐車可（公開データ）' },
  { color: LINE_COLOR.prohibited, label: '駐車禁止・駐停車禁止（公開データ）' },
];
