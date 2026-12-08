// The AI answer, streamed as server-sent events: status lines while it works, then the result.
// Always finishes (AI answer or fallback) within ~30 s. The key and prompt stay on the server.
import { productQuerySchema } from '../../../shared/utils/schemas'
import { compareProduct, defaultCostingDate } from '../../utils/comparison'
import { explain } from '../../utils/ai/explain'
import { FakeChat, OpenAIChat, type ChatClient } from '../../utils/ai/llm'
import { readAsset, useDb } from '../../utils/db'
import { actorOf, query, requireRole } from '../../utils/http'
import { useSettings } from '../../utils/settings'
import { writeAudit } from '../../utils/audit'
import { logger } from '../../utils/logger'

let client: ChatClient | null | undefined
function chatClient(): ChatClient | null {
  if (client !== undefined) return client
  const s = useSettings()
  client = s.llmProvider === 'fake' ? new FakeChat('good', 400) : s.llmProvider === 'openai' && s.llmApiKey ? new OpenAIChat(s.llmApiKey, s.llmBaseUrl) : null
  return client
}

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['procurement'])
  const q = query(event, productQuerySchema)
  const db = await useDb()
  const s = useSettings()
  const stream = createEventStream(event)
  const send = (type: string, data: unknown) => stream.push({ event: type, data: JSON.stringify(data) })
  ;(async () => {
    try {
      await send('status', { message: 'Re-costing the product with the approved prices...' })
      const c = compareProduct(db, q.productId, q.date ?? defaultCostingDate(db, q.productId))
      await send('status', { message: 'Collecting the suppliers\' reasons...' })
      const answer = await explain(db, c, {
        client: chatClient(), promptTemplate: await readAsset('prompts', 'explain_v1.md'), userId: u.id, requestId: event.context.requestId,
        settings: { model: s.llmModel, timeoutMs: s.llmTimeoutMs, retries: s.llmRetries, deadlineMs: 28_000, priceInUsd: s.llmPriceInUsd, priceOutUsd: s.llmPriceOutUsd,
          dailyCapMyr: s.aiDailyCostCapMyr, userHourlyLimit: s.aiUserHourlyLimit, hasKey: s.llmProvider !== 'none' && (s.llmProvider === 'fake' || !!s.llmApiKey) },
        onStatus: m => void send('status', { message: m }),
      })
      writeAudit(db, actorOf(event, u), 'ai.explain', 'product', c.productId, { new: { mode: answer.mode, costingDate: c.costingDate, model: answer.model || null } })
      await send('result', { answer })
    }
    catch (e) {
      logger.error({ reqId: event.context.requestId, err: (e as Error).message }, 'explain failed')
      await send('failure', { message: 'The explanation could not be made. The comparison table above is still correct; try again.' })
    }
    finally { await stream.close() }
  })()
  return stream.send()
})
