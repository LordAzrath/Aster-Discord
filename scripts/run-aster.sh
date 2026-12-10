#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
cd "$ROOT" || { echo "Aster folder not found at $ROOT"; exit 1; }

echo "=== Aster Run ==="
echo "Using the code and dependencies already installed."
echo "Run does not fetch GitHub changes or install/update packages."

if [ ! -d "$ROOT/node_modules" ]; then
  echo "Dependencies are missing. Run Update first:"
  echo "  bash $ROOT/scripts/update-aster.sh"
  exit 1
fi
if [ ! -f "$ROOT/.env" ]; then
  echo "Missing $ROOT/.env. Configure the Discord token locally first."
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed."
  exit 1
fi
if ! node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=13)?0:1)"; then
  echo "Aster 1.2.5 requires Node.js 22.13 or newer for its built-in SQLite engine. Update Node.js, then retry."
  exit 1
fi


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
