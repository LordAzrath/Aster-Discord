#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
umask 077

ROOT="$HOME/Aster"
BACKUP_DIR="$ROOT/Aster Back Up"

if [ ! -d "$ROOT" ]; then
  echo "Aster project folder not found at $ROOT"
  exit 1
fi
command -v tar >/dev/null 2>&1 || { echo "tar is unavailable. Install it with: pkg install tar"; exit 1; }

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$BACKUP_DIR/Aster-backup-$STAMP.tar.gz"
TEMP_ARCHIVE="$ARCHIVE.partial"
cleanup() { rm -f "$TEMP_ARCHIVE"; }
trap cleanup EXIT

echo "=== Aster Backup ==="
echo "Source: $ROOT"
echo "Destination: $ARCHIVE"
echo "Excluding Git history, node_modules and backup folders."
echo

tar -czf "$TEMP_ARCHIVE" \
  --exclude='./.git' \
  --exclude='./node_modules' \
  --exclude='./Aster Back Up' \
  --exclude='./Aster-Backups' \
  -C "$ROOT" .

echo "Verifying archive..."
tar -tzf "$TEMP_ARCHIVE" >/dev/null
if tar -tzf "$TEMP_ARCHIVE" | grep -E '^\./(Aster Back Up|Aster-Backups)(/|$)' >/dev/null; then
  echo "Backup verification failed: archive contains its own backup directory."
  exit 1
fi

mv "$TEMP_ARCHIVE" "$ARCHIVE"
trap - EXIT
chmod 600 "$ARCHIVE"

echo
echo "[OK] Backup created and archive integrity verified."
ls -lh "$ARCHIVE"
echo "Keep this archive private: it includes local configuration and credentials."
