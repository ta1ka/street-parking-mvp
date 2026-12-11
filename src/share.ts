// 区間の共有リンク（?seg=区間No.）。リンクに入れるのは公開データの区間No.だけで、検索地点・現在地・時間帯は入れない。
// 画面に依存しない部分だけを置く（ボタンの動作は src/ui/share-ui.ts）
import type { SegmentProps } from './types';

export const SHARE_PARAM = 'seg';

/** 今のページのURLから、区間だけを指す共有用のURLを作る（他のパラメータと # は落とす） */
export function segmentShareUrl(pageUrl: string, id: number): string {
  const u = new URL(pageUrl);
  u.search = '';
  u.hash = '';
  u.searchParams.set(SHARE_PARAM, String(id));
  return u.toString();
}

/** URL の ?seg= から区間No. を読む。数字（6桁まで）でなければ null */
export function sharedSegmentId(search: string): number | null {
  const v = new URLSearchParams(search).get(SHARE_PARAM);
  return v != null && /^\d{1,6}$/.test(v) ? Number(v) : null;
}

/** 共有メニューに渡す説明文（料金・最大時間・利用時間帯。空きは分からないことを添える） */
export function segmentShareText(id: number, p: Pick<SegmentProps, 'feeYen' | 'limitMin' | 'hoursText'> | null): string {
  if (!p) return `路上パーキング No.${id}`;
  const fee = p.feeYen != null ? `${p.feeYen.toLocaleString()}円` : '料金は標識で確認';
  const limit = p.limitMin != null ? `最大${p.limitMin}分` : '最大時間は標識で確認';
  return `路上パーキング No.${id}（${fee}／${limit}${p.hoursText ? `・${p.hoursText}` : ''}）※空きは分かりません`;
}
