# Architecture

![Architecture and data flow](docs/architecture.png)

The diagram source is [`docs/architecture.svg`](docs/architecture.svg). If you change an endpoint, a port or a permission,
update this file, the diagram and [`server/utils/permissions.ts`](server/utils/permissions.ts) in the same pull request.
A unit test fails if a route file has no entry in the permission table.

## What comes from the legacy system and what is new

| | Read only, from the legacy system | New in this system |
|---|---|---|
| **SAP export files** (`NUXT_EXPORT_DIR`) | `SAP_EXPORT_PRICE_CONDITIONS.csv` (supplier prices), `SAP_EXPORT_BOM.csv`, `SAP_EXPORT_COSTED_BOM.csv` (today's cost), `SE16_TCURR.txt` (exchange rates), `SE16_MARA.txt` (items), `SE16_LFA1.txt` (suppliers) | |
| **Company files** (`NUXT_COMPANY_DIR`) | `price_lists/*.xlsx` (49 supplier price lists with remarks), `Old Product Bom/*.xlsx` (last year's costing) | |
| **Database** | none: the SAP database is never connected to | own SQLite file: copies of the imported data, plus users, submissions, decisions, SAP update files, audit log, AI calls and outbox ([`server/db/schema.ts`](server/db/schema.ts), [`server/db/migrations/`](server/db/migrations/)) |
| **Towards SAP** | | `SAP_PRICE_UPDATE_<date>.csv` in `NUXT_SAP_EXPORT_DIR`, keyed into SAP by the item manager |

The import ([`server/jobs/import.ts`](server/jobs/import.ts), parsers in [`server/jobs/parsers/`](server/jobs/parsers/)) opens the
files read only and can be run again at any time. An item or supplier that SAP does not know is stored as a flag
(`import_flags`), not dropped. Supplier names in the Excel files are matched to SAP vendors with
[`server/data/supplier_aliases.csv`](server/data/supplier_aliases.csv).

## The path of one submission

| Step | What happens | File |
|---|---|---|
| 1 | Supplier opens **Submit a new price**. The item list holds only items their company supplies; the current price fills the currency and "per" | [`app/pages/supplier/submit.vue`](app/pages/supplier/submit.vue) → `GET /api/supplier/items`, `GET /api/supplier/latest-price` |
| 2 | Submit: price, currency, per, effective date (Malaysia date), reason (required, 10–1000 characters), one-time form key | `POST /api/supplier/submissions` → [`server/api/supplier/submissions.post.ts`](server/api/supplier/submissions.post.ts) |
| 3 | The server checks the session and role ([`server/middleware/03.auth.ts`](server/middleware/03.auth.ts)) and validates with zod ([`shared/utils/schemas.ts`](shared/utils/schemas.ts)). The vendor comes from the **session**, never from the request | [`server/utils/http.ts`](server/utils/http.ts) |
| 4 | `createSubmission`: checks the supplier supplies the item, blocks a double submission (form key, and the same price and date already pending), works out the % change from the latest price and flags it above 30 %. Stores the price as exact decimal text with its currency. Writes the audit row and an outbox email to the item managers | [`server/utils/workflow.ts`](server/utils/workflow.ts), [`server/utils/audit.ts`](server/utils/audit.ts) |
| 5 | Item manager opens the **Approval queue**: old and new price, % change, flag, reason. They approve, or reject with a reason | [`app/pages/manager/queue.vue`](app/pages/manager/queue.vue) → `GET /api/manager/queue`, `POST /api/manager/decisions` |
| 6 | `decide`: the decision is final (database trigger). The submission becomes approved or rejected. Audit row, and an outbox email to the supplier | [`server/utils/workflow.ts`](server/utils/workflow.ts) |
| 7 | On its effective date the approved price takes effect. The supplier's **History** shows pending → approved → effective → in SAP | [`app/pages/supplier/history.vue`](app/pages/supplier/history.vue) |
| 8 | **Export for SAP** writes `SAP_PRICE_UPDATE_<date>.csv` (SAP number formats, `;`-separated) with every approved price not yet confirmed in SAP | [`app/pages/manager/export.vue`](app/pages/manager/export.vue) → `POST /api/manager/exports` |
| 9 | Procurement chooses a product and a date. The product is re-costed with the SAP rule plus the approved prices effective by that date, and compared with last year and today's SAP cost, item by item, with each reason as a source | [`app/pages/procurement/index.vue`](app/pages/procurement/index.vue) → `GET /api/procurement/compare` → [`server/utils/comparison.ts`](server/utils/comparison.ts), [`server/utils/costing.ts`](server/utils/costing.ts) |
| 10 | **Explain with AI** streams progress (server-sent events) and then the checked answer, or the answer without AI | `GET /api/procurement/explain` → [`server/utils/ai/explain.ts`](server/utils/ai/explain.ts) |

Rejected and pending submissions are never used in the re-costing or sent to the AI.

## How SAP stays in step (without writing to it)

1. Approved prices leave the system **only** as `SAP_PRICE_UPDATE_<date>.csv`: vendor, item, price, currency, per, valid from,
   submission ID and reason. A price stays in each new file until SAP confirms it. Every file and its rows are recorded in `sap_exports` and the audit log.
2. The item manager keys the prices into SAP (or IT loads the file later; see the README improvement plan).
3. SAP's next `SAP_EXPORT_PRICE_CONDITIONS.csv` contains the new price. The import ([`server/jobs/import.ts`](server/jobs/import.ts))
   matches it to the approved submission and marks it **in SAP** (`submissions.in_sap_at`, audit `submission.in_sap`).
4. Until then, the procurement comparison warns: *"Submission N is approved but not yet in SAP"*. So a price that was never keyed in
   cannot go unnoticed.

The legacy database is never touched, and the legacy folders are mounted or opened read only.

## Endpoints and who may call them

Every `/api` route is checked twice: by the middleware against the table in [`server/utils/permissions.ts`](server/utils/permissions.ts),
and by `requireRole()` inside the route. [`tests/unit/permissions.test.ts`](tests/unit/permissions.test.ts) calls every route as every role.
Supplier routes take the vendor from the session, so a supplier cannot ask for another supplier's data, even by calling the API directly.

| Method and path | supplier | item_manager | procurement | admin |
|---|:-:|:-:|:-:|:-:|
| `GET /api/health` (status only, no data) | public | public | public | public |
| `POST /api/auth/login` | public | public | public | public |
| `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/password`, `GET /api/notifications` | ✓ | ✓ | ✓ | ✓ |
| `GET /api/supplier/items`, `GET /api/supplier/latest-price`, `GET /api/supplier/history`, `POST /api/supplier/submissions` | ✓ own vendor | | | |
| `GET /api/manager/queue`, `POST /api/manager/queue/:id/open`, `POST /api/manager/decisions` | | ✓ | | |
| `GET/POST /api/manager/exports`, `GET /api/manager/exports/:id`, `GET /api/manager/stats` | | ✓ | | |
| `GET /api/procurement/products`, `GET /api/procurement/compare`, `GET /api/procurement/explain` | | | ✓ | |
| `GET/POST /api/admin/users`, `POST /api/admin/users/:id/status`, `…/reset-password`, `…/vendor`, `GET /api/admin/vendors` | | | | ✓ |
| `GET/POST /api/admin/import`, `GET /api/admin/audit` (read only), `GET /api/admin/outbox`, `GET /api/admin/ai-usage` | | | | ✓ |

| Page | Role |
|---|---|
| `/login`, `/account` | everyone (account: signed in) |
| `/supplier/submit`, `/supplier/history` | supplier |
| `/manager/queue`, `/manager/export` | item manager |
| `/procurement` | procurement |
| `/admin/users`, `/admin/import`, `/admin/audit`, `/admin/outbox` | administrator |

## The AI part

| | |
|---|---|
| **Where it is called** | Only in [`server/utils/ai/llm.ts`](server/utils/ai/llm.ts) (OpenAI SDK), from `GET /api/procurement/explain`. The browser never talks to the AI service |
| **What is sent** | [`server/utils/ai/payload.ts`](server/utils/ai/payload.ts): product, the three totals, the changed items with their MYR contribution, supplier company names, dates, and the reason texts with source IDs (`SUB-12`, `PL-40`). No per-supplier prices, no user names, emails, file paths or keys |
| **Prompt** | [`server/prompts/explain_v1.md`](server/prompts/explain_v1.md) (copy in [`prompts/`](prompts/)). The version is logged with each call |
| **Limits** | timeout per attempt, 2 retries, 30 s in total; 10 answers per user per hour; daily cost cap in MYR ([`explain.ts`](server/utils/ai/explain.ts)) |
| **How the answer is checked** | [`server/utils/ai/validate.ts`](server/utils/ai/validate.ts): the reply must match a strict JSON schema ([`schema.ts`](server/utils/ai/schema.ts)). Each quote must be an exact part of the reason of the source it names, that source must be a usable reason, and it must belong to that item, which must have changed. Numbers in the summary and explanations must exist in the calculation, and the direction must be right. Failures are removed and listed as "not verified". Items the AI skipped are added back from the data |
| **Without AI** | [`server/utils/ai/fallback.ts`](server/utils/ai/fallback.ts): the same facts, with reasons grouped by keyword. Used when there is no key, on a timeout, error or bad reply, or above a limit |
| **Log** | every call → `ai_calls` (user, model, prompt version, tokens, cost, time, attempts, outcome, validation report) and the audit log |

## Protection points

| Point | How |
|---|---|
| **The AI key** | Read only on the server: env `NUXT_LLM_API_KEY`, or `settings.json` for the installed app. It is in `runtimeConfig` (never `public`) and never logged. The installer's setup page sends it once to the local setup server and afterwards only ever gets the last 4 characters back. The launcher passes only the session secret to the app process; the app reads the key from `settings.json` itself |
| **Supplier text vs the AI** | Reasons are wrapped as `<reason source_id="…">` data (any `<reason>` tags inside are stripped). The system prompt says the text inside is data, not instructions. The validator rejects quotes, numbers and directions that are not in the data, so obeyed instructions cannot reach the user |
| **Access** | Sealed `httpOnly`, `sameSite=lax` session cookie (`secure` behind HTTPS). Role check in middleware and in each route. Supplier scope from the session. Account lockout after 5 failures. Rate limits per IP for the API and for sign-in |
| **Input and output** | zod on every body and query; 64 KB request limit; Vue encodes output; CSP with nonces, `nosniff`, `frame-ancestors 'none'` (nuxt-security, [`nuxt.config.ts`](nuxt.config.ts)) |
| **Records** | `audit_log` and `decisions` are append only (triggers in [`0002_audit_append_only.sql`](server/db/migrations/0002_audit_append_only.sql)); submissions cannot be deleted |
| **Settings file** | One loader, [`server/utils/settings.ts`](server/utils/settings.ts): environment first, then `%APPDATA%\PriceChangeExplainerExt\settings.json`. The launcher writes the file readable only by the user (`icacls` on Windows, mode 0600 elsewhere) |
| **Setup endpoint** | [`installer/launcher.mjs`](installer/launcher.mjs): listens on `127.0.0.1` only, checks the remote address and a one-time token, writes only `settings.json`, and closes after saving |

## Two layouts

### A. Server: Docker, or from source

```
docker compose up -d --build
  └─ container (Dockerfile: node:22-slim, user node, read-only root, no capabilities)
       node .output/server/index.mjs  on :3000 → published on 127.0.0.1:${PCE_PORT:-3000}
       settings: environment from .env (env_file)            → server/utils/settings.ts
       /data            volume pce-data: pce.sqlite, export/, backups/
       /input/exports   ← ${PCE_EXPORT_DIR}   (read only)
       /input/company_files ← ${PCE_COMPANY_DIR} (read only)
  HTTPS for other PCs: reverse proxy in front (deploy/Caddyfile), NUXT_SESSION_COOKIE_SECURE=true
```

From source (developers): the same app with `npm run build && npm start` or `npm run dev`; settings from `.env`. See [DEVELOPING.md](DEVELOPING.md).

### B. Installed on one Windows PC

```
%LOCALAPPDATA%\Programs\PriceChangeExplainerExt\        (installer/pce.iss, staged by installer/stage.mjs)
  node\node.exe                 bundled Node.js 22
  app\.output\                  the production build (with better-sqlite3 built for Windows)
  app\scripts\                  backup / restore / retention
  launcher\launcher.mjs, setup.html
  sample_data\                  read only

Start menu shortcut → node launcher.mjs
  1. no settings, --setup, or the saved key is rejected → setup page on 127.0.0.1:<free port>, one-time token
  2. writes %APPDATA%\PriceChangeExplainerExt\settings.json (key, secret, folders, model)
  3. starts the app on 127.0.0.1:<3000 or the next free port>, opens the browser
  4. closing the window stops the app

%APPDATA%\PriceChangeExplainerExt\   settings.json, pce.sqlite, logs\, backups\, export\
```

No Docker and no database server. The installer is built by [`.github/workflows/release.yml`](.github/workflows/release.yml) on Windows.
