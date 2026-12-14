#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="${ASTER_ROOT:-$HOME/Aster}"
cd "$ROOT" || { echo "Aster folder not found at $ROOT"; exit 1; }

STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/aster"
mkdir -p "$STATE_DIR"
LOCK_DIR="$STATE_DIR/update.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  OWNER="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
  if [[ "$OWNER" =~ ^[0-9]+$ ]] && kill -0 "$OWNER" 2>/dev/null; then
    echo "Another Aster update is already running (PID $OWNER)."
    exit 1
  fi
  rm -f "$LOCK_DIR/pid"
  rmdir "$LOCK_DIR" 2>/dev/null || { echo "Could not safely recover the stale updater lock."; exit 1; }
  mkdir "$LOCK_DIR" || { echo "Could not acquire the updater lock."; exit 1; }
fi
printf "%s\n" "$BASHPID" > "$LOCK_DIR/pid"
cleanup_lock() {
  if [ "$(cat "$LOCK_DIR/pid" 2>/dev/null || true)" = "$BASHPID" ]; then
    rm -f "$LOCK_DIR/pid"
    rmdir "$LOCK_DIR" 2>/dev/null || true
  fi
}
trap cleanup_lock EXIT
echo "=== Aster Update ==="
command -v node >/dev/null 2>&1 || { echo "Node.js is not installed."; exit 1; }
if ! node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=13)?0:1)"; then
  echo "Aster requires Node.js 22.13 or newer for its built-in SQLite engine. Update Node.js, then retry."
  exit 1
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo "This folder is not a Git repository."; exit 1; fi

# Back up ignored/private runtime state outside the repository before any Git operation.
umask 077
# Git does not track these paths; keeping an external snapshot also protects against
# future updater changes accidentally cleaning or replacing local state.
BACKUP_DIR="$STATE_DIR/backups"
mkdir -p "$BACKUP_DIR"
BACKUP_ARCHIVE="$BACKUP_DIR/pre-update-$(date +%Y%m%d-%H%M%S)-${BASHPID}.tar.gz"
PRESERVE_PATHS=()
for preserve_path in .env data Memory; do
  if [ -e "$preserve_path" ]; then PRESERVE_PATHS+=("$preserve_path"); fi
done
if [ "${#PRESERVE_PATHS[@]}" -gt 0 ]; then
  tar -czf "$BACKUP_ARCHIVE" -- "${PRESERVE_PATHS[@]}"
  tar -tzf "$BACKUP_ARCHIVE" >/dev/null
  echo "Private config and Memory backup verified: $BACKUP_ARCHIVE"
else
  echo "No existing .env, data or Memory paths found to back up."
fi

# Capture changed paths before stashing so local versions can be restored even
# when the incoming release changes or adds a file with the same path.
TRACKED_PATHS=()
UNTRACKED_PATHS=()
while IFS= read -r -d '' path; do TRACKED_PATHS+=("$path"); done < <(git diff --name-only --no-renames -z HEAD --)
while IFS= read -r -d '' path; do UNTRACKED_PATHS+=("$path"); done < <(git ls-files --others --exclude-standard -z)

STASH_REF=""
RESTORE_PENDING=0
RESTORE_CONFLICTS=0
restore_local_changes() {
  local path
  if [ -z "$STASH_REF" ]; then return 0; fi
  echo "Restoring your local files..."
  for path in "${TRACKED_PATHS[@]}"; do
    # Never copy an old local file over a path changed by the incoming release.
    # Keep the original stash if any overlap needs manual reconciliation.
    if ! git diff --quiet "$OLD_COMMIT" HEAD -- "$path"; then
      echo "CONFLICT: upstream changed $path; keeping the released version and retaining your local copy in the updater stash."
      RESTORE_CONFLICTS=1
      continue
    fi
    if git cat-file -e "$STASH_REF:$path" 2>/dev/null; then
      git restore --source="$STASH_REF" --worktree -- "$path"
    else
      rm -f -- "$path"
    fi
  done
  if [ "${#UNTRACKED_PATHS[@]}" -gt 0 ]; then
    for path in "${UNTRACKED_PATHS[@]}"; do
      if [ -e "$path" ]; then
        echo "CONFLICT: untracked path $path now exists in the release; keeping the released version and retaining your local copy in the updater stash."
        RESTORE_CONFLICTS=1
        continue
      fi
      git restore --source="$STASH_REF^3" --worktree -- "$path"
    done
  fi
  if [ "$RESTORE_CONFLICTS" = 1 ]; then
    echo "Non-conflicting local files restored. Conflicting local copies remain safely in Git stash $STASH_REF; inspect with: git stash show -p $STASH_REF"
  else
    local stash_selector
    stash_selector="$(git stash list --format="%gd %H" | while read -r selector sha; do if [ "$sha" = "$STASH_REF" ]; then echo "$selector"; break; fi; done)"
    if [ -n "$stash_selector" ]; then
      git stash drop "$stash_selector" >/dev/null
    else
      echo "WARNING: restored updater stash $STASH_REF could not be safely identified for cleanup; it has been left untouched."
    fi
  fi
  STASH_REF=""
  RESTORE_PENDING=0
  if [ "$RESTORE_CONFLICTS" = 1 ]; then
    echo "Update applied without rolling back release files. Conflicting local edits were retained in Git stash for manual recovery."
  else
    echo "Local files restored."
  fi
}

