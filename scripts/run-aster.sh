#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
cd "$ROOT" || { echo "Aster folder not found at $ROOT"; exit 1; }
echo "=== Aster Run ==="
echo "[1/5] Checking GitHub for updates..."
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo "This folder is not a Git repository."; exit 1; fi
# npm may create package-lock.json locally on older installs. It is safe to
# keep this one generated, untracked file while updating; any other local
# modifications still stop the update. If GitHub later adds a tracked lockfile,
# Git itself will still refuse to overwrite a conflicting untracked file.
CHANGES="$(git status --porcelain | awk '$1 == "??" && $2 == "package-lock.json" { next } { print }')"
if [ -n "$CHANGES" ]; then
  echo "STOP: local changes detected. Nothing was overwritten."
  printf '%s\\n' "$CHANGES"
  echo "Commit or stash these changes, then run Run again."
  exit 1
fi
if [ -f package-lock.json ] && ! git ls-files --error-unmatch package-lock.json >/dev/null 2>&1; then
  echo "Keeping your existing untracked package-lock.json; it will not be overwritten."
fi
git fetch origin || { echo "Could not check GitHub. Check your connection."; exit 1; }
BRANCH="$(git branch --show-current)"
BRANCH="${BRANCH:-main}"
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse "origin/$BRANCH" 2>/dev/null || true)"
if [ -z "$REMOTE" ]; then echo "Could not find origin/$BRANCH."; exit 1; fi
if [ "$LOCAL" = "$REMOTE" ]; then
  echo "Already up to date."
else
  echo "Updates found. Pulling fast-forward changes..."
  BEFORE_LOCK="$(sha256sum package-lock.json 2>/dev/null | cut -d' ' -f1 || true)"
  git pull --ff-only origin "$BRANCH" || { echo "Update stopped safely (not a fast-forward)."; exit 1; }
  AFTER_LOCK="$(sha256sum package-lock.json 2>/dev/null | cut -d' ' -f1 || true)"
  if [ "$BEFORE_LOCK" != "$AFTER_LOCK" ]; then
    echo "Dependencies changed; installing..."
    npm ci || { echo "Dependency installation failed. See output above."; exit 1; }
  fi
fi
echo "[2/5] Checking JavaScript and shell scripts..."
npm run check || { echo "Checks failed. Aster was not started."; exit 1; }
echo "[3/5] Running tests..."
npm test || { echo "Tests failed. Aster was not started."; exit 1; }
echo "[4/5] Showing latest Aster log output..."
tail -n 25 "$ROOT/logs/aster.log" 2>/dev/null || echo "No previous log yet."
echo "[5/5] Starting Aster..."
bash "$ROOT/scripts/aster-service.sh" start
echo
echo "=== Latest Aster output ==="
tail -n 30 "$ROOT/logs/aster.log" 2>/dev/null || true
echo
echo "Aster Run finished. This terminal can stay open."
