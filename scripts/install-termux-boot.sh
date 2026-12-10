#!/data/data/com.termux/files/usr/bin/bash
set -eu
BOOT_DIR="$HOME/.termux/boot"
mkdir -p "$BOOT_DIR"
cat > "$BOOT_DIR/aster-start" <<'SCRIPT'
#!/data/data/com.termux/files/usr/bin/bash
set -eu
if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
fi
"$HOME/Aster/scripts/aster-service.sh" start
SCRIPT
chmod 700 "$HOME/.termux" "$BOOT_DIR" "$BOOT_DIR/aster-start"
if [ -f "$BOOT_DIR/start-aster" ] && grep -Fq 'bash "$HOME/Aster/scripts/aster-service.sh" start' "$BOOT_DIR/start-aster"; then
  rm -f "$BOOT_DIR/start-aster"
fi
printf '%s\n' "Installed optional Termux:Boot startup script."
printf '%s\n' "Aster will start after Android boots, provided Termux:Boot is installed and Android allows Termux to run in the background."
printf '%s\n' "To undo: rm ~/.termux/boot/aster-start"