cleanup_restore() {
  if [ "$RESTORE_PENDING" = 1 ]; then
    echo "WARNING: automatic restoration did not finish. Your saved changes remain in Git stash."
    restore_local_changes || echo "Recovery needed: run 'git stash list' and do not drop the Aster updater stash."
  fi
}
trap 'cleanup_restore; cleanup_lock' EXIT

if [ "${#TRACKED_PATHS[@]}" -gt 0 ] || [ "${#UNTRACKED_PATHS[@]}" -gt 0 ]; then
  echo
  echo "Local changes detected:"
  git status --short
  echo
  echo "Continue updating while preserving these local files? (Y/N)"
  REPLY=""
  # Companion/GUI command launchers may leave stdin detached from the terminal.
  # Prefer the controlling TTY so the user's Y/N answer is actually received.
  if [[ -r /dev/tty && -w /dev/tty ]]; then
    # A readable /dev/tty node may still be unavailable to a non-interactive
    # test/launcher. Fall back to stdin if opening the controlling TTY fails.
    if ! read -r REPLY </dev/tty 2>/dev/null; then
      if ! read -r REPLY; then
        echo "No interactive terminal input available. Update cancelled; nothing was changed."
        exit 1
      fi
    fi
  elif ! read -r REPLY; then
    echo "No interactive terminal input available. Update cancelled; nothing was changed."
    exit 1
  fi
  # Termux/Android terminals and some launcher bridges can deliver CRLF or
  # surrounding whitespace. Normalize before validating the affirmative reply.
  REPLY="${REPLY//
    *) echo "Update cancelled. Your local files were not changed."; exit 0 ;;
  esac

  OLD_STASH="$(git rev-parse -q --verify refs/stash 2>/dev/null || true)"
  git stash push --include-untracked -m "Aster updater: preserve local files"
  STASH_REF="$(git rev-parse -q --verify refs/stash 2>/dev/null || true)"
  if [ -z "$STASH_REF" ] || [ "$STASH_REF" = "$OLD_STASH" ]; then
    echo "Could not safely save local changes. Update cancelled."
    exit 1
  fi
  RESTORE_PENDING=1
  echo "Local changes safely saved before updating."
fi

# Aster releases are published on main. Never silently follow a stale feature branch.
OLD_COMMIT="$(git rev-parse HEAD)"
echo "[1/3] Checking GitHub main..."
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

if [ "$RESTORE_PENDING" = 1 ]; then
  restore_local_changes
fi

# Restore only missing private paths; never overwrite newer local data.
if [ -n "${BACKUP_ARCHIVE:-}" ] && [ -s "$BACKUP_ARCHIVE" ]; then
  MISSING_PRIVATE=()
  for preserve_path in "${PRESERVE_PATHS[@]}"; do
    if [ ! -e "$preserve_path" ]; then MISSING_PRIVATE+=("$preserve_path"); fi
  done
  if [ "${#MISSING_PRIVATE[@]}" -gt 0 ]; then
    echo "WARNING: a private local path is missing after update; restoring it from the verified backup."
    tar -xzf "$BACKUP_ARCHIVE" -- "${MISSING_PRIVATE[@]}"
  fi
  for preserve_path in "${PRESERVE_PATHS[@]}"; do
    [ -e "$preserve_path" ] || { echo "ERROR: could not verify preserved path: $preserve_path"; exit 1; }
  done
  echo "Verified local .env/data/Memory paths remain present."
fi

echo "[2/3] Checking whether Node dependencies changed..."
if git diff --quiet "$OLD_COMMIT" HEAD -- package.json package-lock.json && [ -d node_modules ]; then
  echo "Dependency manifests are unchanged and node_modules exists; skipping npm install."
