#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

# Install a Termux-wide rish command. This is intentionally independent of
# the current project so it works from every directory and every Aster project.
LOCAL_BIN="$HOME/.local/bin"
RISH_WRAPPER="$LOCAL_BIN/rish"
BASHRC="$HOME/.bashrc"
mkdir -p "$LOCAL_BIN"

cat > "$RISH_WRAPPER" <<'RISH'
#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

RISH_BIN="${RISH_BIN:-$HOME/.local/share/shizuku/rish}"
if [[ ! -f "$RISH_BIN" ]]; then
  echo "Shizuku rish script not found: $RISH_BIN" >&2
  echo "Copy rish (and its matching rish_shizuku.dex) into ~/.local/share/shizuku/ first." >&2
  exit 127
fi
if [[ ! -x "$RISH_BIN" ]]; then
  echo "Shizuku rish script is not executable: $RISH_BIN" >&2
  echo "Run: chmod 700 \"$RISH_BIN\"" >&2
  exit 126
fi

# Termux is the calling Android application. Shizuku's rish script requires
# this package ID; supplying it here avoids a per-command export.
export RISH_APPLICATION_ID="${RISH_APPLICATION_ID:-com.termux}"

if [[ "$#" -eq 0 ]]; then
  exec "$RISH_BIN"
fi

# Preserve the native rish -c form when explicitly requested.
if [[ "$1" == "-c" ]]; then
  exec "$RISH_BIN" "$@"
fi

# Friendly form: rish logcat -d -t 1500
# Quote each argument for the shell executed by rish, preserving spaces.
printf -v RISH_COMMAND '%q ' "$@"
RISH_COMMAND="${RISH_COMMAND% }"
exec "$RISH_BIN" -c "$RISH_COMMAND"
RISH
chmod 700 "$RISH_WRAPPER"

# Keep the launcher available in every Termux shell, not just ~/Aster.
TMP="$(mktemp)"
if [[ -f "$BASHRC" ]]; then
  awk '
    $0 == "# >>> ASTER SHIZUKU RISH >>>" { skip=1; next }
    $0 == "# <<< ASTER SHIZUKU RISH <<<" { skip=0; next }
    !skip { print }
  ' "$BASHRC" > "$TMP"
fi
cat >> "$TMP" <<'EOF'

# >>> ASTER SHIZUKU RISH >>>
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) export PATH="$HOME/.local/bin:$PATH" ;;
esac
# <<< ASTER SHIZUKU RISH <<<
EOF
mv "$TMP" "$BASHRC"

echo "Installed the Termux-wide rish command at $RISH_WRAPPER."
echo "Run 'source ~/.bashrc' once in this shell, then use: rish logcat -c"
echo "The launcher supplies RISH_APPLICATION_ID=com.termux automatically."
