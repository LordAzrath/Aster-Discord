#!/data/data/com.termux/files/usr/bin/bash
set -u
ROOT="$HOME/Aster"
TOKEN_FILE="$ROOT/.aster-notify-token"
STATE_DIR="$HOME/.local/state/aster"
PID_FILE="$STATE_DIR/aster.pid"
SETTINGS_FILE="$ROOT/data/notification-settings.json"
failures=0
warnings=0
ok() { printf '  [OK]   %s\n' "$1"; }
warn() { printf '  [WARN] %s\n' "$1"; warnings=$((warnings + 1)); }
bad() { printf '  [FAIL] %s\n' "$1"; failures=$((failures + 1)); }

echo "=== Aster Health Checkup ==="
echo "Date: $(date '+%Y-%m-%d %H:%M:%S %Z')"
echo
[ -d "$ROOT" ] && ok "Project directory exists" || bad "Project directory missing"
[ -f "$ROOT/.env" ] && ok "Local environment file exists (contents hidden)" || bad "Local .env is missing"
if command -v node >/dev/null 2>&1; then
  if node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=13)?0:1)"; then ok "Node $(node --version) (SQLite-compatible)"; else bad "Node 22.13+ required; found $(node --version)"; fi
else bad "Node.js unavailable"; fi
[ -d "$ROOT/node_modules" ] && ok "Node dependencies installed" || bad "node_modules missing; run Update"
[ -f "$ROOT/src/index.js" ] && ok "Bot entry point exists" || bad "Bot entry point missing"
if [ -f "$ROOT/scripts/aster-ai-diagnostics.js" ] && command -v node >/dev/null 2>&1; then
  node "$ROOT/scripts/aster-ai-diagnostics.js" "$ROOT/.env"
fi

if [ -f "$ROOT/scripts/aster-command.js" ] && [ -f "$ROOT/scripts/aster-command-map.json" ]; then
  if node - "$ROOT/scripts/aster-command-map.json" <<'NODE'
const fs = require('node:fs');
try {
  const map = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  if (!Array.isArray(map.commands) || map.commands.length < 20) process.exit(1);
  if (map.commands.some((entry) => !entry.command || !Array.isArray(entry.synonyms) || entry.synonyms.length < 3 || !Array.isArray(entry.orientations))) process.exit(1);
  const aliases = new Map();
  for (const entry of map.commands) {
    for (const phrase of [entry.command, ...entry.synonyms, ...entry.orientations]) {
      const key = String(phrase).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (aliases.has(key) && aliases.get(key) !== entry.command) process.exit(1);
      aliases.set(key, entry.command);
    }
  }
} catch { process.exit(1); }
NODE
  then
    ok "Unified command registry is valid (all commands have at least three synonyms)"
  else
    bad "Aster command registry is invalid or contains ambiguous aliases; run Update, then Shortcuts"
  fi
else
  bad "Unified command runner/registry is missing; run Update, then Shortcuts"
fi

# Inspect all matching processes instead of trusting a single PID file.
pids=()
for entry in /proc/[0-9]*; do
  [ -r "$entry/cmdline" ] || continue
  pid="${entry##*/}"
  cmd="$(tr '\0' ' ' < "$entry/cmdline" 2>/dev/null || true)"
  state="$(sed 's/.*) //' "$entry/stat" 2>/dev/null | cut -d' ' -f1)"
  if [[ "$cmd" == *"$ROOT/src/index.js"* && "$state" != "Z" && "$state" != "X" ]]; then pids+=("$pid"); fi
done
if [ "${#pids[@]}" -eq 1 ]; then
  ok "Exactly one Aster process running (PID ${pids[0]})"
  if [ -f "$PID_FILE" ] && [ "$(cat "$PID_FILE" 2>/dev/null)" = "${pids[0]}" ]; then ok "Service PID file matches the running process"; else warn "Service PID file is missing or out of sync; Status/Start will reconcile it"; fi
elif [ "${#pids[@]}" -gt 1 ]; then
  bad "Multiple Aster processes detected (${pids[*]}). Stop duplicates before restarting."
