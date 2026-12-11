# 利用状況の計測（Cloudflare Web Analytics）

どれくらい使われているか、表示が遅くないかを知るための計測です。Cookie を使わず、個人を追跡しない方式なので、Cookie の同意バナーは要りません。無料です。

- 読み込むのは `src/analytics.ts`。ビルド時に `VITE_CF_ANALYTICS_TOKEN` があるときだけ、Cloudflare の計測スクリプトを読み込みます。無ければ何も読み込みません。
- 送られるのは、開いたページのURL・参照元・ブラウザの種類・表示速度など。位置情報・検索地点・入力した文字は送りません（検索地点はURLに入れていないため）。共有リンク（`?seg=区間No.`）から開いたときは、区間No.がURLに含まれます。
- ブラウザで Do Not Track / Global Privacy Control を有効にしている人と、`privacy.html` の「この端末では計測しない」を押した人は計測しません。
- 送信先は `privacy.html`（プライバシーと外部送信）に書いてあります。計測サービスを変えるときは、このページも直します。

## 有効にする手順

1. https://dash.cloudflare.com で無料アカウントを作る（報告の受け口と同じアカウントでよい）。
2. 左メニューの **Analytics & Logs → Web Analytics** → **Add a site**。
3. Hostname に公開先のホスト名を入れる（例 `ta1ka.github.io`。独自ドメインにしたらそのドメイン）。
   「Automatic setup」ではなく、**JS スニペットを使う方式**を選ぶ（GitHub Pages は Cloudflare を経由していないため）。
4. 表示されたスニペットの `"token": "…"` の32桁の英数字をコピーする（秘密の値ではありません）。
5. GitHub のリポジトリで **Settings → Secrets and variables → Actions → Variables** タブ → **New repository variable**。
   名前 `CF_ANALYTICS_TOKEN`、値に手順4のトークンを入れて保存。
   - Variables の登録にはリポジトリの管理者権限が必要な場合があります。できなければリポジトリの持ち主に頼んでください。
6. main に push するか、Actions の「Deploy to GitHub Pages」を手動実行すると、計測入りで公開されます。
   数分後から Cloudflare の Web Analytics 画面に訪問数が出ます。

## 確かめ方

公開されたサイトを開き、ブラウザの開発者ツールの Network で `cloudflareinsights.com` への通信があれば有効です。
Do Not Track を有効にしたブラウザや、`privacy.html` で「この端末では計測しない」を押した後は、通信が出ないことも確認できます。

## 分かること・分からないこと

- 分かる: 訪問数、よく見られているページ、参照元（どこから来たか）、国、端末の種類、表示の速さ（Core Web Vitals）
- 分からない: 誰が使ったか、どこを検索したか、「満車だった」を何回押したか（ボタン操作の計測はできません）

ボタン操作の回数なども知りたくなったら、そのとき改めて方式と `privacy.html` の記載を検討します。
