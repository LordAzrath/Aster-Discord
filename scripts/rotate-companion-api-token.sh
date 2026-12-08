#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
cd "$HOME/Aster"
node scripts/rotate-companion-api-token.js
bash scripts/aster-service.sh restart
