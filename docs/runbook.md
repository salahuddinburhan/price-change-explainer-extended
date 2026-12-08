# Runbook: Price Change Explainer (extended)

For the person who runs the system. It covers both ways of running it:

- **Docker** (server, PR-1): `docker compose up -d --build`, one container, SQLite on the named volume `pce-data`.
- **Windows installer** (one PC): the Start menu shortcut runs a launcher that starts the app on `127.0.0.1`.

Developers running from source: see [DEVELOPING.md](../DEVELOPING.md).

## 1. Install

### Docker

Needs Docker Desktop or Docker Engine with Compose v2.

```bash
git clone <repository-url> price-change-explainer-extended
cd price-change-explainer-extended
cp .env.example .env          # then edit .env (section 2)
docker compose up -d --build
curl http://localhost:3000/api/health
```

The health check answers `{"status":"ok","database":"ok",...}`. Then open <http://localhost:3000> and sign in as the first administrator.

To use the real legacy files instead of the sample, point the two read-only mounts at them before `up`:

```bash
PCE_EXPORT_DIR=/path/to/exports PCE_COMPANY_DIR=/path/to/company_files docker compose up -d --build
```

The container runs as a non-root user with a read-only root file system. Only `/data` (the volume) is writable.
It listens on `127.0.0.1` only. To serve other PCs, put the HTTPS reverse proxy in front: [`deploy/Caddyfile`](../deploy/Caddyfile)
is an example. Then set `NUXT_SESSION_COOKIE_SECURE=true` (section 2).

### Windows installer

1. Run `PriceChangeExplainer-Setup-<version>.exe` from the Releases page. If Windows says "Windows protected your PC", click
   **More info**, then **Run anyway**.
2. The installer is per user. It needs no administrator rights and installs to `%LOCALAPPDATA%\Programs\PriceChangeExplainerExt`.
3. On the first start the setup page opens. Fill in the AI key, the data folders (or **Use sample data**) and the first administrator.

