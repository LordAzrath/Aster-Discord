#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$HOME/Aster"
MAP="$ROOT/scripts/aster-command-map.json"
[ -d "$ROOT" ] || { echo "Aster checkout not found at $ROOT" >&2; exit 2; }
ROOT="$(CDPATH= cd -- "$ROOT" && pwd -P)"
[ -f "$MAP" ] || { echo "Aster command registry is missing: $MAP" >&2; exit 2; }
[ -f "$ROOT/scripts/aster-command.js" ] || { echo "Aster command dispatcher is missing." >&2; exit 2; }
command -v node >/dev/null 2>&1 || { echo "Node.js is required." >&2; exit 2; }
SHORTCUTS="$HOME/.shortcuts"
mkdir -p "$SHORTCUTS"

write_widget() {
  local label="$1" phrase="$2" target
  target="$SHORTCUTS/Aster $label"
  cat > "$target" <<'WIDGET'
#!/data/data/com.termux/files/usr/bin/bash
set -u
ROOT="$HOME/Aster"
if [ ! -d "$ROOT" ] || [ ! -f "$ROOT/scripts/aster-command.js" ]; then
  echo "Aster checkout or dispatcher is missing: $ROOT"
  read -r -p "Press Enter to close... " _; exit 2
fi
ROOT="$(CDPATH= cd -- "$ROOT" && pwd -P)" || exit 2
cd "$ROOT" || exit 2
WIDGET
  printf 'node "$ROOT/scripts/aster-command.js" %q\n' "$phrase" >> "$target"
  cat >> "$target" <<'WIDGET'
RESULT=$?
echo
echo "Aster command finished with exit code $RESULT."
echo "Leaving an interactive Termux shell in $ROOT."
exec bash -l
WIDGET
  chmod 700 "$target"
}
# Remove the previous unprefixed Aster widget names; retain unrelated widgets.
for old in Help Backup Update "Update App" Run Start Stop Restart Status Logs Dashboard Diagnose "Health Checkup" Check Maintenance Publicity Shortcuts "App Setup" "Companion Setup" "Boot Setup" "Notifications Test" "Notifications Setup" Model "Memory Status" "Memory Verify" "Memory Optimize"; do
  rm -f "$SHORTCUTS/$old"
done
for item in \
  "Help:Help" "Backup:Backup" "Update:Update" "Update App:Update App" \
  "Run:Run" "Start:Start" "Stop:Stop" "Restart:Restart" "Status:Status" \
  "Logs:Logs" "Dashboard:Dashboard" "Diagnose:Diagnose" \
  "Health Checkup:Health Checkup" "Check:Check" "Maintenance:Maintenance" \
  "Publicity:Publicity" "Shortcuts:Shortcuts" "App Setup:App Setup" \
  "Companion Setup:Companion Setup" "Boot Setup:Boot Setup" \
  "Notifications Test:Notifications Test" "Notifications Setup:Notifications Setup" \
  "Model:Model" "Memory Status:Memory Status" "Memory Verify:Memory Verify" \
  "Memory Optimize:Memory Optimize" "Muse Status:Muse Status" "Muse Setup:Muse Setup" \
  "Muse On:Muse On" "Muse Off:Muse Off" "Muse Pair:Muse Pair" "Muse Pause:Muse Pause" \
  "Muse Resume:Muse Resume" "Muse Test:Muse Test" "Muse Serve:Muse Serve"; do
  # Muse Revoke is deliberately command-only (destructive), like other
  # argument-taking/destructive actions that get no widget.
  write_widget "${item%%:*}" "${item#*:}"
done

BASHRC="$HOME/.bashrc"
TMP="$(mktemp)"
if [ -f "$BASHRC" ]; then
  awk '
    $0 == "# >>> PROJECT-SCOPED COMMANDS >>>" || $0 == "# >>> ASTER PREFIX >>>" { skip=1; next }
    $0 == "# <<< PROJECT-SCOPED COMMANDS <<<" || $0 == "# <<< ASTER PREFIX <<<" { skip=0; next }
    !skip { print }
  ' "$BASHRC" > "$TMP"
fi
cat >> "$TMP" <<'BLOCK'

