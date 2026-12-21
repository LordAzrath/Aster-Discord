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


# --- Verify the APK before it is offered to the Android installer ---
# Fail closed: package name, versionCode/versionName, signing certificate
# fingerprint and the workflow checksum must all check out. A verifier that
# is not installed is an error, never a silent skip.
echo "Verifying the downloaded APK..."
EXPECTED_PACKAGE="com.aster.floating"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/aster"
mkdir -p "$STATE_DIR"

CHECKSUM_FILE="$(find "$TARGET" -type f -name '*.apk.sha256' -print -quit)"
if [ -z "$CHECKSUM_FILE" ]; then
  echo "The build artifact has no .apk.sha256 checksum file; refusing to install an unverified APK."
  echo "Re-run the Android workflow so it publishes a checksum, then retry Update App."
  exit 1
fi
if ! command -v sha256sum >/dev/null 2>&1; then
  echo "sha256sum is unavailable, so the APK checksum cannot be verified. Install coreutils in Termux and retry."
  exit 1
fi
EXPECTED_SHA256="$(awk '{print $1}' "$CHECKSUM_FILE" | head -n 1)"
ACTUAL_SHA256="$(sha256sum "$APK" | awk '{print $1}')"
if [ -z "$EXPECTED_SHA256" ] || [ "$EXPECTED_SHA256" != "$ACTUAL_SHA256" ]; then
  echo "APK SHA-256 checksum mismatch (expected $EXPECTED_SHA256, got $ACTUAL_SHA256); keeping the previous installer."
  exit 1
fi
echo "APK SHA-256 checksum verified: $ACTUAL_SHA256"

AAPT=""
for candidate in aapt2 aapt; do
  if command -v "$candidate" >/dev/null 2>&1; then AAPT="$candidate"; break; fi
done
if [ -z "$AAPT" ]; then
  echo "Neither aapt2 nor aapt is available, so the APK package/version cannot be verified."
  echo "Install it in Termux (pkg install aapt2) and retry. Refusing to install unverified."
  exit 1
fi
BADGING="$("$AAPT" dump badging "$APK" 2>/dev/null || true)"
APK_PACKAGE="$(printf '%s\n' "$BADGING" | sed -n "s/^package: name='\([^']*\)'.*/\1/p" | head -n 1)"
APK_VERSION_CODE="$(printf '%s\n' "$BADGING" | sed -n "s/^package: .*versionCode='\([0-9]*\)'.*/\1/p" | head -n 1)"
APK_VERSION_NAME="$(printf '%s\n' "$BADGING" | sed -n "s/^package: .*versionName='\([^']*\)'.*/\1/p" | head -n 1)"
if [ "$APK_PACKAGE" != "$EXPECTED_PACKAGE" ]; then
  echo "APK package is '$APK_PACKAGE', expected '$EXPECTED_PACKAGE'; refusing to install."
  exit 1
fi
if [ -z "$APK_VERSION_CODE" ] || [ -z "$APK_VERSION_NAME" ]; then
  echo "Could not read APK versionCode/versionName; refusing to install unverified."
  exit 1
fi

# The APK must match the Android source on main that triggered this update.
GRADLE_SOURCE="$(gh api "repos/$REPO/contents/android-floating/app/build.gradle.kts?ref=main" --jq '.content' 2>/dev/null | base64 -d 2>/dev/null || true)"
SOURCE_VERSION_CODE="$(printf '%s\n' "$GRADLE_SOURCE" | sed -n 's/.*versionCode[[:space:]]*=[[:space:]]*\([0-9]*\).*/\1/p' | head -n 1)"
SOURCE_VERSION_NAME="$(printf '%s\n' "$GRADLE_SOURCE" | sed -n 's/.*versionName[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
if [ -z "$SOURCE_VERSION_CODE" ] || [ -z "$SOURCE_VERSION_NAME" ]; then
  echo "Could not read the expected Android version from GitHub main; refusing to install unverified."
  exit 1
