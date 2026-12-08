// AI calls: today's spend against the daily cap, and the latest calls (for cost checks).
import { desc } from 'drizzle-orm'
import { aiCalls } from '../../db/schema'
import { useDb } from '../../utils/db'
import { requireRole } from '../../utils/http'
import { spentTodayMyr } from '../../utils/ai/explain'
import { useSettings } from '../../utils/settings'

export default defineEventHandler(async (event) => {
  requireRole(event, ['admin'])
  const db = await useDb()
  const s = useSettings()
  return { spentTodayMyr: spentTodayMyr(db).toFixed(4), capMyr: s.aiDailyCostCapMyr, model: s.llmModel, provider: s.llmProvider,
    keyHint: s.llmApiKey ? `...${s.llmApiKey.slice(-4)}` : null,
    calls: db.select().from(aiCalls).orderBy(desc(aiCalls.id)).limit(50).all() }
})