# >>> ASTER PREFIX >>>
aster_command() {
  local root
  root="$(CDPATH= cd -- "$HOME/Aster" 2>/dev/null && pwd -P)" || { echo "Aster checkout not found at $HOME/Aster" >&2; return 2; }
  [ -f "$root/scripts/aster-command.js" ] || { echo "Aster command dispatcher is missing." >&2; return 2; }
  ( cd "$root" && node "$root/scripts/aster-command.js" "$@" )
}
Aster() {
  local root
  root="$(CDPATH= cd -- "$HOME/Aster" 2>/dev/null && pwd -P)" || { echo "Aster checkout not found at $HOME/Aster" >&2; return 2; }
  [ -f "$root/scripts/aster-command.js" ] || { echo "Aster command dispatcher is missing." >&2; return 2; }
  cd "$root" || return 2
  if [ "$#" -gt 0 ]; then node "$root/scripts/aster-command.js" "$@"; fi
}
aster() { Aster "$@"; }
AsterHelp() { aster_command help "$@"; }
AsterUpdate() { aster_command update "$@"; }
AsterRun() { aster_command run "$@"; }
AsterStart() { aster_command start "$@"; }
AsterStop() { aster_command stop "$@"; }
AsterRestart() { aster_command restart "$@"; }
AsterStatus() { aster_command status "$@"; }
AsterLogs() { aster_command logs "$@"; }
AsterDoctor() { aster_command diagnose "$@"; }
AsterCheck() { aster_command check "$@"; }
AsterShortcuts() { aster_command shortcuts "$@"; }
AsterMuse() { aster_command muse "$@"; }
AsterMuseStatus() { aster_command muse status "$@"; }
AsterMuseSetup() { aster_command muse setup "$@"; }
AsterMuseOn() { aster_command muse on "$@"; }
AsterMuseOff() { aster_command muse off "$@"; }
AsterMusePair() { aster_command muse pair "$@"; }
AsterMusePause() { aster_command muse pause "$@"; }
AsterMuseResume() { aster_command muse resume "$@"; }
AsterMuseTest() { aster_command muse test "$@"; }
AsterMuseServe() { aster_command muse serve "$@"; }
AsterMuseRevoke() { aster_command muse revoke "$@"; }
# <<< ASTER PREFIX <<<
BLOCK
bash -n "$TMP"
mv "$TMP" "$BASHRC"
# Install shared, directory-aware command names. These route to whichever supported
# repository contains the current working directory.
if [ -n "${PREFIX:-}" ] && [ -d "$PREFIX/bin" ] && [ -w "$PREFIX/bin" ]; then BIN="$PREFIX/bin"; else BIN="$HOME/.local/bin"; mkdir -p "$BIN"; fi
install -m 755 "$ROOT/scripts/project-shortcut-dispatch.sh" "$BIN/project-shortcut-dispatch"
for name in Open Help Backup Update Pull UpdateApp Run Start Stop Restart Status Logs Log Dashboard Diagnose Doctor HealthCheckup Check Test Tests Maintenance Publicity Shortcuts AppSetup CompanionSetup BootSetup NotificationsTest NotificationsSetup Model MemoryStatus MemoryVerify MemoryOptimize MemorySearch MemoryReindex MemoryEvents MemoryMessages MemorySnapshot MemoryRecordHistory Muse MuseStatus MuseSetup MuseOn MuseOff MusePair MusePause MuseResume MuseTest MuseServe MuseRevoke Version Once Index Assets Preflight Validate Render Search Asset NewProject Reference Review Export Deps Lint Build Install BuildInstall SigningSetup SetupSigning Signing App Companion Boot Health Notifications Memory APK APKBackup Release Clean Upstream Branch Setup ShortcutsCheck; do
  ln -sf "$BIN/project-shortcut-dispatch" "$BIN/$name"
done

echo "Installed directory-scoped shortcuts in $BIN. Commands route by the current project directory, without a project prefix."
echo "Installed Aster global prefix: Aster, aster, and Aster* helpers."
echo "Aster-prefixed commands change the current shell into $ROOT before dispatch; widgets enter it in their launch process."
echo "Apply shell changes with: source ~/.bashrc"
echo "Refresh the Termux:Widget shortcut list."
