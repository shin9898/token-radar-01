# token-radar-01 Phase 1 設計書

状態: APPROVED
承認の根拠: 2026-12-04、代表（ユーザー）が Phase 1 の再投入（チケット114）と、本設計書を含む先行整備（チケット116）を承認した
材料（正本）: チケット114の実装計画、Phase 0 レポート（~/claude-queue/artifacts/token-radar-phase0-2026-11-25.md）、サイトの要件 https://make.fun/api/competitions/token-radar-01/requirements
対象: shin9898/token-radar-01
締切: 2026-12-14 19:00 JST

## 目的と成功条件

Phase 1 は、Phase 0 で疎通が証明された kit の土台に、データパイプラインと board.json 生成、ダッシュボードの土台を実装し、初回提出に使える bundle を用意する段階。提出（submit）は Phase 1 に含めない。
成功条件はチケット114の受け入れ基準どおり: board.json が 100 行以上で各行に implied value と farm plan を含むこと、ダッシュボードが board.json の実データをネットワークなしで 3 ビュー描画できること、kit の check で thinking_reproduces と thinking_revised が pass すること、bundle が生成されパスと sha256 が記録されること、scripts/verify.sh が通り結果レポートが残ること。

## Phase 0 の到達点（前提）

- kit の取得 → bundle → check が Mac 上で最後まで実行できた。bundle_sha256 は kit 側とサイト側（requirements の escrow.hashes.rules_sha256）で一致
- node は v22.18.0（/usr/local/bin/node）。ハーネスの PATH に /usr/local/bin が無いため、node や gh を使うコマンドでは PATH を先に通す
- main.ts のスタブが kit の input/snapshot.json からトークン未発行プロトコル 342 件を抽出し、board.json と data.js を出力できた
- check は 12 pass / 2 fail（thinking_reproduces 19.8%、thinking_revised）/ 6 skip / 5 at submission。2 件の fail は本実装をセッション内で書けば解消する種類

## リポジトリ構成

- main.ts: エントリポイント。スナップショットの読み込みから board.json の生成まで
- vendor/makefun-board.ts: kit starter のコピー（dossier.json の生成に使う。sha256 は kit.json の記載値と一致済み）
- dashboard/: board.json の実データを描画する静的ページ
- screenshots/: ダッシュボードのスクリーンショット置き場（dossier.json の材料）
- scripts/verify.sh: 本書と同時に用意する検証スクリプト（チケット114の verify）
- docs/phase1-design.md: 本書

## データパイプライン

1. 封印スナップショット（kit の input/snapshot.json。grader では /input/snapshot.json）を読む
2. 「まだトークンがない」プロトコルを抽出する。判定にはスナップショットのフィールド（トークン有無の判定材料）を使う
3. 取引されているもののラップ / ステーク派生（wrapped / staked derivative）を除外する。判定根拠（どのフィールド・名称パターンで派生とみなすか）をコード内コメントとレポートに残す。この除外ロジックが審査対象の肝
4. implied value を算定する（次節のモデル）
5. ランキングし、board.json（100 行以上、ウォッチリスト全件、各行に implied value と farm plan）と data.js を出力する。dashboard/ と screenshots/ を出力先へコピーする

## implied value モデル

- Phase 0 のスタブ（TVL × 0.5）を置き換える
- 入力は TVL、カテゴリ、類似ローンチ事例。前提と計算方法をコード内コメントとレポートに明記し、根拠のない数値は置かない
- 係数や補正を入れる場合は、レポートで説明できる範囲に限る

## ダッシュボード

- board.json の実データを、ネットワークなしで開ける静的ページとして描画する
- Phase 1 では 3 ビュー（ボード全体・プロトコル詳細・フィルタ適用）の土台まで。見た目の作り込みは Phase 2
- dossier.json は vendor/makefun-board.ts で生成する。screenshots/ が空のあいだは生成せず、スクリーンショット 3 枚が揃ってから生成する

## check の fail 解消方針

- thinking_reproduces: パイプライン、モデル、ダッシュボードをセッション内の編集で書き進める。分母の多くは vendor/makefun-board.ts（コピー、373 行）だが、自筆の実装行数で 30% を超える。外部で作ったファイルの丸ごと貼り付けや、リポジトリ外からの完成品コピーはしない（RULES の transcript gate の前提）
- thinking_revised: 同一ファイルが 2 メッセージ以上の編集で最終形になる進め方にする。まず動く版を作って実行し、検証結果に基づく意味のある改訂（除外漏れの修正、モデルの調整、境界ケースの処理追加）を同じファイルに重ねる

## bundle の方針

- 自動探索（--no-discover なし）はハングした実績があるため、最初から --no-discover --session <file> を使う。セッションが複数になったら各ファイルを --session で並べる

## 検証

- scripts/verify.sh が門。段は env（node 22.18 以上）→ deps（依存インストールと型チェック。package.json がある場合）→ smoke（スナップショットから board.json を生成）→ validate（board.json の行数と必須フィールド）。失敗したら段名を出して止まる

## 範囲外

- 提出（submit）
- 資格情報・鍵素材の読み取りと使用。repo_owner の判定（.makefun/owner.json の要否）は提出チケット側で扱う
- Phase 2 の範囲であるダッシュボードの見た目の作り込み
- prompt-origin（handed-off）の扱いの決定。Phase 0 レポートの申し送りのとおり、提出前に別途判断する未決事項として記録するに留める

## リスク

- kit の版ずれ: Phase 1 の開始時に kit を再取得し、bundle_sha256 をサイト側と再照合する
- スナップショットの形式変更: 読み込みの段で形式と件数をレポートに記録し、想定と違えば止まって報告する
