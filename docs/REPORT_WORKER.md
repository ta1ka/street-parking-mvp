# 報告フォームを登録不要で送れるようにする（Cloudflare Workers）

報告フォーム（`report.html`）は、`VITE_REPORT_ENDPOINT` が設定されていればそのURLへ報告をPOSTします。受け口は `server/report-worker.js`（Cloudflare Workers の無料プランで動く1ファイル）で、受け取った報告を GitHub Issue にします。

## 1. GitHub のトークンを作る（この Worker 専用）

1. https://github.com/settings/personal-access-tokens/new を開く（Fine-grained token）。
2. Repository access: **Only select repositories** → `ta1ka/street-parking-mvp`。
3. Permissions → Repository permissions → **Issues: Read and write**（他は付けない）。
4. 有効期限を決めて作成し、表示されたトークンをコピー（この画面でしか表示されません）。

## 2. Cloudflare に Worker を置く

1. https://dash.cloudflare.com で無料アカウントを作る。
2. Workers & Pages → Create → Worker を作成（名前の例: `street-parking-report`）→ Deploy。
3. 「Edit code」を開き、中身をすべて `server/report-worker.js` の内容に置き換えて Deploy。
4. その Worker の Settings → Variables and Secrets → Add で、種類を **Secret**、名前を `GITHUB_TOKEN`、値に手順1のトークンを入れて保存。
5. Worker のURL（`https://street-parking-report.〈あなたのサブドメイン〉.workers.dev`）をコピー。

トークンは Cloudflare のシークレットにだけ置き、サイトやリポジトリには書きません。

## 3. サイト側の切り替え

リポジトリ直下の `.env.production` に次の1行を置いてビルドすると、フォームが Worker へ送る形に変わります（URLは秘密ではありません）。

```
VITE_REPORT_ENDPOINT=https://street-parking-report.〈サブドメイン〉.workers.dev
```

## 受け口がしていること

- 送信元が `https://ta1ka.github.io` のときだけ受け付ける（`ALLOWED_ORIGIN` で変更可）。
- 報告のJSONを検査し、本文は Worker 側で組み立て直す。メールアドレス・電話番号・URLらしき文字列は削除。
- 同じ送信元からの連続送信（10分に6回以上）を断る（ベストエフォート）。
- 送信者のIPアドレスなどは Issue に書かない。
- 失敗時は、フォームに「送信できませんでした」と出る。

届いた Issue は、毎日の定期確認（`docs/REPORTS.md`）で処理されます。
