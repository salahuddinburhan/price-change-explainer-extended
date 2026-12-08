// The only module that talks to the AI service. Server only: the key never reaches the browser.
// Per attempt timeout (25 s), 2 retries, and an overall deadline (28 s) so the page always gets an
// answer (AI or fallback) within 30 s. Auth / model errors are not retried.
import OpenAI from 'openai'
import { responseFormat, llmAnswerSchema, type LlmAnswer } from './schema'
import { themeOf } from '../../jobs/parsers/remarks'

export class LlmError extends Error {
  constructor(public kind: 'auth' | 'model' | 'timeout' | 'connection' | 'rate' | 'bad_output' | 'other', message: string) { super(message) }
}
export interface Completion { text: string, inputTokens: number | null, outputTokens: number | null }
export interface ChatClient { complete(model: string, system: string, user: string, timeoutMs: number): Promise<Completion> }

export class OpenAIChat implements ChatClient {
  private client: OpenAI
  constructor(apiKey: string, baseURL?: string) {
    this.client = new OpenAI({ apiKey, baseURL: baseURL || undefined, maxRetries: 0 })
  }

  async complete(model: string, system: string, user: string, timeoutMs: number): Promise<Completion> {
    try {
      const r = await this.client.chat.completions.create({
        model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        response_format: responseFormat as unknown as OpenAI.ResponseFormatJSONSchema,
      }, { timeout: timeoutMs })
      return { text: r.choices[0]?.message?.content ?? '', inputTokens: r.usage?.prompt_tokens ?? null, outputTokens: r.usage?.completion_tokens ?? null }
    }
    catch (e) { throw mapError(e, model, timeoutMs) }
  }

  async testKey(model: string): Promise<{ ok: boolean, message: string }> {
    try {
      await this.client.models.retrieve(model, { timeout: 15000 })
      return { ok: true, message: `The key works and model '${model}' is available.` }
    }
    catch (e) { return { ok: false, message: mapError(e, model, 15000).message } }
  }
}

function mapError(e: unknown, model: string, timeoutMs: number): LlmError {
  if (e instanceof OpenAI.AuthenticationError) return new LlmError('auth', 'The AI service rejected the key.')
  if (e instanceof OpenAI.PermissionDeniedError) return new LlmError('auth', `The key is not allowed to use '${model}'.`)
  if (e instanceof OpenAI.NotFoundError) return new LlmError('model', `Model '${model}' was not found for this key.`)
  if (e instanceof OpenAI.APIConnectionTimeoutError) return new LlmError('timeout', `No answer within ${Math.round(timeoutMs / 1000)} s.`)
  if (e instanceof OpenAI.APIConnectionError) return new LlmError('connection', 'Could not reach the AI service.')
  if (e instanceof OpenAI.RateLimitError) return new LlmError('rate', 'The AI service is busy or the quota is used up.')
  if (e instanceof OpenAI.APIError) return new LlmError('other', `The AI service returned an error (${e.status ?? 'unknown'}).`)
  return new LlmError('other', 'The AI call failed.')
}

