#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
cd "$ROOT" || { echo "Aster folder not found at $ROOT"; exit 1; }
echo "=== Aster Update ==="
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo "This folder is not a Git repository."; exit 1; fi

# Preserve the locally generated lockfile, but protect every other local change.
CHANGES="$(git status --porcelain | awk '$1 == "??" && $2 == "package-lock.json" { next } { print }')"
if [ -n "$CHANGES" ]; then
  echo "STOP: local changes detected. Nothing was overwritten."
  printf '%s\n' "$CHANGES"
  echo "Commit or stash these changes, then run Update again."
  exit 1
fi
if [ -f package-lock.json ] && ! git ls-files --error-unmatch package-lock.json >/dev/null 2>&1; then
  echo "Keeping your existing untracked package-lock.json; it will not be overwritten."
fi

# Aster releases are published on main. Never silently follow a stale feature branch.
echo "[1/4] Checking GitHub main..."
git fetch origin main
BRANCH="$(git branch --show-current)"
if [ "$BRANCH" != "main" ]; then
  if git show-ref --verify --quiet refs/heads/main; then
    git switch main
  else
    git switch --track -c main origin/main
  fi
fi
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse origin/main)"
if [ "$LOCAL" = "$REMOTE" ]; then
  echo "Aster main is already at the latest GitHub commit ($(git rev-parse --short origin/main))."
else
  echo "Updates found on origin/main. Pulling fast-forward changes..."
  git pull --ff-only origin main
fi

echo "[2/4] Installing/updating Node dependencies..."
npm install --no-audit --no-fund

echo "[3/4] Checking JavaScript and shell scripts..."
npm run check

echo "[4/4] Running automated tests..."
npm test

echo
echo "Aster Update complete. The bot was NOT started or restarted."
echo "Use Run (or Aster Run) when you want to bring Aster online."
