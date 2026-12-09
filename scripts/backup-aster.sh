#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
umask 077

ROOT="\${ASTER_ROOT:-$HOME/Aster}"
STORAGE_ROOT="\${ASTER_STORAGE_ROOT:-$HOME/storage/shared}"
BACKUP_DIR="\${ASTER_BACKUP_DIR:-$STORAGE_ROOT/Aster/Aster-Backups}"

fail() {
  printf '[FAIL] %s\n' "$1" >&2
  exit 1
}

[ -d "$ROOT" ] || fail "Aster project folder not found at $ROOT"
[ -f "$ROOT/src/index.js" ] || fail "Aster entry point is missing from $ROOT"
command -v tar >/dev/null 2>&1 || fail "tar is unavailable. Install it with: pkg install tar"
command -v gzip >/dev/null 2>&1 || fail "gzip is unavailable. Install it with: pkg install gzip"

if [ ! -d "$STORAGE_ROOT" ]; then
  echo "Shared internal storage is not available to Termux."
  echo "Run: termux-setup-storage"
  echo "Grant Termux file access, then retry Backup."
  exit 1
fi

mkdir -p "$BACKUP_DIR" || fail "Could not create backup destination: $BACKUP_DIR"
[ -d "$BACKUP_DIR" ] || fail "Backup destination is not a directory: $BACKUP_DIR"

# Android shared storage may report directory permissions optimistically.
# A real create/remove probe catches revoked storage access before archiving.
PROBE=""
PROBE="$(mktemp "$BACKUP_DIR/.aster-write-test.XXXXXX" 2>/dev/null)" || {
  echo "Termux cannot write to: $BACKUP_DIR" >&2
  echo "Open Android Settings → Apps → Termux → Permissions and grant file access." >&2
  echo "Then run: termux-setup-storage" >&2
  exit 1
}
rm -f "$PROBE" || fail "Could not clean up the shared-storage write test."

STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$BACKUP_DIR/Aster-backup-$STAMP-$$-$RANDOM.tar.gz"
TEMP_ARCHIVE="$ARCHIVE.partial"
LISTING="$ARCHIVE.contents"
cleanup() {
  rm -f "$TEMP_ARCHIVE" "$LISTING"
}
trap cleanup EXIT

echo "=== Aster Backup ==="
echo "Source: $ROOT"
echo "Destination: $ARCHIVE"
echo "Saving to Internal storage/Aster/Aster-Backups."
echo "Including Memory and server/message archives when present."
echo "Excluding Git history, node_modules and legacy in-project backup folders."
echo

tar -czf "$TEMP_ARCHIVE" \
  --exclude='./.git' \
  --exclude='./node_modules' \
  --exclude='./Aster Back Up' \
  --exclude='./Aster-Backups' \
  --exclude='./Aster/Aster-Backups' \
  -C "$ROOT" . || fail "Archive creation failed. Check available storage and file permissions."

[ -s "$TEMP_ARCHIVE" ] || fail "The archive was created empty."
gzip -t "$TEMP_ARCHIVE" || fail "Compressed archive integrity verification failed."
tar -tzf "$TEMP_ARCHIVE" > "$LISTING" || fail "Could not read the completed archive."

if grep -E '^\./(Aster Back Up|Aster-Backups|Aster/Aster-Backups)(/|$)' "$LISTING" >/dev/null; then
  fail "Archive verification failed: a backup destination was included recursively."
fi

if [ -d "$ROOT/Memory" ] && ! grep -q '^\./Memory/' "$LISTING"; then
  fail "Archive verification failed: the existing Memory directory was not included."
fi

mv "$TEMP_ARCHIVE" "$ARCHIVE" || fail "Could not move the verified archive into its final destination."
[ -s "$ARCHIVE" ] || fail "Final backup file is missing or empty."

trap - EXIT
rm -f "$LISTING"

echo
echo "[OK] Backup created and gzip/tar integrity verified."
ls -lh "$ARCHIVE"
echo "This archive includes local configuration and credentials. Shared storage does not provide reliable per-file chmod isolation; keep the phone locked and do not share the archive."
