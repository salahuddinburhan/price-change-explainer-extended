# Developing

For developers who want to run the code from source, test it, change it or build the Windows installer.
Users install the `.exe` from the Releases page instead ([README](README.md)). Operators running a server: [docs/runbook.md](docs/runbook.md).

## What you need

| Tool | Version | For |
|---|---|---|
| Node.js | **22 LTS** (stated in `package.json` `engines` and `.nvmrc`) | everything |
| Git | any recent | the code |
| Docker Desktop | 4.x with Compose v2 | the production deployment (optional for development) |
| Inno Setup | 6 | building the installer on Windows (optional; CI does it) |
| k6 | or Docker image `grafana/k6` | the capacity test (optional) |

`better-sqlite3` is a native module. `npm ci` downloads a prebuilt copy for your system; if none exists, it needs the C++ build
tools (Windows: "Desktop development with C++" from Visual Studio Build Tools).

## Get the code and run it (Windows PowerShell)

```powershell
git clone https://github.com/salahuddinburhan/price-change-explainer-extended.git
cd price-change-explainer-extended
Copy-Item .env.example .env
notepad .env
```

In `.env`, set at least:

- `NUXT_APP_SECRET`, a long random text. In PowerShell: `-join ((48..57)+(97..102) | Get-Random -Count 64 | % {[char]$_})`
- `NUXT_LLM_API_KEY`, your own key. Or `NUXT_LLM_PROVIDER=fake` to work without one, using a built-in stand-in model.
- the data folders, either `sample_data/` (as in the template) or your copies of the legacy folders:
  ```
  NUXT_EXPORT_DIR=C:\data\exports
  NUXT_COMPANY_DIR=C:\data\company_files
  ```
- the first administrator: `NUXT_ADMIN_EMAIL`, `NUXT_ADMIN_NAME`, `NUXT_ADMIN_PASSWORD` (12+ characters). Remove the password after the
  first start. Alternatively, set `NUXT_DEMO_MODE=true` with the sample data to get the demo accounts from the README.

Never commit `.env` (it is in `.gitignore`).

```powershell
npm ci                 # install exactly what package-lock.json lists
npm run dev            # development server with hot reload: http://localhost:3000
```

Production build, as Docker and the installer run it:

```powershell
npm run build
npm start              # reads .env and starts the built server -> http://localhost:3000
```

On the first start the app creates the database (`NUXT_DB_PATH`, default `%APPDATA%\PriceChangeExplainerExt\pce.sqlite`), applies the
migrations and imports the folders. Run the import again with `npm run import`. To create an extra administrator:
`npm run create-admin -- --email you@company.com --name "Your Name"`.

Docker, exactly as in production:

```powershell
docker compose up -d --build
Invoke-RestMethod http://localhost:3000/api/health
```

## Tests

```powershell
npm test               # Vitest unit tests (CI runs this). No AI key: uses the stand-in model
npm run test:e2e       # Playwright: supplier -> item manager -> procurement, with axe accessibility checks
npx playwright install chromium    # once, before the first test:e2e
```

- The unit tests use the real migrations and the real import job on `sample_data/`. To run them on the full legacy folders (all 12
  products, for example the "re-costing reproduces SAP" test), set:
  `$env:PCE_TEST_EXPORT_DIR="C:\data\exports"; $env:PCE_TEST_COMPANY_DIR="C:\data\company_files"; npm test`
- `test:e2e` builds nothing: run `npm run build` first. It starts `.output` with a fresh temporary database, the sample, demo accounts and
  the stand-in model (`tests/e2e/server.mjs`).
- Other checks CI runs: `npm run lint`, `npm run typecheck`, `npm audit --omit=dev`.

**AI evaluation** (costs a few cents; needs a key and the full data):

```powershell
$env:NUXT_EXPORT_DIR="C:\data\exports"; $env:NUXT_COMPANY_DIR="C:\data\company_files"
npm run eval                       # gpt-6-luna and gpt-5.6-luna -> eval/results/table.md, logs/runs.jsonl
npm run eval -- --fake --no-ai     # free dry run (stand-in model and the answer without AI)
```

**Capacity test** (k6, 20 users for 5 minutes against a running production build): see [submission/capacity.md](submission/capacity.md)
for the exact command and settings.

## Sample data

`sample_data/` is cut from the course's legacy folders by a script, not by hand. It holds 3 products (200005, 200009, 200012) and only
the items, suppliers, price lists and old BOM sheets they use. The 3 evaluation products (200003, 200008, 200011) are never included:

```powershell
npx tsx scripts/make-sample.ts --exports C:\data\exports --company C:\data\company_files
```

## Build the Windows installer

The installer is built **on Windows**, because `better-sqlite3` must be the Windows build.

**Automatically:** push a tag `v*` (for example `git tag v1.0.0; git push origin v1.0.0`).
[`.github/workflows/release.yml`](.github/workflows/release.yml) runs on `windows-latest`. It:

