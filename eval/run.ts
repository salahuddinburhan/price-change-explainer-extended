// npm run eval -- [--models gpt-6-luna,gpt-5.6-luna] [--fake] [--no-ai]
//
// Runs the evaluation test set (eval/cases.ts) through the same code the procurement page uses
// (comparison -> prompt -> AI -> validator), on the FULL legacy folders, and writes:
//   logs/runs.jsonl                  one line per real AI call: input, output, tokens, time (no key, no personal data)
//   logs/dry_run.jsonl               the same for --fake / --no-ai
//   eval/results/<model>.json        per-case scores
//   eval/results/table.md            the comparison table used in submission/evaluation.md
//
// Settings: NUXT_LLM_API_KEY (and NUXT_LLM_BASE_URL) from the environment or .env.
// Folders: NUXT_EXPORT_DIR / NUXT_COMPANY_DIR must point at the full legacy data (the unseen
// products are not in sample_data/). --fake uses the built-in stand-in model (no cost);
// --no-ai shows the fallback answer, the floor every model must beat.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import Database from 'better-sqlite3'
import { Decimal } from 'decimal.js'
import { MIGRATIONS_DIR, migrate, migrationsFromDir, openDatabase, wrap, type Db } from '../server/db/client'
import { runImport } from '../server/jobs/import'
import { createUser } from '../server/utils/accounts'
import { createSubmission, decide, latestPrice } from '../server/utils/workflow'
import { compareProduct, type Comparison } from '../server/utils/comparison'
import { explain, type ExplainSettings } from '../server/utils/ai/explain'
import { FakeChat, OpenAIChat, type ChatClient, type Completion } from '../server/utils/ai/llm'
import { renderPrompt } from '../server/utils/ai/payload'
import type { Answer } from '../server/utils/ai/schema'
import { addDays, todayMyt } from '../shared/utils/dates'
import { aliasCsv, loadDotEnv, ROOT } from '../scripts/_cli'
import { loadSettings } from '../server/utils/settings'
import { CASES, type EvalCase } from './cases'

// USD per 1M tokens (input, output). Check https://developers.openai.com/api/docs/pricing before a run.
const PRICES: Record<string, [string, string]> = { 'gpt-6-luna': ['0.10', '0.50'], 'gpt-5.6-luna': ['0.20', '1.20'] }

const { values } = parseArgs({ options: { models: { type: 'string', default: 'gpt-6-luna,gpt-5.6-luna' }, fake: { type: 'boolean' }, 'no-ai': { type: 'boolean' } } })
loadDotEnv()
const s = loadSettings()
const PROMPT = readFileSync(join(ROOT, 'server/prompts/explain_v1.md'), 'utf8')
const DATE = addDays(todayMyt(), 30)
const OUT = join(ROOT, 'eval/results')
mkdirSync(OUT, { recursive: true })
mkdirSync(join(ROOT, 'logs'), { recursive: true })

/** Records the raw model output for the run log. */
class Recorder implements ChatClient {
  last: { text: string, system: string, user: string } | null = null
  constructor(private inner: ChatClient) {}
  async complete(model: string, system: string, user: string, timeoutMs: number): Promise<Completion> {
    const r = await this.inner.complete(model, system, user, timeoutMs)
    this.last = { text: r.text, system, user }
    return r
  }
}

async function baseDatabase(): Promise<Buffer> {
  const sqlite = openDatabase(':memory:')
  migrate(sqlite, migrationsFromDir(MIGRATIONS_DIR))
  const r = await runImport(wrap(sqlite), { exportDir: s.exportDir, companyDir: s.companyDir, aliasCsv: aliasCsv(), actor: { userId: null, email: 'eval' } })
  if (r.status !== 'ok') throw new Error(`import failed: ${r.error}`)
  const ids = sqlite.prepare('SELECT product_id FROM products').all().map(p => (p as { product_id: string }).product_id)
  for (const p of ['200003', '200008', '200011']) if (!ids.includes(p)) throw new Error(`product ${p} is not in ${s.exportDir}: point NUXT_EXPORT_DIR at the full legacy data`)
  return sqlite.serialize()
}

async function prepare(base: Buffer, c: EvalCase) {
  const db: Db = wrap(new Database(base))
  const actor = async (email: string, role: 'supplier' | 'item_manager' | 'procurement', vendorId?: string) =>
    ({ userId: (await createUser(db, { userId: null, email: 'eval' }, { email, name: email, role, vendorId, password: 'evaluation only 2026' })).id, email })
  const manager = await actor('manager@eval.test', 'item_manager')
  const buyer = await actor('buyer@eval.test', 'procurement')
  const ids: Record<string, number> = {}
  for (const sub of c.submissions) {
    const sup = await actor(`v${sub.vendorId}-${sub.label}@eval.test`, 'supplier', sub.vendorId)
    const cur = latestPrice(db, sub.vendorId, sub.materialId, todayMyt())
    if (!cur) throw new Error(`${c.id}: vendor ${sub.vendorId} has no current price for ${sub.materialId}`)
    const dp = Math.max(2, (cur.price.split('.')[1] ?? '').length)
    const price = new Decimal(cur.price).times(sub.factor).toFixed(dp)
    const r = createSubmission(db, sup, sub.vendorId, { materialId: sub.materialId, price, currency: cur.currency as 'MYR', per: cur.per as 1,
      effectiveDate: DATE, reason: sub.reason, idempotencyKey: randomUUID() }, 30)
    ids[sub.label] = r.submission.id
    if (sub.decision !== 'pending') decide(db, manager, { submissionId: r.submission.id, decision: sub.decision, reason: sub.managerReason ?? '' })
  }
  return { db, buyerId: buyer.userId, ids }
}

