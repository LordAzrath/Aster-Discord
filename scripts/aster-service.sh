#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
STATE_DIR="$HOME/.local/state/aster"
PID_FILE="$STATE_DIR/aster.pid"
SUPERVISOR_PID_FILE="$STATE_DIR/aster-supervisor.pid"
LOCK_DIR="$STATE_DIR/control.lock"
LOG_DIR="$ROOT/logs"
LOG_FILE="$LOG_DIR/aster.log"
mkdir -p "$STATE_DIR" "$LOG_DIR"

pid_is_aster() {
  local pid="$1" command_line state
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  [[ -r "/proc/$pid/cmdline" && -r "/proc/$pid/stat" ]] || return 1
  command_line="$(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null || true)"
  [[ "$command_line" == *"$ROOT/src/index.js"* ]] || return 1
  state="$(sed 's/.*) //' "/proc/$pid/stat" 2>/dev/null | cut -d' ' -f1)"
  [[ "$state" != "Z" && "$state" != "X" ]]
}

find_aster_pids() {
  local entry pid
  for entry in /proc/[0-9]*; do
    [ -d "$entry" ] || continue
    pid="${entry##*/}"
    if pid_is_aster "$pid"; then printf '%s\n' "$pid"; fi
  done
}

current_aster_pid() {
  local pid=""
  if [ -f "$PID_FILE" ]; then
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if pid_is_aster "$pid"; then printf '%s\n' "$pid"; return 0; fi
  fi
  pid="$(find_aster_pids | head -n 1 || true)"
  if [ -n "$pid" ]; then printf '%s\n' "$pid" > "$PID_FILE"; printf '%s\n' "$pid"; return 0; fi
  rm -f "$PID_FILE"
  return 1
}

acquire_control_lock() {
  local attempt owner
  if [ -L "$LOCK_DIR" ]; then
    echo "Safety stop: Aster control lock path is a symbolic link."
    return 1
  fi
  for attempt in $(seq 1 20); do
    if mkdir "$LOCK_DIR" 2>/dev/null; then
      printf '%s\n' "$$" > "$LOCK_DIR/pid"
      trap 'if [ "$(cat "$LOCK_DIR/pid" 2>/dev/null || true)" = "$$" ]; then rm -f "$LOCK_DIR/pid"; rmdir "$LOCK_DIR" 2>/dev/null || true; fi' EXIT
      return 0
    fi
    if [ -L "$LOCK_DIR" ]; then
      echo "Safety stop: Aster control lock path became a symbolic link."
      return 1
    fi
    owner="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
    if [[ "$owner" =~ ^[0-9]+$ ]] && kill -0 "$owner" 2>/dev/null; then
      sleep 0.25
      continue
    fi
    rm -f "$LOCK_DIR/pid"
    if ! rmdir "$LOCK_DIR" 2>/dev/null; then
      echo "Could not safely recover the stale Aster control lock."
      return 1
    fi
  done
  echo "Another Aster service operation is still running. Wait a moment and retry."
  return 1
}

release_wake_lock() {
  if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock >/dev/null 2>&1 || true; fi
}

start_aster() {
  local -a pids=()
  mapfile -t pids < <(find_aster_pids)
  if [ "${#pids[@]}" -eq 1 ]; then
    printf '%s\n' "${pids[0]}" > "$PID_FILE"
    echo "Aster is already running (PID ${pids[0]})."
    return 0
  elif [ "${#pids[@]}" -gt 1 ]; then
    echo "Safety stop: multiple Aster processes are already running: ${pids[*]}"
    echo "Run Stop once to close the verified Aster processes, then Start again."
    return 1
  fi
  rm -f "$PID_FILE"
  [ -f "$ROOT/.env" ] || { echo "Missing $ROOT/.env. Configure the Discord token locally first."; return 1; }
  command -v node >/dev/null 2>&1 || { echo "Node.js is not installed."; return 1; }
  if ! node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=13)?0:1)"; then echo "Aster requires Node.js 22.13 or newer for built-in SQLite."; return 1; fi
  [ -f "$ROOT/src/index.js" ] || { echo "Aster entry point is missing: $ROOT/src/index.js"; return 1; }
  [ -d "$ROOT/node_modules" ] || { echo "Dependencies are missing. Run Update first."; return 1; }
  if [ -f "$LOG_FILE" ]; then
    local log_size
    log_size="$(wc -c < "$LOG_FILE" 2>/dev/null || echo 0)"
    if [ "$log_size" -gt 5242880 ]; then mv -f "$LOG_FILE" "$LOG_FILE.1"; fi
  fi
  cd "$ROOT"
  command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock >/dev/null 2>&1 || true
  nohup bash "$ROOT/scripts/aster-supervisor.sh" >> "$LOG_FILE" 2>&1 < /dev/null &
  local supervisor_pid=$!
  printf '%s\n' "$supervisor_pid" > "$SUPERVISOR_PID_FILE"
  local pid=""
  for attempt in $(seq 1 12); do
    pid="$(find_aster_pids | head -n 1 || true)"
    if [ -n "$pid" ] && pid_is_aster "$pid"; then
      printf '%s\n' "$pid" > "$PID_FILE"
      echo "Aster started under automatic restart supervision (PID $pid)."
      echo "Supervisor PID: $supervisor_pid"
      echo "Log: $LOG_FILE"
      return 0
    fi
    if ! kill -0 "$supervisor_pid" 2>/dev/null; then break; fi
    sleep 1
  done
  echo "Aster supervisor did not start a healthy Node process. Recent log output:"
  tail -n 45 "$LOG_FILE" 2>/dev/null || true
  return 1
}

