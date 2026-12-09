#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
REPO="LordAzrath/Aster-Discord"
WORKFLOW="android-floating.yml"
ARTIFACT="aster-companion-app"
SHARED="/storage/emulated/0"
DEST="$SHARED/Aster"
OUTPUT="$DEST/Aster-Companion-latest.apk"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "=== Aster Companion App Update ==="
if ! command -v gh >/dev/null 2>&1; then echo "GitHub CLI (gh) is required."; exit 1; fi
gh auth status >/dev/null

# Keep all user-facing Aster files together in shared internal storage.
if [ ! -d "$SHARED" ] || [ ! -w "$SHARED" ]; then
  echo "Requesting Android shared-storage access..."
  termux-setup-storage
fi
if [ ! -d "$SHARED" ] || [ ! -w "$SHARED" ]; then
  echo "Android shared internal storage is unavailable or not writable."
  echo "Grant Termux file access in Android Settings, then run termux-setup-storage."
  exit 1
fi
mkdir -p "$DEST/Companion" "$DEST/Logs" "$DEST/Exports"
cat > "$DEST/README.txt" <<'EOF'
ASTER — PHONE INTERNAL STORAGE
=====================
Aster-Companion-latest.apk  Latest downloaded companion app installer.
Companion/                 Companion app release notes and support files.
Logs/                      Copies of logs you choose to export.
Exports/                   Files you choose to export from Aster.
The running bot, its private .env file, and credentials remain inside Termux.
Never move or share your .env file.
EOF

echo "[1/4] Checking whether the existing Android build is still current..."
LATEST_SHA="$(gh api "repos/$REPO/commits/main" --jq '.sha')"
RUN_ID="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --status success --limit 1 --json databaseId --jq '.[0].databaseId // empty')"
BUILD_SHA="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --status success --limit 1 --json headSha --jq '.[0].headSha // empty')"

REUSE_BUILD=""
if [ -n "$RUN_ID" ] && [ -n "$BUILD_SHA" ]; then
  if [ "$BUILD_SHA" = "$LATEST_SHA" ]; then
    REUSE_BUILD="yes"
  else
    APP_RELEVANT_CHANGES="$(gh api "repos/$REPO/compare/$BUILD_SHA...$LATEST_SHA" --jq '[.files[].filename | select(startswith("android-floating/") or . == ".github/workflows/android-floating.yml")] | length')"
    if [ "$APP_RELEVANT_CHANGES" = "0" ]; then REUSE_BUILD="yes"; fi
  fi
fi

download_artifact() {
  local run_id="$1"
  local target="$TMP/$run_id"
  mkdir -p "$target"
  if gh run download "$run_id" --repo "$REPO" --name "$ARTIFACT" --dir "$target" >/dev/null 2>&1; then
    local apk
    apk="$(find "$target" -type f -name '*.apk' -print -quit)"
    if [ -n "$apk" ] && [ -s "$apk" ]; then
      # Validate the downloaded APK before replacing the last known-good copy.
      local magic
      magic="$(od -An -tx1 -N4 "$apk" | tr -d ' \n')"
      if [ "$magic" != "504b0304" ]; then
        echo "Downloaded artifact does not look like an APK/ZIP file; keeping the previous installer." >&2
        return 1
      fi
      if command -v unzip >/dev/null 2>&1 && ! unzip -t "$apk" >/dev/null 2>&1; then
        echo "Downloaded APK failed its archive integrity check; keeping the previous installer." >&2
        return 1
      fi
      local staged="$OUTPUT.new"
      cp "$apk" "$staged"
      mv -f "$staged" "$OUTPUT"
      printf '%s' "$OUTPUT"
      return 0
    fi
  fi
  return 1
}

APK=""
if [ -n "$REUSE_BUILD" ]; then
  echo "Reusing successful Android build $RUN_ID; no Android app source changes require a rebuild."
  APK="$(download_artifact "$RUN_ID" || true)"
fi

if [ -z "$APK" ]; then
  echo "[2/4] No reusable build found. Starting a new signed build..."
  # Give this dispatch a unique visible run name so we never accidentally
  # watch an older push/dispatch run on the same branch.
  REQUEST_ID="$(date -u +%Y%m%dT%H%M%SZ)-$-${RANDOM}"
  gh workflow run "$WORKFLOW" --repo "$REPO" --ref main --field "request_id=$REQUEST_ID"
  RUN_ID=""
  for _ in $(seq 1 60); do
    RUN_ID="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --event workflow_dispatch --limit 20 --json databaseId,displayTitle --jq --arg request_id "$REQUEST_ID" '[.[] | select((.displayTitle // "") | contains($request_id))] | first | .databaseId // empty' 2>/dev/null || true)"
    [ -n "$RUN_ID" ] && break
    sleep 2
  done
  if [ -z "$RUN_ID" ]; then
    echo "Could not find the workflow run created for request $REQUEST_ID."
    echo "Check GitHub Actions before retrying; the build may still be queued."
    exit 1
  fi
  echo "[3/4] Waiting for the exact signed APK build (run $RUN_ID)..."
  gh run watch "$RUN_ID" --repo "$REPO" --exit-status
  APK="$(download_artifact "$RUN_ID" || true)"
fi

if [ -z "$APK" ] || [ ! -f "$APK" ]; then
  echo "Could not retrieve a valid APK artifact."
  exit 1
fi

echo "[4/4] APK saved in your phone storage: $OUTPUT"
echo "Size: $(du -h "$OUTPUT" | cut -f1)  SHA-256: $(sha256sum "$OUTPUT" | cut -d " " -f1)"
if ! termux-open "$OUTPUT"; then
  echo "Android did not open the installer automatically."
  echo "Open Internal storage > Aster > Aster-Companion-latest.apk in your file manager."
fi
