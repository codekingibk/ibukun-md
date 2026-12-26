# IBUKUN MD

Advanced multi-device WhatsApp assistant with a full web control room for pairing, automation, broadcasts, configuration, access control and backups.

Built on Node.js and Baileys (`cantarelllaa`), with a React + GSAP + React Bits dashboard served by its own Express server.

---

## Highlights

- **2,078 commands across 27 categories** — the existing bot feature set, rebranded and translated to English.
- **Real WhatsApp pairing from the dashboard** — link your own number with a pairing code or QR code. No terminal required.
- **Full control room** — the dashboard is not a mock: it spawns and supervises the real bot process, talks to it through a token-protected localhost control API, and streams state and logs over Socket.IO.
- **Broadcasts and single messages** — send to all groups, selected groups, or a custom list of up to 100 phone numbers/JIDs, with a configurable delay between messages.
- **Live operations** — live bot logs, recent commands, broadcast delivery reports, audit trail, backups with one-click restore, access lists (owners, premium, PT, resellers) and group rentals.
- **Runtime configuration editor** with server-side validation; changes apply to newly started bot processes.
- **Secure by default** — localhost-only bind, scrypt-hashed owner password, HttpOnly session cookie, CSRF + origin checks, strict CSP, login rate limiting and optional bearer token for external API use.

---

## Requirements

- Node.js **20 or newer** and npm
- A WhatsApp **or WhatsApp Business** account on your phone
- Optional: `ffmpeg` (downloaded/managed by the bundled packages), Git Bash / WSL for `install-panel.sh` on Linux panels

---

## Quick start

```bash
# 1. Install the bot + dashboard dependencies
npm install
#    No build tools? Use: npm install --ignore-scripts
#    On a small Linux panel prefer the low-RAM batched installer:
#    bash install-panel.sh

# 2. Configure your environment (optional to start, required for integrations)
cp .env.example .env
#    then edit .env and fill in your OWNER_NUMBER, API keys, etc.

# 3. Start the control room (real mode)
npm run dashboard
```

Open **http://127.0.0.1:3000**, create your dashboard owner account (username, password and confirmation), then:

1. Go to **Connect**.
2. Choose **Pairing code** and enter your WhatsApp (or WhatsApp Business) number with country code (digits only, e.g. `2348012345678`), then click **Request code**.
3. On your phone open **WhatsApp → Linked devices → Link with phone number** (or **WhatsApp Business → Linked devices → Link with phone number**) and enter the code shown in the dashboard.
4. Or choose **QR code**, click **Generate QR code**, and scan it from **WhatsApp → Linked devices → Link a device** (or **WhatsApp Business → Linked devices → Link a device**).
5. Once linked, the dashboard switches to **Connected** and you can broadcast, send messages, watch logs and manage the bot.

`dashboard/public` ships prebuilt, so the control room works right after installing dependencies.

### Pairing a WhatsApp Business number

WhatsApp Business accounts use the same multi-device linking protocol as WhatsApp Messenger, so no special build is needed:

- **Pairing code:** open the dashboard → **Connect** → **Pairing code**, enter the Business number with country code, then on the phone open **WhatsApp Business → Settings → Linked devices → Link with phone number** and enter the 8-character code.
- **QR code:** open **Connect** → **QR code** → **Generate QR code**, then on the phone open **WhatsApp Business → Linked devices → Link a device** and scan it.
- Keep the phone connected to the internet while linking; WhatsApp allows one bot link per linked-device slot. If the code or QR expires, click **Request new code** or **Generate new QR**.
- Update WhatsApp Business to a recent version so **Linked devices** is available. The saved session in `sessions/` reconnects automatically on restart and works the same for Messenger and Business numbers.
- Commands, broadcasts, groups, auto-replies and the dashboard work identically once the Business number is linked.

### What about `npm start`?

`npm start` runs `node index.js`, the classic terminal bot (with QR/pairing code in the terminal). `npm run dashboard` runs the web control room, which spawns `index.js` itself when you start or pair the bot. Both use the same `database/` and WhatsApp session.

---

## Real mode vs. simulation

The dashboard has two run modes, controlled by the `IBUKUN_MOCK_BOT` environment variable (or the `mock` option when embedding `createDashboardServer`):

| Mode | How | Behaviour |
| --- | --- | --- |
| **Real** (default) | `IBUKUN_MOCK_BOT` unset or not `1` | Spawns the real `node index.js --web-events` bot, requests real pairing codes/QR from WhatsApp and controls the live connection. |
| Simulation | `IBUKUN_MOCK_BOT=1` | Runs entirely in memory with fake groups and pairing codes. Only for demos, UI development and automated tests. No WhatsApp connection is made. |

