#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
BOOT="$HOME/.termux/boot"
mkdir -p "$BOOT"
cat > "$BOOT/start-aster" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
sleep 8
bash "$HOME/Aster/scripts/aster-service.sh" start
EOF
chmod 700 "$BOOT/start-aster"
echo "Aster boot startup is installed."
echo "Requires the Termux:Boot Android app from the same source as Termux."
echo "Open Termux:Boot once, then restart your phone to test."
echo "Disable it with: rm -f ~/.termux/boot/start-aster"
