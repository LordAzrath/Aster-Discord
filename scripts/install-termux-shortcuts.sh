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

# Termux:Widget entries are intentionally standalone: no Aster prefix.
write_shortcut "Open" 'exec bash -i'
write_shortcut "Backup" 'bash scripts/backup-aster.sh; exec bash -i'
write_shortcut "Update" 'bash scripts/update-aster.sh; exec bash -i'
write_shortcut "Run" 'bash scripts/run-aster.sh; exec bash -i'
write_shortcut "Start" 'bash scripts/aster-service.sh start; exec bash -i'
write_shortcut "Stop" 'bash scripts/aster-service.sh stop; exec bash -i'
write_shortcut "Restart" 'bash scripts/aster-service.sh restart; exec bash -i'
write_shortcut "Status" 'bash scripts/aster-service.sh status; exec bash -i'
write_shortcut "Logs" 'bash scripts/aster-service.sh logs; exec bash -i'
write_shortcut "Dashboard" 'bash scripts/aster-service.sh dashboard'
write_shortcut "Diagnose" 'bash scripts/aster-doctor.sh; exec bash -i'
write_shortcut "Health Checkup" 'bash scripts/aster-health.sh; exec bash -i'
write_shortcut "Check" 'npm test && npm run check; exec bash -i'
write_shortcut "Maintenance" 'bash scripts/aster-maintenance.sh; exec bash -i'
write_shortcut "Reliability" 'bash scripts/aster-maintenance.sh; exec bash -i'
write_shortcut "Stability" 'bash scripts/aster-maintenance.sh; exec bash -i'
write_shortcut "Security" 'bash scripts/aster-maintenance.sh; exec bash -i'
write_shortcut "Feature Freeze" 'bash scripts/aster-maintenance.sh; exec bash -i'
write_shortcut "Update App" 'bash scripts/update-aster-app.sh; exec bash -i'
write_shortcut "App Setup" 'bash scripts/setup-android-signing.sh; exec bash -i'
write_shortcut "Companion Setup" 'bash scripts/configure-termux-companion.sh; exec bash -i'
write_shortcut "Boot Setup" 'bash scripts/setup-termux-boot.sh; exec bash -i'
write_shortcut "Notifications Test" 'bash scripts/test-native-notifications.sh; exec bash -i'
write_shortcut "Notifications Setup" 'echo "Open Aster Companion → Connect alerts."; exec bash -i'
write_shortcut "Shortcuts" 'bash scripts/install-termux-shortcuts.sh; exec bash -i'

