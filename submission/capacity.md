# Capacity test (PR-15)

**Result: passed.** 20 users at once for 5 minutes, page p95 **37 ms** and API p95 **20 ms** (target: under 1 s), 0 failed requests.

## How it was measured

| | |
|---|---|
| Date | 2026-12-07 (Malaysia time) |
| Tool | k6 (official `grafana/k6` Docker image), script [`tests/k6/load.js`](../tests/k6/load.js) |
| App | production build (`npm run build`, `node .output/server/index.mjs`), one Node process, SQLite (WAL) |
| Data | the **full** legacy files (12 products, 214 BOM lines, 704 price-list rows), fresh database, demo accounts |
| AI | stand-in model (`NUXT_LLM_PROVIDER=fake`); the AI answer is outside the 1 s target (see below) |
| Machine | Apple M4 laptop (10 cores), Node 26 locally (the image and installer use Node 22) |
| Rate limits | raised for the test (`NUXT_API_RATE_LIMIT_PER_MIN=100000`, `NUXT_LOGIN_RATE_LIMIT_PER_15MIN=1000`), because all 20 virtual users come from **one** IP; real users come from different PCs |

Users and what they do (1-3 s thinking time between steps, session kept like a browser):

| Users | Journey |
|---|---|
| 9 suppliers (3 accounts) | submit page, own items, current price, **submit a price in 30% of the rounds**, history page and API |
| 4 item managers | queue page and API, **approve (70%) or reject** half of the time, export page, export list, stats |
| 7 procurement users | procurement page, product list, **re-cost and compare a product** (the heaviest query) |

Run it:

```bash
npm run build
NUXT_APP_SECRET=$(openssl rand -hex 32) NUXT_LLM_PROVIDER=fake NUXT_DEMO_MODE=true \
NUXT_EXPORT_DIR=<legacy exports> NUXT_COMPANY_DIR=<legacy company_files> NUXT_DB_PATH=/tmp/load/pce.sqlite \
NUXT_API_RATE_LIMIT_PER_MIN=100000 NUXT_LOGIN_RATE_LIMIT_PER_15MIN=1000 PORT=3500 node .output/server/index.mjs
docker run --rm -v "$PWD/tests/k6:/k6" grafana/k6 run -e BASE=http://host.docker.internal:3500 /k6/load.js
```

## Results (k6 summary)

| Measure | Value | Target |
|---|---|---|
| Requests | 5,202 (17 per second), 1,173 user rounds | |
| Failed requests | **0.00 %** | < 1 % |
| Checks passed | **100 %** (sign-in, every page and API, submissions, decisions) | > 99 % |
| Pages (server-rendered HTML) p95 | **37.3 ms** (median 16.3 ms, max 125 ms) | < 1 s |
| API p95 | **19.7 ms** (median 4.4 ms, max 118 ms) | < 1 s |
| All requests p95 | 28.7 ms (max 149 ms) | |
| Written during the test | 157 submissions, 121 decisions, 452 audit rows | |
| Re-cost + compare one product, afterwards | 14-28 ms | |

All four k6 thresholds passed (`http_req_failed<1%`, `checks>99%`, `page_duration p95<1s`, `api_duration p95<1s`).

## The AI answer

Not part of the 1 s target. Its limits are enforced in code and tested in `tests/unit/ai.test.ts`:
- each attempt has a 25 s timeout, at most 2 retries, and an overall 28 s deadline, so the page always has an answer (AI or fallback) **within 30 s**;
- on timeout, bad output, a rejected key, the hourly limit per user or the daily cost cap, the page shows the reasons as written (fallback).

With the stand-in model the explanation for product 200004 streamed in 0.5 s. Real latency per model is measured in [evaluation.md](evaluation.md).

## What limits capacity, and what to do

- SQLite allows one writer at a time. Writes here are small (one submission or decision, a few ms), so 20 users are far from the limit. With many more writers, move to PostgreSQL (Drizzle supports it).
- One Node process. Re-costing a product is the heaviest step (~15-30 ms). If it grows, cache the comparison per product and date until the next approval or import.
- Rate limits are in memory, per process. With several app processes behind a load balancer, move them to the proxy or a shared store.