| What | Where |
|---|---|
| Program, bundled Node.js, read-only sample data | `%LOCALAPPDATA%\Programs\PriceChangeExplainerExt\` |
| Settings (`settings.json`, readable only by your Windows account) | `%APPDATA%\PriceChangeExplainerExt\` |
| Database `pce.sqlite`, `logs\`, `backups\`, `export\` (SAP price files) | `%APPDATA%\PriceChangeExplainerExt\` |

Updating means running the newer installer over the old one. It keeps the data and the settings.

## 2. Configuration (every setting)

One loader reads every setting ([server/utils/settings.ts](../server/utils/settings.ts)). It looks in the **environment
variables** first (Docker, developers), then in **`settings.json`** (installed app). The names are the same in both places and in
[.env.example](../.env.example). If a required setting is missing, start-up stops with a plain message that names the setting,
never its value.

| Setting | Default | Meaning |
|---|---|---|
| `NUXT_APP_SECRET` | *(required)* | Seals the sign-in cookie. At least 32 random characters (`openssl rand -hex 32`). The installer generates one |
| `NUXT_LLM_API_KEY` | *(required for AI)* | AI service key. Server only, never sent to a browser. Without it, answers use the no-AI fallback |
| `NUXT_LLM_MODEL` | `gpt-6-luna` | or `gpt-5.6-luna` |
| `NUXT_LLM_BASE_URL` | OpenAI default | Another OpenAI-compatible address |
| `NUXT_LLM_PROVIDER` | `openai` | `fake` = built-in stand-in model (tests); `none` = always the fallback |
| `NUXT_LLM_TIMEOUT_MS` | `25000` | Time limit per AI attempt |
| `NUXT_LLM_RETRIES` | `2` | Extra attempts on a timeout or server error. The whole answer still stays within 30 s |
| `NUXT_LLM_PRICE_IN_USD` / `NUXT_LLM_PRICE_OUT_USD` | `0.10` / `0.50` | USD per 1M tokens, used for the cost log and the cap. Keep them equal to the provider's price page |
| `NUXT_AI_DAILY_COST_CAP_MYR` | `20` | Total AI cost per Malaysia day. When it is reached, answers fall back to no AI |
| `NUXT_AI_USER_HOURLY_LIMIT` | `10` | AI answers per user per hour |
| `NUXT_DB_PATH` | `<data dir>/pce.sqlite` | SQLite file (Docker: `/data/pce.sqlite`) |
| `NUXT_EXPORT_DIR` | *(required)* | Folder with `SAP_EXPORT_*.csv` and `SE16_*.txt`. Read only |
| `NUXT_COMPANY_DIR` | *(required)* | Folder with `price_lists/` and `Old Product Bom/`. Read only |
| `NUXT_SAP_EXPORT_DIR` | `<data dir>/export` | Where `SAP_PRICE_UPDATE_<date>.csv` files are written |
| `NUXT_APP_DATA_DIR` | `%APPDATA%\PriceChangeExplainerExt` | Folder of `settings.json` (Linux/macOS: `~/.config/PriceChangeExplainerExt`) |
| `NUXT_ADMIN_EMAIL`, `NUXT_ADMIN_NAME`, `NUXT_ADMIN_PASSWORD` | empty | Creates the first administrator once at start-up if none exists. **Remove the password after the first start** |
| `NUXT_LARGE_CHANGE_PCT` | `30` | A submission that moves the price by more than this % is flagged |
| `NUXT_API_RATE_LIMIT_PER_MIN` | `600` | API requests per IP per minute |
| `NUXT_LOGIN_RATE_LIMIT_PER_15MIN` | `20` | Sign-in attempts per IP per 15 minutes. Separately, 5 wrong passwords lock the account for 15 minutes |
| `NUXT_SESSION_COOKIE_SECURE` | `false` | `true` when served over HTTPS (behind the reverse proxy) |
| `NUXT_SESSION_MAX_AGE` | `28800` | Session length in seconds (8 h) |
| `NUXT_LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `NUXT_DEMO_MODE` | `false` | `true` creates the demo accounts with the published demo password. **Never in production** |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | App listener (Docker maps it to `127.0.0.1:${PCE_PORT}`). The launcher uses `127.0.0.1` |
| `PCE_PORT` | `3000` | Host port for compose. For the launcher, the first port it tries; it moves to the next free one |
| `PCE_EXPORT_DIR`, `PCE_COMPANY_DIR` | sample folders | Host folders compose mounts read-only |
| `PCE_ENV_FILE` | `.env` | Settings file compose reads |
| `PCE_BACKUP_DIR` | `./backups` (Docker `/data/backups`, installer `%APPDATA%\...\backups`) | Where backups go |

After changing a setting, restart the app (section 3). For the installed app, change the key, model or folders with
**Start menu → Price Change Explainer - Setup**. Other settings can be added by hand to `settings.json`, with the same names.

## 3. Start and stop

| | Docker | Windows |
|---|---|---|
| Start | `docker compose up -d` | Start menu or desktop icon **Price Change Explainer**. A black window shows the address, and the browser opens |
| Stop | `docker compose stop` (SIGTERM, 20 s grace) | Close the black window, or press Ctrl+C in it |
| Restart | `docker compose restart app` | Close it and start it again |
| Status | `docker compose ps` (healthy/unhealthy), `curl localhost:3000/api/health` | The black window. `http://127.0.0.1:<port>/api/health` |

On SIGTERM or SIGINT the app stops taking new connections, finishes open requests, closes the database cleanly and exits.
The container restarts by itself after a crash (`restart: unless-stopped`) and has a health check.
On start the app applies pending migrations, then runs the import if the database is empty.

## 4. Users

- **First administrator:** created by the setup page (installer), or from `NUXT_ADMIN_*` at the first start (Docker), or with
  `npm run create-admin -- --email you@company.com --name "Your Name"` (Docker: `docker compose exec app ...` is not available,
  because the image has no dev tools; use the `NUXT_ADMIN_*` settings).
- **Other accounts:** sign in as administrator, open **Users**, then **Add user**. Choose the role (supplier, item manager,
  procurement, administrator). A supplier account is linked to one SAP vendor and only ever sees that vendor's data.
  The page shows a one-time temporary password, which the user must change at the first sign-in. Give it to the user
  by phone or in person, not by email.
