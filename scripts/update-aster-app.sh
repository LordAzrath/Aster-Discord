#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
REPO="LordAzrath/Aster-Discord"
WORKFLOW="android-floating.yml"
ARTIFACT="aster-companion-app"
DEST="$HOME/storage/downloads"
OUTPUT="$DEST/Aster-Companion-latest.apk"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "=== Aster Companion App Update ==="
if ! command -v gh >/dev/null 2>&1; then echo "GitHub CLI (gh) is required."; exit 1; fi
gh auth status >/dev/null

# Use Android's shared Downloads directory, not Termux's private home.
if [ ! -d "$DEST" ]; then
  echo "Requesting shared storage access..."
  termux-setup-storage
fi
if [ ! -d "$DEST" ]; then
  echo "Shared Downloads is unavailable."
  echo "Grant Termux storage permission, then run App Update again."
  exit 1
fi

echo "[1/4] Checking whether the existing Android build is still current..."
LATEST_SHA="$(gh api "repos/$REPO/commits/main" --jq '.sha')"
LATEST_RUN="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --status success --limit 1 --json databaseId,headSha)"
RUN_ID="$(printf '%s' "$LATEST_RUN" | gh --version >/dev/null; printf '%s' "$LATEST_RUN" | sed -n 's/.*"databaseId":[[:space:]]*\([0-9]*\).*/\1/p')"
BUILD_SHA="$(printf '%s' "$LATEST_RUN" | sed -n 's/.*"headSha":[[:space:]]*"\([0-9a-f]*\)".*/\1/p')"

REUSE_BUILD=""
if [ -n "$RUN_ID" ] && [ -n "$BUILD_SHA" ]; then
  if [ "$BUILD_SHA" = "$LATEST_SHA" ]; then
    REUSE_BUILD="yes"
  else
    # Changes to bot scripts/docs do not require rebuilding the Android app.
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
    if [ -n "$apk" ]; then
      cp "$apk" "$OUTPUT"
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
  gh workflow run "$WORKFLOW" --repo "$REPO" --ref main
  RUN_ID=""
  for _ in $(seq 1 30); do
    RUN_ID="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)"
    [ -n "$RUN_ID" ] && break
    sleep 2
  done
  if [ -z "$RUN_ID" ]; then echo "Could not find the new GitHub Actions run."; exit 1; fi
  echo "[3/4] Waiting for signed APK build (run $RUN_ID)..."
  gh run watch "$RUN_ID" --repo "$REPO" --exit-status
  APK="$(download_artifact "$RUN_ID" || true)"
fi

if [ -z "$APK" ] || [ ! -f "$APK" ]; then
  echo "Could not retrieve a valid APK artifact."
  exit 1
fi

echo "[4/4] APK saved to your phone's Downloads folder:"
echo "$APK"
echo "Opening Android's installer. Confirm the update there."
termux-open "$APK"
