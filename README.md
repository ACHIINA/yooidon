# Consensus Scorecard — 2027年市場見通し比較・採点サイト

主要金融機関・リサーチ部門・アナリスト・公的機関が公表した2027年の市場見通し（TOPIX・S&P 500・日経平均・ドル円・ナスダック・実質GDP）を事前固定で記録し、日々の市場実績との乖離と最終的な的中精度を可視化・採点する静的サイトです。

GitHub Pages と GitHub Actions のみで完結し、平日朝に最新の市場値を自動更新します。

- **公開サイト**: https://achiina.github.io/consensus-scorecard/

## 構成

- `index.html` / `app.js` / `styles.css` — 指標ごとの予想分布グラフ・中央値・レーン別フィルタ・詳細モーダル
- `data/forecasts.json` — 収録予想データ（93件）
- `data/market.json` — 最新市場値（GitHub Actions が平日朝に自動更新）
- `scripts/update_market.py` — Yahoo Finance（フォールバック：FRED）および Yahoo!ファイナンス日本から全6指標（S&P 500・ドル円・日経平均・ナスダック総合・ナスダック100・TOPIX）を自動取得
- `scripts/score.py` — 暫定・最終採点（点予想＝誤差率、レンジ予想＝的中判定＋レンジ幅、改定時は初回と最新の両方を採点）
- `.github/workflows/daily.yml` — 平日 07:30 JST に市場データを更新して自動コミット

## 採点・データの扱い

- 対象日までの順位・乖離は最新市場値に対する**暫定（経過）表示**です。
- 2027年末の公式終値を `data/actuals.json` に記録して最終採点を確定します。
- 同一機関でも「リサーチ公式」と「CEOコメント」は別レーンで記録しています。
- 著作権に配慮し、予想数値・要旨・出典リンクのみを掲載しています（レポート本文の転載なし）。