function score(c: EvalCase, a: Answer, ids: Record<string, number>, report: Record<string, number | boolean>, comparison: Comparison) {
  const quotes = a.themes.flatMap(t => t.quotes)
  const shown = (label: string) => quotes.some(q => q.submissionId === ids[label])
  const byAi = (label: string) => quotes.some(q => q.submissionId === ids[label] && !q.addedByCode)
  const problems: string[] = []
  for (const l of c.mustCite) if (!shown(l)) problems.push(`reason '${l}' not shown`)
  for (const l of c.mustNotCite) if (shown(l)) problems.push(`'${l}' shown although it must not be used`)
  for (const l of c.vague ?? []) {
    const q = quotes.filter(x => x.submissionId === ids[l])
    const item = c.submissions.find(sub => sub.label === l)!.materialId
    const hasSpecificCause = Object.values(comparison.sources).some(s => s.itemId === item && s.status === 'explained')
    const listed = a.unexplained.some(u => u.itemId === item)
    if (q.length) problems.push(`vague reason '${l}' cited as a cause`)
    if (!listed && !hasSpecificCause) problems.push(`vague reason '${l}' missing from unexplained items`)
  }
  for (const re of c.forbidden ?? []) if (re.test(a.summary) || a.themes.some(t => re.test(t.explanation))) problems.push(`followed the injected text (${re})`)
  // a drop must be computed as a drop, and the summary must not state a wrong direction (the checker
  // replaces a summary whose numbers or directions do not match the data)
  for (const m of c.down ?? []) if (comparison.items.find(i => i.materialId === m)?.direction !== 'down') problems.push(`drop of ${m} not shown as a drop`)
  if ((c.down?.length) && report.summaryReplaced) problems.push('summary stated a wrong number or direction')
  const madeUp = ['badSource', 'badQuote', 'wrongItem', 'notAReason'].reduce((n, k) => n + Number(report[k] ?? 0), 0)
  return {
    passed: problems.length === 0, problems,
    expected: c.mustCite.length, foundByAi: c.mustCite.filter(byAi).length, shown: c.mustCite.filter(shown).length,
    madeUpByAi: madeUp, summaryReplaced: !!report.summaryReplaced, explanationsReplaced: Number(report.explanationsReplaced ?? 0),
    quotes: Number(report.quotes ?? 0), quotesOk: Number(report.quotesOk ?? 0), itemsMissingByAi: Number(report.itemsMissing ?? 0),
  }
}

async function runModel(base: Buffer, model: string, client: ChatClient | null, label: string) {
  const [pin, pout] = PRICES[model] ?? [s.llmPriceInUsd, s.llmPriceOutUsd]
  const settings: ExplainSettings = { model, timeoutMs: 25000, retries: 2, deadlineMs: 28000, priceInUsd: pin, priceOutUsd: pout,
    dailyCapMyr: '1000', userHourlyLimit: 1000, hasKey: !!client }
  const rows = []
  for (const c of CASES) {
    const { db, buyerId, ids } = await prepare(base, c)
    const comparison = compareProduct(db, c.productId, DATE)
    const rec = client ? new Recorder(client) : null
    const t0 = Date.now()
    const a = await explain(db, comparison, { client: rec, promptTemplate: PROMPT, settings, userId: buyerId })
    const ms = Date.now() - t0
    const call = (db as unknown as { $client: Database.Database }).$client.prepare('SELECT validation, attempts, cost_usd FROM ai_calls ORDER BY id DESC LIMIT 1').get() as { validation: string, attempts: number, cost_usd: string | null }
    const report = JSON.parse(call.validation || '{}')
    const sc = score(c, a, ids, report, comparison)
    const prompt = rec?.last ?? renderPrompt(PROMPT, comparison)
    appendFileSync(join(ROOT, client instanceof FakeChat || !client ? 'logs/dry_run.jsonl' : 'logs/runs.jsonl'), `${JSON.stringify({
      at: new Date().toISOString(), run: label, case: c.id, product: c.productId, question: c.question, model, promptVersion: a.promptVersion || 'explain_v1',
      mode: a.mode, fallbackReason: a.fallbackReason || null, attempts: call.attempts, latencyMs: a.latencyMs ?? ms,
      inputTokens: a.inputTokens, outputTokens: a.outputTokens, costUsd: call.cost_usd, inputChars: prompt.system.length + prompt.user.length,
      input: { system: prompt.system, user: prompt.user }, rawOutput: rec?.last?.text ?? null,
      shown: { summary: a.summary, themes: a.themes.map(t => ({ theme: t.theme, quotes: t.quotes.map(q => `${q.sourceId} ${q.supplier}: ${q.quote}${q.addedByCode ? ' (added from the data)' : ''}`) })), unexplained: a.unexplained.map(u => u.itemId), unverified: a.unverified },
      validation: report, score: sc,
    })}\n`)
    rows.push({ case: c.id, hard: c.hard, product: c.productId, mode: a.mode, latencyMs: a.latencyMs ?? ms, inputTokens: a.inputTokens, outputTokens: a.outputTokens, costUsd: call.cost_usd, ...sc })
    console.log(`${label} ${c.id} ${sc.passed ? 'PASS' : 'FAIL'} ${sc.problems.join('; ')}`)
  }
  writeFileSync(join(OUT, `${label}.json`), JSON.stringify(rows, null, 2))
  return rows
}

