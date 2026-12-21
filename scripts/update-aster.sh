#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="${ASTER_ROOT:-$HOME/Aster}"
cd "$ROOT" || { echo "Aster folder not found at $ROOT"; exit 1; }

# Explicit non-interactive confirmation: Aster Update --yes (or -y) preserves
# local files without prompting, same as ASTER_AUTO_PRESERVE_LOCAL=1.
for update_arg in "$@"; do
  case "$update_arg" in
    --yes|-y) ASTER_AUTO_PRESERVE_LOCAL=1 ;;
  esac
done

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
  if [ "${ASTER_AUTO_PRESERVE_LOCAL:-0}" = "1" ]; then
    # Explicit bootstrap mode: user has chosen to update and preserve local files.
    echo "Automatically preserving local files (confirmed non-interactively)."
  else
    # Read the answer from exactly one source. The previous implementation
    # read /dev/tty first and, on an empty/failed reply, read stdin as a
    # fallback; on Termux that could consume the typed answer in the first
    # read and then validate whatever arrived next (often an empty line),
    # cancelling the update despite a clear "Y". Prefer stdin when it is
    # already the terminal; only use /dev/tty when stdin is redirected
    # (Companion/widget launchers), and plain stdin otherwise (pipes/tests).
    CONFIRMED=""
    for attempt in 1 2 3; do
      echo "Continue updating while preserving these local files? (Y/N)"
      REPLY=""
      READ_OK=1
      if [ -t 0 ] || [ -p /dev/stdin ] || [ -f /dev/stdin ] || [ -S /dev/stdin ]; then
        # Terminal, pipe, socket or redirected file: answer arrives on stdin.
        IFS= read -r REPLY || READ_OK=0
      elif [[ -r /dev/tty && -w /dev/tty ]]; then
        # stdin was redirected away (e.g. /dev/null by a launcher) but a
        # controlling terminal exists for the user to answer on.
        IFS= read -r REPLY </dev/tty 2>/dev/null || READ_OK=0
      else
        IFS= read -r REPLY || READ_OK=0
      fi
      if [ "$READ_OK" = 0 ] && [ -z "$REPLY" ]; then
        echo "No interactive terminal input available. Update cancelled; nothing was changed."
        echo "To update non-interactively, run: ASTER_AUTO_PRESERVE_LOCAL=1 Aster Update"
        exit 1
      fi
      # Terminals and launcher bridges can deliver CRLF, surrounding
      # whitespace, ANSI escapes or bracketed-paste markers around the
      # answer. Keep only the letters before validating.
      NORMALIZED="$(printf '%s' "$REPLY" | sed 's/\x1b\[[0-9;?]*[ -/]*[@-~]//g' | tr -cd 'A-Za-z' | tr '[:upper:]' '[:lower:]')"
      case "$NORMALIZED" in
        y|yes) CONFIRMED=1; break ;;
        n|no) break ;;
        *)
          echo "Please answer Y or N."
          ;;
      esac
    done
    if [ -z "$CONFIRMED" ]; then
      echo "Update cancelled. Your local files were not changed."
      exit 0
    fi
  fi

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
  echo "Dependency manifests are unchanged and node_modules exists; skipping npm ci."
else
  echo "Dependencies changed or node_modules is missing; installing exactly what package-lock.json specifies..."
  OLD_LOCK="$(mktemp)"
  git show "$OLD_COMMIT:package-lock.json" > "$OLD_LOCK" 2>/dev/null || echo '{}' > "$OLD_LOCK"
  node scripts/report-dependency-changes.js "$OLD_LOCK" package-lock.json || true
  rm -f "$OLD_LOCK"
  npm ci --prefer-offline --no-audit --no-fund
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

echo "[4/5] Migrating API credentials and refreshing shortcuts..."
# Migrate pre-1.3.6.4 credential files (adds the Muse enable switch) so
# Aster Muse On works immediately after update, without starting Aster.
if node -e "require('./src/services/api-credentials').ensureApiCredentials()" 2>/dev/null; then
  echo "API credentials are up to date."
else
  echo "WARNING: API credentials could not be migrated; Aster Muse Status will explain."
fi
if [ -d "$HOME/.shortcuts" ] && [ -f scripts/install-termux-shortcuts.sh ]; then
  if bash scripts/install-termux-shortcuts.sh >/dev/null; then
    echo "Termux shortcuts refreshed."
  else
    echo "WARNING: shortcut refresh failed; run Aster Shortcuts manually."
  fi
fi

echo "[5/5] Update complete."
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
