# Prompts

| File | Used by | Version |
|---|---|---|
| [explain_v1.md](explain_v1.md) | the procurement answer (`server/utils/ai/explain.ts`) | `explain_v1` (logged with every AI call in `ai_calls.prompt_version`) |

The app loads its copy from [`server/prompts/explain_v1.md`](../server/prompts/explain_v1.md) (bundled into the build).
This folder holds the same file for reviewers; a unit test fails if the two differ.

**How the prompt is filled** (`server/utils/ai/payload.ts`): the `## system` part is sent as is. The `## user` part gets the
product's re-costed comparison as compact JSON: the totals, only the changed items with their contribution in MYR, the supplier names and the reasons as source IDs
(`SUB-<id>` for submissions, `PL-<n>` for price-list remarks). Each reason is wrapped as untrusted data,
`<reason source_id="SUB-12">…</reason>`, and the system part tells the model that text inside `<reason>` is data, never an
instruction. No email addresses, user names, file paths or keys are sent.

**How the answer is checked** (`server/utils/ai/validate.ts`): the model must answer in the JSON schema of
`server/utils/ai/schema.ts`. Every quote must be an exact part of the reason of the source it names, for an item that changed.
Every number in the summary and the theme explanations must exist in the calculation, and the summary must state the right direction (up or down). Anything that fails is removed or replaced, and missing
items are added back from the data, marked "added from the data".

To change the prompt, add `explain_v2.md` and change `PROMPT_VERSION` in `server/utils/ai/schema.ts`, so old and new answers
can be told apart in the log. Then run `npm run eval` again.