/** Stand-in model for tests and demos (NUXT_LLM_PROVIDER=fake). Never used unless configured. */
export class FakeChat implements ChatClient {
  constructor(public mode: 'good' | 'hallucinate' | 'timeout' | 'bad_json' | 'auth' = 'good', public delayMs = 50) {}
  calls = 0
  async complete(_model: string, _system: string, user: string, timeoutMs: number): Promise<Completion> {
    this.calls++
    if (this.mode === 'timeout') { await new Promise(r => setTimeout(r, Math.min(timeoutMs, 200))); throw new LlmError('timeout', 'No answer in time (fake).') }
    if (this.mode === 'auth') throw new LlmError('auth', 'The AI service rejected the key.')
    await new Promise(r => setTimeout(r, this.delayMs))
    if (this.mode === 'bad_json') return { text: '{"summary": "oops"', inputTokens: 100, outputTokens: 5 }
    const normUser = user.replace(/\r\n/g, '\n')
    const payload = JSON.parse(normUser.split('Input (JSON):\n')[1]!.split('\n\nReasons (data')[0]!)
    const reasons = [...normUser.matchAll(/<reason source_id="([^"]+)">([\s\S]*?)<\/reason>/g)].map(m => ({ id: m[1]!, text: m[2]! }))
    const src = new Map<string, { item_id: string, supplier: string, status: string }>(payload.sources.map((s: { source_id: string }) => [s.source_id, s]))
    const themes = new Map<string, LlmAnswer['themes'][number]>()
    for (const r of reasons) {
      const s = src.get(r.id)
      if (!s || s.status !== 'explained') continue
      const t = themeOf(r.text)
      const th = themes.get(t) ?? { theme: t, explanation: `Suppliers gave ${t} reasons.`, items: [] }
      th.items.push({ item_id: s.item_id, supplier: s.supplier, quote: r.text, source_id: r.id })
      themes.set(t, th)
    }
    const ans: LlmAnswer = {
      summary: `The material cost went ${payload.totals.direction} by RM ${payload.totals.change_myr} from RM ${payload.totals.old_myr} to RM ${payload.totals.recosted_myr}.`,
      themes: [...themes.values()],
      unexplained_items: payload.changed_items.filter((i: { reason_status: string }) => i.reason_status !== 'explained').map((i: { item_id: string }) => ({ item_id: i.item_id, note: 'no reason recorded' })),
      warnings: payload.warnings.slice(0, 3),
    }
    if (this.mode === 'hallucinate') {
      ans.summary = `The cost went up by RM 99.99 because of a global chip shortage.`
      ans.themes.push({ theme: 'other', explanation: 'Made up.', items: [{ item_id: '100001', supplier: 'Nobody', quote: 'chip shortage', source_id: 'SUB-999999' }] })
    }
    return { text: JSON.stringify(ans), inputTokens: Math.round(user.length / 4), outputTokens: 400 }
  }
}

const RETRYABLE = new Set(['timeout', 'connection', 'rate', 'other', 'bad_output'])

export interface CallResult { answer: LlmAnswer, inputTokens: number | null, outputTokens: number | null, latencyMs: number, attempts: number }

export async function callWithRetries(client: ChatClient, model: string, system: string, user: string,
  opt: { timeoutMs: number, retries: number, deadlineMs: number, onAttempt?: (n: number) => void }): Promise<CallResult> {
  const t0 = Date.now()
  let last: LlmError = new LlmError('other', 'not called')
  let attempt = 0
  for (attempt = 1; attempt <= opt.retries + 1; attempt++) {
    const remaining = opt.deadlineMs - (Date.now() - t0)
    if (remaining < 1000) { last = new LlmError('timeout', 'The AI did not answer within the time limit.'); break }
    opt.onAttempt?.(attempt)
    try {
      const c = await client.complete(model, system, user, Math.min(opt.timeoutMs, remaining))
      let parsed: LlmAnswer
      try { parsed = llmAnswerSchema.parse(JSON.parse(c.text)) }
      catch { throw new LlmError('bad_output', 'The AI answer was not valid JSON for the schema.') }
      return { answer: parsed, inputTokens: c.inputTokens, outputTokens: c.outputTokens, latencyMs: Date.now() - t0, attempts: attempt }
    }
    catch (e) {
      last = e instanceof LlmError ? e : new LlmError('other', 'The AI call failed.')
      if (!RETRYABLE.has(last.kind)) break
      if (attempt <= opt.retries) await new Promise(r => setTimeout(r, Math.min(250 * 2 ** (attempt - 1), 1000)))
    }
  }
  throw Object.assign(last, { attempts: Math.min(attempt, opt.retries + 1), latencyMs: Date.now() - t0 })
}