1. runs the tests and builds;
2. stages the files and checks them for secrets;
3. smoke-tests the staged app;
4. builds the `.exe` with Inno Setup and installs it silently;
5. starts it with the launcher, signs in as the administrator and takes a backup;
6. searches the result for `sk-` keys;
7. attaches `PriceChangeExplainer-Setup-<version>.exe` to the GitHub Release.

**By hand** (PowerShell on Windows, Node 22 x64, Inno Setup 6):

```powershell
npm ci
npm run build
node installer/stage.mjs                     # -> installer/stage/ (node.exe, app, launcher, sample), refuses secrets
& "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" /DAppVersion=1.0.0 installer\pce.iss
# -> installer/Output/PriceChangeExplainer-Setup-1.0.0.exe
```

Test it on a **clean** machine. We use a Windows 11 ARM VM in VMware Fusion, reset to a snapshot before each version. Check:

- the first-run setup with a wrong key, then the right key, the folder messages and the first administrator;
- signing in;
- a second start (no setup);
- **Setup** from the Start menu;
- the backup shortcut;
- uninstall, with "Also remove my data?" answered No, and then Yes.

The installer, `installer/stage/` and `installer/Output/` are never committed. The `.exe` goes on the Release page only.

## Working rules

- Work on a branch, merge through a pull request. The pull request says what changed and how you checked it. CI must be green.
- Small commits. Never commit `.env`, a key, `*.sqlite`, the installer output, or the company's legacy files (only `sample_data/`).
- Before you push, run both checks:
  ```powershell
  git status --ignored        # .env, data/, node_modules/, .output/ must be listed as ignored
  git grep -nE "sk-[A-Za-z0-9_-]{20,}"   # must find nothing
  ```
- Changing an endpoint, a port or a permission: update [`server/utils/permissions.ts`](server/utils/permissions.ts),
  [ARCHITECTURE.md](ARCHITECTURE.md) and its diagram in the same pull request. The permission test fails if a route has no entry.
- Changing the database: add a new file in `server/db/migrations/` (never edit an applied one) and update `server/db/schema.ts`.

### Note on `npm overrides`

`package.json` pins newer versions of a few libraries that `exceljs` pulls in (`uuid`, `archiver`, `readdir-glob`, `tar`, `rimraf`), so that
`npm audit --omit=dev` shows no issue in the production dependencies (PR-11). `exceljs` is only used to *read* the Old Product Bom files in
the import. Tests cover that path. If `exceljs` is updated, try removing the overrides and run `npm audit --omit=dev` and `npm test`.
The Nuxt build tools are `devDependencies`, because the built `.output` contains everything it needs.

## Where things live

| You want to change | Edit |
|---|---|
| The AI prompt | `server/prompts/explain_v1.md` (add `explain_v2.md` and bump `PROMPT_VERSION` in `server/utils/ai/schema.ts`; copy it to `prompts/`) |
| What is sent to the AI | `server/utils/ai/payload.ts` |
| How the AI answer is checked | `server/utils/ai/validate.ts`; the answer without AI: `server/utils/ai/fallback.ts` |
| AI limits, timeouts, cost | settings in `.env.example` / `server/utils/settings.ts`; logic in `server/utils/ai/explain.ts`, `llm.ts` |
| The costing rule (how SAP costs a BOM) | `server/utils/costing.ts` (tests: `tests/unit/costing.test.ts`) |
| The old / SAP / re-costed comparison | `server/utils/comparison.ts` |
| Reading the SAP files and Excel files (cleaning) | `server/jobs/import.ts`, `server/jobs/parsers/` (`sapCsv.ts`, `suppliers.ts`, `remarks.ts`, ...) |
| Supplier name matching | `server/data/supplier_aliases.csv` |
| The approval workflow, double-submit, 30 % flag | `server/utils/workflow.ts`; the limit: `NUXT_LARGE_CHANGE_PCT` |
| The SAP update file format | `createSapExport` in `server/utils/workflow.ts` |
| Who may call what | `server/utils/permissions.ts` (+ `requireRole` in each route under `server/api/`) |
| Passwords, lockout, accounts | `server/utils/accounts.ts` |
| Input rules (zod) | `shared/utils/schemas.ts` |
| Security headers, CSP, request size | `nuxt.config.ts` (`security`) |
| Pages | `app/pages/` (supplier, manager, procurement, admin), layout `app/layouts/default.vue` |
| Database tables | `server/db/schema.ts` + a new migration in `server/db/migrations/` |
| Settings loader (env, then settings.json) | `server/utils/settings.ts` |
| Backup, restore, retention | `scripts/backup.mjs`, `scripts/restore.mjs`, `scripts/retention.mjs` |
| The first-run setup page and launcher | `installer/setup.html`, `installer/launcher.mjs` |
| What goes into the installer | `installer/stage.mjs`, `installer/pce.iss` |
| Docker | `Dockerfile`, `docker-compose.yml` |
| CI and the release | `.github/workflows/ci.yml`, `.github/workflows/release.yml` |
| Evaluation cases | `eval/cases.ts`, runner `eval/run.ts` |
