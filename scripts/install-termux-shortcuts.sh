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
write_shortcut "Run" 'bash "$HOME/Aster/scripts/run-aster.sh"; exec bash -i'
write_shortcut "Aster Run" 'cd "$HOME/Aster"; bash "$HOME/Aster/scripts/run-aster.sh"; exec bash -i'
write_shortcut "Aster Start" 'bash "$HOME/Aster/scripts/aster-service.sh" start'
write_shortcut "Aster Stop" 'bash "$HOME/Aster/scripts/aster-service.sh" stop'
write_shortcut "Aster Restart" 'bash "$HOME/Aster/scripts/aster-service.sh" restart'
write_shortcut "Aster Status" 'bash "$HOME/Aster/scripts/aster-service.sh" status'
write_shortcut "Aster Logs" 'bash "$HOME/Aster/scripts/aster-service.sh" logs'
write_shortcut "Aster Dashboard" 'bash "$HOME/Aster/scripts/aster-service.sh" dashboard'
BASHRC="$HOME/.bashrc"
MARKER="# >>> ASTER COMMANDS >>>"
if ! grep -Fq "$MARKER" "$BASHRC" 2>/dev/null; then
  cat >> "$BASHRC" <<'EOF'

# >>> ASTER COMMANDS >>>
alias Aster='cd "$HOME/Aster"'
alias Run='bash "$HOME/Aster/scripts/run-aster.sh"'
# <<< ASTER COMMANDS <<<
EOF
fi
echo "Installed Termux:Widget shortcuts: Aster, Run, Aster Run, plus the six service controls."
echo "Installed shell commands: Aster (cd ~/Aster) and Run (update/check/test/start)."
echo "Restart Termux or run: source ~/.bashrc"
echo "Refresh the Termux:Widget home-screen widget."
