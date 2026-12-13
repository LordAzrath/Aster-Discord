#!/usr/bin/env bash
set -Eeuo pipefail

NAME="${0##*/}"
HERE="$(pwd -P)"
ROOT=""
KIND=""
while :; do
  if [ -f "$HERE/scripts/epd" ] && [ -f "$HERE/VERSION" ]; then ROOT="$HERE"; KIND=epd; break; fi
  if [ -f "$HERE/scripts/aster-command.js" ] && [ -f "$HERE/scripts/aster-command-map.json" ]; then ROOT="$HERE"; KIND=aster; break; fi
  if [ -f "$HERE/scripts/pixel-art-studio" ] && [ -f "$HERE/pixel_art_v3.py" ]; then ROOT="$HERE"; KIND=pixel; break; fi
  [ "$HERE" != "/" ] || break
  HERE="$(dirname "$HERE")"
done

if [ -z "$ROOT" ]; then
  echo "No supported project found above the current directory." >&2
  echo "Run this shortcut from inside ~/Eternal-Pixel-Dungeon, ~/Aster, or ~/pixel-art-engine." >&2
  exit 2
fi

case "$KIND:$NAME" in
  epd:UpdateApp) set -- update-app "$@" ;;
  epd:SigningSetup|epd:SetupSigning|epd:EternalSigningSetup) set -- signing-setup "$@" ;;
  epd:Signing) [ "${1:-}" = "Setup" ] && shift; set -- signing-setup "$@" ;;
  epd:BuildInstall) set -- build-install "$@" ;;
  epd:APKBackup) set -- backup "$@" ;;
  epd:Doctor|epd:Diagnose) set -- diagnose "$@" ;;
  epd:Log|epd:Logs) set -- logs "$@" ;;
  epd:Deps) set -- deps "$@" ;;
  epd:Branch) set -- branch "$@" ;;
  epd:Upstream) set -- upstream "$@" ;;
  aster:UpdateApp) set -- "Update App" "$@" ;;
  aster:Run) set -- run "$@" ;;
  aster:AppSetup|aster:SigningSetup|aster:SetupSigning) set -- "App Setup" "$@" ;;
  aster:CompanionSetup) set -- "Companion Setup" "$@" ;;
  aster:BootSetup) set -- "Boot Setup" "$@" ;;
  aster:HealthCheckup) set -- "Health Checkup" "$@" ;;
  aster:NotificationsTest) set -- "Notifications Test" "$@" ;;
  aster:NotificationsSetup) set -- "Notifications Setup" "$@" ;;
  aster:MemoryStatus) set -- "Memory Status" "$@" ;;
  aster:MemoryVerify) set -- "Memory Verify" "$@" ;;
  aster:MemoryOptimize) set -- "Memory Optimize" "$@" ;;
  aster:MemorySearch) set -- "Memory Search" "$@" ;;
  aster:MemoryReindex) set -- "Memory Reindex" "$@" ;;
  aster:MemoryEvents) set -- "Memory Events" "$@" ;;
  aster:MemoryMessages) set -- "Memory Messages" "$@" ;;
  aster:MemorySnapshot) set -- "Memory Snapshot" "$@" ;;
  aster:MemoryRecordHistory) set -- "Memory Record History" "$@" ;;
  aster:Doctor) set -- Diagnose "$@" ;;
  aster:Log) set -- Logs "$@" ;;
  pixel:Start) set -- run "$@" ;;
  pixel:Diagnose) set -- doctor "$@" ;;
  pixel:Tests) set -- tests "$@" ;;
  pixel:ShortcutsCheck) set -- shortcut-check "$@" ;;
  pixel:NewProject) set -- new-project "$@" ;;
  pixel:Reference) set -- reference "$@" ;;
  pixel:Review) set -- review "$@" ;;
  pixel:Preflight) set -- preflight "$@" ;;
  pixel:Validate) set -- validate "$@" ;;
  pixel:Render) set -- render "$@" ;;
  pixel:Search) set -- search "$@" ;;
  pixel:Asset) set -- asset "$@" ;;
  pixel:Version) set -- version "$@" ;;
  *)
    if [ "$KIND" = "aster" ]; then set -- "$NAME" "$@";
    else normalized="$(printf '%s' "$NAME" | tr '[:upper:]' '[:lower:]')"; set -- "$normalized" "$@"; fi
    ;;
esac

cd "$ROOT"
case "$KIND" in
  epd) exec bash "$ROOT/scripts/epd" "$@" ;;
  aster) exec node "$ROOT/scripts/aster-command.js" "$@" ;;
  pixel) exec sh "$ROOT/scripts/pixel-art-studio" "$@" ;;
esac
