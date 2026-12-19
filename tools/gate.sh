#!/bin/sh
# Public quality gate for canvas: syntax check, full test suite, demo validation,
# and static export smoke test. Exits non-zero on the first failure.
set -eu

cd "$(dirname "$0")/.."

echo "==> syntax check"
for f in bin/canvas lib/*.mjs viewer/*.js runtime/*.js tools/*.mjs test/*.mjs; do
  node --check "$f"
done

echo "==> node --test"
node --test

echo "==> check examples/demo"
node bin/canvas check examples/demo

echo "==> export examples/demo smoke check"
TMP_EXPORT="$(mktemp -d "${TMPDIR:-/tmp}/canvas-gate-export.XXXXXX")"
trap 'rm -rf "$TMP_EXPORT"' EXIT
node bin/canvas export examples/demo "$TMP_EXPORT"
for f in index.html canvas.json viewer.js viewer.css viewer-icons/lucide.json viewer-icons/LICENSE-lucide.txt .nojekyll .canvas-export; do
  if [ ! -f "$TMP_EXPORT/$f" ]; then
    echo "error: expected exported file missing: $f" >&2
    exit 1
  fi
done

echo "gate: ok (syntax, tests, demo check, demo export)"
