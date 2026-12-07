#!/data/data/com.termux/files/usr/bin/bash
set -eu
ROOT="$HOME/Aster"
STATE_DIR="$HOME/.local/state/aster"
PID_FILE="$STATE_DIR/aster.pid"
LOG_DIR="$ROOT/logs"
LOG_FILE="$LOG_DIR/aster.log"
mkdir -p "$STATE_DIR" "$LOG_DIR"

valid_pid() {
  [ -f "$PID_FILE" ] || return 1
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  local command_line
  command_line="$(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null || true)"
  [[ "$command_line" == *"$ROOT/src/index.js"* ]]
}
start_aster() {
  if valid_pid; then echo "Aster is already running (PID $(cat "$PID_FILE"))."; return 0; fi
  rm -f "$PID_FILE"
  if [ ! -f "$ROOT/.env" ]; then echo "Missing $ROOT/.env. Configure the Discord token locally first."; return 1; fi
  if ! command -v node >/dev/null 2>&1; then echo "Node.js is not installed."; return 1; fi
  if [ -f "$LOG_FILE" ]; then
    local log_size
    log_size="$(wc -c < "$LOG_FILE" 2>/dev/null || echo 0)"
    if [ "$log_size" -gt 5242880 ]; then mv -f "$LOG_FILE" "$LOG_FILE.1"; fi
  fi
  cd "$ROOT"
  if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock || true; fi
  nohup node "$ROOT/src/index.js" >> "$LOG_FILE" 2>&1 < /dev/null &
  local pid=$!
  printf '%s\n' "$pid" > "$PID_FILE"
  sleep 2
  if valid_pid; then echo "Aster started (PID $pid)."; echo "Log: $LOG_FILE"; else
    rm -f "$PID_FILE"
    if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock || true; fi
    echo "Aster did not stay running. Recent log output:"
    tail -n 35 "$LOG_FILE" 2>/dev/null || true
    return 1
  fi
}
stop_aster() {
  if ! valid_pid; then rm -f "$PID_FILE"; if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock || true; fi; echo "Aster is not running under the service manager."; return 0; fi
  local pid
  pid="$(cat "$PID_FILE")"
  kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 12); do
    if ! kill -0 "$pid" 2>/dev/null; then rm -f "$PID_FILE"; if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock || true; fi; echo "Aster stopped."; return 0; fi
    sleep 1
  done
  echo "Aster has not exited yet. Check the log before trying again."
  return 1
}
case "\${1:-status}" in
  start) start_aster ;;
  stop) stop_aster ;;
  restart) stop_aster; start_aster ;;
  status) if valid_pid; then echo "Aster is running (PID $(cat "$PID_FILE"))."; else rm -f "$PID_FILE"; if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock || true; fi; echo "Aster is not running under the service manager."; fi ;;
  logs) tail -n 100 "$LOG_FILE" 2>/dev/null || echo "No Aster log exists yet." ;;
  dashboard) termux-open-url "http://127.0.0.1:8787" ;;
  *) echo "Usage: aster-service.sh {start|stop|restart|status|logs|dashboard}"; exit 2 ;;
esac
