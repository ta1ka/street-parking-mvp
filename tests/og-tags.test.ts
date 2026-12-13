import { describe, expect, it } from 'vitest';
import { OG_DESCRIPTION, OG_IMAGE, OG_TITLE, ogTags, siteUrlFromEnv } from '../src/og-tags';

describe('リンクを貼ったときの表示（OGP）', () => {
  it('公開URL: GitHub Actions でのビルドなら GitHub Pages のURLになる', () => {
    expect(siteUrlFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'ta1ka/street-parking-mvp' })).toBe('https://ta1ka.github.io/street-parking-mvp/');
    // ユーザー名は小文字に。リポジトリ名の大文字・小文字はそのまま（GitHub Pages のURLと同じ）
    expect(siteUrlFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'SomeOne/My.Repo_1' })).toBe('https://someone.github.io/My.Repo_1/');
    // 「<ユーザー名>.github.io」というリポジトリはサブパスなし
    expect(siteUrlFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'SomeOne/someone.github.io' })).toBe('https://someone.github.io/');
  });

  it('公開URL: 手元のビルドや、読み取れない値のときは null', () => {
    expect(siteUrlFromEnv({})).toBeNull();
    expect(siteUrlFromEnv({ GITHUB_REPOSITORY: 'ta1ka/street-parking-mvp' })).toBeNull();
    expect(siteUrlFromEnv({ GITHUB_ACTIONS: 'true' })).toBeNull();
    expect(siteUrlFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'a/b/c' })).toBeNull();
    expect(siteUrlFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'a b/c"><script>' })).toBeNull();
  });

  it('公開URL: SITE_URL があればそれを優先し、末尾を / にそろえる', () => {
    const gh = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'ta1ka/street-parking-mvp' };
    expect(siteUrlFromEnv({ ...gh, SITE_URL: 'https://example.jp' })).toBe('https://example.jp/');
    expect(siteUrlFromEnv({ ...gh, SITE_URL: ' https://example.jp/parking?x=1#top ' })).toBe('https://example.jp/parking/');
    expect(siteUrlFromEnv({ SITE_URL: 'https://example.jp/parking/' })).toBe('https://example.jp/parking/');
    // URLとして読めない・http(s) でないものは使わない（GitHub Pages のURLにも戻さない: 設定の間違いに気づけるように）
    expect(siteUrlFromEnv({ ...gh, SITE_URL: 'example.jp' })).toBeNull();
    expect(siteUrlFromEnv({ ...gh, SITE_URL: 'javascript:alert(1)' })).toBeNull();
  });

  it('タグ: 公開URLが分かれば、画像とURLを絶対URLで付ける', () => {
    const tags = ogTags('https://ta1ka.github.io/street-parking-mvp/');
    const get = (k: string) => tags.find(t => (t.attrs.property ?? t.attrs.name) === k)?.attrs.content;
    expect(get('og:title')).toBe(OG_TITLE);
    expect(get('description')).toBe(OG_DESCRIPTION);
    expect(get('og:description')).toBe(OG_DESCRIPTION);
    expect(get('og:url')).toBe('https://ta1ka.github.io/street-parking-mvp/');
    expect(get('og:image')).toBe('https://ta1ka.github.io/street-parking-mvp/og.png');
    expect(get('og:image:width')).toBe(String(OG_IMAGE.width));
    expect(get('og:image:height')).toBe(String(OG_IMAGE.height));
    expect(get('twitter:card')).toBe('summary_large_image');
    expect(tags.every(t => t.tag === 'meta' && t.injectTo === 'head')).toBe(true);
  });

  it('タグ: 公開URLが分からなければ、画像とURLは付けない（相対URLは読まれないため）', () => {
    const tags = ogTags(null);
    const keys = tags.map(t => t.attrs.property ?? t.attrs.name);
    expect(keys).toContain('description');
    expect(keys).toContain('og:title');
    expect(keys.some(k => k.startsWith('og:image') || k === 'og:url')).toBe(false);
    expect(tags.find(t => t.attrs.name === 'twitter:card')?.attrs.content).toBe('summary');
  });

  it('説明は、リンクのカードで途中で切れにくい長さにおさめる', () => {
    expect(OG_TITLE.length).toBeLessThanOrEqual(40);
    expect(OG_DESCRIPTION.length).toBeLessThanOrEqual(120);
    expect(OG_DESCRIPTION).toContain('空き状況は分かりません');
  });
});
