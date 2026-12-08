#!/data/data/com.termux/files/usr/bin/bash
set -u
ROOT="$HOME/Aster"
CONFIG="$HOME/.termux/termux.properties"
failures=0
ok() { printf '  [OK]   %s\n' "$1"; }
warn() { printf '  [WARN] %s\n' "$1"; }
bad() { printf '  [FAIL] %s\n' "$1"; failures=$((failures + 1)); }

echo "=== Aster / Termux diagnostic ==="
echo "Date: $(date '+%Y-%m-%d %H:%M:%S %Z')"
echo "Termux home: $HOME"
if [ -d "$ROOT" ]; then ok "Aster folder exists"; else bad "Aster folder missing at ~/Aster"; fi
if [ -f "$ROOT/.env" ]; then ok "Local .env exists (contents not displayed)"; else bad "Aster .env is missing"; fi
if command -v node >/dev/null 2>&1; then ok "Node.js: $(node --version)"; else bad "Node.js is not installed"; fi
if command -v npm >/dev/null 2>&1; then ok "npm: $(npm --version)"; else bad "npm is not installed"; fi
if [ -d "$ROOT/node_modules" ]; then ok "Node dependencies installed"; else bad "node_modules missing; run Aster Update"; fi
if [ -f "$ROOT/src/index.js" ]; then ok "Bot entry point exists"; else bad "src/index.js missing"; fi
if [ -f "$ROOT/scripts/aster-service.sh" ]; then ok "Service manager exists"; else bad "Service manager missing"; fi
if [ -f "$CONFIG" ] && grep -Eq '^[[:space:]]*allow-external-apps[[:space:]]*=[[:space:]]*true[[:space:]]*$' "$CONFIG"; then
  ok "allow-external-apps=true"
else
  bad "allow-external-apps is not true in ~/.termux/termux.properties"
  echo "         Fix: bash scripts/configure-termux-companion.sh"
fi
if [ -x "$HOME/.shortcuts/Start" ] && [ -x "$HOME/.shortcuts/Stop" ] && [ -x "$HOME/.shortcuts/Diagnose" ]; then
  ok "Prefix-free Termux:Widget shortcuts installed"
else
  warn "Termux:Widget shortcuts incomplete; run Aster Shortcuts"
fi
if find "$HOME/.shortcuts" -maxdepth 1 -type f -name 'Aster *' -print -quit 2>/dev/null | grep -q .; then
  warn "Legacy Aster-prefixed Widget entries remain; run Aster Shortcuts to remove them"
else
  ok "No Aster-prefixed Termux:Widget entries"
fi
if [ -f "$ROOT/.aster-notify-token" ]; then
  if grep -Eq '^[a-f0-9]{64}
if declare -F Aster >/dev/null 2>&1; then
  if grep -q 'Doctor|Diagnose)' "$HOME/.bashrc" 2>/dev/null && grep -q 'Diagnose()' "$HOME/.bashrc" 2>/dev/null; then ok "Aster Diagnose command and alias installed"; else warn "Aster function exists but Diagnose alias is missing; reinstall shortcuts"; fi
else
  warn "Aster shell function is not loaded; run: source ~/.bashrc"
fi
if [ -f "$HOME/.local/state/aster/aster.pid" ]; then
  pid="$(cat "$HOME/.local/state/aster/aster.pid" 2>/dev/null || true)"
  if [[ "$pid" =~ ^[0-9]+$ ]] && [ -r "/proc/$pid/cmdline" ] && tr '\0' ' ' < "/proc/$pid/cmdline" | grep -Fq "$ROOT/src/index.js"; then
    ok "Aster PID file points to a live Aster process (PID $pid)"
  else
    warn "Aster PID file is stale; service status will attempt recovery"
  fi
else
  warn "Aster PID file is absent (Aster may simply be stopped)"
fi
if command -v gh >/dev/null 2>&1; then
  if gh auth status >/dev/null 2>&1; then ok "GitHub CLI authenticated"; else warn "GitHub CLI is installed but not authenticated (needed for Companion APK updates)"; fi
else
  warn "GitHub CLI not installed (needed only for Companion APK updates)"
fi
if [ -f "$ROOT/logs/aster.log" ]; then
  echo
  echo "Recent Aster log:"
  tail -n 8 "$ROOT/logs/aster.log" || true
else
  warn "No Aster log yet"
fi
echo
if [ "$failures" -eq 0 ]; then
  echo "Diagnostic complete: no required local setup failures found."
else
  echo "Diagnostic complete: $failures issue(s) need attention."
fi
if [ "$failures" -gt 0 ]; then exit 1; fi
exit 0
 "$ROOT/.aster-notify-token" && [ "$(stat -c '%a' "$ROOT/.aster-notify-token" 2>/dev/null || echo unknown)" = "600" ]; then
    ok "Native notification token configured with owner-only permissions"
  else
    warn "Native notification token exists but is invalid or has loose permissions; reconnect alerts in Companion"
  fi
else
  warn "Native Aster notifications not connected; use Companion → Connect alerts"
fi
if declare -F Aster >/dev/null 2>&1; then
  if grep -q 'Doctor|Diagnose)' "$HOME/.bashrc" 2>/dev/null && grep -q 'Diagnose()' "$HOME/.bashrc" 2>/dev/null; then ok "Aster Diagnose command and alias installed"; else warn "Aster function exists but Diagnose alias is missing; reinstall shortcuts"; fi
else
  warn "Aster shell function is not loaded; run: source ~/.bashrc"
fi
if [ -f "$HOME/.local/state/aster/aster.pid" ]; then
  pid="$(cat "$HOME/.local/state/aster/aster.pid" 2>/dev/null || true)"
  if [[ "$pid" =~ ^[0-9]+$ ]] && [ -r "/proc/$pid/cmdline" ] && tr '\0' ' ' < "/proc/$pid/cmdline" | grep -Fq "$ROOT/src/index.js"; then
    ok "Aster PID file points to a live Aster process (PID $pid)"
  else
    warn "Aster PID file is stale; service status will attempt recovery"
  fi
else
  warn "Aster PID file is absent (Aster may simply be stopped)"
fi
if command -v gh >/dev/null 2>&1; then
  if gh auth status >/dev/null 2>&1; then ok "GitHub CLI authenticated"; else warn "GitHub CLI is installed but not authenticated (needed for Companion APK updates)"; fi
else
  warn "GitHub CLI not installed (needed only for Companion APK updates)"
fi
if [ -f "$ROOT/logs/aster.log" ]; then
  echo
  echo "Recent Aster log:"
  tail -n 8 "$ROOT/logs/aster.log" || true
else
  warn "No Aster log yet"
fi
echo
if [ "$failures" -eq 0 ]; then
  echo "Diagnostic complete: no required local setup failures found."
else
  echo "Diagnostic complete: $failures issue(s) need attention."
fi
if [ "$failures" -gt 0 ]; then exit 1; fi
exit 0
