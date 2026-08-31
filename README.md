# Justin Time

Personal time-tracking: a Next.js calendar and Jira/Todo boards, a Chrome extension for Google Meet, and a macOS menu bar check-in app.

[![Buy Me A Coffee](https://img.buymeacoffee.com/button-api/?text=Buy%20me%20a%20coffee&emoji=&slug=jamarotta1f&button_colour=000000&font_colour=ffffff&font_family=Cookie&outline_colour=ffffff&coffee_colour=FFDD00)](https://www.buymeacoffee.com/jamarotta1f)

This directory (`justin-time`) is the **only git repository**. `web/` is an app folder, not a nested repo.

## Layout

| Path | What it is |
| --- | --- |
| `web/` | Next.js app (App Router, Prisma, NextAuth). Talks to Docker Postgres on `127.0.0.1:5433`. Includes a host CLI (`npm run cli`) for meetings, calendar, Jira, todos, Tempo, and check-in. |
| `macos/` | LaunchAgents (`com.justin-time.web`, `com.justin-time.menubar`) and the Objective-C menu bar app. |
| `extension/` | Chrome extension that logs Meet join/leave via `/api/track`. |
| `docker-compose.yml` | Postgres only (`time_postgres_data`). Do not add a web service while the LaunchAgent owns port 3000. |

## Setup

PostgreSQL runs in Docker (`time_postgres_data` on host port **5433**, because Homebrew `postgresql@14` already uses 5432). The Next.js app runs on the host as a login LaunchAgent.

```bash
cp .env.example .env                 # Postgres password for Compose
cp web/.env.example web/.env         # fill in secrets
cp extension/config.example.js extension/config.js  # same EXTENSION_API_KEY
./macos/install-launch-agent.sh
```

Then open http://localhost:3000. A clock icon in the menu bar lists In Progress Jira tickets (newest first); the ticket key is in the dropdown, not beside the icon. Click a ticket to check in; click **Check Out** to log the elapsed time to the calendar the same way the Chrome extension does (no Meet/video). Closing the lid or otherwise sleeping the Mac checks out automatically at sleep time. While checked in, a top-right prompt asks every 30 minutes if you are still working on that ticket (**Yes** stays checked in, **No** checks out). The menu bar app is installed to `~/Applications/Justin Time.app`. Logs: `~/Library/Logs/justin-time/`.

The web agent runs `next dev` (same as the old web container). Restart it with `launchctl kickstart -k gui/$(id -u)/com.justin-time.web`. Restart the menu bar with `launchctl kickstart -k gui/$(id -u)/com.justin-time.menubar`.

Never run `docker compose down -v` or `docker volume rm` on `time_postgres_data`.

## CLI

From `web/`, pull the same data the UI uses (everything except Cursor usage) with filters:

```bash
cd web
npm run cli -- help
npm run cli -- meetings --from 2026-08-01 --to 2026-08-31 --jira ERAUOM-75
npm run cli -- jira --status inProgress --project ERAUOM
npm run cli -- todos --status TODO -q review
npm run cli -- calendar --from 2026-08-25 --to 2026-08-31
npm run cli -- tempo --from 2026-08-25 --to 2026-08-31
npm run cli -- check-in
npm run cli -- all --from 2026-08-25 --to 2026-08-31 --format json
```

Commands: `meetings`, `calendar`, `jira`, `todos`, `tempo`, `check-in`, `all`. Common filters: `--from`/`--to`, `--jira`/`--issue`, `--project`, `--status`, `--source`, `--query`/`-q`, `--logged-only`, `--limit`, `--format json|table`, `--user-email`. Reads `web/.env` and Postgres directly (no browser session); Tempo uses the connected user’s OAuth tokens from the DB.

## Secrets and git

The root `.gitignore` keeps local secrets and generated files out of git:

- Repo-root `.env` (Compose `POSTGRES_*`) and `web/.env` (app secrets); only `*.example` files are tracked
- `extension/config.js` (copy from `extension/config.example.js`; must match `EXTENSION_API_KEY`)
- `.cursor/mcp.json` (contains a database URI)
- Generated LaunchAgent plists (`macos/*.plist`; install renders from `*.plist.template`)
- `node_modules/`, `.next/`, `macos/bin/` (compiled menu bar app)
- keys, certs, and `credentials.json`

Do not commit API tokens, NextAuth secrets, private iCal URLs, or database passwords. History was reset to a clean orphan commit before public publish; still rotate any key that ever lived in an old local commit.

## AI developer guidelines

This repository is optimized for AI-assisted development. We use specific documentation and rule files to provide context, memory, and behavioral constraints to AI agents (like Cursor, Claude, etc.).

**If you are an AI Agent, you MUST read the following files before proceeding:**

1. **[AGENTS.md](./AGENTS.md)**: Your primary memory file. Contains active tasks, strict do's/don'ts, and historical learnings.
2. **[ARCHITECTURE.md](./ARCHITECTURE.md)**: High-level system design and component boundaries.
3. **[DATABASE.md](./DATABASE.md)**: Data schemas and access patterns.

### Cursor Rules

This project uses modern `.mdc` file-scoped instructions located in `.cursor/rules/` to enforce standards:

- `01-read-docs.mdc`: Enforces reading core documentation.
- `02-clean-code.mdc`: Enforces strict clean code standards (no deep nesting, no nested ternaries, etc.).
- `03-update-docs.mdc`: Enforces updating documentation and `AGENTS.md` memory when critical problems are solved.
