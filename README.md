# 路上パーキング＋満車時案内（MVP）

東京都内で、警視庁の「時間制限駐車区間」（パーキング・メーター／パーキング・チケット）を現在地から近い順に探すスマホ向けWebアプリです。到着して満車だったら「満車だった」を押すと、その区間を今回の検索から外します。そのうえで、次の路上区間と、周辺コインパーキングを探す外部リンクを同じ画面に出します。

- 構成: Vite + TypeScript + MapLibre GL JS（ネイティブアプリ・ログイン・決済・有料API・常設DBなし）
- 背景地図: OpenFreeMap（OpenStreetMap ベースのベクター地図、Liberty スタイルを2D化・日本語ラベル化）。登録・APIキー不要、利用無料、出典表示が条件です。取得できない場合は国土地理院「地理院タイル（標準地図）」に自動で切り替えます
- 位置情報: ボタンを押したときだけ取得します。保存も送信もしません

## 起動方法

Node.js 20 以上が必要です。

```bash
npm install
npm run dev          # http://localhost:5173 （PCブラウザの開発者ツールでスマホ幅表示）
npm run build        # 型チェック + dist/ に本番ビルド
npm run preview      # dist/ を http://localhost:4173 で配信
npm test             # 単体テスト（判定ロジック・距離・検索・満空正規化）
```

### スマホ実機で試す

位置情報は **HTTPS または localhost** でしか使えません。同じWi-Fiのスマホから試すときは、自己署名証明書のHTTPSで起動してください。

```bash
HTTPS=1 npm run dev  # https://<PCのIPアドレス>:5173 をスマホで開く（証明書の警告を承認）
```

HTTPのままでも、「地図の中心で」「タップで指定」で検索地点を指定すれば動きます。

### 判定時刻を固定して確認する

URLに `?at=2026-12-08T10:00`（日本時間）を付けると、その時刻で判定します。画面上部に「（指定）」と表示されます。深夜・日曜・祝日・正月の表示確認に使います。

### ブラウザE2Eテスト（任意）

```bash
npm i -D playwright && npx playwright install chromium
npm run build && npm run preview &   # 別ターミナルでも可
npm run test:e2e                     # スマホ幅(390x844)で主要フローと異常系を確認
```

## GitHub Pages で公開する（友達に試してもらう）

`.github/workflows/pages.yml` で、`main` に push するたびに `dist/` をビルドしてデプロイします（`vite.config.ts` は `base: './'` なのでサブパスでも動きます）。

1. リポジトリを **Public** にします（無料プランの GitHub Pages は公開リポジトリのみ対応）
2. Settings → Pages → Build and deployment の Source を **GitHub Actions** にします
3. Actions の「Deploy to GitHub Pages」が成功すると、`https://<ユーザー名>.github.io/<リポジトリ名>/` で開けます（HTTPSなのでスマホの位置情報も使えます）

公開URLを開くとリポジトリの中身（コード・取り込んだ公式データ）も誰でも見られる状態になります。

## 画面でできること

1. **現在地から探す**: 今の時間帯に案内上利用できそうな区間を、区間の線までの最短直線距離（「直線約○m」）で近い順に出します。初期の範囲は半径1kmで、500m・3kmに変えられます。
2. **目的地付近で探す**: 地図を動かして「地図の中心で」を押すか、「タップで指定」で地図をタップします。位置情報を拒否された場合は、自動で指定モードになります。
3. **候補カード**: 最寄り1件を大きく出し、次点を一覧にします。地図の線とカードは連動します（カードを選ぶと地図が移動し、線をタップするとカードが開きます）。カードには距離、手数料、最大駐車時間（延長不可）、利用時間帯、休止日（日曜・休日、1/1〜3など）、メーター／チケットの別、貨物車用枠・標章車専用枠・二輪車可を出します。
4. **満車だった**: 選択中の区間を今回の検索から外します。検索地点は変えずに次の候補を選び、その直下に周辺コインパーキングの外部リンクを出します。「取り消す」で戻せ、複数外したときは「全て戻す」も使えます。この操作は端末内のメモリにしか残らず、他の利用者には表示されません。検索地点を変えるとリセットされます。
5. **ナビ**: 選んだ区間のカードの「Googleマップでナビ」「Appleマップでナビ」で、公式URL仕様（Google Maps URLs の `dir`、Apple Map Links の `daddr`）を使ってナビアプリを開きます。目的地は区間上で検索地点に近い点（目安）です。
6. **外部の民間駐車場検索**: PPPark!、Apple マップ、Google マップへのリンクです（後述）。

