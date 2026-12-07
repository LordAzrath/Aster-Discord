#!/data/data/com.termux/files/usr/bin/bash
set -eu
mkdir -p "$HOME/.shortcuts"
cat > "$HOME/.shortcuts/Aster Dashboard" <<'SCRIPT'
#!/data/data/com.termux/files/usr/bin/bash
termux-open-url "http://127.0.0.1:8787"
SCRIPT
chmod 700 "$HOME/.shortcuts/Aster Dashboard"
if command -v am >/dev/null 2>&1; then
  am broadcast -n com.termux.widget/.TermuxWidgetProvider -a com.termux.widget.ACTION_REFRESH_WIDGET --ei appWidgetId 0 >/dev/null 2>&1 || true
fi
printf '%s\n' "Installed the Aster Dashboard shortcut in ~/.shortcuts."
printf '%s\n' "Add or refresh a Termux:Widget on your home screen to use it."
printf '%s\n' "Aster must already be running; the dashboard opens at http://127.0.0.1:8787."
