#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
TOKEN_FILE="$ROOT/.aster-notify-token"
if [[ ! -f "$TOKEN_FILE" ]]; then echo "Native notification token missing. Use Companion → Connect alerts."; exit 2; fi
TOKEN="$(cat "$TOKEN_FILE")"
if [[ ! "$TOKEN" =~ ^[a-f0-9]{64}$ ]]; then echo "Notification token is invalid. Reconnect alerts in Companion."; exit 2; fi
if ! command -v curl >/dev/null 2>&1; then echo "curl is required. Install it with: pkg install curl"; exit 2; fi
BASE="http://127.0.0.1:8789"
echo "Checking authenticated Companion notification bridge…"
if ! curl --fail --silent --show-error --max-time 3 -H "Authorization: Bearer $TOKEN" "$BASE/health"; then
  echo
  echo "Bridge unavailable. Check that Aster Companion notification access is enabled and reconnect alerts."
  exit 1
fi
echo
echo "Sending a test notification…"
curl --fail --silent --show-error --max-time 3 -X POST "$BASE/notify" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data '{"title":"Aster notification test","body":"The authenticated Aster → Companion → Android notification path is working."}'
echo
echo "Test notification accepted by Aster Companion."
