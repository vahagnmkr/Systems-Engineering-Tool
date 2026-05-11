#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PATTERN='statementScores|mentorExplanation|scoringMethodVersion|split_templates|JSON_ONLY_SUFFIX|SCORE_REQUIREMENT_SCHEMA|CHARACTERISTIC_WEIGHTS|analysis-job-enqueue|provider-access'

mapfile -t hits < <(
  rg -n \
    --glob '!**/node_modules/**' \
    --glob '!**/.next*/**' \
    --glob '!**/tsconfig.tsbuildinfo' \
    --glob '!apps/agent-runtime/dist/**' \
    --glob '!apps/agent-runtime/reports/**' \
    --glob '!exports/**' \
    --glob '!docs/**' \
    --glob '!scripts/verify-no-legacy-requirement-analysis.sh' \
    "$PATTERN" \
    apps scripts package.json || true
)

if [[ ${#hits[@]} -gt 0 ]]; then
  echo "Legacy requirement-analysis markers found:"
  printf '%s
' "${hits[@]}"
  exit 1
fi

echo "No legacy requirement-analysis markers found in active source."
