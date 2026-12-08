// The comparison table (no AI): FY2025 -> SAP -> re-costed with approved prices, per item.
import { productQuerySchema } from '../../../shared/utils/schemas'
import { compareProduct, defaultCostingDate } from '../../utils/comparison'
import { useDb } from '../../utils/db'
import { query, requireRole } from '../../utils/http'

export default defineEventHandler(async (event) => {
  requireRole(event, ['procurement'])
  const q = query(event, productQuerySchema)
  const db = await useDb()
  try { return compareProduct(db, q.productId, q.date ?? defaultCostingDate(db, q.productId)) }
  catch (e) {
    const err = e as Error & { statusCode?: number }
    throw createError({ statusCode: err.statusCode ?? 400, statusMessage: err.statusCode === 404 ? err.message : `The product could not be re-costed on that date: ${err.message}` })
  }
})
