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

echo "[1/4] Checking the latest Android app source on GitHub main..."
LATEST_SHA="$(gh api "repos/$REPO/commits/main" --jq '.sha')"
if [ -z "$LATEST_SHA" ]; then echo "Could not identify the latest main commit."; exit 1; fi
ANDROID_TREE_SHA="$(gh api "repos/$REPO/git/trees/$LATEST_SHA?recursive=1" --jq '.tree[] | select(.path == "android-floating" and .type == "tree") | .sha')"
if [ -z "$ANDROID_TREE_SHA" ]; then echo "Could not identify the Android Companion source tree."; exit 1; fi
echo "Main commit: ${LATEST_SHA:0:12}"

# Android builds are only needed when the Android source tree changes. A newer
# Termux/bot/docs commit does not require another expensive Actions run.
RUN_ID=""
RUN_STATUS=""
RUN_CONCLUSION=""
REUSED_SUCCESS=0
LAST_RUN="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --limit 1 --json databaseId,headSha,status,conclusion)"
LAST_ID="$(printf '%s' "$LAST_RUN" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const x=JSON.parse(s)[0];process.stdout.write(x?String(x.databaseId):'')}catch{}})")"
LAST_SHA="$(printf '%s' "$LAST_RUN" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const x=JSON.parse(s)[0];process.stdout.write(x?.headSha||'')}catch{}})")"
LAST_STATUS="$(printf '%s' "$LAST_RUN" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const x=JSON.parse(s)[0];process.stdout.write(x?.status||'')}catch{}})")"
LAST_CONCLUSION="$(printf '%s' "$LAST_RUN" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const x=JSON.parse(s)[0];process.stdout.write(x?.conclusion||'')}catch{}})")"

if [ -n "$LAST_ID" ] && [ -n "$LAST_SHA" ]; then
  LAST_ANDROID_TREE_SHA="$(gh api "repos/$REPO/git/trees/$LAST_SHA?recursive=1" --jq '.tree[] | select(.path == "android-floating" and .type == "tree") | .sha' 2>/dev/null || true)"
  if [ -n "$LAST_ANDROID_TREE_SHA" ] && [ "$LAST_ANDROID_TREE_SHA" = "$ANDROID_TREE_SHA" ]; then
    RUN_ID="$LAST_ID"
    RUN_STATUS="$LAST_STATUS"
    RUN_CONCLUSION="$LAST_CONCLUSION"
    echo "Android source is unchanged since build $RUN_ID."
  fi
fi

if [ -n "$RUN_ID" ] && [ "$RUN_STATUS" = "completed" ] && [ "$RUN_CONCLUSION" = "success" ]; then
  echo "[2/4] Reusing the existing signed APK build (run $RUN_ID); no new workflow needed."
  REUSED_SUCCESS=1
elif [ -n "$RUN_ID" ] && { [ "$RUN_STATUS" = "queued" ] || [ "$RUN_STATUS" = "in_progress" ]; }; then
  echo "[2/4] A build for this exact Android source is already running (run $RUN_ID); waiting for it."
elif [ -n "$RUN_ID" ] && [ "$RUN_STATUS" = "completed" ] && [ "$RUN_CONCLUSION" != "success" ]; then
  echo "[2/4] The latest build for this exact Android source failed."
  echo "Not starting another identical APK build automatically; fix the reported build error or explicitly rerun the workflow."
  echo "Build details: https://github.com/$REPO/actions/runs/$RUN_ID"
  exit 1
else
  echo "[2/4] Android source changed since the last build; requesting a fresh signed APK."
fi