Leave `IBUKUN_MOCK_BOT` empty for normal use. The sidebar and overview show **Live bot process** in real mode and **Mock simulation** only when simulation is explicitly enabled.

---

## Web control room

Stack:

- **React 18** + **esbuild** (bundled locally, served as `/app.js` and `/app.css`)
- **GSAP** with `@gsap/react` for page and view motion
- **React Bits** components (vendored under `dashboard/web/src/reactbits/`, sources listed in `SOURCES.json`): Aurora, Particles, SplitText, BlurText, GradientText, ShinyText, StarBorder, SpecularButton, SpotlightCard, CountUp, FadeContent, AnimatedContent, Silk
- **Socket.IO** for live bot state, logs and stats
- Variable fonts served locally: Space Grotesk, DM Sans, JetBrains Mono

Views:

| View | What it does |
| --- | --- |
| **Overview** | Bot state, uptime, device, prefix/timezone, catalog counts, backups, env integration status, quick actions, recent commands and audit entries. |
| **Connect** | Pairing code and QR pairing, live state (mode, stage, PID, control API, pairing info), linking steps, stop/restart, mock controls only in simulation mode. |
| **Broadcast** | Broadcast to all groups, selected groups (loaded live from the bot) or a custom list; single-message sender with recent sends. Confirmation modal before sending. |
| **Live logs** | Streaming bot and dashboard logs with level filters, text search, auto-scroll and clear. |
| **Commands** | Searchable, paginated catalog of all commands with category filter and flags (owner, admin, group, premium, botAdmin). |
| **Configuration** | Edit bot name, prefix, owner/bot numbers, branding, links, timezone and behaviour switches. Validated server-side; shows field errors. |
| **Access lists** | Manage owners, premium, PT/partners and Jasher/resellers lists, plus group rentals with durations (`7d`, `30d`, `PERMANENT`, …). |
| **Backups** | Create snapshots of database JSON files and runtime config, restore (an automatic pre-restore snapshot is taken first), delete and inspect contents. |
| **Audit trail** | Every dashboard action with actor, detail, IP and timestamp; filterable and clearable. |
| **Settings** | Environment integration health (`.env` keys grouped by area), account password change and logout. |

### Rebuilding the UI

The built assets in `dashboard/public/` are checked in / ready to run. After editing files in `dashboard/web/src/`:

```bash
npm install --prefix dashboard/web
npm run build:ui       # one-off production bundle
npm run watch:ui       # rebuild on change while developing
```

The build copies `dashboard/web/index.html` + `favicon.svg`, bundles `src/main.jsx` to `dashboard/public/app.js`, writes `app.css` (and `styles.css`), and emits the local font files into `dashboard/public/fonts/`.

---

## Configuration

### Precedence

Configuration values are resolved by `settings.js` in this order (highest first):

1. `database/runtime_config.json` — edited live from the dashboard **Configuration** view
2. Environment variables from `.env` / process environment
3. Built-in defaults

Boolean flags exposed as dashboard switches (`publicMode`, `autoRead`, `autoTyping`, `autoRecord`, `autoReact`, `autoReactStatus`, `autoBlockCalls`, `channelSecurity`) follow the same precedence. Stored runtime settings are preserved when unrelated fields are updated.

See **`.env.example`** for the full list of supported environment variables, grouped by area: bot branding, dashboard, session, automation switches, AI providers, media/downloads, integrations, Pterodactyl panel provisioning, channel security and optional scraper helpers.

Never commit `.env`, the WhatsApp `sessions/` folder, or `database/dashboard/auth.json`.

### Dashboard server options

| Variable | Default | Purpose |
| --- | --- | --- |
| `IBUKUN_DASHBOARD_PORT` (or `PORT`) | `3000` | Dashboard HTTP port |
| `IBUKUN_DASHBOARD_HOST` | `127.0.0.1` | Bind address |
| `IBUKUN_AUTOSTART_BOT` | `0` | Set to `1` to start the bot automatically with the dashboard |
| `IBUKUN_MOCK_BOT` | unset | Set to `1` for simulation mode only |
| `DASHBOARD_API_TOKEN` | unset | Optional bearer token (min 16 chars) for external `/api/*` access |

External API requests can authenticate with `Authorization: Bearer <DASHBOARD_API_TOKEN>` instead of the session cookie. Non-GET API calls made with a cookie require the `X-Requested-With: ibukun-dashboard` header and a same-origin `Origin` header.

---

## Security

