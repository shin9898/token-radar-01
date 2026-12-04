#!/usr/bin/env bash
# token-radar-01 の検証スクリプト（チケット114 の verify）
# 段を順に実行し、失敗したら段名を出して rc!=0 で止まる
set -u
cd "$(dirname "$0")/.."

# ハーネスの PATH に /usr/local/bin が無い環境でも node を見つけられるようにする
export PATH="/usr/local/bin:$PATH"

fail() { echo "verify: FAIL stage=$1" >&2; exit 1; }

# stage: env — node 22.18 以上
command -v node >/dev/null 2>&1 || fail env
NODE_VER="$(node --version | sed 's/^v//')"
awk -v v="$NODE_VER" 'BEGIN { split(v, a, "."); if (a[1] < 22 || (a[1] == 22 && a[2] < 18)) exit 1 }' || fail env
echo "verify: ok stage=env (node $NODE_VER)"

# stage: deps — 依存インストールと型チェック（package.json がある場合のみ）
if [ -f package.json ]; then
  if [ -f package-lock.json ]; then npm ci || fail deps; else npm install || fail deps; fi
  if [ -x node_modules/.bin/tsc ]; then node_modules/.bin/tsc --noEmit || fail deps; fi
fi
echo "verify: ok stage=deps"

# stage: smoke — スナップショットから board.json を生成する
SNAPSHOT="${SNAPSHOT:-}"
if [ -z "$SNAPSHOT" ]; then
  for cand in input/snapshot.json ../token-radar-01-kit/input/snapshot.json; do
    if [ -f "$cand" ]; then SNAPSHOT="$cand"; break; fi
  done
fi
[ -n "$SNAPSHOT" ] && [ -f "$SNAPSHOT" ] || fail smoke
OUT_DIR="$(mktemp -d)"
MAKEFUN_OUTPUT_DIR="$OUT_DIR" node main.ts --input "$SNAPSHOT" || fail smoke
[ -f "$OUT_DIR/board.json" ] || fail smoke
echo "verify: ok stage=smoke"

# stage: validate — board.json の行数（100 以上）と必須フィールド（implied value と farm plan）
# main.ts の出力は { rows: [{ implied_value_usd, farm_steps, ... }] }。他の綴りも受ける
BOARD="$OUT_DIR/board.json" node -e '
  const fs = require("fs");
  const data = JSON.parse(fs.readFileSync(process.env.BOARD, "utf8"));
  const rows = Array.isArray(data) ? data : (data.rows || data.board || data.protocols || data.items);
  if (!Array.isArray(rows) || rows.length < 100) { console.error("verify: rows=" + (rows && rows.length)); process.exit(1); }
  for (const r of rows) {
    if (r.implied_value_usd === undefined && r.impliedValue === undefined && r.implied_value === undefined) { console.error("verify: missing implied value"); process.exit(1); }
    if (r.farm_steps === undefined && r.farmPlan === undefined && r.farm_plan === undefined) { console.error("verify: missing farm plan"); process.exit(1); }
  }
' || fail validate
echo "verify: ok stage=validate"
echo "verify: all stages passed"
