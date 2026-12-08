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

write_shortcut "Aster" 'exec bash -i'
write_shortcut "Update" 'bash "$HOME/Aster/scripts/update-aster.sh"; exec bash -i'
write_shortcut "Aster Update" 'bash "$HOME/Aster/scripts/update-aster.sh"; exec bash -i'
write_shortcut "Aster App Update" 'bash "$HOME/Aster/scripts/update-aster-app.sh"; exec bash -i'
write_shortcut "Aster Companion Setup" 'bash "$HOME/Aster/scripts/configure-termux-companion.sh"; exec bash -i'
write_shortcut "Aster Boot Setup" 'bash "$HOME/Aster/scripts/setup-termux-boot.sh"; exec bash -i'
write_shortcut "Run" 'bash "$HOME/Aster/scripts/run-aster.sh"; exec bash -i'
write_shortcut "Aster Run" 'bash "$HOME/Aster/scripts/run-aster.sh"; exec bash -i'
write_shortcut "Aster Start" 'bash "$HOME/Aster/scripts/aster-service.sh" start'
write_shortcut "Aster Stop" 'bash "$HOME/Aster/scripts/aster-service.sh" stop'
write_shortcut "Aster Restart" 'bash "$HOME/Aster/scripts/aster-service.sh" restart'
write_shortcut "Aster Status" 'bash "$HOME/Aster/scripts/aster-service.sh" status'
write_shortcut "Aster Logs" 'bash "$HOME/Aster/scripts/aster-service.sh" logs'
write_shortcut "Aster Dashboard" 'bash "$HOME/Aster/scripts/aster-service.sh" dashboard'
write_shortcut "Aster Doctor" 'bash "$HOME/Aster/scripts/aster-doctor.sh"; exec bash -i'
write_shortcut "Diagnose" 'bash "$HOME/Aster/scripts/aster-doctor.sh"; exec bash -i'
write_shortcut "Aster Diagnose" 'bash "$HOME/Aster/scripts/aster-doctor.sh"; exec bash -i'
write_shortcut "Aster Check" 'npm test && npm run check; exec bash -i'
write_shortcut "Aster Shortcuts" 'bash "$HOME/Aster/scripts/install-termux-shortcuts.sh"; exec bash -i'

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
Aster() {
  if [ "$#" -eq 0 ]; then
    cd "$HOME/Aster"
    return
  fi
  case "$1" in
    Update) bash "$HOME/Aster/scripts/update-aster.sh" ;;
    Run) bash "$HOME/Aster/scripts/run-aster.sh" ;;
    App) if [ "${2:-}" = "Update" ]; then bash "$HOME/Aster/scripts/update-aster-app.sh"; elif [ "${2:-}" = "Setup" ]; then bash "$HOME/Aster/scripts/setup-android-signing.sh"; else echo "Usage: Aster App [Setup|Update]"; return 2; fi ;;
    Companion) if [ "${2:-}" = "Setup" ]; then bash "$HOME/Aster/scripts/configure-termux-companion.sh"; else echo "Usage: Aster Companion Setup"; return 2; fi ;;
    Boot) if [ "${2:-}" = "Setup" ]; then bash "$HOME/Aster/scripts/setup-termux-boot.sh"; else echo "Usage: Aster Boot Setup"; return 2; fi ;;
    Start) bash "$HOME/Aster/scripts/aster-service.sh" start ;;
    Stop) bash "$HOME/Aster/scripts/aster-service.sh" stop ;;
    Restart) bash "$HOME/Aster/scripts/aster-service.sh" restart ;;
    Status) bash "$HOME/Aster/scripts/aster-service.sh" status ;;
    Logs) bash "$HOME/Aster/scripts/aster-service.sh" logs ;;
    Dashboard) bash "$HOME/Aster/scripts/aster-service.sh" dashboard ;;
    Doctor|Diagnose) bash "$HOME/Aster/scripts/aster-doctor.sh" ;;
    Check) npm test && npm run check ;;
    Shortcuts) bash "$HOME/Aster/scripts/install-termux-shortcuts.sh" ;;
    Setup) bash "$HOME/Aster/scripts/configure-termux-companion.sh" ;;
    *) echo "Usage: Aster [Update|Run|App Setup|App Update|Companion Setup|Boot Setup|Start|Stop|Restart|Status|Logs|Dashboard|Doctor|Diagnose|Check|Shortcuts|Setup]"; return 2 ;;
  esac
}
Update() { bash "$HOME/Aster/scripts/update-aster.sh"; }
Run() { bash "$HOME/Aster/scripts/run-aster.sh"; }
Doctor() { bash "$HOME/Aster/scripts/aster-doctor.sh"; }
Diagnose() { bash "$HOME/Aster/scripts/aster-doctor.sh"; }
# <<< ASTER COMMANDS <<<
EOF
mv "$TMP" "$BASHRC"

echo "Installed Termux commands: Aster, Update, Aster Update, Run, Aster Run, Aster App Setup, Aster App Update, Aster Companion Setup, Aster Boot Setup, Aster Doctor, Diagnose, Aster Diagnose, Aster Check, Aster Shortcuts, and service controls."
echo "Installed Termux:Widget shortcuts for Update, Run, Aster App Update, and all service controls plus Aster Doctor, Diagnose, Aster Diagnose, Aster Check and Aster Shortcuts."
echo "Apply shell commands now with: source ~/.bashrc"
echo "Refresh the Termux:Widget home-screen widget."
