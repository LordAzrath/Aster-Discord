# Aster — Discord Agent

Aster is an independent Discord bot project. The first milestone is a secure, minimal Discord Gateway shell; AI generation, persistent memory, and advanced agent behaviour are deliberately separate later milestones.

## Current status

- Discord application: configured
- Test server: `AsterGPT` (`1579592397053235283`)
- Runtime: local Termux session (must remain running)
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

While Aster is running in an interactive terminal, type `help` for local controls:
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
