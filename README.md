# Price Change Explainer (extended)

Suppliers submit new prices with a reason. The item manager approves them. Procurement sees each product re-costed with the
approved prices and gets an AI explanation of **why** its cost changed. Every reason in the explanation is quoted from a
supplier and checked against the data.

Capstone 1, Scenario 2 · by **Salahuddin Burhan** · MIT licence · Node.js 22 LTS · Nuxt 4 · SQLite

## Which scenario fits you?

This is **Scenario 2**: a new supplier price submission system that the company has to roll out and adopt.
If your company is **not ready to roll out and adopt a new system** and needs a workaround on its existing files,
go to [Price change explainer](https://github.com/salahuddinburhan/price-change-explainer) (Scenario 1).
## Live demonstration

1. In sample demo mode, sign in as Dongguan. Submit item 100018 at USD 2.95 with an effective date and a specific steel-cost reason. Open History and show its pending status.
2. Sign in as the item manager. Inspect the previous price and percentage, approve the submission and open the SAP export. Explain how the operator reconciles the export with the next read-only SAP import.
3. As procurement, select 200012 and a date after the effective date. Open the explanation and trace the reason to the supplier, submission and date. Show the decision in the audit log. Repeat with “Price adjustment for 2027.” and point out the original evidence and missing specific cause.
4. Trace the decision through server/utils/workflow.ts, the re-costing in server/utils/comparison.ts and quote checking in server/utils/ai/validate.ts.

The recorded video was intentionally skipped.

## The problem

Product costs are worked out in SAP from each product's bill of materials (BOM). When a distributor asks *"why does product A
cost more than last year?"*, the answer is scattered. SAP has today's prices but not the reasons. The reasons are in emails and
in remarks in 49 supplier Excel price lists, and last year's cost is only in the **Old Product Bom** sheets. Answering one question
takes an analyst about two hours.

This system makes suppliers give the reason **when** they submit a price, keeps it with the price, and answers the question in a
minute. It never writes to SAP: approved prices leave as a file that the item manager keys into SAP.

| Who | Uses it to |
|---|---|
| Supplier | submit a new price, with its effective date and a required reason, and follow its status (pending, approved, rejected, effective, in SAP). Sees only their own company's data |
| Item manager | approve or reject each submission (with a reason). Changes over 30 % are flagged. Downloads the SAP update file |
| Procurement | choose a product: see last year's cost, today's SAP cost and the re-costed cost item by item, then **Explain with AI** |
| Administrator | create and disable accounts, run the import from SAP, read the audit log, the simulated emails and the AI use and cost |

## Install it (Windows 10 and 11, 64-bit)

1. **Download** `PriceChangeExplainer-Setup-<version>.exe` from the [Releases page](https://github.com/salahuddinburhan/price-change-explainer-extended/releases/latest).
2. **Run it.** The installer is not code-signed, so Windows may show *"Windows protected your PC"*. Click **More info**, then
   **Run anyway**. Then Next, Next, Finish. It needs no administrator rights, and it bundles everything (Node.js, the app, a sample).
3. **Open it** from the Start menu or the desktop icon **Price Change Explainer**. A black window opens: that is the system
   running. Closing it stops the system.
4. **First time only:** a setup page opens in your browser.
   - Paste your **AI service key** and press **Test key**. **Save and start** only turns on after the test passes.
   - Select the two folders (the SAP export files and the company's Excel files), or press **Use sample data**.
   - Create the **first administrator**: name, email and a password of your choice (at least 12 characters). There is no default password.
   - Press **Save and start**.

   ![First-run setup page](docs/images/setup.png)
5. **Use it:** sign in. A supplier submits a price, the item manager approves it, and procurement reads the explanation.

To change the key, the model or the folders later: **Start menu → Price Change Explainer - Setup**.

### Try it with the sample data

**Use sample data** loads 3 fictional products: **200005 BLENDER 1.5L, 200009 TOASTER 2-SLICE, 200012 SLOW COOKER 3.5L**.
Only in this mode, demo accounts are created, all with the password **`Demo-Password-2026`**:

| Email | Role |
|---|---|
| `dongguan@demo.test` | supplier (Dongguan Hengtai Plastics) |
| `bintang@demo.test` | supplier (Bintang Supplies) |
| `hamburg@demo.test` | supplier (Hamburg Praezision Motoren) |
| `item.manager@demo.test` | item manager |
| `procurement@demo.test` | procurement |
| `admin@demo.test` | administrator |

**The first question to ask:** sign in as `procurement@demo.test`, choose **200012 SLOW COOKER 3.5L** and press **Show**, then
**Explain with AI**. Its cost rose from RM 66.27 last year to RM 71.36 in SAP today. The answer groups the suppliers' reasons
(raw material, general increases…) and quotes each one exactly, with the supplier and the date.

Then try the whole loop:

1. Sign in as `dongguan@demo.test` and submit a new price for **100018 AIR FRYER BASKET** with a reason.
2. Sign in as `item.manager@demo.test` and approve it.
3. Ask about 200012 again with a date after the effective date. Your reason now appears, marked as a submission.

| Supplier submits | Item manager approves | Procurement reads why |
|---|---|---|
| ![Submit](docs/images/supplier_submit.png) | ![Queue](docs/images/manager_queue.png) | ![Answer](docs/images/procurement_answer.png) |

The pages also work on a phone ([screenshot](docs/images/procurement_phone.png)) and with the keyboard.

### What the AI costs you

The key is **your own**, and the AI service charges **your** account. With the default model, **gpt-6-luna**, one explanation
costs about **US$0.00259 (~1.1 sen RM)** based on the 7-case evaluation run. 440 questions a month cost about **US$1.14 (RM 4.85)** ([submission/cost_estimate.md](submission/cost_estimate.md)).
Two built-in limits keep the cost down: a daily cap (RM 20 by default) and 10 AI answers per user per hour. Above either limit,
and whenever the AI is down, you still get the answer without AI: the same numbers and the reasons as written, just not grouped.

### Where your data is

| What | Where |
|---|---|
| Settings (key, folders). Only your Windows account can read the file | `%APPDATA%\PriceChangeExplainerExt\settings.json` |
| Database, logs, backups, SAP update files | `%APPDATA%\PriceChangeExplainerExt\` |
| The program and the read-only sample | `%LOCALAPPDATA%\Programs\PriceChangeExplainerExt\` |

The system only **reads** your SAP export and Excel folders and never changes them. It never connects to the SAP database.
The key stays on this PC: the browser only ever sees its last 4 characters.
**Back up:** Start menu → *Price Change Explainer - Back up the database now*.

### Uninstall

Windows Settings → Apps → **Price Change Explainer** → Uninstall, or the Start menu entry *Uninstall*. You are asked **"Also
remove my data?"**. The default is **No**, which keeps the database and settings for a later install. Choose Yes to delete
`%APPDATA%\PriceChangeExplainerExt` as well.

### Troubleshooting

| Problem | What to do |
|---|---|
| **The page does not open** | Look at the black window. It shows the address (for example `http://127.0.0.1:3001`); open it by hand. If the window closed at once, open `%APPDATA%\PriceChangeExplainerExt\logs\` and read the last file. Its first lines say what is missing |
| **Key rejected** | "The AI service rejected this key": copy the key again from [platform.openai.com/api-keys](https://platform.openai.com/api-keys), and check that the account has credit. If the key is revoked later, the setup page opens by itself at the next start. Explanations meanwhile use the answer without AI |
| **Port in use** | Nothing to do: if port 3000 is busy, the system takes the next free one and shows it in the black window. If it says *Already running*, the system is already open. Use the address shown |
| **Folder not accepted** | The setup page says what it found. The SAP folder must hold `SAP_EXPORT_PRICE_CONDITIONS.csv`, `SAP_EXPORT_COSTED_BOM.csv` and the `SE16_*.txt` files. The company folder must hold the subfolders `price_lists` and `Old Product Bom` with `.xlsx` files. Choose the folder itself, not a file in it or the folder above it |
| **Account locked** | 5 wrong passwords lock an account for 15 minutes. The administrator can reset the password under Users |

## Run it as a server (Docker)

For a native production build, use the Node version in `.nvmrc`, copy `.env.example` to `.env`, set a fresh session secret and configure the admin account or explicit sample demo mode. Run `npm ci`, `npm run build` and `npm start`. The start command loads the local settings. Open `http://localhost:3000/api/health` to check the app and database.

For a company server, one command starts the production build (not the development server):

```bash
cp .env.example .env     # fill in NUXT_APP_SECRET, NUXT_LLM_API_KEY, the first administrator
docker compose up -d --build
curl http://localhost:3000/api/health
```

Install, every setting, start and stop, users, import, backup and restore, rotating secrets, logs, and what to do when the AI
or the database is down: **[docs/runbook.md](docs/runbook.md)**.
Developers: **[DEVELOPING.md](DEVELOPING.md)**. How it fits together: **[ARCHITECTURE.md](ARCHITECTURE.md)**.

## What is simulated

| Real system would | Here |
|---|---|
| Send emails (new submission, decision) | Written to an **outbox** in the database: *Admin → Outbox*, and each user's *Account* page |
| Single sign-on with the company directory | Own accounts with argon2-hashed passwords, made by the administrator |
| HTTPS | The app runs on `127.0.0.1`. A reverse proxy example is in [`deploy/Caddyfile`](deploy/Caddyfile), and `NUXT_SESSION_COOKIE_SECURE=true` marks the cookie secure behind it |
| Write approved prices into SAP | `SAP_PRICE_UPDATE_<date>.csv`, which the item manager keys into SAP. The next SAP export, read by the import, marks the submission **in SAP** |
| Cloud hosting | Docker on one host, or the Windows installer on one PC |
| SAP live data | The exported files (`SAP_EXPORT_*.csv`, `SE16_*.txt`), read again by the import job |

## Personal data (PDPA)

- **Purpose:** supplier accounts exist to submit prices and follow their status. Staff accounts exist to approve and to ask about costs. The data is used for nothing else.
- **Consent and notice:** the administrator creates each supplier account with the supplier's agreement. The sign-in page says what is kept, why, and for how long.
- **Only what is needed:** for supplier contacts, a **name and a work email**. No phone, address or IC number. The AI receives the supplier company name and the reason text, never a person's name or email.
- **Access and correction:** a supplier sees all their own submissions under *History* and their account under *Account*. Corrections go to the administrator.
- **Security:** argon2 passwords, account lockout, role checks on every server route, security headers, rate limits. No keys, passwords or reason texts in the logs. Settings file readable only by its owner. The audit log cannot be changed.
- **Retention:**
  - Accounts disabled for **2 years** have their name and email removed (`npm run retention`). Simulated emails are deleted after 2 years.
  - Submissions and decisions stay as business records.
  - The **audit log is kept for 7 years**.
  - Details: [runbook §10](docs/runbook.md#10-retention-pdpa).

## Time saved

The question: *"Why did 200012 SLOW COOKER 3.5L cost more than last year?"* The product has 20 items, 18 of which changed price. Before: the item manager has the Excel price lists and the analyst has SAP and the Old Product Bom sheets.
The before-times and staff-time allowances below are estimates. A separate automated measurement on the sample is reported below.

| Step | Before (min) | After (min) |
|---|---|---|
| Find the product's BOM and today's cost in SAP (CS03) | 5 | 0.5 (choose the product, **Show**) |
| Find last year's cost in the Old Product Bom sheet | 10 | 0 (shown) |
| Compare item by item and find the items that changed | 30 | 0 (table with up/down and share of the change) |
| Find each changed item's supplier price list and remark | 40 | 0 (reasons attached to the prices) |
| Chase suppliers for missing reasons by email | 30 | 0 (a reason is required at submission; old gaps are listed as "no reason recorded") |
| Write the answer | 15 | 1 (**Explain with AI**, under 30 s) + 4 to check the quotes and reply |
| **Total per question** | **130** | **5.5** |

Estimated time saved: **124.5 minutes per question (96 %)**.

**The item manager's time per submission** (new work in Scenario 2):

| Step | Before (min) | After (min) |
|---|---|---|
| Read the supplier's email, open the right price list, find the row | 6 | 0.5 (queue card shows item, old and new price, % change, reason) |
| Work out the % change and decide | 4 | 1 (computed; over 30 % is flagged) |
| Update the Excel price list and the remark | 4 | 0 (stored on approval) |
| Key the price into SAP | 5 | 4 (from the SAP update file, several prices at once) |
| **Total per submission** | **19** | **5.5** |

The app measures the item manager's real time per decision (shown on *Export for SAP*: "average … s per submission"). Replace the "after" figures with
those after a pilot. Assumptions: about 20 submissions a month per active supplier season, and procurement asks about 440
questions a month ([cost estimate](submission/cost_estimate.md)).

**Measured application time.** One signed-in Playwright journey on a local production build, sample data, Chromium and the stand-in AI. A monotonic timer around queue navigation, finding the submitted reason, clicking Approve and waiting for the card to disappear measured **0.120 s per submission**. From procurement page navigation through selecting 200012, setting the effective date, re-costing, requesting an answer and seeing the submitted quote and source took **1.375 s per question**. Accessibility scans and login were outside these timers.

For human measurements, time the manager from opening one queue entry through reading the evidence and confirming a decision. Time export reconciliation and manual SAP entry separately. Time procurement from receipt of a question to a reply with checked citations. Record the provider, item count and any time spent chasing missing information.

## Evidence

| What | Result | File |
|---|---|---|
| Re-costing reproduces SAP | all 12 products: every unit cost exact, totals equal within rounding, before any submission | `tests/unit/costing.test.ts` |
| Automated tests | 70 unit tests + 3 browser tests (with accessibility checks), no AI key needed | `npm test`, `npm run test:e2e` |
| Capacity (PR-15) | 20 users for 5 minutes: page p95 37 ms, API p95 20 ms, 0 errors | [submission/capacity.md](submission/capacity.md) |
| Backup and restore (PR-5) | a submission made after the backup is gone after the restore; one made before it stays | [docs/backup_test.md](docs/backup_test.md) |
| AI evaluation | 7 hard cases on the 3 unseen products: `gpt-6-luna` and `gpt-5.6-luna` both passed **7 / 7** with **0** made-up reasons reaching the user | [submission/evaluation.md](submission/evaluation.md) |
| Cost | **$0.00259** (~1.1 sen RM) per question with `gpt-6-luna`, checked against `logs/runs.jsonl` | [submission/cost_estimate.md](submission/cost_estimate.md) |
| Prompts, run log | `explain_v1` | [prompts/](prompts/), [logs/](logs/) |

## Assumptions and risks

**Assumptions**

- SAP keeps producing the same export files (`SAP_EXPORT_*.csv`, `SE16_*.txt`). The costing rule worked out from them is: for each item, the
  average of all valid supplier prices (price ÷ "per" quantity, converted to MYR with the TCURR rate valid on the costing date),
  rounded to 5 decimals, × BOM quantity, rounded to 4 decimals.
- Effective dates are Malaysia dates (`Asia/Kuala_Lumpur`). A price takes effect at 00:00 on its date.
- One item manager approves. Material cost only (no labour or overhead), as in the SAP costed BOM.

**Risks**

| Risk | What reduces it |
|---|---|
| Suppliers keep emailing instead of using the page | The item manager can only approve what is submitted. Roll-out plan below |
| A price is approved but never keyed into SAP | The comparison warns "approved but not yet in SAP". The import marks each one *in SAP* only when SAP shows it |
| The AI invents or bends a reason | Every quote is checked against the stored text. Anything unverified is removed and shown as such. The answer without AI is always available |
| A supplier writes instructions into a reason | Reasons are sent as fenced data. The checker rejects numbers and directions that are not in the data (tested in E5 and in the unit tests) |
| SAP export format changes | The import fails with a plain message, and the old data stays. Unknown items and suppliers are flagged |
| One PC install is lost | The daily backup shortcut, and the runbook says to copy backups off the PC |
| AI price or model changes | Prices are settings. The daily cap stops runaway cost. The model is a setting |

## Improvement plan

**The prototype**

- Next: real email (SMTP) and SSO with the company directory instead of the outbox and own passwords.
- A supplier self-service correction form for the account.
- Attachments (the supplier's quotation PDF) on a submission.
- Run the evaluation with both real models and tune the prompt (v2) on the errors found.

**Rolling it out to real suppliers**

1. **Pilot (1–2 months):** the 5 suppliers with the most price changes, one item manager, procurement asking real questions.
   - Measure the item manager's time per decision (already recorded) and how many reasons are vague.
   - Cost: hosting on an existing server, under RM 10 a month of AI, and about 2 days of the item manager's time for training and onboarding.
2. **Make the page the only channel:**
   - Announce a date after which emailed prices are not processed.
   - For suppliers who will not use it, the item manager enters their price **on their behalf**, with the email attached as the reason. This is still recorded and audited, so the data stays complete.
3. **Who approves:** the item manager for normal changes. Changes over 30 % also need the procurement manager (a second approval step, the next feature to build).
4. **Keeping SAP in step:**
   - Short term: the item manager keys the SAP update file into SAP, and the next export confirms it.
   - Later: IT loads the same file with an SAP batch input (LSMW or a BAPI). Nobody re-types prices, and the system still never touches SAP directly.
5. **Who has to change:** suppliers (a new step), the item manager (approving instead of editing Excel), and IT (hosting, backups, the SAP load later).
6. **Risks:** supplier pushback, and approval becoming a rubber stamp. Watch the decision times and the rejection rate.
