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
    { id: 'gmaps-nav', label: 'Googleマップ', sub: '', url: `https://www.google.com/maps/dir/?api=1&destination=${la},${ln}&travelmode=driving` },
    { id: 'amaps-nav', label: '標準マップ（Apple）', sub: '', url: `https://maps.apple.com/?daddr=${la},${ln}&dirflg=d` },
  ];
}

/**
 * Googleマップのストリートビューを開く公式の Maps URLs（APIキー不要・画像の取得や解析はしない）。
 * heading は区間の道路の向き（度、北から時計回り）。撮影時期が古い場合があるので標識は現地で確認する前提。
 */
export function streetViewLink([lng, lat]: LngLat, heading: number | null): ExternalLink {
  const h = heading == null ? '' : `&heading=${Math.round(heading)}`;
  return { id: 'gmaps-pano', label: 'ストリートビューで標識を見る', sub: '', url: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)}%2C${lng.toFixed(6)}${h}&pitch=0&fov=80` };
}

/**
 * 判定の間違いを報告するリンク（GitHub の Issue 作成画面に下書きを入れて開く）。
 * サーバーやDBを持たないため、送信は利用者がGitHub上で行う。利用者の現在地は含めない（区間の位置だけ）。
 */
export const REPORT_REPO = 'ta1ka/street-parking-mvp';
export function reportLink(o: { id: number; when: string; shown: string; segPoint: LngLat; appUrl: string }): string {
  const [lng, lat] = o.segPoint;
  const title = `判定の間違い: 区間No.${o.id}`;
  const body = [
    `区間: No.${o.id}`,
    `区間の位置: ${lat.toFixed(5)},${lng.toFixed(5)}`,
    `確認した時間帯: ${o.when}`,
    `アプリの表示: ${o.shown}`,
    '',
    '正しい内容（標識に書かれていること）:',
    '- 例: 駐車禁止 19:00〜24:00 ／ 駐車可 0:00〜8:00 ／ 最大20分 など',
    '',
    '確認方法: 現地で見た／ストリートビューで見た（撮影時期: ）',
    '',
    `（${o.appUrl} から作成）`,
  ].join('\n');
  return `https://github.com/${REPORT_REPO}/issues/new?labels=${encodeURIComponent('判定の間違い')}&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
