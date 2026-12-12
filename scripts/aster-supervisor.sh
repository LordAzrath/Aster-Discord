#!/data/data/com.termux/files/usr/bin/bash
set -u
ROOT="$HOME/Aster"; STATE_DIR="$HOME/.local/state/aster"; PID_FILE="$STATE_DIR/aster.pid"; SUPERVISOR_PID_FILE="$STATE_DIR/aster-supervisor.pid"; LOG_FILE="$ROOT/logs/aster.log"
mkdir -p "$STATE_DIR" "$ROOT/logs"; stop_requested=0; child_pid=""
request_stop(){ stop_requested=1; if [[ "$child_pid" =~ ^[0-9]+$ ]];then kill -TERM "$child_pid" 2>/dev/null||true;fi; }
trap request_stop TERM INT HUP
printf '%s\n' "$$" > "$SUPERVISOR_PID_FILE"
while [ "$stop_requested" -eq 0 ];do
 cd "$ROOT"||exit 1; node "$ROOT/src/index.js" >> "$LOG_FILE" 2>&1 & child_pid=$!; printf '%s\n' "$child_pid" > "$PID_FILE"
 wait "$child_pid";exit_code=$?;child_pid="";rm -f "$PID_FILE";[ "$stop_requested" -eq 0 ]||break
 printf '[Aster supervisor] Node process exited with code %s; restarting in 3 seconds.\n' "$exit_code" >> "$LOG_FILE"
 for _ in 1 2 3;do [ "$stop_requested" -eq 0 ]||break;sleep 1;done
done
rm -f "$PID_FILE";if [ "$(cat "$SUPERVISOR_PID_FILE" 2>/dev/null||true)" = "$$" ];then rm -f "$SUPERVISOR_PID_FILE";fi
exit 0