- The dashboard binds to `127.0.0.1` by default. Put it behind a reverse proxy with TLS if you expose it remotely, and set `DASHBOARD_API_TOKEN` if scripts need API access.
- Owner passwords are hashed with scrypt and a random salt; sessions use HMAC-signed HttpOnly, SameSite=Lax cookies. Changing the password rotates the signing secret and invalidates other sessions.
- State-changing API requests require the CSRF header and reject cross-origin `Origin` headers.
- Responses carry CSP (`script-src 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and a restrictive `Permissions-Policy`. API responses are `no-store`.
- The dashboard talks to the spawned bot through a localhost-only control server on an ephemeral port with a random per-process token (`IBUKUN_CONTROL_TOKEN`, never written to disk). The bot strips inherited `IBUKUN_MOCK_BOT`, `IBUKUN_NO_AUTOSTART` and pairing env vars before spawning.
- Login/setup and action endpoints are rate-limited.
- The backup service validates backup IDs and refuses path traversal; access/config/backup/restore/send operations are recorded in the audit trail.

---

## Command catalog

`dashboard/data/commands.json` is generated from the live handler in `Ibukun.js` and `lib/listmenu.js`:

```bash
npm run catalog
```

It feeds the dashboard's **Commands** view (search, category meta and flags). Regenerate it after adding or renaming bot commands.

---

## Scripts and tests

| Command | Description |
| --- | --- |
| `npm start` | Run the classic terminal bot (`node index.js`) |
| `npm run dashboard` | Start the web control room and supervise the real bot |
| `npm run build:ui` | Build the React/GSAP dashboard bundle into `dashboard/public` |
| `npm run watch:ui` | Rebuild the UI on file changes |
| `npm run catalog` | Regenerate `dashboard/data/commands.json` from the bot source |
| `npm run check` | Local health check (runtime, required files, modules, config and catalog) |
| `npm test` | Unit and API integration tests (`node --test`) |
| `npm run install:panel` | Low-RAM batched dependency installer (`bash install-panel.sh`) |

Test suites live in `test/`:

- `auth.test.js` — password hashing, sessions, signing
- `config.test.js` — defaults, validation, env status, nested settings
- `access.test.js` — phone normalization, list operations, rentals
- `backups.test.js` — create, restore, prune, traversal safety
- `catalog.test.js` — catalog generation output and querying
- `dashboard-api.test.js` — end-to-end dashboard HTTP API in simulation mode (auth/CSRF/static serving, config, access, backups, catalog, logs, pairing, broadcast, audit)

The API integration test runs in simulation mode with isolated temporary directories and does not touch your real `database/` or WhatsApp session. The browser dashboard itself is tested manually / through the real bot.

---

## Project layout

```
ibukun-md/
├── index.js                  # Bot entry: WhatsApp socket, pairing, web events, control API
├── Ibukun.js                 # Main command handler (2,000+ commands)
├── settings.js               # Runtime configuration resolver (.env + runtime_config.json)
├── simple.js, jadibot.js     # Additional runtime entry points / helpers
├── lib/                      # Bot libraries
├── scrape/                   # Scrapers and integrations
├── database/                 # Bot data (JSON stores, dashboard data, backups)
├── dashboard/
│   ├── server.js             # Express + Socket.IO control room server
│   ├── lib/                  # auth, config, access, backups, catalog, bot-manager, store
│   ├── data/commands.json    # Generated command catalog
│   ├── public/               # Built UI (index.html, app.js, app.css, fonts, favicon)
│   └── web/                  # React/GSAP/React Bits source + build.mjs + vendored components
├── scripts/
│   ├── generate-command-catalog.js
│   └── health-check.js
├── test/                     # node:test unit and API tests
├── install-panel.sh          # Low-RAM batched installer for Linux panels
├── INSTALL-PANEL.txt         # Notes for small servers
└── .env.example
```

---

## Notes

- **Low-RAM panels:** run `bash install-panel.sh` instead of a single large `npm install`. See `INSTALL-PANEL.txt`.
- **Session:** stored under `./<SESSION_NAME>` (default `sessions/`). To unlink WhatsApp, use **Connect → Stop bot** and remove the session folder while the bot is stopped.
- **Group rentals:** stored in `database/sewa.json`; managed from **Access lists** or bot commands.
- **Backups:** stored under `database/backups/` and limited to the 25 most recent snapshots.
- **Ports:** the dashboard uses `IBUKUN_DASHBOARD_PORT` (default `3000`); the bot's control server binds `127.0.0.1` on an ephemeral port assigned at launch.

MIT licensed. Built by Ibukun.
