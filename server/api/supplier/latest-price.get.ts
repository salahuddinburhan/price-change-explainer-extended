// The supplier's own current price for one of its items (to show the old -> new change on the form).
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { vendorItems } from '../../db/schema'
import { latestPrice } from '../../utils/workflow'
import { useDb } from '../../utils/db'
import { query, requireRole } from '../../utils/http'
import { isoDateSchema } from '../../../shared/utils/schemas'
import { todayMyt } from '../../../shared/utils/dates'

export default defineEventHandler(async (event) => {
  const u = requireRole(event, ['supplier'])
  const q = query(event, z.object({ materialId: z.string().regex(/^\d{1,18}$/), date: isoDateSchema.optional() }))
  const db = await useDb()
  if (!db.select().from(vendorItems).where(and(eq(vendorItems.vendorId, u.vendorId!), eq(vendorItems.materialId, q.materialId))).get())
    throw createError({ statusCode: 403, statusMessage: 'You can only see prices of items you supply.' })
  return { latest: latestPrice(db, u.vendorId!, q.materialId, q.date ?? todayMyt()) }
})
