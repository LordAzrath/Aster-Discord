#!/data/data/com.termux/files/usr/bin/bash
set -u
ROOT="$HOME/Aster"
STATE_DIR="$HOME/.local/state/aster"
PID_FILE="$STATE_DIR/aster.pid"
SUPERVISOR_PID_FILE="$STATE_DIR/aster-supervisor.pid"
RESTART_HISTORY="$STATE_DIR/restart-history"
LOG_FILE="$ROOT/logs/aster.log"
RESTART_WINDOW_SECONDS=600
MAX_RESTARTS_IN_WINDOW=5
mkdir -p "$STATE_DIR" "$ROOT/logs"
stop_requested=0
child_pid=""
request_stop() {
  stop_requested=1
  if [[ "$child_pid" =~ ^[0-9]+$ ]]; then kill -TERM "$child_pid" 2>/dev/null || true; fi
}
trap request_stop TERM INT HUP
printf '%s\n' "$$" > "$SUPERVISOR_PID_FILE"
: > "$RESTART_HISTORY"

while [ "$stop_requested" -eq 0 ]; do
  cd "$ROOT" || exit 1
  node "$ROOT/src/index.js" >> "$LOG_FILE" 2>&1 &
  child_pid=$!
  printf '%s\n' "$child_pid" > "$PID_FILE"
  wait "$child_pid"
  exit_code=$?
  child_pid=""
  rm -f "$PID_FILE"
  [ "$stop_requested" -eq 0 ] || break
  if [ "$exit_code" -eq 0 ]; then
    printf '[Aster supervisor] Node exited cleanly without a stop request; supervisor will not restart it.\n' >> "$LOG_FILE"
    break
  fi
  now="$(date +%s)"
  history_tmp="$RESTART_HISTORY.tmp"
  if [ -f "$RESTART_HISTORY" ]; then
    awk -v cutoff="$((now - RESTART_WINDOW_SECONDS))" '$1 ~ /^[0-9]+$/ && $1 >= cutoff { print $1 }' "$RESTART_HISTORY" > "$history_tmp"
  else
    : > "$history_tmp"
  fi
  printf '%s\n' "$now" >> "$history_tmp"
  mv -f "$history_tmp" "$RESTART_HISTORY"
  restart_count="$(wc -l < "$RESTART_HISTORY" | tr -d ' ')"
  if [ "$restart_count" -ge "$MAX_RESTARTS_IN_WINDOW" ]; then
    printf '[Aster supervisor] CRASH LOOP: Node exited %s times within %s seconds. Automatic restarts are paused. Inspect %s, fix the cause, then run Start manually. Last exit code: %s.\n' "$restart_count" "$RESTART_WINDOW_SECONDS" "$LOG_FILE" "$exit_code" >> "$LOG_FILE"
    break
  fi
  delay=$((3 * (2 ** (restart_count - 1))))
  [ "$delay" -le 30 ] || delay=30
  printf '[Aster supervisor] Node exited with code %s; restart %s/%s in %s seconds.\n' "$exit_code" "$restart_count" "$MAX_RESTARTS_IN_WINDOW" "$delay" >> "$LOG_FILE"
  for ((second=0; second<delay; second++)); do
    [ "$stop_requested" -eq 0 ] || break
    sleep 1
  done
done
rm -f "$PID_FILE"
if [ "$(cat "$SUPERVISOR_PID_FILE" 2>/dev/null || true)" = "$$" ]; then rm -f "$SUPERVISOR_PID_FILE"; fi
exit 0
