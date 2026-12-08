#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
SHORTCUTS="$HOME/.shortcuts"
mkdir -p "$SHORTCUTS"

write_shortcut() {
  local name="$1"; shift
  cat > "$SHORTCUTS/$name" <<EOF
#!/data/data/com.termux/files/usr/bin/bash
cd "$ROOT"
$*
EOF
  chmod 700 "$SHORTCUTS/$name"
}

# Termux:Widget displays shortcut filenames. Keep these labels short and
# deliberately omit the "Aster " prefix from every widget entry.
write_shortcut "Open" 'cd "$HOME/Aster"; exec bash -i'
write_shortcut "Update" 'bash "$HOME/Aster/scripts/update-aster.sh"; exec bash -i'
write_shortcut "Run" 'bash "$HOME/Aster/scripts/run-aster.sh"; exec bash -i'
write_shortcut "Start" 'bash "$HOME/Aster/scripts/aster-service.sh" start; exec bash -i'
write_shortcut "Stop" 'bash "$HOME/Aster/scripts/aster-service.sh" stop; exec bash -i'
write_shortcut "Restart" 'bash "$HOME/Aster/scripts/aster-service.sh" restart; exec bash -i'
write_shortcut "Status" 'bash "$HOME/Aster/scripts/aster-service.sh" status; exec bash -i'
write_shortcut "Logs" 'bash "$HOME/Aster/scripts/aster-service.sh" logs; exec bash -i'
write_shortcut "Dashboard" 'bash "$HOME/Aster/scripts/aster-service.sh" dashboard'
write_shortcut "Diagnose" 'bash "$HOME/Aster/scripts/aster-doctor.sh"; exec bash -i'
write_shortcut "Check" 'npm test && npm run check; exec bash -i'
write_shortcut "App Update" 'bash "$HOME/Aster/scripts/update-aster-app.sh"; exec bash -i'
write_shortcut "Companion Setup" 'bash "$HOME/Aster/scripts/configure-termux-companion.sh"; exec bash -i'
write_shortcut "Boot Setup" 'bash "$HOME/Aster/scripts/setup-termux-boot.sh"; exec bash -i'
write_shortcut "Shortcuts" 'bash "$HOME/Aster/scripts/install-termux-shortcuts.sh"; exec bash -i'

# Remove legacy prefixed widget entries created by earlier Aster installers.
# Only files in Termux's own .shortcuts directory are touched.
find "$SHORTCUTS" -maxdepth 1 -type f -name 'Aster *' -delete

BASHRC="$HOME/.bashrc"
TMP="$(mktemp)"
if [ -f "$BASHRC" ]; then
  awk '
    $0 == "# >>> ASTER COMMANDS >>>" { skip=1; next }
    $0 == "# <<< ASTER COMMANDS <<<" { skip=0; next }
    !skip { print }
  ' "$BASHRC" > "$TMP"
fi
cat >> "$TMP" <<'EOF'

