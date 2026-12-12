#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

ROOT="$HOME/Aster"
SHORTCUTS="$HOME/.shortcuts"
MAP="$ROOT/scripts/aster-command-map.json"
RUNNER="$ROOT/scripts/aster-command.js"

[ -d "$ROOT" ] || { echo "Aster folder not found at $ROOT"; exit 1; }
[ -f "$MAP" ] || { echo "Aster command registry is missing: $MAP"; exit 1; }
[ -f "$RUNNER" ] || { echo "Aster command runner is missing: $RUNNER"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "Node.js is required to install Aster commands."; exit 1; }

mkdir -p "$SHORTCUTS"

write_shortcut() {
  local name="$1"
  shift
  {
    printf '%s\n' '#!/data/data/com.termux/files/usr/bin/bash'
    printf 'ROOT=%q\n' "$ROOT"
    printf '%s\n' 'cd "$ROOT" || exit 1'
    printf 'node "$ROOT/scripts/aster-command.js"'
    local arg
    for arg in "$@"; do printf ' %q' "$arg"; done
    printf '\n'
    printf '%s\n' 'RESULT=$?'
    printf '%s\n' 'echo'
    printf '%s\n' 'echo "Aster command finished with exit code $RESULT."'
    printf '%s\n' 'exec bash -i'
  } > "$SHORTCUTS/$name"
  chmod 700 "$SHORTCUTS/$name"
}

# One prefix-free Widget entry per actual action. Aliases stay in the shell.
{
  printf '%s\n' '#!/data/data/com.termux/files/usr/bin/bash'
  printf 'ROOT=%q\n' "$ROOT"
  printf '%s\n' 'cd "$ROOT" || exit 1'
  printf '%s\n' 'exec bash -i'
} > "$SHORTCUTS/Open"
chmod 700 "$SHORTCUTS/Open"

write_shortcut "Backup" Backup
write_shortcut "Update" Update
write_shortcut "Update App" Update App
write_shortcut "Run" Run
write_shortcut "Start" Start
write_shortcut "Stop" Stop
write_shortcut "Restart" Restart
write_shortcut "Status" Status
write_shortcut "Logs" Logs
write_shortcut "Dashboard" Dashboard
write_shortcut "Diagnose" Diagnose
write_shortcut "Health Checkup" Health Checkup
write_shortcut "Check" Check
write_shortcut "Maintenance" Maintenance
write_shortcut "Publicity" Publicity
write_shortcut "Shortcuts" Shortcuts
write_shortcut "App Setup" App Setup
write_shortcut "Companion Setup" Companion Setup
write_shortcut "Boot Setup" Boot Setup
write_shortcut "Notifications Test" Notifications Test
write_shortcut "Notifications Setup" Notifications Setup
write_shortcut "Model" Model
write_shortcut "Model Switch" Model Switch
write_shortcut "Memory Status" Memory Status
write_shortcut "Memory Verify" Memory Verify
write_shortcut "Memory Optimize" Memory Optimize

# Remove old prefixed entries and former synonym shortcuts so the Widget has
# one visible entry per action, not a separate entry for every alias.
rm -f "$SHORTCUTS/App Update" \
  "$SHORTCUTS/Reliability" "$SHORTCUTS/Stability" "$SHORTCUTS/Security" \
  "$SHORTCUTS/Feature Freeze"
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
aster_invoke() {
  node "$ASTER_ROOT/scripts/aster-command.js" "$@"
}
Aster() {
  if [ "$#" -eq 0 ]; then cd "$ASTER_ROOT"; return; fi
  cd "$ASTER_ROOT" || return 1
  aster_invoke "$@"
}
aster() { Aster "$@"; }
EOF

# Generate a standalone shell function for every command's first word.
# Both lowercase and title-case forms are provided, except where a lowercase
# name would shadow an important Bash builtin or standard Termux utility.
while IFS= read -r word; do
  [[ "$word" =~ ^[a-z][a-z0-9_]*$ ]] || continue
  title="$(printf '%s' "$word" | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"
  case "$word" in
    open|enter|project)
      printf '%s() { if [ "$#" -eq 0 ] || [[ "${1,,}" == project || "${1,,}" == aster || "${1,,}" == open || "${1,,}" == enter ]]; then cd "$ASTER_ROOT"; else aster_invoke %q "$@"; fi; }\n' "$word" "$word" >> "$TMP"
      if [ "$title" != "$word" ]; then printf '%s() { if [ "$#" -eq 0 ] || [[ "${1,,}" == project || "${1,,}" == aster || "${1,,}" == open || "${1,,}" == enter ]]; then cd "$ASTER_ROOT"; else aster_invoke %q "$@"; fi; }\n' "$title" "$word" >> "$TMP"; fi
      ;;
    root|home|openproject|enterproject)
      printf '%s() { cd "$ASTER_ROOT"; }\n' "$word" >> "$TMP"
      if [ "$title" != "$word" ]; then printf '%s() { cd "$ASTER_ROOT"; }\n' "$title" >> "$TMP"; fi
      ;;
    help|test|history|find|install|enable|sync|service|log|reboot|shutdown)
      printf '%s() { aster_invoke %q "$@"; }\n' "$title" "$word" >> "$TMP"
      ;;
    *)
      printf '%s() { aster_invoke %q "$@"; }\n' "$word" "$word" >> "$TMP"
      if [ "$title" != "$word" ]; then printf '%s() { aster_invoke %q "$@"; }\n' "$title" "$word" >> "$TMP"; fi
      ;;
  esac
done < <(node - "$MAP" <<'NODE'
const fs = require('node:fs');
const map = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const words = new Set();
for (const entry of map.commands) {
  for (const phrase of [entry.command, ...entry.synonyms, ...entry.orientations]) {
    words.add(phrase.trim().split(/\s+/)[0].toLowerCase());
  }
}
for (const word of [...words].sort()) process.stdout.write(word + '\n');
NODE
)

cat >> "$TMP" <<'EOF'
# Legacy camel-case spellings retained for existing shell habits.
OpenProject() { cd "$ASTER_ROOT"; }
EnterProject() { cd "$ASTER_ROOT"; }
BackUp() { aster_invoke BackUp "$@"; }
SaveAster() { aster_invoke SaveAster "$@"; }
ArchiveAster() { aster_invoke ArchiveAster "$@"; }
UpdateApp() { aster_invoke UpdateApp "$@"; }
AppUpdate() { aster_invoke AppUpdate "$@"; }
HealthCheckup() { aster_invoke HealthCheckup "$@"; }
FeatureFreeze() { aster_invoke Feature Freeze "$@"; }
CompanionSetup() { aster_invoke Companion Setup "$@"; }
BootSetup() { aster_invoke Boot Setup "$@"; }
MemoryStatus() { aster_invoke Memory Status "$@"; }
MemoryReindex() { aster_invoke Memory Reindex "$@"; }
MemorySearch() { aster_invoke Memory Search "$@"; }
MemoryEvents() { aster_invoke Memory Events "$@"; }
MemoryMessages() { aster_invoke Memory Messages "$@"; }
MemorySnapshot() { aster_invoke Memory Snapshot "$@"; }
# <<< ASTER COMMANDS <<<
EOF

mv "$TMP" "$BASHRC"

echo "Installed the unified Aster command registry."
echo "Every command synonym and listed word-order variant also works with: Aster <command>."
echo "Aster alone enters $ROOT; prefixed commands enter it before dispatch."
echo "Termux:Widget has one prefix-free shortcut per action; Update App appears only once."
echo "Apply shell commands now: source ~/.bashrc"
echo "Refresh the Termux:Widget home-screen widget."
