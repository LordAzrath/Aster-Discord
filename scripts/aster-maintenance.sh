#!/data/data/com.termux/files/usr/bin/bash
set -u
ROOT="$HOME/Aster"
cd "$ROOT" || { echo "Aster project directory not found."; exit 2; }
failures=0
warnings=0
run_check() {
  local label="$1"; shift
  echo
  echo "=== $label ==="
  if "$@"; then echo "[PASS] $label"; else echo "[FAIL] $label"; failures=$((failures + 1)); fi
}
echo "=== Aster Companion & Reliability Check (version $(node -p "require('./package.json').version" 2>/dev/null || echo unknown)) ==="
echo "Read-only: this command does not change dependencies, source files, settings, or credentials."
run_check "JavaScript and shell syntax" npm run check
run_check "Automated test suite" npm test
run_check "Local health checkup" bash "$ROOT/scripts/aster-health.sh"
echo
echo "=== Dependency security audit ==="
if npm audit --omit=dev --audit-level=high; then
  echo "[PASS] No high/critical production dependency advisories."
else
  echo "[WARN] Dependency audit could not complete cleanly (network, registry, or advisory findings). Review the output above."
  warnings=$((warnings + 1))
fi
echo
echo "=== Release policy ==="
echo "Aster is a local-first Discord bot/control centre for Android (Termux) and Windows."
echo "Member allowlists are retired; supported Discord actions execute autonomously after live permission checks. Model calls use free OpenRouter models only with an API key, explicit external-processing consent and owner activation; no paid service is used."
echo
echo "Maintenance summary: $failures failed check(s), $warnings warning(s)."
[ "$failures" -eq 0 ] || exit 1
exit 0