else
  warn "Aster is stopped; this is not itself a fault"
  [ ! -f "$PID_FILE" ] || warn "A stale PID file exists and will be reconciled by the service manager"
fi

# Surface restart supervision state so a crash-loop pause is diagnosable.
if [ -f "$STATE_DIR/restart-history" ]; then
  restart_count="$(awk '$1 ~ /^[0-9]+$/ { count++ } END { print count+0 }' "$STATE_DIR/restart-history")"
  if [ "$restart_count" -ge 5 ]; then
    bad "Automatic restarts are paused after repeated crashes; inspect logs/aster.log, fix the cause, then run Start manually"
  elif [ "$restart_count" -gt 0 ]; then
    warn "Supervisor has automatically restarted Aster $restart_count time(s) since the last manual Start"
  else
    ok "No automatic restarts recorded in the current supervision window"
  fi
fi

if [ -f "$TOKEN_FILE" ]; then
  token="$(cat "$TOKEN_FILE" 2>/dev/null || true)"
  if [[ "$token" =~ ^[a-f0-9]{64}$ ]]; then
    mode="$(stat -c '%a' "$TOKEN_FILE" 2>/dev/null || echo unknown)"
    [ "$mode" = "600" ] && ok "Companion polling token exists with private permissions" || warn "Companion token permissions are $mode (expected 600)"
    if command -v curl >/dev/null 2>&1; then
      health_body="$(mktemp "${TMPDIR:-$PREFIX/tmp}/aster-companion-health.XXXXXX" 2>/dev/null || mktemp)"
      status="$(curl --silent --show-error --max-time 3 -o "$health_body" -w '%{http_code}' -H "Authorization: Bearer $token" http://127.0.0.1:8787/api/companion/health 2>/dev/null || true)"
      case "$status" in
        200)
          health_state="$(node -e "try { const p=JSON.parse(require('node:fs').readFileSync(process.argv[1],'utf8')); if(typeof p.connected!=='boolean'||!Number.isInteger(p.pending)||!(p.lastPollAt===null||Number.isFinite(p.lastPollAt))) process.exit(2); console.log(p.connected?'connected':'waiting') } catch { process.exit(2) }" "$health_body" 2>/dev/null || echo invalid)"
          case "$health_state" in
            connected) ok "Companion is actively polling Aster (endpoint authenticated; pending queue: $(node -e "const p=JSON.parse(require('node:fs').readFileSync(process.argv[1],'utf8')); console.log(p.pending)" "$health_body" 2>/dev/null || echo unknown))" ;;
            waiting) warn "Companion endpoint is authenticated, but no recent poll is recorded; open Companion and tap Connect alerts" ;;
            *) bad "Companion health endpoint returned an unexpected response; reconnect alerts and inspect the dashboard" ;;
          esac
          ;;
        401) bad "Companion rejected its polling token; open Companion → Connect alerts again" ;;
        000|'') bad "Aster dashboard is unreachable on 127.0.0.1:8787; start Aster before checking Companion polling" ;;
        *) bad "Aster Companion health endpoint returned HTTP $status; check that Aster is updated and running" ;;
      esac
      rm -f "$health_body"
    else
      warn "curl unavailable; install it with: pkg install curl (needed for Companion polling diagnostics)"
    fi
  else
    bad "Companion polling token is malformed; reconnect alerts in Companion"
  fi
else
  bad "Companion polling token is missing; open Aster Companion → Connect alerts"
fi


