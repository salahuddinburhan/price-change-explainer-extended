# Cost estimate

**Status:** an estimate from the real prompt sizes of the evaluation run (stand-in model, 2026-12-07, 7 questions,
[logs/dry_run.jsonl](../logs/dry_run.jsonl)). The token counts below must be replaced with the real ones from `logs/runs.jsonl`
after `npm run eval` has been run with a real key. If the result differs by more than about 20 %, explain why here.

## Prices used

| Model | Input USD / 1M tokens | Output USD / 1M tokens | Source, date read |
|---|---|---|---|
| gpt-6-luna | 0.10 | 0.50 | <https://developers.openai.com/api/docs/pricing>, read 2026-12-09 |
| gpt-5.6-luna | 0.20 | 1.20 | same page, read 2026-12-09 |

Standard short-context rates checked on 2026-12-09 against the official [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-5.6 Luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna) model cards. Token volumes below are estimates pending a paid run.

## Tokens per question

One procurement question = one product = one AI call, plus up to 2 retries if the call fails.

- **Input:** the prompt for the 7 evaluation questions was 20,900–25,900 characters (system part + the product's
  comparison as compact JSON + the reasons). At about 4 characters a token that is **5,300–6,500 tokens**; **6,000** is used below.
  Only the changed items, supplier names and reason texts are sent. No prices per supplier, emails or user data are sent.
- **Output:** a full answer (summary, themes, 20–40 exact quotes) was 5,900–8,300 characters in the dry run, about
  **1,500–2,100 tokens**; **1,800** is used below.

| | gpt-6-luna | gpt-5.6-luna |
|---|---|---|
| input 6,000 tokens | $0.00060 | $0.00120 |
| output 1,800 tokens | $0.00090 | $0.00216 |
| **per question** | **$0.0015 (RM 0.006)** | **$0.0034 (RM 0.015)** |
| worst case (3 attempts) | $0.0045 | $0.0101 |

The README quotes **under 1 sen (RM 0.01) per question** with gpt-6-luna.

## Per month

Volume: **440 questions a month.** The reason: 5 procurement staff × 4 questions a working day × 22 days. Questions come after each
batch of approved prices, and when a customer or distributor asks why a price changed. That is more than Scenario 1 (40 a month),
because procurement now asks after every approved change, not just once a year.

| | gpt-6-luna | gpt-5.6-luna |
|---|---|---|
| 440 questions | **$0.66 (RM 2.80)** | $1.50 (RM 6.40) |
| 4,400 questions (10× safety) | $6.60 (RM 28) | $15.00 (RM 64) |

## Controls on the cost

- **Daily cap** `NUXT_AI_DAILY_COST_CAP_MYR` = RM 20, about 3,000 gpt-6-luna answers a day. Above it, answers use the no-AI
  fallback until midnight (Malaysia time).
- **Per user:** 10 AI answers an hour (`NUXT_AI_USER_HOURLY_LIMIT`).
- Every call is logged with tokens, cost and time in `ai_calls` (**Admin → Outbox → AI use and cost**). That screen also
  shows today's spending against the cap.

The AI cost is very small next to staff time: one question saves about 2 hours of the procurement analyst's time (README, "Time saved").

## Check against the run log (to do after the real runs)

`npm run eval` writes `inputTokens`, `outputTokens` and `costUsd` for every call to `logs/runs.jsonl`, and the averages per model to
`eval/results/table.md`. Copy the real averages into the two tables above, and state the gap from this estimate.
