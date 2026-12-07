# Aster — Discord Agent

Aster is an independent Discord bot project. The first milestone is a secure, minimal Discord Gateway shell; AI generation, persistent memory, and advanced agent behaviour are deliberately separate later milestones.

## Current status

- Discord application: configured
- Test server: `AsterGPT` (`1579592397053235283`)
- Runtime: local Termux session (must remain running)
- Dashboard: local graphical control centre at `http://127.0.0.1:8787`
- Optional Android companion: draggable floating dashboard window (see `android-floating/README.md`)
- AI provider: none (no paid API calls)
- Memory backend: not configured
- Initial commands: `/aster ping`, `/aster about`

## Requirements

- Node.js 20.11+ (Node.js 22 LTS recommended)
- A Discord application with a bot user
- A bot token stored locally or in the hosting provider's secret manager

## Local setup

1. Clone this repository.
2. Install dependencies:

   ```sh
   npm install
   ```

3. Copy `.env.example` to `.env`.
4. Set `DISCORD_TOKEN`, `DISCORD_APPLICATION_ID`, and at least one authorised Discord user ID in `ALLOWED_USER_IDS`.
5. Optionally set `DISCORD_GUILD_ID` to register commands immediately in the test server. Without it, commands are registered globally and may take time to appear.
6. Register slash commands:

   ```sh
   npm run deploy:commands
   ```

7. Start Aster:

   ```sh
   npm start
   ```

A successful Gateway connection should make Aster appear Online. Use `/aster ping` to test the connection.

While Aster is running in an interactive terminal, type `dashboard` to open the graphical Aster Control Centre in your phone browser. It shows bot status, latency, servers, allowlisted sendable channels, recent channel activity, mentions/replies directed at Aster, and controls to send messages or reply to a selected message. It refreshes every five seconds. Recent messages and channels can be searched, and process uptime is shown. The dashboard server binds only to `127.0.0.1`; its API uses a random per-run session token, and sends are restricted to `ALLOWED_GUILD_IDS`.

To install the Termux:Widget controls, run `bash scripts/install-termux-shortcuts.sh` (or rerun `bash scripts/install-termux-dashboard-shortcut.sh`, which now installs the full set). Add/refresh a Termux:Widget on your home screen. It provides Aster Start, Stop, Restart, Status, Logs, and Dashboard shortcuts. The dashboard opens in your browser; you can also use the browser menu's **Add to Home screen** option.

For a true floating graphical window, the optional Android companion in `android-floating/` embeds the local dashboard in a draggable always-on-top overlay. Its APK is built by the separate GitHub Actions workflow; see `android-floating/README.md` for installation and permissions. Termux:Float itself remains useful for a floating terminal window.

An optional local process manager is available: `bash scripts/aster-service.sh start|stop|restart|status|logs|dashboard`. It stores its PID under `~/.local/state/aster/` and logs under `~/Aster/logs/aster.log`. Use either this manager or `npm start` for a given run; do not start both at once.

For optional startup after Android boots, first install and open the separate Termux:Boot app once, then run `bash scripts/install-termux-boot.sh`. This creates `~/.termux/boot/aster-start`. Remove that file to disable automatic startup. The service manager uses a Termux wake lock while Aster is running, which can increase battery use; set Termux's Android battery setting to Unrestricted if Android is killing it. Android may still impose manufacturer-specific background limits.

Run `npm test` to execute the local dashboard security and messaging tests. GitHub Actions also runs syntax checks and tests on pushes and pull requests.

While Aster is running in an interactive terminal, type `help` for local controls:
- `dashboard` — open the graphical dashboard in your browser
- `status` — show connection status
- `servers` — list joined servers and whether each is allowlisted
- `channels` — list channels in your only allowlisted server (or `channels <server_id>` if there are several)
- `send <channel_id> <message>` — send a message to an allowlisted server channel
- `reply <channel_id> <message_id> <text>` — reply directly to a specific message
- `quit` — shut Aster down cleanly

When someone mentions Aster or replies to one of Aster's messages in an allowlisted server, the Termux console prints an alert with the message and IDs. If you install the separate Termux:API Android add-on and run `pkg install termux-api`, Aster can also post an Android notification. Without that add-on, the console alert and terminal bell still work.

Terminal sending is restricted to guilds in `ALLOWED_GUILD_IDS`.

## Configuration

See `.env.example` for all supported variables. The bot fails closed when the authorised-user list is empty: commands are denied until an allowlist is configured.

Never commit `.env` or paste the bot token into chat, issues, or documentation. For hosting, add the token directly as a secret environment variable.

## Project boundaries

This initial version is **not an AI chatbot**. It has no model provider, does not send prompts to an external AI service, and does not incur model API charges. The provider interface and memory layer will be added in later milestones after the user approves the cost and privacy implications.

## Security

Aster was initially invited with Administrator permission for setup convenience. Reduce this to least-privilege permissions before broader use. See [SECURITY.md](SECURITY.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security](SECURITY.md)
- [Project status and decisions](https://app.notion.com/p/42f20e2b7c2981059953ef9d32723623)
