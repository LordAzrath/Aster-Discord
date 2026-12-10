#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
INSTALLER="$ROOT/scripts/install-termux-boot.sh"
if [ ! -f "$INSTALLER" ]; then
  echo "Aster Termux:Boot installer not found: $INSTALLER"
  exit 1
fi
exec bash "$INSTALLER"
