# Aster 1.0.0 — Stability, Reliability and Security

## Release policy

**Feature freeze is active for 1.0.0.** Only bug fixes, reliability improvements, security fixes, compatibility work, diagnostics, tests and documentation are in scope. New feature development resumes only after the 1.0.0 release and explicit planning for a later version.

AI remains in mock mode. No model calls, paid API, external AI provider, Make credit usage or remote MCP/API service is enabled.

## Termux command consistency

The installer `scripts/install-termux-shortcuts.sh` now installs paired Aster-prefixed and standalone commands.

App updater spellings are all supported:
- `Aster Update App`
- `Aster App Update`
- `Update App`
- `App Update`
- `UpdateApp` / `AppUpdate`

The same standalone/Aster-prefixed pattern covers Open, Update, Run, Start, Stop, Restart, Status, Logs, Dashboard, Diagnose, Doctor, Health Checkup, Check, Maintenance, Reliability, Stability, Security, Feature Freeze, Shortcuts, App Setup, Companion Setup, Boot Setup and Notifications Test.

Termux:Widget entries deliberately have no Aster prefix. It now includes both app-update word orders plus Health Checkup, Maintenance, Reliability, Stability, Security and Feature Freeze.

After installing this release, refresh the aliases with:

```bash
cd ~/Aster
bash scripts/install-termux-shortcuts.sh
source ~/.bashrc
```

Then refresh the Termux:Widget widget.

## Health and notification diagnosis

Added `scripts/aster-health.sh`, which checks:
- project/runtime/dependency presence;
- all running Aster processes, not just the PID-file entry;
- whether the service PID file matches the actual process;
- local notification token format and file permissions without displaying the token;
- the authenticated Companion health endpoint at `127.0.0.1:8789/health`;
- locally saved notification preference JSON and enabled/disabled category counts;
- local dashboard reachability;
- recent notification bridge error markers.

It distinguishes a missing token, malformed token, Companion token rejection, Android permission/channel rejection and an unreachable Companion bridge. `Health Checkup` and `Aster Health Checkup` run this check directly. The native Companion now has a Health Checkup control as well as Diagnose.

The Connect alerts setup script no longer reports success merely because a token file was written. It verifies that the Companion bridge accepts the token and that Android reports notifications enabled. If the bridge is unavailable, it keeps the locally stored token but reports that the connection is incomplete and explains the next step.

The notification listener now retries binding the loopback server if port 8789 is temporarily unavailable, instead of silently giving up after one bind failure. The health endpoint creates/checks the actual Aster notification channel and reports when Android has blocked notifications or the channel.

The dashboard now:
- confirms the exact number of enabled/disabled preferences after saving;
- reports whether preferences were loaded from the local file or are using defaults;
- shows precise reasons when Android alerts are disconnected;
- includes the currently active notification preference count in health results.

Repeated missing-token or bridge warnings are rate-limited so one disconnected bridge does not flood the log.

## Service manager reliability

The Termux service manager now serializes start/stop/restart/status operations with a local lock. It scans verified process command lines, detects duplicate Aster Node processes, refuses to create another instance when duplicates already exist, and stops all verified Aster processes on a Stop/Restart operation. PID-file state is reconciled from actual processes. It never kills arbitrary Node processes.

## Maintenance and security

Added `scripts/aster-maintenance.sh`, a read-only maintenance command that runs syntax checks, the full automated test suite, the local health check and a production dependency audit. It does not modify dependencies or project data.

GitHub Actions now runs `npm audit --omit=dev --audit-level=high` as part of pull-request checks. The release continues to use loopback-only authenticated dashboard and notification services, local-only settings, bounded event history and no new external service.

## Companion version

- Version name: `1.0.0`
- Version code: `22`
- Android minimum SDK: `26`
- Target SDK: `35`

## Device acceptance gate

After merging and updating the phone:

```bash
cd ~/Aster
bash scripts/update-aster.sh
bash scripts/aster-service.sh restart
bash scripts/install-termux-shortcuts.sh
source ~/.bashrc
bash scripts/aster-health.sh
```

Then open Aster Companion:
1. Enable Notification access for Aster Companion in Android settings.
2. Confirm Post notifications is allowed and the Aster alerts channel is not blocked.
3. Tap **Connect alerts**. The connection dialog must say the bridge is reachable and Android alerts are enabled.
4. Tap **Test alerts** and verify a notification appears in the Android notification shade.
5. Tap **Health Checkup** and confirm the bridge is connected.
6. Trigger an authorised DM, Aster mention, reply to Aster, and a reaction to an Aster-authored message. Confirm the Activity Centre and Android notification both receive the event.
7. Turn one notification category off, save, refresh the dashboard and confirm the preference persists; the event should remain in Activity Centre but not create a notification.
8. Run **Maintenance** and review the test and dependency audit results.

CI success is not a substitute for this physical-device acceptance. If the local health check says the token is missing, tap Connect alerts. If it says the Companion bridge is unreachable, re-enable Android Notification access, reopen Companion and reconnect. If it says HTTP 503, check Android's app notification permission and the Aster alerts channel.

## 1.0.1

After the 1.0.0 feature freeze and device acceptance, 1.0.1 is reserved for post-release maintenance, regressions, device-specific fixes and small reliability corrections. It is not a vehicle for slipping new features into the frozen 1.0.0 release.