表示ルール:
- 「案内上の利用時間内」と「空車」は別のものです。満空データが無いので、路上区間は常に **満空不明** と表示します。
- 利用時間外は「利用時間外（駐車禁止の場合があります）」と表示します。**無料で駐車可とは表示しません。**
- 料金や時間が欠けているとき、推測では埋めず「不明（標識で確認）」とします。曜日・祝日・時間帯の条件を判定できないときは **要確認** です。
- 判定は日本時間で行います。祝日は内閣府CSVに載っている年の範囲だけ判定し、範囲外の日付で休日条件がある区間は「要確認」になります。
- 距離は直線です。車での所要時間や、進入できる道路側は推定しません。
- 区間は公式データの線で描きます。「地図アプリ」で開く点は区間上で検索地点に最も近い点で、案内の目安です。1台分の駐車枠の座標ではありません。
- 最終的には現地の標識・路面表示を確認してもらう旨を、カードと「ⓘ」に書いています。

## データ

### 出典・ライセンス

| データ | 出典 | ライセンス |
|---|---|---|
| 時間制限駐車区間（形状 `parkingmeter.geojson`、属性 `parkingmeter_attr.csv`） | 警視庁「時間制限駐車区間案内地図」オープンデータ https://parking-meter.jp/download | CC BY 4.0（加工あり） |
| 祝日 | 内閣府「国民の祝日について」 `syukujitsu.csv` https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html | 内閣府ウェブサイトの利用規約に従う |
| 背景地図 | OpenFreeMap https://openfreemap.org/ （© OpenMapTiles, Data from OpenStreetMap） | OSM: ODbL、出典表示 |
| 背景地図（予備） | 国土地理院 地理院タイル（標準地図） https://maps.gsi.go.jp/development/ichiran.html | 国土地理院コンテンツ利用規約（出典表示） |

画面では、地図右下の出典表示と、右上「ⓘ」のダイアログに、出典・ライセンス・データ更新日・取り込み日時・加工内容を出しています。

### 実ファイルで確認した内容（2026-12-08時点）

- `parkingmeter.geojson`: FeatureCollection、752件、MultiLineString（CRS84）。内部名は `20251001_parkingmeter`。ダウンロードページの表記では最終更新日は 2026年4月1日 です。
- `parkingmeter_attr.csv`: UTF-8、752行。列は `識別id, 利用時間, 制限時間, 手数料, 制限事項1, 制限事項2, 種別, 普通車, 貨物用有り, 二輪車, 標章車専用有り` です。
- **結合キーは `識別id`** で、両ファイルとも重複・欠けはありません。GeoJSONにも同じ属性が入っていますが、属性はCSVを正とし、差分があれば警告を出します。
- 値の種類: 利用時間13種（例 `09:00-19:00`）、制限時間 20/40/60分、手数料 100/200/300円、制限事項1 は `日曜・休日を除く`／`土・日曜、休日を除く`／空、制限事項2 は全件 `１月１日〜３日を除く`、種別はメーター634件・チケット118件です。
- 300円・60分は全区間一律ではありません（100円・200円、20分・40分の区間もあります）。
- 工事休止情報（ https://www.keishicho.metro.tokyo.lg.jp/kotsu/hairyo/tadashi_pking/kyushi.html ）は、番号・住所・期間を書いたPDFで、`識別id` との対応がありません。**MVPでは自動反映していません**。カードに「工事休止は反映していません」とリンクを出しています。

### 加工内容（`scripts/build-data.mjs`）

- 属性CSVとGeoJSONを `識別id` で結合します（属性はCSV、形状はGeoJSON）
- 座標を小数点以下6桁（約0.1m）に丸めます
- 利用時間を開始・終了の分に変換します。制限事項は既知の文言だけを判定コードにし、未知の文言は `UNKNOWN`（画面では「要確認」）にします
- 欠損や解釈できない値は `null` のまま残し、推測で埋めません
- 出力: `public/data/segments.geojson`、`public/data/holidays.json`、`public/data/meta.json`（出典・ハッシュ・警告・加工内容）

### 公式データの更新

```bash
npm run data:update -- --source-updated=YYYY-MM-DD
#   = data:fetch（公式URLから data/raw/ にダウンロード）
#   + data:build（結合・検証して public/data/ を生成）
# --source-updated にはダウンロードページの「最終更新日」を入れる（ファイル自体には含まれないため）
```

取得に失敗しても、既存の `data/raw/` は上書きしません。

#### 手動で取り込む（ダウンロードできない環境向け）

1. ブラウザで https://parking-meter.jp/download を開き、`parkingmeter.geojson` と `parkingmeter_attr.csv` を保存します
2. https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html から `syukujitsu.csv` を保存します（Shift_JISのままで可）
3. 3つとも `data/raw/` に置き、`npm run data:build -- --source-updated=YYYY-MM-DD` を実行します