stop_aster() {
  local supervisor_pid=""
  [ -f "$SUPERVISOR_PID_FILE" ] && supervisor_pid="$(cat "$SUPERVISOR_PID_FILE" 2>/dev/null || true)"
  local -a pids=()
  mapfile -t pids < <(find_aster_pids)
  if [[ "$supervisor_pid" =~ ^[0-9]+$ ]] && kill -0 "$supervisor_pid" 2>/dev/null; then
    echo "Stopping Aster supervisor (PID $supervisor_pid) and its child process."
    kill -TERM "$supervisor_pid" 2>/dev/null || true
  elif [ "${#pids[@]}" -eq 0 ]; then
    rm -f "$PID_FILE" "$SUPERVISOR_PID_FILE"
    release_wake_lock
    echo "Aster is not running."
    return 0
  fi
  local attempt remaining pid
  for attempt in $(seq 1 120); do
    remaining=0
    for pid in "${pids[@]}"; do pid_is_aster "$pid" && remaining=$((remaining + 1)); done
    if [ "$remaining" -eq 0 ] && { ! [[ "$supervisor_pid" =~ ^[0-9]+$ ]] || ! kill -0 "$supervisor_pid" 2>/dev/null; }; then break; fi
    sleep 0.5
  done
  for pid in "${pids[@]}"; do if pid_is_aster "$pid"; then kill -KILL "$pid" 2>/dev/null || true; fi; done
  if [[ "$supervisor_pid" =~ ^[0-9]+$ ]] && kill -0 "$supervisor_pid" 2>/dev/null; then kill -KILL "$supervisor_pid" 2>/dev/null || true; fi
  rm -f "$PID_FILE" "$SUPERVISOR_PID_FILE"
  release_wake_lock
  echo "Aster stopped."
}

status_aster() {
  local -a pids=()
  mapfile -t pids < <(find_aster_pids)
  if [ "${#pids[@]}" -eq 1 ]; then
    printf '%s\n' "${pids[0]}" > "$PID_FILE"
    echo "Aster is running (PID ${pids[0]})."
  elif [ "${#pids[@]}" -gt 1 ]; then
    echo "WARNING: ${#pids[@]} Aster processes detected: ${pids[*]}"
    echo "Use Stop to terminate the verified Aster processes, then Start once."
    return 1
  else
    rm -f "$PID_FILE"
    release_wake_lock
    echo "Aster is not running."
  fi
}

acquire_control_lock
case "${1:-status}" in
  start) start_aster ;;
  stop) stop_aster ;;
  restart) stop_aster && start_aster ;;
  status) status_aster ;;
  logs)
    for file in "$LOG_FILE" "$LOG_DIR/companion-maintenance.log"; do
      echo "=== $(basename "$file") ==="
      if [[ -f "$file" ]]; then
        tail -n "${2:-150}" "$file" | sed -E \
          -e 's/(DISCORD_TOKEN[[:space:]]*=[[:space:]]*)[^[:space:]]+/\1[REDACTED]/g' \
          -e 's/(OPENROUTER_API_KEY[[:space:]]*=[[:space:]]*)[^[:space:]]+/\1[REDACTED]/g' \
          -e 's/([Aa]uthorization:[[:space:]]*[Bb]earer[[:space:]]+)[^[:space:]]+/\1[REDACTED]/g'
      else
        echo "No log file exists yet."
      fi
    done
    ;;
  dashboard) termux-open-url "http://127.0.0.1:8787" ;;
  *) echo "Usage: aster-service.sh {start|stop|restart|status|logs|dashboard}"; exit 2 ;;
esac
