#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
TOKEN_FILE="$ROOT/.aster-notify-token"
if [[ ! -f "$TOKEN_FILE" ]]; then
  echo "Companion polling token is missing. Open Aster Companion → Connect alerts first."
  exit 2
fi
TOKEN="$(cat "$TOKEN_FILE")"
if [[ ! "$TOKEN" =~ ^[a-f0-9]{64}$ ]]; then
  echo "Companion polling token is invalid. Reconnect alerts in Companion."
  exit 2
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required. Install it with: pkg install curl"
  exit 2
fi
BASE="http://127.0.0.1:8787"
echo "Queueing a test alert for Aster Companion…"
RESULT="$(curl --silent --show-error --fail --max-time 5 -X POST "$BASE/api/companion/test" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data '{}' 2>/dev/null)" || {
  echo "Aster's local dashboard is unreachable. Start Aster in Termux, then try again."
  exit 1
}
if ! printf '%s' "$RESULT" | grep -q '"queued":true'; then
  echo "Aster did not queue the test alert. Check notification preferences and Aster status."
  exit 1
fi
echo "Test alert queued. Companion's polling service must be active to display it."
echo "If it does not appear, open Companion → Connect alerts and check Android's notification permission."