列名が変わった場合、ビルドは止まり、実ファイルの列名を表示します。

> **この版の `data/raw/` について**: 開発環境から公式サイトに直接つながらなかったため、ユーザー端末の内蔵ブラウザで公式ファイルを取得し、中身を開発環境へ転送して再構成しました。属性CSVは原本と同じ内容（UTF-8）、GeoJSONは座標を小数6桁に丸めたものです。手元で `npm run data:update -- --source-updated=2026-04-01` を実行すると、原本から作り直せます。

### 実データとデモの境界

| 項目 | 状態 |
|---|---|
| 路上区間の位置（線）・料金・最大駐車時間・利用時間帯・休止曜日・種別 | **実データ**（警視庁オープンデータ） |
| 祝日判定 | **実データ**（内閣府CSV、2024〜2027年） |
| 路上区間の満空 | **データなし** → 常に「満空不明」 |
| 工事・イベント等による休止 | **未反映**（公式ページへのリンクのみ） |
| 民間駐車場の位置・満空・料金 | **アプリ内には表示しない**。外部サイトへのリンクのみ |

デモデータは同梱していません。`meta.json` の `dataset` を `"demo"` にしたデータを置くと、画面上部に「デモデータ」と表示されます。

## 民間駐車場（外部リンクと、将来のAPI接続箇所）

### 初版の外部リンク（`src/private-parking/links.ts`）

- **PPPark!**: 公式の「駐車場検索ボタン」HTML生成ツール（ https://pppark.com/tools/search_button/ 、データ利用案内 https://pppark.com/service/utl/ ）が出力するリンク `https://pppark.com/search/?@{緯度},{経度}` を使い、検索地点を渡します。
- **Apple マップ**: 公式の Map Links 仕様の `q=駐車場&sll={緯度},{経度}` で、地点を基準に検索します。
- **Google マップ**: 公式の Maps URLs（`api=1`）では検索の基準地点を渡せないため、地図表示（`map_action=map&center=`）で地点を引き継ぎます。

PPPark!等のページのスクレイピングや、非公開APIは使っていません。有料API（PPPark! 駐車場検索API等）の契約・キーが無いので、民間駐車場の満空・料金はアプリ内に出さず、「空き・料金は外部サイトで確認」と書いています。

### 許諾済みAPIを後からつなぐ箇所

データ取得部分は画面から分離しています。

- `src/private-parking/types.ts`: `PrivateParkingProvider` インターフェースと `PrivateParkingLot` 型。状態は `vacant | full | unknown`（空車／満車／不明）で、`source`（情報元）と `updatedAt`（更新時刻）を持ちます。
- `src/private-parking/normalize.ts`: **満空を正規化する唯一の入口**です。更新時刻が無い、15分より古い、未来すぎる、想定外の値のどれかに当たれば「不明」にします。取得失敗は `status: 'error'` で返し、「空車」にはしません。
- `src/private-parking/providers.ts`: 既定は `DisabledProvider`（何もしない）です。`.env` に `VITE_PRIVATE_PARKING_ENDPOINT` を設定すると `HttpProxyProvider` に切り替わり、自前サーバーを呼びます。
- `server/private-parking-proxy.example.mjs`: サーバー側プロキシの雛形です。**APIキーはサーバーの環境変数にだけ置き**、ブラウザには渡しません。`fetchFromLicensedApi()` を契約先APIの仕様に合わせて実装します。
- 画面側（`src/main.ts` の `externalHtml`）は、`ok` なら一覧に情報元と更新時刻を添えて出し、`error`・`disabled` なら外部リンクだけを出します。

## ファイル構成

```
scripts/fetch-official.mjs   公式データのダウンロード
scripts/build-data.mjs       結合・検証・正規化 → public/data/
data/raw/                    取り込み元ファイル（公式データ）
public/data/                 アプリが読むデータ（生成物）
src/main.ts                  画面・地図・操作
src/rules.ts                 利用条件の判定（日本時間・祝日・要確認）
src/geo.ts                   区間（折れ線）への最短直線距離
src/search.ts                候補の絞り込み・並べ替え
src/private-parking/         民間駐車場（外部リンク／将来のAPI層）
server/                      APIキーを持つサーバー側プロキシの雛形
tests/                       単体テスト・E2Eテスト
```

## 既知の制約

- 路上区間の満空は分かりません。
- 工事・イベント等による休止は反映していません。
- 住所・駅名での検索はありません。目的地付近は地図操作で指定します。
- 区間の名称・住所は公式データに無いため、`No.{識別id}` で表示します。
- 「満車だった」の記録はタブを閉じると消えます（意図的に保存していません）。