- **Disable** an account in **Users**. It can no longer sign in, and its open session ends at the next request. Accounts are
  never deleted, so the history stays complete (see Retention below).
- **Locked account:** 5 wrong passwords lock it for 15 minutes. The administrator can **Reset password**, which also unlocks it.
- There is no default or shared password. The demo accounts exist only when `NUXT_DEMO_MODE=true` (sample data).

## 5. Import from SAP

The import reads the SAP export files and the company Excel files read-only. It is safe to run again: it replaces the
imported copies and keeps the app's own data (submissions, decisions, users). It runs:

- by itself at the first start (empty database);
- from **Admin → Import → Run import**, after a new SAP export has been dropped into the export folder;
- from the command line: `npm run import` (source only).

The import page shows each run, with the rows read and the **flags**. An item or supplier that SAP does not know is flagged, not
dropped. A run also marks approved submissions as **in SAP** when the new `SAP_EXPORT_PRICE_CONDITIONS.csv` contains the same
price. That is how the system stays in step with SAP (ARCHITECTURE.md).

**SAP update file:** the item manager opens **Export for SAP**, creates `SAP_PRICE_UPDATE_<date>.csv` with the approved prices
not yet confirmed in SAP, downloads it and keys the prices into SAP (for example with transaction MEK1). The system never writes to SAP or its database.

## 6. Backup and restore

A backup is a consistent copy taken while the app runs (SQLite `VACUUM INTO`), written to `pce-<UTC time>.sqlite`. Each backup and
each restore is recorded in the audit log. Test record: [docs/backup_test.md](backup_test.md).