else
  echo "Dependencies changed or node_modules is missing; installing only what's needed..."
  npm install --prefer-offline --no-audit --no-fund
fi

echo "[3/4] Installing the Termux-wide Shizuku rish command..."
if [[ -f scripts/install-shizuku-rish.sh ]]; then
  if bash scripts/install-shizuku-rish.sh; then
    echo "Global rish command is ready (or will be ready when the Shizuku script is present)."
  else
    echo "WARNING: Shizuku rish setup could not be completed. The Aster update itself can continue."
  fi
else
  echo "Shizuku rish installer is unavailable in this release; skipping."
fi

echo "[4/4] Update complete."
echo "Full developer checks and tests are available separately with: npm run check && npm test"

if [ -n "$(git status --short)" ]; then
  echo
  echo "Local files currently preserved:"
  git status --short
fi
echo
echo "Installed source version: $(node -p "require('./package.json').version")"
echo "Aster Update complete. The bot was NOT started or restarted."
echo "Use Run (or Aster Run) when you want to bring Aster online."
\\r'/}"
  REPLY="${REPLY#"${REPLY%%[![:space:]]*}"}"
  REPLY="${REPLY%"${REPLY##*[![:space:]]}"}"
  REPLY="${REPLY,,}"
  case "$REPLY" in
    y|yes) ;;
    *) echo "Update cancelled. Your local files were not changed."; exit 0 ;;
  esac

  OLD_STASH="$(git rev-parse -q --verify refs/stash 2>/dev/null || true)"
  git stash push --include-untracked -m "Aster updater: preserve local files"
  STASH_REF="$(git rev-parse -q --verify refs/stash 2>/dev/null || true)"
  if [ -z "$STASH_REF" ] || [ "$STASH_REF" = "$OLD_STASH" ]; then
    echo "Could not safely save local changes. Update cancelled."
    exit 1
  fi
  RESTORE_PENDING=1
  echo "Local changes safely saved before updating."
fi

# Aster releases are published on main. Never silently follow a stale feature branch.
OLD_COMMIT="$(git rev-parse HEAD)"
echo "[1/3] Checking GitHub main..."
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

if [ "$RESTORE_PENDING" = 1 ]; then
  restore_local_changes
fi

# Restore only missing private paths; never overwrite newer local data.
if [ -n "${BACKUP_ARCHIVE:-}" ] && [ -s "$BACKUP_ARCHIVE" ]; then
  MISSING_PRIVATE=()
  for preserve_path in "${PRESERVE_PATHS[@]}"; do
    if [ ! -e "$preserve_path" ]; then MISSING_PRIVATE+=("$preserve_path"); fi
  done
  if [ "${#MISSING_PRIVATE[@]}" -gt 0 ]; then
    echo "WARNING: a private local path is missing after update; restoring it from the verified backup."
    tar -xzf "$BACKUP_ARCHIVE" -- "${MISSING_PRIVATE[@]}"
  fi
  for preserve_path in "${PRESERVE_PATHS[@]}"; do
    [ -e "$preserve_path" ] || { echo "ERROR: could not verify preserved path: $preserve_path"; exit 1; }
  done
  echo "Verified local .env/data/Memory paths remain present."
fi

echo "[2/3] Checking whether Node dependencies changed..."
if git diff --quiet "$OLD_COMMIT" HEAD -- package.json package-lock.json && [ -d node_modules ]; then
  echo "Dependency manifests are unchanged and node_modules exists; skipping npm install."
else
  echo "Dependencies changed or node_modules is missing; installing only what's needed..."
  npm install --prefer-offline --no-audit --no-fund
fi

echo "[3/4] Installing the Termux-wide Shizuku rish command..."
if [[ -f scripts/install-shizuku-rish.sh ]]; then
  if bash scripts/install-shizuku-rish.sh; then
    echo "Global rish command is ready (or will be ready when the Shizuku script is present)."
  else
    echo "WARNING: Shizuku rish setup could not be completed. The Aster update itself can continue."
  fi
else
  echo "Shizuku rish installer is unavailable in this release; skipping."
fi

echo "[4/4] Update complete."
echo "Full developer checks and tests are available separately with: npm run check && npm test"

if [ -n "$(git status --short)" ]; then
  echo
  echo "Local files currently preserved:"
  git status --short
fi
echo
echo "Installed source version: $(node -p "require('./package.json').version")"
echo "Aster Update complete. The bot was NOT started or restarted."
echo "Use Run (or Aster Run) when you want to bring Aster online."
