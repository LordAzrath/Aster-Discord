#!/usr/bin/env bash
set -Eeuo pipefail
SOURCE_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)"
TEST_HOME="$(mktemp -d)"
trap 'rm -rf "$TEST_HOME"' EXIT
mkdir -p "$TEST_HOME/Aster/scripts" "$TEST_HOME/.shortcuts" "$TEST_HOME/prefix/bin"
cat > "$TEST_HOME/Aster/scripts/aster-command-map.json" <<'EOF'
{"commands":[]}
EOF
cat > "$TEST_HOME/Aster/scripts/aster-command.js" <<'EOF'
#!/usr/bin/env node
console.log("PWD=" + process.cwd());
console.log("ARGS=" + JSON.stringify(process.argv.slice(2)));
EOF
cp "$SOURCE_ROOT/scripts/project-shortcut-dispatch.sh" "$TEST_HOME/Aster/scripts/project-shortcut-dispatch.sh"
chmod +x "$TEST_HOME/Aster/scripts/aster-command.js"
cat > "$TEST_HOME/.bashrc" <<'EOF'
# preserve-me
# >>> PIXEL ART PREFIX >>>
pixel_test_sentinel() { :; }
# <<< PIXEL ART PREFIX <<<
# >>> ETERNAL PREFIX >>>
eternal_test_sentinel() { :; }
# <<< ETERNAL PREFIX <<<
EOF
HOME="$TEST_HOME" PREFIX="$TEST_HOME/prefix" bash "$SOURCE_ROOT/scripts/install-termux-shortcuts.sh" >/dev/null
HOME="$TEST_HOME" PREFIX="$TEST_HOME/prefix" bash "$SOURCE_ROOT/scripts/install-termux-shortcuts.sh" >/dev/null
grep -Fq '# preserve-me' "$TEST_HOME/.bashrc"
grep -Fq 'pixel_test_sentinel' "$TEST_HOME/.bashrc"
grep -Fq 'eternal_test_sentinel' "$TEST_HOME/.bashrc"
[ "$(grep -Fc '# >>> ASTER PREFIX >>>' "$TEST_HOME/.bashrc")" -eq 1 ]
bash -n "$TEST_HOME/.bashrc"
for widget in "$TEST_HOME"/.shortcuts/Aster\ *; do [ -x "$widget" ]; grep -Fq 'exec bash -l' "$widget"; bash -n "$widget"; done
for label in Help Update "Update App" Run Start Stop Restart Status Logs Dashboard Diagnose "Health Checkup" Check Maintenance Publicity Shortcuts "App Setup" "Companion Setup" "Boot Setup" "Notifications Test" "Notifications Setup" Model "Memory Status" "Memory Verify" "Memory Optimize"; do
  [ -f "$TEST_HOME/.shortcuts/Aster $label" ]
  output="$(cd "$TEST_HOME" && printf '\n' | HOME="$TEST_HOME" bash "$TEST_HOME/.shortcuts/Aster $label")"
  grep -Fq "PWD=$TEST_HOME/Aster" <<< "$output"
done
out="$(cd "$TEST_HOME" && HOME="$TEST_HOME" bash --noprofile --norc -c 'source "$HOME/.bashrc"; Aster update app; echo CALLER="$PWD"')"
grep -Fq "PWD=$TEST_HOME/Aster" <<< "$out"
grep -Fq 'ARGS=["update","app"]' <<< "$out"
grep -Fq "CALLER=$TEST_HOME/Aster" <<< "$out"
out="$(cd "$TEST_HOME" && HOME="$TEST_HOME" bash --noprofile --norc -c 'source "$HOME/.bashrc"; Aster; echo CALLER="$PWD"')"
grep -Fq "CALLER=$TEST_HOME/Aster" <<< "$out"
wrapper_out="$(cd "$TEST_HOME/Aster" && HOME="$TEST_HOME" "$TEST_HOME/prefix/bin/UpdateApp")"
grep -Fq "PWD=$TEST_HOME/Aster" <<< "$wrapper_out"
grep -Fq 'ARGS=["Update App"]' <<< "$wrapper_out"
wrapper_out="$(cd "$TEST_HOME/Aster" && HOME="$TEST_HOME" "$TEST_HOME/prefix/bin/Run")"
grep -Fq 'ARGS=["run"]' <<< "$wrapper_out"
wrapper_out="$(cd "$TEST_HOME/Aster" && HOME="$TEST_HOME" "$TEST_HOME/prefix/bin/App" Setup)"
grep -Fq 'ARGS=["App","Setup"]' <<< "$wrapper_out"
echo "Aster Termux shortcut integration tests passed."
