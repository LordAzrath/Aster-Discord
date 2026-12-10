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
echo "Source commit: ${LATEST_SHA:0:12}"

# Always dispatch a fresh signed build. Reusing the last successful artifact can
# silently reinstall an older app even when the bot repository is newer.
echo "[2/4] Requesting a fresh signed Companion APK..."
REQUEST_ID="$(date -u +%Y%m%dT%H%M%SZ)-${RANDOM}-${RANDOM}"
gh workflow run "$WORKFLOW" --repo "$REPO" --ref main --field "request_id=$REQUEST_ID"
RUN_ID=""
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

echo "[3/4] Waiting for the exact signed APK build (run $RUN_ID)..."
if gh run watch "$RUN_ID" --repo "$REPO" --exit-status; then
  :
else
  echo
  echo "The requested Companion build did not complete successfully."
  JOBS_JSON="$(gh api "repos/$REPO/actions/runs/$RUN_ID/jobs" 2>/dev/null || true)"
  if [ -n "$JOBS_JSON" ]; then
    printf '%s' "$JOBS_JSON" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{for(const j of JSON.parse(s).jobs||[])console.log('Job: '+j.name+' | result: '+j.conclusion+' | runner: '+(j.runner_name||'not assigned')+' | steps: '+(j.steps||[]).length)}catch{}})"
    NO_RUNNER="$(printf '%s' "$JOBS_JSON" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);const a=j.jobs||[];process.stdout.write(String(a.length>0&&a.every(x=>!x.runner_id&&!(x.steps||[]).length)));}catch{process.stdout.write('false')}})")"
    if [ "$NO_RUNNER" = "true" ]; then
      echo "GitHub Actions did not assign a runner to this job; no build steps ran."
      echo "This is a GitHub Actions runner-provisioning failure, not an APK compiler result."
      echo "No APK was downloaded or installed. Retry Update App later or inspect the run:"
      echo "https://github.com/$REPO/actions/runs/$RUN_ID"
    else
      echo "A runner started the job or build steps ran. Inspect the build logs for the actual failure:"
      echo "https://github.com/$REPO/actions/runs/$RUN_ID"
    fi
  else
    echo "Could not retrieve job diagnostics. No APK was downloaded or installed."
    echo "Inspect the run: https://github.com/$REPO/actions/runs/$RUN_ID"
  fi
  exit 1
fi

TARGET="$TMP/$RUN_ID"
mkdir -p "$TARGET"
if ! gh run download "$RUN_ID" --repo "$REPO" --name "$ARTIFACT" --dir "$TARGET" >/dev/null 2>&1; then
  echo "The new build completed but its signed APK artifact could not be downloaded."
  exit 1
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

echo "[4/4] Installing the fresh APK file into phone storage..."
STAGED="$OUTPUT.new"
cp "$APK" "$STAGED"
mv -f "$STAGED" "$OUTPUT"
echo "APK saved: $OUTPUT"
echo "Size: $(du -h "$OUTPUT" | cut -f1)  SHA-256: $(sha256sum "$OUTPUT" | cut -d " " -f1)"
if ! termux-open "$OUTPUT"; then
  echo "Android did not open the installer automatically."
  echo "Open Internal storage > Aster > Aster-Companion-latest.apk in your file manager."
fi
