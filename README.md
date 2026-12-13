# アナリスト予想ヨーイドン（公開版キット）

登録なし・予想固定・採点と日々の経過だけの公開版。GitHub Pages + GitHub Actions で完結する。
サーバー常時稼働は不要、無料枠で収まる。

Antigravity への引き継ぎ指示は `HANDOFF_Antigravity.md` を先に読むこと。

## 中身

- `index.html` — 静的ページ。指標ごとの中央値・予想一覧・最新値との乖離を表示
- `data/forecasts.json` — 予想データ93件（Muse Space登録分と一致。形式は `data/forecasts.example.json`）
- `data/forecasts_space_raw.json` — Spaceの生エクスポート93件（変換の原典）
- `data/market.json` — 最新値。Actionsが毎日更新する
- `scripts/update_market.py` — FRED（キー不要）から S&P 500 / ドル円 / 日経平均 / ナスダック総合を取得
- `scripts/score.py` — 暫定・最終採点（点予想=誤差率、レンジ=的中＋幅、改定は初回と最新を両方採点）
- `.github/workflows/daily.yml` — 平日朝に市場データを更新してコミット
- `docs/2027-yooidon-seed.md` — 構想の種データと登録形式の提案

## 公開手順

1. GitHubに公開リポジトリを作り（作成はAchi本人）、この一式をpush
2. Settings → Pages → mainブランチ公開
3. Actionsが毎日 `data/market.json` を更新 → ページの経過表示が自動で進む
4. 2027年末、公式終値を `data/actuals.json` に入れて最終採点を確定

## TOPIX・ナスダック100の経過データ（週1手動更新）

TOPIXの公式日次データはJPXの有料サービス（TOPIX Web Service）で、無料の公式フィードが見つからなかった。
そのためTOPIXは**週1回、手動更新**で運用する（2026-12-11決定）。
`data/market.json` の `topix` の `value` と `as_of` を書き換えてコミットするだけ。
`scripts/update_market.py` は topix を上書きしない。
ナスダック100も取得先未選定のため当面は手動枠（`nasdaq100`）。
S&P 500・ドル円・日経平均・ナスダック総合はFREDで無料取得できる（数営業日の遅れあり。経過表示には十分、最終採点は公式終値で確定）。

## 著作権メモ

予想の数字・要旨・出典リンクのみ。レポート本文の転載はしない。
