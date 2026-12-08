#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
CONFIG="$HOME/.termux/termux.properties"
mkdir -p "$HOME/.termux"
touch "$CONFIG"
chmod 700 "$HOME/.termux"
if grep -qE '^[[:space:]]*allow-external-apps[[:space:]]*=' "$CONFIG"; then
  sed -i -E 's/^[[:space:]]*allow-external-apps[[:space:]]*=.*/allow-external-apps=true/' "$CONFIG"
else
  printf '\nallow-external-apps=true\n' >> "$CONFIG"
fi
chmod 600 "$CONFIG"
termux-reload-settings
echo "Aster Companion command access is enabled in Termux."
echo "Next: Android Settings > Apps > Aster Companion App > Permissions > Additional permissions."
echo "Grant: Run commands in Termux environment."
echo "Only grant this permission to apps you trust; it allows them to execute commands inside Termux."