# >>> ASTER COMMANDS >>>
aster_root() { cd "$HOME/Aster"; }
aster_service() { bash "$HOME/Aster/scripts/aster-service.sh" "$1"; }
Aster() {
  if [ "$#" -eq 0 ]; then aster_root; return; fi
  local command="${1,,}"; shift || true
  case "$command" in
    update|pull|sync) bash "$HOME/Aster/scripts/update-aster.sh" "$@" ;;
    run|launch) bash "$HOME/Aster/scripts/run-aster.sh" "$@" ;;
    start|on) aster_service start ;;
    stop|off) aster_service stop ;;
    restart|reboot) aster_service restart ;;
    status|state) aster_service status ;;
    logs|log) aster_service logs ;;
    dashboard|dash|web) aster_service dashboard ;;
    doctor|diagnose|diag|health) bash "$HOME/Aster/scripts/aster-doctor.sh" ;;
    check|test|tests) (cd "$HOME/Aster" && npm test && npm run check) ;;
    shortcuts|widget) bash "$HOME/Aster/scripts/install-termux-shortcuts.sh" ;;
    setup|termux-setup) bash "$HOME/Aster/scripts/configure-termux-companion.sh" ;;
    app-update|apk-update) bash "$HOME/Aster/scripts/update-aster-app.sh" ;;
    app-setup|signing-setup) bash "$HOME/Aster/scripts/setup-android-signing.sh" ;;
    app)
      local sub="${1:-}"; shift || true
      case "${sub,,}" in update|upgrade) bash "$HOME/Aster/scripts/update-aster-app.sh" ;; setup|signing) bash "$HOME/Aster/scripts/setup-android-signing.sh" ;; *) echo "Usage: Aster App [Update|Setup]"; return 2 ;; esac ;;
    companion)
      local sub="${1:-}"; shift || true
      if [[ "${sub,,}" == "setup" ]]; then bash "$HOME/Aster/scripts/configure-termux-companion.sh"; else echo "Usage: Aster Companion Setup"; return 2; fi ;;
    boot)
      local sub="${1:-}"; shift || true
      if [[ "${sub,,}" == "setup" ]]; then bash "$HOME/Aster/scripts/setup-termux-boot.sh"; else echo "Usage: Aster Boot Setup"; return 2; fi ;;
    help|-h|--help)
      echo "Aster [Run|Start|Stop|Restart|Status|Logs|Dashboard|Update|Check|Diagnose|Shortcuts|Setup|App Update|App Setup|Companion Setup|Boot Setup]"
      echo "Standalone aliases: Start Stop Restart Status Logs Dashboard Update Run Check Diagnose Doctor"
      ;;
    *) echo "Unknown Aster command: $command. Use 'Aster Help'."; return 2 ;;
  esac
}
Update() { bash "$HOME/Aster/scripts/update-aster.sh" "$@"; }
Run() { bash "$HOME/Aster/scripts/run-aster.sh" "$@"; }
Start() { aster_service start; }
Stop() { aster_service stop; }
Restart() { aster_service restart; }
Status() { aster_service status; }
Logs() { aster_service logs; }
Dashboard() { aster_service dashboard; }
Doctor() { bash "$HOME/Aster/scripts/aster-doctor.sh"; }
Diagnose() { bash "$HOME/Aster/scripts/aster-doctor.sh"; }
Check() { (cd "$HOME/Aster" && npm test && npm run check); }
Shortcuts() { bash "$HOME/Aster/scripts/install-termux-shortcuts.sh"; }
AppUpdate() { bash "$HOME/Aster/scripts/update-aster-app.sh"; }
CompanionSetup() { bash "$HOME/Aster/scripts/configure-termux-companion.sh"; }
BootSetup() { bash "$HOME/Aster/scripts/setup-termux-boot.sh"; }
# Lowercase standalone variants for quick typing and shell completion.
aster() { Aster "$@"; }
start() { Start "$@"; }
stop() { Stop "$@"; }
restart() { Restart "$@"; }
status() { Status "$@"; }
logs() { Logs "$@"; }
dashboard() { Dashboard "$@"; }
diagnose() { Diagnose "$@"; }
doctor() { Doctor "$@"; }
check() { Check "$@"; }
shortcuts() { Shortcuts "$@"; }
appupdate() { AppUpdate "$@"; }
# <<< ASTER COMMANDS <<<
EOF
mv "$TMP" "$BASHRC"

echo "Installed standalone commands: Aster, Update, Run, Start, Stop, Restart, Status, Logs, Dashboard, Diagnose, Doctor, Check, Shortcuts, AppUpdate, CompanionSetup and BootSetup."
echo "Termux:Widget shortcuts (no Aster prefix): Open, Update, Run, Start, Stop, Restart, Status, Logs, Dashboard, Diagnose, Check, App Update, Companion Setup, Boot Setup and Shortcuts."
echo "Legacy 'Aster *' widget entries have been removed."
echo "Apply shell commands now with: source ~/.bashrc"
echo "Refresh the Termux:Widget home-screen widget."