# Remove old prefixed widget entries, plus any obsolete duplicate app-updater label.
rm -f "$SHORTCUTS/App Update"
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
ASTER_ROOT="$HOME/Aster"
aster_service() { bash "$ASTER_ROOT/scripts/aster-service.sh" "$1"; }
aster_update_code() { bash "$ASTER_ROOT/scripts/update-aster.sh" "$@"; }
aster_update_app() { bash "$ASTER_ROOT/scripts/update-aster-app.sh" "$@"; }
aster_health() { bash "$ASTER_ROOT/scripts/aster-health.sh" "$@"; }
aster_maintenance() { bash "$ASTER_ROOT/scripts/aster-maintenance.sh" "$@"; }
aster_backup() { bash "$ASTER_ROOT/scripts/backup-aster.sh" "$@"; }
aster_dispatch() {
  local command="${1,,}"; shift || true
  local sub="${1:-}"; local sub_lower="${sub,,}"
  if [[ "$command" == back && "$sub_lower" == up ]]; then aster_backup; return; fi
  if [[ "$command" == update && "$sub_lower" == app ]]; then aster_update_app; return; fi
  if [[ "$command" == app && "$sub_lower" == update ]]; then aster_update_app; return; fi
  if [[ "$command" == app && "$sub_lower" == setup ]]; then bash "$ASTER_ROOT/scripts/setup-android-signing.sh"; return; fi
  if [[ "$command" == companion && "$sub_lower" == setup ]]; then bash "$ASTER_ROOT/scripts/configure-termux-companion.sh"; return; fi
  if [[ "$command" == boot && "$sub_lower" == setup ]]; then bash "$ASTER_ROOT/scripts/setup-termux-boot.sh"; return; fi
  if [[ "$command" == notifications && "$sub_lower" == test ]]; then bash "$ASTER_ROOT/scripts/test-native-notifications.sh"; return; fi
  if [[ "$command" == notifications && "$sub_lower" == setup ]]; then echo "Open Aster Companion → Connect alerts."; return; fi
  if [[ "$command" == health && ( "$sub_lower" == checkup || -z "$sub_lower" ) ]]; then aster_health; return; fi
  if [[ "$command" == feature && "$sub_lower" == freeze ]]; then aster_maintenance; return; fi
  case "$command" in
    open) cd "$ASTER_ROOT" ;;
    memory) node "$ASTER_ROOT/scripts/aster-memory.js" "$@" ;;
    backup|save|snapshot|archive|bkup) aster_backup ;;
    update|pull|sync) aster_update_code "$@" ;;
    run|launch) bash "$ASTER_ROOT/scripts/run-aster.sh" "$@" ;;
    start|on) aster_service start ;;
    stop|off) aster_service stop ;;
    restart|reboot) aster_service restart ;;
    status|state) aster_service status ;;
    logs|log) aster_service logs ;;
    dashboard|dash|web) aster_service dashboard ;;
    doctor|diagnose|diag) bash "$ASTER_ROOT/scripts/aster-doctor.sh" ;;
    health|health-checkup) aster_health ;;
    check|test|tests) (cd "$ASTER_ROOT" && npm test && npm run check) ;;
    maintenance|maintain|reliability|stability|security|freeze) aster_maintenance ;;
    shortcuts|widget) bash "$ASTER_ROOT/scripts/install-termux-shortcuts.sh" ;;
    app-update|apk-update|update-app) aster_update_app ;;
    app-setup|signing-setup) bash "$ASTER_ROOT/scripts/setup-android-signing.sh" ;;
    setup|termux-setup) bash "$ASTER_ROOT/scripts/configure-termux-companion.sh" ;;
    *) echo "Unknown Aster command: $command. Use 'Aster Help'."; return 2 ;;
  esac
}
Aster() {
  if [ "$#" -eq 0 ]; then cd "$ASTER_ROOT"; return; fi
  cd "$ASTER_ROOT" || return 1
  if [[ "${1,,}" == help || "${1,,}" == --help || "${1,,}" == -h ]]; then
    echo "Aster commands: Open, Update, Update App, App Update, Run, Start, Stop, Restart, Status, Logs, Dashboard, Memory Status, Memory Reindex, Memory Search, Diagnose, Health Checkup, Check, Maintenance, Reliability, Stability, Security, Feature Freeze, Backup, Back Up, Save, Snapshot, Archive, Bkup, Shortcuts, App Setup, Companion Setup, Boot Setup, Notifications Test"
    echo "Backup synonyms: Aster Backup | Aster Back Up | Aster Save | Aster Snapshot | Aster Archive | Aster Bkup"
    echo "App updater synonyms: Aster Update App | Aster App Update | Update App | App Update"
    return
  fi
  aster_dispatch "$@"
}

