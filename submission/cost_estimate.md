# Cost estimate

**Status: verified against real run log (2026-12-09).** 7 evaluation cases per model (`gpt-6-luna`, `gpt-5.6-luna`) logged in [`logs/runs.jsonl`](../logs/runs.jsonl) and [`eval/results/table.md`](../eval/results/table.md).

## Prices used

| Model | Input USD / 1M tokens | Output USD / 1M tokens | Source, date read |
|---|---|---|---|
| gpt-6-luna | 0.10 | 0.50 | <https://developers.openai.com/api/docs/pricing>, read 2026-12-09 |
| gpt-5.6-luna | 0.20 | 1.20 | same page, read 2026-12-09 |

Standard short-context rates checked on 2026-12-09 against the official [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-5.6 Luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna) model cards.

## Tokens per question (measured from `logs/runs.jsonl`)

One procurement question = one product = one AI call, plus up to 2 retries if the call fails.

- **Input (measured average):** **7,632 tokens** (`gpt-6-luna`) and **7,750 tokens** (`gpt-5.6-luna`) — system prompt + compact JSON of changed items, supplier names, and `<reason>` data; no prices per supplier, emails, or user data are sent.
- **Output (measured average):** **3,648 tokens** (`gpt-6-luna`) and **2,857 tokens** (`gpt-5.6-luna`).

| | gpt-6-luna | gpt-5.6-luna |
|---|---|---|
| input (7,632 / 7,750 tokens) | $0.00076 | $0.00155 |
| output (3,648 / 2,857 tokens) | $0.00182 | $0.00343 |
| **per question (measured avg)** | **$0.00259 (RM 0.011)** | **$0.00498 (RM 0.021)** |
| worst case (3 attempts) | $0.00777 | $0.01494 |

## Per month

Volume: **440 questions a month.** The reason: 5 procurement staff × 4 questions a working day × 22 days. Questions come after each
batch of approved prices, and when a customer or distributor asks why a price changed. That is more than Scenario 1 (40 a month),
because procurement now asks after every approved change, not just once a year.

| | gpt-6-luna | gpt-5.6-luna |
|---|---|---|
| 440 questions | **$1.14 (RM 4.85)** | $2.19 (RM 9.30) |
| 4,400 questions (10× safety) | $11.40 (RM 48.50) | $21.91 (RM 93.00) |

## Controls on the cost

- **Daily cap** `NUXT_AI_DAILY_COST_CAP_MYR` = RM 20, about 1,800 `gpt-6-luna` answers a day at measured average cost. Above it, answers use the no-AI
  fallback until midnight (Malaysia time).
- **Per user:** 10 AI answers an hour (`NUXT_AI_USER_HOURLY_LIMIT`).
- Every call is logged with tokens, cost and time in `ai_calls` (**Admin → Outbox → AI use and cost**). That screen also
  shows today's spending against the cap.

The AI cost is very small next to staff time: one question saves about 2 hours of the procurement analyst's time (README, "Time saved").

## Check against the run log

Measured averages from `eval/results/table.md` and `logs/runs.jsonl` (`$0.00259` for `gpt-6-luna`, `$0.00498` for `gpt-5.6-luna`) are ~46–73% higher than the initial pre-run estimate (`$0.0015` / `$0.0034`). Reason for the gap: the pre-run estimate assumed 6,000 input / 1,800 output tokens, whereas the actual structured JSON responses with full multi-supplier quotes and unexplained-item entries averaged 7,632–7,750 input tokens and 2,857–3,648 output tokens.
