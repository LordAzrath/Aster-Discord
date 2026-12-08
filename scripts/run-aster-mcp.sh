#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
cd "$HOME/Aster"
if [ ! -f data/api-credentials.json ]; then
  echo "Aster API credentials are not initialised. Start Aster once, then run this command again." >&2
  exit 1
fi
exec node src/mcp-server.js
