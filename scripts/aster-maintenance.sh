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
echo "=== Aster 1.2.8 Historian & Memory Intelligence Check ==="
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
echo "1.2.8 adds a bounded Historian timeline and explicit owner-cued Memory review proposals while preserving existing reliability and security safeguards."
echo "No AI provider, model calls, paid service, cloud sync, automatic Memory promotion or autonomous Discord administration is enabled."
echo
echo "Maintenance summary: $failures failed check(s), $warnings warning(s)."
[ "$failures" -eq 0 ] || exit 1
exit 0
