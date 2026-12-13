#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

ROOT="$HOME/Aster"
EPD_ROOT="$HOME/Eternal-Pixel-Dungeon"
SHORTCUTS="$HOME/.shortcuts"
MAP="$ROOT/scripts/aster-command-map.json"

[ -d "$ROOT" ] || { echo "Aster folder not found at $ROOT"; exit 1; }
[ -f "$MAP" ] || { echo "Aster command registry is missing: $MAP"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "Node.js is required."; exit 1; }
mkdir -p "$SHORTCUTS"

write_shortcut() {
  local name="$1"; shift
  {
    printf '%s\n' '#!/data/data/com.termux/files/usr/bin/bash'
    printf 'ROOT=%q\n' "$ROOT"
    printf 'HERE="$(pwd -P)"\n'
    printf 'if [ "$HERE" != "$ROOT" ]; then echo "Aster shortcuts only run from $ROOT"; exit 2; fi\n'
    printf 'node "$ROOT/scripts/aster-command.js"'
    local arg
    for arg in "$@"; do printf ' %q' "$arg"; done
    printf '\n'
    printf '%s\n' 'RESULT=$?' 'echo' 'echo "Aster command finished with exit code $RESULT."' 'read -r -p "Press Enter to close... " _'
  } > "$SHORTCUTS/$name"
  chmod 700 "$SHORTCUTS/$name"
}

# Termux:Widget entries are guarded too; they never cd into the project.
for item in "Backup:Backup" "Update:Update" "Update App:Update App" "Run:Run" \
  "Start:Start" "Stop:Stop" "Restart:Restart" "Status:Status" "Logs:Logs" \
  "Dashboard:Dashboard" "Diagnose:Diagnose" "Health Checkup:Health Checkup" \
  "Check:Check" "Maintenance:Maintenance" "Publicity:Publicity" \
  "Shortcuts:Shortcuts" "App Setup:App Setup" "Companion Setup:Companion Setup" \
  "Boot Setup:Boot Setup" "Notifications Test:Notifications Test" \
  "Notifications Setup:Notifications Setup" "Model:Model" \
  "Memory Status:Memory Status" "Memory Verify:Memory Verify" \
  "Memory Optimize:Memory Optimize"; do
  name="${item%%:*}"
  action="${item#*:}"
  # Keep multiword widget names intact.
  write_shortcut "$name" "$action"
done

# Remove old project-prefixed widget entries.
find "$SHORTCUTS" -maxdepth 1 -type f -name 'Aster *' -delete

# Both projects share short command names. The current directory selects
# the project; commands outside either project are rejected.
BASHRC="$HOME/.bashrc"
TMP="$(mktemp)"
if [ -f "$BASHRC" ]; then
  awk '
    $0 == "# >>> PROJECT-SCOPED COMMANDS >>>" { skip=1; next }
    $0 == "# <<< PROJECT-SCOPED COMMANDS <<<" { skip=0; next }
    !skip { print }
  ' "$BASHRC" > "$TMP"
fi
cat >> "$TMP" <<'EOF'

# >>> PROJECT-SCOPED COMMANDS >>>
project_command() {
  local here
  here="$(pwd -P)"
  if [ "$here" = "$HOME/Aster" ]; then
    node "$HOME/Aster/scripts/aster-command.js" "$@"
  elif [ "$here" = "$HOME/Eternal-Pixel-Dungeon" ]; then
    sh "$HOME/Eternal-Pixel-Dungeon/scripts/epd" "$@"
  elif [ "$here" = "$HOME/pixel-art-engine" ]; then
    sh "$HOME/pixel-art-engine/scripts/pixel-art-studio" "$@"
  else
    echo "Project command refused: enter ~/Aster, ~/Eternal-Pixel-Dungeon, or ~/pixel-art-engine first." >&2
    return 2
  fi
}
Aster() {
  if [ "$#" -eq 0 ]; then cd "$HOME/Aster"; return; fi
  if [ "$(pwd -P)" != "$HOME/Aster" ]; then
    echo "Aster commands only run from $HOME/Aster" >&2
    return 2
  fi
  node "$HOME/Aster/scripts/aster-command.js" "$@"
}
aster() { Aster "$@"; }
EOF

# Create prefix-free title-case shell commands from both command sets.
WORDS="$(node - "$MAP" <<'NODE'
const fs = require('node:fs');
const map = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const words = new Set(['help','backup','update','run','start','stop','restart','status','logs','dashboard','diagnose','health','check','maintenance','publicity','shortcuts','app','companion','boot','notifications','model','memory','pull','deps','tests','verify','lint','build','android','release','clean','log','version','doctor','upstream','setup','branch','index','catalog','search','assets','asset']);
for (const entry of map.commands) {
  for (const phrase of [entry.command, ...entry.synonyms, ...entry.orientations]) {
    words.add(phrase.trim().split(/\s+/)[0].toLowerCase());
  }
}
for (const word of [...words].sort()) {
  if (/^[a-z][a-z0-9_]*$/.test(word)) console.log(word);
}
NODE
)"
while IFS= read -r word; do
  [ -n "$word" ] || continue
  title="$(printf '%s' "$word" | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"
  printf '%s() { project_command %q "$@"; }\n' "$title" "$word" >> "$TMP"
done <<EOF
$WORDS
EOF
cat >> "$TMP" <<'EOF'
# <<< PROJECT-SCOPED COMMANDS <<<
EOF
mv "$TMP" "$BASHRC"

echo "Installed Aster's directory-scoped Termux shortcuts."
echo "Commands run only while your current directory is ~/Aster, ~/Eternal-Pixel-Dungeon, or ~/pixel-art-engine."
echo "Aster alone still opens ~/Aster; Aster <command> requires you to already be inside it."
echo "Apply shell commands now: source ~/.bashrc"
echo "Refresh the Termux:Widget list."