# Check the local API without printing or placing its bearer token in curl's argv.
API_CREDENTIALS_FILE="$ROOT/data/api-credentials.json"
if [ -f "$API_CREDENTIALS_FILE" ]; then
  if command -v curl >/dev/null 2>&1 && command -v node >/dev/null 2>&1; then
    api_token="$(node -e "try { const p=JSON.parse(require('node:fs').readFileSync(process.argv[1],'utf8')); if(!/^[a-f0-9]{64}$/.test(p?.mcp?.token||'')) process.exit(2); process.stdout.write(p.mcp.token) } catch { process.exit(2) }" "$API_CREDENTIALS_FILE" 2>/dev/null || true)"
    if [[ "$api_token" =~ ^[a-f0-9]{64}$ ]]; then
      api_body="$(mktemp "${TMPDIR:-$PREFIX/tmp}/aster-api-health.XXXXXX" 2>/dev/null || mktemp)"
      api_status="$(printf 'header = "Authorization: Bearer %s"\n' "$api_token" | curl --config - --silent --max-time 3 -o "$api_body" -w '%{http_code}' http://127.0.0.1:8788/api/v1/health 2>/dev/null || true)"
      case "$api_status" in
        200)
          api_state="$(node -e "try { const p=JSON.parse(require('node:fs').readFileSync(process.argv[1],'utf8')); const pkg=require(process.argv[2]+'/package.json'); if(p.ok!==true||p.api!==pkg.version||typeof p.gatewayConnected!=='boolean') process.exit(2); console.log(p.gatewayConnected?'connected':'gateway-offline') } catch { process.exit(2) }" "$api_body" "$ROOT" 2>/dev/null || echo invalid)"
          case "$api_state" in
            connected) ok "Aster local API responds on 127.0.0.1:8788" ;;
            gateway-offline) warn "Aster local API responds, but Discord Gateway is offline" ;;
            *) bad "Aster API returned an unexpected health response" ;;
          esac
          ;;
        401) bad "Aster API rejected its local credential; inspect the private API credential file and restart Aster" ;;
        000|'') warn "Aster API is not responding on 127.0.0.1:8788 (Aster may be stopped)" ;;
        *) warn "Aster API returned HTTP $api_status" ;;
      esac
      rm -f "$api_body"
    else
      bad "Aster API credential file is malformed; do not edit or share its contents"
    fi
    unset api_token
  else
    warn "curl or Node.js unavailable; cannot check the local API"
  fi
else
  warn "Aster API credentials are not initialised; start Aster once"
fi

if [ -f "$SETTINGS_FILE" ]; then
  if command -v node >/dev/null 2>&1 && node -e "const p=require(process.argv[1]); if(!p||typeof p!=='object'||Array.isArray(p)) process.exit(1)" "$SETTINGS_FILE" >/dev/null 2>&1; then
    enabled="$(node -e "const p=require(process.argv[1]); console.log(Object.values(p).filter(v=>v===true).length)" "$SETTINGS_FILE" 2>/dev/null || echo 0)"
    disabled="$(node -e "const p=require(process.argv[1]); console.log(Object.values(p).filter(v=>v===false).length)" "$SETTINGS_FILE" 2>/dev/null || echo 0)"
    ok "Notification preferences file is valid ($enabled enabled, $disabled disabled)"
  else
    bad "Notification preferences file is invalid JSON; rename it and restart Aster to restore defaults"
  fi
else
  ok "Notification preferences use default settings (all categories enabled)"
fi

if command -v curl >/dev/null 2>&1; then
  dashboard="$(curl --silent --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/ 2>/dev/null || true)"
  case "$dashboard" in 200) ok "Local dashboard responds on 127.0.0.1:8787" ;; 000|'') warn "Dashboard is not responding (Aster may be stopped)" ;; *) warn "Dashboard returned HTTP $dashboard" ;; esac
fi

if [ -f "$ROOT/logs/aster.log" ]; then
  if grep -q "Native notifications are not connected" "$ROOT/logs/aster.log"; then warn "Recent log contains missing-notification-token messages; reconnect alerts after fixing the bridge"; fi
  if grep -q "Native Aster notification unavailable" "$ROOT/logs/aster.log"; then warn "Recent log contains notification bridge connection failures"; fi
  ok "Aster runtime log exists"
else
  warn "No runtime log exists yet"
fi

echo
echo "Health summary: $failures failure(s), $warnings warning(s)."
if [ "$failures" -gt 0 ]; then exit 1; fi
exit 0
