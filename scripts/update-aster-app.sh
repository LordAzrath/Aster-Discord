#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
REPO="LordAzrath/Aster-Discord"
WORKFLOW="android-floating.yml"
DEST="$HOME/Aster/downloads/companion-update"

echo "=== Aster Companion App Update ==="
if ! command -v gh >/dev/null 2>&1; then echo "GitHub CLI (gh) is required."; exit 1; fi
gh auth status >/dev/null
echo "[1/4] Requesting a signed Android build from GitHub..."
PREVIOUS_RUN="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)"
gh workflow run "$WORKFLOW" --repo "$REPO" --ref main

RUN_ID=""
for _ in $(seq 1 30); do
  RUN_ID="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)"
  [ -n "$RUN_ID" ] && [ "$RUN_ID" != "$PREVIOUS_RUN" ] && break
  sleep 2
done
if [ -z "$RUN_ID" ]; then echo "Could not find the new GitHub Actions run."; exit 1; fi

echo "[2/4] Waiting for signed APK build (run $RUN_ID)..."
gh run watch "$RUN_ID" --repo "$REPO" --exit-status

echo "[3/4] Downloading APK..."
mkdir -p "$DEST"
find "$DEST" -maxdepth 1 -type f -name '*.apk' -delete
gh run download "$RUN_ID" --repo "$REPO" --name aster-companion-app --dir "$DEST"
APK="$(find "$DEST" -type f -name '*.apk' -print -quit)"
if [ -z "$APK" ]; then echo "The workflow completed but no APK was found."; exit 1; fi

echo "[4/4] Opening Android package installer..."
echo "Review the installer and approve the update. Android requires your confirmation."
termux-open "$APK"
echo "APK ready: $APK"
