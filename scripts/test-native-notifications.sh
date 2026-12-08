#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
TOKEN_FILE="$ROOT/.aster-notify-token"
if [[ ! -f "$TOKEN_FILE" ]]; then
  echo "Notification token is missing. Open Aster Companion → Connect alerts first."
  exit 2
fi
TOKEN="$(cat "$TOKEN_FILE")"
if [[ ! "$TOKEN" =~ ^[a-f0-9]{64}$ ]]; then
  echo "Notification token is invalid. Reconnect alerts in Companion."
  exit 2
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required. Install it with: pkg install curl"
  exit 2
fi
BASE="http://127.0.0.1:8789"
echo "Checking the authenticated Companion notification bridge…"
STATUS="$(curl --silent --max-time 3 -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$BASE/health" 2>/dev/null || true)"
case "$STATUS" in
  200) echo "Bridge is connected and Android reports notifications enabled." ;;
  401) echo "Companion rejected the token. Open the app and tap Connect alerts again."; exit 1 ;;
  503) echo "Bridge is running, but Android notifications or the Aster alert channel are disabled. Check Android notification settings."; exit 1 ;;
  000|'') echo "Companion bridge is unreachable. Open Aster Companion, enable Notification access, then tap Connect alerts."; exit 1 ;;
  *) echo "Companion bridge returned HTTP $STATUS. Reconnect alerts and check Android permissions."; exit 1 ;;
esac
echo "Sending a test notification…"
curl --fail --silent --show-error --max-time 3 -X POST "$BASE/notify" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data '{"title":"Aster notification test","body":"The authenticated Aster → Companion → Android notification path is working."}'
echo
echo "Companion accepted the test notification. Check Android's notification shade."
