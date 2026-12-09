import type { LngLat } from '../types';

/**
 * 外部サイトで周辺駐車場を探すリンク。いずれも公式に案内されている形式のみ使う。
 * - PPPark!: 公式「駐車場検索ボタン」HTML生成ツール（https://pppark.com/tools/search_button/）が
 *   出力するリンク形式 https://pppark.com/search/?@{緯度},{経度}
 * - Apple マップ: 公式の Map Links 仕様（q=検索語, sll=検索の基準地点）
 * - Google マップ: 公式の Maps URLs（api=1）。検索APIは基準地点を渡せないため、地図表示（center）のみ
 */
export interface ExternalLink { id: string; label: string; sub: string; url: string }

export function privateParkingLinks([lng, lat]: LngLat): ExternalLink[] {
  const la = lat.toFixed(6), ln = lng.toFixed(6);
  return [
    { id: 'pppark', label: 'PPPark!で周辺駐車場を探す', sub: '空き・料金は外部サイトで確認', url: `https://pppark.com/search/?@${la},${ln}` },
    { id: 'apple', label: 'Apple マップで「駐車場」を検索', sub: 'この地点を基準に検索', url: `https://maps.apple.com/?q=${encodeURIComponent('駐車場')}&sll=${la},${ln}&z=16` },
    { id: 'google', label: 'Google マップでこの地点を開く', sub: '地図上で「駐車場」を検索してください', url: `https://www.google.com/maps/@?api=1&map_action=map&center=${la},${ln}&zoom=17` },
  ];
}

/**
 * 選んだ区間へナビアプリで向かうリンク（公式URL仕様のみ）。
 * - Google マップ: Maps URLs（dir, api=1, travelmode=driving）
 * - Apple マップ: Map Links（daddr, dirflg=d）
 * 目的地は区間上で検索地点に最も近い点（目安）。駐車枠の位置や進入方向は保証しない。
 */
export function navLinks([lng, lat]: LngLat): ExternalLink[] {
  const la = lat.toFixed(6), ln = lng.toFixed(6);
  return [
    { id: 'gmaps-nav', label: 'Googleマップでナビ', sub: '', url: `https://www.google.com/maps/dir/?api=1&destination=${la},${ln}&travelmode=driving` },
    { id: 'amaps-nav', label: 'Appleマップでナビ', sub: '', url: `https://maps.apple.com/?daddr=${la},${ln}&dirflg=d` },
  ];
}