# Standalone command functions. Multiword forms work as e.g. "Update App".
Open() { cd "$ASTER_ROOT"; }
Backup() { aster_backup "$@"; }
BackUp() { aster_backup "$@"; }
SaveAster() { aster_backup "$@"; }
Snapshot() { aster_backup "$@"; }
ArchiveAster() { aster_backup "$@"; }
Bkup() { aster_backup "$@"; }
Update() { if [[ "${1:-}" == [Aa]pp ]]; then aster_update_app; else aster_update_code "$@"; fi; }
UpdateApp() { aster_update_app; }
App() { case "${1,,}" in update|upgrade) aster_update_app ;; setup|signing) bash "$ASTER_ROOT/scripts/setup-android-signing.sh" ;; *) echo "Usage: App Update | App Setup"; return 2 ;; esac; }
Run() { bash "$ASTER_ROOT/scripts/run-aster.sh" "$@"; }
Start() { aster_service start; }
Stop() { aster_service stop; }
Restart() { aster_service restart; }
Status() { aster_service status; }
Logs() { aster_service logs; }
Dashboard() { aster_service dashboard; }
Memory() { node "$ASTER_ROOT/scripts/aster-memory.js" "$@"; }
Diagnose() { bash "$ASTER_ROOT/scripts/aster-doctor.sh"; }
Doctor() { Diagnose "$@"; }
Health() { aster_health "$@"; }
HealthCheckup() { aster_health "$@"; }
Check() { (cd "$ASTER_ROOT" && npm test && npm run check); }
Maintenance() { aster_maintenance "$@"; }
Reliability() { aster_maintenance "$@"; }
Stability() { aster_maintenance "$@"; }
Security() { aster_maintenance "$@"; }
Feature() { if [[ "${1,,}" == freeze ]]; then aster_maintenance; else echo "Usage: Feature Freeze"; return 2; fi; }
Freeze() { aster_maintenance "$@"; }
Shortcuts() { bash "$ASTER_ROOT/scripts/install-termux-shortcuts.sh"; }
Companion() { case "${1,,}" in setup) bash "$ASTER_ROOT/scripts/configure-termux-companion.sh" ;; *) echo "Usage: Companion Setup"; return 2 ;; esac; }
CompanionSetup() { Companion setup; }
Boot() { case "${1,,}" in setup) bash "$ASTER_ROOT/scripts/setup-termux-boot.sh" ;; *) echo "Usage: Boot Setup"; return 2 ;; esac; }
BootSetup() { Boot setup; }
Notifications() { case "${1,,}" in test) bash "$ASTER_ROOT/scripts/test-native-notifications.sh" ;; setup) echo "Open Aster Companion → Connect alerts." ;; *) echo "Usage: Notifications Test | Notifications Setup"; return 2 ;; esac; }
AppUpdate() { aster_update_app; }

# Lowercase standalone equivalents for terminals where typing capitals is awkward.
aster() { Aster "$@"; }
backup() { Backup "$@"; }
bkup() { Bkup "$@"; }
saveaster() { SaveAster "$@"; }
snapshot() { Snapshot "$@"; }
open() { Open "$@"; }
update() { Update "$@"; }
updateapp() { UpdateApp "$@"; }
app() { App "$@"; }
run() { Run "$@"; }
start() { Start "$@"; }
stop() { Stop "$@"; }
restart() { Restart "$@"; }
status() { Status "$@"; }
logs() { Logs "$@"; }
dashboard() { Dashboard "$@"; }
memory() { Memory "$@"; }
diagnose() { Diagnose "$@"; }
doctor() { Doctor "$@"; }
health() { Health "$@"; }
check() { Check "$@"; }
maintenance() { Maintenance "$@"; }
reliability() { Reliability "$@"; }
stability() { Stability "$@"; }
security() { Security "$@"; }
feature() { Feature "$@"; }
shortcuts() { Shortcuts "$@"; }
notifications() { Notifications "$@"; }
companion() { Companion "$@"; }
boot() { Boot "$@"; }
# <<< ASTER COMMANDS <<<
EOF
mv "$TMP" "$BASHRC"

echo "Installed Aster-prefixed and standalone command families."
echo "App updater synonyms: Aster Update App, Aster App Update, Update App, App Update, UpdateApp and AppUpdate."
echo "Health and maintenance: Aster Health Checkup / Health Checkup; Aster Maintenance / Maintenance; Reliability, Stability, Security and Feature Freeze."
echo "Termux:Widget shortcuts are all standalone (no Aster prefix)."
echo "Apply commands now: source ~/.bashrc"
echo "Refresh the Termux:Widget home-screen widget."
