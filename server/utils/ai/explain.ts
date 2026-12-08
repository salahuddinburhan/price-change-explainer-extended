// Orchestrates one procurement question: limits -> prompt -> AI (or fallback) -> validator -> log.
import { and, eq, gte, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { aiCalls } from '../../db/schema'
import { D } from '../../../shared/utils/money'
import { todayMyt } from '../../../shared/utils/dates'
import type { Comparison } from '../comparison'
import { fxOn, loadCostingData } from '../costing'
import { renderPrompt } from './payload'
import { PROMPT_VERSION, type Answer } from './schema'
import { fallbackAnswer } from './fallback'
import type { LlmError, ChatClient} from './llm';
import { callWithRetries } from './llm'
import { validateAnswer } from './validate'

export interface ExplainSettings {
  model: string, timeoutMs: number, retries: number, deadlineMs: number, priceInUsd: string, priceOutUsd: string
  dailyCapMyr: string, userHourlyLimit: number, hasKey: boolean
}
export type Status = (msg: string) => void

export function costUsd(inTok: number | null, outTok: number | null, s: ExplainSettings): InstanceType<typeof D> | null {
  if (inTok === null || outTok === null) return null
  return new D(inTok).div(1e6).times(s.priceInUsd).plus(new D(outTok).div(1e6).times(s.priceOutUsd))
}

export function spentTodayMyr(db: Db, day = todayMyt()): InstanceType<typeof D> {
  const rows = db.select({ c: aiCalls.costMyr }).from(aiCalls).where(eq(aiCalls.mytDate, day)).all()
  return rows.reduce((a, r) => a.plus(r.c ?? '0'), new D(0))
}

export function callsLastHour(db: Db, userId: number): number {
  const since = new Date(Date.now() - 3600_000).toISOString()
  return db.select({ n: sql<number>`count(*)` }).from(aiCalls).where(and(eq(aiCalls.userId, userId), gte(aiCalls.at, since), eq(aiCalls.outcome, 'ai'))).get()?.n ?? 0
}

export async function explain(db: Db, c: Comparison, opt: { client: ChatClient | null, promptTemplate: string, settings: ExplainSettings, userId: number, requestId?: string, onStatus?: Status }): Promise<Answer> {
  const s = opt.settings
  const status = opt.onStatus ?? (() => {})
  const usdMyr = (() => { try { return fxOn(loadCostingData(db), 'USD', todayMyt()) } catch { return new D('4.30') } })()
  const log = (a: Answer, extra: { attempts: number, validation: unknown }) => {
    db.insert(aiCalls).values({ at: new Date().toISOString(), mytDate: todayMyt(), userId: opt.userId, productId: c.productId, costingDate: c.costingDate,
      model: a.mode === 'ai' ? s.model : (a.model || s.model), promptVersion: PROMPT_VERSION, inputTokens: a.inputTokens, outputTokens: a.outputTokens,
      costUsd: a.costMyr ? new D(a.costMyr).div(usdMyr).toFixed(8) : null, costMyr: a.costMyr, latencyMs: a.latencyMs, attempts: extra.attempts,
      outcome: a.mode, fallbackReason: a.fallbackReason || null, validation: JSON.stringify(extra.validation ?? {}), requestId: opt.requestId ?? null }).run()
    return a
  }
  const changed = c.items.some(i => i.direction !== 'none')
  if (!changed) return log(fallbackAnswer(c, 'Nothing changed, so there is nothing to explain.'), { attempts: 0, validation: {} })
  if (!s.hasKey || !opt.client) return log(fallbackAnswer(c, 'No AI key is configured. Showing the reasons as written.'), { attempts: 0, validation: {} })
  if (callsLastHour(db, opt.userId) >= s.userHourlyLimit) return log(fallbackAnswer(c, `You have used your ${s.userHourlyLimit} AI answers for this hour. Showing the reasons as written.`), { attempts: 0, validation: {} })
  const spent = spentTodayMyr(db)
  if (spent.gte(s.dailyCapMyr)) return log(fallbackAnswer(c, `Today's AI cost cap (RM ${s.dailyCapMyr}) is reached. Showing the reasons as written.`), { attempts: 0, validation: {} })

  const { system, user } = renderPrompt(opt.promptTemplate, c)
  status('Asking the AI to group the reasons...')
  try {
    const r = await callWithRetries(opt.client, s.model, system, user, { timeoutMs: s.timeoutMs, retries: s.retries, deadlineMs: s.deadlineMs,
      onAttempt: n => n > 1 && status(`Retrying the AI (attempt ${n})...`) })
    status('Checking every quote against the data...')
    const { answer, report } = validateAnswer(c, r.answer)
    const usd = costUsd(r.inputTokens, r.outputTokens, s)
    return log({ ...answer, model: s.model, promptVersion: PROMPT_VERSION, latencyMs: r.latencyMs, inputTokens: r.inputTokens, outputTokens: r.outputTokens,
      costMyr: usd ? usd.times(usdMyr).toFixed(6) : null }, { attempts: r.attempts, validation: report })
  }
  catch (e) {
    const err = e as LlmError & { attempts?: number, latencyMs?: number }
    const msg = err.kind === 'auth' ? 'The AI service rejected the key; ask the administrator to check it.' : err.message
    const a = fallbackAnswer(c, `${msg} Showing the reasons as written.`)
    a.latencyMs = err.latencyMs ?? null
    return log(a, { attempts: err.attempts ?? 1, validation: { error: err.kind } })
  }
}
