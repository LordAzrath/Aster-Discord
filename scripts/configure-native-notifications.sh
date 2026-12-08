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
  echo "The local Companion polling token could not be verified. Reconnect alerts."
  exit 1
fi
echo "Companion polling token saved securely in ~/Aster (value hidden)."
echo "Aster will queue alerts locally; Companion will collect them while its alert service is active."
