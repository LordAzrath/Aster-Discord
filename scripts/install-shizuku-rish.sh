#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

# Install directly into Termux's global executable directory. This makes
# "rish" available immediately in every shell and working directory without
# sourcing a profile or configuring each project.
TERMUX_BIN="${PREFIX:-/data/data/com.termux/files/usr}/bin"
RISH_WRAPPER="$TERMUX_BIN/rish"
mkdir -p "$TERMUX_BIN"

# Do not silently replace an unrelated rish command installed by the user.
if command -v rish >/dev/null 2>&1; then
  EXISTING_RISH="$(command -v rish)"
  if [[ "$EXISTING_RISH" != "$RISH_WRAPPER" ]]; then
    echo "A different rish command already exists at $EXISTING_RISH; leaving it untouched."
    echo "The Aster Shizuku wrapper was not installed."
    exit 0
  fi
fi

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

echo "Installed the Termux-wide rish command at $RISH_WRAPPER."
echo "It is available immediately from every directory; no profile or project setup is needed."
echo "The launcher supplies RISH_APPLICATION_ID=com.termux automatically."
