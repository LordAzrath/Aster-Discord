#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
REPO="LordAzrath/Aster-Discord"
WORKFLOW="android-floating.yml"
DEST="$HOME/Aster/downloads/companion-update"
ARTIFACT="aster-companion-app"

echo "=== Aster Companion App Update ==="
if ! command -v gh >/dev/null 2>&1; then echo "GitHub CLI (gh) is required."; exit 1; fi
gh auth status >/dev/null

echo "[1/4] Checking the latest Android app build..."
LATEST_SHA="$(gh api "repos/$REPO/commits/main" --jq '.sha')"
RUN_JSON="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --status success --limit 20 --json databaseId,headSha,createdAt)"
RUN_ID="$(printf '%s' "$RUN_JSON" | jq -r --arg sha "$LATEST_SHA" '[.[] | select(.headSha == $sha)] | sort_by(.createdAt) | last | .databaseId // empty')"

download_artifact() {
  local run_id="$1"
  local target="$DEST/$run_id"
  mkdir -p "$target"
  if gh run download "$run_id" --repo "$REPO" --name "$ARTIFACT" --dir "$target" >/dev/null 2>&1; then
    local apk
    apk="$(find "$target" -type f -name '*.apk' -print -quit)"
    if [ -n "$apk" ]; then
      mkdir -p "$DEST"
      cp "$apk" "$DEST/Aster-Companion-latest.apk"
      printf '%s\n' "$DEST/Aster-Companion-latest.apk"
      return 0
    fi
  fi
  return 1
}

APK=""
if [ -n "$RUN_ID" ]; then
  echo "A successful build already exists for the latest source ($RUN_ID)."
  APK="$(download_artifact "$RUN_ID" || true)"
fi

if [ -z "$APK" ]; then
  echo "[2/4] No reusable current APK found. Starting a new signed build..."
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

echo "[4/4] Opening Android package installer..."
echo "Review the installer and approve the update. Android requires your confirmation."
termux-open "$APK"
echo "APK ready: $APK"
