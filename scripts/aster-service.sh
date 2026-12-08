#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
STATE_DIR="$HOME/.local/state/aster"
PID_FILE="$STATE_DIR/aster.pid"
LOG_DIR="$ROOT/logs"
LOG_FILE="$LOG_DIR/aster.log"
mkdir -p "$STATE_DIR" "$LOG_DIR"

# Validate both the PID and its command line. This avoids trusting a stale PID
# file after Android/HyperOS kills Termux or the Node process exits unexpectedly.
pid_is_aster() {
  local pid="$1" command_line state
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  [[ -r "/proc/$pid/cmdline" && -r "/proc/$pid/stat" ]] || return 1
  command_line="$(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null || true)"
  [[ "$command_line" == *"$ROOT/src/index.js"* ]] || return 1
  state="$(sed 's/.*) //' "/proc/$pid/stat" 2>/dev/null | cut -d' ' -f1)"
  [[ "$state" != "Z" && "$state" != "X" ]]
}

find_aster_pid() {
  local entry pid
  for entry in /proc/[0-9]*; do
    [ -d "$entry" ] || continue
    pid="${entry##*/}"
    if pid_is_aster "$pid"; then
      printf '%s\n' "$pid"
      return 0
    fi
  done
  return 1
}

current_aster_pid() {
  local pid=""
  if [ -f "$PID_FILE" ]; then
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if pid_is_aster "$pid"; then printf '%s\n' "$pid"; return 0; fi
  fi
  # Recover the real process if the PID file was lost or became stale.
  pid="$(find_aster_pid || true)"
  if [ -n "$pid" ]; then printf '%s\n' "$pid" > "$PID_FILE"; printf '%s\n' "$pid"; return 0; fi
  rm -f "$PID_FILE"
  return 1
}

release_wake_lock() {
  if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock >/dev/null 2>&1 || true; fi
}

start_aster() {
  local existing
  if existing="$(current_aster_pid)"; then
    echo "Aster is already running (PID $existing)."
    return 0
  fi
  if [ ! -f "$ROOT/.env" ]; then echo "Missing $ROOT/.env. Configure the Discord token locally first."; return 1; fi
  if ! command -v node >/dev/null 2>&1; then echo "Node.js is not installed."; return 1; fi
  if [ ! -f "$ROOT/src/index.js" ]; then echo "Aster entry point is missing: $ROOT/src/index.js"; return 1; fi
  if [ ! -d "$ROOT/node_modules" ]; then echo "Dependencies are missing. Run Aster Update first."; return 1; fi
  if [ -f "$LOG_FILE" ]; then
    local log_size
    log_size="$(wc -c < "$LOG_FILE" 2>/dev/null || echo 0)"
    if [ "$log_size" -gt 5242880 ]; then mv -f "$LOG_FILE" "$LOG_FILE.1"; fi
  fi
  cd "$ROOT"
  if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock >/dev/null 2>&1 || true; fi
  nohup node "$ROOT/src/index.js" >> "$LOG_FILE" 2>&1 < /dev/null &
  local pid=$!
  printf '%s\n' "$pid" > "$PID_FILE"
  sleep 2
  if pid_is_aster "$pid"; then
    echo "Aster started (PID $pid)."
    echo "Log: $LOG_FILE"
    return 0
  fi
  rm -f "$PID_FILE"
  release_wake_lock
  echo "Aster did not stay running. Recent log output:"
  tail -n 35 "$LOG_FILE" 2>/dev/null || true
  return 1
}

stop_aster() {
  local pid
  if ! pid="$(current_aster_pid)"; then
    release_wake_lock
    echo "Aster is not running."
    return 0
  fi
  kill -TERM "$pid" 2>/dev/null || true
  # Check the actual Node process, not kill -0 alone: a zombie can still pass
  # kill -0 after it has exited, which previously caused false stop failures.
  local elapsed=0
  while [ "$elapsed" -lt 15 ]; do
    if ! pid_is_aster "$pid"; then
      rm -f "$PID_FILE"
      release_wake_lock
      echo "Aster stopped (PID $pid)."
      return 0
    fi
    sleep 0.5
    elapsed=$((elapsed + 1))
  done
  if pid_is_aster "$pid"; then
    echo "Aster did not exit after SIGTERM. Sending SIGKILL to the verified Aster process."
    kill -KILL "$pid" 2>/dev/null || true
  fi
  for _ in 1 2 3 4 5 6; do
    if ! pid_is_aster "$pid"; then
      rm -f "$PID_FILE"
      release_wake_lock
      echo "Aster stopped (PID $pid)."
      return 0
    fi
    sleep 0.5
  done
  echo "Aster is still present after the stop request. Check the Aster log and Termux process state."
  return 1
}

status_aster() {
  local pid
  if pid="$(current_aster_pid)"; then
    echo "Aster is running (PID $pid)."
  else
    release_wake_lock
    echo "Aster is not running."
  fi
}

case "${1:-status}" in
  start) start_aster ;;
  stop) stop_aster ;;
  restart) stop_aster && start_aster ;;
  status) status_aster ;;
  logs) tail -n 100 "$LOG_FILE" 2>/dev/null || echo "No Aster log exists yet." ;;
  dashboard) termux-open-url "http://127.0.0.1:8787" ;;
  *) echo "Usage: aster-service.sh {start|stop|restart|status|logs|dashboard}"; exit 2 ;;
esac
