#!/data/data/com.termux/files/usr/bin/bash
set -eu
SHORTCUTS="$HOME/.shortcuts"
mkdir -p "$SHORTCUTS"
write_shortcut() {
  local name="$1"
  local command="$2"
  cat > "$SHORTCUTS/$name" <<EOF
#!/data/data/com.termux/files/usr/bin/bash
exec "$HOME/Aster/scripts/aster-service.sh" $command
EOF
  chmod 700 "$SHORTCUTS/$name"
}
write_shortcut "Aster Start" "start"
write_shortcut "Aster Stop" "stop"
write_shortcut "Aster Restart" "restart"
write_shortcut "Aster Status" "status"
write_shortcut "Aster Logs" "logs"
write_shortcut "Aster Dashboard" "dashboard"
printf '%s\n' "Installed Aster Start/Stop/Restart/Status/Logs/Dashboard shortcuts."
printf '%s\n' "Refresh or re-add the Termux:Widget home-screen widget."
