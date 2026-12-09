# 利用者の報告の確認と修正の手順

報告フォーム（`report.html`）から届いた報告は、GitHub Issue（ラベル「判定の間違い」）になります。本文の末尾に機械読み取り用の JSON（`src/report-core.ts` の `Report`）が入っています。

## 定期確認（自動実行）で行うこと

1. 未処理の報告を一覧する
   `gh api "repos/ta1ka/street-parking-mvp/issues?state=open&per_page=100"` から、タイトルが「判定の間違い:」で始まるものを読む（ラベルは権限がないと付かないため、タイトルで判定）。
2. 各報告について、本文の JSON を `parseReport` の形式で読み、次と突き合わせる
   - 警視庁データ（`public/data/segments.geojson`）の料金・最大時間・利用時間
   - JARTIC 照合結果（`public/data/restrictions.json`）の駐車可・駐車禁止
3. 判断
   - 公開データの読み違い・照合ミスとして説明がつく → `scripts/` やデータを直す（コードの修正）。
   - 公開データと食い違う標識の報告 → `public/data/overrides.json` に `status: "reported"` で追加（判定は変えず、カードに「利用者から報告あり（確認中）」と出る）。
   - 同じ区間・同じ内容の報告が2件以上、または taichi さんが確認した → `status: "verified"` にして判定に反映。
   - 個人情報・いたずら・内容が判断できないもの → 反映しない。
4. 反映したら `npm test` と `npm run build` を通して main にプッシュ（GitHub Pages に自動で反映）。Issue には何をしたかをコメントし（末尾に生成元の注記）、verified にしたものは閉じる。
5. 結果を taichi さんに短く報告する。

## overrides.json の形式

```json
{
  "updatedAt": "2026-12-10",
  "segments": {
    "13": {
      "status": "reported",
      "issues": [12],
      "note": "駐車禁止 19:00〜21:00（現地で確認との報告）",
      "rules": [{ "kind": "駐車禁止", "from": "19:00", "to": "21:00", "days": "毎日" }],
      "updatedAt": "2026-12-10"
    }
  }
}
```

`limitMin`・`feeYen`・`hours`（["09:00","19:00"]）も指定できます。`verified` のものだけが判定に使われます。