if [ -z "$RUN_ID" ]; then
  REQUEST_ID="$(date -u +%Y%m%dT%H%M%SZ)-${RANDOM}-${RANDOM}"
  gh workflow run "$WORKFLOW" --repo "$REPO" --ref main --field "request_id=$REQUEST_ID"
  for _ in $(seq 1 60); do
    RUN_ID="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --event workflow_dispatch --limit 20 --json databaseId,displayTitle --jq "[.[] | select((.displayTitle // \"\") | contains(\"$REQUEST_ID\"))] | first | .databaseId // empty" 2>/dev/null || true)"
    [ -n "$RUN_ID" ] && break
    sleep 2
  done
  if [ -z "$RUN_ID" ]; then
    echo "Could not find the workflow run created for request $REQUEST_ID."
    echo "Check GitHub Actions before retrying; the build may still be queued."
    exit 1
  fi
fi

echo "[3/4] Checking the signed APK build (run $RUN_ID)..."
if [ "$RUN_STATUS" != "completed" ] || [ "$RUN_CONCLUSION" != "success" ]; then
  if ! gh run watch "$RUN_ID" --repo "$REPO" --exit-status; then
    echo
    echo "The Companion build did not complete successfully."
    JOBS_JSON="$(gh api "repos/$REPO/actions/runs/$RUN_ID/jobs" 2>/dev/null || true)"
    if [ -n "$JOBS_JSON" ]; then
      printf '%s' "$JOBS_JSON" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{for(const j of JSON.parse(s).jobs||[])console.log('Job: '+j.name+' | result: '+j.conclusion+' | runner: '+(j.runner_name||'not assigned')+' | steps: '+(j.steps||[]).length)}catch{}})"
      NO_RUNNER="$(printf '%s' "$JOBS_JSON" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const a=JSON.parse(s).jobs||[];process.stdout.write(String(a.length>0&&a.every(x=>!x.runner_id&&!(x.steps||[]).length)))}catch{process.stdout.write('false')}})")"
      if [ "$NO_RUNNER" = "true" ]; then
        echo "GitHub Actions runner-provisioning failure: no runner was assigned and no build steps ran."
      else
        echo "A runner started the job or build steps ran; inspect the build logs for the actual failure."
      fi
    fi
    echo "No APK was downloaded or installed. Inspect: https://github.com/$REPO/actions/runs/$RUN_ID"
    exit 1
  fi
fi

TARGET="$TMP/$RUN_ID"
mkdir -p "$TARGET"
if ! gh run download "$RUN_ID" --repo "$REPO" --name "$ARTIFACT" --dir "$TARGET" >/dev/null 2>&1; then
  if [ "$REUSED_SUCCESS" = "1" ]; then
    echo "The cached APK artifact is no longer available; requesting one fresh build."
    REQUEST_ID="$(date -u +%Y%m%dT%H%M%SZ)-${RANDOM}-${RANDOM}"
    gh workflow run "$WORKFLOW" --repo "$REPO" --ref main --field "request_id=$REQUEST_ID"
    FRESH_RUN_ID=""
    for _ in $(seq 1 60); do
      FRESH_RUN_ID="$(gh run list --repo "$REPO" --workflow "$WORKFLOW" --branch main --event workflow_dispatch --limit 20 --json databaseId,displayTitle --jq "[.[] | select((.displayTitle // \"\") | contains(\"$REQUEST_ID\"))] | first | .databaseId // empty" 2>/dev/null || true)"
      [ -n "$FRESH_RUN_ID" ] && break
      sleep 2
    done
    if [ -z "$FRESH_RUN_ID" ] || ! gh run watch "$FRESH_RUN_ID" --repo "$REPO" --exit-status; then
      echo "Fresh Companion build did not complete. No APK was installed."
      exit 1
    fi
    RUN_ID="$FRESH_RUN_ID"
    TARGET="$TMP/$RUN_ID"
    mkdir -p "$TARGET"
    if ! gh run download "$RUN_ID" --repo "$REPO" --name "$ARTIFACT" --dir "$TARGET" >/dev/null 2>&1; then
      echo "Fresh build completed but its APK artifact could not be downloaded."
      exit 1
    fi
  else
    echo "The matching build has no downloadable APK artifact."
    echo "No APK was installed. Check the run: https://github.com/$REPO/actions/runs/$RUN_ID"
    exit 1
  fi
fi
APK="$(find "$TARGET" -type f -name '*.apk' -print -quit)"
if [ -z "$APK" ] || [ ! -s "$APK" ]; then
  echo "The build artifact did not contain a non-empty APK."
  exit 1
fi
MAGIC="$(od -An -tx1 -N4 "$APK" | tr -d ' \n')"
if [ "$MAGIC" != "504b0304" ]; then
  echo "Downloaded artifact does not look like an APK/ZIP file; keeping the previous installer."
  exit 1
fi
if command -v unzip >/dev/null 2>&1 && ! unzip -t "$APK" >/dev/null 2>&1; then
  echo "Downloaded APK failed its archive integrity check; keeping the previous installer."
  exit 1
fi

echo "[4/4] Saving the signed APK into phone storage..."
STAGED="$OUTPUT.new"
cp "$APK" "$STAGED"
mv -f "$STAGED" "$OUTPUT"
echo "APK saved: $OUTPUT"
echo "Size: $(du -h "$OUTPUT" | cut -f1)  SHA-256: $(sha256sum "$OUTPUT" | cut -d " " -f1)"
if ! termux-open "$OUTPUT"; then
  echo "Android did not open the installer automatically."
  echo "Open Internal storage > Aster > Aster-Companion-latest.apk in your file manager."
fi