fi
if [ "$APK_VERSION_CODE" != "$SOURCE_VERSION_CODE" ] || [ "$APK_VERSION_NAME" != "$SOURCE_VERSION_NAME" ]; then
  echo "APK version $APK_VERSION_NAME ($APK_VERSION_CODE) does not match source $SOURCE_VERSION_NAME ($SOURCE_VERSION_CODE); refusing to install."
  exit 1
fi

# versionCode must never go backwards relative to the last verified install.
LAST_VERSION_CODE="$(cat "$STATE_DIR/companion-version-code" 2>/dev/null || true)"
if [ -n "$LAST_VERSION_CODE" ] && [ "$APK_VERSION_CODE" -lt "$LAST_VERSION_CODE" ]; then
  echo "APK versionCode $APK_VERSION_CODE is older than the last verified $LAST_VERSION_CODE; refusing to downgrade."
  exit 1
fi

if ! command -v apksigner >/dev/null 2>&1; then
  echo "apksigner is unavailable, so the APK signing certificate cannot be verified."
  echo "Install it in Termux (pkg install apksigner) and retry. Refusing to install unverified."
  exit 1
fi
CERT_OUTPUT="$(apksigner verify --print-certs "$APK" 2>/dev/null || true)"
CERT_SHA256="$(printf '%s\n' "$CERT_OUTPUT" | sed -n 's/.*certificate SHA-256 digest:[[:space:]]*\([0-9a-fA-F]*\).*/\1/p' | head -n 1 | tr '[:upper:]' '[:lower:]')"
if [ -z "$CERT_SHA256" ]; then
  echo "apksigner could not verify the APK signature; refusing to install."
  exit 1
fi
# Expected fingerprint: ASTER_COMPANION_CERT_SHA256 wins; otherwise the
# fingerprint pinned on first verified install must keep matching (TOFU).
PINNED_CERT_FILE="$STATE_DIR/companion-cert-sha256"
EXPECTED_CERT="$(printf '%s' "${ASTER_COMPANION_CERT_SHA256:-}" | tr -d ': ' | tr '[:upper:]' '[:lower:]')"
if [ -z "$EXPECTED_CERT" ] && [ -f "$PINNED_CERT_FILE" ]; then
  EXPECTED_CERT="$(cat "$PINNED_CERT_FILE")"
fi
if [ -n "$EXPECTED_CERT" ] && [ "$CERT_SHA256" != "$EXPECTED_CERT" ]; then
  echo "APK signing certificate fingerprint mismatch; refusing to install."
  echo "Expected: $EXPECTED_CERT"
  echo "Got:      $CERT_SHA256"
  exit 1
fi
if [ -z "$EXPECTED_CERT" ]; then
  printf '%s\n' "$CERT_SHA256" > "$PINNED_CERT_FILE"
  echo "WARNING: pinned Aster Companion signing certificate on first verified install: $CERT_SHA256"
  echo "Future updates must match this fingerprint. Set ASTER_COMPANION_CERT_SHA256 to override."
else
  echo "APK signing certificate fingerprint verified: $CERT_SHA256"
fi
echo "APK verified: $APK_PACKAGE $APK_VERSION_NAME (versionCode $APK_VERSION_CODE)."

echo "[4/4] Saving the signed APK into phone storage..."
STAGED="$OUTPUT.new"
cp "$APK" "$STAGED"
mv -f "$STAGED" "$OUTPUT"
printf '%s\n' "$APK_VERSION_CODE" > "$STATE_DIR/companion-version-code"
echo "APK saved: $OUTPUT"
echo "Size: $(du -h "$OUTPUT" | cut -f1)  SHA-256: $(sha256sum "$OUTPUT" | cut -d " " -f1)"
if ! termux-open "$OUTPUT"; then
  echo "Android did not open the installer automatically."
  echo "Open Internal storage > Aster > Aster-Companion-latest.apk in your file manager."
fi
