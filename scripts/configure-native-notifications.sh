#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
TOKEN="${1:-}"
if [[ ! "$TOKEN" =~ ^[a-f0-9]{64}$ ]]; then
  echo "Usage: configure-native-notifications.sh <64-character-app-token>"
  exit 2
fi
umask 077
printf '%s' "$TOKEN" > "$ROOT/.aster-notify-token.tmp"
chmod 600 "$ROOT/.aster-notify-token.tmp"
mv -f "$ROOT/.aster-notify-token.tmp" "$ROOT/.aster-notify-token"
echo "Native Aster notifications connected. The token is stored locally with owner-only permissions."