| | Docker | Windows | Source |
|---|---|---|---|
| Back up | `docker compose exec app node scripts/backup.mjs` | Start menu **Price Change Explainer - Back up the database now** | `npm run backup` |
| Where | volume `pce-data`, `/data/backups/` | `%APPDATA%\PriceChangeExplainerExt\backups\` | `./backups/` |

Copy the backups off the machine, for example with `docker compose cp app:/data/backups ./offsite/` and a daily scheduled task.
Keep at least 7 daily and 4 weekly copies.

**Restore** (the app must be stopped; the restore refuses otherwise):

```bash
# Docker
docker compose stop app
docker compose run --rm --no-deps app node scripts/restore.mjs /data/backups/pce-<time>.sqlite --yes
docker compose start app
```

```powershell
# Windows: close the black window first, then in PowerShell
cd "$env:LOCALAPPDATA\Programs\PriceChangeExplainerExt"
.\node\node.exe app\scripts\restore.mjs "$env:APPDATA\PriceChangeExplainerExt\backups\pce-<time>.sqlite"
```

The restore checks the backup (`integrity_check`). It keeps the current database as `pce.sqlite.before-restore-<time>`,
puts the backup in place and records `restore.done`. Start the app afterwards and check `/api/health`.

## 7. Rotating secrets

- **Session secret (`NUXT_APP_SECRET`):** set a new random value (Docker: in `.env`; Windows: in `settings.json`) and restart.
  Every user is signed out and signs in again. Nothing else changes. Rotate it when someone who knew it leaves, or if it leaked.
- **AI key (`NUXT_LLM_API_KEY`):**
  1. Create a new key at the provider.
  2. Put it in place: Docker, edit `.env` and run `docker compose up -d`. Windows, run **Price Change Explainer - Setup**, paste the
     key, press **Test key**, then Save.
  3. Revoke the old key at the provider.

  If the key is revoked or out of credit, explanations use the fallback (section 9), and the installed app reopens Setup at the next start.
- **First administrator password:** it is used only once. Remove `NUXT_ADMIN_PASSWORD` from `.env` after the first start.
  The app logs a reminder.
- **User passwords:** the administrator uses **Reset password**. Users change their own under **Account**.

## 8. Logs

The logs are JSON lines (pino) on the console. Each line has `time`, `level`, `msg` and `reqId`. The same `reqId` is returned to the
browser in the `X-Request-Id` header and is shown on error messages, so a user's report can be matched to the log line.
Keys, passwords, cookies and the text of reasons are never logged.

| | Command or place |
|---|---|
| Docker | `docker compose logs -f app` (add `--since 1h`). Errors only: `docker compose logs app \| grep '"level":50'` |
| Windows | the black window, and `%APPDATA%\PriceChangeExplainerExt\logs\app-<date>.log` |
| Audit (who did what) | **Admin → Audit log** (read only, filter by action, e.g. `login` or `submission`) |
| AI calls (tokens, cost, time, outcome) | **Admin → Outbox**, section *AI use and cost* (table `ai_calls`) |
| Simulated emails | **Admin → Outbox**, and each user's **Account** page |

Levels: 30 info, 40 warn, 50 error, 60 fatal.

## 9. When something is down

### The AI service is down, slow, or the key is rejected

Nothing needs to be done straight away. Procurement still gets an answer. The page says **"Answer without AI"** with the cause and shows the
re-costed product, the items that changed and the suppliers' reasons as written. Each AI attempt is limited by
`NUXT_LLM_TIMEOUT_MS`, and the whole answer is limited to 30 s.

1. **Admin → Outbox → AI use and cost** lists each call with its outcome and fallback reason.
2. "The AI service rejected the key" / "not allowed to use the model": the key is wrong, revoked or out of credit. Replace it (section 7).
3. "No answer within … s", connection or rate-limit errors: check the provider's status page. Calls go back to the AI by themselves when it recovers.
4. A failed validation (the answer quoted something that is not in the data) is rejected on purpose and the fallback is shown.
   If it happens often, look at the logged prompt version and model.

### The daily cost cap is reached

Answers use the fallback until midnight Malaysia time, and the page says so. To allow more for the day, raise
`NUXT_AI_DAILY_COST_CAP_MYR` and restart. Before doing that, check **AI use and cost**: a sudden rise usually means one user or a script
is asking repeatedly (the per-user limit is `NUXT_AI_USER_HOURLY_LIMIT`).

### The database is down

Signs: `/api/health` returns 503 `{"database":"unavailable"}`, Docker shows the container as *unhealthy*, and pages show "The service is not available".

1. Read the log for the error (`docker compose logs app --since 10m`).
2. **Disk full** (`SQLITE_FULL`): free space (`docker system df`, delete old backups after copying them away) and restart.
3. **File locked** (`SQLITE_BUSY` for a long time): make sure only one app instance uses the file. On Windows, check that the black
   window is not open twice. The launcher refuses to start a second copy. Restart.
4. **Corrupt file** (`SQLITE_CORRUPT`, `malformed`): stop the app and restore the latest backup (section 6). Then run the import
   (section 5) so the SAP copies are current. Submissions made after the backup are lost. Ask suppliers to submit them again, and
   use the audit log to see which ones.
5. **Permissions** (Docker, `SQLITE_CANTOPEN`): the volume must be writable by uid 1000. Run
   `docker compose run --rm --user root app chown -R 1000:1000 /data`.

### The app does not start

The first line of the log says why, in plain words, for example "NUXT_APP_SECRET is not set" or "the export folder does not exist".
Fix the setting and start it again. On Windows, **Setup** opens again by itself if the settings are missing or the key was rejected.

## 10. Retention (PDPA)

| Data | Kept | How |
|---|---|---|
| Supplier contact details | Name and work email only | Nothing else is asked for or stored |
| Accounts disabled for more than 2 years | Personal data removed | `npm run retention` (lists), then `npm run retention -- --yes`. Docker: `docker compose exec app node scripts/retention.mjs --yes`. Run it monthly |
| Simulated emails (outbox) | 2 years | Same script |
| Submissions, decisions, prices | As long as the product is sold (business record) | Not deleted. After retention they show "Removed user" |
| Audit log | 7 years | The app cannot change or delete it (database triggers). Once a year, archive a backup and remove older rows from the **archived copy** only |
| Backups | 1 year off-site | Delete older copies |

A supplier sees all their own submissions under **History** and their account under **Account**. A request to correct a name or
email goes to the administrator, who disables the old account and creates a corrected one (both steps are in the audit log).
