#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
TOKEN="${1:-}"
if [[ ! "$TOKEN" =~ ^[a-f0-9]{64}$ ]]; then
  echo "Usage: configure-native-notifications.sh <64-character-app-token>"
  exit 2
fi
umask 077
mkdir -p "$ROOT"
printf '%s' "$TOKEN" > "$ROOT/.aster-notify-token.tmp"
chmod 600 "$ROOT/.aster-notify-token.tmp"
mv -f "$ROOT/.aster-notify-token.tmp" "$ROOT/.aster-notify-token"
if [ "$(cat "$ROOT/.aster-notify-token")" != "$TOKEN" ] || [ "$(stat -c '%a' "$ROOT/.aster-notify-token" 2>/dev/null || echo unknown)" != "600" ]; then
  echo "The local notification token could not be verified. Reconnect alerts."
  exit 1
fi
echo "Notification token saved securely in ~/Aster (value hidden)."
if ! command -v curl >/dev/null 2>&1; then
  echo "curl is unavailable, so the Companion listener could not be health-checked."
  echo "Install it with: pkg install curl"
  exit 1
fi
for attempt in 1 2 3 4 5 6; do
  status="$(curl --silent --max-time 2 -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8789/health 2>/dev/null || true)"
  case "$status" in
    200)
      echo "Native notifications connected: Companion bridge is reachable and Android alerts are enabled."
      exit 0
      ;;
    401)
      echo "Companion rejected the new token. Close and reopen Companion, then tap Connect alerts again."
      exit 1
      ;;
    503)
      echo "Companion bridge is running, but Android notifications or the Aster alert channel are disabled."
      echo "Enable Notification access and Post notifications for Aster Companion, then reconnect."
      exit 1
      ;;
  esac
  sleep 1
done
echo "The token is saved, but the Companion bridge did not respond on 127.0.0.1:8789."
echo "Open Aster Companion, enable Notification access, tap Connect alerts, and run Health Checkup."
exit 1
