// リンクを貼ったとき（LINE・X・Slack など）に出る「題名・説明・画像」のためのタグ（OGP）。
// ビルド時に vite.config.ts がトップページの <head> に差し込む。画面の動作には関係しない。

export const SITE_NAME = '路上パーキング案内';
export const OG_TITLE = '路上パーキング案内｜東京のパーキング・メーターを場所と時間帯から探す';
export const OG_DESCRIPTION =
  '東京の路上パーキング（パーキング・メーター／パーキング・チケット）を、場所と時間帯から探せます。料金・最大時間・利用できる時間帯を、警視庁の公開データをもとに表示します（空き状況は分かりません）。';
/** public/og.png（scripts/make-og-image.mjs で生成） */
export const OG_IMAGE = { file: 'og.png', width: 1200, height: 630, alt: '路上パーキング案内: 東京のパーキング・メーターを、場所と時間帯から探せます' };

/**
 * サイトの公開URL（末尾は必ず /）。分からなければ null。
 * - SITE_URL があればそれを使う（独自ドメインなどで公開するとき用）
 * - GitHub Actions でのビルドなら、GitHub Pages のURL（https://<ユーザー名>.github.io/<リポジトリ名>/）
 */
export function siteUrlFromEnv(env: Record<string, string | undefined>): string | null {
  const explicit = env.SITE_URL?.trim();
  if (explicit) {
    try {
      const u = new URL(explicit);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      u.search = '';
      u.hash = '';
      if (!u.pathname.endsWith('/')) u.pathname += '/';
      return u.href;
    } catch {
      return null;
    }
  }
  if (env.GITHUB_ACTIONS !== 'true') return null;
  const m = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(env.GITHUB_REPOSITORY ?? '');
  if (!m) return null;
  const owner = m[1].toLowerCase();
  // 「<ユーザー名>.github.io」という名前のリポジトリは、サブパスなしで公開される
  return m[2].toLowerCase() === `${owner}.github.io` ? `https://${owner}.github.io/` : `https://${owner}.github.io/${m[2]}/`;
}

export interface HeadTag {
  tag: 'meta';
  attrs: Record<string, string>;
  injectTo: 'head';
}
const meta = (key: 'name' | 'property', value: string, content: string): HeadTag => ({ tag: 'meta', attrs: { [key]: value, content }, injectTo: 'head' });

/** <head> に入れるタグ。画像とURLは絶対URLでないと読まれないので、公開URLが分からないビルド（手元など）では付けない */
export function ogTags(siteUrl: string | null): HeadTag[] {
  const tags = [
    meta('name', 'description', OG_DESCRIPTION),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:title', OG_TITLE),
    meta('property', 'og:description', OG_DESCRIPTION),
    meta('property', 'og:locale', 'ja_JP'),
  ];
  if (!siteUrl) return [...tags, meta('name', 'twitter:card', 'summary')];
  return [
    ...tags,
    meta('property', 'og:url', siteUrl),
    meta('property', 'og:image', siteUrl + OG_IMAGE.file),
    meta('property', 'og:image:type', 'image/png'),
    meta('property', 'og:image:width', String(OG_IMAGE.width)),
    meta('property', 'og:image:height', String(OG_IMAGE.height)),
    meta('property', 'og:image:alt', OG_IMAGE.alt),
    meta('name', 'twitter:card', 'summary_large_image'),
  ];
}
