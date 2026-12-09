#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
umask 077

ROOT="$HOME/Aster"
STORAGE_ROOT="$HOME/storage/shared"
BACKUP_DIR="$STORAGE_ROOT/Aster/Aster-Backups"

if [ ! -d "$ROOT" ]; then
  echo "Aster project folder not found at $ROOT"
  exit 1
fi
if [ ! -d "$STORAGE_ROOT" ]; then
  echo "Shared internal storage is not available to Termux."
  echo "Run: termux-setup-storage"
  echo "Then grant storage permission and retry Backup."
  exit 1
fi
command -v tar >/dev/null 2>&1 || { echo "tar is unavailable. Install it with: pkg install tar"; exit 1; }
mkdir -p "$BACKUP_DIR"
if [ ! -w "$BACKUP_DIR" ]; then
  echo "Backup folder is not writable: $BACKUP_DIR"
  echo "Check Android storage permission for Termux."
  exit 1
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$BACKUP_DIR/Aster-backup-$STAMP.tar.gz"
TEMP_ARCHIVE="$ARCHIVE.partial"
cleanup() { rm -f "$TEMP_ARCHIVE"; }
trap cleanup EXIT

echo "=== Aster Backup ==="
echo "Source: $ROOT"
echo "Destination: $ARCHIVE"
echo "Saving to Internal storage/Aster/Aster-Backups."
echo "Including the local Memory directory and server/message archives when present."
echo "Excluding Git history, node_modules and any legacy in-project backup folders."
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
  echo "Backup verification failed: archive contains a legacy in-project backup directory."
  exit 1
fi

mv "$TEMP_ARCHIVE" "$ARCHIVE"
trap - EXIT

echo
echo "[OK] Backup created and archive integrity verified."
ls -lh "$ARCHIVE"
echo "This archive includes local configuration and credentials. Shared storage does not provide reliable per-file chmod isolation; keep the phone locked and do not share the archive."
