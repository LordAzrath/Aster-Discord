#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
cd "$ROOT" || { echo "Aster folder not found at $ROOT"; exit 1; }
echo "=== Aster Run ==="
bash "$ROOT/scripts/update-aster.sh"
echo
echo "Starting Aster..."
bash "$ROOT/scripts/aster-service.sh" start
echo
echo "=== Aster status ==="
bash "$ROOT/scripts/aster-service.sh" status
echo
echo "=== Latest Aster output ==="
tail -n 30 "$ROOT/logs/aster.log" 2>/dev/null || true
echo
echo "Aster Run finished."
