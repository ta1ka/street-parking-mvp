// ⓘ（データと注意事項）の内容
import { suspensionStore } from '../suspensions';
import { $, esc } from './dom';
import { state } from './state';

export function renderInfo() {
  const m = state.meta;
  const s = m?.source;
  $('info-body').innerHTML = !m || !s ? '<p>データ情報を読み込めていません。</p>' : `
    <h2>データと注意事項</h2>
    <h3>出典</h3>
    <p>${esc(s.publisher)}「${esc(s.name)}」（<a href="${esc(s.downloadPage)}" target="_blank" rel="noopener">ダウンロードページ</a>）<br>
    ライセンス: <a href="${esc(s.licenseUrl)}" target="_blank" rel="noopener">${esc(s.license)}</a><br>
    データ更新日（公式ページ表記）: ${esc(s.sourceUpdated ?? '不明')} ／ ファイル内名称: ${esc(s.geojsonName ?? '不明')}<br>
    取り込み: ${esc(s.fetchedAt ?? '不明')} ／ 変換: ${esc(m.builtAt)}<br>
    区間数: ${m.counts.segments}（${m.dataset === 'demo' ? '<b>デモデータ</b>' : '公式データ'}）</p>
    <h3>加工内容</h3><ul>${m.processing.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
    ${m.notes.length ? `<h3>備考</h3><ul>${m.notes.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
    ${state.restrictions ? `<h3>駐車規制（時間外の駐車禁止）</h3><p>出典：「${esc(state.restrictions.source.name)}」（${esc(state.restrictions.source.publisher)}）（<a href="${esc(state.restrictions.source.page)}" target="_blank" rel="noopener">${esc(state.restrictions.source.page)}</a>）（${esc(state.restrictions.source.usedOn ?? '')}に利用）を加工して作成。データの版: ${esc(state.restrictions.source.dataMonth ?? '不明')}。<a href="${esc(state.restrictions.source.terms)}" target="_blank" rel="noopener">利用規約</a></p>
    <ul><li>照合方法: ${esc(state.restrictions.method)}。照合できたのは ${state.restrictions.counts.segmentsWithRules} / ${m.counts.segments} 区間です。</li>
    <li>片側だけの規制は、データ上どちら側か分からないため「片側のみ（どちら側か不明）」と表示します。</li>
    <li>規制が見つからない場合も「停められる」とは表示しません。交差点・横断歩道付近など法令による駐車禁止はデータにありません。</li></ul>` : ''}
    <h3>祝日</h3><p>${esc(m.holidays.source?.name ?? '祝日データなし')}。判定できる範囲: ${esc(m.holidays.coverage ? `${m.holidays.coverage.from}〜${m.holidays.coverage.to}` : 'なし')}。範囲外の日は「要確認」と表示します。</p>
    <h3>表示の意味</h3><ul>
      <li>「案内上の利用時間内」は公式データの利用時間・曜日条件を日本時間で判定したものです。空車かどうかは分かりません（満空不明）。</li>
      <li>利用時間外は駐車禁止の場合があります。「無料で駐車可」ではありません。</li>
      <li>距離は検索地点から区間の線までの直線距離です。車での所要時間や進入できる道路側は推定していません。</li>
      <li>工事休止: 警視庁の<a href="${esc(s.suspensionPage)}" target="_blank" rel="noopener">工事休止関連情報</a>（PDF）の設置場所の住所を、国土地理院の地名検索で地図上の位置にし、近くの区間に「休止している可能性（参考）」として表示しています${suspensionStore.data ? `（${esc(suspensionStore.data.source.pageUpdated)}更新分、${suspensionStore.data.counts.matchedSites}/${suspensionStore.data.counts.sites}か所を照合）` : ''}。緊急工事・警視庁以外の工事・イベント・故障等による休止は含まれません。</li>
      <li>使い方・注意事項は<a href="${esc(s.usagePage)}" target="_blank" rel="noopener">警視庁「使用方法と注意事項」</a>を参照してください。最終的には現地の標識・路面表示に従ってください。</li>
      <li>「満車だった」はこの端末での今回の検索にだけ反映され、他の利用者には共有されません。</li>
      <li>「ここに停めた」は、押した時刻から区間の最大時間（データに無い場合は指定した停めたい時間）までの残りを表示します（メーター時間が先に終わるときはその時刻まで）。区間No.・時刻・区間上の点をこの端末に保存し、送信しません。画面を閉じている間は知らせないので、確実に知らせてほしいときは「カレンダーに登録」を使ってください。現地の標識・メーターの表示を優先してください。</li>
      <li>位置情報はボタンを押したときだけ取得し、保存・送信しません（外部サイトのリンクを開いた場合は、その検索地点がリンク先に渡ります）。外部に送られる情報の一覧は<a href="privacy.html">プライバシーと外部送信</a>にあります。</li>
    </ul>
    <h3>駅名・住所で探す</h3><ul>
      <li>駅の位置: 「<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html" target="_blank" rel="noopener">国土数値情報（鉄道データ）</a>」（国土交通省）（<a href="https://creativecommons.org/licenses/by/4.0/deed.ja" target="_blank" rel="noopener">CC BY 4.0</a>）を加工して作成。駅のホームの中心を駅の位置としています（出入口の位置ではありません）。駅名の照合は端末内で行い、外部には送りません。</li>
      <li>住所: 国土地理院の地名検索（地理院地図の検索で使われているもの。<a href="https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html" target="_blank" rel="noopener">国土地理院コンテンツ利用規約</a>）。入力した文字だけを国土地理院に送ります（現在地は送りません）。都内の結果だけを表示します。使えないときも駅名検索は使えます。</li>
    </ul>
    <h3>背景地図</h3><p><a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>（© OpenMapTiles, Data from OpenStreetMap）。取得できない場合は<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院 地理院タイル（標準地図）</a>。</p><h3>ナビ</h3><p>「Googleマップでナビ」「Appleマップでナビ」の目的地は、区間上で検索地点に近い点（目安）です。1台分の枠の位置や進入できる方向は保証しません。</p>`;
}
