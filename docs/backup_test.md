# Backup and restore test (PR-5)

Tested on 2026-12-07 (Malaysia time) with the Docker image (`docker compose up -d --build`), sample data, demo mode.
Commands are the ones in [runbook.md](runbook.md#6-backup-and-restore).

| Step | Command | Result |
|---|---|---|
| 1. State A | Supplier `dongguan@demo.test` submits 100018 at 2.70 USD | 1 submission, 11 audit rows |
| 2. Backup while the app runs | `docker compose exec app node scripts/backup.mjs` | `/data/backups/pce-2026-12-06T16-08-25-162Z.sqlite` written; `PRAGMA integrity_check` = `ok` |
| 3. State B (after the backup) | Same supplier submits 100018 at 2.80 USD | 2 submissions |
| 4a. Restore while running | `docker compose exec app node scripts/restore.mjs <file>` | **Refused**: "Stop the app first: the app is running" |
| 4b. Restore stopped | `docker compose stop app` then `docker compose run --rm --no-deps app node scripts/restore.mjs <file>` | Old database kept as `pce.sqlite.before-restore-<time>`; backup copied in |
| 5. Start and check | `docker compose start app`, `GET /api/health` | `{"status":"ok","database":"ok"}` |
| 6. Data after restore | count submissions; supplier history page | **1 submission** (2.70 USD). The 2.80 submission from after the backup is gone, as expected |
| 7. Audit | last audit rows | `restore.done` recorded (who/when/which file) |

Time for the whole restore: under 10 seconds (stop, restore, start).

Notes
- The backup is taken with SQLite `VACUUM INTO`, so it is consistent while the app is writing. The `backup.created` audit row is written to the live database right after the copy, so it is not inside the backup itself.
- In Docker the backups go to the data volume (`/data/backups`). Copy them off the machine daily: `docker compose cp app:/data/backups ./backups`. A backup on the same disk does not protect against a disk failure.
- The same scripts work without Docker (`npm run backup`, `npm run restore -- <file>`) and in the Windows install (see runbook).