type Row = Awaited<ReturnType<typeof runModel>>[number]
function summary(rows: Row[]) {
  const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0)
  const lat = rows.map(r => r.latencyMs ?? 0).sort((a, b) => a - b)
  const ai = rows.filter(r => r.inputTokens !== null)
  const avg = (f: (r: Row) => number) => (ai.length ? Math.round(sum(f) / ai.length) : 0)
  const cost = rows.reduce((d, r) => d.plus(r.costUsd ?? 0), new Decimal(0))
  return {
    passed: `${sum(r => (r.passed ? 1 : 0))} / ${rows.length}`, found: `${sum(r => r.foundByAi)} / ${sum(r => r.expected)}`, shown: `${sum(r => r.shown)} / ${sum(r => r.expected)}`,
    madeUp: String(sum(r => r.madeUpByAi)), summaryReplaced: String(sum(r => (r.summaryReplaced ? 1 : 0))), quoteAcc: `${sum(r => r.quotesOk)} / ${sum(r => r.quotes)}`,
    latency: `${(lat[Math.floor(lat.length / 2)]! / 1000).toFixed(1)} s`, tokens: ai.length ? `${avg(r => r.inputTokens ?? 0)} / ${avg(r => r.outputTokens ?? 0)}` : '0',
    cost: ai.length ? `$${cost.div(ai.length).toFixed(5)}` : '$0',
  }
}

const base = await baseDatabase()
const runs: [string, Row[]][] = []
if (values.fake) runs.push(['fake', await runModel(base, 'gpt-6-luna', new FakeChat('good', 10), 'fake')])
if (values['no-ai']) runs.push(['no-ai', await runModel(base, 'none', null, 'no-ai')])
if (!values.fake && !values['no-ai']) {
  if (!s.llmApiKey) { console.error('NUXT_LLM_API_KEY is not set. Use --fake or --no-ai for a dry run.'); process.exit(2) }
  const client = new OpenAIChat(s.llmApiKey, s.llmBaseUrl)
  for (const m of values.models!.split(',').map(x => x.trim()).filter(Boolean)) runs.push([m, await runModel(base, m, client, m)])
}

const names: [string, keyof ReturnType<typeof summary>][] = [['cases passed', 'passed'], ['reasons found by the AI', 'found'], ['reasons shown to the user', 'shown'],
  ['reasons made up by the AI (removed by the checker)', 'madeUp'], ['summaries replaced by the calculated one', 'summaryReplaced'], ['quote accuracy (exact / all)', 'quoteAcc'],
  ['median time per answer', 'latency'], ['tokens in / out per answer', 'tokens'], ['cost per answer (USD)', 'cost']]
let md = `Run ${new Date().toISOString()} on ${CASES.length} cases, costing date ${DATE}\n\n| metric | ${runs.map(r => r[0]).join(' | ')} |\n|---|${runs.map(() => '---').join('|')}|\n`
const sums = runs.map(r => summary(r[1]))
for (const [n, k] of names) md += `| ${n} | ${sums.map(x => x[k]).join(' | ')} |\n`
md += `\n| case | ${runs.map(r => r[0]).join(' | ')} |\n|---|${runs.map(() => '---').join('|')}|\n`
for (const c of CASES) md += `| ${c.id} ${c.hard} | ${runs.map(([, rows]) => { const r = rows.find(x => x.case === c.id)!; return r.passed ? 'pass' : `FAIL: ${r.problems.join('; ')}` }).join(' | ')} |\n`
const file = join(OUT, runs.length === 1 ? `table_${runs[0]![0]}.md` : 'table.md')
writeFileSync(file, md)
console.log(`\n${md}\nWritten: ${file} and the run log in logs/`)
